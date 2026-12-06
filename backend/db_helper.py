import os
import json
import copy
import threading
from typing import Any

DATABASE_URL = os.environ.get("DATABASE_URL")

_file_lock = threading.Lock()
_cache_lock = threading.Lock()
_mem_cache: dict[str, Any] = {}
conn = None
last_db_error: str = ""

def _sanitize_err(err: Exception) -> str:
    msg = str(err or "")
    # Mask any credential/password substrings if present
    import re
    msg = re.sub(r"://[^@]+@", "://***:***@", msg)
    return f"{type(err).__name__}: {msg[:180]}"

def _build_conn_candidates(raw_url: str) -> list[str]:
    if not raw_url:
        return []
    url = raw_url.strip()
    if "sslmode=" in url:
        return [url]
    # Extract host from postgres://user:pass@host[:port]/db
    host_part = url.split("@")[-1].split("/")[0].split(":")[0]
    sep = "&" if "?" in url else "?"
    is_internal = ("." not in host_part) or (host_part in ("localhost", "127.0.0.1"))
    if is_internal:
        # Render internal hostnames (e.g. dpg-xxx-a) often reject forced sslmode=require
        return [f"{url}{sep}sslmode=prefer", url, f"{url}{sep}sslmode=require"]
    return [f"{url}{sep}sslmode=require", f"{url}{sep}sslmode=prefer", url]

def get_connection(force_reconnect: bool = False):
    global conn, last_db_error
    if not DATABASE_URL:
        last_db_error = "DATABASE_URL not set"
        return None
    if not force_reconnect and conn is not None and not conn.closed:
        return conn

    import psycopg2
    if conn is not None:
        try:
            conn.close()
        except Exception:
            pass
        conn = None

    last_err = None
    for conn_str in _build_conn_candidates(DATABASE_URL):
        try:
            candidate = psycopg2.connect(conn_str, connect_timeout=5)
            candidate.autocommit = True
            with candidate.cursor() as cur:
                cur.execute("""
                    CREATE TABLE IF NOT EXISTS json_store (
                        key VARCHAR(50) PRIMARY KEY,
                        value TEXT NOT NULL
                    )
                """)
            conn = candidate
            last_db_error = ""
            print("[DB Helper] Connected/Reconnected to PostgreSQL. Table json_store ready.")
            return conn
        except Exception as e:
            last_err = e

    last_db_error = _sanitize_err(last_err) if last_err else "Unknown connection failure"
    print(f"[DB Helper] PostgreSQL connection failed: {last_db_error}. Falling back to file storage.")
    conn = None
    return None

# Attempt initial connection
get_connection()

def get_file_path(key: str) -> str:
    return os.path.join(os.path.dirname(__file__), f"{key}.json")

def db_load(key: str, default_val: Any) -> Any:
    with _cache_lock:
        if key in _mem_cache:
            return copy.deepcopy(_mem_cache[key])

    for attempt in range(2):
        db_conn = get_connection(force_reconnect=(attempt == 1))
        if not db_conn:
            break
        try:
            with db_conn.cursor() as cur:
                cur.execute("SELECT value FROM json_store WHERE key = %s", (key,))
                row = cur.fetchone()
                if row:
                    val = json.loads(row[0])
                    with _cache_lock:
                        _mem_cache[key] = copy.deepcopy(val)
                    return val
                else:
                    file_path = get_file_path(key)
                    val = copy.deepcopy(default_val)
                    if os.path.exists(file_path):
                        try:
                            with open(file_path, "r", encoding="utf-8") as f:
                                val = json.load(f)
                            db_save(key, val)
                            print(f"[DB Helper] Migrated data for key '{key}' from file to PostgreSQL.")
                        except Exception as fe:
                            print(f"[DB Helper] Failed to migrate file for '{key}': {fe}")
                    with _cache_lock:
                        _mem_cache[key] = copy.deepcopy(val)
                    return val
        except Exception as e:
            print(f"[DB Helper] DB load attempt {attempt + 1} failed for '{key}': {e}")
            
    with _file_lock:
        file_path = get_file_path(key)
        if os.path.exists(file_path):
            try:
                with open(file_path, "r", encoding="utf-8") as f:
                    val = json.load(f)
                with _cache_lock:
                    _mem_cache[key] = copy.deepcopy(val)
                return val
            except Exception as e:
                print(f"[DB Helper] File read failed for '{key}': {e}")
                return default_val
        return default_val

def db_save(key: str, value: Any) -> None:
    with _cache_lock:
        _mem_cache[key] = copy.deepcopy(value)

    val_str = json.dumps(value)
    for attempt in range(2):
        db_conn = get_connection(force_reconnect=(attempt == 1))
        if not db_conn:
            break
        try:
            with db_conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO json_store (key, value)
                    VALUES (%s, %s)
                    ON CONFLICT (key)
                    DO UPDATE SET value = EXCLUDED.value
                """, (key, val_str))
            return
        except Exception as e:
            print(f"[DB Helper] DB save attempt {attempt + 1} failed for '{key}': {e}")
            
    with _file_lock:
        file_path = get_file_path(key)
        try:
            os.makedirs(os.path.dirname(file_path), exist_ok=True)
            with open(file_path, "w", encoding="utf-8") as f:
                f.write(val_str)
        except Exception as e:
            print(f"[DB Helper] File write failed for '{key}': {e}")
