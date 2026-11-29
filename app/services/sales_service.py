"""Sales Billing, Invoice Processing, Credit Sales, Returns and Cancellations mapped to PostgreSQL."""

import json
import uuid
from datetime import date
from decimal import Decimal
from typing import List, Optional, Dict, Any, Union
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database.models.sales import (
    SalesInvoice, SalesInvoiceItem, SaleBatchAllocation, SalesReturn, SalesReturnItem, CreditNote
)
from app.database.models.customer import Customer
from app.database.models.product import Product, ProductType, PackagingUnit
from app.database.models.payment import CustomerLedgerEntry, CustomerPayment
from app.database.models.inventory import StockMovement, InventoryBatch
from app.config.constants import StockMovementType, InvoiceStatus
from app.services.auth_service import AuthService
from app.services.audit_service import AuditService
from app.database.connection import get_db_session, execute_scalar
from app.utilities.dates import now_colombo, today_colombo
from app.utilities.currency import format_currency


class SalesService:
    @staticmethod
    def generate_invoice_number(session: Session, prefix: str = "INV-") -> str:
        """Sequential sale numbers are automatically assigned by PostgreSQL sequence and trigger."""
        date_str = now_colombo().strftime("%Y%m")
        return f"{prefix}{date_str}"

    @staticmethod
    def create_invoice(
        session: Session,
        items_data: List[Dict[str, Any]],
        customer_id: Optional[Any] = None,
        payment_method: str = "CASH",
        amount_paid_cents: int = 0,
        discount_cents: int = 0,
        delivery_charge_cents: int = 0,
        tax_cents: int = 0,
        due_date: Optional[date] = None,
        notes: Optional[str] = None,
        empty_19l_returned: int = 0,
        bottle_deposit_cents: int = 0,
        payment_allocation_mode: str = "CURRENT_INVOICE",
        user_id: Optional[Any] = None
    ) -> SalesInvoice:
        """
        Create and post a complete sales invoice using PostgreSQL create_sale() stored function.
        Executes atomically:
        - FIFO batch allocations (via pick_batches_by_rule).
        - Physical stock decrements and inventory transactions.
        - Credit limit checks and customer ledger posting.
        - Payment recording if amount_paid > 0.
        - Activity logging and audit history.
        """
        if not items_data:
            raise ValueError("An invoice must contain at least one item.")

        # Determine acting user ID
        acting_uid = user_id or AuthService.get_current_user_id()
        if acting_uid:
            try:
                import uuid as _uuid
                if isinstance(acting_uid, str):
                    _uuid.UUID(acting_uid)
                elif isinstance(acting_uid, _uuid.UUID):
                    pass
                else:
                    acting_uid = None
            except Exception:
                acting_uid = None

        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")

        # Resolve customer ID (if None, use or create walk-in cash customer)
        target_customer_id = customer_id
        if not target_customer_id:
            walk_in_id = session.execute(
                text("SELECT customer_id FROM customers WHERE customer_name ILIKE '%Walk-in%' OR customer_name ILIKE '%Cash%' LIMIT 1;")
            ).scalar()
            if not walk_in_id:
                walk_in_id = session.execute(
                    text("SELECT create_customer(:uid, 'Walk-in Cash Customer', NULL, 'Cash counter', NULL, 0, NULL, 'Default cash customer');"),
                    {"uid": acting_uid}
                ).scalar()
            target_customer_id = walk_in_id

        # Resolve payment method ID
        method_id = session.execute(
            text("SELECT method_id FROM payment_methods WHERE method_name ILIKE :m LIMIT 1;"),
            {"m": (payment_method or "Cash").strip()}
        ).scalar()
        if not method_id:
            method_id = session.execute(text("SELECT method_id FROM payment_methods LIMIT 1;")).scalar()

        # Format items for create_sale JSONB
        p_items = []
        for it in items_data:
            raw_pid = it["product_id"]
            pt_id = session.execute(
                text("SELECT type_id FROM product_types WHERE type_id = :tid OR product_id = :tid LIMIT 1;"),
                {"tid": raw_pid}
            ).scalar()
            if not pt_id:
                raise ValueError(f"Product variant #{raw_pid} not found.")

            qty = int(it["quantity"])
            price = None
            if "unit_price_cents" in it and it["unit_price_cents"] is not None:
                price = float(it["unit_price_cents"]) / 100.0
            elif "unit_price" in it and it["unit_price"] is not None:
                price = float(it["unit_price"])

            batch_id = str(it["batch_id"]) if it.get("batch_id") else None

            item_dict = {"type_id": str(pt_id), "quantity": qty}
            if price is not None and price > 0:
                item_dict["price"] = price
            if batch_id:
                item_dict["batch_id"] = batch_id
            p_items.append(item_dict)

        # Resolve previous balance before this transaction
        prev_balance_cents = 0
        if target_customer_id:
            cust_obj = session.query(Customer).filter_by(id=target_customer_id).first()
            if cust_obj:
                prev_balance_cents = cust_obj.balance_cents

        # Estimate subtotal and total
        est_subtotal = Decimal(0)
        for it in p_items:
            p_val = it.get("price")
            if p_val is None:
                p_val = session.execute(
                    text("SELECT default_selling_price FROM product_types WHERE type_id = :tid;"),
                    {"tid": it["type_id"]}
                ).scalar() or 0
            est_subtotal += Decimal(it["quantity"]) * Decimal(str(p_val))

        discount = Decimal(discount_cents) / Decimal(100)
        est_total = max(Decimal(0), est_subtotal - discount)
        est_total_cents = int(round(float(est_total) * 100))

        # Determine payment allocation for create_sale
        paid_at_sale_cents = 0
        allocated_to_current = 0
        allocated_to_previous = 0
        available_advance = 0

        if amount_paid_cents > 0:
            if payment_allocation_mode == "CURRENT_INVOICE":
                paid_at_sale_cents = min(amount_paid_cents, est_total_cents)
                allocated_to_current = paid_at_sale_cents
                available_advance = amount_paid_cents - paid_at_sale_cents
            elif payment_allocation_mode == "OLDEST_INVOICES":
                paid_at_sale_cents = 0
            elif payment_allocation_mode == "ADVANCE":
                paid_at_sale_cents = 0
                available_advance = amount_paid_cents
            else:
                paid_at_sale_cents = min(amount_paid_cents, est_total_cents)
                allocated_to_current = paid_at_sale_cents

        paid_at_sale = Decimal(paid_at_sale_cents) / Decimal(100)

        # Call authoritative PostgreSQL create_sale stored function
        sale_id = session.execute(
            text("SELECT create_sale(:uid, :cid, CAST(:items AS jsonb), :disc, :paid, :mid, :notes, true);"),
            {
                "uid": acting_uid,
                "cid": target_customer_id,
                "items": json.dumps(p_items),
                "disc": discount,
                "paid": paid_at_sale,
                "mid": method_id,
                "notes": notes
            }
        ).scalar()

        # Handle 19L returnable container movement if applicable
        type_19l = session.execute(
            text("SELECT type_id FROM product_types WHERE is_returnable_container LIMIT 1;")
        ).scalar()

        if type_19l:
            cans_delivered = sum(it["quantity"] for it in p_items if it["type_id"] == str(type_19l))
            if cans_delivered > 0 or empty_19l_returned > 0:
                # Keep physical 7-state bottle inventory in sync
                from app.services.bottle_service import BottleService
                from app.config.constants import BottleState, BottleMovementType
                if cans_delivered > 0:
                    try:
                        BottleService.move_bottles(
                            session=session,
                            from_state=BottleState.FULL_AVAILABLE,
                            to_state=BottleState.HELD_BY_CUSTOMERS,
                            quantity=cans_delivered,
                            movement_type=BottleMovementType.DELIVERY_FULL,
                            customer_id=target_customer_id,
                            invoice_id=sale_id,
                            user_id=acting_uid
                        )
                    except Exception:
                        pass
                if empty_19l_returned > 0:
                    try:
                        BottleService.move_bottles(
                            session=session,
                            from_state=BottleState.HELD_BY_CUSTOMERS,
                            to_state=BottleState.EMPTY_AVAILABLE,
                            quantity=empty_19l_returned,
                            movement_type=BottleMovementType.RETURN_EMPTY,
                            customer_id=target_customer_id,
                            invoice_id=sale_id,
                            user_id=acting_uid
                        )
                    except Exception:
                        pass

                try:
                    BottleService.record_customer_bottle_movement(
                        session=session,
                        customer_id=target_customer_id,
                        full_issued=cans_delivered,
                        empty_returned=empty_19l_returned,
                        invoice_id=sale_id,
                        movement_type="DELIVERY",
                        notes=f"Sale container movement #{sale_id}",
                        user_id=acting_uid
                    )
                except Exception:
                    pass

        # Record secondary or deferred payment if applicable
        from app.services.payment_service import PaymentService
        if amount_paid_cents > 0:
            if payment_allocation_mode == "OLDEST_INVOICES":
                payment = PaymentService.record_customer_payment(
                    session=session,
                    customer_id=target_customer_id,
                    amount_cents=amount_paid_cents,
                    payment_method=payment_method,
                    reference_no=str(sale_id),
                    notes=f"Payment allocated to debt from invoice #{sale_id}",
                    specific_invoice_allocations=None,
                    user_id=acting_uid
                )
                invoice_temp = session.query(SalesInvoice).filter_by(sale_id=sale_id).first()
                allocated_to_current = invoice_temp.amount_paid_cents if invoice_temp else 0
                available_advance = getattr(payment, "unallocated_amount_cents", 0)
                allocated_to_previous = amount_paid_cents - allocated_to_current - available_advance
            elif payment_allocation_mode == "ADVANCE":
                PaymentService.record_customer_payment(
                    session=session,
                    customer_id=target_customer_id,
                    amount_cents=amount_paid_cents,
                    payment_method=payment_method,
                    reference_no=str(sale_id),
                    notes=f"Customer advance on invoice #{sale_id}",
                    specific_invoice_allocations={},
                    user_id=acting_uid
                )
                available_advance = amount_paid_cents
                allocated_to_current = 0
                allocated_to_previous = 0
            elif payment_allocation_mode == "CURRENT_INVOICE" and (amount_paid_cents > paid_at_sale_cents):
                extra_cents = amount_paid_cents - paid_at_sale_cents
                PaymentService.record_customer_payment(
                    session=session,
                    customer_id=target_customer_id,
                    amount_cents=extra_cents,
                    payment_method=payment_method,
                    reference_no=str(sale_id),
                    notes=f"Extra payment advance on invoice #{sale_id}",
                    specific_invoice_allocations={},
                    user_id=acting_uid
                )

        session.commit()
        invoice = session.query(SalesInvoice).filter_by(sale_id=sale_id).first()

        # Attach explicit payment allocation breakdown for UI preview
        if invoice:
            customer = invoice.customer
            invoice.payment_breakdown = {
                "previous_balance_cents": prev_balance_cents,
                "current_invoice_total_cents": invoice.total_amount_cents,
                "payment_received_cents": amount_paid_cents,
                "allocated_to_current_cents": allocated_to_current,
                "allocated_to_previous_cents": allocated_to_previous,
                "remaining_customer_debt_cents": customer.balance_cents if customer else 0,
                "available_advance_cents": available_advance,
            }

        return invoice

    @staticmethod
    def cancel_invoice(session: Session, invoice_id: Any, reason: str, user_id: Optional[Any] = None) -> SalesInvoice:
        """Cancel a completed sales invoice using PostgreSQL cancel_sale() stored function."""
        if not reason or not reason.strip():
            raise ValueError("A clear reason is required to cancel an invoice.")

        acting_uid = user_id or AuthService.get_current_user_id()
        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")

        session.execute(
            text("SELECT cancel_sale(:uid, :sid, :reason);"),
            {
                "uid": acting_uid,
                "sid": invoice_id,
                "reason": reason.strip()
            }
        )
        session.commit()
        return session.query(SalesInvoice).filter_by(sale_id=invoice_id).first()

    @staticmethod
    def process_return(
        session: Session,
        sale_item_id: Any,
        quantity: int,
        reason: str,
        user_id: Optional[Any] = None
    ) -> SalesReturn:
        """Process a return of sold items using PostgreSQL return_sale_item() stored function."""
        if quantity <= 0:
            raise ValueError("Return quantity must be greater than zero.")
        if not reason or not reason.strip():
            raise ValueError("A clear reason is required for a return.")

        acting_uid = user_id or AuthService.get_current_user_id()
        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")

        return_id = session.execute(
            text("SELECT return_sale_item(:uid, :iid, :qty, :reason);"),
            {
                "uid": acting_uid,
                "iid": sale_item_id,
                "qty": quantity,
                "reason": reason.strip()
            }
        ).scalar()
        session.commit()
        return session.query(SalesReturn).filter_by(return_id=return_id).first()

    @staticmethod
    def get_unpaid_invoices_for_customer(session: Session, customer_id: Any) -> List[SalesInvoice]:
        """Fetch completed invoices for a customer where total > amount_paid."""
        return (
            session.query(SalesInvoice)
            .filter(SalesInvoice.customer_id == customer_id)
            .filter(SalesInvoice.status == "completed")
            .filter(SalesInvoice.total > SalesInvoice.amount_paid)
            .order_by(SalesInvoice.sale_date.asc())
            .all()
        )

    @staticmethod
    def get_invoice_by_id(session: Session, invoice_id: Any) -> Optional[SalesInvoice]:
        """Fetch invoice by primary UUID key."""
        return session.query(SalesInvoice).filter_by(sale_id=invoice_id).first()

    @staticmethod
    def get_recent_invoices(session: Session, limit: int = 50) -> List[SalesInvoice]:
        """Fetch latest invoices ordered newest first."""
        return (
            session.query(SalesInvoice)
            .order_by(SalesInvoice.created_at.desc())
            .limit(limit)
            .all()
        )
