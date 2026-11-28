from typing import Literal
from pydantic import BaseModel, Field


class PersonBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    phone: str | None = Field(default=None, max_length=20)
    email: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=255)


class PersonCreate(PersonBase):
    pass


class PersonUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    phone: str | None = Field(default=None, max_length=20)
    email: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=255)


class PersonResponse(PersonBase):
    id: int
    created_at: str


class PersonSummary(BaseModel):
    person: PersonResponse
    total_they_owe_me: float
    total_i_owe_them: float
    total_settled_by_them: float
    total_settled_by_me: float
    net_balance: float
    status: Literal["OWES_ME", "I_OWE", "SETTLED"]


class PersonLedgerEntry(BaseModel):
    entry_type: Literal["TRANSACTION", "SETTLEMENT"]
    id: int
    timestamp: str
    description: str
    total_amount: float
    paid_by: str  # "SELF" or Person name
    person_share: float
    my_share: float
    direction: str | None = None  # for settlement
    settlement_amount: float | None = None  # for settlement
    note: str | None = None


class PersonDashboardResponse(BaseModel):
    person: PersonResponse
    summary: PersonSummary
    ledger: list[PersonLedgerEntry]
