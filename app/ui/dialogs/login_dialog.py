"""Professional, secure login dialog for user authentication and session startup."""

import sys
from PySide6.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QLineEdit,
    QPushButton, QFrame, QCheckBox, QTabWidget, QWidget, QMessageBox
)
from PySide6.QtCore import Qt
from app.database.connection import get_db_session
from app.services.auth_service import AuthService
from app.localization.translator import t
from app.config.settings import APP_NAME


class LoginDialog(QDialog):
    """
    Modal login dialog requiring valid credentials before accessing the main terminal.
    Supports Username + Password/PIN or Quick PIN sign-in.
    """
    def __init__(self, parent=None, is_switch_user: bool = False):
        super().__init__(parent)
        self.is_switch_user = is_switch_user
        self.authenticated_user = None

        self.setWindowTitle(f"Sign In — {APP_NAME}")
        self.setFixedWidth(460)
        self.setModal(True)
        self.setStyleSheet("""
            QDialog {
                background-color: #F8FAFC;
                color: #0F172A;
            }
            QLabel {
                color: #0F172A;
                font-size: 13px;
            }
            QLineEdit {
                background-color: #FFFFFF;
                color: #0F172A;
                border: 1.5px solid #CBD5E1;
                border-radius: 8px;
                padding: 10px 12px;
                font-size: 14px;
            }
            QLineEdit:focus {
                border-color: #0284C7;
                background-color: #FFFFFF;
            }
            QTabWidget::pane {
                border: 1px solid #E2E8F0;
                border-radius: 8px;
                background-color: #FFFFFF;
                padding: 16px;
            }
            QTabBar::tab {
                background-color: #E2E8F0;
                color: #475569;
                padding: 8px 16px;
                font-weight: 600;
                font-size: 13px;
                border-top-left-radius: 6px;
                border-top-right-radius: 6px;
                margin-right: 4px;
            }
            QTabBar::tab:selected {
                background-color: #FFFFFF;
                color: #0284C7;
                border-bottom: 2px solid #0284C7;
            }
        """)

        layout = QVBoxLayout(self)
        layout.setContentsMargins(28, 28, 28, 28)
        layout.setSpacing(16)

        # Header branding
        lbl_logo = QLabel(f"💧 {APP_NAME}")
        lbl_logo.setStyleSheet("font-size: 18px; font-weight: bold; color: #0284C7;")
        lbl_logo.setAlignment(Qt.AlignCenter)
        layout.addWidget(lbl_logo)

        self.lbl_subtitle = QLabel(
            t("login_switch_user", "Switch User / Sign In to Terminal") if is_switch_user
            else t("login_welcome", "Wholesale Billing & Stock Management System")
        )
        self.lbl_subtitle.setStyleSheet("color: #64748B; font-size: 13px; margin-bottom: 4px;")
        self.lbl_subtitle.setAlignment(Qt.AlignCenter)
        layout.addWidget(self.lbl_subtitle)

        # Tab Widget for Login Methods
        self.tabs = QTabWidget()

        # Tab 1: Username & Password / PIN
        tab_user = QWidget()
        l_user = QVBoxLayout(tab_user)
        l_user.setSpacing(12)

        lbl_u = QLabel(t("username", "Username:"))
        lbl_u.setStyleSheet("font-weight: 600; color: #334155;")
        self.txt_username = QLineEdit()
        self.txt_username.setPlaceholderText("Enter username")
        l_user.addWidget(lbl_u)
        l_user.addWidget(self.txt_username)

        lbl_p = QLabel(t("password_or_pin", "Password or PIN:"))
        lbl_p.setStyleSheet("font-weight: 600; color: #334155;")
        self.txt_password = QLineEdit()
        self.txt_password.setEchoMode(QLineEdit.Password)
        self.txt_password.setPlaceholderText("••••••••")
        l_user.addWidget(lbl_p)
        l_user.addWidget(self.txt_password)

        self.tabs.addTab(tab_user, t("tab_credentials", "Username & Password"))

        # Tab 2: Quick PIN Sign In
        tab_pin = QWidget()
        l_pin = QVBoxLayout(tab_pin)
        l_pin.setSpacing(12)

        lbl_pin_prompt = QLabel(t("enter_quick_pin", "Enter 4-digit PIN:"))
        lbl_pin_prompt.setStyleSheet("font-weight: 600; color: #334155;")
        self.txt_quick_pin = QLineEdit()
        self.txt_quick_pin.setEchoMode(QLineEdit.Password)
        self.txt_quick_pin.setPlaceholderText("••••")
        self.txt_quick_pin.setAlignment(Qt.AlignCenter)
        self.txt_quick_pin.setStyleSheet("""
            QLineEdit {
                font-size: 20px;
                font-weight: bold;
                letter-spacing: 6px;
                padding: 10px;
            }
        """)
        l_pin.addWidget(lbl_pin_prompt)
        l_pin.addWidget(self.txt_quick_pin)

        self.tabs.addTab(tab_pin, t("tab_quick_pin", "Quick PIN"))
        layout.addWidget(self.tabs)

        # Remember Me Option (disabled by default)
        self.chk_remember = QCheckBox(t("remember_this_pc", "Remember login on this computer"))
        self.chk_remember.setStyleSheet("color: #475569; font-size: 13px; margin-top: 4px;")
        layout.addWidget(self.chk_remember)

        # Error Banner
        self.lbl_error = QLabel("")
        self.lbl_error.setStyleSheet("""
            color: #DC2626;
            background-color: #FEF2F2;
            border: 1px solid #FECACA;
            border-radius: 6px;
            padding: 8px 12px;
            font-size: 12px;
            font-weight: 500;
        """)
        self.lbl_error.setWordWrap(True)
        self.lbl_error.setVisible(False)
        layout.addWidget(self.lbl_error)

        # Action Buttons
        btn_layout = QHBoxLayout()
        btn_layout.setSpacing(10)

        self.btn_cancel = QPushButton(t("btn_cancel", "Cancel") if is_switch_user else t("btn_exit", "Exit"))
        self.btn_cancel.setObjectName("SecondaryButton")
        self.btn_cancel.setStyleSheet("""
            QPushButton {
                background-color: #FFFFFF;
                color: #475569;
                border: 1px solid #CBD5E1;
                border-radius: 8px;
                padding: 10px 18px;
                font-weight: 600;
                font-size: 13px;
            }
            QPushButton:hover {
                background-color: #F1F5F9;
                color: #0F172A;
            }
        """)
        self.btn_cancel.clicked.connect(self.reject)
        btn_layout.addWidget(self.btn_cancel)

        self.btn_login = QPushButton(t("btn_sign_in", "Sign In →"))
        self.btn_login.setStyleSheet("""
            QPushButton {
                background-color: #0284C7;
                color: #FFFFFF;
                border: none;
                border-radius: 8px;
                padding: 10px 24px;
                font-weight: bold;
                font-size: 14px;
            }
            QPushButton:hover {
                background-color: #0369A1;
            }
        """)
        self.btn_login.clicked.connect(self.attempt_login)
        btn_layout.addWidget(self.btn_login)
        layout.addLayout(btn_layout)

        # Connect Enter Key in inputs
        self.txt_username.returnPressed.connect(self.attempt_login)
        self.txt_password.returnPressed.connect(self.attempt_login)
        self.txt_quick_pin.returnPressed.connect(self.attempt_login)

    def attempt_login(self):
        self.lbl_error.setVisible(False)
        remember = self.chk_remember.isChecked()

        # Check which tab is active
        if self.tabs.currentIndex() == 0:
            username = self.txt_username.text().strip()
            password = self.txt_password.text().strip()
            if not username:
                self.show_error("Please enter your username.")
                self.txt_username.setFocus()
                return
            if not password:
                self.show_error("Please enter your password or PIN.")
                self.txt_password.setFocus()
                return

            with get_db_session() as session:
                ok, user, msg = AuthService.verify_credentials(
                    session=session,
                    username_or_pin=username,
                    password=password,
                    remember_me=remember
                )
        else:
            pin = self.txt_quick_pin.text().strip()
            if not pin:
                self.show_error("Please enter your PIN.")
                self.txt_quick_pin.setFocus()
                return

            with get_db_session() as session:
                ok, user, msg = AuthService.verify_credentials(
                    session=session,
                    username_or_pin=pin,
                    password=None,
                    remember_me=remember
                )

        if ok and user:
            self.authenticated_user = user
            AuthService.set_current_user(user)
            self.accept()
        else:
            self.show_error(msg or "Invalid credentials. Please verify and try again.")
            if self.tabs.currentIndex() == 0:
                self.txt_password.selectAll()
                self.txt_password.setFocus()
            else:
                self.txt_quick_pin.selectAll()
                self.txt_quick_pin.setFocus()

    def show_error(self, message: str):
        self.lbl_error.setText(f"⚠ {message}")
        self.lbl_error.setVisible(True)
