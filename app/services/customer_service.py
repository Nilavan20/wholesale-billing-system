"""Customer management, pricing rules, and balance calculations mapped to PostgreSQL."""

import uuid
from decimal import Decimal
from typing import List, Optional, Dict, Any, Union
from sqlalchemy import or_, func, text
from sqlalchemy.orm import Session
from app.database.models.customer import Customer, CustomerCategory, CustomerGroup, DeliveryRoute, Area, CustomerPrice
from app.database.models.sales import SalesInvoice, SalesInvoiceItem
from app.database.models.payment import CustomerLedgerEntry
from app.database.models.bottle import CustomerBottleLedger
from app.database.models.product import Product, ProductType
from app.database.connection import get_db_session, execute_scalar
from app.services.audit_service import AuditService
from app.services.auth_service import AuthService
from app.utilities.currency import format_currency


class CustomerService:
    @staticmethod
    def generate_customer_code(session: Session) -> str:
        """Generate next customer display code."""
        count = session.query(func.count(Customer.customer_id)).scalar() or 0
        return f"CUST-{(count + 1):03d}"

    @staticmethod
    def create_customer(
        session: Session,
        name: str,
        phone: str,
        business_name: Optional[str] = None,
        code: Optional[str] = None,
        alt_phone: Optional[str] = None,
        email: Optional[str] = None,
        address: Optional[str] = None,
        area: Optional[str] = None,
        delivery_route_id: Optional[Any] = None,
        category_id: Optional[Any] = None,
        credit_limit_cents: int = 5000000,
        credit_period_days: int = 30,
        opening_balance_cents: int = 0,
        notes: Optional[str] = None,
        user_id: Optional[Any] = None
    ) -> Customer:
        """Create a new customer using PostgreSQL create_customer stored function."""
        # Determine acting user ID
        current_u = AuthService.get_current_user()
        acting_uid = user_id or (current_u.user_id if current_u else None)
        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role = 'owner' LIMIT 1;")

        # Resolve area_id
        area_id = delivery_route_id
        if not area_id and area:
            area_id = execute_scalar("SELECT area_id FROM areas WHERE area_name ILIKE :a LIMIT 1;", {"a": area.strip()})

        # Resolve group_id
        group_id = category_id
        if not group_id:
            group_id = execute_scalar("SELECT group_id FROM customer_groups WHERE group_name = 'New' LIMIT 1;")

        credit_limit = Decimal(credit_limit_cents) / Decimal(100)

        cust_id = session.execute(
            text(
                "SELECT create_customer(:uid, :name, :phone, :address, :area_id, :credit_limit, :group_id, :notes);"
            ),
            {
                "uid": acting_uid,
                "name": name.strip(),
                "phone": phone.strip() if phone else None,
                "address": address.strip() if address else None,
                "area_id": area_id,
                "credit_limit": credit_limit,
                "group_id": group_id,
                "notes": notes.strip() if notes else None
            }
        ).scalar()

        # Handle opening balance if specified
        if opening_balance_cents != 0:
            is_debit = opening_balance_cents > 0
            debit = (Decimal(opening_balance_cents) / Decimal(100)) if is_debit else Decimal("0.00")
            credit = (Decimal(abs(opening_balance_cents)) / Decimal(100)) if not is_debit else Decimal("0.00")

            session.execute(
                text(
                    "SELECT post_ledger(:cid, 'adjustment', 'customer', :cid, :debit, :credit, 'Opening balance', :uid);"
                ),
                {
                    "cid": cust_id,
                    "debit": debit,
                    "credit": credit,
                    "uid": acting_uid
                }
            )

        session.commit()
        customer = session.query(Customer).filter_by(customer_id=cust_id).first()
        return customer

    @staticmethod
    def search_customers(session: Session, query_str: str) -> List[Customer]:
        """Search customers by name, phone, or address."""
        if not query_str or not query_str.strip():
            return session.query(Customer).filter_by(is_active=True).order_by(Customer.customer_name.asc()).limit(50).all()

        q = f"%{query_str.strip()}%"
        return (
            session.query(Customer)
            .filter(Customer.is_active == True)
            .filter(
                or_(
                    Customer.customer_name.ilike(q),
                    Customer.phone.ilike(q),
                    Customer.address.ilike(q)
                )
            )
            .order_by(Customer.customer_name.asc())
            .limit(50)
            .all()
        )

    @staticmethod
    def get_suggested_price(
        session: Session,
        customer_id: Optional[Any],
        product_id: Any,
        packaging_unit_id: Optional[Any] = None
    ) -> int:
        """
        Price suggestion priority:
        1. Agreed custom customer price.
        2. Last sale price charged to this customer for this product type.
        3. Default product type selling price.
        """
        pt = session.query(ProductType).filter_by(type_id=product_id).first()
        if not pt:
            p = session.query(Product).filter_by(product_id=product_id).first()
            if p and p.types:
                pt = p.types[0]
            else:
                return 0

        if customer_id:
            cp = session.query(CustomerPrice).filter_by(customer_id=str(customer_id), product_id=str(pt.type_id)).first()
            if cp:
                return cp.agreed_price_cents

            last_item = (
                session.query(SalesInvoiceItem)
                .join(SalesInvoice, SalesInvoice.sale_id == SalesInvoiceItem.sale_id)
                .filter(SalesInvoice.customer_id == customer_id)
                .filter(SalesInvoice.status.in_(["POSTED", "completed"]))
                .filter(SalesInvoiceItem.type_id == pt.type_id)
                .order_by(SalesInvoice.sale_date.desc(), SalesInvoice.created_at.desc())
                .first()
            )
            if last_item:
                return last_item.unit_price_cents

        return pt.default_selling_price_cents

    @staticmethod
    def set_customer_agreed_price(
        session: Session,
        customer_id: Any,
        product_id: Any,
        price_cents: int,
        packaging_unit_id: Optional[Any] = None,
        notes: Optional[str] = None
    ) -> CustomerPrice:
        """Save or update explicit customer pricing agreement."""
        existing = session.query(CustomerPrice).filter_by(customer_id=str(customer_id), product_id=str(product_id)).first()
        if existing:
            existing.agreed_price_cents = price_cents
            existing.notes = notes
            session.flush()
            return existing
        else:
            cp = CustomerPrice(
                customer_id=str(customer_id),
                product_id=str(product_id),
                packaging_unit_id=str(packaging_unit_id) if packaging_unit_id else None,
                agreed_price_cents=price_cents,
                notes=notes
            )
            session.add(cp)
            session.flush()
            return cp

    @staticmethod
    def delete_customer_agreed_price(session: Session, customer_id: Any, product_id: Any) -> bool:
        """Delete explicit customer agreed price so customer reverts to standard selling price."""
        existing = session.query(CustomerPrice).filter_by(customer_id=str(customer_id), product_id=str(product_id)).first()
        if existing:
            session.delete(existing)
            session.flush()
            return True
        return False

    @staticmethod
    def get_all_customer_prices(session: Session, customer_id: Any) -> List[Dict[str, Any]]:
        """Return list of active products with prices for customer."""
        types = session.query(ProductType).filter_by(is_active=True).order_by(ProductType.code.asc()).all()
        result = []
        for t in types:
            cp = session.query(CustomerPrice).filter_by(customer_id=str(customer_id), product_id=str(t.type_id)).first()
            result.append({
                "product_id": t.type_id,
                "product_code": t.code,
                "product_name": t.name,
                "bottle_size": t.bottle_size,
                "default_price_cents": t.default_selling_price_cents,
                "agreed_price_cents": cp.agreed_price_cents if cp else None,
                "has_custom_price": cp is not None,
                "notes": cp.notes if cp else ""
            })
        return result

    @staticmethod
    def save_customer_prices(session: Session, customer_id: Any, prices_data: List[Dict[str, Any]]) -> None:
        """Batch save or update agreed prices for a customer."""
        for item in prices_data:
            pid = item["product_id"]
            if item.get("has_custom_price") and item.get("agreed_price_cents") is not None:
                CustomerService.set_customer_agreed_price(
                    session=session,
                    customer_id=customer_id,
                    product_id=pid,
                    price_cents=item["agreed_price_cents"],
                    notes=item.get("notes")
                )
            else:
                CustomerService.delete_customer_agreed_price(
                    session=session,
                    customer_id=customer_id,
                    product_id=pid
                )

    @staticmethod
    def get_customer_financial_summary(session: Session, customer_id: Any) -> Dict[str, Any]:
        """
        Calculate auditable customer financial balance and container obligations
        directly from PostgreSQL customers.balance and customer_containers.
        """
        customer = session.query(Customer).filter_by(customer_id=customer_id).first()
        if not customer:
            return {
                "running_balance_cents": 0,
                "current_balance_cents": 0,
                "running_balance_display": "Rs. 0.00",
                "is_debt": False,
                "is_advance": False,
                "advance_cents": 0,
                "status_text": "Customer not found",
                "outstanding_bottles_19l": 0,
                "deposit_balance_cents": 0,
                "deposit_balance_display": "Rs. 0.00"
            }

        running_bal = customer.balance_cents

        # Outstanding returnable containers
        held_cans = session.execute(
            text(
                "SELECT COALESCE(held, 0) FROM customer_containers "
                "JOIN product_types ON product_types.type_id = customer_containers.type_id "
                "WHERE customer_id = :cid AND product_types.is_returnable_container LIMIT 1;"
            ),
            {"cid": customer_id}
        ).scalar()
        if not held_cans:
            from app.database.models.bottle import CustomerBottleLedger
            last_bl = session.query(CustomerBottleLedger).filter_by(customer_id=str(customer_id)).order_by(CustomerBottleLedger.id.desc()).first()
            if last_bl:
                held_cans = last_bl.running_bottle_balance
            else:
                held_cans = 0

        if running_bal > 0:
            status_text = f"Customer owes you {format_currency(running_bal)}"
        elif running_bal < 0:
            status_text = f"You owe customer {format_currency(abs(running_bal))} (Advance)"
        else:
            status_text = "Account settled (Rs. 0.00)"

        return {
            "running_balance_cents": running_bal,
            "current_balance_cents": running_bal,
            "running_balance_display": format_currency(running_bal),
            "is_debt": running_bal > 0,
            "is_advance": running_bal < 0,
            "advance_cents": abs(running_bal) if running_bal < 0 else 0,
            "status_text": status_text,
            "outstanding_bottles_19l": held_cans,
            "deposit_balance_cents": 0,
            "deposit_balance_display": "Rs. 0.00"
        }

    @staticmethod
    def remove_customer(
        session: Any = None,
        customer_id: Optional[Any] = None,
        reason: str = "",
        user_id: Optional[Any] = None
    ) -> Dict[str, Any]:
        """Safely remove or deactivate customer with financial balance checks."""
        if (not isinstance(session, Session)) and customer_id is None:
            customer_id = session
            session = None

        if session is None:
            with get_db_session() as s:
                return CustomerService.remove_customer(session=s, customer_id=customer_id, reason=reason, user_id=user_id)

        customer = session.query(Customer).filter_by(customer_id=customer_id).first()
        if not customer:
            raise ValueError(f"Customer #{customer_id} not found.")

        # Safety Check 1: Financial Balance
        summary = CustomerService.get_customer_financial_summary(session, customer_id)
        if summary["running_balance_cents"] > 0:
            raise ValueError(
                f"Cannot remove customer '{customer.name}'. "
                f"Customer still owes you {summary['running_balance_display']}. "
                f"The outstanding financial account must be settled before removal."
            )

        # Safety Check 2: Reusable Bottles
        if summary["outstanding_bottles_19l"] > 0:
            raise ValueError(
                f"Cannot remove customer '{customer.name}'. "
                f"Customer still holds {summary['outstanding_bottles_19l']} returnable containers. "
                f"All empty containers must be returned or accounted for before removal."
            )

        # Safety Check 3: Historical Transactions Check
        has_sales = session.query(SalesInvoice).filter_by(customer_id=customer_id).count() > 0
        has_ledger = session.query(CustomerLedgerEntry).filter(
            CustomerLedgerEntry.customer_id == customer_id,
            CustomerLedgerEntry.entry_type != "opening_balance"
        ).count() > 0

        if has_sales or has_ledger:
            customer.is_active = False
            session.commit()
            return {
                "action": "DEACTIVATED",
                "message": (
                    f"Customer '{customer.name}' has historical sales and payment records.\n\n"
                    f"To preserve accounting integrity, this customer has been Deactivated (Archived).\n"
                    f"They will no longer appear in New Bill or active customer lists."
                )
            }
        else:
            session.query(CustomerLedgerEntry).filter_by(customer_id=customer_id).delete()
            session.query(CustomerBottleLedger).filter_by(customer_id=customer_id).delete()
            cust_name = customer.name
            session.delete(customer)
            session.commit()
            return {
                "action": "DELETED",
                "message": f"Customer '{cust_name}' had no sales history and has been permanently removed."
            }

    @staticmethod
    def reactivate_customer(
        session: Any = None,
        customer_id: Optional[Any] = None,
        user_id: Optional[Any] = None
    ) -> Customer:
        """Reactivate an archived customer."""
        if (not isinstance(session, Session)) and customer_id is None:
            customer_id = session
            session = None

        if session is None:
            with get_db_session() as s:
                return CustomerService.reactivate_customer(session=s, customer_id=customer_id, user_id=user_id)

        customer = session.query(Customer).filter_by(customer_id=customer_id).first()
        if not customer:
            raise ValueError(f"Customer #{customer_id} not found.")
        customer.is_active = True
        session.commit()
        return customer
