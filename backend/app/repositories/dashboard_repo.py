import sqlite3
from typing import Any


def get_dashboard_totals(
    conn: sqlite3.Connection,
    start_date: str | None = None,
    end_date: str | None = None,
    category_id: int | None = None,
    bank_account_id: int | None = None,
) -> dict[str, float]:
    conditions = ["1=1"]
    params: list[Any] = []

    if start_date:
        conditions.append("transaction_at >= ?")
        params.append(start_date)
    if end_date:
        conditions.append("transaction_at <= ?")
        params.append(end_date)
    if category_id is not None:
        conditions.append("category_id = ?")
        params.append(category_id)
    if bank_account_id is not None:
        conditions.append("bank_account_id = ?")
        params.append(bank_account_id)

    where_clause = " AND ".join(conditions)

    cursor = conn.execute(
        f"""
        SELECT
            ROUND(COALESCE(SUM(CASE WHEN type = 'INCOME'  THEN amount ELSE 0.0 END), 0.0), 2) AS total_income,
            ROUND(COALESCE(SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0.0 END), 0.0), 2) AS total_expense
        FROM transactions
        WHERE {where_clause}
        """,
        params,
    )
    row = cursor.fetchone()
    inc = float(row["total_income"]) if row else 0.0
    exp = float(row["total_expense"]) if row else 0.0
    net = round(inc - exp, 2)

    return {
        "total_income": inc,
        "total_expense": exp,
        "net_cashflow": net,
    }


def get_time_series(
    conn: sqlite3.Connection,
    granularity: str = "monthly",
    start_date: str | None = None,
    end_date: str | None = None,
    category_id: int | None = None,
    bank_account_id: int | None = None,
    debt_filter: str | None = None,
) -> list[dict[str, Any]]:
    # SQLite strftime format based on granularity
    if granularity == "daily":
        date_expr = "strftime('%Y-%m-%d', t.transaction_at)"
    elif granularity == "yearly":
        date_expr = "strftime('%Y', t.transaction_at)"
    else:  # monthly default
        date_expr = "strftime('%Y-%m', t.transaction_at)"

    conditions = ["1=1"]
    params: list[Any] = []

    if start_date:
        conditions.append("t.transaction_at >= ?")
        params.append(start_date)
    if end_date:
        conditions.append("t.transaction_at <= ?")
        params.append(end_date)
    if category_id is not None:
        conditions.append("t.category_id = ?")
        params.append(category_id)
    if bank_account_id is not None:
        conditions.append("t.bank_account_id = ?")
        params.append(bank_account_id)

    if debt_filter == "OWES_BY":
        conditions.append(
            """(
                t.paid_by_person_id IS NULL
                AND EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id)
            )"""
        )
    elif debt_filter == "I_OWES":
        conditions.append("(t.paid_by_person_id IS NOT NULL AND t.my_share_amount > 0)")

    where_clause = " AND ".join(conditions)

    cursor = conn.execute(
        f"""
        SELECT
            {date_expr} AS period,
            ROUND(COALESCE(SUM(CASE WHEN t.type = 'INCOME'  THEN t.amount ELSE 0.0 END), 0.0), 2) AS income,
            ROUND(COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN t.amount ELSE 0.0 END), 0.0), 2) AS expense
        FROM transactions t
        WHERE {where_clause}
        GROUP BY period
        ORDER BY period ASC
        """,
        params,
    )

    results = []
    for row in cursor.fetchall():
        period = row["period"]
        if period:
            inc = float(row["income"])
            exp = float(row["expense"])
            results.append(
                {
                    "period": period,
                    "income": inc,
                    "expense": exp,
                    "net": round(inc - exp, 2),
                }
            )
    return results


def get_category_breakdown(
    conn: sqlite3.Connection,
    start_date: str | None = None,
    end_date: str | None = None,
    bank_account_id: int | None = None,
) -> list[dict[str, Any]]:
    conditions = ["t.type = 'EXPENSE'"]
    params: list[Any] = []

    if start_date:
        conditions.append("t.transaction_at >= ?")
        params.append(start_date)
    if end_date:
        conditions.append("t.transaction_at <= ?")
        params.append(end_date)
    if bank_account_id is not None:
        conditions.append("t.bank_account_id = ?")
        params.append(bank_account_id)

    where_clause = " AND ".join(conditions)

    # 1. Total expense for percentage calculation
    tot_cursor = conn.execute(
        f"""
        SELECT ROUND(COALESCE(SUM(t.amount), 0.0), 2) AS grand_total
        FROM transactions t
        WHERE {where_clause}
        """,
        params,
    )
    grand_total = float(tot_cursor.fetchone()["grand_total"])

    cursor = conn.execute(
        f"""
        SELECT
            c.id AS category_id,
            c.name AS category_name,
            ROUND(COALESCE(SUM(t.amount), 0.0), 2) AS total,
            COUNT(t.id) AS tx_count
        FROM transactions t
        JOIN categories c ON t.category_id = c.id
        WHERE {where_clause}
        GROUP BY c.id, c.name
        ORDER BY total DESC
        """,
        params,
    )

    results = []
    for row in cursor.fetchall():
        tot = float(row["total"])
        pct = round((tot / grand_total * 100.0), 2) if grand_total > 0 else 0.0
        results.append(
            {
                "category_id": row["category_id"],
                "category_name": row["category_name"],
                "total": tot,
                "percentage": pct,
                "tx_count": row["tx_count"],
            }
        )
    return results
