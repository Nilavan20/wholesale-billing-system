"""Customer and Supplier Payments, and Customer Ledgers mapped to PostgreSQL payments, customer_ledger, and supplier_payments."""

import uuid
from decimal import Decimal
from typing import Optional
from sqlalchemy import Column, Integer, String, DateTime, Date, ForeignKey, Text, Numeric, Boolean
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship, synonym
from app.database.connection import Base, AuxBase
from app.utilities.dates import now_colombo


class PaymentMethod(Base):
    """Payment methods mapped to PostgreSQL payment_methods table."""
    __tablename__ = "payment_methods"

    method_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    method_name = Column(String(50), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)

    @property
    def id(self):
        return self.method_id

    @property
    def name(self) -> str:
        return self.method_name


class CustomerPayment(Base):
    """Customer payments mapped to PostgreSQL payments table."""
    __tablename__ = "payments"

    payment_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customers.customer_id"), nullable=False, index=True)
    sale_id = Column(UUID(as_uuid=True), ForeignKey("sales.sale_id"), nullable=True, index=True)
    payment_date = Column(Date, default=now_colombo, nullable=False, index=True)
    amount = Column(Numeric(12, 2), nullable=False)
    method_id = Column(UUID(as_uuid=True), ForeignKey("payment_methods.method_id"), nullable=True)
    notes = Column(Text, nullable=True)
    received_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)

    customer = relationship("Customer", back_populates="payments")
    sale = relationship("SalesInvoice")
    method = relationship("PaymentMethod")
    receiver = relationship("User")

    @property
    def id(self):
        return self.payment_id

    @property
    def payment_number(self) -> str:
        return str(self.payment_id)[:8].upper()

    @property
    def amount_cents(self) -> int:
        return int(round(float(self.amount or 0) * 100))

    @amount_cents.setter
    def amount_cents(self, cents: int):
        self.amount = Decimal(cents) / Decimal(100)

    @property
    def payment_method(self) -> str:
        return self.method.method_name if self.method else "Cash"

    @property
    def reference_no(self) -> Optional[str]:
        return self.notes

    @property
    def unallocated_amount_cents(self) -> int:
        if hasattr(self, "_unallocated_amount_cents"):
            return self._unallocated_amount_cents
        if self.sale_id is None:
            return self.amount_cents
        return 0

    @unallocated_amount_cents.setter
    def unallocated_amount_cents(self, val: int):
        self._unallocated_amount_cents = val

    @property
    def allocations(self):
        return []


class CustomerPaymentAllocation:
    """Placeholder for allocations."""
    def __init__(self, **kwargs):
        self.id = kwargs.get("id")


class CustomerLedgerEntry(Base):
    """Customer financial audit ledger mapped to PostgreSQL customer_ledger table."""
    __tablename__ = "customer_ledger"

    ledger_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customers.customer_id"), nullable=False, index=True)
    entry_time = Column(DateTime(timezone=True), default=now_colombo, nullable=False, index=True)
    entry_type = Column(String(30), nullable=False)
    reference_type = Column(String(50), nullable=True)
    reference_id = Column(UUID(as_uuid=True), nullable=True)
    debit = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    credit = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    running_balance = Column(Numeric(14, 2), nullable=False)
    note = Column(Text, nullable=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=False)

    customer = relationship("Customer", back_populates="ledger_entries")
    creator = relationship("User")

    id = synonym("ledger_id")
    date = synonym("entry_time")

    def __init__(self, **kwargs):
        super().__init__()
        from app.database.connection import execute_scalar
        self.customer_id = kwargs.get("customer_id")
        raw_type = (kwargs.get("entry_type") or kwargs.get("transaction_type") or "sale").lower()
        if raw_type in ("invoice", "bill"):
            self.entry_type = "sale"
        elif raw_type in ("receipt",):
            self.entry_type = "payment"
        else:
            self.entry_type = raw_type
        self.reference_type = kwargs.get("reference_type")
        self.reference_id = kwargs.get("reference_id")
        if "debit_cents" in kwargs:
            self.debit = Decimal(kwargs["debit_cents"]) / Decimal(100)
        else:
            self.debit = kwargs.get("debit", Decimal("0.00"))
        if "credit_cents" in kwargs:
            self.credit = Decimal(kwargs["credit_cents"]) / Decimal(100)
        else:
            self.credit = kwargs.get("credit", Decimal("0.00"))
        if "running_balance_cents" in kwargs:
            self.running_balance = Decimal(kwargs["running_balance_cents"]) / Decimal(100)
        else:
            self.running_balance = kwargs.get("running_balance", Decimal("0.00"))
        self.note = kwargs.get("note") or kwargs.get("notes") or kwargs.get("reference_no")
        self.created_by = kwargs.get("created_by") or execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")

    @property
    def transaction_type(self) -> str:
        return self.entry_type

    @property
    def reference_no(self) -> Optional[str]:
        return str(self.reference_id)[:8].upper() if self.reference_id else None

    @property
    def debit_cents(self) -> int:
        return int(round(float(self.debit or 0) * 100))

    @property
    def credit_cents(self) -> int:
        return int(round(float(self.credit or 0) * 100))

    @property
    def running_balance_cents(self) -> int:
        return int(round(float(self.running_balance or 0) * 100))

    @property
    def notes(self) -> Optional[str]:
        return self.note


class SupplierPayment(Base):
    """Supplier payments mapped to PostgreSQL supplier_payments table."""
    __tablename__ = "supplier_payments"

    supplier_payment_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    supplier_id = Column(UUID(as_uuid=True), ForeignKey("suppliers.supplier_id"), nullable=False, index=True)
    payment_date = Column(Date, default=now_colombo, nullable=False, index=True)
    amount = Column(Numeric(12, 2), nullable=False)
    method_id = Column(UUID(as_uuid=True), ForeignKey("payment_methods.method_id"), nullable=True)
    notes = Column(Text, nullable=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)

    supplier = relationship("Supplier", back_populates="payments")
    method = relationship("PaymentMethod")
    creator = relationship("User")

    @property
    def id(self):
        return self.supplier_payment_id

    @property
    def amount_cents(self) -> int:
        return int(round(float(self.amount or 0) * 100))

    @amount_cents.setter
    def amount_cents(self, cents: int):
        self.amount = Decimal(cents) / Decimal(100)

    @property
    def payment_number(self) -> str:
        return str(self.supplier_payment_id)[:8].upper()

    @property
    def payment_method(self) -> str:
        return self.method.method_name if self.method else "Cash"


class SupplierPaymentAllocation:
    def __init__(self, **kwargs):
        self.id = kwargs.get("id")


class SupplierLedgerEntry(AuxBase):
    """Supplier financial audit ledger mapped to auxiliary storage."""
    __tablename__ = "supplier_ledger"

    id = Column(Integer, primary_key=True, autoincrement=True)
    supplier_id = Column(String(50), nullable=False, index=True)
    date = Column(DateTime, default=now_colombo, nullable=False)
    transaction_type = Column(String(50), nullable=False)
    reference_no = Column(String(50), nullable=True)
    debit_cents = Column(Integer, default=0, nullable=False)
    credit_cents = Column(Integer, default=0, nullable=False)
    running_balance_cents = Column(Integer, default=0, nullable=False)
    user_id = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)
