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
    debt_filter: Literal["OWES_BY", "I_OWES", "ALL"] = Query(default="ALL"),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    conn: sqlite3.Connection = Depends(get_db),
) -> MainDashboardResponse:
    return DashboardService.get_main_dashboard(
        conn,
        granularity=granularity,
        tx_type=type,
        category_id=category_id,
        bank_account_id=bank_account_id,
        debt_filter=debt_filter,
        start_date=start_date,
        end_date=end_date,
    )
