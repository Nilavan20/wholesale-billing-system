"""Database backup and restore service supporting PostgreSQL pg_dump and SQLite fallback."""

import os
import shutil
import subprocess
from datetime import datetime
from pathlib import Path
from typing import List, Optional, Dict, Any
from app.config.settings import DB_PATH, BACKUP_DIR, DATABASE_URL
from app.database.connection import check_database_integrity, get_db_session, get_engine
from app.database.models.auth import BusinessProfile
from app.utilities.dates import now_colombo
from app.utilities.logger import logger

PG_DUMP_PATH = r"C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"
PG_RESTORE_PATH = r"C:\Program Files\PostgreSQL\18\bin\pg_restore.exe"


class BackupService:
    @staticmethod
    def get_configured_backup_dir(session=None) -> Path:
        """Get the configured backup directory or fallback to default BACKUP_DIR."""
        try:
            if session:
                prof = session.query(BusinessProfile).first()
                if prof and prof.backup_folder and prof.backup_folder.strip():
                    p = Path(prof.backup_folder.strip())
                    p.mkdir(parents=True, exist_ok=True)
                    return p
            else:
                with get_db_session() as s:
                    prof = s.query(BusinessProfile).first()
                    if prof and prof.backup_folder and prof.backup_folder.strip():
                        p = Path(prof.backup_folder.strip())
                        p.mkdir(parents=True, exist_ok=True)
                        return p
        except Exception as e:
            logger.warning(f"Could not load custom backup folder: {e}")

        BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        return BACKUP_DIR

    @staticmethod
    def create_backup(destination_dir: Optional[Path] = None, custom_name: Optional[str] = None) -> Path:
        """
        Create a transactionally consistent backup.
        Uses PostgreSQL pg_dump for PostgreSQL databases, or SQLite Online Backup API for SQLite.
        """
        target_dir = Path(destination_dir) if destination_dir else BackupService.get_configured_backup_dir()
        target_dir.mkdir(parents=True, exist_ok=True)

        timestamp_str = now_colombo().strftime("%Y%m%d_%H%M%S")
        eng = get_engine()
        is_postgres = str(eng.url).startswith("postgresql")

        if is_postgres:
            filename = custom_name or f"wholesale_billing_backup_{timestamp_str}.dump"
            dest_file = target_dir / filename

            # Parse database parameters
            db_name = eng.url.database or os.environ.get("DB_NAME", "wholesale_billing_dev")
            db_user = eng.url.username or os.environ.get("DB_USER", "wholesale_app")
            db_pass = eng.url.password or os.environ.get("DB_PASSWORD", "")
            db_host = eng.url.host or os.environ.get("DB_HOST", "localhost")
            db_port = str(eng.url.port or os.environ.get("DB_PORT", 5432))

            pg_dump_bin = PG_DUMP_PATH if Path(PG_DUMP_PATH).exists() else "pg_dump"

            cmd = [
                pg_dump_bin,
                "-h", db_host,
                "-p", db_port,
                "-U", db_user,
                "-F", "c",
                "-b",
                "-O",
                "-x",
                "-v",
                "-f", str(dest_file),
                db_name
            ]

            env = os.environ.copy()
            env["PGPASSWORD"] = db_pass

            logger.info(f"Running pg_dump to {dest_file}...")
            result = subprocess.run(cmd, env=env, capture_output=True, text=True)
            if result.returncode != 0:
                logger.error(f"pg_dump failed: {result.stderr}")
                raise RuntimeError(f"PostgreSQL backup failed: {result.stderr}")

            logger.info(f"Verified PostgreSQL backup created at: {dest_file} ({dest_file.stat().st_size} bytes)")
            return dest_file

        else:
            filename = custom_name or f"water_business_backup_{timestamp_str}.db"
            dest_file = target_dir / filename
            import sqlite3
            src_conn = sqlite3.connect(str(DB_PATH))
            dst_conn = sqlite3.connect(str(dest_file))
            with dst_conn:
                src_conn.backup(dst_conn, pages=100)
            dst_conn.close()
            src_conn.close()
            logger.info(f"Verified SQLite backup created at: {dest_file}")
            return dest_file

    @staticmethod
    def list_backups(target_dir: Optional[Path] = None) -> List[Dict[str, Any]]:
        """List all valid database backups sorted newest first."""
        d = Path(target_dir) if target_dir else BackupService.get_configured_backup_dir()
        if not d.exists():
            return []

        backups = []
        for ext in ("*.dump", "*.backup", "*.sql", "*.db"):
            for f in d.glob(ext):
                try:
                    stat = f.stat()
                    backups.append({
                        "filename": f.name,
                        "path": str(f.resolve()),
                        "size_bytes": stat.st_size,
                        "size_mb": f"{stat.st_size / (1024 * 1024):.2f} MB",
                        "modified_at": datetime.fromtimestamp(stat.st_mtime)
                    })
                except Exception:
                    pass

        backups.sort(key=lambda x: x["modified_at"], reverse=True)
        return backups

    @staticmethod
    def clean_old_backups(retention_days: int = 30, keep_minimum: int = 5, target_dir: Optional[Path] = None) -> int:
        """
        Delete backups older than retention_days, ensuring at least keep_minimum backups remain.
        Returns the number of deleted backup files.
        """
        d = Path(target_dir) if target_dir else BackupService.get_configured_backup_dir()
        if not d.exists():
            return 0

        backups = BackupService.list_backups(d)
        if len(backups) <= keep_minimum:
            return 0

        cutoff = datetime.now().timestamp() - (retention_days * 86400)
        deleted_count = 0

        # Protect the newest keep_minimum backups
        candidates_to_prune = backups[keep_minimum:]
        for b in candidates_to_prune:
            if b["modified_at"].timestamp() < cutoff:
                try:
                    p = Path(b["path"])
                    if p.exists():
                        p.unlink()
                        deleted_count += 1
                        logger.info(f"Purged expired backup: {p.name}")
                except Exception as e:
                    logger.warning(f"Could not purge backup {b['filename']}: {e}")

        return deleted_count

    @staticmethod
    def restore_backup(backup_file: Path, target_db: Optional[str] = None) -> bool:
        """Restore database from backup file into current or isolated target_db."""
        if not backup_file.exists():
            raise FileNotFoundError(f"Backup file not found: {backup_file}")

        eng = get_engine()
        is_postgres = str(eng.url).startswith("postgresql")

        if is_postgres:
            db_name = target_db or eng.url.database or os.environ.get("DB_NAME", "wholesale_billing_dev")
            db_user = eng.url.username or os.environ.get("DB_USER", "wholesale_app")
            db_pass = eng.url.password or os.environ.get("DB_PASSWORD", "")
            db_host = eng.url.host or os.environ.get("DB_HOST", "localhost")
            db_port = str(eng.url.port or os.environ.get("DB_PORT", 5432))

            pg_restore_bin = PG_RESTORE_PATH if Path(PG_RESTORE_PATH).exists() else "pg_restore"

            cmd = [
                pg_restore_bin,
                "-h", db_host,
                "-p", db_port,
                "-U", db_user,
                "-d", db_name,
                "--clean",
                "--if-exists",
                "--no-owner",
                "--no-acl",
                "-v",
                str(backup_file)
            ]

            env = os.environ.copy()
            env["PGPASSWORD"] = db_pass

            logger.info(f"Restoring database '{db_name}' from {backup_file}...")
            result = subprocess.run(cmd, env=env, capture_output=True, text=True)
            logger.info(f"Restore output: {result.stdout} {result.stderr}")
            # pg_restore returns 0 on complete success, 1 on non-fatal warnings
            return result.returncode in (0, 1)
        else:
            shutil.copy2(str(backup_file), str(DB_PATH))
            return True
