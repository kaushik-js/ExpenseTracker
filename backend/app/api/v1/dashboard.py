import sqlite3
from typing import Literal
from fastapi import APIRouter, Depends, Query

from app.core.database import get_db
from app.schemas.dashboard import MainDashboardResponse
from app.services.dashboard_service import DashboardService

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


@router.get("", response_model=MainDashboardResponse)
def get_dashboard(
    granularity: Literal["daily", "monthly", "yearly"] = Query(default="monthly"),
    type: Literal["EXPENSE", "INCOME", "ALL"] = Query(default="ALL"),
    category_id: int | None = Query(default=None),
    bank_account_id: int | None = Query(default=None),
    bank_filter: Literal["NONE"] | None = Query(default=None),
    person_id: int | None = Query(default=None),
    paid_by: str | None = Query(default=None),
    split_person_id: int | None = Query(default=None),
    has_splits: Literal["YES", "NO"] | None = Query(default=None),
    debt_filter: Literal["OWES_BY", "I_OWES", "ALL"] = Query(default="ALL"),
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
    conn: sqlite3.Connection = Depends(get_db),
) -> MainDashboardResponse:
    return DashboardService.get_main_dashboard(
        conn,
        granularity=granularity,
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
    )
