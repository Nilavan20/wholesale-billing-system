"""Dialog for inspecting bill items, returning items, and cancelling bills."""

from decimal import Decimal
from PySide6.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QTableWidget, QTableWidgetItem, QHeaderView, QFrame, QMessageBox,
    QInputDialog, QSpinBox, QFormLayout, QLineEdit
)
from PySide6.QtCore import Qt
from sqlalchemy import text
from app.database.connection import get_db_session
from app.services.sales_service import SalesService
from app.utilities.currency import format_currency
from app.localization.translator import t


class ReturnItemDialog(QDialog):
    """Sub-dialog to return items from a specific sale line item."""
    def __init__(self, parent=None, item_name="", max_qty=1, unit_price=0.0):
        super().__init__(parent)
        self.setWindowTitle(f"Return Items: {item_name}")
        self.resize(400, 260)
        self.setStyleSheet("""
            QDialog { background-color: #FFFFFF; color: #0F172A; }
            QLabel { color: #0F172A; font-weight: 600; font-size: 13px; }
            QSpinBox, QLineEdit {
                background-color: #FFFFFF; color: #0F172A;
                border: 1.5px solid #CBD5E1; border-radius: 6px;
                padding: 6px 10px; font-size: 13px;
            }
        """)

        layout = QVBoxLayout(self)
        layout.setContentsMargins(20, 20, 20, 20)
        layout.setSpacing(12)

        form = QFormLayout()
        form.setSpacing(10)

        self.spin_qty = QSpinBox()
        self.spin_qty.setRange(1, max(1, max_qty))
        self.spin_qty.setValue(1)
        form.addRow(QLabel("Quantity to Return*:"), self.spin_qty)

        self.lbl_refund = QLabel(f"Rs. {unit_price:,.2f}")
        self.lbl_refund.setStyleSheet("color: #16A34A; font-weight: bold;")
        self.spin_qty.valueChanged.connect(lambda v: self.lbl_refund.setText(f"Rs. {float(v * unit_price):,.2f}"))
        form.addRow(QLabel("Credit Amount:"), self.lbl_refund)

        self.txt_reason = QLineEdit()
        self.txt_reason.setPlaceholderText("e.g. Customer returned unsold / excess stock")
        form.addRow(QLabel("Reason*:"), self.txt_reason)

        layout.addLayout(form)

        btns = QHBoxLayout()
        btns.addStretch()
        btn_cancel = QPushButton("Cancel")
        btn_cancel.setObjectName("SecondaryButton")
        btn_cancel.clicked.connect(self.reject)
        btns.addWidget(btn_cancel)

        btn_save = QPushButton("Confirm Return")
        btn_save.setStyleSheet("background-color: #0284C7; color: white; font-weight: bold; padding: 6px 14px; border-radius: 6px;")
        btn_save.clicked.connect(self.save)
        btns.addWidget(btn_save)
        layout.addLayout(btns)

    def save(self):
        reason = self.txt_reason.text().strip()
        if not reason:
            QMessageBox.warning(self, "Validation", "A clear reason is required for processing a return.")
            self.txt_reason.setFocus()
            return
        self.accept()

    def get_data(self):
        return self.spin_qty.value(), self.txt_reason.text().strip()


class BillDetailsDialog(QDialog):
    """View bill items, return items, or cancel the whole bill."""
    def __init__(self, parent=None, sale_id=None, sale_number=""):
        super().__init__(parent)
        self.sale_id = sale_id
        self.sale_number = sale_number

        self.setWindowTitle(f"Bill Details — {sale_number}")
        self.resize(850, 560)
        self.setStyleSheet("""
            QDialog { background-color: #FFFFFF; color: #0F172A; }
            QLabel { color: #0F172A; }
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

        # Header
        top_frame = QFrame()
        top_frame.setStyleSheet("background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px;")
        t_layout = QVBoxLayout(top_frame)
        t_layout.setSpacing(8)

        row1 = QHBoxLayout()
        v_info = QVBoxLayout()
        self.lbl_bill = QLabel(f"Bill #{sale_number}")
        self.lbl_bill.setStyleSheet("font-size: 18px; font-weight: bold; color: #0284C7;")
        self.lbl_customer = QLabel("Customer: -")
        self.lbl_customer.setStyleSheet("font-size: 13px; color: #334155; font-weight: 500;")
        v_info.addWidget(self.lbl_bill)
        v_info.addWidget(self.lbl_customer)
        row1.addLayout(v_info)
        row1.addStretch()

        self.lbl_orig_total = QLabel("Original Total: Rs. 0.00")
        self.lbl_orig_total.setStyleSheet("font-size: 14px; font-weight: 600; color: #475569;")
        row1.addWidget(self.lbl_orig_total)
        t_layout.addLayout(row1)

        row2 = QHBoxLayout()
        row2.setSpacing(16)
        self.lbl_ret_summary = QLabel("Returns: None (0 items)")
        self.lbl_ret_summary.setStyleSheet("font-size: 13px; color: #64748B;")
        self.lbl_net_bill = QLabel("Net Payable Bill: Rs. 0.00")
        self.lbl_net_bill.setStyleSheet("font-size: 15px; font-weight: bold; color: #0284C7;")
        self.lbl_cust_bal = QLabel("Customer Balance: Rs. 0.00")
        self.lbl_cust_bal.setStyleSheet("font-size: 13px; font-weight: 600; color: #DC2626;")

        row2.addWidget(self.lbl_ret_summary)
        row2.addStretch()
        row2.addWidget(self.lbl_net_bill)
        row2.addWidget(self.lbl_cust_bal)
        t_layout.addLayout(row2)

        layout.addWidget(top_frame)

        # Items Table
        self.table_items = QTableWidget()
        self.table_items.setColumnCount(8)
        self.table_items.setHorizontalHeaderLabels([
            "Item", "Batch", "Unit Price", "Sold Qty", "Returned", "Line Total", "Status", "Action"
        ])
        self.table_items.horizontalHeader().setSectionResizeMode(QHeaderView.Stretch)
        self.table_items.horizontalHeader().setSectionResizeMode(7, QHeaderView.ResizeToContents)
        layout.addWidget(self.table_items)

        # Action Buttons
        btns = QHBoxLayout()
        self.btn_cancel_sale = QPushButton("🚫 Cancel Entire Bill")
        self.btn_cancel_sale.setStyleSheet("background-color: #DC2626; color: white; font-weight: bold; padding: 6px 14px; border-radius: 6px;")
        self.btn_cancel_sale.clicked.connect(self.action_cancel_entire_sale)
        btns.addWidget(self.btn_cancel_sale)

        btns.addStretch()

        self.btn_close = QPushButton("Close")
        self.btn_close.clicked.connect(self.accept)
        btns.addWidget(self.btn_close)
        layout.addLayout(btns)

        self.load_items()

    def load_items(self):
        if not self.sale_id:
            return

        with get_db_session() as session:
            # Query sale info
            sale_row = session.execute(
                text("""
                    SELECT s.sale_number, s.sale_date, c.customer_name, s.total, s.status, s.customer_id, c.balance
                    FROM sales s
                    JOIN customers c ON c.customer_id = s.customer_id
                    WHERE s.sale_id = :sid
                """),
                {"sid": self.sale_id}
            ).fetchone()

            if sale_row:
                self.sale_number = sale_row[0]
                orig_total = Decimal(str(sale_row[3]))
                status_str = str(sale_row[4]).upper()
                cust_bal = Decimal(str(sale_row[6]))

                # Query returns summary for this sale
                ret_row = session.execute(
                    text("""
                        SELECT COALESCE(SUM(quantity), 0), COALESCE(SUM(credit_amount), 0)
                        FROM sale_returns
                        WHERE sale_id = :sid
                    """),
                    {"sid": self.sale_id}
                ).fetchone()

                ret_qty = int(ret_row[0]) if ret_row else 0
                ret_credit = Decimal(str(ret_row[1])) if ret_row else Decimal("0.00")
                net_bill = orig_total - ret_credit

                self.lbl_bill.setText(f"Bill #{sale_row[0]} ({sale_row[1]})")
                self.lbl_customer.setText(f"Customer: {sale_row[2]} | Status: {status_str}")
                self.lbl_orig_total.setText(f"Original Total: Rs. {orig_total:,.2f}")

                if ret_qty > 0:
                    self.lbl_ret_summary.setText(f"↩ Returned: {ret_qty} items (Credited: Rs. {ret_credit:,.2f})")
                    self.lbl_ret_summary.setStyleSheet("font-size: 13px; font-weight: bold; color: #D97706;")
                else:
                    self.lbl_ret_summary.setText("Returns: None (0 items returned)")
                    self.lbl_ret_summary.setStyleSheet("font-size: 13px; color: #64748B;")

                self.lbl_net_bill.setText(f"Net Payable Bill: Rs. {net_bill:,.2f}")
                bal_color = "#DC2626" if cust_bal > 0 else ("#16A34A" if cust_bal < 0 else "#475569")
                bal_prefix = "Customer Owes: " if cust_bal > 0 else ("Advance Balance: " if cust_bal < 0 else "Account Settled: ")
                self.lbl_cust_bal.setText(f"{bal_prefix}Rs. {abs(cust_bal):,.2f}")
                self.lbl_cust_bal.setStyleSheet(f"font-size: 13px; font-weight: 600; color: {bal_color};")

                if sale_row[4] == 'cancelled':
                    self.btn_cancel_sale.setEnabled(False)
                    self.btn_cancel_sale.setText("Bill Already Cancelled")

            # Query items from v_sale_item_details
            items = session.execute(
                text("""
                    SELECT item, batch_number, unit_price, quantity, returned_quantity, line_total, sale_item_id
                    FROM v_sale_item_details
                    WHERE sale_number = :num
                """),
                {"num": self.sale_number}
            ).fetchall()

            self.table_items.setRowCount(len(items))
            for row, it in enumerate(items):
                item_name = str(it[0])
                batch_no = str(it[1])
                unit_price = Decimal(str(it[2]))
                sold_qty = int(it[3])
                ret_qty = int(it[4])
                line_total = Decimal(str(it[5]))
                item_id = it[6]

                self.table_items.setItem(row, 0, QTableWidgetItem(item_name))
                self.table_items.setItem(row, 1, QTableWidgetItem(batch_no))
                self.table_items.setItem(row, 2, QTableWidgetItem(f"Rs. {unit_price:,.2f}"))
                self.table_items.setItem(row, 3, QTableWidgetItem(str(sold_qty)))
                self.table_items.setItem(row, 4, QTableWidgetItem(str(ret_qty)))
                self.table_items.setItem(row, 5, QTableWidgetItem(f"Rs. {line_total:,.2f}"))

                rem_qty = sold_qty - ret_qty
                status_text = "Returned" if rem_qty <= 0 else f"{rem_qty} Active"
                status_item = QTableWidgetItem(status_text)
                if rem_qty <= 0:
                    status_item.setForeground(Qt.gray)
                self.table_items.setItem(row, 6, status_item)

                btn_ret = QPushButton("↩ Return")
                btn_ret.setStyleSheet("background-color: #0284C7; color: white; border-radius: 4px; padding: 2px 8px; font-size: 11px;")
                if rem_qty > 0 and (sale_row and sale_row[4] != 'cancelled'):
                    btn_ret.clicked.connect(lambda _, iid=item_id, iname=item_name, mq=rem_qty, up=float(unit_price): self.action_return_item(iid, iname, mq, up))
                else:
                    btn_ret.setEnabled(False)
                self.table_items.setCellWidget(row, 7, btn_ret)

    def action_return_item(self, item_id, item_name, max_qty, unit_price):
        dlg = ReturnItemDialog(self, item_name=item_name, max_qty=max_qty, unit_price=unit_price)
        if dlg.exec():
            qty, reason = dlg.get_data()
            try:
                with get_db_session() as session:
                    SalesService.process_return(
                        session=session,
                        sale_item_id=item_id,
                        quantity=qty,
                        reason=reason
                    )
                QMessageBox.information(
                    self, "Return Processed",
                    f"Successfully returned {qty} bottles of '{item_name}'.\n"
                    f"Stock restored to batch and customer account credited."
                )
                self.load_items()
            except Exception as e:
                QMessageBox.critical(self, "Return Failed", f"Could not process return: {str(e)}")

    def action_cancel_entire_sale(self):
        reason, ok = QInputDialog.getText(
            self, "Cancel Bill",
            f"Are you sure you want to cancel bill #{self.sale_number}?\n\n"
            "This will restore all item stocks back to their original batches and reverse customer debt.\n"
            "Enter mandatory cancellation reason:"
        )
        if not ok or not reason.strip():
            if ok:
                QMessageBox.warning(self, "Validation", "Cancellation reason cannot be empty.")
            return

        try:
            with get_db_session() as session:
                SalesService.cancel_invoice(
                    session=session,
                    invoice_id=self.sale_id,
                    reason=reason.strip()
                )
            QMessageBox.information(
                self, "Bill Cancelled",
                f"Bill #{self.sale_number} has been cancelled successfully.\n"
                f"All batch stocks were restored and customer balance reversed."
            )
            self.load_items()
        except Exception as e:
            QMessageBox.critical(self, "Cancellation Failed", f"Could not cancel bill: {str(e)}")
