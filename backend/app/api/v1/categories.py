import sqlite3
from fastapi import APIRouter, Depends, status

from app.core.database import get_db
from app.core.exceptions import AppError
from app.repositories import category_repo
from app.schemas.category import CategoryCreate, CategoryResponse

router = APIRouter(prefix="/categories", tags=["Categories"])


@router.get("", response_model=list[CategoryResponse])
def list_categories(conn: sqlite3.Connection = Depends(get_db)) -> list[CategoryResponse]:
    rows = category_repo.get_all_categories(conn)
    return [CategoryResponse(**dict(r)) for r in rows]


@router.post("", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED)
def create_category(
    data: CategoryCreate, conn: sqlite3.Connection = Depends(get_db)
) -> CategoryResponse:
    with conn:
        try:
            row = category_repo.create_category(
                conn, name=data.name, cat_type=data.type, icon=data.icon
            )
        except sqlite3.IntegrityError:
            raise AppError("CATEGORY_EXISTS", f"Category '{data.name}' already exists.", 409)
    return CategoryResponse(**dict(row))
