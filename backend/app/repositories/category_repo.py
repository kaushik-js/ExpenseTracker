import sqlite3
from typing import Any


def get_all_categories(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    cursor = conn.execute(
        """
        SELECT id, name, type, icon
        FROM categories
        WHERE deleted_at IS NULL
        ORDER BY name ASC
        """
    )
    return cursor.fetchall()


def get_category_by_id(conn: sqlite3.Connection, category_id: int) -> sqlite3.Row | None:
    cursor = conn.execute(
        """
        SELECT id, name, type, icon
        FROM categories
        WHERE id = ? AND deleted_at IS NULL
        """,
        (category_id,),
    )
    return cursor.fetchone()


def create_category(conn: sqlite3.Connection, name: str, cat_type: str, icon: str | None = None) -> sqlite3.Row:
    cursor = conn.execute(
        """
        INSERT INTO categories (name, type, icon)
        VALUES (?, ?, ?)
        RETURNING id, name, type, icon
        """,
        (name.strip(), cat_type, icon),
    )
    return cursor.fetchone()


def update_category(
    conn: sqlite3.Connection,
    category_id: int,
    name: str | None = None,
    cat_type: str | None = None,
    icon: str | None = None,
) -> sqlite3.Row | None:
    fields = []
    values: list[Any] = []
    if name is not None:
        fields.append("name = ?")
        values.append(name.strip())
    if cat_type is not None:
        fields.append("type = ?")
        values.append(cat_type)
    if icon is not None:
        fields.append("icon = ?")
        values.append(icon)

    if not fields:
        return get_category_by_id(conn, category_id)

    values.append(category_id)
    cursor = conn.execute(
        f"""
        UPDATE categories
        SET {', '.join(fields)}
        WHERE id = ? AND deleted_at IS NULL
        RETURNING id, name, type, icon
        """,
        values,
    )
    return cursor.fetchone()


def count_category_transactions(conn: sqlite3.Connection, category_id: int) -> int:
    cursor = conn.execute(
        "SELECT COUNT(*) AS count FROM transactions WHERE category_id = ? AND deleted_at IS NULL",
        (category_id,),
    )
    row = cursor.fetchone()
    return int(row["count"]) if row else 0


def delete_category(conn: sqlite3.Connection, category_id: int) -> bool:
    cursor = conn.execute(
        """
        UPDATE categories
        SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
        WHERE id = ? AND deleted_at IS NULL
        """,
        (category_id,),
    )
    return cursor.rowcount > 0
