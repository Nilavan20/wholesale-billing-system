"""Dashboard Page displaying real database financial metrics, stock levels, and quick actions."""

from datetime import datetime
from PySide6.QtWidgets import (
    QWidget, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QGridLayout, QScrollArea, QFrame, QTableWidget, QTableWidgetItem, QHeaderView
)
from PySide6.QtCore import Qt
from PySide6.QtGui import QColor, QFont
from app.database.connection import get_db_session
from app.services.report_service import ReportService
from app.database.models.auth import BusinessProfile
from app.config.settings import BACKUP_DIR
from app.ui.widgets.stat_card import StatCard
from app.ui.dialogs.payment_dialog import PaymentDialog
from app.ui.dialogs.stock_adjustment_dialog import StockAdjustmentDialog
from app.ui.dialogs.refill_dialog import RefillDialog
from app.ui.dialogs.bottle_return_dialog import BottleReturnDialog
from app.ui.dialogs.expense_dialog import ExpenseDialog
from app.localization.translator import t


class DashboardPage(QWidget):
    """Professional executive dashboard for wholesale water management."""

    def __init__(self, main_window, parent=None):
        super().__init__(parent)
        self.main_window = main_window

        main_layout = QVBoxLayout(self)
        main_layout.setContentsMargins(24, 20, 24, 20)
        main_layout.setSpacing(18)

        # 1. Executive Header Bar
        header_frame = QFrame()
        header_frame.setStyleSheet("background: transparent; border: none;")
        header_layout = QHBoxLayout(header_frame)
        header_layout.setContentsMargins(0, 0, 0, 0)

        title_col = QVBoxLayout()
        title_col.setSpacing(4)

        self.lbl_status = QLabel(t("system_operational", "● SYSTEM OPERATIONAL"))
        self.lbl_status.setStyleSheet(
            "color: #16A34A; font-size: 11px; font-weight: 800; letter-spacing: 0.5px;"
        )
        title_col.addWidget(self.lbl_status)

        self.lbl_title = QLabel(t("nav_dashboard", "Dashboard"))
        self.lbl_title.setStyleSheet("font-size: 22px; font-weight: 800; color: #0F172A; letter-spacing: -0.3px;")
        title_col.addWidget(self.lbl_title)

        self.lbl_sub = QLabel(t("exec_dashboard_sub", "Real-time financial status, wholesale billing, inventory valuation & bottle circulation"))
        self.lbl_sub.setStyleSheet("color: #64748B; font-size: 12.5px; font-weight: 500;")
        title_col.addWidget(self.lbl_sub)
        header_layout.addLayout(title_col)

        header_layout.addStretch()

        # Last Backup Pill
        self.lbl_last_backup = QLabel(t("backup_checking", "💾 Checking Backup..."))
        self.lbl_last_backup.setStyleSheet(
            "background-color: #F1F5F9; color: #475569; padding: 6px 12px; border-radius: 6px; font-size: 11.5px; font-weight: 600; border: 1px solid #E2E8F0;"
        )
        header_layout.addWidget(self.lbl_last_backup)

        self.btn_refresh = QPushButton(f"⟳ {t('btn_refresh', 'Refresh')}")
        self.btn_refresh.setStyleSheet("""
            QPushButton {
                background-color: #FFFFFF;
                color: #0F172A;
                border: 1px solid #CBD5E1;
                border-radius: 6px;
                padding: 6px 14px;
                font-weight: 600;
                font-size: 12.5px;
            }
            QPushButton:hover {
                background-color: #F8FAFC;
                border-color: #94A3B8;
            }
        """)
        self.btn_refresh.clicked.connect(self.refresh_dashboard)
        header_layout.addWidget(self.btn_refresh)
        main_layout.addWidget(header_frame)

        # 2. Unified Professional Action Toolbar
        actions_card = QFrame()
        actions_card.setStyleSheet("""
            QFrame {
                background-color: #FFFFFF;
                border: 1px solid #E2E8F0;
                border-radius: 10px;
                padding: 4px;
            }
        """)
        act_layout = QHBoxLayout(actions_card)
        act_layout.setContentsMargins(8, 8, 8, 8)
        act_layout.setSpacing(8)

        # Primary POS Billing button
        self.btn_new_bill = QPushButton(t("btn_new_bill", "+ New Sale Invoice"))
        self.btn_new_bill.setStyleSheet("""
            QPushButton {
                background-color: #0284C7;
                color: #FFFFFF;
                border: none;
                border-radius: 6px;
                padding: 8px 16px;
                font-weight: 700;
                font-size: 13px;
            }
            QPushButton:hover {
                background-color: #0369A1;
            }
        """)
        self.btn_new_bill.clicked.connect(lambda: self.main_window.navigate_to("sales"))
        act_layout.addWidget(self.btn_new_bill)

        # Secondary standard action buttons
        btn_style = """
            QPushButton {
                background-color: #FFFFFF;
                color: #0F172A;
                border: 1px solid #CBD5E1;
                border-radius: 6px;
                padding: 8px 13px;
                font-weight: 600;
                font-size: 12.5px;
            }
            QPushButton:hover {
                background-color: #F8FAFC;
                border-color: #94A3B8;
            }
        """

        self.btn_pay = QPushButton(t("btn_receive_payment", "Receive Payment"))
        self.btn_pay.setStyleSheet(btn_style)
        self.btn_pay.clicked.connect(self.action_receive_payment)
        act_layout.addWidget(self.btn_pay)

        self.btn_add_stock = QPushButton(t("btn_add_stock", "Adjust Stock"))
        self.btn_add_stock.setStyleSheet(btn_style)
        self.btn_add_stock.clicked.connect(self.action_adjust_stock)
        act_layout.addWidget(self.btn_add_stock)

        self.btn_return = QPushButton(t("btn_return_empty", "Return Empties"))
        self.btn_return.setStyleSheet(btn_style)
        self.btn_return.clicked.connect(self.action_return_bottles)
        act_layout.addWidget(self.btn_return)

        self.btn_refill = QPushButton(t("btn_refill", "Refill 19L Bottles"))
        self.btn_refill.setStyleSheet(btn_style)
        self.btn_refill.clicked.connect(self.action_refill_bottles)
        act_layout.addWidget(self.btn_refill)

        self.btn_expense = QPushButton(t("btn_add_expense", "+ Expense"))
        self.btn_expense.setStyleSheet(btn_style)
        self.btn_expense.clicked.connect(self.action_add_expense)
        act_layout.addWidget(self.btn_expense)

        self.btn_daily_closing = QPushButton(f"✓ {t('nav_daily_closing', 'Daily Closing')}")
        self.btn_daily_closing.setStyleSheet("""
            QPushButton {
                background-color: #F0FDF4;
                color: #166534;
                border: 1px solid #BBF7D0;
                border-radius: 6px;
                padding: 8px 14px;
                font-weight: 700;
                font-size: 12.5px;
            }
            QPushButton:hover {
                background-color: #DCFCE7;
            }
        """)
        self.btn_daily_closing.clicked.connect(lambda: self.main_window.navigate_to("daily_closing"))
        act_layout.addWidget(self.btn_daily_closing)

        act_layout.addStretch()
        main_layout.addWidget(actions_card)

        # 3. Scrollable Metrics & Tables Canvas
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.NoFrame)
        scroll.setStyleSheet("background: transparent; border: none;")

        content_widget = QWidget()
        content_widget.setStyleSheet("background: transparent;")
        self.content_layout = QVBoxLayout(content_widget)
        self.content_layout.setContentsMargins(0, 0, 0, 0)
        self.content_layout.setSpacing(18)

        # 6 Executive KPI Cards in 3x2 Grid
        cards_grid = QGridLayout()
        cards_grid.setSpacing(14)

        self.card_today_sales = StatCard("Today's Total Sales", "Rs. 0.00", "Gross completed sales", "#0284C7")
        self.card_monthly_rev = StatCard("Monthly Net Revenue", "Rs. 0.00", "Current calendar month", "#0284C7")
        self.card_monthly_profit = StatCard("Monthly Net Profit", "Rs. 0.00", "Revenue minus COGS & Expenses", "#16A34A")
        self.card_cust_credit = StatCard("Customer Receivables", "Rs. 0.00", "Outstanding customer debt", "#DC2626")
        self.card_advances = StatCard("Customer Advances", "Rs. 0.00", "Prepaid customer balances", "#D97706")
        self.card_inventory_val = StatCard("Inventory Valuation", "Rs. 0.00", "Total FIFO stock asset value", "#7C3AED")

        cards_grid.addWidget(self.card_today_sales, 0, 0)
        cards_grid.addWidget(self.card_monthly_rev, 0, 1)
        cards_grid.addWidget(self.card_monthly_profit, 0, 2)
        cards_grid.addWidget(self.card_cust_credit, 1, 0)
        cards_grid.addWidget(self.card_advances, 1, 1)
        cards_grid.addWidget(self.card_inventory_val, 1, 2)
        self.content_layout.addLayout(cards_grid)

        # 4. 19L Returnable Bottle Circulation Card
        bottle_card = QFrame()
        bottle_card.setStyleSheet("""
            QFrame {
                background-color: #FFFFFF;
                border: 1px solid #E2E8F0;
                border-radius: 12px;
                padding: 16px;
            }
        """)
        bottle_layout = QVBoxLayout(bottle_card)
        bottle_layout.setContentsMargins(16, 14, 16, 14)
        bottle_layout.setSpacing(12)

        b_header = QHBoxLayout()
        self.lbl_b_title = QLabel(t("circ_pool", "19 L RETURNABLE BOTTLE CIRCULATION POOL"))
        self.lbl_b_title.setStyleSheet("font-weight: 800; font-size: 12px; color: #0F172A; letter-spacing: 0.5px;")
        b_header.addWidget(self.lbl_b_title)
        b_header.addStretch()

        self.lbl_b_note = QLabel(t("circ_pool_note", "Tracking returnable assets at warehouse and in market"))
        self.lbl_b_note.setStyleSheet("font-size: 11.5px; color: #64748B;")
        b_header.addWidget(self.lbl_b_note)
        bottle_layout.addLayout(b_header)

        # 4 Matrix Metric Boxes
        b_matrix = QHBoxLayout()
        b_matrix.setSpacing(12)

        def make_bottle_metric_box(tag_key: str, default_label: str, color: str):
            box = QFrame()
            box.setStyleSheet(f"""
                QFrame {{
                    background-color: #F8FAFC;
                    border: 1px solid #E2E8F0;
                    border-radius: 8px;
                    padding: 10px;
                }}
            """)
            b_box_layout = QVBoxLayout(box)
            b_box_layout.setContentsMargins(8, 6, 8, 6)
            b_box_layout.setSpacing(2)

            lbl_tag = QLabel(t(tag_key, default_label).upper())
            lbl_tag.setStyleSheet("color: #64748B; font-size: 10.5px; font-weight: 700; letter-spacing: 0.3px;")
            b_box_layout.addWidget(lbl_tag)

            lbl_val = QLabel("0")
            lbl_val.setStyleSheet(f"color: {color}; font-size: 18px; font-weight: 800;")
            b_box_layout.addWidget(lbl_val)
            return box, lbl_tag, lbl_val

        self.box_full, self.lbl_b_full_tag, self.lbl_b_full = make_bottle_metric_box(
            "full_at_plant", "Filled at Plant (Ready)", "#16A34A"
        )
        self.box_empty, self.lbl_b_empty_tag, self.lbl_b_empty = make_bottle_metric_box(
            "empty_at_plant", "Empty in Warehouse", "#D97706"
        )
        self.box_cust, self.lbl_b_cust_tag, self.lbl_b_customer = make_bottle_metric_box(
            "with_customers", "With Customers (In Market)", "#0284C7"
        )
        self.box_total, self.lbl_b_total_tag, self.lbl_b_total = make_bottle_metric_box(
            "total_asset_pool", "Total Bottle Asset Pool", "#0F172A"
        )

        b_matrix.addWidget(self.box_full)
        b_matrix.addWidget(self.box_empty)
        b_matrix.addWidget(self.box_cust)
        b_matrix.addWidget(self.box_total)
        bottle_layout.addLayout(b_matrix)

        self.content_layout.addWidget(bottle_card)

        # 5. Inventory Valuation & Stock Table
        stock_card = QFrame()
        stock_card.setStyleSheet("""
            QFrame {
                background-color: #FFFFFF;
                border: 1px solid #E2E8F0;
                border-radius: 12px;
                padding: 16px;
            }
        """)
        stock_layout = QVBoxLayout(stock_card)
        stock_layout.setContentsMargins(16, 14, 16, 14)
        stock_layout.setSpacing(12)

        s_header = QHBoxLayout()
        self.sec_title = QLabel(t("current_inv_val", "CURRENT PRODUCT INVENTORY & VALUATION"))
        self.sec_title.setStyleSheet("font-size: 12px; font-weight: 800; color: #0F172A; letter-spacing: 0.5px;")
        s_header.addWidget(self.sec_title)
        s_header.addStretch()

        self.btn_view_stock = QPushButton(t("manage_stock", "Manage Stock →"))
        self.btn_view_stock.setStyleSheet("""
            QPushButton {
                background: transparent;
                border: none;
                color: #0284C7;
                font-weight: 700;
                font-size: 12px;
            }
            QPushButton:hover {
                color: #0369A1;
            }
        """)
        self.btn_view_stock.clicked.connect(lambda: self.main_window.navigate_to("stock"))
        s_header.addWidget(self.btn_view_stock)
        stock_layout.addLayout(s_header)

        self.table_stock = QTableWidget()
        self.table_stock.setColumnCount(6)
        self.table_stock.setHorizontalHeaderLabels([
            t("th_code", "Code"),
            t("th_prod_name", "Product Name"),
            t("th_size", "Packaging / Size"),
            t("th_avail_stock", "Available Stock"),
            t("th_min_thresh", "Min Threshold"),
            t("th_valuation", "Valuation (FIFO)"),
        ])
        self.table_stock.horizontalHeader().setSectionResizeMode(QHeaderView.Stretch)
        self.table_stock.setAlternatingRowColors(True)
        self.table_stock.setStyleSheet("""
            QTableWidget {
                border: 1px solid #E2E8F0;
                border-radius: 6px;
                background-color: #FFFFFF;
                alternate-background-color: #F8FAFC;
                gridline-color: #F1F5F9;
                font-size: 12.5px;
            }
            QHeaderView::section {
                background-color: #F1F5F9;
                color: #475569;
                font-weight: 700;
                font-size: 11px;
                padding: 6px;
                border: 1px solid #E2E8F0;
                text-transform: uppercase;
            }
        """)
        self.table_stock.setMinimumHeight(200)
        stock_layout.addWidget(self.table_stock)
        self.content_layout.addWidget(stock_card)

        scroll.setWidget(content_widget)
        main_layout.addWidget(scroll)

        self.refresh_dashboard()

    def retranslate_ui(self):
        """Update dashboard texts when language changes."""
        self.lbl_status.setText(t("system_operational", "● SYSTEM OPERATIONAL"))
        self.lbl_title.setText(t("nav_dashboard", "Dashboard"))
        self.lbl_sub.setText(t("exec_dashboard_sub", "Real-time financial status, wholesale billing, inventory valuation & bottle circulation"))
        self.btn_refresh.setText(f"⟳ {t('btn_refresh', 'Refresh')}")
        self.btn_new_bill.setText(t("btn_new_bill", "+ New Sale Invoice"))
        self.btn_add_stock.setText(t("btn_add_stock", "Adjust Stock"))
        self.btn_pay.setText(t("btn_receive_payment", "Receive Payment"))
        self.btn_return.setText(t("btn_return_empty", "Return Empties"))
        self.btn_refill.setText(t("btn_refill", "Refill 19L Bottles"))
        self.btn_expense.setText(t("btn_add_expense", "+ Expense"))
        if hasattr(self, 'btn_daily_closing'):
            self.btn_daily_closing.setText(f"✓ {t('nav_daily_closing', 'Daily Closing')}")
        if hasattr(self, 'lbl_b_title'):
            self.lbl_b_title.setText(t("circ_pool", "19 L RETURNABLE BOTTLE CIRCULATION POOL"))
        if hasattr(self, 'lbl_b_note'):
            self.lbl_b_note.setText(t("circ_pool_note", "Tracking returnable assets at warehouse and in market"))
        if hasattr(self, 'lbl_b_full_tag'):
            self.lbl_b_full_tag.setText(t("full_at_plant", "Filled at Plant (Ready)").upper())
        if hasattr(self, 'lbl_b_empty_tag'):
            self.lbl_b_empty_tag.setText(t("empty_at_plant", "Empty in Warehouse").upper())
        if hasattr(self, 'lbl_b_cust_tag'):
            self.lbl_b_cust_tag.setText(t("with_customers", "With Customers (In Market)").upper())
        if hasattr(self, 'lbl_b_total_tag'):
            self.lbl_b_total_tag.setText(t("total_asset_pool", "Total Bottle Asset Pool").upper())
        if hasattr(self, 'sec_title'):
            self.sec_title.setText(t("current_inv_val", "CURRENT PRODUCT INVENTORY & VALUATION"))
        if hasattr(self, 'btn_view_stock'):
            self.btn_view_stock.setText(t("manage_stock", "Manage Stock →"))
        if hasattr(self, 'table_stock'):
            self.table_stock.setHorizontalHeaderLabels([
                t("th_code", "Code"),
                t("th_prod_name", "Product Name"),
                t("th_size", "Packaging / Size"),
                t("th_avail_stock", "Available Stock"),
                t("th_min_thresh", "Min Threshold"),
                t("th_valuation", "Valuation (FIFO)"),
            ])
        if hasattr(self, 'card_today_sales'):
            self.card_today_sales.title_label.setText(t("today_sales", "TODAY'S TOTAL SALES"))
            self.card_monthly_rev.title_label.setText(t("monthly_revenue", "MONTHLY NET REVENUE"))
            self.card_monthly_profit.title_label.setText(t("monthly_profit", "MONTHLY NET PROFIT"))
            self.card_cust_credit.title_label.setText(t("customer_credit", "CUSTOMER RECEIVABLES"))
            self.card_advances.title_label.setText(t("customer_advances", "CUSTOMER ADVANCES"))
            self.card_inventory_val.title_label.setText(t("inventory_valuation", "INVENTORY VALUATION"))
        self.refresh_dashboard()

    def refresh_dashboard(self):
        with get_db_session() as session:
            # Check last backup
            profile = session.query(BusinessProfile).first()
            if profile and profile.last_backup_at:
                self.lbl_last_backup.setText(f"{t('backup_prefix', '💾 Backup:')} {profile.last_backup_at.strftime('%Y-%m-%d %H:%M')}")
                self.lbl_last_backup.setStyleSheet(
                    "background-color: #DCFCE7; color: #166534; padding: 6px 12px; border-radius: 6px; font-size: 11.5px; font-weight: 600; border: 1px solid #BBF7D0;"
                )
            else:
                backup_files = list(BACKUP_DIR.glob("*.zip"))
                if backup_files:
                    latest = max(backup_files, key=lambda f: f.stat().st_mtime)
                    mtime = latest.stat().st_mtime
                    dt_str = datetime.fromtimestamp(mtime).strftime("%Y-%m-%d %H:%M")
                    self.lbl_last_backup.setText(f"{t('backup_prefix', '💾 Backup:')} {dt_str}")
                    self.lbl_last_backup.setStyleSheet(
                        "background-color: #DCFCE7; color: #166534; padding: 6px 12px; border-radius: 6px; font-size: 11.5px; font-weight: 600; border: 1px solid #BBF7D0;"
                    )
                else:
                    self.lbl_last_backup.setText(t("backup_pending", "⚠️ Backup Pending"))
                    self.lbl_last_backup.setStyleSheet(
                        "background-color: #FEF3C7; color: #92400E; padding: 6px 12px; border-radius: 6px; font-size: 11.5px; font-weight: 600; border: 1px solid #FDE68A;"
                    )

            m = ReportService.get_dashboard_metrics(session)

            self.card_today_sales.update_value(m["today_sales_display"], t("note_today_sales", "Gross billing volume today"))
            self.card_monthly_rev.update_value(m["monthly_sales_display"], t("note_monthly_rev", "Current calendar month revenue"))
            self.card_monthly_profit.update_value(m["monthly_net_profit_display"], t("note_monthly_profit", "Operating revenue less COGS"))
            self.card_cust_credit.update_value(m["total_customer_credit_display"], t("note_cust_credit", "Outstanding credit on accounts"))
            self.card_advances.update_value(m["total_customer_advances_display"], t("note_advances", "Prepaid customer deposits"))
            self.card_inventory_val.update_value(m["total_inventory_valuation_display"], t("note_inventory_val", "Total FIFO asset valuation"))

            full_qty = int(m.get('bottles_full_19l', 0))
            empty_qty = int(m.get('bottles_empty_19l', 0))
            cust_qty = int(m.get('bottles_with_customers_19l', 0))
            total_pool = full_qty + empty_qty + cust_qty

            self.lbl_b_full.setText(f"{full_qty}")
            self.lbl_b_empty.setText(f"{empty_qty}")
            self.lbl_b_customer.setText(f"{cust_qty}")
            self.lbl_b_total.setText(f"{total_pool}")

            # Fill stock table
            stock_list = m["stock_by_product"]
            self.table_stock.setRowCount(len(stock_list))
            units_lbl = t("units_suffix", "units")
            low_lbl = t("low_stock_tag", "LOW STOCK")
            for row, p in enumerate(stock_list):
                self.table_stock.setItem(row, 0, QTableWidgetItem(str(p["code"])))
                self.table_stock.setItem(row, 1, QTableWidgetItem(str(p["name"])))
                self.table_stock.setItem(row, 2, QTableWidgetItem(str(p["bottle_size"])))

                item_qty = QTableWidgetItem(f"{p['available_qty']} {units_lbl}")
                if p["is_low_stock"]:
                    item_qty.setForeground(QColor("#DC2626"))
                    item_qty.setText(f"{p['available_qty']} {units_lbl} ({low_lbl})")
                self.table_stock.setItem(row, 3, item_qty)

                self.table_stock.setItem(row, 4, QTableWidgetItem(f"{p['min_stock_level']} {units_lbl}"))
                self.table_stock.setItem(row, 5, QTableWidgetItem(str(p["valuation_display"])))

    def action_receive_payment(self):
        dlg = PaymentDialog(self)
        if dlg.exec():
            self.refresh_dashboard()

    def action_adjust_stock(self):
        dlg = StockAdjustmentDialog(self)
        if dlg.exec():
            self.refresh_dashboard()

    def action_refill_bottles(self):
        dlg = RefillDialog(self)
        if dlg.exec():
            self.refresh_dashboard()

    def action_return_bottles(self):
        dlg = BottleReturnDialog(self)
        if dlg.exec():
            self.refresh_dashboard()

    def action_add_expense(self):
        dlg = ExpenseDialog(self)
        if dlg.exec():
            self.refresh_dashboard()
