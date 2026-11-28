from typing import Literal
from pydantic import BaseModel, Field


class BankAccountBase(BaseModel):
    bank_name: str = Field(..., min_length=1, max_length=100)
    account_number: str = Field(..., min_length=2, max_length=50)
    account_type: Literal["SAVINGS", "CHECKING", "CASH", "WALLET", "CREDIT_CARD"] = "SAVINGS"
    current_balance: float = Field(default=0.0)


class BankAccountCreate(BankAccountBase):
    pass


class BankAccountUpdate(BaseModel):
    bank_name: str | None = Field(default=None, min_length=1, max_length=100)
    account_number: str | None = Field(default=None, min_length=2, max_length=50)
    account_type: Literal["SAVINGS", "CHECKING", "CASH", "WALLET", "CREDIT_CARD"] | None = None
    current_balance: float | None = None


class BankAccountResponse(BankAccountBase):
    id: int
    created_at: str
    updated_at: str


class BankAccountListResponse(BaseModel):
    items: list[BankAccountResponse]
    total_balance: float
