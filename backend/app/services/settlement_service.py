import sqlite3
from app.core.exceptions import AppError
from app.repositories import account_repo, person_repo, settlement_repo
from app.schemas.settlement import SettlementCreate, SettlementResponse


class SettlementService:
    @staticmethod
    def create_settlement(conn: sqlite3.Connection, data: SettlementCreate) -> SettlementResponse:
        with conn:
            person = person_repo.get_person_by_id(conn, data.person_id)
            if not person:
                raise AppError("PERSON_NOT_FOUND", f"Person with ID {data.person_id} does not exist.", 404)

            if data.bank_account_id is not None:
                account = account_repo.get_account_by_id(conn, data.bank_account_id)
                if not account:
                    raise AppError(
                        "ACCOUNT_NOT_FOUND",
                        f"Bank account with ID {data.bank_account_id} does not exist.",
                        404,
                    )

            # Get current balance breakdown
            balance = person_repo.get_person_balance_breakdown(conn, data.person_id)
            net = balance["net_balance"]

            if abs(net) < 0.01:
                raise AppError(
                    "ALREADY_SETTLED",
                    f"All shared transactions with {person['name']} are already fully settled.",
                    400,
                )

            # Determine direction & max owing amount
            if net > 0:
                direction = "RECEIVED_FROM_PERSON"  # Person owes me
                max_owing = round(net, 2)
            else:
                direction = "PAID_TO_PERSON"  # I owe person
                max_owing = round(abs(net), 2)

            # Validate settlement amount
            if data.mode == "FULL":
                settle_amount = max_owing
            else:  # CUSTOM mode
                if data.amount is None or data.amount <= 0:
                    raise AppError("INVALID_AMOUNT", "Custom settlement amount must be greater than 0.", 400)
                settle_amount = round(data.amount, 2)
                if settle_amount > max_owing:
                    raise AppError(
                        "SETTLEMENT_EXCEEDS_OWING",
                        f"Settlement amount ({settle_amount:.2f}) cannot exceed the owing amount ({max_owing:.2f}).",
                        400,
                    )

            # Insert settlement record
            row = settlement_repo.create_settlement(
                conn,
                person_id=data.person_id,
                direction=direction,
                amount=settle_amount,
                bank_account_id=data.bank_account_id,
                note=data.note,
                settled_at=data.settled_at,
            )

            # Update bank account if provided
            if data.bank_account_id:
                # Received from person: money comes into bank account (+)
                # Paid to person: money goes out of bank account (-)
                delta = settle_amount if direction == "RECEIVED_FROM_PERSON" else -settle_amount
                account_repo.adjust_balance(conn, data.bank_account_id, delta)

            # Calculate updated net balance
            new_balance = person_repo.get_person_balance_breakdown(conn, data.person_id)

            full_row = settlement_repo.get_settlement_by_id(conn, row["id"])
            return SettlementResponse(
                id=full_row["id"],
                person_id=full_row["person_id"],
                person_name=full_row["person_name"],
                direction=full_row["direction"],
                amount=float(full_row["amount"]),
                bank_account_id=full_row["bank_account_id"],
                bank_name=full_row["bank_name"],
                settled_at=full_row["settled_at"],
                note=full_row["note"],
                created_at=full_row["created_at"],
                updated_net_balance=new_balance["net_balance"],
            )

    @staticmethod
    def list_settlements(
        conn: sqlite3.Connection, person_id: int | None = None
    ) -> list[SettlementResponse]:
        rows = settlement_repo.list_settlements(conn, person_id)
        results = []
        for r in rows:
            new_balance = person_repo.get_person_balance_breakdown(conn, r["person_id"])
            results.append(
                SettlementResponse(
                    id=r["id"],
                    person_id=r["person_id"],
                    person_name=r["person_name"],
                    direction=r["direction"],
                    amount=float(r["amount"]),
                    bank_account_id=r["bank_account_id"],
                    bank_name=r["bank_name"],
                    settled_at=r["settled_at"],
                    note=r["note"],
                    created_at=r["created_at"],
                    updated_net_balance=new_balance["net_balance"],
                )
            )
        return results

    @staticmethod
    def delete_settlement(conn: sqlite3.Connection, settlement_id: int) -> None:
        with conn:
            existing = settlement_repo.get_settlement_by_id(conn, settlement_id)
            if not existing:
                raise AppError("SETTLEMENT_NOT_FOUND", f"Settlement with ID {settlement_id} not found.", 404)

            # Revert bank account balance if linked
            if existing["bank_account_id"]:
                amt = float(existing["amount"])
                # Original: RECEIVED was +, PAID was -
                # Reversal: RECEIVED is -, PAID is +
                rev_delta = -amt if existing["direction"] == "RECEIVED_FROM_PERSON" else amt
                account_repo.adjust_balance(conn, existing["bank_account_id"], rev_delta)

            settlement_repo.delete_settlement(conn, settlement_id)
