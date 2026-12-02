import math
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any


def purge_expired(conn: sqlite3.Connection, retention_days: int) -> int:
    cutoff = (datetime.now(timezone.utc) - timedelta(days=retention_days)).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )
    purged = 0

    # 1. Transactions (cascades transaction_splits)
    cur = conn.execute(
        "DELETE FROM transactions WHERE deleted_at IS NOT NULL AND deleted_at <= ?",
        (cutoff,),
    )
    purged += cur.rowcount

    # 2. Settlements
    cur = conn.execute(
        "DELETE FROM settlements WHERE deleted_at IS NOT NULL AND deleted_at <= ?",
        (cutoff,),
    )
    purged += cur.rowcount

    # 3. Transfers
    cur = conn.execute(
        "DELETE FROM transfers WHERE deleted_at IS NOT NULL AND deleted_at <= ?",
        (cutoff,),
    )
    purged += cur.rowcount

    # 4. Bank accounts (remove any transfers still referencing expired accounts)
    exp_accounts = conn.execute(
        "SELECT id FROM bank_accounts WHERE deleted_at IS NOT NULL AND deleted_at <= ?",
        (cutoff,),
    ).fetchall()
    for row in exp_accounts:
        acc_id = row["id"]
        conn.execute(
            "DELETE FROM transfers WHERE from_account_id = ? OR to_account_id = ?",
            (acc_id, acc_id),
        )
        cur = conn.execute("DELETE FROM bank_accounts WHERE id = ?", (acc_id,))
        purged += cur.rowcount

    # 5. Persons (only if no remaining transactions/splits/settlements reference them)
    exp_persons = conn.execute(
        "SELECT id FROM persons WHERE deleted_at IS NOT NULL AND deleted_at <= ?",
        (cutoff,),
    ).fetchall()
    for row in exp_persons:
        pid = row["id"]
        in_use = conn.execute(
            """
            SELECT 1 FROM transactions WHERE paid_by_person_id = ?
            UNION ALL
            SELECT 1 FROM transaction_splits WHERE person_id = ?
            UNION ALL
            SELECT 1 FROM settlements WHERE person_id = ?
            LIMIT 1
            """,
            (pid, pid, pid),
        ).fetchone()
        if not in_use:
            cur = conn.execute("DELETE FROM persons WHERE id = ?", (pid,))
            purged += cur.rowcount

    # 6. Categories (only if no remaining transactions reference them)
    exp_categories = conn.execute(
        "SELECT id FROM categories WHERE deleted_at IS NOT NULL AND deleted_at <= ?",
        (cutoff,),
    ).fetchall()
    for row in exp_categories:
        cid = row["id"]
        in_use = conn.execute(
            "SELECT 1 FROM transactions WHERE category_id = ? LIMIT 1",
            (cid,),
        ).fetchone()
        if not in_use:
            cur = conn.execute("DELETE FROM categories WHERE id = ?", (cid,))
            purged += cur.rowcount

    return purged


def _compute_expiry(deleted_at: str, retention_days: int) -> tuple[str, int]:
    now = datetime.now(timezone.utc)
    deleted_dt = datetime.fromisoformat(deleted_at.replace("Z", "+00:00"))
    expires_dt = deleted_dt + timedelta(days=retention_days)
    remaining_secs = (expires_dt - now).total_seconds()
    days_remaining = max(0, math.ceil(remaining_secs / 86400.0))
    return expires_dt.strftime("%Y-%m-%dT%H:%M:%SZ"), days_remaining


def list_bin_items(
    conn: sqlite3.Connection, retention_days: int, entity_type: str | None = None
) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []

    def add_item(
        etype: str,
        eid: int,
        title: str,
        subtitle: str,
        deleted_at: str,
        amount: float | None = None,
    ) -> None:
        expires_at, days_remaining = _compute_expiry(deleted_at, retention_days)
        items.append(
            {
                "entity_type": etype,
                "entity_id": eid,
                "title": title,
                "subtitle": subtitle,
                "amount": amount,
                "deleted_at": deleted_at,
                "expires_at": expires_at,
                "days_remaining": days_remaining,
            }
        )

    if not entity_type or entity_type == "transaction":
        rows = conn.execute(
            """
            SELECT t.id, t.type, t.amount, t.description, t.transaction_at, t.deleted_at,
                   c.name AS category_name, p.name AS paid_by_name
            FROM transactions t
            JOIN categories c ON t.category_id = c.id
            LEFT JOIN persons p ON t.paid_by_person_id = p.id
            WHERE t.deleted_at IS NOT NULL
            """
        ).fetchall()
        for r in rows:
            payer = r["paid_by_name"] or "Self"
            add_item(
                "transaction",
                r["id"],
                r["description"],
                f"{r['type']} • {r['category_name']} • Paid by {payer} • {r['transaction_at'][:10]}",
                r["deleted_at"],
                float(r["amount"]),
            )

    if not entity_type or entity_type == "person":
        rows = conn.execute(
            """
            SELECT id, name, phone, email, deleted_at
            FROM persons
            WHERE deleted_at IS NOT NULL
            """
        ).fetchall()
        for r in rows:
            details = [v for v in (r["phone"], r["email"]) if v]
            add_item(
                "person",
                r["id"],
                r["name"],
                " • ".join(details) if details else "Contact profile",
                r["deleted_at"],
            )

    if not entity_type or entity_type == "category":
        rows = conn.execute(
            """
            SELECT id, name, type, icon, deleted_at
            FROM categories
            WHERE deleted_at IS NOT NULL
            """
        ).fetchall()
        for r in rows:
            add_item(
                "category",
                r["id"],
                r["name"],
                f"Category ({r['type']})",
                r["deleted_at"],
            )

    if not entity_type or entity_type == "account":
        rows = conn.execute(
            """
            SELECT id, bank_name, account_number, account_type, current_balance, deleted_at
            FROM bank_accounts
            WHERE deleted_at IS NOT NULL
            """
        ).fetchall()
        for r in rows:
            add_item(
                "account",
                r["id"],
                f"{r['bank_name']} ({r['account_number']})",
                f"Account ({r['account_type']})",
                r["deleted_at"],
                float(r["current_balance"]),
            )

    if not entity_type or entity_type == "settlement":
        rows = conn.execute(
            """
            SELECT s.id, s.direction, s.amount, s.settled_at, s.note, s.deleted_at, p.name AS person_name
            FROM settlements s
            JOIN persons p ON s.person_id = p.id
            WHERE s.deleted_at IS NOT NULL
            """
        ).fetchall()
        for r in rows:
            direction_label = (
                f"Received from {r['person_name']}"
                if r["direction"] == "RECEIVED_FROM_PERSON"
                else f"Paid to {r['person_name']}"
            )
            subtitle = f"{direction_label} • {r['settled_at'][:10]}"
            if r["note"]:
                subtitle += f" • {r['note']}"
            add_item(
                "settlement",
                r["id"],
                f"Settlement: {r['person_name']}",
                subtitle,
                r["deleted_at"],
                float(r["amount"]),
            )

    if not entity_type or entity_type == "transfer":
        rows = conn.execute(
            """
            SELECT t.id, t.amount, t.transfer_at, t.notes, t.deleted_at,
                   fa.bank_name AS from_name, ta.bank_name AS to_name
            FROM transfers t
            JOIN bank_accounts fa ON t.from_account_id = fa.id
            JOIN bank_accounts ta ON t.to_account_id = ta.id
            WHERE t.deleted_at IS NOT NULL
            """
        ).fetchall()
        for r in rows:
            subtitle = f"Transfer • {r['transfer_at'][:10]}"
            if r["notes"]:
                subtitle += f" • {r['notes']}"
            add_item(
                "transfer",
                r["id"],
                f"{r['from_name']} → {r['to_name']}",
                subtitle,
                r["deleted_at"],
                float(r["amount"]),
            )

    items.sort(key=lambda x: (x["deleted_at"], x["entity_id"]), reverse=True)
    return items
