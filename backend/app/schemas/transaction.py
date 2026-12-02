from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field, field_validator, model_validator


def _validate_non_empty_description(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Description is required and cannot be blank.")
    return cleaned


def _validate_iso_datetime(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Date & Time is required.")
    try:
        datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError("Date & Time must be a valid ISO-8601 date or datetime (e.g., 2026-12-02T14:30:00Z).")
    return cleaned


class SplitCreate(BaseModel):
    person_id: int
    share_amount: float = Field(..., gt=0)


class SplitResponse(BaseModel):
    id: int
    person_id: int
    person_name: str
    share_amount: float


class TransactionBase(BaseModel):
    type: Literal["EXPENSE", "INCOME"]
    amount: float = Field(..., gt=0)
    my_share_amount: float = Field(..., ge=0)
    description: str = Field(..., min_length=1, max_length=255)
    transaction_at: str = Field(..., description="ISO-8601 UTC date or datetime string")
    category_id: int = Field(..., gt=0)
    bank_account_id: int | None = None
    paid_by_person_id: int | None = None


class TransactionCreate(TransactionBase):
    splits: list[SplitCreate] = Field(default_factory=list)

    @field_validator("description")
    @classmethod
    def check_description(cls, v: str) -> str:
        return _validate_non_empty_description(v)

    @field_validator("transaction_at")
    @classmethod
    def check_transaction_at(cls, v: str) -> str:
        return _validate_iso_datetime(v)

    @model_validator(mode="after")
    def validate_splits_and_amounts(self) -> "TransactionCreate":
        self.amount = round(self.amount, 2)
        self.my_share_amount = round(self.my_share_amount, 2)

        if self.my_share_amount > self.amount + 0.01:
            raise ValueError(
                f"My Share ({self.my_share_amount:.2f}) cannot exceed Total Amount ({self.amount:.2f})."
            )

        if (self.type == "INCOME" or self.paid_by_person_id is None) and self.bank_account_id is None:
            raise ValueError(
                "Account / Card is required when Paid By is Self or for Income transactions."
            )

        split_total = round(sum(s.share_amount for s in self.splits), 2)
        expected_total = round(self.my_share_amount + split_total, 2)

        if self.paid_by_person_id is None:
            if abs(expected_total - self.amount) > 0.01:
                raise ValueError(
                    f"Your Share ({self.my_share_amount:.2f}) + Split Shares ({split_total:.2f}) = {expected_total:.2f}, "
                    f"which must equal Total Amount ({self.amount:.2f}) when Paid By is Self."
                )
        else:
            if expected_total > self.amount + 0.01:
                raise ValueError(
                    f"Your Share ({self.my_share_amount:.2f}) + Split Shares ({split_total:.2f}) = {expected_total:.2f}, "
                    f"which cannot exceed Total Amount ({self.amount:.2f})."
                )

        person_ids = [s.person_id for s in self.splits]
        if len(person_ids) != len(set(person_ids)):
            raise ValueError(
                "The same contact cannot be added multiple times in Splits. Please combine or remove duplicate rows."
            )

        if self.paid_by_person_id is not None and self.paid_by_person_id in person_ids:
            raise ValueError(
                "The contact selected in 'Paid By' cannot also appear in 'Splits' as owing a share."
            )

        if self.type == "INCOME" and len(self.splits) > 0:
            raise ValueError(
                "Splits are only supported for EXPENSE transactions. Leave Splits empty for INCOME."
            )

        return self


class TransactionUpdate(BaseModel):
    type: Literal["EXPENSE", "INCOME"] | None = None
    amount: float | None = Field(default=None, gt=0)
    my_share_amount: float | None = Field(default=None, ge=0)
    description: str | None = Field(default=None, min_length=1, max_length=255)
    transaction_at: str | None = None
    category_id: int | None = Field(default=None, gt=0)
    bank_account_id: int | None = None
    paid_by_person_id: int | None = None
    splits: list[SplitCreate] | None = None

    @field_validator("description")
    @classmethod
    def check_description(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _validate_non_empty_description(v)

    @field_validator("transaction_at")
    @classmethod
    def check_transaction_at(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _validate_iso_datetime(v)


class TransactionResponse(TransactionBase):
    id: int
    category_name: str
    bank_name: str | None = None
    paid_by_person_name: str | None = None
    splits: list[SplitResponse] = Field(default_factory=list)
    created_at: str
    updated_at: str


class TransactionListResponse(BaseModel):
    items: list[TransactionResponse]
    total_count: int
    page: int
    limit: int
