import sqlite3
from app.core.exceptions import AppError
from app.repositories import account_repo, bin_repo, profile_repo
from app.schemas.bin import BinActionResponse, BinEntityType, BinItemResponse, BinListResponse
from app.services.transaction_service import TransactionService


class BinService:
    @staticmethod
    def purge_expired(conn: sqlite3.Connection) -> int:
        with conn:
            profile = profile_repo.get_profile(conn)
            retention_days = int(profile["bin_retention_days"])
            return bin_repo.purge_expired(conn, retention_days)

    @staticmethod
    def list_bin(
        conn: sqlite3.Connection, entity_type: BinEntityType | None = None
    ) -> BinListResponse:
        with conn:
            profile = profile_repo.get_profile(conn)
            retention_days = int(profile["bin_retention_days"])
            purged_count = bin_repo.purge_expired(conn, retention_days)

        items_data = bin_repo.list_bin_items(conn, retention_days, entity_type=entity_type)
        items = [BinItemResponse(**item) for item in items_data]
        return BinListResponse(
            items=items,
            total_count=len(items),
            retention_days=retention_days,
            auto_purged_count=purged_count,
        )

    @staticmethod
    def restore_item(
        conn: sqlite3.Connection, entity_type: BinEntityType, entity_id: int
    ) -> BinActionResponse:
        with conn:
            if entity_type == "transaction":
                tx = conn.execute(
                    "SELECT * FROM transactions WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                ).fetchone()
                if not tx:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Transaction #{entity_id} not found in bin.", 404)

                cat = conn.execute(
                    "SELECT name, deleted_at FROM categories WHERE id = ?", (tx["category_id"],)
                ).fetchone()
                if not cat or cat["deleted_at"] is not None:
                    raise AppError(
                        "DEPENDENCY_IN_BIN",
                        f"Restore category '{cat['name'] if cat else tx['category_id']}' from the bin first.",
                        400,
                    )

                if tx["paid_by_person_id"] is not None:
                    payer = conn.execute(
                        "SELECT name, deleted_at FROM persons WHERE id = ?",
                        (tx["paid_by_person_id"],),
                    ).fetchone()
                    if not payer or payer["deleted_at"] is not None:
                        raise AppError(
                            "DEPENDENCY_IN_BIN",
                            f"Restore contact '{payer['name'] if payer else tx['paid_by_person_id']}' from the bin first.",
                            400,
                        )

                splits = conn.execute(
                    """
                    SELECT s.person_id, p.name, p.deleted_at
                    FROM transaction_splits s
                    JOIN persons p ON s.person_id = p.id
                    WHERE s.transaction_id = ?
                    """,
                    (entity_id,),
                ).fetchall()
                for s in splits:
                    if s["deleted_at"] is not None:
                        raise AppError(
                            "DEPENDENCY_IN_BIN",
                            f"Restore split contact '{s['name']}' from the bin first.",
                            400,
                        )

                bank_id = tx["bank_account_id"]
                if bank_id is not None:
                    acc = conn.execute(
                        "SELECT bank_name, deleted_at FROM bank_accounts WHERE id = ?",
                        (bank_id,),
                    ).fetchone()
                    if not acc:
                        conn.execute(
                            "UPDATE transactions SET bank_account_id = NULL WHERE id = ?",
                            (entity_id,),
                        )
                        bank_id = None
                    elif acc["deleted_at"] is not None:
                        raise AppError(
                            "DEPENDENCY_IN_BIN",
                            f"Restore account '{acc['bank_name']}' from the bin first.",
                            400,
                        )

                conn.execute(
                    """
                    UPDATE transactions
                    SET deleted_at = NULL, updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
                    WHERE id = ?
                    """,
                    (entity_id,),
                )
                TransactionService._apply_bank_balance_delta(
                    conn,
                    bank_account_id=bank_id,
                    tx_type=tx["type"],
                    amount=float(tx["amount"]),
                    paid_by_person_id=tx["paid_by_person_id"],
                    is_reversal=False,
                )

            elif entity_type == "account":
                cur = conn.execute(
                    """
                    UPDATE bank_accounts
                    SET deleted_at = NULL, updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
                    WHERE id = ? AND deleted_at IS NOT NULL
                    """,
                    (entity_id,),
                )
                if cur.rowcount == 0:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Account #{entity_id} not found in bin.", 404)

            elif entity_type == "person":
                cur = conn.execute(
                    "UPDATE persons SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                )
                if cur.rowcount == 0:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Contact #{entity_id} not found in bin.", 404)

            elif entity_type == "category":
                cat = conn.execute(
                    "SELECT name FROM categories WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                ).fetchone()
                if not cat:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Category #{entity_id} not found in bin.", 404)

                dup = conn.execute(
                    "SELECT 1 FROM categories WHERE name = ? AND deleted_at IS NULL AND id != ?",
                    (cat["name"], entity_id),
                ).fetchone()
                if dup:
                    raise AppError(
                        "CATEGORY_EXISTS",
                        f"An active category named '{cat['name']}' already exists.",
                        409,
                    )
                conn.execute("UPDATE categories SET deleted_at = NULL WHERE id = ?", (entity_id,))

            elif entity_type == "settlement":
                s = conn.execute(
                    "SELECT * FROM settlements WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                ).fetchone()
                if not s:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Settlement #{entity_id} not found in bin.", 404)

                person = conn.execute(
                    "SELECT name, deleted_at FROM persons WHERE id = ?", (s["person_id"],)
                ).fetchone()
                if not person or person["deleted_at"] is not None:
                    raise AppError(
                        "DEPENDENCY_IN_BIN",
                        f"Restore contact '{person['name'] if person else s['person_id']}' from the bin first.",
                        400,
                    )

                bank_id = s["bank_account_id"]
                if bank_id is not None:
                    acc = conn.execute(
                        "SELECT bank_name, deleted_at FROM bank_accounts WHERE id = ?",
                        (bank_id,),
                    ).fetchone()
                    if not acc:
                        conn.execute(
                            "UPDATE settlements SET bank_account_id = NULL WHERE id = ?",
                            (entity_id,),
                        )
                        bank_id = None
                    elif acc["deleted_at"] is not None:
                        raise AppError(
                            "DEPENDENCY_IN_BIN",
                            f"Restore account '{acc['bank_name']}' from the bin first.",
                            400,
                        )

                conn.execute("UPDATE settlements SET deleted_at = NULL WHERE id = ?", (entity_id,))
                if bank_id:
                    amt = float(s["amount"])
                    delta = amt if s["direction"] == "RECEIVED_FROM_PERSON" else -amt
                    account_repo.adjust_balance(conn, bank_id, delta)

            elif entity_type == "transfer":
                tr = conn.execute(
                    "SELECT * FROM transfers WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                ).fetchone()
                if not tr:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Transfer #{entity_id} not found in bin.", 404)

                from_acc = conn.execute(
                    "SELECT bank_name, deleted_at FROM bank_accounts WHERE id = ?",
                    (tr["from_account_id"],),
                ).fetchone()
                to_acc = conn.execute(
                    "SELECT bank_name, deleted_at FROM bank_accounts WHERE id = ?",
                    (tr["to_account_id"],),
                ).fetchone()
                if not from_acc or from_acc["deleted_at"] is not None:
                    raise AppError(
                        "DEPENDENCY_IN_BIN",
                        f"Restore source account '{from_acc['bank_name'] if from_acc else tr['from_account_id']}' from the bin first.",
                        400,
                    )
                if not to_acc or to_acc["deleted_at"] is not None:
                    raise AppError(
                        "DEPENDENCY_IN_BIN",
                        f"Restore destination account '{to_acc['bank_name'] if to_acc else tr['to_account_id']}' from the bin first.",
                        400,
                    )

                conn.execute("UPDATE transfers SET deleted_at = NULL WHERE id = ?", (entity_id,))
                amt = float(tr["amount"])
                account_repo.adjust_balance(conn, tr["from_account_id"], -amt)
                account_repo.adjust_balance(conn, tr["to_account_id"], amt)

        return BinActionResponse(
            status="restored",
            message=f"{entity_type.capitalize()} #{entity_id} restored successfully.",
        )

    @staticmethod
    def permanent_delete_item(
        conn: sqlite3.Connection, entity_type: BinEntityType, entity_id: int
    ) -> BinActionResponse:
        with conn:
            if entity_type == "transaction":
                cur = conn.execute(
                    "DELETE FROM transactions WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                )
                if cur.rowcount == 0:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Transaction #{entity_id} not found in bin.", 404)

            elif entity_type == "settlement":
                cur = conn.execute(
                    "DELETE FROM settlements WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                )
                if cur.rowcount == 0:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Settlement #{entity_id} not found in bin.", 404)

            elif entity_type == "transfer":
                cur = conn.execute(
                    "DELETE FROM transfers WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                )
                if cur.rowcount == 0:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Transfer #{entity_id} not found in bin.", 404)

            elif entity_type == "account":
                acc = conn.execute(
                    "SELECT id FROM bank_accounts WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                ).fetchone()
                if not acc:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Account #{entity_id} not found in bin.", 404)
                # Remove transfers referencing this purged account; transactions/settlements SET NULL via FK
                conn.execute(
                    "DELETE FROM transfers WHERE from_account_id = ? OR to_account_id = ?",
                    (entity_id, entity_id),
                )
                conn.execute("DELETE FROM bank_accounts WHERE id = ?", (entity_id,))

            elif entity_type == "person":
                person = conn.execute(
                    "SELECT id FROM persons WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                ).fetchone()
                if not person:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Contact #{entity_id} not found in bin.", 404)
                try:
                    conn.execute("DELETE FROM persons WHERE id = ?", (entity_id,))
                except sqlite3.IntegrityError:
                    raise AppError(
                        "DEPENDENCY_IN_BIN",
                        "A deleted transaction or settlement in the bin still references this contact. Permanently delete those first.",
                        409,
                    )

            elif entity_type == "category":
                cat = conn.execute(
                    "SELECT id FROM categories WHERE id = ? AND deleted_at IS NOT NULL",
                    (entity_id,),
                ).fetchone()
                if not cat:
                    raise AppError("BIN_ITEM_NOT_FOUND", f"Category #{entity_id} not found in bin.", 404)
                try:
                    conn.execute("DELETE FROM categories WHERE id = ?", (entity_id,))
                except sqlite3.IntegrityError:
                    raise AppError(
                        "DEPENDENCY_IN_BIN",
                        "A deleted transaction in the bin still uses this category. Permanently delete that transaction first.",
                        409,
                    )

        return BinActionResponse(
            status="deleted",
            message=f"{entity_type.capitalize()} #{entity_id} permanently deleted.",
            purged_count=1,
        )

    @staticmethod
    def empty_bin(conn: sqlite3.Connection) -> BinActionResponse:
        with conn:
            purged = 0
            # Delete in dependency-safe order
            purged += conn.execute("DELETE FROM transactions WHERE deleted_at IS NOT NULL").rowcount
            purged += conn.execute("DELETE FROM settlements WHERE deleted_at IS NOT NULL").rowcount
            purged += conn.execute("DELETE FROM transfers WHERE deleted_at IS NOT NULL").rowcount

            binned_accs = conn.execute(
                "SELECT id FROM bank_accounts WHERE deleted_at IS NOT NULL"
            ).fetchall()
            for r in binned_accs:
                conn.execute(
                    "DELETE FROM transfers WHERE from_account_id = ? OR to_account_id = ?",
                    (r["id"], r["id"]),
                )
                purged += conn.execute("DELETE FROM bank_accounts WHERE id = ?", (r["id"],)).rowcount

            binned_persons = conn.execute(
                "SELECT id FROM persons WHERE deleted_at IS NOT NULL"
            ).fetchall()
            for r in binned_persons:
                try:
                    purged += conn.execute("DELETE FROM persons WHERE id = ?", (r["id"],)).rowcount
                except sqlite3.IntegrityError:
                    pass

            binned_cats = conn.execute(
                "SELECT id FROM categories WHERE deleted_at IS NOT NULL"
            ).fetchall()
            for r in binned_cats:
                try:
                    purged += conn.execute("DELETE FROM categories WHERE id = ?", (r["id"],)).rowcount
                except sqlite3.IntegrityError:
                    pass

        return BinActionResponse(
            status="emptied",
            message=f"Permanently deleted {purged} item(s) from the bin.",
            purged_count=purged,
        )
