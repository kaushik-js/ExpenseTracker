from typing import Literal
from pydantic import BaseModel, Field


class UserProfileBase(BaseModel):
    name: str = Field(default="User", min_length=1, max_length=100)
    email: str | None = Field(default="", max_length=100)
    phone: str | None = Field(default="", max_length=20)
    currency: Literal["USD", "INR"] = "INR"
    bin_retention_days: int = Field(default=7, ge=1, le=365)


class UserProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=20)
    currency: Literal["USD", "INR"] | None = None
    bin_retention_days: int | None = Field(default=None, ge=1, le=365)


class UserProfileResponse(UserProfileBase):
    id: int
    currency_symbol: str
    created_at: str
    updated_at: str
