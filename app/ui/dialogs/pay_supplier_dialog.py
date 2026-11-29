"""Dialog for recording payments to suppliers mapped to PostgreSQL pay_supplier()."""

from datetime import date
from decimal import Decimal
from PySide6.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QLineEdit,
    QPushButton, QFormLayout, QMessageBox, QComboBox, QDoubleSpinBox, QDateEdit
)
from PySide6.QtCore import QDate
from sqlalchemy import text
from app.database.connection import get_db_session, execute_scalar
from app.database.models.supplier import Supplier
from app.services.auth_service import AuthService
from app.utilities.currency import format_currency
from app.localization.translator import t


class PaySupplierDialog(QDialog):
    def __init__(self, parent=None, default_supplier_id=None):
        super().__init__(parent)
        self.default_supplier_id = default_supplier_id
        self.setWindowTitle(t("pay_supplier_title", "Record Supplier Payment"))
        self.resize(480, 380)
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
            QLineEdit, QComboBox, QDoubleSpinBox, QDateEdit {
                background-color: #FFFFFF;
                color: #0F172A;
                border: 1.5px solid #CBD5E1;
                border-radius: 6px;
                padding: 6px 10px;
                font-size: 13px;
            }
            QLineEdit:focus, QComboBox:focus, QDoubleSpinBox:focus, QDateEdit:focus {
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
        form.setSpacing(12)

        def _lbl(text: str) -> QLabel:
            l = QLabel(text)
            l.setStyleSheet("color: #0F172A; font-weight: 600; font-size: 13px;")
            return l

        self.cmb_supplier = QComboBox()
        self.cmb_supplier.currentIndexChanged.connect(self.on_supplier_changed)
        form.addRow(_lbl(t("supplier", "Supplier*: ")), self.cmb_supplier)

        self.lbl_outstanding = QLabel("Rs. 0.00")
        self.lbl_outstanding.setStyleSheet("color: #DC2626; font-weight: bold; font-size: 14px;")
        form.addRow(_lbl(t("outstanding_payable", "You Owe*: ")), self.lbl_outstanding)

        self.spin_amount = QDoubleSpinBox()
        self.spin_amount.setRange(0.01, 10000000.00)
        self.spin_amount.setDecimals(2)
        self.spin_amount.setValue(1000.00)
        self.spin_amount.setPrefix("Rs. ")
        form.addRow(_lbl(t("payment_amount", "Payment Amount*: ")), self.spin_amount)

        self.cmb_method = QComboBox()
        self.cmb_method.addItems(["Cash", "Bank Transfer", "Cheque"])
        form.addRow(_lbl(t("payment_method", "Payment Method*: ")), self.cmb_method)

        self.date_payment = QDateEdit(QDate.currentDate())
        self.date_payment.setCalendarPopup(True)
        form.addRow(_lbl(t("payment_date", "Payment Date*: ")), self.date_payment)

        self.txt_notes = QLineEdit()
        self.txt_notes.setPlaceholderText("e.g. Settlement for stock batch / Cheque #")
        form.addRow(_lbl(t("notes", "Notes: ")), self.txt_notes)

        layout.addLayout(form)

        btns = QHBoxLayout()
        btns.addStretch()

        self.btn_cancel = QPushButton(t("btn_cancel", "Cancel"))
        self.btn_cancel.setObjectName("SecondaryButton")
        self.btn_cancel.clicked.connect(self.reject)
        btns.addWidget(self.btn_cancel)

        self.btn_save = QPushButton(t("btn_save_payment", "Record Payment"))
        self.btn_save.clicked.connect(self.save_payment)
        btns.addWidget(self.btn_save)

        layout.addLayout(btns)

        self.load_suppliers()

    def load_suppliers(self):
        with get_db_session() as session:
            self.cmb_supplier.clear()
            suppliers = session.query(Supplier).filter_by(is_active=True).order_by(Supplier.name.asc()).all()
            target_idx = 0
            for idx, s in enumerate(suppliers):
                self.cmb_supplier.addItem(s.name, s.id)
                if self.default_supplier_id and str(s.id) == str(self.default_supplier_id):
                    target_idx = idx

            if suppliers:
                self.cmb_supplier.setCurrentIndex(target_idx)
                self.on_supplier_changed()

    def on_supplier_changed(self):
        sid = self.cmb_supplier.currentData()
        if not sid:
            self.lbl_outstanding.setText("Rs. 0.00")
            return
        with get_db_session() as session:
            row = session.execute(
                text("SELECT you_owe FROM v_supplier_balances WHERE supplier_id = :sid;"),
                {"sid": sid}
            ).fetchone()
            owe = float(row[0] or 0) if row else 0.0
            cents = int(round(owe * 100))
            self.lbl_outstanding.setText(format_currency(cents))
            if owe > 0:
                self.spin_amount.setValue(owe)

    def save_payment(self):
        sid = self.cmb_supplier.currentData()
        if not sid:
            QMessageBox.warning(self, "Validation", "Please select a supplier.")
            return

        amt = self.spin_amount.value()
        if amt <= 0:
            QMessageBox.warning(self, "Validation", "Payment amount must be greater than zero.")
            return

        method_str = self.cmb_method.currentText()
        notes = self.txt_notes.text().strip() or None

        qdate = self.date_payment.date()
        pay_date = date(qdate.year(), qdate.month(), qdate.day())

        current_u = AuthService.get_current_user()
        acting_uid = current_u.user_id if current_u else execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")

        try:
            with get_db_session() as session:
                mid = session.execute(
                    text("SELECT method_id FROM payment_methods WHERE method_name ILIKE :m LIMIT 1;"),
                    {"m": method_str}
                ).scalar()

                session.execute(
                    text("SELECT pay_supplier(:uid, :sid, :amt, :mid, :pdate, :notes);"),
                    {
                        "uid": acting_uid,
                        "sid": sid,
                        "amt": Decimal(str(amt)),
                        "mid": mid,
                        "pdate": pay_date,
                        "notes": notes
                    }
                )
                session.commit()

            QMessageBox.information(
                self,
                "Payment Recorded",
                f"Successfully recorded payment of Rs. {amt:.2f} to supplier.\n\n"
                "The outstanding payable balance has been updated in PostgreSQL."
            )
            self.accept()
        except Exception as e:
            QMessageBox.critical(self, "Error", f"Failed to record supplier payment: {str(e)}")
