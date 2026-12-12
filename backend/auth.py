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

# ── Delivery Driver Auth ──────────────────────────────────────────────────

def driver_signup(name: str, mobile: str, password: str, vehicle: str = "", district: str = "Guntur", email: str = "", status: str = "pending") -> dict:
    email_clean = _norm_email(email)
    mobile_clean = (mobile or "").strip()
    mobile_digits = _mobile_digits(mobile_clean)
    name_clean = (name or "").strip() or "Delivery Partner"
    vehicle_clean = (vehicle or "").strip().upper() or "AP-07-AG-NEW"
    dist_clean = (district or "").strip() or "Guntur"
    initial_status = status if status in ("pending", "approved", "rejected") else "pending"

    if not mobile_clean and not email_clean:
        return {"error": "Mobile Number or Email is required"}
    if not password or len(password) < 4:
        return {"error": "Password must be at least 4 characters"}

    with _auth_lock:
        store = _load_users()
        drivers = store.setdefault("drivers", {})
        for key, user in drivers.items():
            if email_clean and (_norm_email(key) == email_clean or _norm_email(user.get("email", "")) == email_clean):
                return {"error": "Email already registered. Please Sign In instead."}
            u_digits = _mobile_digits(str(user.get("mobile", "")))
            if mobile_clean and ((mobile_digits and u_digits == mobile_digits) or str(user.get("mobile", "")).strip() == mobile_clean):
                return {"error": "Mobile already registered. Please Sign In instead."}

        uid = str(uuid.uuid4())
        key = mobile_clean if mobile_clean else email_clean
        drivers[key] = {
            "id": uid,
            "name": name_clean,
            "email": email_clean,
            "mobile": mobile_clean,
            "vehicle": vehicle_clean,
            "district": dist_clean,
            "status": initial_status,
            "password": hash_password(password),
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        _save_users(store)

    if initial_status != "approved":
        return {
            "id": uid,
            "driver_id": uid,
            "pending": True,
            "status": initial_status,
            "name": name_clean,
            "email": email_clean,
            "mobile": mobile_clean,
            "vehicle": vehicle_clean,
            "district": dist_clean,
        }

    token = create_token({
        "sub": uid,
        "role": "driver",
        "name": name_clean,
        "mobile": mobile_clean,
        "vehicle": vehicle_clean,
        "district": dist_clean,
    })
    return {
        "id": uid,
        "driver_id": uid,
        "token": token,
        "status": "approved",
        "name": name_clean,
        "email": email_clean,
        "mobile": mobile_clean,
        "vehicle": vehicle_clean,
        "district": dist_clean,
    }

def driver_login(identifier: str, password: str) -> dict:
    store = _load_users()
    user = _find_user(store.get("drivers", {}), identifier)
    if user is None:
        return {"error": "Driver account not found"}
    if not verify_password(password, str(user.get("password", ""))):
        return {"error": "Incorrect password"}

    drv_status = str(user.get("status") or "approved").lower()
    if drv_status == "pending":
        return {"error": "Your driver account is pending AgriSmart Hub Admin approval.", "pending": True}
    if drv_status == "rejected":
        return {"error": "Your driver application was declined by AgriSmart Admin."}

    uid = str(user.get("id", ""))
    uname = str(user.get("name", "Delivery Partner"))
    umob = str(user.get("mobile", ""))
    uemail = str(user.get("email", ""))
    uveh = str(user.get("vehicle", "AP-07-AG"))
    udist = str(user.get("district", "Guntur"))

    token = create_token({
        "sub": uid,
        "role": "driver",
        "name": uname,
        "mobile": umob,
        "vehicle": uveh,
        "district": udist,
    })
    return {
        "token": token,
        "driver_id": uid,
        "status": "approved",
        "name": uname,
        "mobile": umob,
        "email": uemail,
        "vehicle": uveh,
        "district": udist,
    }

def is_driver_approved(driver_id: str) -> bool:
    store = _load_users()
    for u in store.get("drivers", {}).values():
        if str(u.get("id", "")) == str(driver_id):
            return str(u.get("status") or "approved").lower() == "approved"
    return False

def set_driver_status(driver_id: str, next_status: str) -> Optional[dict]:
    if next_status not in ("approved", "rejected", "pending"):
        return None
    with _auth_lock:
        store = _load_users()
        for k, u in store.get("drivers", {}).items():
            if str(u.get("id", "")) == str(driver_id):
                u["status"] = next_status
                _save_users(store)
                return {
                    "id": str(u.get("id", "")),
                    "name": str(u.get("name", "")),
                    "mobile": str(u.get("mobile", "")),
                    "vehicle": str(u.get("vehicle", "")),
                    "district": str(u.get("district", "")),
                    "status": next_status,
                }
    return None

def list_drivers() -> list:
    store = _load_users()
    drivers = store.get("drivers", {})
    out = []
    for key, u in drivers.items():
        out.append({
            "key": key,
            "id": str(u.get("id", "")),
            "name": str(u.get("name", "")),
            "mobile": str(u.get("mobile", "")),
            "email": str(u.get("email", "")),
            "vehicle": str(u.get("vehicle", "")),
            "district": str(u.get("district", "")),
            "status": str(u.get("status") or "approved").lower(),
            "created_at": str(u.get("created_at", "")),
        })
    order_rank = {"pending": 0, "approved": 1, "rejected": 2}
    out.sort(key=lambda x: (order_rank.get(x["status"], 3), x["created_at"]))
    return out

def delete_driver(driver_id: str) -> bool:
    with _auth_lock:
        store = _load_users()
        drivers = store.get("drivers", {})
        target_key = None
        for k, u in drivers.items():
            if str(u.get("id", "")) == str(driver_id):
                target_key = k
                break
        if target_key is None:
            return False
        del drivers[target_key]
        _save_users(store)
        return True
