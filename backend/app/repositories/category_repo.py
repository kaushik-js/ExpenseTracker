import sqlite3


def get_all_categories(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    cursor = conn.execute(
        """
        SELECT id, name, type, icon
        FROM categories
        ORDER BY name ASC
        """
    )
    return cursor.fetchall()


def get_category_by_id(conn: sqlite3.Connection, category_id: int) -> sqlite3.Row | None:
    cursor = conn.execute(
        """
        SELECT id, name, type, icon
        FROM categories
        WHERE id = ?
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
