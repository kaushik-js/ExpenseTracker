import sqlite3
from typing import Any


def _build_dashboard_filters(
    tx_type: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    category_id: int | None = None,
    bank_account_id: int | None = None,
    person_id: int | None = None,
    debt_filter: str | None = None,
    include_type_filter: bool = True,
) -> tuple[str, list[Any]]:
    conditions = ["t.deleted_at IS NULL"]
    params: list[Any] = []

    if include_type_filter and tx_type and tx_type != "ALL":
        conditions.append("t.type = ?")
        params.append(tx_type)
    if start_date:
        conditions.append("t.transaction_at >= ?")
        params.append(start_date)
    if end_date:
        end_val = f"{end_date}T23:59:59Z" if len(end_date) == 10 else end_date
        conditions.append("t.transaction_at <= ?")
        params.append(end_val)
    if category_id is not None:
        conditions.append("t.category_id = ?")
        params.append(category_id)
    if bank_account_id is not None:
        conditions.append("t.bank_account_id = ?")
        params.append(bank_account_id)
    if person_id is not None:
        conditions.append(
            """(
                t.paid_by_person_id = ?
                OR EXISTS (
                    SELECT 1 FROM transaction_splits s
                    WHERE s.transaction_id = t.id AND s.person_id = ?
                )
            )"""
        )
        params.extend([person_id, person_id])

    if debt_filter == "OWES_BY":
        conditions.append(
            """(
                t.paid_by_person_id IS NULL
                AND EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id)
            )"""
        )
    elif debt_filter == "I_OWES":
        conditions.append("(t.paid_by_person_id IS NOT NULL AND t.my_share_amount > 0)")

    return " AND ".join(conditions), params


def get_dashboard_totals(
    conn: sqlite3.Connection,
    tx_type: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    category_id: int | None = None,
    bank_account_id: int | None = None,
    person_id: int | None = None,
    debt_filter: str | None = None,
) -> dict[str, float]:
    where_clause, params = _build_dashboard_filters(
        tx_type=tx_type,
        start_date=start_date,
        end_date=end_date,
        category_id=category_id,
        bank_account_id=bank_account_id,
        person_id=person_id,
        debt_filter=debt_filter,
        include_type_filter=True,
    )

    cursor = conn.execute(
        f"""
        SELECT
            ROUND(COALESCE(SUM(CASE WHEN t.type = 'INCOME'  THEN t.amount ELSE 0.0 END), 0.0), 2) AS total_income,
            ROUND(COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN t.amount ELSE 0.0 END), 0.0), 2) AS total_expense
        FROM transactions t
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
    tx_type: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    category_id: int | None = None,
    bank_account_id: int | None = None,
    person_id: int | None = None,
    debt_filter: str | None = None,
) -> list[dict[str, Any]]:
    if granularity == "daily":
        date_expr = "strftime('%Y-%m-%d', t.transaction_at)"
    elif granularity == "yearly":
        date_expr = "strftime('%Y', t.transaction_at)"
    else:
        date_expr = "strftime('%Y-%m', t.transaction_at)"

    where_clause, params = _build_dashboard_filters(
        tx_type=tx_type,
        start_date=start_date,
        end_date=end_date,
        category_id=category_id,
        bank_account_id=bank_account_id,
        person_id=person_id,
        debt_filter=debt_filter,
        include_type_filter=True,
    )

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
    category_id: int | None = None,
    bank_account_id: int | None = None,
    person_id: int | None = None,
    debt_filter: str | None = None,
) -> list[dict[str, Any]]:
    base_where, params = _build_dashboard_filters(
        start_date=start_date,
        end_date=end_date,
        category_id=category_id,
        bank_account_id=bank_account_id,
        person_id=person_id,
        debt_filter=debt_filter,
        include_type_filter=False,
    )
    where_clause = f"t.type = 'EXPENSE' AND {base_where}"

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
