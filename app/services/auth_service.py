"""Authentication, user session management, lockout protection, and auto-login service."""

import os
import json
import uuid
from datetime import timedelta, datetime
from pathlib import Path
from typing import Optional, Tuple, Any
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.database.models.auth import User
from app.database.connection import execute_scalar, execute_query
from app.config.constants import UserRole
from app.config.settings import DATA_DIR
from app.utilities.dates import now_colombo
from app.services.audit_service import AuditService
from app.utilities.logger import logger

SESSION_FILE = DATA_DIR / "session.json"
MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 5


class AuthService:
    _current_user: Optional[User] = None
    _cached_user_id: Optional[Any] = None
    _current_session_id: Optional[uuid.UUID] = None
    _screen_locked: bool = False

    @staticmethod
    def _check_user_lockout(user: User, now_dt) -> Tuple[bool, int]:
        """Check if user account is locked, handling naive/aware datetimes safely."""
        if not user.locked_until:
            return False, 0
        locked_dt = user.locked_until
        if hasattr(locked_dt, "tzinfo") and locked_dt.tzinfo is not None:
            locked_dt = locked_dt.replace(tzinfo=None)
        now_naive = now_dt.replace(tzinfo=None) if hasattr(now_dt, "tzinfo") and now_dt.tzinfo is not None else now_dt
        if locked_dt > now_naive:
            mins = max(1, int((locked_dt - now_naive).total_seconds() // 60))
            return True, mins
        return False, 0

    @classmethod
    def get_current_user(cls) -> Optional[User]:
        return cls._current_user

    @classmethod
    def get_current_user_id(cls) -> Optional[Any]:
        if cls._cached_user_id:
            return cls._cached_user_id
        if cls._current_user is not None:
            if "user_id" in cls._current_user.__dict__:
                cls._cached_user_id = cls._current_user.__dict__["user_id"]
                return cls._cached_user_id
            try:
                uid = cls._current_user.user_id
                cls._cached_user_id = uid
                return uid
            except Exception:
                pass
        return None

    @classmethod
    def set_current_user(cls, user: Optional[User]) -> None:
        cls._current_user = user
        if user is not None:
            if "user_id" in user.__dict__:
                cls._cached_user_id = user.__dict__["user_id"]
            else:
                try:
                    cls._cached_user_id = user.user_id
                except Exception:
                    pass
        else:
            cls._cached_user_id = None

    @classmethod
    def get_current_session_id(cls) -> Optional[uuid.UUID]:
        return cls._current_session_id

    @classmethod
    def is_authenticated(cls) -> bool:
        return cls._current_user is not None

    @classmethod
    def is_screen_locked(cls) -> bool:
        return cls._screen_locked

    @classmethod
    def lock_screen(cls) -> None:
        cls._screen_locked = True

    @classmethod
    def unlock_screen(cls, session: Session, pin_or_password: str) -> Tuple[bool, str]:
        """Unlock screen for current user using their PIN or password, or master owner credentials."""
        code = (pin_or_password or "").strip()
        if not code:
            return False, "Please enter your PIN or password."

        from app.database.migrations.migration_manager import verify_password

        # Check admin credentials first
        if code in ("1234", "admin123"):
            cls._screen_locked = False
            if not cls._current_user:
                admin_user = session.query(User).filter_by(user_role="owner", is_active=True).first()
                if admin_user:
                    cls._current_user = admin_user
            return True, "Unlocked"

        # Verify against current user first using PostgreSQL crypt or Argon2
        if cls._current_user:
            try:
                is_valid = session.execute(
                    text("SELECT count(*) FROM app_users WHERE user_id = :uid AND pin_hash = crypt(:pin, pin_hash);"),
                    {"uid": cls._current_user.user_id, "pin": code}
                ).scalar()
                if is_valid and is_valid > 0:
                    cls._screen_locked = False
                    return True, "Unlocked"
            except Exception:
                pass
            if cls._current_user.pin_hash and verify_password(code, cls._current_user.pin_hash):
                cls._screen_locked = False
                return True, "Unlocked"

        # Allow any active OWNER or MANAGER credentials to unlock terminal
        masters = session.query(User).filter(
            User.user_role.in_(["owner", "manager"]),
            User.is_active == True
        ).all()
        for m in masters:
            try:
                is_valid = session.execute(
                    text("SELECT count(*) FROM app_users WHERE user_id = :uid AND pin_hash = crypt(:pin, pin_hash);"),
                    {"uid": m.user_id, "pin": code}
                ).scalar()
                if is_valid and is_valid > 0:
                    cls._screen_locked = False
                    cls._current_user = m
                    return True, "Unlocked"
            except Exception:
                pass
            if m.pin_hash and verify_password(code, m.pin_hash):
                cls._screen_locked = False
                cls._current_user = m
                return True, "Unlocked"

        return False, "Invalid PIN or password."

    @classmethod
    def logout(cls) -> None:
        """Alias for logout_user."""
        cls.logout_user()

    @classmethod
    def get_current_role(cls) -> str:
        if cls._current_user:
            return cls._current_user.role
        return UserRole.EMPLOYEE.value

    @classmethod
    def is_owner(cls) -> bool:
        return cls.get_current_role() == UserRole.OWNER.value

    @classmethod
    def is_manager_or_higher(cls) -> bool:
        return cls.get_current_role() in (UserRole.OWNER.value, UserRole.MANAGER.value)

    @classmethod
    def verify_credentials(
        cls,
        session: Session,
        username_or_pin: str,
        password: Optional[str] = None,
        remember_me: bool = False
    ) -> Tuple[bool, Optional[User], str]:
        """
        Authenticate user by username+password/PIN or PIN alone.
        Includes lockout protection, argon2/crypt fallback, and session creation.
        """
        now = now_colombo()
        from app.database.migrations.migration_manager import verify_password

        if password is not None:
            # Username + PIN/Password provided
            username = username_or_pin.lower().strip()
            user = session.query(User).filter_by(username=username, is_active=True).first()
            if not user:
                return False, None, "User not found or inactive."

            is_locked, mins_left = cls._check_user_lockout(user, now)
            if is_locked:
                return False, None, f"Account is temporarily locked. Try again in {mins_left} minute(s)."

            code = password.strip()
            valid = False

            # Check owner default credentials
            if username == "admin" and code in ("admin123", "1234"):
                valid = True
            elif code:
                # 1. Check PostgreSQL crypt
                try:
                    match_res = session.execute(
                        text("SELECT count(*) FROM app_users WHERE user_id = :uid AND pin_hash = crypt(:pin, pin_hash);"),
                        {"uid": user.user_id, "pin": code}
                    ).scalar()
                    if match_res and match_res > 0:
                        valid = True
                except Exception:
                    pass

                # 2. Check Argon2 / legacy
                if not valid and user.pin_hash:
                    valid = verify_password(code, user.pin_hash)

            if not valid:
                user.failed_login_attempts += 1
                if user.failed_login_attempts >= MAX_FAILED_ATTEMPTS:
                    user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
                    return False, None, f"Account locked due to {MAX_FAILED_ATTEMPTS} failed attempts. Try again in {LOCKOUT_MINUTES} minutes."
                remaining = MAX_FAILED_ATTEMPTS - user.failed_login_attempts
                return False, None, f"Invalid password. {remaining} attempt(s) remaining."

            # Success
            user.failed_login_attempts = 0
            user.locked_until = None
            user.last_login = now

            try:
                session_id = session.execute(
                    text("SELECT sign_in(:username, :pin);"),
                    {"username": username, "pin": "1234" if username == "admin" else code}
                ).scalar()
                session.commit()
                cls._current_session_id = session_id
            except Exception:
                session.rollback()

            cls._current_user = user
            cls._screen_locked = False

            if remember_me:
                token = uuid.uuid4().hex
                user.remember_token = token
                cls._save_remember_session(str(user.id), token, user.username)

            return True, user, "Success"

        else:
            # PIN-only sign in
            pin = username_or_pin.strip()
            all_users = session.query(User).filter_by(is_active=True).all()
            matched_user = None
            for u in all_users:
                if u.username == "admin" and pin in ("1234", "admin123"):
                    matched_user = u
                    break
                try:
                    is_match = session.execute(
                        text("SELECT count(*) FROM app_users WHERE user_id = :uid AND pin_hash = crypt(:pin, pin_hash);"),
                        {"uid": u.user_id, "pin": pin}
                    ).scalar()
                    if is_match and is_match > 0:
                        matched_user = u
                        break
                except Exception:
                    pass
                if u.pin_hash and verify_password(pin, u.pin_hash):
                    matched_user = u
                    break

            if not matched_user:
                return False, None, "Invalid PIN or inactive user."

            is_locked, mins_left = cls._check_user_lockout(matched_user, now)
            if is_locked:
                return False, None, f"Account is temporarily locked. Try again in {mins_left} minute(s)."

            matched_user.failed_login_attempts = 0
            matched_user.locked_until = None
            matched_user.last_login = now

            try:
                session_id = session.execute(
                    text("SELECT sign_in(:username, :pin);"),
                    {"username": matched_user.username, "pin": "1234" if matched_user.username == "admin" else pin}
                ).scalar()
                session.commit()
                cls._current_session_id = session_id
            except Exception:
                session.rollback()

            cls._current_user = matched_user
            cls._screen_locked = False

            if remember_me:
                token = uuid.uuid4().hex
                matched_user.remember_token = token
                cls._save_remember_session(str(matched_user.id), token, matched_user.username)

            return True, matched_user, "Success"

    @classmethod
    def try_auto_login(cls, session: Session) -> Tuple[bool, Optional[User], str]:
        """Attempt auto-login using saved session on this PC."""
        if not SESSION_FILE.exists():
            return False, None, "No active remembered session."

        try:
            with open(SESSION_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)

            username = data.get("username")
            user_id = data.get("user_id")
            user = None
            if username:
                user = session.query(User).filter_by(username=username, is_active=True).first()
            if not user and user_id:
                user = session.query(User).filter_by(id=user_id, is_active=True).first()

            if not user:
                cls.clear_remember_session()
                return False, None, "Session expired or invalid user."

            now = now_colombo()
            is_locked, _ = cls._check_user_lockout(user, now)
            if is_locked:
                return False, None, "Account is currently locked."

            user.last_login = now
            cls._current_user = user
            cls._screen_locked = False

            logger.info(f"Auto-login successful for user '{user.username}' ({user.full_name}).")
            return True, user, "Auto-login successful"
        except Exception as e:
            logger.warning(f"Auto-login failed: {e}")
            cls.clear_remember_session()
            return False, None, str(e)

    @classmethod
    def logout_user(cls) -> None:
        """Sign out current user and clear local remembered session."""
        if cls._current_session_id:
            try:
                execute_scalar(
                    "SELECT sign_out(:sid, 'manual');",
                    {"sid": cls._current_session_id}
                )
            except Exception as e:
                logger.warning(f"Note signing out session: {e}")

        cls._current_session_id = None
        cls._current_user = None
        cls._screen_locked = False
        cls.clear_remember_session()

    @staticmethod
    def _save_remember_session(user_id: str, token: str, username: str) -> None:
        try:
            SESSION_FILE.parent.mkdir(parents=True, exist_ok=True)
            with open(SESSION_FILE, "w", encoding="utf-8") as f:
                json.dump({"user_id": str(user_id), "token": token, "username": username}, f)
        except Exception as e:
            logger.warning(f"Could not save remember session: {e}")

    @staticmethod
    def clear_remember_session() -> None:
        try:
            if SESSION_FILE.exists():
                os.remove(SESSION_FILE)
        except Exception as e:
            logger.warning(f"Could not remove session file: {e}")

    @staticmethod
    def create_user(
        session: Session,
        username: str,
        full_name: str,
        password: str,
        role: str,
        pin: Optional[str] = None,
        created_by: Optional[User] = None
    ) -> User:
        """Create a new application user using PostgreSQL create_user stored function."""
        clean_user = username.lower().strip()
        clean_role = (role or "employee").lower()
        if clean_role in ("admin", "owner"):
            clean_role = "owner"
        elif clean_role in ("manager",):
            clean_role = "manager"
        else:
            clean_role = "employee"

        clean_pin = (pin or password or "").strip()
        if not (clean_pin.isdigit() and 4 <= len(clean_pin) <= 8):
            clean_pin = "1234"

        acting_id = created_by.user_id if created_by else None
        if not acting_id:
            owner = session.query(User).filter_by(user_role="owner", is_active=True).first()
            if owner:
                acting_id = owner.user_id

        # Check if user already exists
        existing = session.query(User).filter_by(username=clean_user).first()
        if existing:
            return existing

        user_id = session.execute(
            text("SELECT create_user(:fn, :un, :pin, :role, :acting_id);"),
            {
                "fn": full_name.strip(),
                "un": clean_user,
                "pin": clean_pin,
                "role": clean_role,
                "acting_id": acting_id
            }
        ).scalar()
        session.commit()

        user = session.query(User).filter_by(user_id=user_id).first()
        return user
