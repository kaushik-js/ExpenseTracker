import sqlite3
from typing import Any


def get_profile(conn: sqlite3.Connection) -> sqlite3.Row:
    cursor = conn.execute(
        """
        SELECT id, name, email, phone, currency, bin_retention_days, created_at, updated_at
        FROM user_profile
        ORDER BY id ASC
        LIMIT 1
        """
    )
    row = cursor.fetchone()
    if not row:
        conn.execute(
            """
            INSERT INTO user_profile (id, name, email, phone, currency, bin_retention_days)
            VALUES (1, 'User', '', '', 'INR', 7)
            """
        )
        return get_profile(conn)
    return row


def update_profile(
    conn: sqlite3.Connection,
    name: str | None = None,
    email: str | None = None,
    phone: str | None = None,
    currency: str | None = None,
    bin_retention_days: int | None = None,
) -> sqlite3.Row:
    current = get_profile(conn)

    fields = []
    values: list[Any] = []
    if name is not None:
        fields.append("name = ?")
        values.append(name.strip())
    if email is not None:
        fields.append("email = ?")
        values.append(email.strip())
    if phone is not None:
        fields.append("phone = ?")
        values.append(phone.strip())
    if currency is not None:
        fields.append("currency = ?")
        values.append(currency)
    if bin_retention_days is not None:
        fields.append("bin_retention_days = ?")
        values.append(bin_retention_days)

    if not fields:
        return current

    fields.append("updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))")
    values.append(current["id"])

    cursor = conn.execute(
        f"""
        UPDATE user_profile
        SET {', '.join(fields)}
        WHERE id = ?
        RETURNING id, name, email, phone, currency, bin_retention_days, created_at, updated_at
        """,
        values,
    )
    return cursor.fetchone()


def delete_profile_and_all_data(conn: sqlite3.Connection) -> None:
    from app.core.database import DEFAULT_CATEGORIES

    conn.execute("DELETE FROM transaction_splits;")
    conn.execute("DELETE FROM transactions;")
    conn.execute("DELETE FROM settlements;")
    conn.execute("DELETE FROM transfers;")
    conn.execute("DELETE FROM bank_accounts;")
    conn.execute("DELETE FROM persons;")
    conn.execute("DELETE FROM categories;")
    conn.execute("DELETE FROM user_profile;")

    conn.executemany(
        "INSERT OR IGNORE INTO categories (name, type, icon) VALUES (?, ?, ?)",
        DEFAULT_CATEGORIES,
    )
    conn.execute(
        """
        INSERT INTO user_profile (id, name, email, phone, currency, bin_retention_days)
        VALUES (1, 'User', '', '', 'INR', 7)
        """
    )
