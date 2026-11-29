"""Purchases & Stock Receiving Management Page mapped to PostgreSQL stock_batches."""

from PySide6.QtWidgets import (
    QWidget, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QTableWidget, QTableWidgetItem, QHeaderView, QFrame, QMessageBox
)
from PySide6.QtCore import Qt
from app.database.connection import get_db_session
from app.database.models.inventory import InventoryBatch
from app.database.models.supplier import Supplier
from app.ui.dialogs.receive_stock_dialog import ReceiveStockDialog
from app.utilities.currency import format_currency
from app.localization.translator import t


class PurchasesPage(QWidget):
    def __init__(self, main_window, parent=None):
        super().__init__(parent)
        self.main_window = main_window

        main_layout = QVBoxLayout(self)
        main_layout.setContentsMargins(20, 20, 20, 20)
        main_layout.setSpacing(16)

        # Header
        top_bar = QHBoxLayout()
        header_text = QVBoxLayout()
        self.lbl_title = QLabel(t("purchases_title", "Stock Purchases & Supplier Receiving"))
        self.lbl_title.setStyleSheet("font-size: 22px; font-weight: bold; color: #0F172A;")
        self.lbl_sub = QLabel(t("purchases_subtitle", "Record incoming bottled water inventory, batch generation, and supplier obligations"))
        self.lbl_sub.setStyleSheet("color: #64748B; font-size: 13px;")
        header_text.addWidget(self.lbl_title)
        header_text.addWidget(self.lbl_sub)
        top_bar.addLayout(header_text)
        top_bar.addStretch()

        self.btn_receive = QPushButton(t("btn_receive_stock", "+ Receive Stock / New Purchase"))
        self.btn_receive.setStyleSheet("background-color: #0284C7; color: white; font-weight: bold; padding: 8px 16px; border-radius: 6px;")
        self.btn_receive.clicked.connect(self.action_receive_stock)
        top_bar.addWidget(self.btn_receive)

        self.btn_refresh = QPushButton(t("btn_refresh", "Refresh"))
        self.btn_refresh.setObjectName("SecondaryButton")
        self.btn_refresh.clicked.connect(self.load_purchases)
        top_bar.addWidget(self.btn_refresh)
        main_layout.addLayout(top_bar)

        # Table
        self.table_purchases = QTableWidget()
        self.table_purchases.setColumnCount(8)
        self.table_purchases.setHorizontalHeaderLabels([
            "Batch No", "Received Date", "Supplier", "Product Item", "Qty Received", "Unit Cost", "Total Cost", "Remaining Qty"
        ])
        self.table_purchases.horizontalHeader().setSectionResizeMode(QHeaderView.Stretch)
        main_layout.addWidget(self.table_purchases)

        self.load_purchases()

    def retranslate_ui(self):
        """Update texts when language changes."""
        self.lbl_title.setText(t("purchases_title", "Stock Purchases & Supplier Receiving"))
        self.lbl_sub.setText(t("purchases_subtitle", "Record incoming bottled water inventory, batch generation, and supplier obligations"))
        self.btn_receive.setText(t("btn_receive_stock", "+ Receive Stock / New Purchase"))
        self.btn_refresh.setText(t("btn_refresh", "Refresh"))
        self.load_purchases()

    def action_receive_stock(self):
        dlg = ReceiveStockDialog(self)
        if dlg.exec():
            self.load_purchases()

    def load_purchases(self):
        with get_db_session() as session:
            batches = (
                session.query(InventoryBatch)
                .order_by(InventoryBatch.received_date.desc(), InventoryBatch.created_at.desc())
                .all()
            )
            self.table_purchases.setRowCount(len(batches))
            for row, b in enumerate(batches):
                self.table_purchases.setItem(row, 0, QTableWidgetItem(b.batch_number))
                self.table_purchases.setItem(row, 1, QTableWidgetItem(str(b.received_date)))
                supplier_name = b.supplier.name if b.supplier else (b.supplier_invoice_no or "Direct Stock Inflow")
                self.table_purchases.setItem(row, 2, QTableWidgetItem(supplier_name))
                item_name = b.product.name if b.product else "-"
                self.table_purchases.setItem(row, 3, QTableWidgetItem(item_name))
                self.table_purchases.setItem(row, 4, QTableWidgetItem(f"{b.quantity_received} units"))
                self.table_purchases.setItem(row, 5, QTableWidgetItem(format_currency(b.unit_cost_cents)))
                val = b.quantity_received * b.unit_cost_cents
                self.table_purchases.setItem(row, 6, QTableWidgetItem(format_currency(val)))

                rem_item = QTableWidgetItem(f"{b.current_quantity} left")
                if b.current_quantity == 0:
                    rem_item.setForeground(Qt.gray)
                self.table_purchases.setItem(row, 7, rem_item)
