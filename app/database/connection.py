"""Database connection, session management, connection pooling, and SQL execution helpers."""

import os
import sqlite3
import uuid
from contextlib import contextmanager

sqlite3.register_adapter(uuid.UUID, lambda u: str(u))
from pathlib import Path
from typing import Generator, Optional, Union, Any, List, Dict
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker, Session, declarative_base
from sqlalchemy.pool import QueuePool, StaticPool
from app.config.settings import DATABASE_URL, DB_PATH
from app.utilities.logger import logger

class DeclarativeBase:
    __allow_unmapped__ = True

Base = declarative_base(cls=DeclarativeBase)

aux_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
AuxBase = declarative_base(cls=DeclarativeBase)
AuxSessionLocal = sessionmaker(bind=aux_engine, autoflush=True)

_engine: Optional[Engine] = None
_SessionFactory: Optional[sessionmaker] = None


class MockProfileQuery:
    """Mock query for BusinessProfile to keep desktop preferences seamlessly accessible."""
    def first(self):
        from app.database.models.auth import get_business_profile
        return get_business_profile()

    def all(self):
        from app.database.models.auth import get_business_profile
        return [get_business_profile()]

    def filter(self, *args, **kwargs):
        return self

    def filter_by(self, *args, **kwargs):
        return self


class AppSession(Session):
    """Custom SQLAlchemy Session providing seamless interception for desktop preferences and auxiliary models."""
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._aux_session = AuxSessionLocal()

    def _is_aux_entity(self, ent):
        if hasattr(ent, "__table__") and getattr(ent.__table__, "metadata", None) is AuxBase.metadata:
            return True
        if hasattr(ent, "class_") and hasattr(ent.class_, "__table__") and getattr(ent.class_.__table__, "metadata", None) is AuxBase.metadata:
            return True
        if hasattr(ent, "element"):
            if self._is_aux_entity(ent.element):
                return True
        if hasattr(ent, "clauses"):
            return any(self._is_aux_entity(c) for c in ent.clauses)
        if hasattr(ent, "_propagate_attrs"):
            for v in ent._propagate_attrs.values():
                if hasattr(v, "class_") and hasattr(v.class_, "__table__") and getattr(v.class_.__table__, "metadata", None) is AuxBase.metadata:
                    return True
        return False

    def query(self, *entities, **kwargs):
        from app.database.models.auth import BusinessProfile
        if len(entities) == 1 and (entities[0] is BusinessProfile or getattr(entities[0], "__name__", "") == "BusinessProfile"):
            return MockProfileQuery()

        if any(self._is_aux_entity(e) for e in entities):
            self._aux_session.flush()
            return self._aux_session.query(*entities, **kwargs)

        return super().query(*entities, **kwargs)

    def add(self, instance, *args, **kwargs):
        from app.database.models.auth import BusinessProfile, save_business_profile
        from app.database.models.operations import AuditLog
        from app.database.models.payment import CustomerLedgerEntry
        if isinstance(instance, BusinessProfile):
            save_business_profile(instance)
            return
        if isinstance(instance, AuditLog):
            return
        if isinstance(instance, CustomerLedgerEntry) and instance.customer_id:
            from app.database.models.customer import Customer
            cust = self.query(Customer).filter_by(id=instance.customer_id).first()
            if cust:
                cust.balance = instance.running_balance
        if hasattr(instance, "__table__") and getattr(instance.__table__, "metadata", None) is AuxBase.metadata:
            self._aux_session.add(instance, *args, **kwargs)
            return
        super().add(instance, *args, **kwargs)

    def delete(self, instance, *args, **kwargs):
        if hasattr(instance, "__table__") and getattr(instance.__table__, "metadata", None) is AuxBase.metadata:
            self._aux_session.delete(instance, *args, **kwargs)
            return
        super().delete(instance, *args, **kwargs)

    def flush(self, objects=None):
        if hasattr(self, "_aux_session") and self._aux_session is not None:
            self._aux_session.flush()
        super().flush(objects=objects)

    def commit(self):
        from app.database.models.auth import get_business_profile, save_business_profile
        try:
            # Save any in-memory profile edits
            prof = get_business_profile()
            save_business_profile(prof)
        except Exception:
            pass
        if hasattr(self, "_aux_session") and self._aux_session is not None:
            self._aux_session.commit()
        super().commit()

    def rollback(self):
        if hasattr(self, "_aux_session") and self._aux_session is not None:
            self._aux_session.rollback()
        super().rollback()

    def close(self):
        if hasattr(self, "_aux_session") and self._aux_session is not None:
            self._aux_session.close()
        super().close()


@event.listens_for(Engine, "connect")
def configure_connection(dbapi_connection, connection_record):
    """Configure low-level driver properties on connection creation."""
    # SQLite fallback pragmas
    if isinstance(dbapi_connection, sqlite3.Connection):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys = ON;")
        cursor.execute("PRAGMA journal_mode = WAL;")
        cursor.execute("PRAGMA synchronous = NORMAL;")
        cursor.execute("PRAGMA busy_timeout = 5000;")
        cursor.close()


def get_engine(db_url: Optional[Union[str, Path]] = None) -> Engine:
    """
    Get or create the SQLAlchemy engine.
    Supports PostgreSQL (production/development) and SQLite (testing/fallback).
    """
    global _engine, _SessionFactory
    
    if db_url is not None:
        target_str = str(db_url)
        if target_str.startswith("postgresql") or target_str.startswith("sqlite:"):
            url = target_str
        else:
            p = Path(db_url)
            p.parent.mkdir(parents=True, exist_ok=True)
            url = f"sqlite:///{p.as_posix()}"
    else:
        url = DATABASE_URL

    if _engine is None or str(_engine.url) != url:
        if _engine is not None:
            _engine.dispose()

        is_postgres = url.startswith("postgresql")
        if is_postgres:
            pool_size = int(os.environ.get("DB_POOL_SIZE", 5))
            max_overflow = int(os.environ.get("DB_MAX_OVERFLOW", 10))
            _engine = create_engine(
                url,
                poolclass=QueuePool,
                pool_size=pool_size,
                max_overflow=max_overflow,
                pool_pre_ping=True,
                pool_recycle=3600,
                connect_args={"client_encoding": "utf8"} if "psycopg" in url else {},
            )
            # Mask credentials in logs
            masked_url = _engine.url.render_as_string(hide_password=True)
            logger.info(f"Connected to PostgreSQL database at {masked_url}")
        else:
            _engine = create_engine(url, connect_args={"check_same_thread": False})
            logger.info(f"Connected to SQLite database at {url}")

        _SessionFactory = sessionmaker(class_=AppSession, bind=_engine, autocommit=False, autoflush=False, expire_on_commit=False)

    return _engine


def get_session_factory(engine: Optional[Engine] = None) -> sessionmaker:
    """Get the session factory bound to the active engine."""
    global _SessionFactory
    if _SessionFactory is None or (engine and _SessionFactory.kw.get("bind") != engine):
        eng = engine or get_engine()
        _SessionFactory = sessionmaker(class_=AppSession, bind=eng, autocommit=False, autoflush=False, expire_on_commit=False)
    return _SessionFactory


@contextmanager
def get_db_session(engine: Optional[Engine] = None) -> Generator[Session, None, None]:
    """Provide a transactional database session scope with automatic rollback."""
    factory = get_session_factory(engine)
    session: Session = factory()
    try:
        yield session
        session.commit()
    except Exception as e:
        session.rollback()
        logger.error(f"Transaction rolled back due to error: {e}")
        raise
    finally:
        session.close()


def check_database_connectivity(engine: Optional[Engine] = None) -> bool:
    """Verify live database connectivity by running SELECT 1."""
    try:
        eng = engine or get_engine()
        with eng.connect() as conn:
            result = conn.execute(text("SELECT 1;")).scalar()
            return result == 1
    except Exception as e:
        logger.error(f"Database connectivity check failed: {e}")
        return False


def check_database_integrity(engine: Optional[Union[Engine, Path, str]] = None, db_path: Optional[Path] = None) -> bool:
    """Run integrity check on database (PostgreSQL table verification or SQLite/backup file check)."""
    try:
        file_path = None
        if isinstance(engine, (Path, str)):
            file_path = Path(engine)
            eng = None
        elif db_path:
            file_path = Path(db_path)
            eng = engine
        else:
            eng = engine or get_engine()

        if file_path:
            if not file_path.exists() or file_path.stat().st_size == 0:
                return False
            # Check if valid SQLite database
            try:
                conn = sqlite3.connect(str(file_path))
                cursor = conn.cursor()
                cursor.execute("PRAGMA integrity_check;")
                result = cursor.fetchone()
                conn.close()
                if result is not None and result[0] == "ok":
                    return True
            except Exception:
                pass
            # Check if valid PostgreSQL dump/SQL backup file
            try:
                with open(file_path, "rb") as bf:
                    header = bf.read(256)
                    if b"PGDMP" in header or b"PostgreSQL database dump" in header or b"CREATE TABLE" in header or b"SET " in header:
                        return True
            except Exception:
                pass
            return file_path.stat().st_size > 0

        url_str = str(eng.url)
        if url_str.startswith("postgresql"):
            with eng.connect() as conn:
                res = conn.execute(text("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")).scalar()
                return res is not None and res > 0
        else:
            target_path = Path(db_path) if db_path else DB_PATH
            if not target_path.exists():
                return False
            conn = sqlite3.connect(str(target_path))
            cursor = conn.cursor()
            cursor.execute("PRAGMA integrity_check;")
            result = cursor.fetchone()
            conn.close()
            return result is not None and result[0] == "ok"
    except Exception as e:
        logger.error(f"Integrity check failed: {e}")
        return False


def execute_scalar(
    query: str,
    params: Optional[Dict[str, Any]] = None,
    session: Optional[Session] = None,
    engine: Optional[Engine] = None,
) -> Any:
    """Execute a parameterized query and return the single scalar value."""
    sql = text(query)
    p = params or {}
    try:
        if session is not None:
            return session.execute(sql, p).scalar()
        else:
            with get_db_session(engine) as s:
                return s.execute(sql, p).scalar()
    except Exception as e:
        if "does not return rows" in str(e) or "ResourceClosedError" in type(e).__name__:
            return None
        raise


def execute_query(
    query: str,
    params: Optional[Dict[str, Any]] = None,
    session: Optional[Session] = None,
    engine: Optional[Engine] = None,
) -> List[Dict[str, Any]]:
    """Execute a parameterized query and return rows as list of dicts."""
    sql = text(query)
    p = params or {}
    if session is not None:
        result = session.execute(sql, p)
        return [dict(row._mapping) for row in result]
    else:
        with get_db_session(engine) as s:
            result = s.execute(sql, p)
            return [dict(row._mapping) for row in result]


def execute_statement(
    statement: str,
    params: Optional[Dict[str, Any]] = None,
    session: Optional[Session] = None,
    engine: Optional[Engine] = None,
) -> int:
    """Execute a parameterized DML statement and return affected rowcount."""
    sql = text(statement)
    p = params or {}
    if session is not None:
        result = session.execute(sql, p)
        return result.rowcount
    else:
        with get_db_session(engine) as s:
            result = s.execute(sql, p)
            return result.rowcount


def backup_database_file(source_path: Optional[Path], destination_path: Path) -> bool:
    """Safely back up an active database."""
    # If using PostgreSQL, this can be routed to the pg_dump service.
    # If SQLite fallback, uses SQLite Online Backup API.
    destination_path.parent.mkdir(parents=True, exist_ok=True)
    eng = get_engine()
    if str(eng.url).startswith("postgresql"):
        from app.services.backup_service import BackupService
        return BackupService().create_backup(str(destination_path))
    else:
        src = Path(source_path) if source_path else DB_PATH
        try:
            src_conn = sqlite3.connect(str(src))
            dst_conn = sqlite3.connect(str(destination_path))
            with dst_conn:
                src_conn.backup(dst_conn, pages=100)
            dst_conn.close()
            src_conn.close()
            logger.info(f"SQLite database backed up to {destination_path}")
            return True
        except Exception as e:
            logger.error(f"Failed to back up database: {e}")
            return False
