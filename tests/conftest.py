"""Shared test fixtures configuring PostgreSQL test database or SQLite fallback."""

import os
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker, Session
from app.config.settings import TEST_DATABASE_URL
from app.database.connection import Base, get_engine, get_session_factory, AppSession
from app.database.migrations.migration_manager import init_database, seed_default_data


@pytest.fixture(scope="session", autouse=True)
def setup_test_database():
    """Ensure test database is initialized with authoritative tables and seed data."""
    try:
        eng = get_engine(TEST_DATABASE_URL)
        init_database(eng, seed_defaults=True)
    except Exception as e:
        # Fallback to SQLite in-memory if PostgreSQL test DB is unavailable
        eng = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=eng)
        seed_default_data(eng)


@pytest.fixture
def db_session():
    """
    Provide an isolated transactional database session for each test.
    Automatically rolls back changes at test completion to maintain zero test interference.
    """
    try:
        from app.database.connection import AuxBase, aux_engine
        with aux_engine.begin() as aux_conn:
            for table in reversed(AuxBase.metadata.sorted_tables):
                aux_conn.execute(table.delete())

        eng = get_engine(TEST_DATABASE_URL)
        connection = eng.connect()
        transaction = connection.begin()

        session = AppSession(bind=connection, join_transaction_mode="create_savepoint")
        nested = connection.begin_nested()

        @event.listens_for(session, "after_transaction_end")
        def restart_savepoint(sess, trans):
            nonlocal nested
            if not nested.is_active:
                nested = connection.begin_nested()

        yield session

        session.close()
        transaction.rollback()
        connection.close()

        with aux_engine.begin() as aux_conn:
            for table in reversed(AuxBase.metadata.sorted_tables):
                aux_conn.execute(table.delete())

    except Exception:
        # Fallback for environments without running PostgreSQL
        eng = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=eng)
        seed_default_data(eng)
        SessionFactory = sessionmaker(bind=eng, autocommit=False, autoflush=False)
        session = SessionFactory()

        yield session

        session.close()
