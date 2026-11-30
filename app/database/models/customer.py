"""Customer, Customer Group, and Area models mapped to PostgreSQL authoritative tables."""

import uuid
from decimal import Decimal
from typing import Optional
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey, Text, Numeric
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship, synonym
from sqlalchemy.ext.hybrid import hybrid_property
from app.database.connection import Base, AuxBase, aux_engine
from app.utilities.dates import now_colombo


class Area(Base):
    """Delivery areas mapped to PostgreSQL areas table."""
    __tablename__ = "areas"

    area_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    area_name = Column(String(100), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)

    id = synonym("area_id")
    name = synonym("area_name")
    customers = relationship("Customer", back_populates="area_rel")

    @hybrid_property
    def code(self) -> str:
        return str(self.area_id)[:8].upper()

    @code.expression
    def code(cls):
        from sqlalchemy import func, cast, String
        return func.upper(func.substr(cast(cls.area_id, String), 1, 8))


DeliveryRoute = Area


class CustomerGroup(Base):
    """Customer groups mapped to PostgreSQL customer_groups table."""
    __tablename__ = "customer_groups"

    group_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    group_name = Column(String(100), unique=True, nullable=False)
    batch_rule = Column(String(10), default="oldest", nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)

    id = synonym("group_id")
    name = synonym("group_name")
    customers = relationship("Customer", back_populates="group_rel")


CustomerCategory = CustomerGroup


class Customer(Base):
    """Customer master mapped to PostgreSQL customers table."""
    __tablename__ = "customers"

    customer_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column("customer_name", String(200), nullable=False, index=True)
    phone = Column(String(30), nullable=True, index=True)
    address = Column(Text, nullable=True)
    area_id = Column(UUID(as_uuid=True), ForeignKey("areas.area_id"), nullable=True)
    credit_limit = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    balance = Column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)  # positive = owes us, negative = we owe customer
    group_id = Column(UUID(as_uuid=True), ForeignKey("customer_groups.group_id"), nullable=True)
    notes = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=now_colombo, onupdate=now_colombo, nullable=False)

    area_rel = relationship("Area", back_populates="customers")
    group_rel = relationship("CustomerGroup", back_populates="customers")

    invoices = relationship("SalesInvoice", back_populates="customer")
    payments = relationship("CustomerPayment", back_populates="customer")
    ledger_entries = relationship("CustomerLedgerEntry", back_populates="customer")

    @property
    def bottle_ledger_entries(self):
        from app.database.models.bottle import CustomerBottleLedger
        from sqlalchemy.orm import object_session
        s = object_session(self)
        if s:
            return s.query(CustomerBottleLedger).filter_by(customer_id=str(self.id)).order_by(CustomerBottleLedger.id.asc()).all()
        return []

    id = synonym("customer_id")
    customer_name = synonym("name")

    def __init__(self, **kwargs):
        super().__init__()
        self.customer_id = kwargs.pop("customer_id", None) or uuid.uuid4()
        for k, v in kwargs.items():
            setattr(self, k, v)

    @hybrid_property
    def code(self) -> str:
        if hasattr(self, "_code") and self._code:
            return self._code
        return str(self.customer_id)[:8].upper()

    @code.setter
    def code(self, val: str):
        self._code = val

    @code.expression
    def code(cls):
        from sqlalchemy import func, cast, String
        return func.upper(func.substr(cast(cls.customer_id, String), 1, 8))

    @property
    def area(self) -> Optional[str]:
        return self.area_rel.area_name if self.area_rel else None

    @property
    def area_name(self) -> Optional[str]:
        return self.area_rel.area_name if self.area_rel else None

    @property
    def delivery_route(self) -> Optional[Area]:
        return self.area_rel

    @property
    def delivery_route_id(self):
        return self.area_id

    @delivery_route_id.setter
    def delivery_route_id(self, val):
        self.area_id = val

    @property
    def category(self) -> Optional[CustomerGroup]:
        return self.group_rel

    @property
    def category_id(self):
        return self.group_id

    @category_id.setter
    def category_id(self, val):
        self.group_id = val

    @property
    def credit_limit_cents(self) -> int:
        return int(round(float(self.credit_limit or 0) * 100))

    @credit_limit_cents.setter
    def credit_limit_cents(self, cents: int):
        self.credit_limit = Decimal(cents) / Decimal(100)

    @property
    def balance_cents(self) -> int:
        return int(round(float(self.balance or 0) * 100))

    @balance_cents.setter
    def balance_cents(self, cents: int):
        self.balance = Decimal(cents) / Decimal(100)

    @property
    def opening_balance_cents(self) -> int:
        return 0

    @opening_balance_cents.setter
    def opening_balance_cents(self, val: int):
        pass

    @property
    def credit_period_days(self) -> int:
        return 30

    @credit_period_days.setter
    def credit_period_days(self, val: int):
        pass

    @hybrid_property
    def business_name(self) -> Optional[str]:
        return self.customer_name

    @business_name.setter
    def business_name(self, val: Optional[str]):
        pass

    @business_name.expression
    def business_name(cls):
        return cls.name

    @property
    def alt_phone(self) -> Optional[str]:
        return None

    @alt_phone.setter
    def alt_phone(self, val: Optional[str]):
        pass

    @property
    def email(self) -> Optional[str]:
        return None

    @email.setter
    def email(self, val: Optional[str]):
        pass

    @property
    def special_prices(self):
        from app.database.connection import get_db_session
        with get_db_session() as s:
            return s.query(CustomerPrice).filter_by(customer_id=str(self.customer_id)).all()


class CustomerPrice(AuxBase):
    """Customer-specific agreed product pricing."""
    __tablename__ = "customer_prices"

    id = Column(Integer, primary_key=True, autoincrement=True)
    customer_id = Column(String(50), nullable=False, index=True)
    product_id = Column(String(50), nullable=False, index=True)
    packaging_unit_id = Column(String(50), nullable=True)
    agreed_price_cents = Column(Integer, nullable=False)
    effective_date = Column(DateTime, default=now_colombo, nullable=False)
    notes = Column(String(255), nullable=True)

    @property
    def product(self):
        from app.database.connection import get_db_session
        from app.database.models.product import Product
        with get_db_session() as s:
            return s.query(Product).filter_by(type_id=self.product_id).first()


AuxBase.metadata.create_all(aux_engine)
