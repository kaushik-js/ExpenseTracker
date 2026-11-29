import sqlite3
from app.repositories import profile_repo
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
    def update_profile(conn: sqlite3.Connection, data: UserProfileUpdate) -> UserProfileResponse:
        with conn:
            row = profile_repo.update_profile(
                conn,
                name=data.name,
                email=data.email,
                phone=data.phone,
                currency=data.currency,
            )
        symbol = _currency_to_symbol(row["currency"])
        return UserProfileResponse(**dict(row), currency_symbol=symbol)
