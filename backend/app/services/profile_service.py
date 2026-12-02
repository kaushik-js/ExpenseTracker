import sqlite3
from app.repositories import bin_repo, profile_repo
from app.schemas.profile import UserProfileResponse, UserProfileUpdate


def _currency_to_symbol(code: str) -> str:
    return "$" if code == "USD" else "₹"


class ProfileService:
    @staticmethod
    def get_profile(conn: sqlite3.Connection) -> UserProfileResponse:
        row = profile_repo.get_profile(conn)
        symbol = _currency_to_symbol(row["currency"])
        return UserProfileResponse(**dict(row), currency_symbol=symbol)

    @staticmethod
    def delete_account(conn: sqlite3.Connection) -> dict[str, str]:
        with conn:
            profile_repo.delete_profile_and_all_data(conn)
        return {
            "status": "deleted",
            "message": "Your user account and all associated financial data have been permanently deleted.",
        }

    @staticmethod
    def update_profile(conn: sqlite3.Connection, data: UserProfileUpdate) -> UserProfileResponse:
        with conn:
            row = profile_repo.update_profile(
                conn,
                name=data.name,
                email=data.email,
                phone=data.phone,
                currency=data.currency,
                bin_retention_days=data.bin_retention_days,
            )
            if data.bin_retention_days is not None:
                bin_repo.purge_expired(conn, row["bin_retention_days"])
        symbol = _currency_to_symbol(row["currency"])
        return UserProfileResponse(**dict(row), currency_symbol=symbol)

    @staticmethod
    def delete_account(conn: sqlite3.Connection) -> dict[str, str]:
        with conn:
            profile_repo.delete_profile_and_all_data(conn)
        return {
            "status": "deleted",
            "message": "Your user account and all associated financial data have been permanently deleted.",
        }
