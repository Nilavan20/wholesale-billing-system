"""Bills History and Returns Dialog mapped to PostgreSQL view v_sales_list."""

from decimal import Decimal
from PySide6.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QTableWidget, QTableWidgetItem, QHeaderView, QFrame, QLineEdit, QComboBox
)
from PySide6.QtCore import Qt
from sqlalchemy import text
from app.database.connection import get_db_session
from app.ui.dialogs.bill_details_dialog import BillDetailsDialog
from app.localization.translator import t


class BillsHistoryDialog(QDialog):
    """View all past sales bills, search by bill number/customer, and manage returns."""
    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWindowTitle(t("bills_history_title", "Bills History, Returns & Cancellations"))
        self.resize(950, 600)
        self.setStyleSheet("""
            QDialog { background-color: #FFFFFF; color: #0F172A; }
            QLabel { color: #0F172A; font-weight: 600; }
            QLineEdit, QComboBox {
                background-color: #FFFFFF; color: #0F172A;
                border: 1.5px solid #CBD5E1; border-radius: 6px;
                padding: 6px 10px; font-size: 13px;
            }
            QTableWidget {
                background-color: #FFFFFF; color: #0F172A;
                gridline-color: #E2E8F0; border: 1px solid #CBD5E1; border-radius: 6px;
            }
            QHeaderView::section {
                background-color: #F8FAFC; color: #475569; font-weight: bold;
                padding: 6px; border: none; border-bottom: 2px solid #CBD5E1;
            }
        """)

        layout = QVBoxLayout(self)
        layout.setContentsMargins(20, 20, 20, 20)
        layout.setSpacing(14)

        # Header Bar
        top_bar = QHBoxLayout()
        header_text = QVBoxLayout()
        lbl_title = QLabel(t("bills_history_title", "Bills History, Returns & Cancellations"))
        lbl_title.setStyleSheet("font-size: 20px; font-weight: bold; color: #0F172A;")
        lbl_sub = QLabel("Locked billing records: inspect line items, process full bottle returns, or cancel bills with reason")
        lbl_sub.setStyleSheet("color: #64748B; font-size: 13px;")
        header_text.addWidget(lbl_title)
        header_text.addWidget(lbl_sub)
        top_bar.addLayout(header_text)
        top_bar.addStretch()

        self.btn_refresh = QPushButton("Refresh")
        self.btn_refresh.setObjectName("SecondaryButton")
        self.btn_refresh.clicked.connect(self.load_bills)
        top_bar.addWidget(self.btn_refresh)
        layout.addLayout(top_bar)

        # Filter bar
        filter_bar = QFrame()
        filter_bar.setStyleSheet("background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px;")
        f_layout = QHBoxLayout(filter_bar)

        f_layout.addWidget(QLabel("Search:"))
        self.txt_search = QLineEdit()
        self.txt_search.setPlaceholderText("Search by bill #, customer name...")
        self.txt_search.textChanged.connect(self.load_bills)
        f_layout.addWidget(self.txt_search)

        f_layout.addWidget(QLabel("Status:"))
        self.cmb_status = QComboBox()
        self.cmb_status.addItem("All Bills", "ALL")
        self.cmb_status.addItem("Completed Only", "completed")
        self.cmb_status.addItem("Cancelled Only", "cancelled")
        self.cmb_status.currentIndexChanged.connect(self.load_bills)
        f_layout.addWidget(self.cmb_status)
        layout.addWidget(filter_bar)

        # Bills Table
        self.table_bills = QTableWidget()
        self.table_bills.setColumnCount(9)
        self.table_bills.setHorizontalHeaderLabels([
            "Bill #", "Date", "Customer", "Total", "Paid", "Due", "Status", "Made By", "Action"
        ])
        self.table_bills.horizontalHeader().setSectionResizeMode(QHeaderView.Stretch)
        self.table_bills.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeToContents)
        self.table_bills.horizontalHeader().setSectionResizeMode(8, QHeaderView.ResizeToContents)
        layout.addWidget(self.table_bills)

        # Close
        btns = QHBoxLayout()
        btns.addStretch()
        btn_close = QPushButton("Close")
        btn_close.clicked.connect(self.accept)
        btns.addWidget(btn_close)
        layout.addLayout(btns)

        self.load_bills()

    def load_bills(self):
        query_text = self.txt_search.text().strip().lower() if hasattr(self, "txt_search") else ""
        status_filter = self.cmb_status.currentData() if hasattr(self, "cmb_status") else "ALL"

        with get_db_session() as session:
            sql = "SELECT sale_id, sale_number, sale_date, customer_name, total, amount_paid, due, status, made_by FROM v_sales_list"
            conditions = []
            params = {}

            if status_filter != "ALL":
                conditions.append("status = :st")
                params["st"] = status_filter

            if query_text:
                conditions.append("(LOWER(sale_number) LIKE :q OR LOWER(customer_name) LIKE :q)")
                params["q"] = f"%{query_text}%"

            if conditions:
                sql += " WHERE " + " AND ".join(conditions)

            sql += " ORDER BY sale_date DESC, sale_number DESC LIMIT 100;"

            rows = session.execute(text(sql), params).fetchall()

            self.table_bills.setRowCount(len(rows))
            for r_idx, r in enumerate(rows):
                sid = r[0]
                snum = r[1]
                sdate = str(r[2])
                cname = r[3]
                total = Decimal(str(r[4]))
                paid = Decimal(str(r[5]))
                due = Decimal(str(r[6]))
                status = str(r[7])
                made_by = str(r[8] or "-")

                self.table_bills.setItem(r_idx, 0, QTableWidgetItem(snum))
                self.table_bills.setItem(r_idx, 1, QTableWidgetItem(sdate))
                self.table_bills.setItem(r_idx, 2, QTableWidgetItem(cname))
                self.table_bills.setItem(r_idx, 3, QTableWidgetItem(f"Rs. {total:,.2f}"))
                self.table_bills.setItem(r_idx, 4, QTableWidgetItem(f"Rs. {paid:,.2f}"))

                due_item = QTableWidgetItem(f"Rs. {due:,.2f}")
                if due > 0:
                    due_item.setForeground(Qt.red)
                self.table_bills.setItem(r_idx, 5, due_item)

                status_item = QTableWidgetItem(status.capitalize())
                if status == "completed":
                    status_item.setForeground(Qt.darkGreen)
                elif status == "cancelled":
                    status_item.setForeground(Qt.gray)
                self.table_bills.setItem(r_idx, 6, status_item)

                self.table_bills.setItem(r_idx, 7, QTableWidgetItem(made_by))

                btn_action = QPushButton("👁 Details / Returns")
                btn_action.setStyleSheet("background-color: #0284C7; color: white; border-radius: 4px; padding: 3px 8px; font-size: 11px;")
                btn_action.clicked.connect(lambda _, s_id=sid, s_no=snum: self.action_details(s_id, s_no))
                self.table_bills.setCellWidget(r_idx, 8, btn_action)

    def action_details(self, sale_id, sale_number):
        dlg = BillDetailsDialog(self, sale_id=sale_id, sale_number=sale_number)
        dlg.exec()
        self.load_bills()
