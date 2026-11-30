"""Expense management service mapped to PostgreSQL."""

from decimal import Decimal
from typing import List, Optional, Dict, Any, Union
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database.connection import get_db_session, execute_scalar
from app.database.models.operations import Expense, ExpenseCategory
from app.services.auth_service import AuthService
from app.utilities.dates import now_colombo, today_colombo
from app.utilities.currency import to_cents


class ExpenseService:
    @staticmethod
    def record_expense(
        session: Session,
        category_id: Any,
        description: str,
        amount_cents: int,
        payment_method: str = "CASH",
        payee: Optional[str] = None,
        reference_no: Optional[str] = None,
        is_paid: bool = True,
        notes: Optional[str] = None,
        user_id: Optional[Any] = None
    ) -> Expense:
        """Record business expense using PostgreSQL record_expense() stored function."""
        if amount_cents <= 0:
            raise ValueError("Expense amount must be greater than zero.")
        if not description or not description.strip():
            raise ValueError("Description is required.")

        acting_uid = user_id or AuthService.get_current_user_id()
        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")

        # Resolve category UUID if integer or string passed
        cat_uuid = None
        try:
            import uuid
            cat_uuid = uuid.UUID(str(category_id))
        except (ValueError, AttributeError):
            pass

        if not cat_uuid:
            cat_uuid = session.execute(
                text("SELECT expense_category_id FROM expense_categories WHERE is_active = true LIMIT 1;")
            ).scalar()
            if not cat_uuid:
                cat_uuid = session.execute(
                    text("INSERT INTO expense_categories (expense_category_name, is_active) VALUES ('General Operations', true) RETURNING expense_category_id;")
                ).scalar()

        amount = Decimal(amount_cents) / Decimal(100)

        # Build consolidated notes string preserving description, payee, reference, and method
        notes_parts = [description.strip()]
        if payee and payee.strip():
            notes_parts.append(f"Payee: {payee.strip()}")
        if reference_no and reference_no.strip():
            notes_parts.append(f"Ref: {reference_no.strip()}")
        if payment_method and payment_method.strip():
            notes_parts.append(f"Method: {payment_method.strip().upper()}")
        if notes and notes.strip() and notes.strip() != description.strip():
            notes_parts.append(notes.strip())

        exp_notes = " | ".join(notes_parts)

        expense_id = session.execute(
            text("SELECT record_expense(:uid, :cid, :amt, CURRENT_DATE, :notes);"),
            {
                "uid": acting_uid,
                "cid": cat_uuid,
                "amt": amount,
                "notes": exp_notes
            }
        ).scalar()
        session.commit()

        expense = session.query(Expense).filter_by(expense_id=expense_id).first()
        return expense

    @staticmethod
    def delete_expense(expense_id: Any, session: Optional[Session] = None) -> bool:
        """Delete an expense record."""
        if session is None:
            with get_db_session() as s:
                return ExpenseService.delete_expense(expense_id=expense_id, session=s)
        exp = session.query(Expense).filter_by(id=expense_id).first()
        if exp:
            session.delete(exp)
            session.commit()
            return True
        return False
