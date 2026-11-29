"""Payment processing service for Customers and Suppliers mapped to PostgreSQL."""

import uuid
from decimal import Decimal
from typing import Optional, Dict, Any, Union
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database.models.customer import Customer
from app.database.models.supplier import Supplier
from app.database.models.payment import CustomerPayment, CustomerLedgerEntry, SupplierPayment, PaymentMethod
from app.services.auth_service import AuthService
from app.services.audit_service import AuditService
from app.database.connection import get_db_session, execute_scalar
from app.utilities.dates import now_colombo, today_colombo
from app.utilities.currency import format_currency


class PaymentService:
    @staticmethod
    def generate_payment_number(session: Session, prefix: str = "RCP-") -> str:
        """Payment IDs are UUIDs; returns prefix with timestamp for display."""
        date_str = now_colombo().strftime("%Y%m")
        return f"{prefix}{date_str}"

    @staticmethod
    def record_customer_payment(
        session: Session,
        customer_id: Any,
        amount_cents: int,
        payment_method: str = "CASH",
        reference_no: Optional[str] = None,
        notes: Optional[str] = None,
        specific_invoice_allocations: Optional[Dict[Any, int]] = None,
        user_id: Optional[Any] = None
    ) -> CustomerPayment:
        """
        Record a customer payment using PostgreSQL receive_payment() stored function.
        Updates customer balance and posts to customer_ledger automatically.
        """
        if amount_cents <= 0:
            raise ValueError("Payment amount must be greater than zero.")

        acting_uid = user_id or AuthService.get_current_user_id()
        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager', 'employee') LIMIT 1;")

        # Resolve method ID
        method_id = session.execute(
            text("SELECT method_id FROM payment_methods WHERE method_name ILIKE :m LIMIT 1;"),
            {"m": (payment_method or "Cash").strip()}
        ).scalar()

        # Determine invoice allocations
        from app.database.models.sales import SalesInvoice
        remaining_to_allocate = amount_cents
        allocations_made = {}

        if specific_invoice_allocations is not None:
            allocations_made = specific_invoice_allocations
            for sid, alloc_cents in specific_invoice_allocations.items():
                if alloc_cents > 0:
                    alloc_dec = Decimal(alloc_cents) / Decimal(100)
                    session.execute(
                        text("UPDATE sales SET amount_paid = amount_paid + :alloc WHERE sale_id = :sid;"),
                        {"alloc": alloc_dec, "sid": sid}
                    )
                    remaining_to_allocate -= alloc_cents
        else:
            # FIFO allocation across open completed sales for this customer
            open_sales = session.query(SalesInvoice).filter(
                SalesInvoice.customer_id == customer_id,
                SalesInvoice._status == "completed",
                SalesInvoice.amount_paid < SalesInvoice.total
            ).order_by(SalesInvoice.sale_date.asc(), SalesInvoice.created_at.asc()).all()

            for s in open_sales:
                if remaining_to_allocate <= 0:
                    break
                due = s.due_cents
                if due <= 0:
                    continue
                alloc_cents = min(remaining_to_allocate, due)
                alloc_dec = Decimal(alloc_cents) / Decimal(100)
                s.amount_paid = (s.amount_paid or Decimal(0)) + alloc_dec
                allocations_made[s.id] = alloc_cents
                remaining_to_allocate -= alloc_cents

        unallocated_cents = max(0, remaining_to_allocate)
        amount = Decimal(amount_cents) / Decimal(100)
        pay_notes = notes or reference_no or "Customer payment received"

        # Check if single specific invoice was targeted
        target_sale_id = None
        if specific_invoice_allocations and len(specific_invoice_allocations) == 1:
            target_sale_id = list(specific_invoice_allocations.keys())[0]

        payment_id = session.execute(
            text("SELECT receive_payment(:uid, :cid, :amt, :mid, NULL, :notes);"),
            {
                "uid": acting_uid,
                "cid": customer_id,
                "amt": amount,
                "mid": method_id,
                "notes": pay_notes
            }
        ).scalar()

        if target_sale_id:
            session.execute(
                text("UPDATE payments SET sale_id = :sid WHERE payment_id = :pid;"),
                {"sid": target_sale_id, "pid": payment_id}
            )

        session.commit()

        payment = session.query(CustomerPayment).filter_by(payment_id=payment_id).first()
        if payment:
            payment.unallocated_amount_cents = unallocated_cents
        return payment

    @staticmethod
    def record_supplier_payment(
        session: Session,
        supplier_id: Any,
        amount_cents: int,
        payment_method: str = "CASH",
        reference_no: Optional[str] = None,
        notes: Optional[str] = None,
        user_id: Optional[Any] = None
    ) -> SupplierPayment:
        """Record supplier payment using PostgreSQL pay_supplier() stored function."""
        if amount_cents <= 0:
            raise ValueError("Payment amount must be greater than zero.")

        acting_uid = user_id or AuthService.get_current_user_id()
        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")

        method_id = session.execute(
            text("SELECT method_id FROM payment_methods WHERE method_name ILIKE :m LIMIT 1;"),
            {"m": (payment_method or "Cash").strip()}
        ).scalar()

        amount = Decimal(amount_cents) / Decimal(100)
        pay_notes = notes or reference_no or "Supplier payment"

        payment_id = session.execute(
            text("SELECT pay_supplier(:uid, :sid, :amt, :mid, CURRENT_DATE, :notes);"),
            {
                "uid": acting_uid,
                "sid": supplier_id,
                "amt": amount,
                "mid": method_id,
                "notes": pay_notes
            }
        ).scalar()
        session.commit()

        payment = session.query(SupplierPayment).filter_by(supplier_payment_id=payment_id).first()
        return payment
