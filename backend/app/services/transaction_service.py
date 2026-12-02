import sqlite3
from app.core.exceptions import AppError
from app.repositories import (
    account_repo,
    category_repo,
    person_repo,
    transaction_repo,
)
from app.schemas.transaction import (
    SplitResponse,
    TransactionCreate,
    TransactionListResponse,
    TransactionResponse,
    TransactionUpdate,
)


class TransactionService:
    @staticmethod
    def _validate_foreign_keys(
        conn: sqlite3.Connection,
        category_id: int | None,
        bank_account_id: int | None,
        paid_by_person_id: int | None,
        split_person_ids: list[int],
    ) -> None:
        if category_id is not None:
            if not category_repo.get_category_by_id(conn, category_id):
                raise AppError("CATEGORY_NOT_FOUND", f"Category with ID {category_id} does not exist.", 404)

        if bank_account_id is not None:
            if not account_repo.get_account_by_id(conn, bank_account_id):
                raise AppError("ACCOUNT_NOT_FOUND", f"Bank account with ID {bank_account_id} does not exist.", 404)

        if paid_by_person_id is not None:
            if not person_repo.get_person_by_id(conn, paid_by_person_id):
                raise AppError("PERSON_NOT_FOUND", f"Payer person with ID {paid_by_person_id} does not exist.", 404)

        for pid in split_person_ids:
            if not person_repo.get_person_by_id(conn, pid):
                raise AppError("PERSON_NOT_FOUND", f"Split person with ID {pid} does not exist.", 404)

    @staticmethod
    def _apply_bank_balance_delta(
        conn: sqlite3.Connection,
        bank_account_id: int | None,
        tx_type: str,
        amount: float,
        paid_by_person_id: int | None,
        is_reversal: bool = False,
    ) -> None:
        """Synchronizes bank account balance for Self-paid expenses and all incomes."""
        if not bank_account_id:
            return
        # When another person pays an EXPENSE, Self's bank account is not debited.
        # For INCOME (including repayments from a person), Self's bank account IS credited.
        if tx_type == "EXPENSE" and paid_by_person_id is not None:
            return

        multiplier = -1.0 if is_reversal else 1.0
        delta = -amount if tx_type == "EXPENSE" else amount
        account_repo.adjust_balance(conn, bank_account_id, round(delta * multiplier, 2))

    @staticmethod
    def create_transaction(conn: sqlite3.Connection, data: TransactionCreate) -> TransactionResponse:
        with conn:
            split_pids = [s.person_id for s in data.splits]
            TransactionService._validate_foreign_keys(
                conn,
                data.category_id,
                data.bank_account_id,
                data.paid_by_person_id,
                split_pids,
            )

            splits_data = [s.model_dump() for s in data.splits]
            tx_row = transaction_repo.create_transaction(
                conn,
                tx_type=data.type,
                amount=data.amount,
                my_share_amount=data.my_share_amount,
                description=data.description,
                transaction_at=data.transaction_at,
                category_id=data.category_id,
                bank_account_id=data.bank_account_id,
                paid_by_person_id=data.paid_by_person_id,
                splits=splits_data,
            )

            TransactionService._apply_bank_balance_delta(
                conn,
                bank_account_id=data.bank_account_id,
                tx_type=data.type,
                amount=data.amount,
                paid_by_person_id=data.paid_by_person_id,
                is_reversal=False,
            )

            splits = transaction_repo.get_splits_for_transaction(conn, tx_row["id"])
            return TransactionResponse(
                **dict(tx_row),
                splits=[SplitResponse(**s) for s in splits],
            )

    @staticmethod
    def get_transaction(conn: sqlite3.Connection, tx_id: int) -> TransactionResponse:
        tx = transaction_repo.get_transaction_by_id(conn, tx_id)
        if not tx:
            raise AppError("TRANSACTION_NOT_FOUND", f"Transaction with ID {tx_id} not found.", 404)
        splits = transaction_repo.get_splits_for_transaction(conn, tx_id)
        return TransactionResponse(**dict(tx), splits=[SplitResponse(**s) for s in splits])

    @staticmethod
    def list_transactions(
        conn: sqlite3.Connection,
        tx_type: str | None = None,
        category_id: int | None = None,
        bank_account_id: int | None = None,
        bank_filter: str | None = None,
        person_id: int | None = None,
        paid_by: str | None = None,
        split_person_id: int | None = None,
        has_splits: str | None = None,
        debt_filter: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        date_query: str | None = None,
        search_query: str | None = None,
        min_amount: float | None = None,
        max_amount: float | None = None,
        min_my_share: float | None = None,
        max_my_share: float | None = None,
        sort_by: str = "transaction_at",
        sort_order: str = "desc",
        page: int = 1,
        limit: int = 50,
    ) -> TransactionListResponse:
        offset = (page - 1) * limit
        rows, total = transaction_repo.list_transactions(
            conn,
            tx_type=tx_type,
            category_id=category_id,
            bank_account_id=bank_account_id,
            bank_filter=bank_filter,
            person_id=person_id,
            paid_by=paid_by,
            split_person_id=split_person_id,
            has_splits=has_splits,
            debt_filter=debt_filter,
            start_date=start_date,
            end_date=end_date,
            date_query=date_query,
            search_query=search_query,
            min_amount=min_amount,
            max_amount=max_amount,
            min_my_share=min_my_share,
            max_my_share=max_my_share,
            sort_by=sort_by,
            sort_order=sort_order,
            limit=limit,
            offset=offset,
        )

        items: list[TransactionResponse] = []
        for r in rows:
            splits = transaction_repo.get_splits_for_transaction(conn, r["id"])
            items.append(TransactionResponse(**dict(r), splits=[SplitResponse(**s) for s in splits]))

        return TransactionListResponse(
            items=items,
            total_count=total,
            page=page,
            limit=limit,
        )

    @staticmethod
    def update_transaction(
        conn: sqlite3.Connection, tx_id: int, data: TransactionUpdate
    ) -> TransactionResponse:
        with conn:
            existing = transaction_repo.get_transaction_by_id(conn, tx_id)
            if not existing:
                raise AppError("TRANSACTION_NOT_FOUND", f"Transaction with ID {tx_id} not found.", 404)

            fields_set = data.model_fields_set

            # Determine merged final state
            new_type = data.type if data.type is not None else existing["type"]
            new_amount = round(data.amount, 2) if data.amount is not None else float(existing["amount"])
            new_my_share = (
                round(data.my_share_amount, 2)
                if data.my_share_amount is not None
                else float(existing["my_share_amount"])
            )
            new_desc = (data.description if data.description is not None else existing["description"]).strip()
            new_tx_at = (data.transaction_at if data.transaction_at is not None else existing["transaction_at"]).strip()
            new_cat_id = data.category_id if data.category_id is not None else existing["category_id"]
            new_bank_id = (
                data.bank_account_id if "bank_account_id" in fields_set else existing["bank_account_id"]
            )
            new_paid_by = (
                data.paid_by_person_id if "paid_by_person_id" in fields_set else existing["paid_by_person_id"]
            )

            if not new_desc:
                raise AppError("INVALID_DESCRIPTION", "Description is required and cannot be blank.", 400)

            if new_my_share > new_amount + 0.01:
                raise AppError(
                    "INVALID_AMOUNT",
                    f"My Share ({new_my_share:.2f}) cannot exceed Total Amount ({new_amount:.2f}).",
                    400,
                )

            if (new_type == "INCOME" or new_paid_by is None) and new_bank_id is None:
                raise AppError(
                    "ACCOUNT_REQUIRED",
                    "Account / Card is required when Paid By is Self or for Income transactions.",
                    400,
                )

            existing_splits = transaction_repo.get_splits_for_transaction(conn, tx_id)
            effective_splits = (
                [s.model_dump() for s in data.splits]
                if data.splits is not None
                else [{"person_id": s["person_id"], "share_amount": s["share_amount"]} for s in existing_splits]
            )
            split_pids = [s["person_id"] for s in effective_splits]

            if len(split_pids) != len(set(split_pids)):
                raise AppError(
                    "INVALID_SPLITS",
                    "The same contact cannot be added multiple times in Splits. Please combine or remove duplicate rows.",
                    400,
                )

            if new_type == "INCOME" and len(effective_splits) > 0:
                raise AppError(
                    "INVALID_SPLITS",
                    "Splits are only supported for EXPENSE transactions. Remove Splits before switching Type to INCOME.",
                    400,
                )

            if new_paid_by is not None and new_paid_by in split_pids:
                raise AppError(
                    "INVALID_SPLITS",
                    "The contact selected in 'Paid By' cannot also appear in 'Splits' as owing a share.",
                    400,
                )

            split_total = round(sum(float(s["share_amount"]) for s in effective_splits), 2)
            combined = round(new_my_share + split_total, 2)

            if new_paid_by is None:
                if abs(combined - new_amount) > 0.01:
                    raise AppError(
                        "INVALID_SPLITS",
                        f"Your Share ({new_my_share:.2f}) + Split Shares ({split_total:.2f}) = {combined:.2f}, which must equal Total Amount ({new_amount:.2f}) when Paid By is Self.",
                        400,
                    )
            else:
                if combined > new_amount + 0.01:
                    raise AppError(
                        "INVALID_SPLITS",
                        f"Your Share ({new_my_share:.2f}) + Split Shares ({split_total:.2f}) = {combined:.2f}, which cannot exceed Total Amount ({new_amount:.2f}).",
                        400,
                    )

            splits_data = [s.model_dump() for s in data.splits] if data.splits is not None else None

            TransactionService._validate_foreign_keys(
                conn, new_cat_id, new_bank_id, new_paid_by, split_pids
            )

            # 1. Reverse old transaction bank balance effect
            TransactionService._apply_bank_balance_delta(
                conn,
                bank_account_id=existing["bank_account_id"],
                tx_type=existing["type"],
                amount=float(existing["amount"]),
                paid_by_person_id=existing["paid_by_person_id"],
                is_reversal=True,
            )

            # 2. Update transaction row and splits
            updated_tx = transaction_repo.update_transaction(
                conn,
                tx_id=tx_id,
                tx_type=new_type,
                amount=new_amount,
                my_share_amount=new_my_share,
                description=new_desc,
                transaction_at=new_tx_at,
                category_id=new_cat_id,
                bank_account_id=new_bank_id,
                paid_by_person_id=new_paid_by,
                splits=splits_data,
            )

            # 3. Apply new transaction bank balance effect
            TransactionService._apply_bank_balance_delta(
                conn,
                bank_account_id=new_bank_id,
                tx_type=new_type,
                amount=new_amount,
                paid_by_person_id=new_paid_by,
                is_reversal=False,
            )

            splits = transaction_repo.get_splits_for_transaction(conn, tx_id)
            return TransactionResponse(
                **dict(updated_tx),
                splits=[SplitResponse(**s) for s in splits],
            )

    @staticmethod
    def delete_transaction(conn: sqlite3.Connection, tx_id: int) -> None:
        with conn:
            existing = transaction_repo.get_transaction_by_id(conn, tx_id)
            if not existing:
                raise AppError("TRANSACTION_NOT_FOUND", f"Transaction with ID {tx_id} not found.", 404)

            TransactionService._apply_bank_balance_delta(
                conn,
                bank_account_id=existing["bank_account_id"],
                tx_type=existing["type"],
                amount=float(existing["amount"]),
                paid_by_person_id=existing["paid_by_person_id"],
                is_reversal=True,
            )

            transaction_repo.delete_transaction(conn, tx_id)
