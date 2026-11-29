"""Supplier model mapped to PostgreSQL suppliers table."""

import uuid
from typing import Optional
from sqlalchemy import Column, String, Boolean, DateTime, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship, synonym
from app.database.connection import Base
from app.utilities.dates import now_colombo


class Supplier(Base):
    """Suppliers master mapped to PostgreSQL suppliers table."""
    __tablename__ = "suppliers"

    supplier_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    supplier_name = Column(String(200), nullable=False)
    phone = Column(String(30), nullable=True)
    address = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=now_colombo, onupdate=now_colombo, nullable=False)

    payments = relationship("SupplierPayment", back_populates="supplier")

    id = synonym("supplier_id")
    name = synonym("supplier_name")

    def __init__(self, **kwargs):
        super().__init__()
        self.supplier_id = kwargs.pop("supplier_id", None) or uuid.uuid4()
        for k, v in kwargs.items():
            setattr(self, k, v)

    @property
    def opening_balance_cents(self) -> int:
        return 0

    @property
    def credit_period_days(self) -> int:
        return 30

    @property
    def contact_person(self) -> Optional[str]:
        return None

    @property
    def email(self) -> Optional[str]:
        return None

    @property
    def notes(self) -> Optional[str]:
        return None
