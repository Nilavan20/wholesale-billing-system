import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
if str(root) not in sys.path:
    sys.path.insert(0, str(root))

from app.config.settings import TEST_DATABASE_URL
from sqlalchemy import create_engine, text
from app.database.migrations.migration_manager import seed_postgresql_defaults

eng = create_engine(TEST_DATABASE_URL)

with eng.connect() as conn:
    rows = conn.execute(text("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name;")).fetchall()
    all_tables = [r[0] for r in rows]
    print("All tables in public schema:", all_tables)

# Base master tables to preserve:
master_tables = {
    'app_users', 'categories', 'units', 'payment_methods', 'expense_categories',
    'areas', 'products', 'product_types', 'customer_groups'
}

tables_to_truncate = [t for t in all_tables if t not in master_tables]

with eng.connect() as conn:
    # Disable triggers temporarily if needed or truncate with CASCADE
    for t in tables_to_truncate:
        try:
            conn.execute(text(f"TRUNCATE TABLE {t} CASCADE;"))
            conn.commit()
            print(f"Truncated: {t}")
        except Exception as e:
            conn.rollback()
            print(f"Failed to truncate {t}: {e}")

    # Reset any non-standard product_types
    # Keep only the default 5 product types
    conn.execute(text("DELETE FROM product_types WHERE sku NOT IN ('W0500', 'W1000', 'W1500', 'W5000', 'W19000');"))
    conn.commit()
    print("Cleaned custom product_types.")

# Re-seed defaults if needed
seed_postgresql_defaults(eng)
print("Test database cleaned and re-seeded successfully.")
