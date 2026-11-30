"""Comprehensive tests for record removal safety, deactivation/reactivation, and backup management."""

import pytest
from datetime import date
from app.database.connection import get_db_session
from app.database.models.customer import Customer
from app.database.models.supplier import Supplier
from app.database.models.product import Product
from app.database.models.operations import Expense, ExpenseCategory, PurchaseInvoice
from app.database.models.sales import SalesInvoice
from app.database.models.payment import CustomerLedgerEntry, SupplierLedgerEntry
from app.database.models.bottle import CustomerBottleLedger
from app.database.models.inventory import InventoryBatch
from app.services.customer_service import CustomerService
from app.services.inventory_service import InventoryService
from app.services.purchase_service import PurchaseService
from app.services.expense_service import ExpenseService
from app.services.backup_service import BackupService


def test_customer_removal_blocked_by_debt(db_session):
    """Ensure customer with outstanding debt cannot be removed."""
    cust = Customer(code="CUST-DEBT-01", name="Indebted Customer", phone="0771112222", is_active=True)
    db_session.add(cust)
    db_session.flush()

    ledger = CustomerLedgerEntry(
        customer_id=cust.id,
        transaction_type="INVOICE",
        debit_cents=500000,
        credit_cents=0,
        running_balance_cents=500000
    )
    db_session.add(ledger)
    db_session.flush()
    cid = cust.id

    with pytest.raises(ValueError, match="owes you|settled before removal"):
        CustomerService.remove_customer(db_session, cid)


def test_customer_removal_blocked_by_bottles(db_session):
    """Ensure customer holding 19L bottles cannot be removed."""
    cust = Customer(code="CUST-BOT-01", name="Bottle Holding Customer", phone="0773334444", is_active=True)
    db_session.add(cust)
    db_session.flush()

    b_ledger = CustomerBottleLedger(
        customer_id=cust.id,
        movement_type="DELIVERY",
        full_issued=5,
        empty_returned=0,
        running_bottle_balance=5
    )
    db_session.add(b_ledger)
    db_session.flush()
    cid = cust.id

    with pytest.raises(ValueError, match="returnable 19 L bottles|All empty containers"):
        CustomerService.remove_customer(db_session, cid)


def test_customer_safe_archiving_with_history(db_session):
    """Ensure customer with zero debt/bottles but past history is safely archived (is_active=False)."""
    import uuid
    suffix = uuid.uuid4().hex[:6].upper()
    cust = Customer(code=f"CUST-HIST-{suffix}", name="Settled Customer", phone="0775556666", is_active=True)
    db_session.add(cust)
    db_session.flush()

    inv = SalesInvoice(
        invoice_number=f"INV-SAFE-{suffix}",
        customer_id=cust.id,
        subtotal_cents=100000,
        total_amount_cents=100000,
        amount_paid_cents=100000
    )
    db_session.add(inv)

    ledger = CustomerLedgerEntry(
        customer_id=cust.id,
        transaction_type="PAYMENT",
        debit_cents=0,
        credit_cents=100000,
        running_balance_cents=0
    )
    db_session.add(ledger)
    db_session.flush()
    cid = cust.id

    result = CustomerService.remove_customer(db_session, cid)
    assert result["action"] in ("DEACTIVATED", "archived", "deactivated")

    c = db_session.get(Customer, cid)
    assert c is not None
    assert c.is_active is False

    # Test reactivation
    CustomerService.reactivate_customer(db_session, cid)
    c = db_session.get(Customer, cid)
    assert c.is_active is True


def test_unused_customer_permanent_deletion(db_session):
    """Ensure unused customer with no ledger/bottle/invoice records is permanently deleted."""
    cust = Customer(code="CUST-DEL-01", name="Unused Customer", phone="0779998888", is_active=True)
    db_session.add(cust)
    db_session.flush()
    cid = cust.id

    result = CustomerService.remove_customer(db_session, cid)
    assert result["action"] in ("DELETED", "deleted")

    c = db_session.get(Customer, cid)
    assert c is None


def test_supplier_removal_safety(db_session):
    """Ensure supplier with payable is blocked; unused is deleted; historical is archived."""
    sup_debt = Supplier(name="Owed Supplier", phone="0112223333", is_active=True)
    db_session.add(sup_debt)
    db_session.flush()

    s_ledger = SupplierLedgerEntry(
        supplier_id=sup_debt.id,
        transaction_type="PURCHASE",
        debit_cents=0,
        credit_cents=300000,
        running_balance_cents=300000
    )
    db_session.add(s_ledger)
    db_session.flush()
    sid_debt = sup_debt.id

    # 1. Blocked by payable
    with pytest.raises(ValueError, match="still owe|Balance must be settled"):
        PurchaseService.remove_supplier(db_session, sid_debt)

    # 2. Historical supplier with settled purchases -> archived
    sup_settled = Supplier(name="Settled Supplier", phone="0114445555", is_active=True)
    db_session.add(sup_settled)
    db_session.flush()

    p_inv = PurchaseInvoice(
        purchase_number="PO-001",
        supplier_id=sup_settled.id,
        total_amount_cents=100000,
        amount_paid_cents=100000
    )
    db_session.add(p_inv)
    db_session.flush()
    sid_settled = sup_settled.id

    res_archive = PurchaseService.remove_supplier(db_session, sid_settled)
    assert res_archive["action"] in ("DEACTIVATED", "archived", "deactivated")

    # Reactivate
    PurchaseService.reactivate_supplier(db_session, sid_settled)
    s = db_session.get(Supplier, sid_settled)
    assert s.is_active is True

    # 3. Unused supplier -> permanently deleted
    sup_unused = Supplier(name="Unused Supplier", phone="0119999999", is_active=True)
    db_session.add(sup_unused)
    db_session.flush()
    sid_unused = sup_unused.id

    res_del = PurchaseService.remove_supplier(db_session, sid_unused)
    assert res_del["action"] in ("DELETED", "deleted")
    assert db_session.get(Supplier, sid_unused) is None


def test_product_removal_safety(db_session):
    """Ensure product with stock is blocked; unused is deleted; historical is archived."""
    import uuid
    suffix = uuid.uuid4().hex[:6].upper()
    p_stock = Product(code=f"WT1_{suffix}", name=f"Stocked Water {suffix}", bottle_size="500 ml", uom="Bottle", default_selling_price_cents=5000, is_active=True)
    db_session.add(p_stock)
    db_session.flush()

    batch = InventoryBatch(
        batch_number=f"BT1_{suffix}",
        product_id=p_stock.id,
        received_date=date.today(),
        original_qty=100,
        remaining_qty=50,
        unit_cost_cents=3000
    )
    db_session.add(batch)
    db_session.flush()
    pid_stock = p_stock.id

    # 1. Blocked by remaining stock
    with pytest.raises(ValueError, match="bottles in stock|sold or written off"):
        InventoryService.remove_product(db_session, pid_stock)

    # 2. Historical product with 0 stock but batches -> archived
    p_hist = Product(code=f"WT2_{suffix}", name=f"Historical Water {suffix}", bottle_size="1 L", uom="Bottle", default_selling_price_cents=5000, is_active=True)
    db_session.add(p_hist)
    db_session.flush()

    batch2 = InventoryBatch(
        batch_number=f"BT2_{suffix}",
        product_id=p_hist.id,
        received_date=date.today(),
        original_qty=100,
        remaining_qty=0,
        unit_cost_cents=3000
    )
    db_session.add(batch2)
    db_session.flush()
    pid_hist = p_hist.id

    res_arch = InventoryService.remove_product(db_session, pid_hist)
    assert res_arch["action"] in ("DEACTIVATED", "archived", "deactivated")

    # Reactivate
    InventoryService.reactivate_product(db_session, pid_hist)
    p = db_session.get(Product, pid_hist)
    assert p.is_active is True

    # 3. Unused product -> permanently deleted
    p_unused = Product(code=f"WT3_{suffix}", name=f"Unused Water {suffix}", bottle_size="1.5 L", uom="Bottle", default_selling_price_cents=5000, is_active=True)
    db_session.add(p_unused)
    db_session.flush()
    pid_unused = p_unused.id

    res_del = InventoryService.remove_product(db_session, pid_unused)
    assert res_del["action"] in ("DELETED", "deleted")
    assert db_session.get(Product, pid_unused) is None


def test_expense_deletion(db_session):
    """Ensure recorded expense can be deleted."""
    cat = db_session.query(ExpenseCategory).first()
    if not cat:
        cat = ExpenseCategory(name="Utilities")
        db_session.add(cat)
        db_session.flush()

    exp = Expense(
        category_id=cat.id,
        amount_cents=150000,
        description="Test Power Bill",
        payment_method="CASH"
    )
    db_session.add(exp)
    db_session.flush()
    eid = exp.id

    ExpenseService.delete_expense(eid, session=db_session)
    assert db_session.get(Expense, eid) is None


def test_backup_service_creation_and_listing():
    """Ensure BackupService creates backups in configured location and lists them."""
    backup_dir = BackupService.get_configured_backup_dir()
    assert backup_dir.exists()

    dest = BackupService.create_backup()
    assert dest.exists()
    assert dest.suffix in (".dump", ".db")

    backups = BackupService.list_backups()
    assert len(backups) >= 1
    filenames = [b["filename"] for b in backups]
    assert dest.name in filenames
