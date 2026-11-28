import sqlite3
from fastapi import APIRouter, Depends, Query, status

from app.core.database import get_db
from app.schemas.person import (
    PersonCreate,
    PersonDashboardResponse,
    PersonResponse,
    PersonSummary,
    PersonUpdate,
)
from app.services.person_service import PersonService

router = APIRouter(prefix="/persons", tags=["Persons"])


@router.post("", response_model=PersonResponse, status_code=status.HTTP_201_CREATED)
def create_person(data: PersonCreate, conn: sqlite3.Connection = Depends(get_db)) -> PersonResponse:
    return PersonService.create_person(conn, data)


@router.get("", response_model=list[PersonSummary])
def search_persons(
    q: str | None = Query(default=None, description="Search by name, phone or email"),
    conn: sqlite3.Connection = Depends(get_db),
) -> list[PersonSummary]:
    return PersonService.search_persons(conn, query=q)


@router.get("/{person_id}", response_model=PersonResponse)
def get_person(person_id: int, conn: sqlite3.Connection = Depends(get_db)) -> PersonResponse:
    return PersonService.get_person(conn, person_id)


@router.get("/{person_id}/dashboard", response_model=PersonDashboardResponse)
def get_person_dashboard(
    person_id: int, conn: sqlite3.Connection = Depends(get_db)
) -> PersonDashboardResponse:
    return PersonService.get_person_dashboard(conn, person_id)


@router.patch("/{person_id}", response_model=PersonResponse)
def update_person(
    person_id: int, data: PersonUpdate, conn: sqlite3.Connection = Depends(get_db)
) -> PersonResponse:
    return PersonService.update_person(conn, person_id, data)


@router.delete("/{person_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_person(person_id: int, conn: sqlite3.Connection = Depends(get_db)) -> None:
    PersonService.delete_person(conn, person_id)
