"""Application Entry Point for Water Business Manager."""

import sys
import os
from pathlib import Path

# Add project root to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent))

from PySide6.QtWidgets import QApplication, QMessageBox, QDialog
from PySide6.QtGui import QIcon
from PySide6.QtCore import Qt, QCoreApplication
from PySide6.QtNetwork import QLocalServer, QLocalSocket
from app.config.settings import APP_NAME, APP_VERSION, APP_AUTHOR, DATABASE_URL, ASSETS_DIR
from app.database.connection import get_engine, check_database_connectivity, check_database_integrity, get_db_session
from app.database.migrations.migration_manager import init_database
from app.services.auth_service import AuthService
from app.ui.dialogs.login_dialog import LoginDialog
from app.ui.main_window import MainWindow
from app.ui.theme import apply_app_theme
from app.utilities.logger import logger


def ensure_single_instance(app_id: str = "WaterBusinessManagerSingleInstanceLock"):
    """Prevent multiple instances from accidentally corrupting the local SQLite database."""
    socket = QLocalSocket()
    socket.connectToServer(app_id)
    if socket.waitForConnected(500):
        # An instance is already running
        return None
    server = QLocalServer()
    # Remove stale socket if present
    QLocalServer.removeServer(app_id)
    if not server.listen(app_id):
        logger.warning("Could not create single-instance socket server.")
    return server


def main():
    # Enable High DPI scaling
    QCoreApplication.setAttribute(Qt.AA_EnableHighDpiScaling, True)
    QCoreApplication.setAttribute(Qt.AA_UseHighDpiPixmaps, True)

    app = QApplication(sys.argv)
    app.setApplicationName(APP_NAME)
    app.setApplicationVersion(APP_VERSION)
    app.setOrganizationName(APP_AUTHOR)

    # Set application icon
    icon_path = ASSETS_DIR / "icon.ico"
    if not icon_path.exists():
        icon_path = ASSETS_DIR / "icon.png"
    if icon_path.exists():
        app.setWindowIcon(QIcon(str(icon_path)))

    # Apply unified light theme and high-contrast palette across entire application
    apply_app_theme(app)

    # Single instance check
    instance_server = ensure_single_instance()
    if instance_server is None:
        QMessageBox.warning(
            None,
            "Already Running",
            "Water Business Manager is already open and running on this computer.\n"
            "Only one active instance can be open at a time to protect your database."
        )
        sys.exit(0)

    try:
        # Verify PostgreSQL database connectivity and initialize default master data
        if not check_database_connectivity():
            masked_url = get_engine().url.render_as_string(hide_password=True)
            logger.critical(f"Cannot reach PostgreSQL database at {masked_url}")
            QMessageBox.critical(
                None,
                "Database Connection Error",
                f"Unable to connect to the authoritative PostgreSQL database at:\n{masked_url}\n\n"
                f"Please verify that PostgreSQL 18 is running locally on port 5432."
            )
            sys.exit(1)

        engine = get_engine()
        init_database(engine, seed_defaults=True)
    except Exception as e:
        logger.critical(f"Failed to initialize database: {e}", exc_info=True)
        try:
            masked_url = get_engine().url.render_as_string(hide_password=True)
        except Exception:
            masked_url = "localhost:5432"
        QMessageBox.critical(
            None,
            "Database Initialization Error",
            f"Unable to initialize database at:\n{masked_url}\n\nTechnical details:\n{str(e)}"
        )
        sys.exit(1)

    # Check if a remembered session exists on this machine; otherwise prompt for login
    authenticated = False
    with get_db_session() as session:
        ok, user, _ = AuthService.try_auto_login(session)
        if ok and user:
            AuthService.set_current_user(user)
            authenticated = True

    if not authenticated:
        login_dlg = LoginDialog()
        if login_dlg.exec() != QDialog.Accepted or not AuthService.get_current_user():
            logger.info("Application closed at login prompt.")
            sys.exit(0)

    # Create and display Main Window in full screen / maximized view
    window = MainWindow()
    window.showMaximized()

    # Trigger first-time setup wizard if needed
    window.check_first_time_setup()

    sys.exit(app.exec())


if __name__ == "__main__":
    main()
