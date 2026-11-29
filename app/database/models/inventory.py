"""Inventory batches and transactions mapped to PostgreSQL stock_batches and inventory_transactions."""

import uuid
from decimal import Decimal
from typing import Optional
from sqlalchemy import Column, Integer, String, DateTime, Date, ForeignKey, Text, Numeric, Boolean
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship, synonym
from app.database.connection import Base, AuxBase, aux_engine
from app.utilities.dates import now_colombo


class InventoryBatch(Base):
    """Stock batches mapped to PostgreSQL stock_batches table."""
    __tablename__ = "stock_batches"

    batch_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    batch_number = Column(String(50), nullable=False, index=True)
    type_id = Column(UUID(as_uuid=True), ForeignKey("product_types.type_id"), nullable=False, index=True)
    supplier_id = Column(UUID(as_uuid=True), ForeignKey("suppliers.supplier_id"), nullable=True)
    supplier_invoice_no = Column(String(100), nullable=True)
    quantity_received = Column(Integer, nullable=False)
    current_quantity = Column(Integer, nullable=False)
    buying_price = Column(Numeric(12, 2), nullable=False)
    selling_price = Column(Numeric(12, 2), nullable=True)
    expiry_date = Column(Date, nullable=True)
    received_date = Column(Date, default=now_colombo, nullable=False, index=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=now_colombo, onupdate=now_colombo, nullable=False)

    product = relationship("Product", back_populates="batches")
    supplier = relationship("Supplier")
    movements = relationship("StockMovement", back_populates="batch")

    id = synonym("batch_id")
    product_id = synonym("type_id")
    original_qty = synonym("quantity_received")
    remaining_qty = synonym("current_quantity")

    @property
    def product_type(self):
        return self.product

    @property
    def unit_cost_cents(self) -> int:
        return int(round(float(self.buying_price or 0) * 100))

    @unit_cost_cents.setter
    def unit_cost_cents(self, cents: int):
        self.buying_price = Decimal(cents) / Decimal(100)

    @property
    def suggested_selling_price_cents(self) -> int:
        if self.selling_price:
            return int(round(float(self.selling_price) * 100))
        return 0

    @suggested_selling_price_cents.setter
    def suggested_selling_price_cents(self, cents: int):
        self.selling_price = Decimal(cents) / Decimal(100)

    @property
    def status(self) -> str:
        return "ACTIVE" if self.current_quantity > 0 else "EXHAUSTED"

    @status.setter
    def status(self, val: str):
        pass

    @property
    def notes(self) -> Optional[str]:
        return self.supplier_invoice_no


class StockMovement(Base):
    """Inventory transactions mapped to PostgreSQL inventory_transactions table."""
    __tablename__ = "inventory_transactions"

    transaction_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    batch_id = Column(UUID(as_uuid=True), ForeignKey("stock_batches.batch_id"), nullable=False, index=True)
    transaction_time = Column(DateTime(timezone=True), default=now_colombo, nullable=False, index=True)
    transaction_type = Column(String(50), nullable=False)
    quantity = Column(Integer, nullable=False)
    quantity_change = Column(Integer, nullable=False)
    reference_type = Column(String(50), nullable=True)
    reference_id = Column(UUID(as_uuid=True), nullable=True)
    reference_note = Column(Text, nullable=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=True)

    batch = relationship("InventoryBatch", back_populates="movements")

    @property
    def id(self):
        return self.transaction_id

    @property
    def date(self):
        return self.transaction_time

    @property
    def movement_type(self) -> str:
        return self.transaction_type

    @property
    def reason(self) -> Optional[str]:
        return self.reference_note

    @property
    def unit_cost_cents(self) -> int:
        return self.batch.unit_cost_cents if self.batch else 0


InventoryTransaction = StockMovement


class StockAdjustment:
    """Compatibility wrapper for stock adjustments."""
    def __init__(self, **kwargs):
        self.id = kwargs.get("id")
        self.product_id = kwargs.get("product_id")
        self.batch_id = kwargs.get("batch_id")
        self.quantity = kwargs.get("quantity", 0)
        self.reason = kwargs.get("reason", "")


class StocktakeAudit(AuxBase):
    """Physical inventory count and audit session."""
    __tablename__ = "stocktake_audits"

    id = Column(Integer, primary_key=True, autoincrement=True)
    audit_number = Column(String(50), unique=True, nullable=False, index=True)
    audit_date = Column(DateTime, default=now_colombo, nullable=False, index=True)
    status = Column(String(20), default="COMPLETED", nullable=False)
    notes = Column(Text, nullable=True)
    user_id = Column(String(50), nullable=True)

    items = relationship("StocktakeItem", back_populates="audit", cascade="all, delete-orphan")


class StocktakeItem(AuxBase):
    """Line item comparing recorded vs counted quantity."""
    __tablename__ = "stocktake_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    audit_id = Column(Integer, ForeignKey("stocktake_audits.id"), nullable=False, index=True)
    product_id = Column(String(50), nullable=False, index=True)
    batch_id = Column(String(50), nullable=True)
    recorded_qty = Column(Integer, nullable=False)
    counted_qty = Column(Integer, nullable=False)
    difference_qty = Column(Integer, nullable=False)
    unit_cost_cents = Column(Integer, default=0, nullable=False)
    variance_value_cents = Column(Integer, default=0, nullable=False)
    reason = Column(String(255), nullable=True)
    is_adjusted = Column(Boolean, default=False, nullable=False)

    audit = relationship("StocktakeAudit", back_populates="items")

    @property
    def product(self):
        from app.database.connection import get_db_session
        from app.database.models.product import Product
        with get_db_session() as s:
            return s.query(Product).filter_by(type_id=self.product_id).first()

    @property
    def batch(self):
        from app.database.connection import get_db_session
        if not self.batch_id:
            return None
        with get_db_session() as s:
            return s.query(InventoryBatch).filter_by(batch_id=self.batch_id).first()


AuxBase.metadata.create_all(aux_engine)
