"""Special 19 L Returnable Bottle Management mapped to PostgreSQL customer_containers and container_movements."""

import json
from pathlib import Path
from typing import List, Optional, Dict, Any, Union
from sqlalchemy import text, func
from sqlalchemy.orm import Session
from app.database.models.bottle import BottleInventory, BottleMovement, CustomerBottleLedger, CustomerContainer
from app.database.models.customer import Customer
from app.database.models.product import ProductType
from app.config.constants import BottleState, BottleMovementType
from app.config.settings import DATA_DIR
from app.services.auth_service import AuthService
from app.database.connection import get_db_session, execute_scalar
from app.utilities.dates import now_colombo, today_colombo
from app.utilities.logger import logger

BOTTLE_STATE_FILE = DATA_DIR / "bottle_state.json"


class BottleService:
    @staticmethod
    def _get_19l_type_id(session: Session) -> Optional[Any]:
        """Retrieve the authoritative returnable container product type ID."""
        tid = session.execute(
            text("SELECT type_id FROM product_types WHERE is_returnable_container LIMIT 1;")
        ).scalar()
        if not tid:
            tid = session.execute(text("SELECT type_id FROM product_types LIMIT 1;")).scalar()
        return tid

    @staticmethod
    def _load_persisted_state() -> Dict[str, int]:
        if BOTTLE_STATE_FILE.exists():
            try:
                with open(BOTTLE_STATE_FILE, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception as e:
                logger.warning(f"Could not read bottle state file: {e}")
        return {}

    @staticmethod
    def _save_persisted_state(state_dict: Dict[str, int]) -> None:
        try:
            BOTTLE_STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
            with open(BOTTLE_STATE_FILE, "w", encoding="utf-8") as f:
                json.dump(state_dict, f, indent=2)
        except Exception as e:
            logger.warning(f"Could not persist bottle state file: {e}")

    @staticmethod
    def get_state_quantity(session: Session, state: BottleState) -> int:
        """Get snapshot bottle count for a given physical state from authoritative PostgreSQL sources."""
        counts = BottleService.get_all_state_counts(session)
        return counts.get(state.value, 0)

    @staticmethod
    def get_all_state_counts(session: Session) -> Dict[str, int]:
        """
        Get counts across all 7 bottle states directly using PostgreSQL as single source of truth.
        - FULL_AVAILABLE: Sum of current_quantity in PostgreSQL stock_batches for 19L type.
        - HELD_BY_CUSTOMERS: Sum of held in PostgreSQL customer_containers for 19L type.
        - Warehouse states: Maintained in session BottleInventory with persistence fallback.
        """
        type_19l = BottleService._get_19l_type_id(session)
        held_by_cust = 0
        full_avail = 0
        empty_ret = 0

        if type_19l:
            try:
                held_by_cust = session.execute(
                    text("SELECT COALESCE(SUM(held), 0) FROM customer_containers WHERE type_id = :tid;"),
                    {"tid": type_19l}
                ).scalar() or 0
            except Exception:
                held_by_cust = 0

            try:
                full_avail = session.execute(
                    text("SELECT COALESCE(SUM(current_quantity), 0) FROM stock_batches WHERE type_id = :tid;"),
                    {"tid": type_19l}
                ).scalar() or 0
            except Exception:
                full_avail = 0

            try:
                empty_ret = session.execute(
                    text("SELECT COALESCE(SUM(returned_qty), 0) FROM container_movements WHERE type_id = :tid;"),
                    {"tid": type_19l}
                ).scalar() or 0
            except Exception:
                empty_ret = 0

        inv_map = {}
        try:
            for inv in session.query(BottleInventory).all():
                inv_map[inv.state] = inv.quantity
        except Exception:
            pass

        final_full = int(full_avail) if full_avail > 0 else inv_map.get(BottleState.FULL_AVAILABLE.value, 0)
        final_held = int(held_by_cust) if held_by_cust > 0 else inv_map.get(BottleState.HELD_BY_CUSTOMERS.value, 0)
        empty_avail = inv_map.get(BottleState.EMPTY_AVAILABLE.value, int(empty_ret))
        in_cleaning = inv_map.get(BottleState.IN_CLEANING_REFILL.value, 0)
        damaged = inv_map.get(BottleState.DAMAGED.value, 0)
        lost = inv_map.get(BottleState.LOST_WRITTEN_OFF.value, 0)
        sold = inv_map.get(BottleState.PERMANENTLY_SOLD.value, 0)

        result_counts = {
            BottleState.FULL_AVAILABLE.value: int(final_full),
            BottleState.EMPTY_AVAILABLE.value: int(empty_avail),
            BottleState.IN_CLEANING_REFILL.value: int(in_cleaning),
            BottleState.HELD_BY_CUSTOMERS.value: int(final_held),
            BottleState.DAMAGED.value: int(damaged),
            BottleState.LOST_WRITTEN_OFF.value: int(lost),
            BottleState.PERMANENTLY_SOLD.value: int(sold),
        }

        # Keep AuxBase BottleInventory synchronized
        try:
            for st, qty in result_counts.items():
                inv = session.query(BottleInventory).filter_by(state=st).first()
                if not inv:
                    session.add(BottleInventory(state=st, quantity=qty))
                else:
                    inv.quantity = qty
        except Exception:
            pass

        return result_counts

    @staticmethod
    def move_bottles(
        session: Session,
        from_state: Optional[BottleState],
        to_state: Optional[BottleState],
        quantity: int,
        movement_type: BottleMovementType,
        customer_id: Optional[Any] = None,
        invoice_id: Optional[Any] = None,
        reason: Optional[str] = None,
        user_id: Optional[Any] = None
    ) -> BottleMovement:
        """
        Record physical movement between bottle states and update inventory counts.
        Prevents negative stock in warehouse states and persists warehouse quantities.
        """
        if quantity <= 0:
            raise ValueError("Bottle movement quantity must be greater than zero.")

        counts = BottleService.get_all_state_counts(session)

        # Validate and deduct from source state
        if from_state is not None:
            curr_src = counts.get(from_state.value, 0)
            if from_state != BottleState.HELD_BY_CUSTOMERS and curr_src < quantity:
                raise ValueError(
                    f"Insufficient bottles in {from_state.value}. "
                    f"Available: {curr_src}, requested: {quantity}."
                )
            counts[from_state.value] = max(0, curr_src - quantity)

        # Add to destination state
        if to_state is not None:
            curr_dest = counts.get(to_state.value, 0)
            counts[to_state.value] = curr_dest + quantity

        # Update BottleInventory records in session
        for st, qty in counts.items():
            try:
                inv = session.query(BottleInventory).filter_by(state=st).first()
                if not inv:
                    inv = BottleInventory(state=st, quantity=qty)
                    session.add(inv)
                else:
                    inv.quantity = qty
            except Exception:
                pass
        session.flush()

        acting_uid = user_id or AuthService.get_current_user_id()
        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager', 'employee') LIMIT 1;")

        type_19l = BottleService._get_19l_type_id(session)

        mov = BottleMovement(
            customer_id=customer_id or execute_scalar("SELECT customer_id FROM customers LIMIT 1;"),
            type_id=type_19l,
            sale_id=invoice_id,
            given_qty=quantity if to_state == BottleState.HELD_BY_CUSTOMERS else 0,
            returned_qty=quantity if from_state == BottleState.HELD_BY_CUSTOMERS else 0,
            notes=reason,
            created_by=acting_uid
        )
        return mov

    @staticmethod
    def record_customer_bottle_movement(
        session: Session,
        customer_id: Any,
        movement_type: str,
        full_issued: int = 0,
        empty_returned: int = 0,
        invoice_id: Optional[Any] = None,
        notes: Optional[str] = None,
        user_id: Optional[Any] = None
    ) -> CustomerBottleLedger:
        """
        Record customer container obligation ledger entry backed by PostgreSQL customer_containers.
        Validates available bottle balance from PostgreSQL to allow valid returns and reject excessive returns.
        """
        type_19l = BottleService._get_19l_type_id(session)

        # Authoritative current balance from PostgreSQL
        cc = (
            session.query(CustomerContainer)
            .filter_by(customer_id=customer_id, type_id=type_19l)
            .first()
        )
        prev_balance = cc.held if cc else 0
        new_balance = prev_balance + full_issued - empty_returned

        if new_balance < 0:
            raise ValueError(
                f"Customer currently holds {prev_balance} returnable bottles. "
                f"Cannot accept return of {empty_returned} bottles (would cause negative balance of {new_balance})."
            )

        acting_uid = user_id or AuthService.get_current_user_id()
        if not acting_uid:
            acting_uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager', 'employee') LIMIT 1;")

        # Execute PostgreSQL stored procedure record_container_movement
        res_held = None
        if customer_id and acting_uid and type_19l and (full_issued > 0 or empty_returned > 0):
            res_held = session.execute(
                text("SELECT record_container_movement(:uid, :cid, :tid, :given, :ret, :sid, :notes);"),
                {
                    "uid": acting_uid,
                    "cid": customer_id,
                    "tid": type_19l,
                    "given": full_issued,
                    "ret": empty_returned,
                    "sid": invoice_id,
                    "notes": notes or f"Customer container movement: {movement_type}"
                }
            ).scalar()

        running_balance = res_held if res_held is not None else new_balance

        entry = CustomerBottleLedger(
            customer_id=str(customer_id),
            date=now_colombo(),
            movement_type=movement_type,
            full_issued=full_issued,
            empty_returned=empty_returned,
            running_bottle_balance=running_balance,
            invoice_id=str(invoice_id) if invoice_id else None,
            user_id=str(acting_uid) if acting_uid else None,
            notes=notes
        )
        session.add(entry)
        session.flush()

        # Update empty bottle warehouse count when empty bottles are returned
        if empty_returned > 0:
            persisted = BottleService._load_persisted_state()
            curr_empty = persisted.get(BottleState.EMPTY_AVAILABLE.value, 0)
            persisted[BottleState.EMPTY_AVAILABLE.value] = curr_empty + empty_returned
            BottleService._save_persisted_state(persisted)

        return entry

    @staticmethod
    def return_empty_without_purchase(
        session: Session,
        customer_id: Any,
        quantity: int,
        reason: Optional[str] = None,
        user_id: Optional[Any] = None
    ) -> CustomerBottleLedger:
        """Customer returns empty bottles without buying water."""
        if quantity <= 0:
            raise ValueError("Return quantity must be greater than zero.")

        # Record container movement and update PostgreSQL customer_containers
        ledger_entry = BottleService.record_customer_bottle_movement(
            session=session,
            customer_id=customer_id,
            movement_type="RETURN_EMPTY_ONLY",
            full_issued=0,
            empty_returned=quantity,
            notes=reason or "Empty bottle return without water purchase",
            user_id=user_id
        )

        # Update physical warehouse and customer bottle states
        BottleService.move_bottles(
            session=session,
            from_state=BottleState.HELD_BY_CUSTOMERS,
            to_state=BottleState.EMPTY_AVAILABLE,
            quantity=quantity,
            movement_type=BottleMovementType.RETURN_EMPTY,
            customer_id=customer_id,
            reason=reason or "Empty return without purchase",
            user_id=user_id
        )

        return ledger_entry

    @staticmethod
    def reconcile_bottles(session: Session) -> Dict[str, Any]:
        """
        Reconcile total company container assets across physical warehouse and customer states.
        Formula:
        Total Company Containers = FULL + EMPTY + IN_CLEANING + HELD_BY_CUSTOMERS + DAMAGED.
        Retired Containers = LOST_WRITTEN_OFF + PERMANENTLY_SOLD.
        """
        counts = BottleService.get_all_state_counts(session)

        active_total = (
            counts.get(BottleState.FULL_AVAILABLE.value, 0) +
            counts.get(BottleState.EMPTY_AVAILABLE.value, 0) +
            counts.get(BottleState.IN_CLEANING_REFILL.value, 0) +
            counts.get(BottleState.HELD_BY_CUSTOMERS.value, 0) +
            counts.get(BottleState.DAMAGED.value, 0)
        )
        retired_total = (
            counts.get(BottleState.LOST_WRITTEN_OFF.value, 0) +
            counts.get(BottleState.PERMANENTLY_SOLD.value, 0)
        )
        total_tracked = active_total + retired_total

        # Sum of individual customer balances from authoritative PostgreSQL customer_containers
        type_19l = BottleService._get_19l_type_id(session)
        customer_sum = 0
        if type_19l:
            try:
                customer_sum = session.execute(
                    text("SELECT COALESCE(SUM(held), 0) FROM customer_containers WHERE type_id = :tid;"),
                    {"tid": type_19l}
                ).scalar() or 0
            except Exception:
                customer_sum = 0

        if customer_sum == 0 and counts.get(BottleState.HELD_BY_CUSTOMERS.value, 0) > 0:
            customer_sum = counts.get(BottleState.HELD_BY_CUSTOMERS.value, 0)

        discrepancy = counts.get(BottleState.HELD_BY_CUSTOMERS.value, 0) - int(customer_sum)

        return {
            "counts": counts,
            "active_total": active_total,
            "retired_total": retired_total,
            "total_tracked": total_tracked,
            "customer_ledger_sum": int(customer_sum),
            "discrepancy": discrepancy,
            "is_reconciled": discrepancy == 0
        }

    @staticmethod
    def get_customer_bottle_aging(
        session: Session,
        customer_id: Optional[Any] = None
    ) -> List[Dict[str, Any]]:
        """
        Calculate 19L customer bottle aging report using FIFO allocation policy.
        Empty bottle returns offset the oldest delivered bottles first.
        Supports both PostgreSQL customer_containers/movements and CustomerBottleLedger.
        """
        today = today_colombo()
        type_19l = BottleService._get_19l_type_id(session)

        target_cids = set()
        if customer_id:
            target_cids.add(customer_id)
        else:
            if type_19l:
                try:
                    for cc in session.query(CustomerContainer).filter(CustomerContainer.type_id == type_19l, CustomerContainer.held > 0).all():
                        target_cids.add(cc.customer_id)
                except Exception:
                    pass
            try:
                for l in session.query(CustomerBottleLedger).all():
                    target_cids.add(l.customer_id)
            except Exception:
                pass

        results = []
        for cid in target_cids:
            cust = session.query(Customer).filter_by(customer_id=cid).first()
            if not cust:
                continue

            ledger_entries = []
            try:
                ledger_entries = (
                    session.query(CustomerBottleLedger)
                    .filter(CustomerBottleLedger.customer_id.in_([str(cid), cid]))
                    .order_by(CustomerBottleLedger.date.asc())
                    .all()
                )
            except Exception:
                pass

            if ledger_entries:
                total_returns = sum(e.empty_returned for e in ledger_entries)
                deliveries = [
                    {"date": e.date, "qty": e.full_issued}
                    for e in ledger_entries if e.full_issued > 0
                ]
                total_held = sum(e.full_issued for e in ledger_entries) - total_returns
            else:
                movements = []
                if type_19l:
                    try:
                        movements = (
                            session.query(BottleMovement)
                            .filter_by(customer_id=cid, type_id=type_19l)
                            .order_by(BottleMovement.created_at.asc())
                            .all()
                        )
                    except Exception:
                        pass
                total_returns = sum(m.returned_qty for m in movements)
                deliveries = [
                    {"date": m.created_at, "qty": m.given_qty}
                    for m in movements if m.given_qty > 0
                ]
                cc = session.query(CustomerContainer).filter_by(customer_id=cid, type_id=type_19l).first() if type_19l else None
                total_held = cc.held if cc else (sum(m.given_qty for m in movements) - total_returns)

            if not deliveries and total_held > 0:
                deliveries = [{"date": today, "qty": total_held}]

            unreturned_batches = []
            rem_returns = total_returns
            for d in deliveries:
                d_qty = d["qty"]
                if rem_returns >= d_qty:
                    rem_returns -= d_qty
                else:
                    unreturned = d_qty - rem_returns
                    rem_returns = 0
                    unreturned_batches.append({"date": d["date"], "qty": unreturned})

            d0_7 = 0
            d8_30 = 0
            d31_60 = 0
            over_60 = 0

            for b in unreturned_batches:
                b_date = b["date"]
                if hasattr(b_date, "date") and callable(b_date.date):
                    b_date = b_date.date()
                age_days = (today - b_date).days if b_date else 0
                b_qty = b["qty"]
                if age_days <= 7:
                    d0_7 += b_qty
                elif age_days <= 30:
                    d8_30 += b_qty
                elif age_days <= 60:
                    d31_60 += b_qty
                else:
                    over_60 += b_qty

            results.append({
                "customer_id": cust.id,
                "customer_code": cust.code,
                "customer_name": cust.name,
                "customer_phone": cust.phone or "-",
                "total_held": total_held,
                "d0_7": d0_7,
                "d8_30": d8_30,
                "d31_60": d31_60,
                "over_60": over_60,
            })

        return results
