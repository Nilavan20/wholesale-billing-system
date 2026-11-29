"""Customer Account Statement Dialog mapped directly to PostgreSQL v_customer_statement."""

from decimal import Decimal
from PySide6.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QTableWidget, QTableWidgetItem, QHeaderView, QFrame, QTextEdit
)
from PySide6.QtCore import Qt
from sqlalchemy import text
from app.database.connection import get_db_session
from app.utilities.currency import format_currency
from app.localization.translator import t


class CustomerStatementDialog(QDialog):
    def __init__(self, parent=None, customer_id=None, customer_name="Customer"):
        super().__init__(parent)
        self.customer_id = customer_id
        self.customer_name = customer_name

        self.setWindowTitle(f"Account Statement — {customer_name}")
        self.resize(850, 580)
        self.setStyleSheet("""
            QDialog {
                background-color: #FFFFFF;
                color: #0F172A;
            }
            QLabel {
                color: #0F172A;
            }
            QTableWidget {
                background-color: #FFFFFF;
                color: #0F172A;
                gridline-color: #E2E8F0;
                border: 1px solid #CBD5E1;
                border-radius: 6px;
            }
            QHeaderView::section {
                background-color: #F8FAFC;
                color: #475569;
                font-weight: bold;
                padding: 6px;
                border: none;
                border-bottom: 2px solid #CBD5E1;
            }
        """)

        layout = QVBoxLayout(self)
        layout.setContentsMargins(20, 20, 20, 20)
        layout.setSpacing(14)

        # Header info
        top_frame = QFrame()
        top_frame.setStyleSheet("background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 12px;")
        t_layout = QHBoxLayout(top_frame)

        v_info = QVBoxLayout()
        self.lbl_title = QLabel(f"Account Statement: {customer_name}")
        self.lbl_title.setStyleSheet("font-size: 18px; font-weight: bold; color: #0284C7;")
        v_info.addWidget(self.lbl_title)

        self.lbl_containers = QLabel("Containers Held: 0 returnable bottles")
        self.lbl_containers.setStyleSheet("color: #64748B; font-size: 13px;")
        v_info.addWidget(self.lbl_containers)
        t_layout.addLayout(v_info)
        t_layout.addStretch()

        self.lbl_balance = QLabel("Balance: Rs. 0.00")
        self.lbl_balance.setStyleSheet("font-size: 18px; font-weight: bold; color: #0F172A;")
        t_layout.addWidget(self.lbl_balance)

        layout.addWidget(top_frame)

        # Statement Table
        self.table = QTableWidget()
        self.table.setColumnCount(7)
        self.table.setHorizontalHeaderLabels([
            "Date & Time", "Type", "Details / Note", "Debit (+Rs.)", "Credit (-Rs.)", "Running Balance", "Staff"
        ])
        self.table.horizontalHeader().setSectionResizeMode(QHeaderView.Stretch)
        self.table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeToContents)
        self.table.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeToContents)
        self.table.horizontalHeader().setSectionResizeMode(6, QHeaderView.ResizeToContents)
        layout.addWidget(self.table)

        # Action Buttons
        btns = QHBoxLayout()
        btns.addStretch()

        self.btn_print = QPushButton("🖨 Print / Export Text")
        self.btn_print.setObjectName("SecondaryButton")
        self.btn_print.clicked.connect(self.export_text_statement)
        btns.addWidget(self.btn_print)

        self.btn_close = QPushButton("Close")
        self.btn_close.clicked.connect(self.accept)
        btns.addWidget(self.btn_close)
        layout.addLayout(btns)

        self.load_statement()

    def load_statement(self):
        if not self.customer_id:
            return

        with get_db_session() as session:
            # Query balance and note from v_customer_balances
            b_row = session.execute(
                text("SELECT balance_note, amount, balance FROM v_customer_balances WHERE customer_id = :cid;"),
                {"cid": self.customer_id}
            ).fetchone()
            if b_row:
                note, amt, raw_bal = b_row[0], Decimal(str(b_row[1])), Decimal(str(b_row[2]))
                if raw_bal > 0:
                    self.lbl_balance.setText(f"Customer owes you: Rs. {amt:,.2f}")
                    self.lbl_balance.setStyleSheet("font-size: 18px; font-weight: bold; color: #DC2626;")
                elif raw_bal < 0:
                    self.lbl_balance.setText(f"You owe customer: Rs. {amt:,.2f} (Advance)")
                    self.lbl_balance.setStyleSheet("font-size: 18px; font-weight: bold; color: #16A34A;")
                else:
                    self.lbl_balance.setText("Account Settled: Rs. 0.00")
                    self.lbl_balance.setStyleSheet("font-size: 18px; font-weight: bold; color: #0284C7;")

            # Query containers held from v_customer_containers
            c_rows = session.execute(
                text("SELECT container, held FROM v_customer_containers WHERE customer_id = :cid;"),
                {"cid": self.customer_id}
            ).fetchall()
            if c_rows:
                c_str = ", ".join([f"{r[0]}: {r[1]} held" for r in c_rows])
                self.lbl_containers.setText(f"Containers Held: {c_str}")
            else:
                self.lbl_containers.setText("Containers Held: 0 returnable bottles")

            # Query v_customer_statement
            stmt_rows = session.execute(
                text("""
                    SELECT entry_time, entry_type, note, debit, credit, running_balance, entered_by
                    FROM v_customer_statement
                    WHERE customer_id = :cid
                    ORDER BY entry_time ASC;
                """),
                {"cid": self.customer_id}
            ).fetchall()

            self.statement_data = stmt_rows
            self.table.setRowCount(len(stmt_rows))

            for row, r in enumerate(stmt_rows):
                dt_str = r[0].strftime("%Y-%m-%d %H:%M") if r[0] else "-"
                t_type = str(r[1]).capitalize()
                note = str(r[2] or "-")
                debit = Decimal(str(r[3] or 0))
                credit = Decimal(str(r[4] or 0))
                running = Decimal(str(r[5] or 0))
                staff = str(r[6] or "System")

                self.table.setItem(row, 0, QTableWidgetItem(dt_str))
                self.table.setItem(row, 1, QTableWidgetItem(t_type))
                self.table.setItem(row, 2, QTableWidgetItem(note))

                d_item = QTableWidgetItem(f"Rs. {debit:,.2f}" if debit > 0 else "-")
                d_item.setTextAlignment(Qt.AlignRight | Qt.AlignVCenter)
                if debit > 0:
                    d_item.setForeground(Qt.red)
                self.table.setItem(row, 3, d_item)

                c_item = QTableWidgetItem(f"Rs. {credit:,.2f}" if credit > 0 else "-")
                c_item.setTextAlignment(Qt.AlignRight | Qt.AlignVCenter)
                if credit > 0:
                    c_item.setForeground(Qt.darkGreen)
                self.table.setItem(row, 4, c_item)

                r_item = QTableWidgetItem(f"Rs. {running:,.2f}")
                r_item.setTextAlignment(Qt.AlignRight | Qt.AlignVCenter)
                r_font = r_item.font()
                r_font.setBold(True)
                r_item.setFont(r_font)
                self.table.setItem(row, 5, r_item)

                self.table.setItem(row, 6, QTableWidgetItem(staff))

    def export_text_statement(self):
        """Export printable text statement for customer."""
        lines = [
            "================================================================",
            f"             CUSTOMER ACCOUNT STATEMENT                         ",
            "================================================================",
            f"Customer:    {self.customer_name}",
            f"{self.lbl_balance.text()}",
            f"{self.lbl_containers.text()}",
            "----------------------------------------------------------------",
            f"{'Date':<17} {'Type':<12} {'Debit':>12} {'Credit':>12} {'Balance':>14}",
            "----------------------------------------------------------------",
        ]
        if hasattr(self, "statement_data"):
            for r in self.statement_data:
                dt_str = r[0].strftime("%Y-%m-%d %H:%M") if r[0] else "-"
                t_type = str(r[1])[:11]
                debit = f"Rs.{float(r[3] or 0):,.2f}" if float(r[3] or 0) > 0 else "-"
                credit = f"Rs.{float(r[4] or 0):,.2f}" if float(r[4] or 0) > 0 else "-"
                running = f"Rs.{float(r[5] or 0):,.2f}"
                lines.append(f"{dt_str:<17} {t_type:<12} {debit:>12} {credit:>12} {running:>14}")

        lines.extend([
            "================================================================",
            "Thank you for your business!",
            "================================================================"
        ])

        dlg = QDialog(self)
        dlg.setWindowTitle("Printable Statement")
        dlg.resize(600, 500)
        d_layout = QVBoxLayout(dlg)
        txt = QTextEdit()
        txt.setReadOnly(True)
        txt.setFontFamily("Consolas")
        txt.setText("\n".join(lines))
        d_layout.addWidget(txt)
        dlg.exec()
