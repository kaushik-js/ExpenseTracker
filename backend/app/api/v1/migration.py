import os
import sqlite3
import tempfile
from fastapi import APIRouter, Depends, Response

from app.core.database import DEFAULT_CATEGORIES, get_db, get_sync_db
from app.core.exceptions import AppError

router = APIRouter(prefix="/migration", tags=["Client Migration"])


def _inspect_legacy_summary(conn: sqlite3.Connection) -> dict[str, int | bool]:
    tx_count = int(conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0])
    acc_count = int(conn.execute("SELECT COUNT(*) FROM bank_accounts").fetchone()[0])
    person_count = int(conn.execute("SELECT COUNT(*) FROM persons").fetchone()[0])
    settlement_count = int(conn.execute("SELECT COUNT(*) FROM settlements").fetchone()[0])
    transfer_count = int(conn.execute("SELECT COUNT(*) FROM transfers").fetchone()[0])
    cat_count = int(conn.execute("SELECT COUNT(*) FROM categories").fetchone()[0])

    profile = conn.execute(
        "SELECT name, email, phone, currency, bin_retention_days FROM user_profile ORDER BY id ASC LIMIT 1"
    ).fetchone()
    profile_customized = bool(
        profile
        and (
            (profile["name"] or "User") != "User"
            or (profile["email"] or "") != ""
            or (profile["phone"] or "") != ""
            or (profile["currency"] or "INR") != "INR"
            or int(profile["bin_retention_days"] or 7) != 7
        )
    )

    has_data = (
        tx_count > 0
        or acc_count > 0
        or person_count > 0
        or settlement_count > 0
        or transfer_count > 0
        or cat_count > len(DEFAULT_CATEGORIES)
        or profile_customized
    )
    return {
        "has_data": has_data,
        "transactions": tx_count,
        "accounts": acc_count,
        "persons": person_count,
        "settlements": settlement_count,
        "transfers": transfer_count,
    }


def _is_legacy_claimed(sync_conn: sqlite3.Connection) -> bool:
    row = sync_conn.execute(
        "SELECT value FROM migration_meta WHERE key = 'legacy_claimed'"
    ).fetchone()
    return bool(row and row["value"] == "1")


def _mark_legacy_claimed(sync_conn: sqlite3.Connection) -> None:
    with sync_conn:
        sync_conn.execute(
            """
            INSERT INTO migration_meta (key, value, updated_at)
            VALUES ('legacy_claimed', '1', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
            ON CONFLICT(key) DO UPDATE SET
                value = '1',
                updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
            """
        )


@router.get("/legacy-status")
def get_legacy_status(
    conn: sqlite3.Connection = Depends(get_db),
    sync_conn: sqlite3.Connection = Depends(get_sync_db),
):
    summary = _inspect_legacy_summary(conn)
    claimed = _is_legacy_claimed(sync_conn)
    return {
        "has_legacy_data": bool(summary["has_data"]),
        "claimed": claimed,
        "summary": {
            "transactions": summary["transactions"],
            "accounts": summary["accounts"],
            "persons": summary["persons"],
            "settlements": summary["settlements"],
            "transfers": summary["transfers"],
        },
    }


@router.post("/claim-legacy")
def claim_legacy_db(
    conn: sqlite3.Connection = Depends(get_db),
    sync_conn: sqlite3.Connection = Depends(get_sync_db),
):
    """Exports the existing server SQLite database once to bootstrap the first client device."""
    if _is_legacy_claimed(sync_conn):
        raise AppError(
            "LEGACY_ALREADY_CLAIMED",
            "Existing server data was already imported into a client workspace. Use a Sync Link Code or Backup & Restore to copy data to another device.",
            409,
        )

    summary = _inspect_legacy_summary(conn)
    if not summary["has_data"]:
        raise AppError(
            "NO_LEGACY_DATA",
            "No existing server financial data found to import.",
            404,
        )

    temp_fd, temp_path = tempfile.mkstemp(suffix=".db")
    os.close(temp_fd)
    try:
        dest_conn = sqlite3.connect(temp_path)
        try:
            conn.backup(dest_conn)
        finally:
            dest_conn.close()

        with open(temp_path, "rb") as f:
            db_bytes = f.read()

        _mark_legacy_claimed(sync_conn)
        return Response(
            content=db_bytes,
            media_type="application/vnd.sqlite3",
            headers={"Content-Disposition": 'attachment; filename="legacy_expense_tracker.db"'},
        )
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


@router.post("/dismiss")
def dismiss_legacy_claim(sync_conn: sqlite3.Connection = Depends(get_sync_db)):
    _mark_legacy_claimed(sync_conn)
    return {"status": "dismissed"}
