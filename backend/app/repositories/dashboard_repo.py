import sqlite3
from typing import Any
from app.repositories import transaction_repo


def get_dashboard_totals(
    conn: sqlite3.Connection,
    filter_kwargs: dict[str, Any],
) -> dict[str, float]:
    where_clause, params = transaction_repo.build_transaction_where_clause(
        **filter_kwargs, include_type_filter=True
    )

    cursor = conn.execute(
        f"""
        SELECT
            ROUND(COALESCE(SUM(CASE WHEN t.type = 'INCOME'  THEN t.amount ELSE 0.0 END), 0.0), 2) AS total_income,
            ROUND(COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN t.amount ELSE 0.0 END), 0.0), 2) AS total_expense,
            ROUND(COALESCE(SUM(t.my_share_amount), 0.0), 2) AS total_my_share,
            ROUND(COALESCE(SUM(t.amount - t.my_share_amount), 0.0), 2) AS total_split_share
        FROM transactions t
        JOIN categories c ON t.category_id = c.id
        LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
        LEFT JOIN persons p ON t.paid_by_person_id = p.id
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
        "total_my_share": float(row["total_my_share"]) if row else 0.0,
        "total_split_share": float(row["total_split_share"]) if row else 0.0,
    }


def get_time_series(
    conn: sqlite3.Connection,
    granularity: str,
    filter_kwargs: dict[str, Any],
) -> list[dict[str, Any]]:
    if granularity == "daily":
        date_expr = "strftime('%Y-%m-%d', t.transaction_at)"
    elif granularity == "yearly":
        date_expr = "strftime('%Y', t.transaction_at)"
    else:
        date_expr = "strftime('%Y-%m', t.transaction_at)"

    where_clause, params = transaction_repo.build_transaction_where_clause(
        **filter_kwargs, include_type_filter=True
    )

    cursor = conn.execute(
        f"""
        SELECT
            {date_expr} AS period,
            ROUND(COALESCE(SUM(CASE WHEN t.type = 'INCOME'  THEN t.amount ELSE 0.0 END), 0.0), 2) AS income,
            ROUND(COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN t.amount ELSE 0.0 END), 0.0), 2) AS expense
        FROM transactions t
        JOIN categories c ON t.category_id = c.id
        LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
        LEFT JOIN persons p ON t.paid_by_person_id = p.id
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
    filter_kwargs: dict[str, Any],
) -> list[dict[str, Any]]:
    tx_type = filter_kwargs.get("tx_type")
    target_type = "INCOME" if tx_type == "INCOME" else "EXPENSE"

    base_where, params = transaction_repo.build_transaction_where_clause(
        **filter_kwargs, include_type_filter=False
    )
    where_clause = f"t.type = ? AND {base_where}"
    full_params = [target_type] + params

    tot_cursor = conn.execute(
        f"""
        SELECT ROUND(COALESCE(SUM(t.amount), 0.0), 2) AS grand_total
        FROM transactions t
        JOIN categories c ON t.category_id = c.id
        LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
        LEFT JOIN persons p ON t.paid_by_person_id = p.id
        WHERE {where_clause}
        """,
        full_params,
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
        LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
        LEFT JOIN persons p ON t.paid_by_person_id = p.id
        WHERE {where_clause}
        GROUP BY c.id, c.name
        ORDER BY total DESC
        """,
        full_params,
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


def get_account_breakdown(
    conn: sqlite3.Connection,
    filter_kwargs: dict[str, Any],
) -> list[dict[str, Any]]:
    where_clause, params = transaction_repo.build_transaction_where_clause(
        **filter_kwargs, include_type_filter=True
    )
    cursor = conn.execute(
        f"""
        SELECT
            CASE WHEN b.deleted_at IS NULL AND b.id IS NOT NULL THEN b.bank_name ELSE 'Unlinked / Other Paid' END AS account_name,
            ROUND(COALESCE(SUM(t.amount), 0.0), 2) AS total,
            COUNT(t.id) AS tx_count
        FROM transactions t
        JOIN categories c ON t.category_id = c.id
        LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
        LEFT JOIN persons p ON t.paid_by_person_id = p.id
        WHERE {where_clause}
        GROUP BY account_name
        ORDER BY total DESC
        """,
        params,
    )
    return [
        {
            "account_name": row["account_name"],
            "total": float(row["total"]),
            "tx_count": int(row["tx_count"]),
        }
        for row in cursor.fetchall()
    ]
