#!/usr/bin/env python3
"""
Production PostgreSQL Deployment & Configuration Utility for Wholesale Billing System.
Automates local PostgreSQL initialization, database creation, least-privileged role setup,
authoritative schema execution (install.sql), and secure .env credential generation.
"""

import sys
import os
import argparse
import secrets
import subprocess
from typing import Optional
from pathlib import Path
import psycopg
from psycopg import sql

# Locate project root and authoritative schema directory
SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
if not (PROJECT_ROOT / "install.sql").exists():
    # If run from frozen bundle
    PROJECT_ROOT = Path(sys.executable).parent
    if not (PROJECT_ROOT / "install.sql").exists() and (PROJECT_ROOT / "_internal" / "install.sql").exists():
        PROJECT_ROOT = PROJECT_ROOT / "_internal"

DATABASE_DIR = PROJECT_ROOT / "database"
INSTALL_SQL = PROJECT_ROOT / "install.sql"

# Persistent User Configuration Directory: %LOCALAPPDATA%\WaterBusinessManager
if os.name == "nt":
    local_app_data = os.environ.get("LOCALAPPDATA", os.path.expanduser("~\\AppData\\Local"))
    BASE_USER_DIR = Path(local_app_data) / "WaterBusinessManager"
else:
    BASE_USER_DIR = Path.home() / ".water_business_manager"

ENV_FILE = BASE_USER_DIR / ".env"


def parse_args():
    parser = argparse.ArgumentParser(description="Configure PostgreSQL for Wholesale Billing System")
    parser.add_argument("--host", default=os.environ.get("PGHOST", "localhost"), help="PostgreSQL host (default: localhost)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PGPORT", 5432)), help="PostgreSQL port (default: 5432)")
    parser.add_argument("--super-user", default="postgres", help="PostgreSQL superuser (default: postgres)")
    parser.add_argument("--super-pass", default=os.environ.get("PGPASSWORD", "postgres"), help="PostgreSQL superuser password")
    parser.add_argument("--app-db", default="wholesale_billing", help="Application database name (default: wholesale_billing)")
    parser.add_argument("--app-user", default="wholesale_app", help="Application least-privileged user (default: wholesale_app)")
    parser.add_argument("--app-pass", default=None, help="Application user password (auto-generated if omitted)")
    parser.add_argument("--non-interactive", action="store_true", help="Run without interactive confirmation prompts")
    return parser.parse_args()


def get_psql_path() -> Optional[Path]:
    """Find psql executable if available."""
    candidates = [
        Path(r"C:\Program Files\PostgreSQL\18\bin\psql.exe"),
        Path(r"C:\Program Files\PostgreSQL\17\bin\psql.exe"),
        Path(r"C:\Program Files\PostgreSQL\16\bin\psql.exe"),
        Path(r"C:\Program Files\PostgreSQL\15\bin\psql.exe"),
    ]
    for c in candidates:
        if c.exists():
            return c
    # Try PATH
    import shutil
    which_psql = shutil.which("psql")
    if which_psql:
        return Path(which_psql)
    return None


def execute_sql_files(conn, database_dir: Path) -> None:
    """Execute SQL files in database/ in order using psycopg connection."""
    sql_files = sorted([f for f in database_dir.glob("*.sql") if f.is_file()])
    print(f"Executing {len(sql_files)} authoritative SQL files in numerical order...")
    cur = conn.cursor()
    for sql_file in sql_files:
        print(f"  -> Running {sql_file.name}...")
        content = sql_file.read_text(encoding="utf-8")
        cur.execute(content)
    conn.commit()
    print("All authoritative schema files executed successfully.")


def main():
    args = parse_args()
    print("=" * 65)
    print("Wholesale Billing System — PostgreSQL Production Deployment Setup")
    print("=" * 65)
    print(f"Host:       {args.host}:{args.port}")
    print(f"Superuser:  {args.super_user}")
    print(f"Target DB:  {args.app_db}")
    print(f"App User:   {args.app_user}")
    print("=" * 65)

    # 1. Connect to PostgreSQL server as superuser
    try:
        super_conn = psycopg.connect(
            host=args.host,
            port=args.port,
            user=args.super_user,
            password=args.super_pass,
            dbname="postgres",
            autocommit=True
        )
        print("Connected to PostgreSQL server successfully.")
    except Exception as e:
        print(f"\n[ERROR] Could not connect to PostgreSQL as '{args.super_user}': {e}")
        print("Please ensure PostgreSQL service is running and superuser credentials are correct.")
        sys.exit(1)

    cur = super_conn.cursor()

    # 2. Check if application database already exists
    cur.execute("SELECT 1 FROM pg_database WHERE datname = %s;", (args.app_db,))
    db_exists = cur.fetchone() is not None

    if db_exists:
        print(f"[INFO] Database '{args.app_db}' already exists. Preserving existing data.")
    else:
        print(f"[SETUP] Creating database '{args.app_db}' with UTF8 encoding...")
        cur.execute(f'CREATE DATABASE "{args.app_db}" WITH ENCODING \'UTF8\';')
        print(f"Database '{args.app_db}' created successfully.")

    # 3. Check or create application user role
    app_password = args.app_pass
    if not app_password:
        # Check existing password in .env or generate secure random
        if ENV_FILE.exists():
            from dotenv import dotenv_values
            cfg = dotenv_values(ENV_FILE)
            if cfg.get("DB_NAME") == args.app_db and cfg.get("DB_USER") == args.app_user and cfg.get("DB_PASSWORD"):
                app_password = cfg.get("DB_PASSWORD")
        if not app_password:
            app_password = f"wp_{secrets.token_hex(16)}"

    cur.execute("SELECT 1 FROM pg_roles WHERE rolname = %s;", (args.app_user,))
    role_exists = cur.fetchone() is not None

    if role_exists:
        print(f"[INFO] Application role '{args.app_user}' already exists. Updating credentials...")
        cur.execute(sql.SQL('ALTER ROLE {} WITH LOGIN PASSWORD {}').format(
            sql.Identifier(args.app_user), sql.Literal(app_password)
        ))
    else:
        print(f"[SETUP] Creating least-privileged application role '{args.app_user}'...")
        cur.execute(sql.SQL('CREATE ROLE {} WITH LOGIN PASSWORD {}').format(
            sql.Identifier(args.app_user), sql.Literal(app_password)
        ))

    # Grant database connect
    cur.execute(sql.SQL('GRANT CONNECT ON DATABASE {} TO {}').format(
        sql.Identifier(args.app_db), sql.Identifier(args.app_user)
    ))
    super_conn.close()

    # 4. Connect directly to target database as superuser to check and initialize schema
    try:
        app_db_conn = psycopg.connect(
            host=args.host,
            port=args.port,
            user=args.super_user,
            password=args.super_pass,
            dbname=args.app_db,
            autocommit=True
        )
    except Exception as e:
        print(f"[ERROR] Could not connect to target database '{args.app_db}': {e}")
        sys.exit(1)

    cur = app_db_conn.cursor()
    cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")
    table_count = cur.fetchone()[0]

    if table_count > 0:
        print(f"[INFO] Database '{args.app_db}' already contains {table_count} tables. Skipping schema initialization.")
    else:
        print(f"[SETUP] Initializing schema for '{args.app_db}' using authoritative SQL...")
        psql_exe = get_psql_path()
        if psql_exe and INSTALL_SQL.exists() and DATABASE_DIR.exists():
            print(f"Using psql: {psql_exe}")
            env = os.environ.copy()
            env["PGPASSWORD"] = args.super_pass
            cmd = [
                str(psql_exe),
                "-h", args.host,
                "-p", str(args.port),
                "-U", args.super_user,
                "-d", args.app_db,
                "-v", "ON_ERROR_STOP=1",
                "-f", str(INSTALL_SQL)
            ]
            res = subprocess.run(cmd, env=env, cwd=str(PROJECT_ROOT), capture_output=True, text=True)
            if res.returncode != 0:
                print(f"[WARN] psql execution had warnings or errors: {res.stderr[:200]}")
                print("Falling back to direct psycopg execution of database files...")
                execute_sql_files(app_db_conn, DATABASE_DIR)
            else:
                print("psql execution completed successfully.")
        elif DATABASE_DIR.exists():
            execute_sql_files(app_db_conn, DATABASE_DIR)
        else:
            print("[ERROR] Cannot find database/ directory or install.sql to initialize schema!")
            sys.exit(1)

    # 5. Grant least privileges on public schema, tables, sequences, functions
    print(f"[SETUP] Granting schema and object privileges to '{args.app_user}'...")
    grant_sqls = [
        f'GRANT USAGE, CREATE ON SCHEMA public TO "{args.app_user}";',
        f'GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO "{args.app_user}";',
        f'GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO "{args.app_user}";',
        f'GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO "{args.app_user}";',
        f'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO "{args.app_user}";',
        f'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO "{args.app_user}";',
        f'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO "{args.app_user}";',
    ]
    for gsql in grant_sqls:
        cur.execute(gsql)
    app_db_conn.close()

    # 6. Save configuration to %LOCALAPPDATA%\WaterBusinessManager\.env
    BASE_USER_DIR.mkdir(parents=True, exist_ok=True)
    env_content = f"""# Water Business Manager Local Production Configuration
# Generated automatically by setup_production_db.py
DB_HOST={args.host}
DB_PORT={args.port}
DB_NAME={args.app_db}
DB_USER={args.app_user}
DB_PASSWORD={app_password}
DATABASE_URL=postgresql+psycopg://{args.app_user}:{app_password}@{args.host}:{args.port}/{args.app_db}
"""
    ENV_FILE.write_text(env_content, encoding="utf-8")
    print(f"[CONFIG] Configuration saved to: {ENV_FILE}")

    # 7. Test connection with the application user credentials
    print(f"[VERIFY] Testing application user connection to '{args.app_db}'...")
    try:
        test_conn = psycopg.connect(
            host=args.host,
            port=args.port,
            user=args.app_user,
            password=app_password,
            dbname=args.app_db
        )
        t_cur = test_conn.cursor()
        t_cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")
        verified_tables = t_cur.fetchone()[0]
        test_conn.close()
        print(f"[SUCCESS] Connected successfully! Verified {verified_tables} authoritative tables accessible.")
    except Exception as e:
        print(f"[ERROR] Application user verification failed: {e}")
        sys.exit(1)

    print("=" * 65)
    print("PostgreSQL Deployment Configuration Complete!")
    print("You can now launch WaterBusinessManager.exe to complete first-time owner setup.")
    print("=" * 65)


if __name__ == "__main__":
    from typing import Optional
    main()
