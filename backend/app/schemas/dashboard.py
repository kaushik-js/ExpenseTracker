from pydantic import BaseModel
from app.schemas.transaction import TransactionResponse


class DashboardKPIs(BaseModel):
    total_income: float
    total_expense: float
    net_cashflow: float
    total_owes_by_others: float
    total_i_owe_others: float
    total_bank_balance: float
    total_my_share: float = 0.0
    total_split_share: float = 0.0


class TimeSeriesPoint(BaseModel):
    period: str
    income: float
    expense: float
    net: float


class CategoryBreakdownPoint(BaseModel):
    category_id: int
    category_name: str
    total: float
    percentage: float
    tx_count: int


class AccountBreakdownPoint(BaseModel):
    account_name: str
    total: float
    tx_count: int


class MainDashboardResponse(BaseModel):
    filters_applied: dict
    kpis: DashboardKPIs
    time_series: list[TimeSeriesPoint]
    category_breakdown: list[CategoryBreakdownPoint]
    account_breakdown: list[AccountBreakdownPoint] = []
    recent_transactions: list[TransactionResponse]
