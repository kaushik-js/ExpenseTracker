from pydantic import BaseModel, Field, model_validator


class TransferCreate(BaseModel):
    from_account_id: int
    to_account_id: int
    amount: float = Field(..., gt=0)
    transfer_at: str = Field(..., description="ISO-8601 UTC date or datetime string")
    notes: str | None = Field(default=None, max_length=255)

    @model_validator(mode="after")
    def validate_different_accounts(self) -> "TransferCreate":
        if self.from_account_id == self.to_account_id:
            raise ValueError("Source account and destination account cannot be the same.")
        self.amount = round(self.amount, 2)
        return self


class TransferResponse(BaseModel):
    id: int
    from_account_id: int
    from_account_name: str
    to_account_id: int
    to_account_name: str
    amount: float
    transfer_at: str
    notes: str | None = None
    created_at: str
