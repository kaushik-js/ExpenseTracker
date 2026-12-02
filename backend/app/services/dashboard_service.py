import sqlite3
from app.repositories import (
    account_repo,
    dashboard_repo,
    person_repo,
    transaction_repo,
)
from app.schemas.dashboard import (
    CategoryBreakdownPoint,
    DashboardKPIs,
    MainDashboardResponse,
    TimeSeriesPoint,
)
from app.schemas.transaction import SplitResponse, TransactionResponse


class DashboardService:
    @staticmethod
    def get_main_dashboard(
        conn: sqlite3.Connection,
        granularity: str = "monthly",
        tx_type: str | None = None,
        category_id: int | None = None,
        bank_account_id: int | None = None,
        person_id: int | None = None,
        debt_filter: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        sort_by: str = "transaction_at",
        sort_order: str = "desc",
    ) -> MainDashboardResponse:
        # 1. Totals from transactions
        tx_totals = dashboard_repo.get_dashboard_totals(
            conn,
            tx_type=tx_type,
            start_date=start_date,
            end_date=end_date,
            category_id=category_id,
            bank_account_id=bank_account_id,
            person_id=person_id,
            debt_filter=debt_filter,
        )

        # 2. People debt balances (filtered to person_id if specified)
        if person_id is not None:
            b = person_repo.get_person_balance_breakdown(conn, person_id)
            net = b["net_balance"]
            total_owes_by_others = round(net, 2) if net > 0 else 0.0
            total_i_owe_others = round(abs(net), 2) if net < 0 else 0.0
        else:
            total_owes_by_others, total_i_owe_others = person_repo.get_all_people_debt_aggregates(conn)

        # 3. Bank balance
        total_bank_balance = account_repo.get_total_bank_balance(conn)

        kpis = DashboardKPIs(
            total_income=tx_totals["total_income"],
            total_expense=tx_totals["total_expense"],
            net_cashflow=tx_totals["net_cashflow"],
            total_owes_by_others=total_owes_by_others,
            total_i_owe_others=total_i_owe_others,
            total_bank_balance=total_bank_balance,
        )

        # 4. Time series points
        ts_data = dashboard_repo.get_time_series(
            conn,
            granularity=granularity,
            tx_type=tx_type,
            start_date=start_date,
            end_date=end_date,
            category_id=category_id,
            bank_account_id=bank_account_id,
            person_id=person_id,
            debt_filter=debt_filter,
        )
        time_series = [TimeSeriesPoint(**p) for p in ts_data]

        # 5. Category breakdown
        cat_data = dashboard_repo.get_category_breakdown(
            conn,
            start_date=start_date,
            end_date=end_date,
            category_id=category_id,
            bank_account_id=bank_account_id,
            person_id=person_id,
            debt_filter=debt_filter,
        )
        category_breakdown = [CategoryBreakdownPoint(**c) for c in cat_data]

        # 6. Recent transactions matching filters
        rows, _ = transaction_repo.list_transactions(
            conn,
            tx_type=tx_type,
            category_id=category_id,
            bank_account_id=bank_account_id,
            person_id=person_id,
            debt_filter=debt_filter,
            start_date=start_date,
            end_date=end_date,
            sort_by=sort_by,
            sort_order=sort_order,
            limit=25,
            offset=0,
        )
        recent_txs: list[TransactionResponse] = []
        for r in rows:
            splits = transaction_repo.get_splits_for_transaction(conn, r["id"])
            recent_txs.append(TransactionResponse(**dict(r), splits=[SplitResponse(**s) for s in splits]))

        return MainDashboardResponse(
            filters_applied={
                "granularity": granularity,
                "type": tx_type or "ALL",
                "category_id": category_id,
                "bank_account_id": bank_account_id,
                "person_id": person_id,
                "debt_filter": debt_filter or "ALL",
                "start_date": start_date,
                "end_date": end_date,
                "sort_by": sort_by,
                "sort_order": sort_order,
            },
            kpis=kpis,
            time_series=time_series,
            category_breakdown=category_breakdown,
            recent_transactions=recent_txs,
        )
