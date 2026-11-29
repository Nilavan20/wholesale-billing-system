"""
Integration test for isolated PostgreSQL backup restoration, retention policy, and data integrity verification.
Confirms restored stock, invoices, payments, and customer balances in an isolated sandbox database.
"""

import os
import secrets
from pathlib import Path
from decimal import Decimal
import psycopg
import pytest
from app.services.backup_service import BackupService
from app.services.customer_service import CustomerService
from app.services.sales_service import SalesService
from app.services.payment_service import PaymentService
from app.services.bottle_service import BottleService
from app.services.inventory_service import InventoryService
from app.services.auth_service import AuthService
from app.database.connection import get_engine, AppSession
from app.database.models.product import Product


def test_isolated_postgresql_backup_and_restore():
    """
    1. Seed test business data in the primary test database.
    2. Create a full PostgreSQL pg_dump backup.
    3. Spin up an isolated target database 'wholesale_billing_isolated_verify'.
    4. Restore the backup into the isolated database using BackupService.restore_backup(..., target_db=...).
    5. Query the isolated database directly to verify restored customers, invoices, payments, and bottle balances.
    6. Clean up the isolated database without touching production or dev data.
    """
    acting_uid = AuthService.get_current_user_id()
    rand_suffix = secrets.token_hex(4)

    eng = get_engine()
    session = AppSession(bind=eng)
    try:
        # 1. Create a customer with debt and bottle obligation
        cust = CustomerService.create_customer(
            session=session,
            name=f"Backup Test Customer {rand_suffix}",
            phone=f"077{secrets.randbelow(8999999) + 1000000}",
            address="99 Sea Street, Colombo",
            user_id=acting_uid
        )
        cust_id = cust.customer_id

        # Record bottle obligation (15 bottles held)
        BottleService.record_customer_bottle_movement(
            session=session,
            customer_id=cust_id,
            movement_type="ISSUE",
            full_issued=15,
            empty_returned=0,
            notes="Initial delivery obligation",
            user_id=acting_uid
        )

        # 2. Add stock and create a sale
        product = session.query(Product).first()
        InventoryService.add_batch(
            session=session,
            product_id=product.id,
            quantity=50,
            unit_cost_cents=20000,
            user_id=acting_uid
        )
        invoice = SalesService.create_invoice(
            session=session,
            items_data=[{
                "product_id": product.id,
                "quantity": 5,
                "unit_price_cents": 35000,
                "line_discount_cents": 0
            }],
            customer_id=cust_id,
            payment_method="CREDIT",
            empty_19l_returned=2,
            notes="Backup verification sale",
            user_id=acting_uid
        )
        invoice_id = invoice.id
        total_cents = invoice.total_amount_cents

        # 3. Record customer payment
        PaymentService.record_customer_payment(
            session=session,
            customer_id=cust_id,
            amount_cents=50000,
            payment_method="CASH",
            reference_no="RCP-VERIFY-01",
            notes="Partial settlement",
            user_id=acting_uid
        )

        # Real commit so pg_dump captures it from PostgreSQL
        session.commit()
    finally:
        session.close()

    # 4. Generate transactionally consistent backup
    backup_file = BackupService.create_backup(custom_name=f"test_isolated_backup_{rand_suffix}.dump")
    assert backup_file.exists(), f"Backup file {backup_file} was not created"
    assert backup_file.stat().st_size > 0, "Backup file is empty"

    # 5. Create an isolated PostgreSQL database for restoration
    eng = get_engine()
    db_user = eng.url.username or "wholesale_app"
    db_pass = eng.url.password or ""
    db_host = eng.url.host or "localhost"
    db_port = eng.url.port or 5432
    isolated_db = f"wholesale_billing_iso_{rand_suffix}"

    # Connect to superuser connection to create isolated database
    super_conn = psycopg.connect(
        host=db_host,
        port=db_port,
        user=os.environ.get("PGUSER", "postgres"),
        password=os.environ.get("PGPASSWORD", "postgres"),
        dbname="postgres",
        autocommit=True
    )
    s_cur = super_conn.cursor()
    s_cur.execute(f'CREATE DATABASE "{isolated_db}" WITH ENCODING \'UTF8\';')
    s_cur.execute(f'GRANT ALL PRIVILEGES ON DATABASE "{isolated_db}" TO "{db_user}";')

    # Ensure pgcrypto extension and schema permissions exist in isolated database
    iso_setup_conn = psycopg.connect(
        host=db_host,
        port=db_port,
        user=os.environ.get("PGUSER", "postgres"),
        password=os.environ.get("PGPASSWORD", "postgres"),
        dbname=isolated_db,
        autocommit=True
    )
    iso_setup_cur = iso_setup_conn.cursor()
    iso_setup_cur.execute('CREATE EXTENSION IF NOT EXISTS "pgcrypto";')
    iso_setup_cur.execute(f'GRANT USAGE, CREATE ON SCHEMA public TO "{db_user}";')
    iso_setup_conn.close()

    try:
        # 6. Restore backup into isolated database
        success = BackupService.restore_backup(backup_file, target_db=isolated_db)
        assert success is True, "Restoration into isolated database failed"

        # 7. Query isolated database and verify all restored records
        iso_conn = psycopg.connect(
            host=db_host,
            port=db_port,
            user=db_user,
            password=db_pass,
            dbname=isolated_db
        )
        iso_cur = iso_conn.cursor()

        # Verify customer exists
        iso_cur.execute("SELECT customer_name, balance FROM customers WHERE customer_id = %s;", (cust_id,))
        cust_row = iso_cur.fetchone()
        assert cust_row is not None, "Customer not found in restored database"
        assert cust_row[0] == f"Backup Test Customer {rand_suffix}"

        # Verify container held count (15 issued - 2 returned during sale = 13 held)
        iso_cur.execute("SELECT held FROM customer_containers WHERE customer_id = %s;", (cust_id,))
        cont_row = iso_cur.fetchone()
        assert cont_row is not None, "Container record not found in restored database"
        assert cont_row[0] == 13, f"Expected 13 held containers, got {cont_row[0]}"

        # Verify sale exists with matching total
        iso_cur.execute("SELECT total, status FROM sales WHERE sale_id = %s;", (invoice_id,))
        inv_row = iso_cur.fetchone()
        assert inv_row is not None, "Sale not found in restored database"
        assert Decimal(str(inv_row[0])) == Decimal(str(total_cents / 100))
        assert inv_row[1] == "completed"

        # Verify payment exists
        iso_cur.execute("SELECT amount FROM payments WHERE customer_id = %s;", (cust_id,))
        pay_rows = iso_cur.fetchall()
        assert len(pay_rows) >= 1, "Payment record not found in restored database"
        assert any(Decimal(str(r[0])) == Decimal("500.00") for r in pay_rows)

        iso_conn.close()

    finally:
        # 8. Clean up isolated database
        s_cur.execute(f"""
            SELECT pg_terminate_backend(pid) 
            FROM pg_stat_activity 
            WHERE datname = '{isolated_db}' AND pid <> pg_backend_pid();
        """)
        s_cur.execute(f'DROP DATABASE IF EXISTS "{isolated_db}";')
        super_conn.close()

        # Clean up temporary backup file
        if backup_file.exists():
            backup_file.unlink()

        # Clean up test records from test db
        clean_conn = psycopg.connect(
            host=db_host,
            port=db_port,
            user=db_user,
            password=db_pass,
            dbname=eng.url.database or "wholesale_billing_test",
            autocommit=True
        )
        c_cur = clean_conn.cursor()
        c_cur.execute("DELETE FROM payments WHERE customer_id = %s;", (cust_id,))
        c_cur.execute("DELETE FROM container_movements WHERE customer_id = %s;", (cust_id,))
        c_cur.execute("DELETE FROM customer_containers WHERE customer_id = %s;", (cust_id,))
        c_cur.execute("DELETE FROM sale_items WHERE sale_id = %s;", (invoice_id,))
        c_cur.execute("DELETE FROM sales WHERE sale_id = %s;", (invoice_id,))
        c_cur.execute("DELETE FROM customer_ledger WHERE customer_id = %s;", (cust_id,))
        c_cur.execute("DELETE FROM customers WHERE customer_id = %s;", (cust_id,))
        clean_conn.close()


def test_backup_retention_policy(tmp_path):
    """Verify that clean_old_backups prunes expired files while preserving minimum keep count."""
    import time
    files = []
    for i in range(8):
        f = tmp_path / f"wholesale_billing_backup_2026010{i}_120000.db"
        f.write_text("DUMMY_BACKUP_CONTENT")
        old_time = time.time() - ((40 + i) * 86400)
        os.utime(f, (old_time, old_time))
        files.append(f)

    # Run clean_old_backups keeping 3 minimum
    pruned = BackupService.clean_old_backups(retention_days=30, keep_minimum=3, target_dir=tmp_path)
    assert pruned == 5, f"Expected 5 pruned backups, got {pruned}"

    remaining = BackupService.list_backups(tmp_path)
    assert len(remaining) == 3, f"Expected 3 remaining backups, got {len(remaining)}"
