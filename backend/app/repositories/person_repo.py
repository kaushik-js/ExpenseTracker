import sqlite3
from typing import Any


def create_person(
    conn: sqlite3.Connection,
    name: str,
    phone: str | None = None,
    email: str | None = None,
    notes: str | None = None,
) -> sqlite3.Row:
    cursor = conn.execute(
        """
        INSERT INTO persons (name, phone, email, notes)
        VALUES (?, ?, ?, ?)
        RETURNING id, name, phone, email, notes, created_at
        """,
        (name.strip(), phone, email, notes),
    )
    return cursor.fetchone()


def get_person_by_id(conn: sqlite3.Connection, person_id: int) -> sqlite3.Row | None:
    cursor = conn.execute(
        """
        SELECT id, name, phone, email, notes, created_at
        FROM persons
        WHERE id = ? AND deleted_at IS NULL
        """,
        (person_id,),
    )
    return cursor.fetchone()


def search_persons(conn: sqlite3.Connection, query: str | None = None) -> list[sqlite3.Row]:
    if query and query.strip():
        term = f"%{query.strip()}%"
        cursor = conn.execute(
            """
            SELECT id, name, phone, email, notes, created_at
            FROM persons
            WHERE deleted_at IS NULL AND (name LIKE ? OR phone LIKE ? OR email LIKE ?)
            ORDER BY name ASC
            """,
            (term, term, term),
        )
    else:
        cursor = conn.execute(
            """
            SELECT id, name, phone, email, notes, created_at
            FROM persons
            WHERE deleted_at IS NULL
            ORDER BY name ASC
            """
        )
    return cursor.fetchall()


def update_person(
    conn: sqlite3.Connection,
    person_id: int,
    name: str | None = None,
    phone: str | None = None,
    email: str | None = None,
    notes: str | None = None,
) -> sqlite3.Row | None:
    fields = []
    values: list[Any] = []
    if name is not None:
        fields.append("name = ?")
        values.append(name.strip())
    if phone is not None:
        fields.append("phone = ?")
        values.append(phone)
    if email is not None:
        fields.append("email = ?")
        values.append(email)
    if notes is not None:
        fields.append("notes = ?")
        values.append(notes)

    if not fields:
        return get_person_by_id(conn, person_id)

    values.append(person_id)
    cursor = conn.execute(
        f"""
        UPDATE persons
        SET {', '.join(fields)}
        WHERE id = ? AND deleted_at IS NULL
        RETURNING id, name, phone, email, notes, created_at
        """,
        values,
    )
    return cursor.fetchone()


def has_active_person_references(conn: sqlite3.Connection, person_id: int) -> bool:
    tx_row = conn.execute(
        """
        SELECT 1
        FROM transactions t
        WHERE t.deleted_at IS NULL
          AND (
              t.paid_by_person_id = ?
              OR EXISTS (
                  SELECT 1 FROM transaction_splits s
                  WHERE s.transaction_id = t.id AND s.person_id = ?
              )
          )
        LIMIT 1
        """,
        (person_id, person_id),
    ).fetchone()
    if tx_row:
        return True

    settle_row = conn.execute(
        """
        SELECT 1
        FROM settlements
        WHERE deleted_at IS NULL AND person_id = ?
        LIMIT 1
        """,
        (person_id,),
    ).fetchone()
    return settle_row is not None


def delete_person(conn: sqlite3.Connection, person_id: int) -> bool:
    cursor = conn.execute(
        """
        UPDATE persons
        SET deleted_at = (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
        WHERE id = ? AND deleted_at IS NULL
        """,
        (person_id,),
    )
    return cursor.rowcount > 0


def get_person_balance_breakdown(conn: sqlite3.Connection, person_id: int) -> dict[str, float]:
    # 1. Total they owe me (Self paid, person is in splits, active transaction)
    cursor1 = conn.execute(
        """
        SELECT ROUND(COALESCE(SUM(s.share_amount), 0.0), 2) AS total
        FROM transaction_splits s
        JOIN transactions t ON s.transaction_id = t.id
        WHERE t.deleted_at IS NULL AND t.paid_by_person_id IS NULL AND s.person_id = ?
        """,
        (person_id,),
    )
    they_owe_me = float(cursor1.fetchone()["total"])

    # 2. Total I owe them (Expense where Person paid, my share is my_share_amount, active transaction)
    cursor2 = conn.execute(
        """
        SELECT ROUND(COALESCE(SUM(t.my_share_amount), 0.0), 2) AS total
        FROM transactions t
        WHERE t.deleted_at IS NULL AND t.type = 'EXPENSE' AND t.paid_by_person_id = ?
        """,
        (person_id,),
    )
    i_owe_them = float(cursor2.fetchone()["total"])

    # 3. Settled by them (Direct settlements RECEIVED_FROM_PERSON + INCOME transactions paid by this person)
    cursor3 = conn.execute(
        """
        SELECT ROUND(COALESCE(SUM(amount), 0.0), 2) AS total
        FROM settlements
        WHERE deleted_at IS NULL AND person_id = ? AND direction = 'RECEIVED_FROM_PERSON'
        """,
        (person_id,),
    )
    direct_settled_by_them = float(cursor3.fetchone()["total"])

    cursor3_income = conn.execute(
        """
        SELECT ROUND(COALESCE(SUM(t.amount), 0.0), 2) AS total
        FROM transactions t
        WHERE t.deleted_at IS NULL AND t.type = 'INCOME' AND t.paid_by_person_id = ?
        """,
        (person_id,),
    )
    income_settled_by_them = float(cursor3_income.fetchone()["total"])
    settled_by_them = round(direct_settled_by_them + income_settled_by_them, 2)

    # 4. Settled by me (Paid to person, active settlement)
    cursor4 = conn.execute(
        """
        SELECT ROUND(COALESCE(SUM(amount), 0.0), 2) AS total
        FROM settlements
        WHERE deleted_at IS NULL AND person_id = ? AND direction = 'PAID_TO_PERSON'
        """,
        (person_id,),
    )
    settled_by_me = float(cursor4.fetchone()["total"])

    net = round((they_owe_me - settled_by_them) - (i_owe_them - settled_by_me), 2)

    return {
        "they_owe_me": they_owe_me,
        "i_owe_them": i_owe_them,
        "settled_by_them": settled_by_them,
        "settled_by_me": settled_by_me,
        "net_balance": net,
    }


def get_all_people_debt_aggregates(conn: sqlite3.Connection) -> tuple[float, float]:
    """Returns (total_owes_by_others, total_i_owe_others) summed across all active persons."""
    persons = search_persons(conn)
    total_owes_by_others = 0.0
    total_i_owe_others = 0.0

    for p in persons:
        b = get_person_balance_breakdown(conn, p["id"])
        net = b["net_balance"]
        if net > 0:
            total_owes_by_others = round(total_owes_by_others + net, 2)
        elif net < 0:
            total_i_owe_others = round(total_i_owe_others + abs(net), 2)

    return total_owes_by_others, total_i_owe_others
