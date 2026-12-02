import sqlite3
from typing import Any


def create_settlement(
    conn: sqlite3.Connection,
    person_id: int,
    direction: str,
    amount: float,
    bank_account_id: int | None = None,
    note: str | None = None,
    settled_at: str | None = None,
) -> sqlite3.Row:
    cursor = conn.execute(
        """
        INSERT INTO settlements (person_id, direction, amount, bank_account_id, note, settled_at)
        VALUES (?, ?, ROUND(?, 2), ?, ?, COALESCE(?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')))
        RETURNING id, person_id, direction, amount, bank_account_id, note, settled_at, created_at
        """,
        (person_id, direction, amount, bank_account_id, note, settled_at),
    )
    return cursor.fetchone()


def get_settlement_by_id(conn: sqlite3.Connection, settlement_id: int) -> sqlite3.Row | None:
    cursor = conn.execute(
        """
        SELECT s.id, s.person_id, p.name AS person_name, s.direction, s.amount,
               CASE WHEN b.deleted_at IS NULL THEN s.bank_account_id ELSE NULL END AS bank_account_id,
               CASE WHEN b.deleted_at IS NULL THEN b.bank_name ELSE NULL END AS bank_name,
               s.settled_at, s.note, s.created_at
        FROM settlements s
        JOIN persons p ON s.person_id = p.id
        LEFT JOIN bank_accounts b ON s.bank_account_id = b.id
        WHERE s.id = ? AND s.deleted_at IS NULL
        """,
        (settlement_id,),
    )
    return cursor.fetchone()


def list_settlements(conn: sqlite3.Connection, person_id: int | None = None) -> list[sqlite3.Row]:
    if person_id is not None:
        cursor = conn.execute(
            """
            SELECT s.id, s.person_id, p.name AS person_name, s.direction, s.amount,
                   CASE WHEN b.deleted_at IS NULL THEN s.bank_account_id ELSE NULL END AS bank_account_id,
                   CASE WHEN b.deleted_at IS NULL THEN b.bank_name ELSE NULL END AS bank_name,
                   s.settled_at, s.note, s.created_at
            FROM settlements s
            JOIN persons p ON s.person_id = p.id
            LEFT JOIN bank_accounts b ON s.bank_account_id = b.id
            WHERE s.deleted_at IS NULL AND s.person_id = ?
            ORDER BY s.settled_at DESC, s.id DESC
            """,
            (person_id,),
        )
    else:
        cursor = conn.execute(
            """
            SELECT s.id, s.person_id, p.name AS person_name, s.direction, s.amount,
                   CASE WHEN b.deleted_at IS NULL THEN s.bank_account_id ELSE NULL END AS bank_account_id,
                   CASE WHEN b.deleted_at IS NULL THEN b.bank_name ELSE NULL END AS bank_name,
                   s.settled_at, s.note, s.created_at
            FROM settlements s
            JOIN persons p ON s.person_id = p.id
            LEFT JOIN bank_accounts b ON s.bank_account_id = b.id
            WHERE s.deleted_at IS NULL
            ORDER BY s.settled_at DESC, s.id DESC
            """
        )
    return cursor.fetchall()


def delete_settlement(conn: sqlite3.Connection, settlement_id: int) -> sqlite3.Row | None:
    row = get_settlement_by_id(conn, settlement_id)
    if row:
        conn.execute(
            """
            UPDATE settlements
            SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
            WHERE id = ? AND deleted_at IS NULL
            """,
            (settlement_id,),
        )
    return row
