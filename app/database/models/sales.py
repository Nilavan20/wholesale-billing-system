"""Sales Invoices, Items, FIFO Batch Allocations, and Returns mapped to PostgreSQL sales, sale_items, and sale_returns."""

import uuid
from decimal import Decimal
from typing import Optional, List
from sqlalchemy import Column, Integer, String, DateTime, Date, ForeignKey, Text, Numeric
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship, synonym
from sqlalchemy.ext.hybrid import hybrid_property
from app.database.connection import Base
from app.utilities.dates import now_colombo


class SalesInvoice(Base):
    """Sales bills mapped to PostgreSQL sales table."""
    __tablename__ = "sales"

    sale_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    sale_number = Column(String(50), unique=True, nullable=False, index=True)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customers.customer_id"), nullable=False, index=True)
    sale_date = Column(Date, default=now_colombo, nullable=False, index=True)
    subtotal = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    discount = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    total = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    amount_paid = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    _status = Column("status", String(20), default="completed", nullable=False)

    @hybrid_property
    def status(self) -> str:
        if self._status == "completed":
            return "POSTED"
        elif self._status == "cancelled":
            return "CANCELLED"
        return self._status

    @status.setter
    def status(self, val: str):
        if val in ("POSTED", "completed"):
            self._status = "completed"
        elif val in ("CANCELLED", "cancelled"):
            self._status = "cancelled"
        else:
            self._status = val

    @status.expression
    def status(cls):
        from sqlalchemy import case
        return case(
            (cls._status == "completed", "POSTED"),
            (cls._status == "cancelled", "CANCELLED"),
            else_=cls._status
        )
    notes = Column(Text, nullable=True)
    cancelled_at = Column(DateTime(timezone=True), nullable=True)
    cancelled_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=True)
    cancel_reason = Column(Text, nullable=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)

    customer = relationship("Customer", back_populates="invoices")
    items = relationship("SalesInvoiceItem", back_populates="invoice", cascade="all, delete-orphan")
    creator = relationship("User", foreign_keys=[created_by])
    canceller = relationship("User", foreign_keys=[cancelled_by])

    id = synonym("sale_id")
    invoice_number = synonym("sale_number")
    invoice_date = synonym("sale_date")

    @property
    def due_date(self):
        return self.sale_date

    def __init__(self, **kwargs):
        super().__init__()
        from app.database.connection import execute_scalar
        if "created_by" not in kwargs:
            uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")
            if uid:
                self.created_by = uid
        for k, v in kwargs.items():
            setattr(self, k, v)

    @property
    def subtotal_cents(self) -> int:
        return int(round(float(self.subtotal or 0) * 100))

    @subtotal_cents.setter
    def subtotal_cents(self, cents: int):
        self.subtotal = Decimal(cents) / Decimal(100)

    @property
    def discount_cents(self) -> int:
        return int(round(float(self.discount or 0) * 100))

    @discount_cents.setter
    def discount_cents(self, cents: int):
        self.discount = Decimal(cents) / Decimal(100)

    @property
    def delivery_charge_cents(self) -> int:
        return 0

    @property
    def tax_cents(self) -> int:
        return 0

    @property
    def total_amount_cents(self) -> int:
        return int(round(float(self.total or 0) * 100))

    @total_amount_cents.setter
    def total_amount_cents(self, cents: int):
        self.total = Decimal(cents) / Decimal(100)

    @property
    def amount_paid_cents(self) -> int:
        return int(round(float(self.amount_paid or 0) * 100))

    @amount_paid_cents.setter
    def amount_paid_cents(self, cents: int):
        self.amount_paid = Decimal(cents) / Decimal(100)

    @property
    def due_amount(self) -> Decimal:
        return (self.total or Decimal("0.00")) - (self.amount_paid or Decimal("0.00"))

    @property
    def due_cents(self) -> int:
        return int(round(float(self.due_amount) * 100))

    @property
    def payment_method(self) -> str:
        return "CASH"

    @property
    def bottles_delivered_19l(self) -> int:
        return 0

    @property
    def bottles_returned_19l(self) -> int:
        return 0

    @property
    def bottle_deposit_cents(self) -> int:
        return 0

    @property
    def payment_allocations(self):
        return []


class SalesInvoiceItem(Base):
    """Bill items mapped to PostgreSQL sale_items table."""
    __tablename__ = "sale_items"

    sale_item_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    sale_id = Column(UUID(as_uuid=True), ForeignKey("sales.sale_id"), nullable=False, index=True)
    type_id = Column(UUID(as_uuid=True), ForeignKey("product_types.type_id"), nullable=False)
    batch_id = Column(UUID(as_uuid=True), ForeignKey("stock_batches.batch_id"), nullable=False)
    quantity = Column(Integer, nullable=False)
    unit_price = Column(Numeric(12, 2), nullable=False)
    buying_price = Column(Numeric(12, 2), nullable=False)
    returned_quantity = Column(Integer, default=0, nullable=False)
    line_total = Column(Numeric(12, 2), nullable=False)

    invoice = relationship("SalesInvoice", back_populates="items")
    product = relationship("Product")
    batch = relationship("InventoryBatch")

    id = synonym("sale_item_id")
    invoice_id = synonym("sale_id")
    product_id = synonym("type_id")

    @property
    def product_type(self):
        return self.product

    @property
    def unit_price_cents(self) -> int:
        return int(round(float(self.unit_price or 0) * 100))

    @unit_price_cents.setter
    def unit_price_cents(self, cents: int):
        self.unit_price = Decimal(cents) / Decimal(100)

    @property
    def line_total_cents(self) -> int:
        return int(round(float(self.line_total or 0) * 100))

    @line_total_cents.setter
    def line_total_cents(self, cents: int):
        self.line_total = Decimal(cents) / Decimal(100)

    @property
    def line_discount_cents(self) -> int:
        return 0

    @property
    def base_quantity(self) -> int:
        return self.quantity

    @property
    def unit_factor(self) -> int:
        return 1

    @property
    def packaging_unit(self):
        return self.product_type.unit_rel if self.product_type else None

    @property
    def cogs_total_cents(self) -> int:
        return int(round(float(self.buying_price or 0) * float(self.quantity) * 100))

    @property
    def batch_allocations(self):
        return [SaleBatchAllocation(self)]


class SaleBatchAllocation:
    """Wrapper exposing batch allocations for FIFO audit transparency."""
    def __init__(self, item: SalesInvoiceItem):
        self.invoice_item = item
        self.batch = item.batch
        self.base_quantity = item.quantity
        self.unit_cost_cents = int(round(float(item.buying_price or 0) * 100))
        self.unit_price_cents = item.unit_price_cents


class SalesReturn(Base):
    """Sale returns mapped to PostgreSQL sale_returns table."""
    __tablename__ = "sale_returns"

    return_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    sale_id = Column(UUID(as_uuid=True), ForeignKey("sales.sale_id"), nullable=False)
    sale_item_id = Column(UUID(as_uuid=True), ForeignKey("sale_items.sale_item_id"), nullable=False)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customers.customer_id"), nullable=False)
    quantity = Column(Integer, nullable=False)
    credit_amount = Column(Numeric(12, 2), nullable=False)
    cost_amount = Column(Numeric(12, 2), nullable=False)
    reason = Column(Text, nullable=False)
    returned_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=False)
    returned_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)

    sale = relationship("SalesInvoice")
    sale_item = relationship("SalesInvoiceItem")
    customer = relationship("Customer")
    returner = relationship("User")

    @property
    def id(self):
        return self.return_id

    @property
    def return_number(self) -> str:
        return str(self.return_id)[:8].upper()

    @property
    def credit_amount_cents(self) -> int:
        return int(round(float(self.credit_amount or 0) * 100))


class SalesReturnItem:
    """Placeholder for return items."""
    def __init__(self, **kwargs):
        self.id = kwargs.get("id")


class CreditNote:
    """Placeholder for credit notes."""
    def __init__(self, **kwargs):
        self.id = kwargs.get("id")
