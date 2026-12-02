import sqlite3
from typing import Any


SORT_COLUMN_MAP = {
    "transaction_at": "t.transaction_at",
    "description": "LOWER(t.description)",
    "category_name": "LOWER(c.name)",
    "paid_by_person_name": "LOWER(COALESCE(p.name, 'Self'))",
    "bank_name": "LOWER(COALESCE(b.bank_name, ''))",
    "amount": "t.amount",
    "my_share_amount": "t.my_share_amount",
    "splits_total": "(t.amount - t.my_share_amount)",
    "type": "t.type",
}


def create_transaction(
    conn: sqlite3.Connection,
    tx_type: str,
    amount: float,
    my_share_amount: float,
    description: str,
    transaction_at: str,
    category_id: int,
    bank_account_id: int | None = None,
    paid_by_person_id: int | None = None,
    splits: list[dict[str, Any]] | None = None,
) -> sqlite3.Row:
    cursor = conn.execute(
        """
        INSERT INTO transactions (
            type, amount, my_share_amount, description,
            transaction_at, category_id, bank_account_id, paid_by_person_id
        )
        VALUES (?, ROUND(?, 2), ROUND(?, 2), ?, ?, ?, ?, ?)
        RETURNING id, type, amount, my_share_amount, description,
                  transaction_at, category_id, bank_account_id, paid_by_person_id,
                  created_at, updated_at
        """,
        (
            tx_type,
            amount,
            my_share_amount,
            description,
            transaction_at,
            category_id,
            bank_account_id,
            paid_by_person_id,
        ),
    )
    tx = cursor.fetchone()
    tx_id = tx["id"]

    if splits:
        for split in splits:
            conn.execute(
                """
                INSERT INTO transaction_splits (transaction_id, person_id, share_amount)
                VALUES (?, ?, ROUND(?, 2))
                """,
                (tx_id, split["person_id"], split["share_amount"]),
            )

    return get_transaction_by_id(conn, tx_id)


def get_splits_for_transaction(conn: sqlite3.Connection, transaction_id: int) -> list[dict[str, Any]]:
    cursor = conn.execute(
        """
        SELECT s.id, s.person_id, p.name AS person_name, s.share_amount
        FROM transaction_splits s
        JOIN persons p ON s.person_id = p.id
        WHERE s.transaction_id = ?
        ORDER BY s.id ASC
        """,
        (transaction_id,),
    )
    return [
        {
            "id": row["id"],
            "person_id": row["person_id"],
            "person_name": row["person_name"],
            "share_amount": float(row["share_amount"]),
        }
        for row in cursor.fetchall()
    ]


def get_transaction_by_id(conn: sqlite3.Connection, transaction_id: int) -> sqlite3.Row | None:
    cursor = conn.execute(
        """
        SELECT t.id, t.type, t.amount, t.my_share_amount, t.description,
               t.transaction_at, t.category_id, c.name AS category_name,
               CASE WHEN b.deleted_at IS NULL THEN t.bank_account_id ELSE NULL END AS bank_account_id,
               CASE WHEN b.deleted_at IS NULL THEN b.bank_name ELSE NULL END AS bank_name,
               t.paid_by_person_id, p.name AS paid_by_person_name,
               t.created_at, t.updated_at
        FROM transactions t
        JOIN categories c ON t.category_id = c.id
        LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
        LEFT JOIN persons p ON t.paid_by_person_id = p.id
        WHERE t.id = ? AND t.deleted_at IS NULL
        """,
        (transaction_id,),
    )
    return cursor.fetchone()


def build_transaction_where_clause(
    tx_type: str | None = None,
    category_id: int | None = None,
    bank_account_id: int | None = None,
    bank_filter: str | None = None,
    person_id: int | None = None,
    paid_by: str | None = None,
    split_person_id: int | None = None,
    has_splits: str | None = None,
    debt_filter: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    date_query: str | None = None,
    search_query: str | None = None,
    min_amount: float | None = None,
    max_amount: float | None = None,
    min_my_share: float | None = None,
    max_my_share: float | None = None,
    include_type_filter: bool = True,
) -> tuple[str, list[Any]]:
    conditions = ["t.deleted_at IS NULL"]
    params: list[Any] = []

    if include_type_filter and tx_type and tx_type != "ALL":
        conditions.append("t.type = ?")
        params.append(tx_type)

    if category_id is not None:
        conditions.append("t.category_id = ?")
        params.append(category_id)

    if bank_account_id is not None:
        conditions.append("t.bank_account_id = ? AND b.deleted_at IS NULL")
        params.append(bank_account_id)
    elif bank_filter == "NONE":
        conditions.append("(t.bank_account_id IS NULL OR b.deleted_at IS NOT NULL)")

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

    if paid_by and paid_by != "ALL":
        if paid_by == "SELF":
            conditions.append("t.paid_by_person_id IS NULL")
        elif paid_by == "OTHERS":
            conditions.append("t.paid_by_person_id IS NOT NULL")
        elif paid_by.isdigit():
            conditions.append("t.paid_by_person_id = ?")
            params.append(int(paid_by))
        else:
            conditions.append("COALESCE(p.name, 'Self') LIKE ?")
            params.append(f"%{paid_by.strip()}%")

    if split_person_id is not None:
        conditions.append(
            """EXISTS (
                SELECT 1 FROM transaction_splits s
                WHERE s.transaction_id = t.id AND s.person_id = ?
            )"""
        )
        params.append(split_person_id)

    if has_splits == "YES":
        conditions.append("EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id)")
    elif has_splits == "NO":
        conditions.append("NOT EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id)")

    if debt_filter == "OWES_BY":
        conditions.append(
            """(
                t.paid_by_person_id IS NULL
                AND EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id)
            )"""
        )
    elif debt_filter == "I_OWES":
        conditions.append("(t.type = 'EXPENSE' AND t.paid_by_person_id IS NOT NULL AND t.my_share_amount > 0)")

    if start_date:
        conditions.append("t.transaction_at >= ?")
        params.append(start_date)

    if end_date:
        end_val = f"{end_date}T23:59:59Z" if len(end_date) == 10 else end_date
        conditions.append("t.transaction_at <= ?")
        params.append(end_val)

    if date_query and date_query.strip():
        conditions.append("t.transaction_at LIKE ?")
        params.append(f"{date_query.strip()}%")

    if search_query and search_query.strip():
        term = f"%{search_query.strip()}%"
        conditions.append("(t.description LIKE ? OR c.name LIKE ?)")
        params.extend([term, term])

    if min_amount is not None:
        conditions.append("t.amount >= ?")
        params.append(min_amount)
    if max_amount is not None:
        conditions.append("t.amount <= ?")
        params.append(max_amount)

    if min_my_share is not None:
        conditions.append("t.my_share_amount >= ?")
        params.append(min_my_share)
    if max_my_share is not None:
        conditions.append("t.my_share_amount <= ?")
        params.append(max_my_share)

    return " AND ".join(conditions), params


def list_transactions(
    conn: sqlite3.Connection,
    tx_type: str | None = None,
    category_id: int | None = None,
    bank_account_id: int | None = None,
    bank_filter: str | None = None,
    person_id: int | None = None,
    paid_by: str | None = None,
    split_person_id: int | None = None,
    has_splits: str | None = None,
    debt_filter: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    date_query: str | None = None,
    search_query: str | None = None,
    min_amount: float | None = None,
    max_amount: float | None = None,
    min_my_share: float | None = None,
    max_my_share: float | None = None,
    sort_by: str = "transaction_at",
    sort_order: str = "desc",
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[sqlite3.Row], int]:
    where_clause, params = build_transaction_where_clause(
        tx_type=tx_type,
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
        search_query=search_query,
        min_amount=min_amount,
        max_amount=max_amount,
        min_my_share=min_my_share,
        max_my_share=max_my_share,
        include_type_filter=True,
    )

    sort_expr = SORT_COLUMN_MAP.get(sort_by, "t.transaction_at")
    order_dir = "ASC" if sort_order.lower() == "asc" else "DESC"

    count_cursor = conn.execute(
        f"""
        SELECT COUNT(*) AS total
        FROM transactions t
        JOIN categories c ON t.category_id = c.id
        LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
        LEFT JOIN persons p ON t.paid_by_person_id = p.id
        WHERE {where_clause}
        """,
        params,
    )
    total_count = int(count_cursor.fetchone()["total"])

    data_cursor = conn.execute(
        f"""
        SELECT t.id, t.type, t.amount, t.my_share_amount, t.description,
               t.transaction_at, t.category_id, c.name AS category_name,
               CASE WHEN b.deleted_at IS NULL THEN t.bank_account_id ELSE NULL END AS bank_account_id,
               CASE WHEN b.deleted_at IS NULL THEN b.bank_name ELSE NULL END AS bank_name,
               t.paid_by_person_id, p.name AS paid_by_person_name,
               t.created_at, t.updated_at
        FROM transactions t
        JOIN categories c ON t.category_id = c.id
        LEFT JOIN bank_accounts b ON t.bank_account_id = b.id
        LEFT JOIN persons p ON t.paid_by_person_id = p.id
        WHERE {where_clause}
        ORDER BY {sort_expr} {order_dir}, t.id DESC
        LIMIT ? OFFSET ?
        """,
        params + [limit, offset],
    )
    rows = data_cursor.fetchall()
    return rows, total_count


def update_transaction(
    conn: sqlite3.Connection,
    tx_id: int,
    tx_type: str | None = None,
    amount: float | None = None,
    my_share_amount: float | None = None,
    description: str | None = None,
    transaction_at: str | None = None,
    category_id: int | None = None,
    bank_account_id: int | None = None,
    paid_by_person_id: int | None = None,
    splits: list[dict[str, Any]] | None = None,
) -> sqlite3.Row | None:
    fields = []
    values: list[Any] = []

    if tx_type is not None:
        fields.append("type = ?")
        values.append(tx_type)
    if amount is not None:
        fields.append("amount = ROUND(?, 2)")
        values.append(amount)
    if my_share_amount is not None:
        fields.append("my_share_amount = ROUND(?, 2)")
        values.append(my_share_amount)
    if description is not None:
        fields.append("description = ?")
        values.append(description)
    if transaction_at is not None:
        fields.append("transaction_at = ?")
        values.append(transaction_at)
    if category_id is not None:
        fields.append("category_id = ?")
        values.append(category_id)

    fields.append("bank_account_id = ?")
    values.append(bank_account_id)

    fields.append("paid_by_person_id = ?")
    values.append(paid_by_person_id)

    fields.append("updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))")
    values.append(tx_id)

    conn.execute(
        f"""
        UPDATE transactions
        SET {', '.join(fields)}
        WHERE id = ?
        """,
        values,
    )

    if splits is not None:
        conn.execute("DELETE FROM transaction_splits WHERE transaction_id = ?", (tx_id,))
        for split in splits:
            conn.execute(
                """
                INSERT INTO transaction_splits (transaction_id, person_id, share_amount)
                VALUES (?, ?, ROUND(?, 2))
                """,
                (tx_id, split["person_id"], split["share_amount"]),
            )

    return get_transaction_by_id(conn, tx_id)


def delete_transaction(conn: sqlite3.Connection, tx_id: int) -> bool:
    cursor = conn.execute(
        """
        UPDATE transactions
        SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
            updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
        WHERE id = ? AND deleted_at IS NULL
        """,
        (tx_id,),
    )
    return cursor.rowcount > 0
