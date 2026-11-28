import sqlite3
from app.core.exceptions import AppError
from app.repositories import account_repo, transfer_repo
from app.schemas.transfer import TransferCreate, TransferResponse


class TransferService:
    @staticmethod
    def create_transfer(conn: sqlite3.Connection, data: TransferCreate) -> TransferResponse:
        with conn:
            from_acc = account_repo.get_account_by_id(conn, data.from_account_id)
            if not from_acc:
                raise AppError("ACCOUNT_NOT_FOUND", f"Source account with ID {data.from_account_id} not found.", 404)

            to_acc = account_repo.get_account_by_id(conn, data.to_account_id)
            if not to_acc:
                raise AppError("ACCOUNT_NOT_FOUND", f"Destination account with ID {data.to_account_id} not found.", 404)

            # Atomic balance updates:
            # Debit source account
            account_repo.adjust_balance(conn, data.from_account_id, -data.amount)
            # Credit destination account
            account_repo.adjust_balance(conn, data.to_account_id, data.amount)

            row = transfer_repo.create_transfer(
                conn,
                from_account_id=data.from_account_id,
                to_account_id=data.to_account_id,
                amount=data.amount,
                transfer_at=data.transfer_at,
                notes=data.notes,
            )

        return TransferResponse(**dict(row))

    @staticmethod
    def list_transfers(
        conn: sqlite3.Connection, account_id: int | None = None, limit: int = 50, offset: int = 0
    ) -> list[TransferResponse]:
        rows = transfer_repo.list_transfers(conn, account_id=account_id, limit=limit, offset=offset)
        return [TransferResponse(**dict(r)) for r in rows]

    @staticmethod
    def delete_transfer(conn: sqlite3.Connection, transfer_id: int) -> None:
        with conn:
            existing = transfer_repo.get_transfer_by_id(conn, transfer_id)
            if not existing:
                raise AppError("TRANSFER_NOT_FOUND", f"Transfer with ID {transfer_id} not found.", 404)

            # Reverse balance effects:
            # Credit source account
            account_repo.adjust_balance(conn, existing["from_account_id"], float(existing["amount"]))
            # Debit destination account
            account_repo.adjust_balance(conn, existing["to_account_id"], -float(existing["amount"]))

            transfer_repo.delete_transfer(conn, transfer_id)
