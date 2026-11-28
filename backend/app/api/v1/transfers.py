import sqlite3
from fastapi import APIRouter, Depends, Query, status

from app.core.database import get_db
from app.schemas.transfer import TransferCreate, TransferResponse
from app.services.transfer_service import TransferService

router = APIRouter(prefix="/transfers", tags=["Transfers"])


@router.post("", response_model=TransferResponse, status_code=status.HTTP_201_CREATED)
def create_transfer(
    data: TransferCreate, conn: sqlite3.Connection = Depends(get_db)
) -> TransferResponse:
    return TransferService.create_transfer(conn, data)


@router.get("", response_model=list[TransferResponse])
def list_transfers(
    account_id: int | None = Query(default=None, description="Filter transfers by account ID"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    conn: sqlite3.Connection = Depends(get_db),
) -> list[TransferResponse]:
    return TransferService.list_transfers(conn, account_id=account_id, limit=limit, offset=offset)


@router.delete("/{transfer_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transfer(transfer_id: int, conn: sqlite3.Connection = Depends(get_db)) -> None:
    TransferService.delete_transfer(conn, transfer_id)
