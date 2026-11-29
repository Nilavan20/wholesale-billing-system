"""Inventory management service: batch handling, movements, and stock calculations mapped to PostgreSQL."""

import uuid
from datetime import date
from decimal import Decimal
from typing import List, Optional, Dict, Any, Union
from sqlalchemy import func, text
from sqlalchemy.orm import Session
from app.database.models.product import Product, ProductType, PackagingUnit
from app.database.models.inventory import InventoryBatch, StockMovement, StockAdjustment
from app.config.constants import StockMovementType
from app.utilities.dates import today_colombo, now_colombo
from app.services.audit_service import AuditService
from app.services.auth_service import AuthService
from app.database.connection import get_db_session, execute_scalar, execute_query


class InventoryService:
    @staticmethod
    def generate_batch_number(session: Session, product_code: str, custom_date: Optional[date] = None) -> str:
        """Sequential batch numbers are automatically assigned by PostgreSQL receive_stock()."""
        d = custom_date or today_colombo()
        date_str = d.strftime("%Y%m%d")
        return f"BATCH-{product_code}-{date_str}"

    @staticmethod
    def get_available_stock(session: Session, product_id: Any) -> int:
        """Get total base units available for a product type across active batches."""
        total = session.execute(
            text(
                "SELECT COALESCE(SUM(current_quantity), 0) FROM stock_batches "
                "WHERE (type_id = :pid OR type_id IN (SELECT type_id FROM product_types WHERE product_id = :pid)) "
                "AND current_quantity > 0;"
            ),
            {"pid": product_id}
        ).scalar()
        return int(total or 0)

    @staticmethod
    def get_stock_by_packaging_unit(session: Session, product_id: Any, packaging_unit_id: Optional[Any] = None) -> Dict[str, Any]:
        """Get available stock formatted by base bottles and full cases."""
        base_stock = InventoryService.get_available_stock(session, product_id)
        factor = 1
        unit_name = "Bottles"
        if packaging_unit_id:
            unit = session.query(PackagingUnit).filter_by(unit_id=packaging_unit_id).first()
            if unit:
                factor = unit.factor
                unit_name = unit.name

        full_units = base_stock // factor
        loose_bottles = base_stock % factor
        return {
            "base_bottles": base_stock,
            "packaging_qty": full_units,
            "loose_bottles": loose_bottles,
            "unit_name": unit_name,
            "factor": factor
        }

    @staticmethod
    def add_batch(
        session: Session,
        product_id: Any,
        quantity: int,
        unit_cost_cents: int,
        received_date: Optional[date] = None,
        expiry_date: Optional[date] = None,
        mfg_date: Optional[date] = None,
        supplier_id: Optional[Any] = None,
        production_batch_id: Optional[Any] = None,
        suggested_selling_price_cents: Optional[int] = None,
        movement_type: StockMovementType = StockMovementType.PURCHASE,
        reference_type: Optional[str] = None,
        reference_id: Optional[Any] = None,
        notes: Optional[str] = None,
        user_id: Optional[Any] = None,
        custom_batch_number: Optional[str] = None
    ) -> InventoryBatch:
        """
        Receive stock and create a new batch using PostgreSQL receive_stock() stored function.
        Ensures strict transaction safety, audit logging, and price history tracking.
        """
        if quantity <= 0:
            raise ValueError("Batch quantity must be greater than zero.")

        # Determine target type_id
        type_id = product_id
        pt = session.query(ProductType).filter_by(type_id=product_id).first()
        if not pt:
            # Check if passed ID was a parent Product ID
            p = session.query(Product).filter_by(product_id=product_id).first()
            if p and p.types:
                type_id = p.types[0].type_id
            else:
                raise ValueError(f"Product or Product Type ID {product_id} not found.")

        # Determine acting user ID
        current_u = AuthService.get_current_user()
        acting_uid = user_id or (current_u.user_id if current_u else None)
        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")

        buying_price = Decimal(unit_cost_cents) / Decimal(100)
        selling_price = (Decimal(suggested_selling_price_cents) / Decimal(100)) if suggested_selling_price_cents else None
        rec_date = received_date or today_colombo()

        batch_id = session.execute(
            text(
                "SELECT receive_stock(:uid, :tid, :qty, :bp, :sp, :sid, :sinv, :exp, :rec, :notes);"
            ),
            {
                "uid": acting_uid,
                "tid": type_id,
                "qty": quantity,
                "bp": buying_price,
                "sp": selling_price,
                "sid": supplier_id,
                "sinv": str(reference_id) if reference_id else None,
                "exp": expiry_date,
                "rec": rec_date,
                "notes": notes or f"Batch received: {quantity} units"
            }
        ).scalar()
        session.commit()

        batch = session.query(InventoryBatch).filter_by(batch_id=batch_id).first()
        return batch

    @staticmethod
    def adjust_stock(
        session: Session,
        batch_id: Any,
        adjustment_type: str,  # 'DAMAGE', 'EXPIRED', 'LOST', 'CORRECTION_IN', 'CORRECTION_OUT'
        quantity: int,
        reason: str,
        user_id: Optional[Any] = None
    ) -> StockAdjustment:
        """Adjust batch quantity using PostgreSQL adjust_stock() stored function."""
        if quantity <= 0:
            raise ValueError("Adjustment quantity must be greater than zero.")
        if not reason or not reason.strip():
            raise ValueError("A clear reason is required for any stock adjustment.")

        batch = session.query(InventoryBatch).filter_by(batch_id=batch_id).first()
        if not batch:
            raise ValueError(f"Batch #{batch_id} not found.")

        current_qty = batch.current_quantity

        if adjustment_type in ("DAMAGE", "EXPIRED", "LOST", "CORRECTION_OUT"):
            if current_qty < quantity:
                raise ValueError(
                    f"Cannot reduce {quantity} units from Batch {batch.batch_number}. "
                    f"Only {current_qty} units available."
                )
            new_qty = current_qty - quantity
            reason_type = "damaged" if adjustment_type == "DAMAGE" else ("expired" if adjustment_type == "EXPIRED" else "adjustment")
        elif adjustment_type == "CORRECTION_IN":
            new_qty = current_qty + quantity
            reason_type = "adjustment"
        else:
            raise ValueError(f"Unknown adjustment type: {adjustment_type}")

        current_u = AuthService.get_current_user()
        acting_uid = user_id or (current_u.user_id if current_u else None)
        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")

        session.execute(
            text(
                "SELECT adjust_stock(:uid, :bid, :nqty, :reason, :rtype);"
            ),
            {
                "uid": acting_uid,
                "bid": batch_id,
                "nqty": new_qty,
                "reason": reason.strip(),
                "rtype": reason_type
            }
        )
        session.commit()

        adj = StockAdjustment(
            id=batch_id,
            product_id=batch.type_id,
            batch_id=batch_id,
            quantity=quantity,
            reason=reason
        )
        return adj

    @staticmethod
    def remove_product(
        session: Any = None,
        product_id: Optional[Any] = None,
        reason: str = "",
        user_id: Optional[Any] = None
    ) -> Dict[str, Any]:
        """Safely remove or deactivate a product or product type."""
        if (not isinstance(session, Session)) and product_id is None:
            product_id = session
            session = None

        if session is None:
            with get_db_session() as s:
                return InventoryService.remove_product(session=s, product_id=product_id, reason=reason, user_id=user_id)

        pt = session.query(ProductType).filter_by(type_id=product_id).first()
        prod = pt.parent_product if pt else session.query(Product).filter_by(product_id=product_id).first()

        if not pt and not prod:
            raise ValueError(f"Product #{product_id} not found.")

        target = pt or prod
        name = target.name

        avail_stock = InventoryService.get_available_stock(session, product_id)
        if avail_stock > 0:
            raise ValueError(
                f"Cannot remove product '{name}'. "
                f"There are currently {avail_stock} units in stock. "
                f"Remaining stock must be sold or written off before removal."
            )

        has_batches = session.execute(
            text("SELECT count(*) FROM stock_batches WHERE type_id = :tid;"),
            {"tid": pt.type_id if pt else prod.types[0].type_id if prod.types else product_id}
        ).scalar() > 0

        if has_batches:
            target.is_active = False
            session.commit()
            return {
                "action": "DEACTIVATED",
                "message": f"Product '{name}' has historical sales/batch records. It has been deactivated."
            }
        else:
            session.delete(target)
            session.commit()
            return {
                "action": "DELETED",
                "message": f"Product '{name}' had no stock history and has been permanently removed."
            }

    @staticmethod
    def reactivate_product(
        session: Any = None,
        product_id: Optional[Any] = None,
        user_id: Optional[Any] = None
    ) -> Any:
        """Reactivate an archived product."""
        if (not isinstance(session, Session)) and product_id is None:
            product_id = session
            session = None

        if session is None:
            with get_db_session() as s:
                return InventoryService.reactivate_product(session=s, product_id=product_id, user_id=user_id)

        target = session.query(ProductType).filter_by(type_id=product_id).first()
        if not target:
            target = session.query(Product).filter_by(product_id=product_id).first()
        if not target:
            raise ValueError(f"Product #{product_id} not found.")
        target.is_active = True
        session.commit()
        return target
