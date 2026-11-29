"""Reset wholesale_billing_test database to pristine state using authoritative install.sql."""

import os
import sys
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parent.parent
if str(root) not in sys.path:
    sys.path.insert(0, str(root))

from app.config.settings import DB_USER, DB_PASSWORD, DB_HOST, DB_PORT, TEST_DB_NAME, TEST_DATABASE_URL
from app.database.connection import get_engine
from app.database.migrations.migration_manager import init_database

def reset_test_db():
    print(f"Resetting {TEST_DB_NAME} to pristine state...")
    env = os.environ.copy()
    if DB_PASSWORD:
        env["PGPASSWORD"] = DB_PASSWORD

    # Drop and recreate public schema
    drop_cmd = [
        "psql", "-h", DB_HOST, "-p", DB_PORT, "-U", DB_USER, "-d", TEST_DB_NAME,
        "-c", "DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO wholesale_app; GRANT ALL ON SCHEMA public TO public;"
    ]
    r1 = subprocess.run(drop_cmd, capture_output=True, text=True, env=env)
    if r1.returncode != 0:
        print("Schema reset error:", r1.stderr)
        return False

    # Execute authoritative install.sql
    root = Path(__file__).resolve().parent.parent
    install_sql = root / "install.sql"
    install_cmd = [
        "psql", "-h", DB_HOST, "-p", DB_PORT, "-U", DB_USER, "-d", TEST_DB_NAME,
        "-v", "ON_ERROR_STOP=1", "-f", str(install_sql)
    ]
    r2 = subprocess.run(install_cmd, capture_output=True, text=True, cwd=str(root), env=env)
    if r2.returncode != 0:
        print("install.sql execution error:", r2.stderr)
        return False

    # Seed defaults (Owner admin, products, units, areas)
    eng = get_engine(TEST_DATABASE_URL)
    init_database(eng, seed_defaults=True)
    print("Database reset and initial seed completed successfully!")
    return True

if __name__ == "__main__":
    reset_test_db()
