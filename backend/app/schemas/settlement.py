from typing import Literal
from pydantic import BaseModel, Field


class SettlementCreate(BaseModel):
    person_id: int
    mode: Literal["FULL", "CUSTOM"] = "FULL"
    amount: float | None = Field(default=None, gt=0, description="Required only when mode is CUSTOM")
    bank_account_id: int | None = None
    note: str | None = Field(default=None, max_length=255)
    settled_at: str | None = None


class SettlementResponse(BaseModel):
    id: int
    person_id: int
    person_name: str
    direction: Literal["RECEIVED_FROM_PERSON", "PAID_TO_PERSON"]
    amount: float
    bank_account_id: int | None = None
    bank_name: str | None = None
    settled_at: str
    note: str | None = None
    created_at: str
    updated_net_balance: float
