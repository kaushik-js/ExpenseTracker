import sqlite3
from app.core.exceptions import AppError
from app.repositories import account_repo
from app.schemas.account import (
    BankAccountCreate,
    BankAccountListResponse,
    BankAccountResponse,
    BankAccountUpdate,
)


class AccountService:
    @staticmethod
    def create_account(conn: sqlite3.Connection, data: BankAccountCreate) -> BankAccountResponse:
        with conn:
            row = account_repo.create_account(
                conn,
                bank_name=data.bank_name,
                account_number=data.account_number,
                account_type=data.account_type,
                current_balance=data.current_balance,
            )
        return BankAccountResponse(**dict(row))

    @staticmethod
    def get_account(conn: sqlite3.Connection, account_id: int) -> BankAccountResponse:
        row = account_repo.get_account_by_id(conn, account_id)
        if not row:
            raise AppError("ACCOUNT_NOT_FOUND", f"Bank account with ID {account_id} not found.", 404)
        return BankAccountResponse(**dict(row))

    @staticmethod
    def list_accounts(conn: sqlite3.Connection) -> BankAccountListResponse:
        rows = account_repo.get_all_accounts(conn)
        total = account_repo.get_total_bank_balance(conn)
        items = [BankAccountResponse(**dict(r)) for r in rows]
        return BankAccountListResponse(items=items, total_balance=total)

    @staticmethod
    def update_account(
        conn: sqlite3.Connection, account_id: int, data: BankAccountUpdate
    ) -> BankAccountResponse:
        with conn:
            existing = account_repo.get_account_by_id(conn, account_id)
            if not existing:
                raise AppError("ACCOUNT_NOT_FOUND", f"Bank account with ID {account_id} not found.", 404)
            row = account_repo.update_account(
                conn,
                account_id=account_id,
                bank_name=data.bank_name,
                account_number=data.account_number,
                account_type=data.account_type,
                current_balance=data.current_balance,
            )
        return BankAccountResponse(**dict(row))

    @staticmethod
    def delete_account(conn: sqlite3.Connection, account_id: int) -> None:
        with conn:
            existing = account_repo.get_account_by_id(conn, account_id)
            if not existing:
                raise AppError("ACCOUNT_NOT_FOUND", f"Bank account with ID {account_id} not found.", 404)
            account_repo.delete_account(conn, account_id)
