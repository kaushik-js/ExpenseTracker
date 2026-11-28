import sqlite3
from fastapi import APIRouter, Depends, status

from app.core.database import get_db
from app.schemas.account import (
    BankAccountCreate,
    BankAccountListResponse,
    BankAccountResponse,
    BankAccountUpdate,
)
from app.services.account_service import AccountService

router = APIRouter(prefix="/accounts", tags=["Bank Accounts"])


@router.post("", response_model=BankAccountResponse, status_code=status.HTTP_201_CREATED)
def create_account(
    data: BankAccountCreate, conn: sqlite3.Connection = Depends(get_db)
) -> BankAccountResponse:
    return AccountService.create_account(conn, data)


@router.get("", response_model=BankAccountListResponse)
def list_accounts(conn: sqlite3.Connection = Depends(get_db)) -> BankAccountListResponse:
    return AccountService.list_accounts(conn)


@router.get("/{account_id}", response_model=BankAccountResponse)
def get_account(account_id: int, conn: sqlite3.Connection = Depends(get_db)) -> BankAccountResponse:
    return AccountService.get_account(conn, account_id)


@router.patch("/{account_id}", response_model=BankAccountResponse)
def update_account(
    account_id: int,
    data: BankAccountUpdate,
    conn: sqlite3.Connection = Depends(get_db),
) -> BankAccountResponse:
    return AccountService.update_account(conn, account_id, data)


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(account_id: int, conn: sqlite3.Connection = Depends(get_db)) -> None:
    AccountService.delete_account(conn, account_id)
