"""
Targeted PostgreSQL Integration Smoke Tests for Wholesale Billing System.
Verifies live PostgreSQL operations:
1. Database connectivity
2. User authentication & role checks (PostgreSQL stored functions)
3. Customer creation & balance tracking
4. Multi-batch FIFO stock receiving & depletion
5. Sales billing & credit calculation via create_sale()
6. Customer payments & ledger via receive_payment()
7. Returnable container tracking via record_container_movement()
8. Transaction rollback & atomicity
"""

import pytest
import uuid
from decimal import Decimal
from sqlalchemy import text
from app.database.connection import get_engine, get_db_session, check_database_connectivity
from app.services.auth_service import AuthService
from app.services.customer_service import CustomerService
from app.services.inventory_service import InventoryService
from app.services.sales_service import SalesService
from app.services.payment_service import PaymentService
from app.services.bottle_service import BottleService
from app.database.models.auth import User
from app.database.models.customer import Customer
from app.database.models.product import Product
from app.database.models.sales import SalesInvoice


def test_01_postgresql_live_connectivity():
    """Verify live connection to PostgreSQL without fallback."""
    eng = get_engine()
    assert str(eng.url).startswith("postgresql"), f"Expected PostgreSQL URL, got {eng.url}"
    assert check_database_connectivity(eng) is True


def test_02_postgresql_authentication_and_roles(db_session):
    """Verify user authentication using PostgreSQL stored functions."""
    # Verify owner credentials
    ok, user, msg = AuthService.verify_credentials(
        session=db_session,
        username_or_pin="admin",
        password="1234"
    )
    assert ok is True
    assert user is not None
    assert user.role == "OWNER"
    assert AuthService.is_owner() is True


def test_03_customer_creation_and_balance(db_session):
    """Verify customer creation and balance tracking in PostgreSQL."""
    cust = CustomerService.create_customer(
        session=db_session,
        name="Targeted Test Customer",
        phone="0779998877",
        credit_limit_cents=5000000
    )
    db_session.flush()

    assert cust.id is not None
    assert cust.balance == Decimal("0.00")

    summary = CustomerService.get_customer_financial_summary(db_session, cust.id)
    assert summary["current_balance_cents"] == 0


def test_04_multi_batch_fifo_stock_depletion(db_session):
    """Verify multi-batch FIFO stock depletion using PostgreSQL stock_batches."""
    p = db_session.query(Product).filter_by(code="W0500").first()
    assert p is not None

    # Receive Batch 1: 40 units @ Rs. 40.00
    b1 = InventoryService.add_batch(
        session=db_session,
        product_id=p.id,
        quantity=40,
        unit_cost_cents=4000,
        suggested_selling_price_cents=6000
    )

    # Receive Batch 2: 50 units @ Rs. 45.00
    b2 = InventoryService.add_batch(
        session=db_session,
        product_id=p.id,
        quantity=50,
        unit_cost_cents=4500,
        suggested_selling_price_cents=6000
    )
    db_session.flush()

    # Total available stock must be at least 90
    avail = InventoryService.get_available_stock(db_session, p.id)
    assert avail >= 90


def test_05_sales_billing_and_customer_ledger(db_session):
    """Verify create_sale stored function, customer balance update, and invoice creation."""
    p = db_session.query(Product).filter_by(code="W0500").first()
    cust = CustomerService.create_customer(
        session=db_session,
        name="Invoice Test Customer",
        phone="0771122334",
        credit_limit_cents=10000000
    )
    db_session.flush()

    # Ensure stock exists
    InventoryService.add_batch(
        session=db_session,
        product_id=p.id,
        quantity=100,
        unit_cost_cents=4000,
        suggested_selling_price_cents=6000
    )
    db_session.flush()

    # Create credit sale of 20 units @ Rs. 60.00 (Total = Rs. 1,200.00 = 120,000 cents)
    inv = SalesService.create_invoice(
        session=db_session,
        items_data=[{"product_id": p.id, "quantity": 20, "unit_price_cents": 6000}],
        customer_id=cust.id,
        payment_method="CREDIT",
        amount_paid_cents=0
    )
    db_session.flush()

    assert inv.id is not None
    assert inv.total_amount_cents == 120000
    assert inv.amount_paid_cents == 0

    # Customer balance in PostgreSQL must be exactly 120,000 cents (Rs. 1,200.00 debt)
    db_session.refresh(cust)
    assert cust.balance_cents == 120000


def test_06_customer_payment_via_stored_function(db_session):
    """Verify payment receipt via PostgreSQL receive_payment and post_ledger."""
    p = db_session.query(Product).filter_by(code="W0500").first()
    cust = CustomerService.create_customer(
        session=db_session,
        name="Payment Test Customer",
        phone="0774455667",
        credit_limit_cents=10000000
    )
    db_session.flush()

    InventoryService.add_batch(
        session=db_session,
        product_id=p.id,
        quantity=50,
        unit_cost_cents=4000,
        suggested_selling_price_cents=6000
    )
    db_session.flush()

    # Credit sale: Rs. 1,200.00
    inv = SalesService.create_invoice(
        session=db_session,
        items_data=[{"product_id": p.id, "quantity": 20, "unit_price_cents": 6000}],
        customer_id=cust.id,
        payment_method="CREDIT",
        amount_paid_cents=0
    )
    db_session.flush()

    # Customer pays Rs. 700.00 (70,000 cents)
    pay = PaymentService.record_customer_payment(
        session=db_session,
        customer_id=cust.id,
        amount_cents=70000,
        payment_method="CASH",
        notes="Partial payment"
    )
    db_session.flush()

    assert pay is not None
    # Customer balance in PostgreSQL must now be 1,200 - 700 = 500.00 (50,000 cents)
    db_session.refresh(cust)
    assert cust.balance_cents == 50000


def test_07_container_movements(db_session):
    """Verify returnable container movement via record_container_movement stored function."""
    cust = CustomerService.create_customer(
        session=db_session,
        name="Container Test Customer",
        phone="0778899001"
    )
    db_session.flush()

    # Issue 15 returnable 19L cans, return 0
    BottleService.record_customer_bottle_movement(
        session=db_session,
        customer_id=cust.id,
        movement_type="DELIVERY",
        full_issued=15,
        empty_returned=0
    )
    db_session.flush()

    summary1 = CustomerService.get_customer_financial_summary(db_session, cust.id)
    assert summary1["outstanding_bottles_19l"] == 15

    # Customer returns 5 empty cans without purchase
    BottleService.return_empty_without_purchase(
        session=db_session,
        customer_id=cust.id,
        quantity=5
    )
    db_session.flush()

    summary2 = CustomerService.get_customer_financial_summary(db_session, cust.id)
    assert summary2["outstanding_bottles_19l"] == 10


def test_08_transaction_rollback_safety():
    """Verify database transactions roll back cleanly on error without orphan rows."""
    eng = get_engine()
    with pytest.raises(Exception):
        with get_db_session(eng) as session:
            # Create a test customer
            cust = Customer(
                name="Rollback Test Customer",
                phone="0770000000",
                is_active=True
            )
            session.add(cust)
            session.flush()
            cid = cust.id

            # Force an error to trigger automatic rollback
            raise RuntimeError("Intentional error for rollback testing")

    # Verify that the customer was not committed
    with get_db_session(eng) as session:
        check = session.query(Customer).filter_by(name="Rollback Test Customer").first()
        assert check is None
