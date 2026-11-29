"""Database initialization, schema verification, and master data seeding service."""

import hashlib
import os
from decimal import Decimal
from typing import Optional
from sqlalchemy.engine import Engine
from sqlalchemy import text
import argon2
from app.database.connection import (
    Base, get_engine, get_db_session, execute_scalar, execute_query, execute_statement
)
from app.database.models.auth import get_business_profile, save_business_profile
from app.utilities.logger import logger

# Initialize Argon2 Password Hasher for local/legacy checks
_argon2_hasher = argon2.PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16
)


def hash_password(plain: str) -> str:
    """Hash password or PIN securely using Argon2id."""
    return _argon2_hasher.hash(plain)


def verify_password(plain: str, hashed: Optional[str]) -> bool:
    """Verify password against Argon2id hash or legacy SHA-256."""
    if not hashed or not plain:
        return False
    if hashed.startswith("$argon2"):
        try:
            return _argon2_hasher.verify(hashed, plain)
        except (argon2.exceptions.VerifyMismatchError, argon2.exceptions.VerificationError):
            return False
    salt = "WaterBusinessSalt2026"
    legacy_hash = hashlib.sha256(f"{salt}{plain}".encode("utf-8")).hexdigest()
    return legacy_hash == hashed


def init_database(engine: Optional[Engine] = None, seed_defaults: bool = True) -> None:
    """
    Verify PostgreSQL authoritative schema and seed default master data if empty.
    Preserves all authoritative PostgreSQL tables, triggers, functions, and views byte-for-byte.
    """
    eng = engine or get_engine()
    is_postgres = str(eng.url).startswith("postgresql")

    if is_postgres:
        logger.info("Verifying PostgreSQL authoritative database schema...")
        with eng.connect() as conn:
            table_count = conn.execute(
                text("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")
            ).scalar()
            logger.info(f"PostgreSQL public schema verified with {table_count} tables/views.")

        if seed_defaults:
            seed_postgresql_defaults(eng)
    else:
        # SQLite fallback for in-memory unit test suites
        logger.info("Initializing fallback SQLite database schema...")
        Base.metadata.create_all(bind=eng)
        if seed_defaults:
            seed_sqlite_defaults(eng)


def seed_postgresql_defaults(eng: Engine) -> None:
    """Populate initial owner user, default water products, units, and areas if not present."""
    # 1. Ensure initial Owner user exists in app_users
    user_count = execute_scalar("SELECT count(*) FROM app_users;", engine=eng)
    if user_count == 0:
        logger.info("Seeding initial Owner user 'admin' (PIN: 1234) into app_users...")
        execute_scalar(
            "SELECT create_user(:fn, :un, :pin, 'owner');",
            {"fn": "Business Owner", "un": "admin", "pin": "1234"},
            engine=eng
        )

    # 2. Ensure default Product and 5 Product Types exist
    type_count = execute_scalar("SELECT count(*) FROM product_types;", engine=eng)
    if type_count == 0:
        logger.info("Seeding default bottled water product and 5 product types...")
        # Get category id (default is 'குடிநீர் Water')
        cat_id = execute_scalar(
            "SELECT category_id FROM categories WHERE category_name = 'குடிநீர் Water' LIMIT 1;",
            engine=eng
        )
        if not cat_id:
            cat_id = execute_scalar("SELECT category_id FROM categories LIMIT 1;", engine=eng)

        # Get or insert parent product
        prod_id = execute_scalar(
            "SELECT product_id FROM products WHERE product_name = 'Pure Life Mineral Water' LIMIT 1;",
            engine=eng
        )
        if not prod_id:
            prod_id = execute_scalar(
                """
                INSERT INTO products (category_id, product_name, description, is_active)
                VALUES (:cat_id, 'Pure Life Mineral Water', 'Standard Sri Lankan Bottled Drinking Water', true)
                RETURNING product_id;
                """,
                {"cat_id": cat_id},
                engine=eng
            )

        # Ensure units exist
        for u_name in ["bottle", "can", "Case of 24", "Case of 12"]:
            execute_statement(
                "INSERT INTO units (unit_name, is_active) VALUES (:u, true) ON CONFLICT (unit_name) DO NOTHING;",
                {"u": u_name},
                engine=eng
            )

        unit_bottle = execute_scalar("SELECT unit_id FROM units WHERE unit_name = 'bottle' LIMIT 1;", engine=eng)
        unit_can = execute_scalar("SELECT unit_id FROM units WHERE unit_name = 'can' LIMIT 1;", engine=eng)
        fallback_unit = execute_scalar("SELECT unit_id FROM units LIMIT 1;", engine=eng)

        default_types = [
            ("500ml Bottle", "W0500", unit_bottle or fallback_unit, 20, Decimal("60.00"), False),
            ("1L Bottle", "W1000", unit_bottle or fallback_unit, 20, Decimal("90.00"), False),
            ("1.5L Bottle", "W1500", unit_bottle or fallback_unit, 20, Decimal("120.00"), False),
            ("5L Bottle", "W5000", unit_bottle or fallback_unit, 15, Decimal("250.00"), False),
            ("19L Polycarbonate Can", "W19000", unit_can or fallback_unit, 10, Decimal("300.00"), True),
        ]

        for t_name, sku, u_id, low_stock, price, is_returnable in default_types:
            execute_statement(
                """
                INSERT INTO product_types (
                    product_id, type_name, sku, unit_id, low_stock_limit,
                    default_selling_price, is_returnable_container, is_active
                ) VALUES (
                    :pid, :tname, :sku, :uid, :low, :price, :ret, true
                ) ON CONFLICT (product_id, type_name) DO UPDATE SET
                    sku = EXCLUDED.sku,
                    default_selling_price = EXCLUDED.default_selling_price;
                """,
                {
                    "pid": prod_id,
                    "tname": t_name,
                    "sku": sku,
                    "uid": u_id,
                    "low": low_stock,
                    "price": price,
                    "ret": is_returnable
                },
                engine=eng
            )

    # 3. Ensure default delivery areas exist
    area_count = execute_scalar("SELECT count(*) FROM areas;", engine=eng)
    if area_count == 0:
        logger.info("Seeding default delivery areas...")
        default_areas = [
            "Colombo Central",
            "Colombo North & Suburbs",
            "Colombo South & Coastal"
        ]
        for a_name in default_areas:
            execute_statement(
                "INSERT INTO areas (area_name, is_active) VALUES (:name, true);",
                {"name": a_name},
                engine=eng
            )

    # 4. Initialize desktop BusinessProfile
    prof = get_business_profile()
    save_business_profile(prof)
    logger.info("Authoritative PostgreSQL database initialization complete.")


def seed_sqlite_defaults(eng: Engine) -> None:
    """Populate default master data for fallback SQLite test environments."""
    from sqlalchemy.orm import Session
    from app.database.models.product import ProductCategory, PackagingUnit, ParentProduct, Product
    from app.database.models.auth import User
    from app.database.models.payment import PaymentMethod

    with Session(bind=eng) as session:
        # 1. Admin user
        admin = session.query(User).filter_by(username="admin").first()
        if not admin:
            admin = User(
                username="admin",
                full_name="Business Owner",
                pin_hash=hash_password("1234"),
                role="owner",
                is_active=True
            )
            session.add(admin)

        # 2. Category
        cat = session.query(ProductCategory).first()
        if not cat:
            cat = ProductCategory(category_name="குடிநீர் Water", is_active=True)
            session.add(cat)
            session.flush()

        # 3. Units
        unit_b = session.query(PackagingUnit).filter_by(name="bottle").first()
        if not unit_b:
            unit_b = PackagingUnit(unit_name="bottle", is_active=True)
            session.add(unit_b)
        unit_c = session.query(PackagingUnit).filter_by(name="can").first()
        if not unit_c:
            unit_c = PackagingUnit(unit_name="can", is_active=True)
            session.add(unit_c)
        session.flush()

        # 4. Parent Product
        parent_p = session.query(ParentProduct).first()
        if not parent_p:
            parent_p = ParentProduct(category_id=cat.category_id, product_name="Pure Life Mineral Water", is_active=True)
            session.add(parent_p)
            session.flush()

        # 5. Default Products
        default_types = [
            ("500ml Bottle", "W0500", "500 ml", unit_b.unit_id, 20, Decimal("60.00"), False),
            ("1L Bottle", "W1000", "1 L", unit_b.unit_id, 20, Decimal("90.00"), False),
            ("1.5L Bottle", "W1500", "1.5 L", unit_b.unit_id, 20, Decimal("120.00"), False),
            ("5L Bottle", "W5000", "5 L", unit_b.unit_id, 15, Decimal("250.00"), False),
            ("19L Polycarbonate Can", "W19000", "19 L", unit_c.unit_id, 10, Decimal("300.00"), True),
        ]
        for tname, sku, bsize, uid, low, price, ret in default_types:
            p = session.query(Product).filter_by(code=sku).first()
            if not p:
                p = Product(
                    product_id=parent_p.product_id,
                    name=tname,
                    code=sku,
                    bottle_size=bsize,
                    unit_id=uid,
                    low_stock_limit=low,
                    default_selling_price=price,
                    is_returnable_container=ret,
                    is_active=True
                )
                session.add(p)

        # 6. Payment Methods
        for m_name in ["CASH", "CHEQUE", "BANK_TRANSFER", "CREDIT", "OTHER"]:
            pm = session.query(PaymentMethod).filter_by(method_name=m_name).first()
            if not pm:
                session.add(PaymentMethod(method_name=m_name, is_active=True))

        session.commit()


def seed_default_data(engine: Optional[Engine] = None) -> None:
    """Populate default master data."""
    eng = engine or get_engine()
    if str(eng.url).startswith("postgresql"):
        seed_postgresql_defaults(eng)
    else:
        seed_sqlite_defaults(eng)
