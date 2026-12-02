import sqlite3
from fastapi import APIRouter, Depends, Query

from app.core.database import get_db
from app.schemas.bin import BinActionResponse, BinEntityType, BinListResponse
from app.services.bin_service import BinService

router = APIRouter(prefix="/bin", tags=["Recycle Bin"])


@router.get("", response_model=BinListResponse)
def list_bin(
    entity_type: BinEntityType | None = Query(default=None),
    conn: sqlite3.Connection = Depends(get_db),
) -> BinListResponse:
    return BinService.list_bin(conn, entity_type=entity_type)


@router.post("/{entity_type}/{entity_id}/restore", response_model=BinActionResponse)
def restore_bin_item(
    entity_type: BinEntityType,
    entity_id: int,
    conn: sqlite3.Connection = Depends(get_db),
) -> BinActionResponse:
    return BinService.restore_item(conn, entity_type, entity_id)


@router.delete("/{entity_type}/{entity_id}", response_model=BinActionResponse)
def permanent_delete_bin_item(
    entity_type: BinEntityType,
    entity_id: int,
    conn: sqlite3.Connection = Depends(get_db),
) -> BinActionResponse:
    return BinService.permanent_delete_item(conn, entity_type, entity_id)


@router.delete("", response_model=BinActionResponse)
def empty_bin(conn: sqlite3.Connection = Depends(get_db)) -> BinActionResponse:
    return BinService.empty_bin(conn)
