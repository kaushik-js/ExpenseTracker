import sqlite3
from fastapi import APIRouter, Depends, status

from app.core.database import get_db
from app.core.exceptions import AppError
from app.repositories import category_repo
from app.schemas.category import CategoryCreate, CategoryResponse, CategoryUpdate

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


@router.patch("/{category_id}", response_model=CategoryResponse)
def update_category(
    category_id: int, data: CategoryUpdate, conn: sqlite3.Connection = Depends(get_db)
) -> CategoryResponse:
    with conn:
        existing = category_repo.get_category_by_id(conn, category_id)
        if not existing:
            raise AppError("CATEGORY_NOT_FOUND", f"Category with ID {category_id} not found.", 404)
        try:
            row = category_repo.update_category(
                conn,
                category_id=category_id,
                name=data.name,
                cat_type=data.type,
                icon=data.icon,
            )
        except sqlite3.IntegrityError:
            raise AppError("CATEGORY_EXISTS", f"Category with name '{data.name}' already exists.", 409)
    return CategoryResponse(**dict(row))


@router.delete("/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_category(category_id: int, conn: sqlite3.Connection = Depends(get_db)) -> None:
    with conn:
        existing = category_repo.get_category_by_id(conn, category_id)
        if not existing:
            raise AppError("CATEGORY_NOT_FOUND", f"Category with ID {category_id} not found.", 404)

        tx_count = category_repo.count_category_transactions(conn, category_id)
        if tx_count > 0:
            raise AppError(
                "CATEGORY_IN_USE",
                f"Cannot delete category '{existing['name']}' because it is used by {tx_count} transaction(s). Reassign them first.",
                400,
            )

        category_repo.delete_category(conn, category_id)
