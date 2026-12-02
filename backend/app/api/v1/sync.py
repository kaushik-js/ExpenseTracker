import re
import sqlite3
from fastapi import APIRouter, Depends, Header, Query
from pydantic import BaseModel, Field, field_validator

from app.core.database import get_sync_db
from app.core.exceptions import AppError

router = APIRouter(prefix="/sync", tags=["Encrypted Device Sync"])

HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
MAX_CIPHERTEXT_LEN = 32 * 1024 * 1024  # ~24 MB decoded


def _validate_hex64(value: str, label: str) -> str:
    cleaned = value.strip().lower()
    if not HEX64_RE.match(cleaned):
        raise AppError("INVALID_SYNC_ID", f"{label} must be a 64-character SHA-256 hex digest.", 400)
    return cleaned


class SyncPushRequest(BaseModel):
    version: int = Field(..., ge=1)
    expected_version: int = Field(..., ge=0)
    ciphertext_b64: str = Field(..., min_length=1, max_length=MAX_CIPHERTEXT_LEN)
    iv_b64: str = Field(..., min_length=4, max_length=128)
    owner_token_hash: str = Field(..., min_length=64, max_length=64)
    force: bool = False

    @field_validator("owner_token_hash")
    @classmethod
    def check_owner_hash(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not HEX64_RE.match(cleaned):
            raise ValueError("owner_token_hash must be a valid 64-character SHA-256 hex digest.")
        return cleaned


@router.get("/{channel_id}/meta")
def get_sync_meta(channel_id: str, sync_conn: sqlite3.Connection = Depends(get_sync_db)):
    cid = _validate_hex64(channel_id, "channel_id")
    row = sync_conn.execute(
        "SELECT version, updated_at FROM sync_channels WHERE channel_id = ?",
        (cid,),
    ).fetchone()
    if not row:
        return {"exists": False, "version": 0, "updated_at": None}
    return {
        "exists": True,
        "version": int(row["version"]),
        "updated_at": row["updated_at"],
    }


@router.get("/{channel_id}")
def pull_sync_snapshot(channel_id: str, sync_conn: sqlite3.Connection = Depends(get_sync_db)):
    cid = _validate_hex64(channel_id, "channel_id")
    row = sync_conn.execute(
        """
        SELECT channel_id, version, ciphertext_b64, iv_b64, updated_at
        FROM sync_channels
        WHERE channel_id = ?
        """,
        (cid,),
    ).fetchone()
    if not row:
        raise AppError(
            "SYNC_CHANNEL_NOT_FOUND",
            "No synced workspace found for this Link Code. Make sure you typed it correctly or created a backup sync from your other device.",
            404,
        )
    return {
        "channel_id": row["channel_id"],
        "version": int(row["version"]),
        "ciphertext_b64": row["ciphertext_b64"],
        "iv_b64": row["iv_b64"],
        "updated_at": row["updated_at"],
    }


@router.put("/{channel_id}")
def push_sync_snapshot(
    channel_id: str,
    payload: SyncPushRequest,
    sync_conn: sqlite3.Connection = Depends(get_sync_db),
):
    cid = _validate_hex64(channel_id, "channel_id")

    with sync_conn:
        existing = sync_conn.execute(
            "SELECT version, owner_token_hash FROM sync_channels WHERE channel_id = ?",
            (cid,),
        ).fetchone()

        if existing is None:
            if not payload.force and payload.expected_version != 0:
                raise AppError(
                    "SYNC_CHANNEL_NOT_FOUND",
                    "Sync channel no longer exists on the server.",
                    404,
                )
            new_version = max(1, payload.version)
            sync_conn.execute(
                """
                INSERT INTO sync_channels (channel_id, version, ciphertext_b64, iv_b64, owner_token_hash, updated_at)
                VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
                """,
                (cid, new_version, payload.ciphertext_b64, payload.iv_b64, payload.owner_token_hash),
            )
            row = sync_conn.execute(
                "SELECT version, updated_at FROM sync_channels WHERE channel_id = ?",
                (cid,),
            ).fetchone()
            return {"status": "synced", "version": int(row["version"]), "updated_at": row["updated_at"]}

        if existing["owner_token_hash"] != payload.owner_token_hash:
            raise AppError(
                "SYNC_UNAUTHORIZED",
                "Invalid sync credentials for this Link Code.",
                403,
            )

        current_version = int(existing["version"])
        if not payload.force and payload.expected_version != current_version:
            raise AppError(
                "SYNC_CONFLICT",
                f"Another linked device updated the synced database (remote v{current_version}, expected v{payload.expected_version}). Pull the latest changes or force-push.",
                409,
            )

        next_version = current_version + 1
        sync_conn.execute(
            """
            UPDATE sync_channels
            SET version = ?,
                ciphertext_b64 = ?,
                iv_b64 = ?,
                updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
            WHERE channel_id = ?
            """,
            (next_version, payload.ciphertext_b64, payload.iv_b64, cid),
        )
        row = sync_conn.execute(
            "SELECT version, updated_at FROM sync_channels WHERE channel_id = ?",
            (cid,),
        ).fetchone()
        return {"status": "synced", "version": int(row["version"]), "updated_at": row["updated_at"]}


@router.delete("/{channel_id}")
def delete_sync_channel(
    channel_id: str,
    x_sync_owner_hash: str | None = Header(default=None),
    owner_token_hash: str | None = Query(default=None),
    sync_conn: sqlite3.Connection = Depends(get_sync_db),
):
    cid = _validate_hex64(channel_id, "channel_id")
    token_hash = _validate_hex64(x_sync_owner_hash or owner_token_hash or "", "owner_token_hash")

    with sync_conn:
        existing = sync_conn.execute(
            "SELECT owner_token_hash FROM sync_channels WHERE channel_id = ?",
            (cid,),
        ).fetchone()
        if not existing:
            return {"status": "deleted", "message": "Sync channel already removed."}
        if existing["owner_token_hash"] != token_hash:
            raise AppError("SYNC_UNAUTHORIZED", "Invalid sync credentials for this Link Code.", 403)
        sync_conn.execute("DELETE FROM sync_channels WHERE channel_id = ?", (cid,))

    return {"status": "deleted", "message": "Encrypted cloud sync slot deleted."}
