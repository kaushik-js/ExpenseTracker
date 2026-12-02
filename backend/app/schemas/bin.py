from typing import Literal
from pydantic import BaseModel

BinEntityType = Literal[
    "transaction",
    "person",
    "category",
    "account",
    "settlement",
    "transfer",
]


class BinItemResponse(BaseModel):
    entity_type: BinEntityType
    entity_id: int
    title: str
    subtitle: str
    amount: float | None = None
    deleted_at: str
    expires_at: str
    days_remaining: int


class BinListResponse(BaseModel):
    items: list[BinItemResponse]
    total_count: int
    retention_days: int
    auto_purged_count: int = 0


class BinActionResponse(BaseModel):
    status: str
    message: str
    purged_count: int = 0
