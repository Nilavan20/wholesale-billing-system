"""Excel import and export service using openpyxl."""

from pathlib import Path
from typing import List, Dict, Any, Optional
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from sqlalchemy.orm import Session
from app.config.settings import EXPORTS_DIR
from app.database.models.product import Product
from app.database.models.customer import Customer
from app.database.models.sales import SalesInvoice
from app.database.models.inventory import InventoryBatch
from app.services.inventory_service import InventoryService
from app.services.customer_service import CustomerService
from app.utilities.currency import from_cents, to_cents
from app.utilities.dates import now_colombo, format_date


class ExportService:
    @staticmethod
    def export_products_to_excel(session: Session, file_path: Optional[Path] = None) -> Path:
        """Export all products with current stock to an Excel spreadsheet."""
        target = file_path or (EXPORTS_DIR / f"Products_Export_{now_colombo().strftime('%Y%m%d_%H%M%S')}.xlsx")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Products"

        headers = ["Code", "Name", "Category", "Size", "UOM", "Selling Price (Rs.)", "Min Stock", "Available Stock", "Returnable"]
        ws.append(headers)

        header_fill = PatternFill(start_color="1F497D", end_color="1F497D", fill_type="solid")
        header_font = Font(name="Segoe UI", size=11, bold=True, color="FFFFFF")

        for col_num in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_num)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center", vertical="center")

        products = session.query(Product).order_by(Product.code.asc()).all()
        for p in products:
            stock = InventoryService.get_available_stock(session, p.id)
            ws.append([
                p.code,
                p.name,
                p.category.name if p.category else "",
                p.bottle_size,
                p.uom,
                float(from_cents(p.default_selling_price_cents)),
                p.min_stock_level,
                stock,
                "Yes" if p.is_returnable else "No"
            ])

        # Auto-fit column widths
        for col in ws.columns:
            max_len = max(len(str(cell.value or "")) for cell in col)
            ws.column_dimensions[col[0].column_letter].width = max(max_len + 4, 12)

        wb.save(target)
        return target

    @staticmethod
    def _apply_table_styling(ws, headers: List[str]):
        """Helper to apply professional header styling and auto-fit column widths."""
        header_fill = PatternFill(start_color="0284C7", end_color="0284C7", fill_type="solid")
        header_font = Font(name="Segoe UI", size=11, bold=True, color="FFFFFF")
        for col_num in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_num)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center", vertical="center")
        for col in ws.columns:
            max_len = max(len(str(cell.value or "")) for cell in col)
            ws.column_dimensions[col[0].column_letter].width = max(max_len + 4, 14)

    @staticmethod
    def export_product_sales_to_excel(session: Session, file_path: Optional[Path] = None) -> Path:
        """Export product sales, COGS, and profit report to Excel."""
        from app.services.report_service import ReportService
        target = file_path or (EXPORTS_DIR / f"Product_Sales_Report_{now_colombo().strftime('%Y%m%d_%H%M%S')}.xlsx")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Product Sales & Profit"

        headers = ["Product Name", "Bottles Sold", "Revenue (Rs.)", "Cost of Goods Sold (Rs.)", "Gross Profit (Rs.)", "Profit Margin"]
        ws.append(headers)

        sales_data = ReportService.get_product_sales_report(session)
        for s in sales_data:
            ws.append([
                s.get("name", "-"),
                s.get("quantity_sold", 0),
                s.get("revenue_display", "Rs. 0.00"),
                s.get("cogs_display", "Rs. 0.00"),
                s.get("gross_profit_display", "Rs. 0.00"),
                s.get("margin_pct", "0.0%")
            ])

        ExportService._apply_table_styling(ws, headers)
        wb.save(target)
        return target

    @staticmethod
    def export_pl_to_excel(session: Session, file_path: Optional[Path] = None) -> Path:
        """Export Profit & Loss Statement report to Excel."""
        from app.services.accounting_service import AccountingService
        from app.utilities.currency import format_currency
        target = file_path or (EXPORTS_DIR / f"Profit_Loss_Statement_{now_colombo().strftime('%Y%m%d_%H%M%S')}.xlsx")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "P&L Statement"

        headers = ["Financial Statement Metric", "Amount (Rs.)"]
        ws.append(headers)

        fin = AccountingService.get_financial_summary(session)
        rows = [
            ("Gross Sales Revenue", format_currency(fin["gross_sales_cents"])),
            ("Less: Discounts Given", "-" + format_currency(fin["discounts_cents"])),
            ("Add: Delivery Charges", "+" + format_currency(fin["delivery_charge_cents"])),
            ("= Net Sales Revenue", fin["net_sales_revenue_display"]),
            ("Less: Cost of Goods Sold (FIFO Batch Costs)", "-" + fin["cogs_display"]),
            ("= Gross Profit", fin["gross_profit_display"]),
            ("Less: Operating Expenses", "-" + fin["operating_expenses_display"]),
            ("= Net Operating Profit", fin["net_operating_profit_display"]),
            ("Credit Collections Received (Customer Payments)", fin["total_payments_received_display"])
        ]
        for metric, amt in rows:
            ws.append([metric, amt])

        ExportService._apply_table_styling(ws, headers)
        wb.save(target)
        return target

    @staticmethod
    def export_cashbook_to_excel(session: Session, file_path: Optional[Path] = None) -> Path:
        """Export Cashbook reconciliation report to Excel."""
        from app.services.accounting_service import AccountingService
        from app.utilities.currency import format_currency
        target = file_path or (EXPORTS_DIR / f"Cashbook_Report_{now_colombo().strftime('%Y%m%d_%H%M%S')}.xlsx")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Cashbook Reconciliation"

        headers = ["Cash Flow Reconciliation Item", "Amount (Rs.)"]
        ws.append(headers)

        cb = AccountingService.get_cashbook(session)
        rows = [
            ("Cash Inflow: Customer Payments & Cash Sales", format_currency(cb["cash_from_customers"])),
            ("Cash Inflow: Refundable Bottle Deposits Received", format_currency(cb["cash_from_deposits"])),
            ("= Total Cash Inflows", cb["total_inflows_display"]),
            ("Cash Outflow: Paid to Suppliers", "-" + format_currency(cb["cash_to_suppliers"])),
            ("Cash Outflow: Operating Expenses Paid in Cash", "-" + format_currency(cb["cash_for_expenses"])),
            ("Cash Outflow: Bottle Deposits Refunded to Customers", "-" + format_currency(cb["cash_for_deposit_refunds"])),
            ("= Total Cash Outflows", "-" + cb["total_outflows_display"]),
            ("= Net Cash Movement", cb["net_cash_movement_display"])
        ]
        for item, amt in rows:
            ws.append([item, amt])

        ExportService._apply_table_styling(ws, headers)
        wb.save(target)
        return target

    @staticmethod
    def export_customer_balances_to_excel(session: Session, file_path: Optional[Path] = None) -> Path:
        """Export Customer accounts, balances, and 19L bottle obligations to Excel."""
        from app.services.report_service import ReportService
        target = file_path or (EXPORTS_DIR / f"Customer_Balances_{now_colombo().strftime('%Y%m%d_%H%M%S')}.xlsx")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Customer Balances"

        headers = ["Customer Code", "Customer Name", "Phone", "Area", "Credit Limit (Rs.)", "Current Balance (Rs.)", "19L Bottles Held"]
        ws.append(headers)

        cust_data = ReportService.get_customer_balances_report(session)
        for c in cust_data:
            ws.append([
                c.get("code", "-"),
                c.get("name", "-"),
                c.get("phone", "-"),
                c.get("area", "-"),
                c.get("credit_limit", 0.0),
                c.get("balance", 0.0),
                c.get("bottles_held", 0)
            ])

        ExportService._apply_table_styling(ws, headers)
        wb.save(target)
        return target

    @staticmethod
    def generate_import_templates(output_dir: Optional[Path] = None) -> Dict[str, Path]:
        """Generate standardized blank Excel import templates for master data."""
        d = output_dir or (EXPORTS_DIR / "templates")
        d.mkdir(parents=True, exist_ok=True)

        templates = {}

        # 1. Products Template
        wb_p = openpyxl.Workbook()
        ws_p = wb_p.active
        ws_p.title = "Products_Template"
        ws_p.append(["Product Code*", "Product Name*", "Category", "Bottle Size*", "UOM*", "Default Price (Rs.)*", "Min Stock", "Is Returnable (Yes/No)"])
        ws_p.append(["W0500", "500 ml Water Bottle", "Bottled Water", "500 ml", "Bottle", 60.0, 50, "No"])
        ws_p.append(["W19000", "19 L Returnable Water Bottle", "Returnable Water", "19 L", "Bottle", 300.0, 20, "Yes"])
        path_p = d / "Template_Products.xlsx"
        wb_p.save(path_p)
        templates["products"] = path_p

        # 2. Customers Template
        wb_c = openpyxl.Workbook()
        ws_c = wb_c.active
        ws_c.title = "Customers_Template"
        ws_c.append(["Customer Code", "Customer Name*", "Business Name", "Phone*", "Area", "Credit Limit (Rs.)", "Opening Balance (Rs.)"])
        ws_c.append(["CUST-001", "Kamal Perera", "Perera Grocery", "0771234567", "Colombo 03", 50000.0, 0.0])
        path_c = d / "Template_Customers.xlsx"
        wb_c.save(path_c)
        templates["customers"] = path_c

        # 3. Opening Stock Batches Template
        wb_s = openpyxl.Workbook()
        ws_s = wb_s.active
        ws_s.title = "Opening_Stock_Template"
        ws_s.append(["Product Code or Size*", "Quantity*", "Unit Cost (Rs.)*", "Selling Price (Rs.)*", "Batch Number", "Notes"])
        ws_s.append(["500 ml", 100, 50.0, 60.0, "BATCH-INIT-01", "Opening inventory"])
        ws_s.append(["19 L", 50, 250.0, 300.0, "BATCH-INIT-02", "Opening inventory"])
        path_s = d / "Template_Opening_Stock.xlsx"
        wb_s.save(path_s)
        templates["opening_stock"] = path_s

        return templates


class ImportService:
    @staticmethod
    def import_customers_from_excel(session: Session, file_path: Path) -> Dict[str, Any]:
        """Import customers from an Excel workbook with row-by-row validation in a single transaction."""
        wb = openpyxl.load_workbook(file_path, data_only=True)
        ws = wb.active

        success_count = 0
        errors = []

        rows = list(ws.iter_rows(values_only=True))
        if len(rows) <= 1:
            return {"imported": 0, "errors": ["Spreadsheet contains no data rows."]}

        for idx, row in enumerate(rows[1:], start=2):
            if not any(row):
                continue
            name = str(row[1] or "").strip() if len(row) > 1 else ""
            phone = str(row[3] or "").strip() if len(row) > 3 else ""

            if not name:
                errors.append(f"Row {idx}: Customer Name is missing.")
                continue
            if not phone:
                errors.append(f"Row {idx}: Phone Number is missing for customer '{name}'.")
                continue

            code = str(row[0] or "").strip() if len(row) > 0 and row[0] else None
            biz = str(row[2] or "").strip() if len(row) > 2 and row[2] else None
            area = str(row[4] or "").strip() if len(row) > 4 and row[4] else None
            credit_limit = to_cents(row[5]) if len(row) > 5 and row[5] is not None else 5000000
            opening_bal = to_cents(row[6]) if len(row) > 6 and row[6] is not None else 0

            try:
                CustomerService.create_customer(
                    session=session,
                    name=name,
                    phone=phone,
                    business_name=biz,
                    code=code,
                    area=area,
                    credit_limit_cents=credit_limit,
                    opening_balance_cents=opening_bal
                )
                success_count += 1
            except Exception as e:
                errors.append(f"Row {idx} ('{name}'): {str(e)}")

        return {
            "imported": success_count,
            "errors": errors
        }

    @staticmethod
    def import_stock_from_excel(session: Session, file_path: Path) -> Dict[str, Any]:
        """Import opening stock batches directly into PostgreSQL using receive_stock()."""
        from datetime import date
        from decimal import Decimal
        from sqlalchemy import text
        from app.database.connection import execute_scalar
        from app.services.auth_service import AuthService
        from app.database.models.product import ProductType

        acting_uid = AuthService.get_current_user_id() or execute_scalar("SELECT user_id FROM app_users WHERE user_role = 'owner' LIMIT 1;")

        wb = openpyxl.load_workbook(file_path, data_only=True)
        ws = wb.active
        success_count = 0
        errors = []

        rows = list(ws.iter_rows(values_only=True))
        if len(rows) <= 1:
            return {"imported": 0, "errors": ["Spreadsheet contains no data rows."]}

        for idx, row in enumerate(rows[1:], start=2):
            if not any(row):
                continue
            item_ident = str(row[0] or "").strip()
            if not item_ident:
                errors.append(f"Row {idx}: Product Code or Size is missing.")
                continue

            try:
                qty = int(row[1])
                cost = Decimal(str(row[2]))
                selling = Decimal(str(row[3]))
            except Exception:
                errors.append(f"Row {idx}: Invalid quantity, cost, or selling price.")
                continue

            batch_no = str(row[4] or "").strip() or None
            notes = str(row[5] or "Opening stock import").strip()

            # Find matching ProductType
            pt = (
                session.query(ProductType)
                .filter(
                    (ProductType.code.ilike(item_ident)) |
                    (ProductType.type_name.ilike(f"%{item_ident}%")) |
                    (ProductType.bottle_size.ilike(item_ident))
                )
                .first()
            )
            if not pt:
                errors.append(f"Row {idx}: Product '{item_ident}' not found in database.")
                continue

            try:
                InventoryService.add_batch(
                    session=session,
                    product_id=pt.type_id,
                    quantity=qty,
                    unit_cost_cents=int(round(float(cost) * 100)),
                    suggested_selling_price_cents=int(round(float(selling) * 100)),
                    notes=notes or "Opening stock import",
                    reference_id=batch_no or "OPENING-STOCK"
                )
                session.commit()
                success_count += 1
            except Exception as e:
                session.rollback()
                errors.append(f"Row {idx} ('{item_ident}'): {str(e)}")

        return {
            "imported": success_count,
            "errors": errors
        }
