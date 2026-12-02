import sqlite3
from typing import Literal
from fastapi import APIRouter, Depends, Query, status

from app.core.database import get_db
from app.schemas.transaction import (
    TransactionCreate,
    TransactionListResponse,
    TransactionResponse,
    TransactionUpdate,
)
from app.services.transaction_service import TransactionService

router = APIRouter(prefix="/transactions", tags=["Transactions"])


@router.post("", response_model=TransactionResponse, status_code=status.HTTP_201_CREATED)
def create_transaction(
    data: TransactionCreate, conn: sqlite3.Connection = Depends(get_db)
) -> TransactionResponse:
    return TransactionService.create_transaction(conn, data)


@router.get("", response_model=TransactionListResponse)
def list_transactions(
    type: Literal["EXPENSE", "INCOME", "ALL"] = Query(default="ALL"),
    category_id: int | None = Query(default=None),
    bank_account_id: int | None = Query(default=None),
    bank_filter: Literal["NONE"] | None = Query(default=None),
    person_id: int | None = Query(default=None),
    paid_by: str | None = Query(default=None, description="'SELF', 'OTHERS', person ID, or payer name"),
    split_person_id: int | None = Query(default=None),
    has_splits: Literal["YES", "NO"] | None = Query(default=None),
    debt_filter: Literal["OWES_BY", "I_OWES", "ALL"] | None = Query(default=None),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    date_query: str | None = Query(default=None),
    q: str | None = Query(default=None),
    min_amount: float | None = Query(default=None),
    max_amount: float | None = Query(default=None),
    min_my_share: float | None = Query(default=None),
    max_my_share: float | None = Query(default=None),
    sort_by: Literal[
        "transaction_at",
        "description",
        "category_name",
        "paid_by_person_name",
        "bank_name",
        "amount",
        "my_share_amount",
        "splits_total",
        "type",
    ] = Query(default="transaction_at"),
    sort_order: Literal["asc", "desc"] = Query(default="desc"),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=100),
    conn: sqlite3.Connection = Depends(get_db),
) -> TransactionListResponse:
    return TransactionService.list_transactions(
        conn,
        tx_type=type,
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
        search_query=q,
        min_amount=min_amount,
        max_amount=max_amount,
        min_my_share=min_my_share,
        max_my_share=max_my_share,
        sort_by=sort_by,
        sort_order=sort_order,
        page=page,
        limit=limit,
    )


@router.get("/{tx_id}", response_model=TransactionResponse)
def get_transaction(tx_id: int, conn: sqlite3.Connection = Depends(get_db)) -> TransactionResponse:
    return TransactionService.get_transaction(conn, tx_id)


@router.put("/{tx_id}", response_model=TransactionResponse)
def update_transaction(
    tx_id: int,
    data: TransactionUpdate,
    conn: sqlite3.Connection = Depends(get_db),
) -> TransactionResponse:
    return TransactionService.update_transaction(conn, tx_id, data)


@router.delete("/{tx_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(tx_id: int, conn: sqlite3.Connection = Depends(get_db)) -> None:
    TransactionService.delete_transaction(conn, tx_id)
