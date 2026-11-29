from typing import Literal
from pydantic import BaseModel, Field


class UserProfileBase(BaseModel):
    name: str = Field(default="User", min_length=1, max_length=100)
    email: str | None = Field(default="", max_length=100)
    phone: str | None = Field(default="", max_length=20)
    currency: Literal["USD", "INR"] = "INR"


class UserProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=20)
    currency: Literal["USD", "INR"] | None = None


class UserProfileResponse(UserProfileBase):
    id: int
    currency_symbol: str
    created_at: str
    updated_at: str
