import sqlite3
from fastapi import APIRouter, Depends, Query, status

from app.core.database import get_db
from app.schemas.settlement import SettlementCreate, SettlementResponse
from app.services.settlement_service import SettlementService

router = APIRouter(prefix="/settlements", tags=["Settlements"])


@router.post("", response_model=SettlementResponse, status_code=status.HTTP_201_CREATED)
def create_settlement(
    data: SettlementCreate, conn: sqlite3.Connection = Depends(get_db)
) -> SettlementResponse:
    return SettlementService.create_settlement(conn, data)


@router.get("", response_model=list[SettlementResponse])
def list_settlements(
    person_id: int | None = Query(default=None),
    conn: sqlite3.Connection = Depends(get_db),
) -> list[SettlementResponse]:
    return SettlementService.list_settlements(conn, person_id)


@router.delete("/{settlement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_settlement(
    settlement_id: int, conn: sqlite3.Connection = Depends(get_db)
) -> None:
    SettlementService.delete_settlement(conn, settlement_id)
