"""Dialog for receiving new stock batches from suppliers mapped to PostgreSQL receive_stock()."""

from datetime import date
from decimal import Decimal
from PySide6.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QLineEdit,
    QPushButton, QFormLayout, QMessageBox, QComboBox, QSpinBox,
    QDoubleSpinBox, QDateEdit, QCheckBox
)
from PySide6.QtCore import QDate
from app.database.connection import get_db_session
from app.database.models.supplier import Supplier
from app.database.models.product import Product
from app.services.inventory_service import InventoryService
from app.utilities.currency import to_cents
from app.localization.translator import t


class ReceiveStockDialog(QDialog):
    def __init__(self, parent=None, default_product_id=None):
        super().__init__(parent)
        self.default_product_id = default_product_id
        self.setWindowTitle(t("receive_stock_title", "Receive Stock / New Batch"))
        self.resize(520, 480)
        self.setStyleSheet("""
            QDialog {
                background-color: #FFFFFF;
                color: #0F172A;
            }
            QLabel {
                color: #0F172A;
                font-weight: 600;
                font-size: 13px;
            }
            QLineEdit, QComboBox, QSpinBox, QDoubleSpinBox, QDateEdit {
                background-color: #FFFFFF;
                color: #0F172A;
                border: 1.5px solid #CBD5E1;
                border-radius: 6px;
                padding: 6px 10px;
                font-size: 13px;
            }
            QLineEdit:focus, QComboBox:focus, QSpinBox:focus, QDoubleSpinBox:focus, QDateEdit:focus {
                border-color: #0284C7;
            }
            QComboBox QAbstractItemView {
                background-color: #FFFFFF;
                color: #0F172A;
                selection-background-color: #0284C7;
                selection-color: #FFFFFF;
            }
        """)

        layout = QVBoxLayout(self)
        layout.setContentsMargins(20, 20, 20, 20)
        layout.setSpacing(14)

        form = QFormLayout()
        form.setSpacing(10)

        def _lbl(text: str) -> QLabel:
            l = QLabel(text)
            l.setStyleSheet("color: #0F172A; font-weight: 600; font-size: 13px;")
            return l

        # Supplier
        self.cmb_supplier = QComboBox()
        form.addRow(_lbl(t("supplier", "Supplier*: ")), self.cmb_supplier)

        # Supplier Invoice No
        self.txt_supplier_inv = QLineEdit()
        self.txt_supplier_inv.setPlaceholderText("e.g. SUP-INV-10492")
        form.addRow(_lbl(t("supplier_inv_no", "Supplier Invoice No: ")), self.txt_supplier_inv)

        # Product
        self.cmb_product = QComboBox()
        self.cmb_product.currentIndexChanged.connect(self.on_product_changed)
        form.addRow(_lbl(t("product", "Product*: ")), self.cmb_product)

        # Quantity
        self.spin_qty = QSpinBox()
        self.spin_qty.setRange(1, 100000)
        self.spin_qty.setValue(100)
        form.addRow(_lbl(t("quantity", "Quantity (Units)*: ")), self.spin_qty)

        # Buying Price
        self.spin_buying_price = QDoubleSpinBox()
        self.spin_buying_price.setRange(0.00, 1000000.00)
        self.spin_buying_price.setDecimals(2)
        self.spin_buying_price.setValue(45.00)
        self.spin_buying_price.setPrefix("Rs. ")
        form.addRow(_lbl(t("buying_price", "Unit Buying Cost*: ")), self.spin_buying_price)

        # Selling Price
        self.spin_selling_price = QDoubleSpinBox()
        self.spin_selling_price.setRange(0.00, 1000000.00)
        self.spin_selling_price.setDecimals(2)
        self.spin_selling_price.setValue(60.00)
        self.spin_selling_price.setPrefix("Rs. ")
        form.addRow(_lbl(t("selling_price", "Planned Selling Price: ")), self.spin_selling_price)

        # Received Date
        self.date_received = QDateEdit(QDate.currentDate())
        self.date_received.setCalendarPopup(True)
        form.addRow(_lbl(t("received_date", "Received Date*: ")), self.date_received)

        # Expiry Date (optional)
        exp_row = QHBoxLayout()
        self.chk_expiry = QCheckBox(t("has_expiry", "Track Expiry Date"))
        self.date_expiry = QDateEdit(QDate.currentDate().addYears(1))
        self.date_expiry.setCalendarPopup(True)
        self.date_expiry.setEnabled(False)
        self.chk_expiry.toggled.connect(self.date_expiry.setEnabled)
        exp_row.addWidget(self.chk_expiry)
        exp_row.addWidget(self.date_expiry)
        form.addRow(_lbl(t("expiry_date", "Expiry Date: ")), exp_row)

        # Notes
        self.txt_notes = QLineEdit()
        self.txt_notes.setPlaceholderText("Optional delivery or receiving notes")
        form.addRow(_lbl(t("notes", "Notes: ")), self.txt_notes)

        layout.addLayout(form)

        # Buttons
        btn_layout = QHBoxLayout()
        btn_layout.addStretch()

        self.btn_cancel = QPushButton(t("btn_cancel", "Cancel"))
        self.btn_cancel.setObjectName("SecondaryButton")
        self.btn_cancel.clicked.connect(self.reject)
        btn_layout.addWidget(self.btn_cancel)

        self.btn_save = QPushButton(t("btn_receive_stock", "Receive & Create Batch"))
        self.btn_save.clicked.connect(self.save_receiving)
        btn_layout.addWidget(self.btn_save)

        layout.addLayout(btn_layout)

        self.load_data()

    def load_data(self):
        with get_db_session() as session:
            # Load suppliers
            self.cmb_supplier.clear()
            self.cmb_supplier.addItem("-- Select Supplier --", None)
            suppliers = session.query(Supplier).filter_by(is_active=True).order_by(Supplier.name.asc()).all()
            for s in suppliers:
                self.cmb_supplier.addItem(s.name, s.id)

            # Load products
            self.cmb_product.clear()
            products = session.query(Product).filter_by(is_active=True).order_by(Product.code.asc()).all()
            target_idx = 0
            for idx, p in enumerate(products):
                label = f"{p.name} ({p.code})"
                self.cmb_product.addItem(label, p.id)
                if self.default_product_id and str(p.id) == str(self.default_product_id):
                    target_idx = idx

            if products:
                self.cmb_product.setCurrentIndex(target_idx)
                self.on_product_changed()

    def on_product_changed(self):
        pid = self.cmb_product.currentData()
        if not pid:
            return
        with get_db_session() as session:
            prod = session.query(Product).filter_by(type_id=pid).first()
            if prod:
                if prod.default_selling_price:
                    self.spin_selling_price.setValue(float(prod.default_selling_price))

    def save_receiving(self):
        prod_id = self.cmb_product.currentData()
        if not prod_id:
            QMessageBox.warning(self, "Validation Error", "Please select a product.")
            return

        sup_id = self.cmb_supplier.currentData()
        qty = self.spin_qty.value()
        buying_price = self.spin_buying_price.value()
        selling_price = self.spin_selling_price.value()

        if buying_price <= 0:
            QMessageBox.warning(self, "Validation Error", "Unit buying cost must be greater than zero.")
            return

        rec_qdate = self.date_received.date()
        rec_date = date(rec_qdate.year(), rec_qdate.month(), rec_qdate.day())

        exp_date = None
        if self.chk_expiry.isChecked():
            exp_qdate = self.date_expiry.date()
            exp_date = date(exp_qdate.year(), exp_qdate.month(), exp_qdate.day())

        sup_inv = self.txt_supplier_inv.text().strip() or None
        notes = self.txt_notes.text().strip() or None

        try:
            with get_db_session() as session:
                batch = InventoryService.add_batch(
                    session=session,
                    product_id=prod_id,
                    quantity=qty,
                    unit_cost_cents=to_cents(buying_price),
                    received_date=rec_date,
                    expiry_date=exp_date,
                    supplier_id=sup_id,
                    suggested_selling_price_cents=to_cents(selling_price) if selling_price > 0 else None,
                    reference_id=sup_inv,
                    notes=notes
                )
                b_num = batch.batch_number if batch else "New Batch"

            QMessageBox.information(
                self,
                "Success",
                f"Stock received successfully!\n\n"
                f"Generated Batch: {b_num}\n"
                f"Quantity: {qty} units\n"
                f"Unit Buying Cost: Rs. {buying_price:.2f}"
            )
            self.accept()
        except Exception as e:
            QMessageBox.critical(self, "Error", f"Failed to receive stock: {str(e)}")
