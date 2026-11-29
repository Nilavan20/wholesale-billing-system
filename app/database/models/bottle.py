"""Special 19 L Returnable Bottle Management models mapped to PostgreSQL customer_containers and container_movements."""

import uuid
from typing import Optional
from sqlalchemy import Column, Integer, String, DateTime, Date, ForeignKey, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database.connection import Base, AuxBase, aux_engine
from app.utilities.dates import now_colombo


class CustomerContainer(Base):
    """Authoritative customer container balances mapped to PostgreSQL customer_containers table."""
    __tablename__ = "customer_containers"

    customer_id = Column(UUID(as_uuid=True), ForeignKey("customers.customer_id"), primary_key=True)
    type_id = Column(UUID(as_uuid=True), ForeignKey("product_types.type_id"), primary_key=True)
    held = Column(Integer, default=0, nullable=False)

    customer = relationship("Customer")
    product = relationship("Product")


class CustomerBottleLedger(AuxBase):
    """Customer container obligations ledger for UI tracking, FIFO aging, and returns."""
    __tablename__ = "customer_bottle_ledger"

    id = Column(Integer, primary_key=True, autoincrement=True)
    customer_id = Column(String(50), nullable=False, index=True)
    date = Column(DateTime, default=now_colombo, nullable=False)
    movement_type = Column(String(50), nullable=False)
    full_issued = Column(Integer, default=0, nullable=False)
    empty_returned = Column(Integer, default=0, nullable=False)
    running_bottle_balance = Column(Integer, default=0, nullable=False)
    invoice_id = Column(String(50), nullable=True)
    user_id = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)


class BottleMovement(Base):
    """Physical container movements mapped to PostgreSQL container_movements table."""
    __tablename__ = "container_movements"

    movement_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customers.customer_id"), nullable=False, index=True)
    type_id = Column(UUID(as_uuid=True), ForeignKey("product_types.type_id"), nullable=False)
    sale_id = Column(UUID(as_uuid=True), ForeignKey("sales.sale_id"), nullable=True)
    movement_date = Column(Date, default=now_colombo, nullable=False, index=True)
    given_qty = Column(Integer, default=0, nullable=False)
    returned_qty = Column(Integer, default=0, nullable=False)
    notes = Column(Text, nullable=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)

    customer = relationship("Customer")
    product = relationship("Product")
    sale = relationship("SalesInvoice")
    creator = relationship("User")

    @property
    def id(self):
        return self.movement_id

    @property
    def product_type(self):
        return self.product

    @property
    def date(self):
        return self.movement_date

    @property
    def movement_time(self):
        return self.created_at

    @property
    def date(self):
        return self.movement_time

    @property
    def quantity(self) -> int:
        return self.given_qty if self.given_qty > 0 else self.returned_qty

    @property
    def movement_type(self) -> str:
        if self.given_qty > 0 and self.returned_qty > 0:
            return "EXCHANGE"
        elif self.given_qty > 0:
            return "DELIVERY_FULL"
        else:
            return "RETURN_EMPTY"


class BottleInventory(AuxBase):
    """Current snapshot quantities for each of the 7 bottle states."""
    __tablename__ = "bottle_inventory"

    id = Column(Integer, primary_key=True, autoincrement=True)
    state = Column(String(50), unique=True, nullable=False)
    quantity = Column(Integer, default=0, nullable=False)
    notes = Column(String(255), nullable=True)


class RefillBatch(AuxBase):
    """19 L bottle cleaning and refilling batch."""
    __tablename__ = "refill_batches"

    id = Column(Integer, primary_key=True, autoincrement=True)
    refill_batch_number = Column(String(50), unique=True, nullable=False, index=True)
    date = Column(DateTime, default=now_colombo, nullable=False, index=True)
    empty_bottles_selected = Column(Integer, default=0, nullable=False)
    bottles_cleaned = Column(Integer, default=0, nullable=False)
    bottles_refilled = Column(Integer, default=0, nullable=False)
    bottles_rejected_damaged = Column(Integer, default=0, nullable=False)
    water_treatment_cost_cents = Column(Integer, default=0, nullable=False)
    cleaning_cost_cents = Column(Integer, default=0, nullable=False)
    cap_seal_cost_cents = Column(Integer, default=0, nullable=False)
    labour_cost_cents = Column(Integer, default=0, nullable=False)
    other_cost_cents = Column(Integer, default=0, nullable=False)
    total_cost_cents = Column(Integer, default=0, nullable=False)
    unit_cost_cents = Column(Integer, default=0, nullable=False)
    inventory_batch_id = Column(String(50), nullable=True)
    user_id = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)


class BottleDeposit(AuxBase):
    """Refundable bottle deposit liability tracking."""
    __tablename__ = "bottle_deposits"

    id = Column(Integer, primary_key=True, autoincrement=True)
    deposit_number = Column(String(50), unique=True, nullable=False, index=True)
    customer_id = Column(String(50), nullable=False, index=True)
    invoice_id = Column(String(50), nullable=True)
    bottle_count = Column(Integer, default=0, nullable=False)
    deposit_per_bottle_cents = Column(Integer, default=0, nullable=False)
    total_deposit_cents = Column(Integer, default=0, nullable=False)
    refunded_deposit_cents = Column(Integer, default=0, nullable=False)
    balance_deposit_cents = Column(Integer, default=0, nullable=False)
    status = Column(String(20), default="ACTIVE", nullable=False)
    date = Column(DateTime, default=now_colombo, nullable=False)
    user_id = Column(String(50), nullable=True)

    transactions = relationship("BottleDepositTransaction", back_populates="deposit", cascade="all, delete-orphan")


class BottleDepositTransaction(AuxBase):
    __tablename__ = "bottle_deposit_transactions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    deposit_id = Column(Integer, ForeignKey("bottle_deposits.id"), nullable=False, index=True)
    customer_id = Column(String(50), nullable=False, index=True)
    transaction_type = Column(String(30), nullable=False)
    amount_cents = Column(Integer, default=0, nullable=False)
    bottle_count = Column(Integer, default=0, nullable=False)
    date = Column(DateTime, default=now_colombo, nullable=False)
    user_id = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)

    deposit = relationship("BottleDeposit", back_populates="transactions")


AuxBase.metadata.create_all(aux_engine)
