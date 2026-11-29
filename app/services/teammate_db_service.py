"""Teammate Database Bridge and Integration Service.

Synchronizes customer balances, 19L can holdings, products, and stock between
the teammate SQLite database (wholesale-billing.db) and Water Business Manager (business.db).
"""

import os
import sqlite3
from pathlib import Path
from typing import Optional
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from app.config.settings import PROJECT_ROOT
from app.database.connection import get_engine, get_db_session
import app.database.models as models
from app.config.constants import BottleState
from app.utilities.logger import logger


def get_teammate_db_path() -> Optional[Path]:
    """Locate the teammate SQLite database if present."""
    candidates = [
        PROJECT_ROOT / "data" / "wholesale-billing.db",
        PROJECT_ROOT / "wholesale-billing.db",
    ]
    for c in candidates:
        if c.is_file():
            return c
    return None


def sync_with_teammate_db(engine: Optional[Engine] = None) -> bool:
    """Synchronize records from teammate wholesale-billing.db into Water Business Manager."""
    tm_path = get_teammate_db_path()
    if not tm_path:
        logger.info("No teammate database file found; skipping sync.")
        return False

    logger.info(f"Synchronizing Water Business Manager with teammate database at: {tm_path}")

    try:
        conn = sqlite3.connect(str(tm_path))
        cur = conn.cursor()

        with get_db_session(engine) as session:
            # 1. Sync Staff Users
            cur.execute("SELECT id, name, role, is_active FROM staff;")
            for s_id, s_name, s_role, s_active in cur.fetchall():
                username = s_name.lower().replace(" ", "_")
                u_role = "ADMIN" if s_role == "owner" else ("MANAGER" if s_role == "manager" else "CASHIER")
                db_u = session.query(models.User).filter_by(username=username).first()
                if not db_u:
                    db_u = session.query(models.User).filter_by(full_name=s_name).first()
                if not db_u:
                    db_u = models.User(
                        username=username,
                        full_name=s_name,
                        role=u_role,
                        password_hash="8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92", # default PIN 1234
                        is_active=bool(s_active)
                    )
                    session.add(db_u)
                else:
                    db_u.full_name = s_name
                    db_u.is_active = bool(s_active)

            # 2. Sync Customers & Outstanding Balances
            cur.execute("SELECT id, name, phone, address, balance_cents, credit_limit_cents, is_archived FROM customers;")
            cust_map = {}
            for c_id, c_name, c_phone, c_addr, c_bal, c_limit, c_arch in cur.fetchall():
                cust_code = c_id if c_id else f"CUST-{abs(hash(c_name)) % 10000:04d}"
                db_c = session.query(models.Customer).filter(
                    (models.Customer.name == c_name) | (models.Customer.code == cust_code)
                ).first()
                if not db_c:
                    db_c = models.Customer(
                        code=cust_code,
                        name=c_name,
                        phone=c_phone or "",
                        address=c_addr or "",
                        area="Jaffna",
                        credit_limit_cents=int(c_limit or 0),
                        opening_balance_cents=int(c_bal or 0),
                        is_active=not bool(c_arch)
                    )
                    session.add(db_c)
                    session.flush()
                else:
                    if c_phone:
                        db_c.phone = c_phone
                    if c_addr:
                        db_c.address = c_addr
                    db_c.credit_limit_cents = int(c_limit or db_c.credit_limit_cents)
                    db_c.is_active = not bool(c_arch)
                cust_map[c_id] = db_c.id

            # 3. Sync 19L Can Holdings to Customer Bottle Ledger
            cur.execute("SELECT customer_id, qty_held FROM customer_can_holdings WHERE product_type_id LIKE '%19L%';")
            for c_id, qty_held in cur.fetchall():
                db_c_id = cust_map.get(c_id)
                if db_c_id:
                    # Update or insert bottle balance
                    last_b = session.query(models.CustomerBottleLedger).filter_by(
                        customer_id=db_c_id
                    ).order_by(models.CustomerBottleLedger.id.desc()).first()
                    if not last_b:
                        entry = models.CustomerBottleLedger(
                            customer_id=db_c_id,
                            movement_type="OPENING_BALANCE",
                            full_issued=int(qty_held),
                            empty_returned=0,
                            running_bottle_balance=int(qty_held),
                            notes="Imported from teammate database"
                        )
                        session.add(entry)
                    else:
                        last_b.running_bottle_balance = int(qty_held)

            # 4. Sync Products, Default Prices, and Empties
            cur.execute("SELECT type_id, name_en, selling_price_cents, default_buying_cost_cents, stock_qty, used_empties_count, damaged_empties_count FROM products;")
            for p_type_id, p_name, p_sell, p_cost, p_stock, p_used, p_damaged in cur.fetchall():
                is_19l = "19L" in p_type_id or "19" in p_name
                prod = session.query(models.Product).filter(
                    (models.Product.name == p_name) | (models.Product.code == p_type_id)
                ).first()
                if prod:
                    prod.default_selling_price_cents = int(p_sell or prod.default_selling_price_cents)
                
                # If 19L, sync plant bottle inventory
                if is_19l:
                    if p_stock is not None:
                        b_filled = session.query(models.BottleInventory).filter_by(state=BottleState.FULL_AVAILABLE.value).first()
                        if b_filled:
                            b_filled.quantity = max(b_filled.quantity, int(p_stock))
                    if p_used is not None:
                        b_empty = session.query(models.BottleInventory).filter_by(state=BottleState.EMPTY_AVAILABLE.value).first()
                        if b_empty:
                            b_empty.quantity = max(b_empty.quantity, int(p_used))
                    if p_damaged is not None:
                        b_dmg = session.query(models.BottleInventory).filter_by(state=BottleState.DAMAGED.value).first()
                        if b_dmg:
                            b_dmg.quantity = max(b_dmg.quantity, int(p_damaged))

            # 5. Sync Shop Details into Business Profile
            cur.execute("SELECT name_en, name_ta, address_en, phone FROM shop_details WHERE id = 1;")
            shop_row = cur.fetchone()
            if shop_row:
                sh_name, sh_name_ta, sh_addr, sh_phone = shop_row
                prof = session.query(models.BusinessProfile).first()
                if prof:
                    if sh_name:
                        prof.business_name = sh_name
                    if sh_addr:
                        prof.address = sh_addr
                    if sh_phone:
                        prof.phone = sh_phone

            session.commit()

        conn.close()
        logger.info("Synchronization with teammate database completed successfully.")
        return True

    except Exception as e:
        logger.error(f"Error synchronizing with teammate database: {e}", exc_info=True)
        return False
