import sqlite3
from typing import Any


def create_transfer(
    conn: sqlite3.Connection,
    from_account_id: int,
    to_account_id: int,
    amount: float,
    transfer_at: str,
    notes: str | None = None,
) -> sqlite3.Row:
    cursor = conn.execute(
        """
        INSERT INTO transfers (from_account_id, to_account_id, amount, transfer_at, notes)
        VALUES (?, ?, ROUND(?, 2), ?, ?)
        RETURNING id, from_account_id, to_account_id, amount, transfer_at, notes, created_at
        """,
        (from_account_id, to_account_id, amount, transfer_at, notes),
    )
    tx = cursor.fetchone()
    return get_transfer_by_id(conn, tx["id"])


def get_transfer_by_id(conn: sqlite3.Connection, transfer_id: int) -> sqlite3.Row | None:
    cursor = conn.execute(
        """
        SELECT t.id, t.from_account_id,
               CASE WHEN fa.deleted_at IS NULL THEN fa.bank_name ELSE fa.bank_name || ' (In Bin)' END AS from_account_name,
               t.to_account_id,
               CASE WHEN ta.deleted_at IS NULL THEN ta.bank_name ELSE ta.bank_name || ' (In Bin)' END AS to_account_name,
               t.amount, t.transfer_at, t.notes, t.created_at
        FROM transfers t
        JOIN bank_accounts fa ON t.from_account_id = fa.id
        JOIN bank_accounts ta ON t.to_account_id = ta.id
        WHERE t.id = ? AND t.deleted_at IS NULL
        """,
        (transfer_id,),
    )
    return cursor.fetchone()


def list_transfers(
    conn: sqlite3.Connection, account_id: int | None = None, limit: int = 50, offset: int = 0
) -> list[sqlite3.Row]:
    if account_id is not None:
        cursor = conn.execute(
            """
            SELECT t.id, t.from_account_id,
                   CASE WHEN fa.deleted_at IS NULL THEN fa.bank_name ELSE fa.bank_name || ' (In Bin)' END AS from_account_name,
                   t.to_account_id,
                   CASE WHEN ta.deleted_at IS NULL THEN ta.bank_name ELSE ta.bank_name || ' (In Bin)' END AS to_account_name,
                   t.amount, t.transfer_at, t.notes, t.created_at
            FROM transfers t
            JOIN bank_accounts fa ON t.from_account_id = fa.id
            JOIN bank_accounts ta ON t.to_account_id = ta.id
            WHERE t.deleted_at IS NULL AND (t.from_account_id = ? OR t.to_account_id = ?)
            ORDER BY t.transfer_at DESC, t.id DESC
            LIMIT ? OFFSET ?
            """,
            (account_id, account_id, limit, offset),
        )
    else:
        cursor = conn.execute(
            """
            SELECT t.id, t.from_account_id,
                   CASE WHEN fa.deleted_at IS NULL THEN fa.bank_name ELSE fa.bank_name || ' (In Bin)' END AS from_account_name,
                   t.to_account_id,
                   CASE WHEN ta.deleted_at IS NULL THEN ta.bank_name ELSE ta.bank_name || ' (In Bin)' END AS to_account_name,
                   t.amount, t.transfer_at, t.notes, t.created_at
            FROM transfers t
            JOIN bank_accounts fa ON t.from_account_id = fa.id
            JOIN bank_accounts ta ON t.to_account_id = ta.id
            WHERE t.deleted_at IS NULL
            ORDER BY t.transfer_at DESC, t.id DESC
            LIMIT ? OFFSET ?
            """,
            (limit, offset),
        )
    return cursor.fetchall()


def delete_transfer(conn: sqlite3.Connection, transfer_id: int) -> sqlite3.Row | None:
    row = get_transfer_by_id(conn, transfer_id)
    if row:
        conn.execute(
            """
            UPDATE transfers
            SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
            WHERE id = ? AND deleted_at IS NULL
            """,
            (transfer_id,),
        )
    return row
