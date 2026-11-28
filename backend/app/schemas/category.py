from typing import Literal
from pydantic import BaseModel, Field


class CategoryBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=50)
    type: Literal["EXPENSE", "INCOME", "BOTH"] = "EXPENSE"
    icon: str | None = Field(default=None, max_length=50)


class CategoryCreate(CategoryBase):
    pass


class CategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=50)
    type: Literal["EXPENSE", "INCOME", "BOTH"] | None = None
    icon: str | None = Field(default=None, max_length=50)


class CategoryResponse(CategoryBase):
    id: int
