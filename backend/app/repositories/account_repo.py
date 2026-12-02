import sqlite3
from typing import Any


def create_account(
    conn: sqlite3.Connection,
    bank_name: str,
    account_number: str,
    account_type: str,
    current_balance: float,
) -> sqlite3.Row:
    cursor = conn.execute(
        """
        INSERT INTO bank_accounts (bank_name, account_number, account_type, current_balance)
        VALUES (?, ?, ?, ROUND(?, 2))
        RETURNING id, bank_name, account_number, account_type, current_balance, created_at, updated_at
        """,
        (bank_name, account_number, account_type, current_balance),
    )
    return cursor.fetchone()


def get_account_by_id(conn: sqlite3.Connection, account_id: int) -> sqlite3.Row | None:
    cursor = conn.execute(
        """
        SELECT id, bank_name, account_number, account_type, current_balance, created_at, updated_at
        FROM bank_accounts
        WHERE id = ? AND deleted_at IS NULL
        """,
        (account_id,),
    )
    return cursor.fetchone()


def get_all_accounts(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    cursor = conn.execute(
        """
        SELECT id, bank_name, account_number, account_type, current_balance, created_at, updated_at
        FROM bank_accounts
        WHERE deleted_at IS NULL
        ORDER BY id ASC
        """
    )
    return cursor.fetchall()


def update_account(
    conn: sqlite3.Connection,
    account_id: int,
    bank_name: str | None = None,
    account_number: str | None = None,
    account_type: str | None = None,
    current_balance: float | None = None,
) -> sqlite3.Row | None:
    fields = []
    values: list[Any] = []
    if bank_name is not None:
        fields.append("bank_name = ?")
        values.append(bank_name)
    if account_number is not None:
        fields.append("account_number = ?")
        values.append(account_number)
    if account_type is not None:
        fields.append("account_type = ?")
        values.append(account_type)
    if current_balance is not None:
        fields.append("current_balance = ROUND(?, 2)")
        values.append(current_balance)

    if not fields:
        return get_account_by_id(conn, account_id)

    fields.append("updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))")
    values.append(account_id)

    cursor = conn.execute(
        f"""
        UPDATE bank_accounts
        SET {', '.join(fields)}
        WHERE id = ? AND deleted_at IS NULL
        RETURNING id, bank_name, account_number, account_type, current_balance, created_at, updated_at
        """,
        values,
    )
    return cursor.fetchone()


def adjust_balance(conn: sqlite3.Connection, account_id: int, delta: float) -> None:
    conn.execute(
        """
        UPDATE bank_accounts
        SET current_balance = ROUND(current_balance + ?, 2),
            updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
        WHERE id = ?
        """,
        (delta, account_id),
    )


def delete_account(conn: sqlite3.Connection, account_id: int) -> bool:
    cursor = conn.execute(
        """
        UPDATE bank_accounts
        SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
            updated_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
        WHERE id = ? AND deleted_at IS NULL
        """,
        (account_id,),
    )
    return cursor.rowcount > 0


def get_total_bank_balance(conn: sqlite3.Connection) -> float:
    cursor = conn.execute(
        "SELECT ROUND(COALESCE(SUM(current_balance), 0.0), 2) AS total FROM bank_accounts WHERE deleted_at IS NULL"
    )
    row = cursor.fetchone()
    return float(row["total"]) if row else 0.0
