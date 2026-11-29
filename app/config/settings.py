"""Application configuration and file system paths."""

import os
import sys
from pathlib import Path
from dotenv import load_dotenv

# Application branding
APP_NAME = "Water Business Manager"
APP_VERSION = "1.0.0"
APP_AUTHOR = "Water Business Solutions"

# Project base path (for assets, templates, migrations, .env)
if getattr(sys, "frozen", False):
    PROJECT_ROOT = Path(sys.executable).parent
    BUNDLE_ROOT = Path(getattr(sys, "_MEIPASS", PROJECT_ROOT))
else:
    PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
    BUNDLE_ROOT = PROJECT_ROOT

ASSETS_DIR = BUNDLE_ROOT / "app" / "assets"
TEMPLATES_DIR = BUNDLE_ROOT / "app" / "reports" / "templates"

# Load local environment configuration (.env)
load_dotenv(PROJECT_ROOT / ".env")

# Persistent User Data Directory: %LOCALAPPDATA%\WaterBusinessManager
if os.name == "nt":
    local_app_data = os.environ.get("LOCALAPPDATA", os.path.expanduser("~\\AppData\\Local"))
    BASE_USER_DIR = Path(local_app_data) / "WaterBusinessManager"
else:
    BASE_USER_DIR = Path.home() / ".water_business_manager"

DATA_DIR = BASE_USER_DIR / "data"
LOG_DIR = BASE_USER_DIR / "logs"
BACKUP_DIR = BASE_USER_DIR / "backups"
EXPORTS_DIR = BASE_USER_DIR / "exports"

# Create directories
for d in (DATA_DIR, LOG_DIR, BACKUP_DIR, EXPORTS_DIR):
    d.mkdir(parents=True, exist_ok=True)

# Load local environment configuration (.env) from project root and from user data directory
load_dotenv(PROJECT_ROOT / ".env")
load_dotenv(BASE_USER_DIR / ".env")

# Database connection configuration (authoritative PostgreSQL 18)
DB_USER = os.environ.get("DB_USER", "wholesale_app")
DB_PASSWORD = os.environ.get("DB_PASSWORD", "")
DB_HOST = os.environ.get("DB_HOST", "localhost")
DB_PORT = os.environ.get("DB_PORT", "5432")
DB_NAME = os.environ.get("DB_NAME", "wholesale_billing_dev")
TEST_DB_NAME = os.environ.get("TEST_DB_NAME", "wholesale_billing_test")

def _build_db_url(dbname: str) -> str:
    if DB_PASSWORD:
        return f"postgresql+psycopg://{DB_USER}:{DB_PASSWORD}@{DB_HOST}:{DB_PORT}/{dbname}"
    return f"postgresql+psycopg://{DB_USER}@{DB_HOST}:{DB_PORT}/{dbname}"

DEFAULT_DEV_DATABASE_URL = _build_db_url(DB_NAME)
DEFAULT_TEST_DATABASE_URL = _build_db_url(TEST_DB_NAME)

DATABASE_URL = os.environ.get("DATABASE_URL") or DEFAULT_DEV_DATABASE_URL
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL") or DEFAULT_TEST_DATABASE_URL

# Legacy DB_PATH fallback for path references
DEFAULT_DB_FILE = DATA_DIR / "business.db"
DB_PATH = Path(os.environ.get("WATER_DB_PATH", str(DEFAULT_DB_FILE)))
