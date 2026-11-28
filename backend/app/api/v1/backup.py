import os
import shutil
import sqlite3
import tempfile
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import FileResponse

from app.core.database import _migrate_schema_if_needed, get_db
from app.core.exceptions import AppError

router = APIRouter(prefix="/backup", tags=["Backup & Restore"])

REQUIRED_TABLES = {"bank_accounts", "categories", "persons", "transactions", "settlements"}


@router.get("/download")
def download_backup(conn: sqlite3.Connection = Depends(get_db)):
    """Generates an ACID-consistent snapshot of the SQLite database using SQLite's online backup API."""
    temp_dir = tempfile.gettempdir()
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    filename = f"expense_tracker_backup_{timestamp}.db"
    backup_path = os.path.join(temp_dir, filename)

    dest_conn = sqlite3.connect(backup_path)
    try:
        conn.backup(dest_conn)
    finally:
        dest_conn.close()

    return FileResponse(
        path=backup_path,
        media_type="application/vnd.sqlite3",
        filename=filename,
    )


@router.post("/restore")
async def restore_backup(
    file: UploadFile = File(...), conn: sqlite3.Connection = Depends(get_db)
):
    """Restores database from an uploaded SQLite .db file after validating schema integrity."""
    if not file.filename or not file.filename.endswith((".db", ".sqlite", ".sqlite3")):
        raise AppError(
            "INVALID_FILE_TYPE",
            "Uploaded file must be a SQLite database file (.db, .sqlite, .sqlite3).",
            400,
        )

    temp_fd, temp_path = tempfile.mkstemp(suffix=".db")
    os.close(temp_fd)

    try:
        with open(temp_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        # Validate that this is a valid SQLite DB and contains required tables
        try:
            uploaded_conn = sqlite3.connect(temp_path)
            cursor = uploaded_conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
            tables = {row[0] for row in cursor.fetchall()}
        except sqlite3.DatabaseError:
            raise AppError("CORRUPT_DATABASE", "The uploaded file is not a valid SQLite database.", 400)

        missing_tables = REQUIRED_TABLES - tables
        if missing_tables:
            uploaded_conn.close()
            raise AppError(
                "INVALID_SCHEMA",
                f"The uploaded database is missing required tables: {', '.join(sorted(missing_tables))}.",
                400,
            )

        # Safely restore uploaded database content into active connection
        try:
            uploaded_conn.backup(conn)
        finally:
            uploaded_conn.close()

        # Apply any newer migrations if restoring an older backup
        _migrate_schema_if_needed(conn)

        return {
            "status": "success",
            "message": "Database restored successfully.",
            "restored_at": datetime.now(timezone.utc).isoformat(),
        }
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass
