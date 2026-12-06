"""
auth.py — Simple file-based user store with JWT tokens.
Users are persisted to users.json next to this file.
"""
import os
import re
import json
import uuid
import time
import threading
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any

import bcrypt  # pyre-ignore[21]
import jwt  # PyJWT

SECRET_KEY = os.environ.get("JWT_SECRET_KEY", "agrismart-jwt-signing-secret-key-2026")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_HOURS = 24
BCRYPT_ROUNDS = 8  # Fast on free-tier CPUs while keeping strong bcrypt hashing

USERS_FILE = os.path.join(os.path.dirname(__file__), "users.json")

# ── Database helper integration ──────────────────────────────────────────
def _load_users(force: bool = False) -> Dict[str, Dict[str, Dict[str, Any]]]:
    try:
        from .db_helper import db_load
    except ImportError:
        from db_helper import db_load
    return db_load("users", {"farmers": {}, "consumers": {}})

def _save_users(data: Dict[str, Dict[str, Dict[str, Any]]]):
    try:
        from .db_helper import db_save
    except ImportError:
        from db_helper import db_save
    db_save("users", data)


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=BCRYPT_ROUNDS)
    return bcrypt.hashpw(password.encode('utf-8'), salt).decode('utf-8')

def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode('utf-8'), hashed.encode('utf-8'))
    except:
        return False

def create_token(data: dict) -> str:
    payload = data.copy()
    payload["exp"] = datetime.now(timezone.utc) + timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS)
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)

def decode_token(token: str) -> Optional[dict]:
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except Exception:
        return None

_auth_lock = threading.Lock()

def _norm_email(email: str) -> str:
    return (email or "").strip().lower()

def _mobile_digits(mobile: str) -> str:
    digits = re.sub(r"\D", "", mobile or "")
    return digits[-10:] if len(digits) >= 10 else digits

def _find_user(users_map: Dict[str, Dict[str, Any]], identifier: str) -> Optional[Dict[str, Any]]:
    ident_clean = (identifier or "").strip()
    if not ident_clean:
        return None
    ident_lower = ident_clean.lower()
    ident_digits = _mobile_digits(ident_clean)

    direct = users_map.get(ident_clean) or users_map.get(ident_lower)
    if direct is not None:
        return direct

    for u in users_map.values():
        u_email = _norm_email(str(u.get("email", "")))
        u_mob = str(u.get("mobile", "")).strip()
        u_digits = _mobile_digits(u_mob)
        if u_email and u_email == ident_lower:
            return u
        if u_mob and u_mob == ident_clean:
            return u
        if ident_digits and len(ident_digits) >= 10 and u_digits == ident_digits:
            return u
    return None

# ── Farmer Auth ───────────────────────────────────────────────────────────

def farmer_signup(name: str, email: str, password: str, mobile: str) -> dict:
    email_clean = _norm_email(email)
    mobile_clean = (mobile or "").strip()
    mobile_digits = _mobile_digits(mobile_clean)
    name_clean = (name or "").strip() or "Farmer"

    if not email_clean and not mobile_clean:
        return {"error": "Email or Mobile Number is required"}

    with _auth_lock:
        store = _load_users()
        for key, user in store["farmers"].items():
            if email_clean and (_norm_email(key) == email_clean or _norm_email(user.get("email", "")) == email_clean):
                return {"error": "Email already registered. Please Sign In instead."}
            u_digits = _mobile_digits(str(user.get("mobile", "")))
            if mobile_clean and ((mobile_digits and u_digits == mobile_digits) or str(user.get("mobile", "")).strip() == mobile_clean):
                return {"error": "Mobile already registered. Please Sign In instead."}

        uid = str(uuid.uuid4())
        key = email_clean if email_clean else mobile_clean
        store["farmers"][key] = {
            "id": uid,
            "name": name_clean,
            "email": email_clean,
            "password": hash_password(password),
            "mobile": mobile_clean,
            "crops": [],
        }
        _save_users(store)

    token = create_token({"sub": uid, "email": email_clean, "role": "farmer", "mobile": mobile_clean})
    return {
        "id": uid,
        "farmer_id": uid,
        "token": token,
        "name": name_clean,
        "email": email_clean,
        "mobile": mobile_clean,
    }

def farmer_login(identifier: str, password: str) -> dict:
    store = _load_users()
    user = _find_user(store.get("farmers", {}), identifier)

    if user is None:
        other = _find_user(store.get("consumers", {}), identifier)
        if other is not None:
            return {"error": "This account is registered in the Customer Store, not the Farmer Portal."}
        return {"error": "Account not found or invalid credentials"}

    if not verify_password(password, str(user.get("password", ""))):
        return {"error": "Incorrect password"}

    uid = str(user.get("id", ""))
    uname = str(user.get("name", ""))
    umob = str(user.get("mobile", ""))
    uemail = str(user.get("email", ""))

    token = create_token({"sub": uid, "email": uemail, "role": "farmer", "mobile": umob})
    return {"token": token, "farmer_id": uid, "name": uname, "mobile": umob, "email": uemail}

# ── Consumer Auth ─────────────────────────────────────────────────────────

def consumer_signup(name: str, email: str, password: str, mobile: str = "", location: str = "") -> dict:
    email_clean = _norm_email(email)
    mobile_clean = (mobile or "").strip()
    mobile_digits = _mobile_digits(mobile_clean)
    name_clean = (name or "").strip() or "Customer"
    loc_clean = (location or "").strip()

    if not email_clean and not mobile_clean:
        return {"error": "Email or Mobile is required"}

    with _auth_lock:
        store = _load_users()
        for key, user in store["consumers"].items():
            if email_clean and (_norm_email(key) == email_clean or _norm_email(user.get("email", "")) == email_clean):
                return {"error": "Email already registered. Please Sign In instead."}
            u_digits = _mobile_digits(str(user.get("mobile", "")))
            if mobile_clean and ((mobile_digits and u_digits == mobile_digits) or str(user.get("mobile", "")).strip() == mobile_clean):
                return {"error": "Mobile already registered. Please Sign In instead."}

        uid = str(uuid.uuid4())
        key = email_clean if email_clean else mobile_clean
        store["consumers"][key] = {
            "id": uid,
            "name": name_clean,
            "email": email_clean,
            "password": hash_password(password),
            "mobile": mobile_clean,
            "location": loc_clean,
        }
        _save_users(store)

    token = create_token({"sub": uid, "email": email_clean, "role": "consumer", "mobile": mobile_clean})
    return {
        "id": uid,
        "consumer_id": uid,
        "token": token,
        "name": name_clean,
        "email": email_clean,
        "mobile": mobile_clean,
        "location": loc_clean or "Guntur",
    }

def consumer_login(identifier: str, password: str) -> dict:
    store = _load_users()
    user = _find_user(store.get("consumers", {}), identifier)

    if user is None:
        other = _find_user(store.get("farmers", {}), identifier)
        if other is not None:
            return {"error": "This account is registered in the Farmer Portal, not the Customer Store."}
        return {"error": "Account not found or invalid credentials"}

    if not verify_password(password, str(user.get("password", ""))):
        return {"error": "Incorrect password"}

    uid = str(user.get("id", ""))
    uname = str(user.get("name", ""))
    umob = str(user.get("mobile", ""))
    loc = str(user.get("location", "Guntur"))
    uemail = str(user.get("email", ""))

    token = create_token({"sub": uid, "email": uemail, "role": "consumer", "mobile": umob})
    return {"token": token, "consumer_id": uid, "name": uname, "mobile": umob, "location": loc, "email": uemail}
