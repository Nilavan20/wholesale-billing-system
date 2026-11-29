"""Product, category, packaging units, and price history models mapped to PostgreSQL authoritative tables."""

import uuid
from decimal import Decimal
from typing import Optional
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey, Text, Numeric, case
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship, synonym
from sqlalchemy.ext.hybrid import hybrid_property
from app.database.connection import Base
from app.utilities.dates import now_colombo


class ProductCategory(Base):
    """Categories mapped to PostgreSQL categories table."""
    __tablename__ = "categories"

    category_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    category_name = Column(String(100), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)

    id = synonym("category_id")
    name = synonym("category_name")

    @property
    def description(self) -> str:
        return self.category_name


class PackagingUnit(Base):
    """Units of measure mapped to PostgreSQL units table."""
    __tablename__ = "units"

    unit_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    unit_name = Column(String(50), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)

    id = synonym("unit_id")
    name = synonym("unit_name")

    @hybrid_property
    def factor(self) -> int:
        if "24" in (self.unit_name or ""):
            return 24
        elif "12" in (self.unit_name or ""):
            return 12
        elif "6" in (self.unit_name or ""):
            return 6
        return 1

    @factor.expression
    def factor(cls):
        return case(
            (cls.unit_name.like("%24%"), 24),
            (cls.unit_name.like("%12%"), 12),
            (cls.unit_name.like("%6%"), 6),
            else_=1
        )

    @hybrid_property
    def is_base(self) -> bool:
        return self.factor == 1

    @is_base.expression
    def is_base(cls):
        return cls.factor == 1


class ParentProduct(Base):
    """High-level product classification mapped to PostgreSQL products table."""
    __tablename__ = "products"

    product_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    category_id = Column(UUID(as_uuid=True), ForeignKey("categories.category_id"), nullable=True)
    product_name = Column(String(200), unique=True, nullable=False)
    description = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=now_colombo, onupdate=now_colombo, nullable=False)

    category = relationship("ProductCategory")
    types = relationship("Product", back_populates="parent_product")

    id = synonym("product_id")
    name = synonym("product_name")


class Product(Base):
    """
    Authoritative water product SKU mapped directly to PostgreSQL product_types table.
    Enables seamless backward compatibility with all services, UI, and test suites.
    """
    __tablename__ = "product_types"

    type_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    product_id = Column(UUID(as_uuid=True), ForeignKey("products.product_id"), nullable=False)
    name = Column("type_name", String(150), nullable=False)
    code = Column("sku", String(50), unique=True, nullable=True, index=True)
    unit_id = Column(UUID(as_uuid=True), ForeignKey("units.unit_id"), nullable=True)
    low_stock_limit = Column(Integer, default=0, nullable=False)
    default_selling_price = Column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    is_returnable_container = Column(Boolean, default=False, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=now_colombo, onupdate=now_colombo, nullable=False)

    parent_product = relationship("ParentProduct", back_populates="types")
    unit_rel = relationship("PackagingUnit")
    batches = relationship("InventoryBatch", back_populates="product")

    id = synonym("type_id")
    sku = synonym("code")
    type_name = synonym("name")

    def __init__(self, **kwargs):
        super().__init__()
        from app.database.connection import execute_scalar
        if "product_id" not in kwargs:
            pid = execute_scalar("SELECT product_id FROM products LIMIT 1;")
            if pid:
                self.product_id = pid
        if "bottle_size" in kwargs:
            self._bottle_size = kwargs.pop("bottle_size")
            if "name" not in kwargs:
                self.name = self._bottle_size
        kwargs.pop("uom", None)
        for k, v in kwargs.items():
            setattr(self, k, v)

    @property
    def bottle_size(self) -> str:
        if hasattr(self, "_bottle_size") and self._bottle_size:
            return self._bottle_size
        return self.name

    @bottle_size.setter
    def bottle_size(self, val: str):
        self._bottle_size = val
        if not getattr(self, "name", None):
            self.name = val

    @property
    def uom(self) -> str:
        return self.unit_rel.unit_name if self.unit_rel else "Bottle"

    @uom.setter
    def uom(self, val: str):
        self._uom = val

    @property
    def packaging_unit(self):
        return self.unit_rel

    @property
    def category_id(self):
        return self.parent_product.category_id if self.parent_product else None

    @property
    def category(self):
        return self.parent_product.category if self.parent_product else None

    @property
    def default_selling_price_cents(self) -> int:
        return int(round(float(self.default_selling_price or 0) * 100))

    @default_selling_price_cents.setter
    def default_selling_price_cents(self, cents: int):
        self.default_selling_price = Decimal(cents) / Decimal(100)

    @property
    def min_stock_level(self) -> int:
        return self.low_stock_limit

    @min_stock_level.setter
    def min_stock_level(self, val: int):
        self.low_stock_limit = val

    @property
    def is_returnable(self) -> bool:
        return self.is_returnable_container

    @is_returnable.setter
    def is_returnable(self, val: bool):
        self.is_returnable_container = val


ProductType = Product


class ProductPriceHistory(Base):
    """Price audit log mapped to PostgreSQL price_history table."""
    __tablename__ = "price_history"

    price_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    type_id = Column(UUID(as_uuid=True), ForeignKey("product_types.type_id"), nullable=False)
    batch_id = Column(UUID(as_uuid=True), ForeignKey("stock_batches.batch_id"), nullable=True)
    price_kind = Column(String(10), nullable=False)  # 'buying' or 'selling'
    old_price = Column(Numeric(12, 2), nullable=True)
    new_price = Column(Numeric(12, 2), nullable=False)
    changed_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)
    changed_by = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=True)
    note = Column(Text, nullable=True)

    product = relationship("Product")

    id = synonym("price_id")
    product_id = synonym("type_id")
    effective_date = synonym("changed_at")
    user_id = synonym("changed_by")

    def __init__(self, **kwargs):
        super().__init__()
        self.type_id = kwargs.get("type_id") or kwargs.get("product_id")
        self.batch_id = kwargs.get("batch_id")
        pt = kwargs.get("price_kind") or kwargs.get("price_type") or "selling"
        self.price_kind = pt.lower() if pt else "selling"
        old_c = kwargs.get("old_price_cents")
        if old_c is not None:
            self.old_price = Decimal(old_c) / Decimal(100)
        else:
            self.old_price = kwargs.get("old_price")
        new_c = kwargs.get("new_price_cents")
        if new_c is not None:
            self.new_price = Decimal(new_c) / Decimal(100)
        else:
            self.new_price = kwargs.get("new_price") or Decimal("0.00")

        factor = kwargs.get("unit_factor", 1)
        pkg_id = kwargs.get("packaging_unit_id")
        reason_str = kwargs.get("reason") or kwargs.get("note") or ""
        self.note = f"{reason_str} [pkg:{pkg_id}, factor:{factor}]" if factor > 1 else reason_str
        self.changed_by = kwargs.get("changed_by") or kwargs.get("user_id")
        self.changed_at = kwargs.get("changed_at") or kwargs.get("effective_date") or now_colombo()

        self._unit_factor = factor
        self._packaging_unit_id = pkg_id
        self._equiv_price = kwargs.get("equivalent_bottle_price_cents")
        self._reason = reason_str

    @hybrid_property
    def price_type(self) -> str:
        return self.price_kind.upper() if self.price_kind else "SELLING"

    @price_type.setter
    def price_type(self, val: str):
        self.price_kind = val.lower() if val else "selling"

    @price_type.expression
    def price_type(cls):
        from sqlalchemy import func
        return func.upper(cls.price_kind)

    @property
    def unit_factor(self) -> int:
        if hasattr(self, "_unit_factor") and self._unit_factor:
            return self._unit_factor
        if self.note and "factor:24" in self.note:
            return 24
        elif self.note and "factor:12" in self.note:
            return 12
        return 1

    @property
    def equivalent_bottle_price_cents(self) -> int:
        if hasattr(self, "_equiv_price") and self._equiv_price:
            return self._equiv_price
        return self.new_price_cents // self.unit_factor

    @property
    def reason(self) -> str:
        if hasattr(self, "_reason") and self._reason:
            return self._reason
        if self.note and " [pkg:" in self.note:
            return self.note.split(" [pkg:")[0]
        return self.note or ""

    @property
    def packaging_unit(self):
        if hasattr(self, "_packaging_unit") and self._packaging_unit:
            return self._packaging_unit
        name = "Bottle"
        if self.unit_factor == 24:
            name = "Case of 24"
        elif self.unit_factor == 12:
            name = "Case of 12"
        from types import SimpleNamespace
        return SimpleNamespace(name=name, factor=self.unit_factor)

    @packaging_unit.setter
    def packaging_unit(self, val):
        self._packaging_unit = val

    @property
    def old_price_cents(self) -> int:
        return int(round(float(self.old_price or 0) * 100))

    @property
    def new_price_cents(self) -> int:
        return int(round(float(self.new_price or 0) * 100))
