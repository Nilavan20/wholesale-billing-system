"""Expenses Recording, Safe Deletion, and Categorization Page."""

from PySide6.QtWidgets import (
    QWidget, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QTableWidget, QTableWidgetItem, QHeaderView, QFrame, QMessageBox
)
from PySide6.QtCore import Qt
from app.database.connection import get_db_session
from app.database.models.operations import Expense, ExpenseCategory
from app.services.expense_service import ExpenseService
from app.ui.dialogs.expense_dialog import ExpenseDialog
from app.utilities.currency import format_currency
from app.utilities.logger import logger
from app.localization.translator import t


class ExpensesPage(QWidget):
    def __init__(self, main_window, parent=None):
        super().__init__(parent)
        self.main_window = main_window

        main_layout = QVBoxLayout(self)
        main_layout.setContentsMargins(20, 20, 20, 20)
        main_layout.setSpacing(16)

        # Header
        top_bar = QHBoxLayout()
        header_text = QVBoxLayout()
        self.lbl_title = QLabel(t("expenses_title", "Operating Expenses Management"))
        self.lbl_title.setStyleSheet("font-size: 22px; font-weight: bold; color: #0F172A;")
        self.lbl_sub = QLabel(t("expenses_subtitle", "Record electricity, fuel, water treatment, salaries, vehicle repairs, and rent"))
        self.lbl_sub.setStyleSheet("color: #64748B; font-size: 13px;")
        header_text.addWidget(self.lbl_title)
        header_text.addWidget(self.lbl_sub)
        top_bar.addLayout(header_text)
        top_bar.addStretch()

        self.btn_add = QPushButton(t("btn_add_expense", "+ Add Expense"))
        self.btn_add.clicked.connect(self.action_add_expense)
        top_bar.addWidget(self.btn_add)

        self.btn_refresh = QPushButton(t("btn_refresh", "Refresh"))
        self.btn_refresh.setObjectName("SecondaryButton")
        self.btn_refresh.clicked.connect(self.load_expenses)
        top_bar.addWidget(self.btn_refresh)
        main_layout.addLayout(top_bar)

        # Table
        self.table_expenses = QTableWidget()
        self.table_expenses.setColumnCount(7)
        self.table_expenses.setHorizontalHeaderLabels([
            "Date", "Category", "Description", "Amount", "Method", "Payee", "Actions"
        ])
        exp_header = self.table_expenses.horizontalHeader()
        exp_header.setSectionResizeMode(QHeaderView.Interactive)
        exp_header.setSectionResizeMode(0, QHeaderView.ResizeToContents)
        exp_header.setSectionResizeMode(1, QHeaderView.ResizeToContents)
        exp_header.setSectionResizeMode(2, QHeaderView.Stretch)
        exp_header.setSectionResizeMode(3, QHeaderView.ResizeToContents)
        exp_header.setSectionResizeMode(4, QHeaderView.ResizeToContents)
        exp_header.setSectionResizeMode(5, QHeaderView.ResizeToContents)
        exp_header.setSectionResizeMode(6, QHeaderView.ResizeToContents)
        self.table_expenses.verticalHeader().setDefaultSectionSize(40)
        main_layout.addWidget(self.table_expenses)

        self.load_expenses()

    def retranslate_ui(self):
        """Update texts when language toggles."""
        self.lbl_title.setText(t("expenses_title", "Operating Expenses Management"))
        self.lbl_sub.setText(t("expenses_subtitle", "Record electricity, fuel, water treatment, salaries, vehicle repairs, and rent"))
        self.btn_add.setText(t("btn_add_expense", "+ Add Expense"))
        self.btn_refresh.setText(t("btn_refresh", "Refresh"))
        self.table_expenses.setHorizontalHeaderLabels([
            "Date", "Category", "Description", "Amount", "Method", "Payee", t("actions", "Actions")
        ])

    def load_expenses(self):
        try:
            with get_db_session() as session:
                expenses = (
                    session.query(Expense)
                    .join(ExpenseCategory, ExpenseCategory.id == Expense.category_id)
                    .order_by(Expense.date.desc(), Expense.id.desc())
                    .all()
                )
                self.table_expenses.setRowCount(len(expenses))
                for row, e in enumerate(expenses):
                    # Robust field extraction supporting PostgreSQL schema and hybrid properties
                    date_text = e.display_date if hasattr(e, "display_date") else (
                        e.date.strftime("%Y-%m-%d") if hasattr(e, "date") and hasattr(e.date, "strftime") else str(getattr(e, "date", "-"))
                    )
                    cat_name = e.category.name if (e.category and hasattr(e.category, "name")) else "-"
                    desc_text = e.description if hasattr(e, "description") and e.description else (getattr(e, "notes", None) or "-")

                    if hasattr(e, "amount_cents"):
                        amt_cents = e.amount_cents
                    else:
                        amt_cents = int(round(float(getattr(e, "amount", 0) or 0) * 100))
                    amt_text = format_currency(amt_cents)

                    method_text = e.payment_method if (hasattr(e, "payment_method") and e.payment_method) else "-"
                    payee_text = e.payee or "-" if hasattr(e, "payee") else "-"

                    self.table_expenses.setItem(row, 0, QTableWidgetItem(date_text))
                    self.table_expenses.setItem(row, 1, QTableWidgetItem(cat_name))
                    self.table_expenses.setItem(row, 2, QTableWidgetItem(desc_text))
                    self.table_expenses.setItem(row, 3, QTableWidgetItem(amt_text))
                    self.table_expenses.setItem(row, 4, QTableWidgetItem(method_text))
                    self.table_expenses.setItem(row, 5, QTableWidgetItem(payee_text))

                    # Actions button: Delete
                    btn_del = QPushButton("🗑 Delete")
                    btn_del.setProperty("class", "ActionBtnRemove")
                    btn_del.setToolTip("Delete this expense record")
                    btn_del.clicked.connect(
                        lambda _, eid=e.id, desc=desc_text, amt=amt_cents: self.action_delete_expense(eid, desc, amt)
                    )

                    btn_frame = QWidget()
                    b_layout = QHBoxLayout(btn_frame)
                    b_layout.setContentsMargins(4, 2, 4, 2)
                    b_layout.addWidget(btn_del)
                    self.table_expenses.setCellWidget(row, 6, btn_frame)
        except Exception as exc:
            logger.error(f"Failed to load expenses: {exc}", exc_info=True)
            self.table_expenses.setRowCount(0)
            QMessageBox.warning(
                self,
                t("error_title", "Expense Load Warning"),
                f"Could not load expense records from the database:\n{str(exc)}"
            )

    def action_add_expense(self):
        dlg = ExpenseDialog(self)
        if dlg.exec():
            self.load_expenses()

    def action_delete_expense(self, expense_id: int, description: str, amount_cents: int):
        amt_str = format_currency(amount_cents)
        prompt = f"{t('confirm_delete_exp', 'Are you sure you want to delete this expense record?')}\n\nAmount: {amt_str}\nDescription: {description or 'N/A'}"
        reply = QMessageBox.question(
            self,
            t("confirm_remove_title", "Confirm Removal"),
            prompt,
            QMessageBox.Yes | QMessageBox.No,
            QMessageBox.No
        )
        if reply == QMessageBox.Yes:
            try:
                ExpenseService.delete_expense(expense_id)
                QMessageBox.information(self, "Expense Deleted", "Expense record has been deleted successfully.")
                self.load_expenses()
            except Exception as e:
                QMessageBox.critical(self, "Error", f"Failed to delete expense: {str(e)}")
