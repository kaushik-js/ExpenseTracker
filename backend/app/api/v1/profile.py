import sqlite3
from fastapi import APIRouter, Depends

from app.core.database import get_db
from app.schemas.profile import UserProfileResponse, UserProfileUpdate
from app.services.profile_service import ProfileService

router = APIRouter(prefix="/profile", tags=["User Profile"])


@router.get("", response_model=UserProfileResponse)
def get_profile(conn: sqlite3.Connection = Depends(get_db)) -> UserProfileResponse:
    return ProfileService.get_profile(conn)


@router.patch("", response_model=UserProfileResponse)
def update_profile(
    data: UserProfileUpdate, conn: sqlite3.Connection = Depends(get_db)
) -> UserProfileResponse:
    return ProfileService.update_profile(conn, data)


@router.delete("")
def delete_account(conn: sqlite3.Connection = Depends(get_db)) -> dict[str, str]:
    return ProfileService.delete_account(conn)
