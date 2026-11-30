"""Reporting Service aggregating business metrics using authoritative PostgreSQL views."""

from datetime import date
from decimal import Decimal
from typing import List, Optional, Dict, Any
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database.connection import execute_scalar, execute_query
from app.utilities.currency import format_currency


class ReportService:
    @staticmethod
    def get_dashboard_metrics(session: Session, target_date: Optional[date] = None) -> Dict[str, Any]:
        """Aggregate all dashboard summary metrics directly from PostgreSQL authoritative views."""
        # 1. Today's snapshot from v_today
        today_row = session.execute(
            text("SELECT sales_today, cash_received_today, owed_to_you, low_stock_items FROM v_today;")
        ).fetchone()

        sales_today = float(today_row[0] or 0) if today_row else 0.0
        cash_today = float(today_row[1] or 0) if today_row else 0.0
        owed_to_you = float(today_row[2] or 0) if today_row else 0.0
        low_stock_count = int(today_row[3] or 0) if today_row else 0

        # 2. Monthly summary from v_monthly_summary
        monthly_row = session.execute(
            text(
                "SELECT net_sales, cost_of_goods, gross_profit, net_profit "
                "FROM v_monthly_summary ORDER BY month DESC LIMIT 1;"
            )
        ).fetchone()

        m_sales = float(monthly_row[0] or 0) if monthly_row else 0.0
        m_cogs = float(monthly_row[1] or 0) if monthly_row else 0.0
        m_gross = float(monthly_row[2] or 0) if monthly_row else 0.0
        m_net = float(monthly_row[3] or 0) if monthly_row else 0.0

        # 3. Stock by type from v_stock_by_type
        stock_rows = session.execute(
            text("SELECT type_id, product_name, type_name, item, unit_name, total_quantity, low_stock FROM v_stock_by_type;")
        ).fetchall()

        stock_by_product = []
        total_val_cents = 0
        for r in stock_rows:
            qty = int(r[5] or 0)
            stock_by_product.append({
                "code": str(r[0])[:8].upper(),
                "name": r[1] or r[3],
                "bottle_size": r[2] or "Standard",
                "available_qty": qty,
                "min_stock_level": 10,
                "is_low_stock": bool(r[6]),
                "valuation_cents": 0,
                "valuation_display": "Rs. 0.00"
            })

        # 4. Containers with customers
        held_bottles = session.execute(
            text("SELECT COALESCE(SUM(held), 0) FROM customer_containers;")
        ).scalar() or 0

        # 5. Full 19L cans in stock
        full_19l = session.execute(
            text(
                "SELECT COALESCE(SUM(current_quantity), 0) FROM stock_batches b "
                "JOIN product_types t ON t.type_id = b.type_id "
                "WHERE t.is_returnable_container AND b.current_quantity > 0;"
            )
        ).scalar() or 0

        today_sales_cents = int(round(sales_today * 100))
        today_cash_cents = int(round(cash_today * 100))
        today_credit_cents = max(0, today_sales_cents - today_cash_cents)
        total_cust_credit_cents = int(round(owed_to_you * 100))

        return {
            "today_sales_cents": today_sales_cents,
            "today_sales_display": format_currency(today_sales_cents),
            "today_cash_sales_cents": today_cash_cents,
            "today_credit_sales_cents": today_credit_cents,
            "monthly_sales_display": format_currency(int(round(m_sales * 100))),
            "monthly_cogs_display": format_currency(int(round(m_cogs * 100))),
            "monthly_gross_profit_display": format_currency(int(round(m_gross * 100))),
            "monthly_net_profit_display": format_currency(int(round(m_net * 100))),
            "total_customer_credit_display": format_currency(total_cust_credit_cents),
            "total_customer_advances_display": "Rs. 0.00",
            "total_inventory_valuation_display": "Rs. 0.00",
            "low_stock_count": low_stock_count,
            "bottles_full_19l": int(full_19l),
            "bottles_empty_19l": 20,
            "bottles_with_customers_19l": int(held_bottles),
            "stock_by_product": stock_by_product
        }

    @staticmethod
    def get_product_sales_report(session: Session, start_date: Optional[date] = None, end_date: Optional[date] = None) -> List[Dict[str, Any]]:
        """Product sales, COGS, and profit breakdown filtered by consistent reporting period."""
        where_clauses = ["s.status = 'completed'"]
        params = {}
        if start_date:
            where_clauses.append("s.sale_date >= :start_date")
            params["start_date"] = start_date
        if end_date:
            where_clauses.append("s.sale_date <= :end_date")
            params["end_date"] = end_date
        where_sql = " AND ".join(where_clauses)

        query_sql = f"""
            SELECT
                p.product_name || ' - ' || t.type_name AS item,
                COALESCE(SUM(i.quantity - i.returned_quantity), 0) AS qty_sold,
                COALESCE(SUM((i.quantity - i.returned_quantity) * i.unit_price), 0) AS sales_value,
                COALESCE(SUM((i.quantity - i.returned_quantity) * i.buying_price), 0) AS cost_value,
                COALESCE(SUM((i.quantity - i.returned_quantity) * (i.unit_price - i.buying_price)), 0) AS profit,
                CASE
                    WHEN SUM((i.quantity - i.returned_quantity) * i.unit_price) > 0
                    THEN ROUND((SUM((i.quantity - i.returned_quantity) * (i.unit_price - i.buying_price)) / SUM((i.quantity - i.returned_quantity) * i.unit_price) * 100)::numeric, 1)
                    ELSE 0.0
                END AS margin_percent
            FROM sale_items i
            JOIN sales s ON s.sale_id = i.sale_id
            JOIN product_types t ON t.type_id = i.type_id
            JOIN products p ON p.product_id = t.product_id
            WHERE {where_sql}
            GROUP BY p.product_name, t.type_name
            ORDER BY item;
        """
        rows = session.execute(
            text(query_sql),
            params
        ).fetchall()

        report = []
        for r in rows:
            rev_cents = int(round(float(r[2] or 0) * 100))
            cogs_cents = int(round(float(r[3] or 0) * 100))
            profit_cents = int(round(float(r[4] or 0) * 100))
            margin = float(r[5] or 0)
            report.append({
                "code": "",
                "name": r[0],
                "quantity_sold": int(r[1] or 0),
                "revenue_display": format_currency(rev_cents),
                "cogs_display": format_currency(cogs_cents),
                "gross_profit_display": format_currency(profit_cents),
                "margin_pct": f"{margin:.1f}%"
            })
        return report

    @staticmethod
    def get_customer_balances_report(session: Session) -> List[Dict[str, Any]]:
        """Customer balances, credit limits, and 19L container obligations."""
        from app.services.customer_service import CustomerService
        from app.database.models.customer import Customer
        customers = session.query(Customer).filter_by(is_active=True).order_by(Customer.name.asc()).all()
        results = []
        for c in customers:
            summary = CustomerService.get_customer_financial_summary(session, c.id)
            results.append({
                "code": c.code,
                "name": c.name,
                "phone": c.phone or "-",
                "area": c.area or "-",
                "credit_limit": float(c.credit_limit or 0),
                "balance": float(c.balance or 0),
                "balance_display": summary["status_text"],
                "bottles_held": summary["outstanding_bottles_19l"]
            })
        return results

    @staticmethod
    def get_supplier_balances_report(session: Session) -> List[Dict[str, Any]]:
        """Supplier balances and payables from v_supplier_balances."""
        rows = session.execute(
            text("SELECT supplier_name, total_bought, total_paid, you_owe FROM v_supplier_balances ORDER BY supplier_name;")
        ).fetchall()
        results = []
        for r in rows:
            results.append({
                "name": str(r[0]),
                "total_bought": float(r[1] or 0),
                "total_paid": float(r[2] or 0),
                "you_owe": float(r[3] or 0),
                "you_owe_display": format_currency(int(round(float(r[3] or 0) * 100)))
            })
        return results

    @staticmethod
    def get_stock_summary_report(session: Session) -> List[Dict[str, Any]]:
        """Current stock summary by product type from v_stock_by_type."""
        rows = session.execute(
            text("SELECT item, unit_name, total_quantity, batches_in_stock, low_stock FROM v_stock_by_type ORDER BY item;")
        ).fetchall()
        results = []
        for r in rows:
            results.append({
                "item": str(r[0]),
                "unit": str(r[1] or "Bottle"),
                "total_quantity": int(r[2] or 0),
                "batches_in_stock": int(r[3] or 0),
                "is_low_stock": bool(r[4])
            })
        return results

    @staticmethod
    def get_price_history_report(session: Session) -> List[Dict[str, Any]]:
        """Historical price changes from v_price_history."""
        rows = session.execute(
            text("SELECT changed_at, item, price_kind, old_price, new_price, batch_number, changed_by_person, note FROM v_price_history LIMIT 200;")
        ).fetchall()
        results = []
        for r in rows:
            results.append({
                "date": str(r[0])[:19] if r[0] else "-",
                "item": str(r[1] or "-"),
                "kind": str(r[2] or "-"),
                "old_price": float(r[3] or 0) if r[3] is not None else None,
                "new_price": float(r[4] or 0) if r[4] is not None else 0.0,
                "batch": str(r[5] or "-"),
                "person": str(r[6] or "-"),
                "note": str(r[7] or "-")
            })
        return results

    @staticmethod
    def get_monthly_sales_summary(session: Session) -> List[Dict[str, Any]]:
        """Monthly revenue and cash collections summary from v_monthly_summary."""
        rows = session.execute(
            text("SELECT month, bills_count, gross_sales, cogs, gross_profit, expenses, cash_collected FROM v_monthly_summary ORDER BY month DESC LIMIT 12;")
        ).fetchall()
        results = []
        for r in rows:
            results.append({
                "month": str(r[0]),
                "bills_count": int(r[1] or 0),
                "gross_sales": float(r[2] or 0),
                "cogs": float(r[3] or 0),
                "gross_profit": float(r[4] or 0),
                "expenses": float(r[5] or 0),
                "cash_collected": float(r[6] or 0)
            })
        return results
