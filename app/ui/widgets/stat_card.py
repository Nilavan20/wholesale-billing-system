"""Dashboard statistic card widget with professional enterprise typography."""

from typing import Optional
from PySide6.QtWidgets import QFrame, QVBoxLayout, QLabel, QHBoxLayout, QWidget
from PySide6.QtCore import Qt


class StatCard(QFrame):
    """Clean, high-contrast KPI card matching modern ERP and executive dashboards."""

    def __init__(
        self,
        title: str,
        value: str = "Rs. 0.00",
        subtitle: str = "",
        accent_color: str = "#0284C7",
        parent: Optional[QWidget] = None,
    ):
        super().__init__(parent)
        self.accent_color = accent_color
        self.setProperty("class", "Card")
        self.setStyleSheet(f"""
            QFrame {{
                background-color: #FFFFFF;
                border: 1px solid #E2E8F0;
                border-radius: 12px;
            }}
            QFrame:hover {{
                border: 1px solid #CBD5E1;
            }}
        """)

        layout = QVBoxLayout(self)
        layout.setContentsMargins(18, 16, 18, 16)
        layout.setSpacing(6)

        # Top row: Title + Accent dot/badge
        top_row = QHBoxLayout()
        top_row.setContentsMargins(0, 0, 0, 0)

        self.title_label = QLabel(title.upper())
        self.title_label.setStyleSheet(
            "color: #64748B; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; border: none; background: transparent;"
        )
        top_row.addWidget(self.title_label)
        top_row.addStretch()

        self.accent_indicator = QLabel("●")
        self.accent_indicator.setStyleSheet(
            f"color: {accent_color}; font-size: 12px; border: none; background: transparent;"
        )
        top_row.addWidget(self.accent_indicator)
        layout.addLayout(top_row)

        # Main numeric KPI value
        self.value_label = QLabel(value)
        val_color = accent_color if accent_color in ("#16A34A", "#DC2626") else "#0F172A"
        self.value_label.setStyleSheet(
            f"color: {val_color}; font-size: 22px; font-weight: 800; border: none; background: transparent;"
        )
        layout.addWidget(self.value_label)

        # Subtitle / trend context
        self.sub_label = QLabel(subtitle if subtitle else "Real-time ledger summary")
        self.sub_label.setStyleSheet(
            "color: #64748B; font-size: 11.5px; font-weight: 500; border: none; background: transparent;"
        )
        layout.addWidget(self.sub_label)

    def update_value(self, value: str, subtitle: str = ""):
        self.value_label.setText(value)
        if subtitle:
            self.sub_label.setText(subtitle)
