"""Authentication, User, Session, and Business Profile models."""

import json
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional, Dict, Any
from sqlalchemy import Column, String, Boolean, DateTime, Text, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship, synonym
from sqlalchemy.ext.hybrid import hybrid_property
from app.database.connection import Base
from app.config.settings import DATA_DIR
from app.config.constants import UserRole
from app.utilities.dates import now_colombo
from app.utilities.logger import logger

PROFILE_FILE = DATA_DIR / "business_profile.json"


class BusinessProfile:
    """Desktop user settings and business profile details."""
    def __init__(self, **kwargs):
        self.id = 1
        self.business_name = kwargs.get("business_name", "Pure Life Water Distribution")
        self.address = kwargs.get("address", "123 Main Street, Colombo, Sri Lanka")
        self.phone = kwargs.get("phone", "+94 11 234 5678")
        self.email = kwargs.get("email", "info@watermanager.lk")
        self.logo_path = kwargs.get("logo_path", None)
        self.currency = kwargs.get("currency", "Rs.")
        self.invoice_prefix = kwargs.get("invoice_prefix", "INV-")
        self.receipt_prefix = kwargs.get("receipt_prefix", "RCP-")
        self.purchase_prefix = kwargs.get("purchase_prefix", "PUR-")
        self.language = kwargs.get("language", "en")
        self.bottle_deposit_cents = int(kwargs.get("bottle_deposit_cents", 150000))
        self.allow_below_cost_sales = bool(kwargs.get("allow_below_cost_sales", True))
        self.credit_limit_policy = kwargs.get("credit_limit_policy", "WARN")
        self.default_payment_allocation = kwargs.get("default_payment_allocation", "CURRENT_INVOICE")
        self.auto_login_enabled = bool(kwargs.get("auto_login_enabled", True))
        self.last_backup_at = kwargs.get("last_backup_at", None)
        self.backup_folder = kwargs.get("backup_folder", None)
        self.is_setup_completed = bool(kwargs.get("is_setup_completed", True))

    def to_dict(self) -> Dict[str, Any]:
        return {
            "business_name": self.business_name,
            "address": self.address,
            "phone": self.phone,
            "email": self.email,
            "logo_path": self.logo_path,
            "currency": self.currency,
            "invoice_prefix": self.invoice_prefix,
            "receipt_prefix": self.receipt_prefix,
            "purchase_prefix": self.purchase_prefix,
            "language": self.language,
            "bottle_deposit_cents": self.bottle_deposit_cents,
            "allow_below_cost_sales": self.allow_below_cost_sales,
            "credit_limit_policy": self.credit_limit_policy,
            "default_payment_allocation": self.default_payment_allocation,
            "auto_login_enabled": self.auto_login_enabled,
            "last_backup_at": str(self.last_backup_at) if self.last_backup_at else None,
            "backup_folder": self.backup_folder,
            "is_setup_completed": self.is_setup_completed,
        }

    def save(self) -> None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        try:
            with open(PROFILE_FILE, "w", encoding="utf-8") as f:
                json.dump(self.to_dict(), f, indent=2)
        except Exception as e:
            logger.error(f"Failed to save business profile to {PROFILE_FILE}: {e}")


_cached_profile: Optional[BusinessProfile] = None


def get_business_profile() -> BusinessProfile:
    """Retrieve the cached or persisted BusinessProfile."""
    global _cached_profile
    if _cached_profile is not None:
        return _cached_profile
    if PROFILE_FILE.exists():
        try:
            with open(PROFILE_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                _cached_profile = BusinessProfile(**data)
                return _cached_profile
        except Exception as e:
            logger.error(f"Error reading business profile: {e}")
    _cached_profile = BusinessProfile()
    return _cached_profile


def save_business_profile(prof: BusinessProfile) -> None:
    """Persist the given BusinessProfile."""
    global _cached_profile
    _cached_profile = prof
    prof.save()


class User(Base):
    """Authoritative user model mapped to PostgreSQL app_users table."""
    __tablename__ = "app_users"

    user_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    full_name = Column(String(150), nullable=False)
    username = Column(String(50), unique=True, nullable=False, index=True)
    user_role = Column(String(20), nullable=False)
    pin_hash = Column(Text, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=now_colombo, onupdate=now_colombo, nullable=False)

    id = synonym("user_id")
    password_hash = synonym("pin_hash")

    @hybrid_property
    def role(self) -> str:
        return (self.user_role or "employee").upper()

    @role.setter
    def role(self, val: str):
        self.user_role = (val or "employee").lower()

    @role.expression
    def role(cls):
        from sqlalchemy import func
        return func.upper(cls.user_role)

    # Runtime and session fields for UI compatibility
    _failed_attempts_store: Dict[str, int] = {}
    _locked_until_store: Dict[str, Optional[datetime]] = {}
    _remember_tokens_store: Dict[str, Optional[str]] = {}
    _last_login_store: Dict[str, Optional[datetime]] = {}

    @property
    def failed_login_attempts(self) -> int:
        return User._failed_attempts_store.get(str(self.username), 0)

    @failed_login_attempts.setter
    def failed_login_attempts(self, val: int):
        User._failed_attempts_store[str(self.username)] = val

    @property
    def locked_until(self) -> Optional[datetime]:
        return User._locked_until_store.get(str(self.username))

    @locked_until.setter
    def locked_until(self, val: Optional[datetime]):
        User._locked_until_store[str(self.username)] = val

    @property
    def remember_token(self) -> Optional[str]:
        return User._remember_tokens_store.get(str(self.username))

    @remember_token.setter
    def remember_token(self, val: Optional[str]):
        User._remember_tokens_store[str(self.username)] = val

    @property
    def last_login(self) -> Optional[datetime]:
        return User._last_login_store.get(str(self.username))

    @last_login.setter
    def last_login(self, val: Optional[datetime]):
        User._last_login_store[str(self.username)] = val


class UserSession(Base):
    """User login sessions mapped to PostgreSQL user_sessions table."""
    __tablename__ = "user_sessions"

    session_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=False)
    signed_in_at = Column(DateTime(timezone=True), default=now_colombo, nullable=False)
    signed_out_at = Column(DateTime(timezone=True), nullable=True)
    sign_out_reason = Column(String(30), nullable=True)

    user = relationship("User")


class ActivityLog(Base):
    """Activity log records mapped to PostgreSQL activity_log table."""
    __tablename__ = "activity_log"

    activity_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("app_users.user_id"), nullable=False)
    session_id = Column(UUID(as_uuid=True), ForeignKey("user_sessions.session_id"), nullable=True)
    action_time = Column(DateTime(timezone=True), default=now_colombo, nullable=False)
    action_type = Column(String(50), nullable=False)
    description = Column(Text, nullable=False)
    reference_type = Column(String(50), nullable=True)
    reference_id = Column(UUID(as_uuid=True), nullable=True)

    user = relationship("User")

    id = synonym("activity_id")
    timestamp = synonym("action_time")

    def __init__(self, **kwargs):
        super().__init__()
        from app.database.connection import execute_scalar
        u_name = kwargs.pop("user_name", None)
        u_role = kwargs.pop("role", None)
        r_reason = kwargs.pop("reason", None)
        e_name = kwargs.pop("entity_name", None)
        e_id = kwargs.pop("entity_id", None)
        r_no = kwargs.pop("reference_no", None)
        kwargs.pop("old_values", None)
        kwargs.pop("new_values", None)

        self._user_name = u_name
        self._role = u_role
        self._reason = r_reason
        self._entity_name = e_name
        self._entity_id = e_id
        self._reference_no = r_no

        uid = kwargs.pop("user_id", None)
        if not uid:
            uid = execute_scalar("SELECT user_id FROM app_users WHERE user_role IN ('owner', 'manager') LIMIT 1;")
        if uid:
            self.user_id = uid

        if not kwargs.get("description"):
            parts = []
            if e_name:
                parts.append(f"{e_name}")
            if r_no:
                parts.append(f"Ref:{r_no}")
            if r_reason:
                parts.append(f"{r_reason}")
            self.description = " | ".join(parts) if parts else (kwargs.get("action_type") or "Activity")

        if not kwargs.get("reference_type") and e_name:
            self.reference_type = str(e_name)[:50]

        if not kwargs.get("action_type"):
            self.action_type = "GENERAL"

        for k, v in kwargs.items():
            setattr(self, k, v)

    @property
    def user_name(self) -> str:
        if getattr(self, "_user_name", None):
            return self._user_name
        return self.user.full_name if self.user else "System"

    @user_name.setter
    def user_name(self, val: str):
        self._user_name = val

    @property
    def role(self) -> str:
        if getattr(self, "_role", None):
            return self._role
        return self.user.role if self.user else "SYSTEM"

    @role.setter
    def role(self, val: str):
        self._role = val

    @property
    def entity_name(self) -> str:
        if getattr(self, "_entity_name", None):
            return self._entity_name
        return self.reference_type or "Record"

    @entity_name.setter
    def entity_name(self, val: str):
        self._entity_name = val

    @property
    def entity_id(self):
        if getattr(self, "_entity_id", None):
            return self._entity_id
        return str(self.reference_id)[:8] if self.reference_id else ""

    @entity_id.setter
    def entity_id(self, val):
        self._entity_id = val

    @property
    def reference_no(self) -> str:
        if getattr(self, "_reference_no", None):
            return self._reference_no
        return str(self.reference_id)[:8].upper() if self.reference_id else "-"

    @reference_no.setter
    def reference_no(self, val: str):
        self._reference_no = val

    @property
    def reason(self) -> str:
        if getattr(self, "_reason", None):
            return self._reason
        return self.description or "-"

    @reason.setter
    def reason(self, val: str):
        self._reason = val

    @staticmethod
    def log_action(*args, **kwargs):
        from app.services.audit_service import AuditService
        return AuditService.log_action(*args, **kwargs)


AuditLog = ActivityLog


class SystemSetting:
    """Placeholder for backward compatibility."""
    def __init__(self, key: str = "", value: str = "", description: str = ""):
        self.key = key
        self.value = value
        self.description = description
