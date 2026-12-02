import sqlite3
from app.core.exceptions import AppError
from app.repositories import person_repo, settlement_repo
from app.schemas.person import (
    PersonCreate,
    PersonDashboardResponse,
    PersonLedgerEntry,
    PersonResponse,
    PersonSummary,
    PersonUpdate,
)


class PersonService:
    @staticmethod
    def create_person(conn: sqlite3.Connection, data: PersonCreate) -> PersonResponse:
        with conn:
            row = person_repo.create_person(
                conn,
                name=data.name,
                phone=data.phone,
                email=data.email,
                notes=data.notes,
            )
        return PersonResponse(**dict(row))

    @staticmethod
    def get_person(conn: sqlite3.Connection, person_id: int) -> PersonResponse:
        row = person_repo.get_person_by_id(conn, person_id)
        if not row:
            raise AppError("PERSON_NOT_FOUND", f"Person with ID {person_id} not found.", 404)
        return PersonResponse(**dict(row))

    @staticmethod
    def search_persons(conn: sqlite3.Connection, query: str | None = None) -> list[PersonSummary]:
        persons = person_repo.search_persons(conn, query)
        summaries = []
        for p in persons:
            b = person_repo.get_person_balance_breakdown(conn, p["id"])
            net = b["net_balance"]
            status = "SETTLED"
            if net > 0:
                status = "OWES_ME"
            elif net < 0:
                status = "I_OWE"

            p_resp = PersonResponse(**dict(p))
            summaries.append(
                PersonSummary(
                    person=p_resp,
                    total_they_owe_me=b["they_owe_me"],
                    total_i_owe_them=b["i_owe_them"],
                    total_settled_by_them=b["settled_by_them"],
                    total_settled_by_me=b["settled_by_me"],
                    net_balance=net,
                    status=status,
                )
            )
        return summaries

    @staticmethod
    def update_person(conn: sqlite3.Connection, person_id: int, data: PersonUpdate) -> PersonResponse:
        with conn:
            existing = person_repo.get_person_by_id(conn, person_id)
            if not existing:
                raise AppError("PERSON_NOT_FOUND", f"Person with ID {person_id} not found.", 404)
            row = person_repo.update_person(
                conn,
                person_id=person_id,
                name=data.name,
                phone=data.phone,
                email=data.email,
                notes=data.notes,
            )
        return PersonResponse(**dict(row))

    @staticmethod
    def delete_person(conn: sqlite3.Connection, person_id: int) -> None:
        with conn:
            existing = person_repo.get_person_by_id(conn, person_id)
            if not existing:
                raise AppError("PERSON_NOT_FOUND", f"Person with ID {person_id} not found.", 404)
            if person_repo.has_active_person_references(conn, person_id):
                raise AppError(
                    "PERSON_IN_USE",
                    "Cannot delete person because they are referenced in transactions or settlements.",
                    409,
                )
            person_repo.delete_person(conn, person_id)

    @staticmethod
    def get_person_dashboard(conn: sqlite3.Connection, person_id: int) -> PersonDashboardResponse:
        person = person_repo.get_person_by_id(conn, person_id)
        if not person:
            raise AppError("PERSON_NOT_FOUND", f"Person with ID {person_id} not found.", 404)

        b = person_repo.get_person_balance_breakdown(conn, person_id)
        net = b["net_balance"]
        status = "SETTLED"
        if net > 0:
            status = "OWES_ME"
        elif net < 0:
            status = "I_OWE"

        summary = PersonSummary(
            person=PersonResponse(**dict(person)),
            total_they_owe_me=b["they_owe_me"],
            total_i_owe_them=b["i_owe_them"],
            total_settled_by_them=b["settled_by_them"],
            total_settled_by_me=b["settled_by_me"],
            net_balance=net,
            status=status,
        )

        ledger_entries: list[PersonLedgerEntry] = []

        # 1. Transactions where person is involved
        # Case A: Self paid, person is in splits
        tx_cursor1 = conn.execute(
            """
            SELECT t.id, t.transaction_at, t.description, t.amount, t.my_share_amount,
                   s.share_amount AS person_share
            FROM transactions t
            JOIN transaction_splits s ON s.transaction_id = t.id
            WHERE t.deleted_at IS NULL AND t.paid_by_person_id IS NULL AND s.person_id = ?
            """,
            (person_id,),
        )
        for r in tx_cursor1.fetchall():
            ledger_entries.append(
                PersonLedgerEntry(
                    entry_type="TRANSACTION",
                    id=r["id"],
                    timestamp=r["transaction_at"],
                    description=r["description"],
                    total_amount=float(r["amount"]),
                    paid_by="SELF",
                    person_share=float(r["person_share"]),
                    my_share=float(r["my_share_amount"]),
                )
            )

        # Case B: Person paid for transaction (EXPENSE I owe them, or INCOME repayment received from them)
        tx_cursor2 = conn.execute(
            """
            SELECT t.id, t.type, t.transaction_at, t.description, t.amount, t.my_share_amount
            FROM transactions t
            WHERE t.deleted_at IS NULL AND t.paid_by_person_id = ?
            """,
            (person_id,),
        )
        for r in tx_cursor2.fetchall():
            if r["type"] == "INCOME":
                ledger_entries.append(
                    PersonLedgerEntry(
                        entry_type="TRANSACTION",
                        id=r["id"],
                        timestamp=r["transaction_at"],
                        description=f"{r['description']} (Payment Received)",
                        total_amount=float(r["amount"]),
                        paid_by=person["name"],
                        person_share=float(r["amount"]),
                        my_share=0.0,
                    )
                )
            else:
                ledger_entries.append(
                    PersonLedgerEntry(
                        entry_type="TRANSACTION",
                        id=r["id"],
                        timestamp=r["transaction_at"],
                        description=r["description"],
                        total_amount=float(r["amount"]),
                        paid_by=person["name"],
                        person_share=round(float(r["amount"]) - float(r["my_share_amount"]), 2),
                        my_share=float(r["my_share_amount"]),
                    )
                )

        # 2. Settlements for this person
        settlements = settlement_repo.list_settlements(conn, person_id=person_id)
        for s in settlements:
            ledger_entries.append(
                PersonLedgerEntry(
                    entry_type="SETTLEMENT",
                    id=s["id"],
                    timestamp=s["settled_at"],
                    description=f"Settlement ({s['direction']})",
                    total_amount=float(s["amount"]),
                    paid_by=person["name"] if s["direction"] == "RECEIVED_FROM_PERSON" else "SELF",
                    person_share=0.0,
                    my_share=0.0,
                    direction=s["direction"],
                    settlement_amount=float(s["amount"]),
                    note=s["note"],
                )
            )

        # Sort combined ledger descending by timestamp
        ledger_entries.sort(key=lambda x: x.timestamp, reverse=True)

        return PersonDashboardResponse(
            person=PersonResponse(**dict(person)),
            summary=summary,
            ledger=ledger_entries,
        )
