"""Expenses, purchase invoices, and general operations models mapped to PostgreSQL."""

import uuid
from decimal import Decimal
from typing import Optional
from sqlalchemy import Column, Integer, String, DateTime, Date, ForeignKey, Text, Numeric, Boolean, literal
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship, synonym
from sqlalchemy.ext.hybrid import hybrid_property
from app.database.connection import Base, AuxBase, aux_engine
from app.utilities.dates import now_colombo


class ExpenseCategory(Base):
    """Expense categories mapped to PostgreSQL expense_categories table."""
    __tablename__ = "expense_categories"

    expense_category_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    expense_category_name = Column(String(100), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)

    id = synonym("expense_category_id")
    name = synonym("expense_category_name")

    def __init__(self, **kwargs):
        super().__init__()
        if "name" in kwargs:
            self.expense_category_name = kwargs.pop("name")
        for k, v in kwargs.items():
            setattr(self, k, v)

    @property
    def is_operating(self) -> bool:
        return True


class Expense(Base):
    """Expenses mapped to PostgreSQL expenses table."""
    __tablename__ = "expenses"

    expense_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    expense_date = Column(Date, default=now_colombo, nullable=False, index=True)
    expense_category_id = Column(UUID(as_uuid=True), ForeignKey("expense_categories.expense_category_id"), nullable=False)
    amount = Column(Numeric(12, 2), nullable=False)
    notes = Column(Text, nullable=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)

    category = relationship("ExpenseCategory")
    creator = relationship("User")

    id = synonym("expense_id")
    category_id = synonym("expense_category_id")
    date = synonym("expense_date")

    def __init__(self, **kwargs):
        super().__init__()
        from app.database.connection import execute_scalar
        if "category_id" in kwargs:
            self.expense_category_id = kwargs.pop("category_id")
        if "amount_cents" in kwargs:
            self.amount = Decimal(kwargs.pop("amount_cents")) / Decimal(100)
        if "description" in kwargs:
            self.notes = kwargs.pop("description")
        if "created_by" not in kwargs:
            uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")
            if uid:
                self.created_by = uid
        kwargs.pop("payment_method", None)
        for k, v in kwargs.items():
            setattr(self, k, v)

    @property
    def amount_cents(self) -> int:
        return int(round(float(self.amount or 0) * 100))

    @amount_cents.setter
    def amount_cents(self, cents: int):
        self.amount = Decimal(cents) / Decimal(100)

    @hybrid_property
    def payment_method(self) -> str:
        return "CASH"

    @payment_method.expression
    def payment_method(cls):
        return literal("CASH")

    @hybrid_property
    def is_paid(self) -> bool:
        return True

    @is_paid.expression
    def is_paid(cls):
        return literal(True)


class DailyCashClosing(AuxBase):
    """Daily cash drawer physical reconciliation record."""
    __tablename__ = "daily_cash_closings"

    id = Column(Integer, primary_key=True, autoincrement=True)
    closing_number = Column(String(50), unique=True, nullable=False, index=True)
    closing_date = Column(Date, unique=True, nullable=False, index=True)
    opening_cash_cents = Column(Integer, default=0, nullable=False)
    cash_sales_cents = Column(Integer, default=0, nullable=False)
    credit_collections_cents = Column(Integer, default=0, nullable=False)
    customer_advances_cents = Column(Integer, default=0, nullable=False)
    deposits_collected_cents = Column(Integer, default=0, nullable=False)
    cash_expenses_cents = Column(Integer, default=0, nullable=False)
    supplier_payments_cents = Column(Integer, default=0, nullable=False)
    deposit_refunds_cents = Column(Integer, default=0, nullable=False)
    cash_withdrawals_cents = Column(Integer, default=0, nullable=False)
    expected_cash_cents = Column(Integer, default=0, nullable=False)
    counted_cash_cents = Column(Integer, default=0, nullable=False)
    difference_cents = Column(Integer, default=0, nullable=False)
    status = Column(String(20), default="BALANCED", nullable=False)
    denomination_json = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    user_id = Column(String(50), nullable=True)


class DeliverySheet(AuxBase):
    """Daily delivery route sheet."""
    __tablename__ = "delivery_sheets"

    id = Column(Integer, primary_key=True, autoincrement=True)
    sheet_number = Column(String(50), unique=True, nullable=False, index=True)
    delivery_date = Column(Date, nullable=False, index=True)
    route_id = Column(String(50), nullable=True)
    driver_name = Column(String(100), nullable=True)
    vehicle_number = Column(String(50), nullable=True)
    status = Column(String(20), default="PENDING", nullable=False)
    notes = Column(Text, nullable=True)
    user_id = Column(String(50), nullable=True)

    items = relationship("DeliverySheetItem", back_populates="sheet", cascade="all, delete-orphan")


class DeliverySheetItem(AuxBase):
    """Line item in delivery sheet."""
    __tablename__ = "delivery_sheet_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    sheet_id = Column(Integer, ForeignKey("delivery_sheets.id"), nullable=False, index=True)
    customer_id = Column(String(50), nullable=False, index=True)
    invoice_id = Column(String(50), nullable=True)
    stop_number = Column(Integer, default=1, nullable=False)
    status = Column(String(20), default="PENDING", nullable=False)
    full_19l_delivered = Column(Integer, default=0, nullable=False)
    empty_19l_collected = Column(Integer, default=0, nullable=False)
    payment_collected_cents = Column(Integer, default=0, nullable=False)
    payment_method = Column(String(30), default="CASH", nullable=False)
    notes = Column(String(255), nullable=True)

    sheet = relationship("DeliverySheet", back_populates="items")

    @property
    def customer(self):
        from app.database.connection import get_db_session
        from app.database.models.customer import Customer
        with get_db_session() as s:
            return s.query(Customer).filter_by(customer_id=self.customer_id).first()

    @property
    def invoice(self):
        from app.database.connection import get_db_session
        from app.database.models.sales import SalesInvoice
        if not self.invoice_id:
            return None
        with get_db_session() as s:
            return s.query(SalesInvoice).filter_by(sale_id=self.invoice_id).first()


class PurchaseInvoice(AuxBase):
    __tablename__ = "purchase_invoices"

    id = Column(Integer, primary_key=True, autoincrement=True)
    purchase_number = Column(String(50), unique=True, nullable=False, index=True)
    supplier_invoice_no = Column(String(100), nullable=True)
    supplier_id = Column(String(50), nullable=True)
    purchase_date = Column(DateTime, default=now_colombo, nullable=False)
    total_amount_cents = Column(Integer, default=0, nullable=False)
    amount_paid_cents = Column(Integer, default=0, nullable=False)
    payment_method = Column(String(30), default="CREDIT", nullable=False)
    status = Column(String(20), default="POSTED", nullable=False)
    due_date = Column(Date, nullable=True)
    notes = Column(Text, nullable=True)
    user_id = Column(String(50), nullable=True)

    @property
    def supplier(self):
        from app.database.connection import get_db_session
        from app.database.models.supplier import Supplier
        if not self.supplier_id:
            return None
        with get_db_session() as s:
            return s.query(Supplier).filter_by(supplier_id=self.supplier_id).first()


class PurchaseInvoiceItem(AuxBase):
    __tablename__ = "purchase_invoice_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    purchase_id = Column(Integer, ForeignKey("purchase_invoices.id"), nullable=False, index=True)
    product_id = Column(String(50), nullable=True)
    quantity = Column(Integer, default=0, nullable=False)
    base_quantity = Column(Integer, default=0, nullable=False)
    unit_cost_cents = Column(Integer, default=0, nullable=False)
    total_cost_cents = Column(Integer, default=0, nullable=False)
    batch_number = Column(String(50), nullable=True)


class ProductionBatch(AuxBase):
    __tablename__ = "production_batches"

    id = Column(Integer, primary_key=True, autoincrement=True)
    batch_number = Column(String(50), unique=True, nullable=False, index=True)
    product_id = Column(String(50), nullable=True)
    date = Column(DateTime, default=now_colombo, nullable=False)
    quantity_produced = Column(Integer, default=0, nullable=False)
    quantity_rejected = Column(Integer, default=0, nullable=False)
    total_cost_cents = Column(Integer, default=0, nullable=False)
    unit_cost_cents = Column(Integer, default=0, nullable=False)
    notes = Column(Text, nullable=True)


class FinancialAccount(AuxBase):
    __tablename__ = "financial_accounts"

    id = Column(Integer, primary_key=True, autoincrement=True)
    code = Column(String(50), unique=True, nullable=False)
    name = Column(String(100), nullable=False)
    type = Column(String(50), nullable=False)
    balance_cents = Column(Integer, default=0, nullable=False)


class JournalEntry(AuxBase):
    __tablename__ = "journal_entries"

    id = Column(Integer, primary_key=True, autoincrement=True)
    entry_number = Column(String(50), unique=True, nullable=False)
    date = Column(DateTime, default=now_colombo, nullable=False)
    description = Column(Text, nullable=False)


class JournalLine(AuxBase):
    __tablename__ = "journal_lines"

    id = Column(Integer, primary_key=True, autoincrement=True)
    journal_entry_id = Column(Integer, ForeignKey("journal_entries.id"), nullable=False)
    account_id = Column(Integer, ForeignKey("financial_accounts.id"), nullable=False)
    debit_cents = Column(Integer, default=0, nullable=False)
    credit_cents = Column(Integer, default=0, nullable=False)


from app.database.models.auth import AuditLog

AuxBase.metadata.create_all(aux_engine)
