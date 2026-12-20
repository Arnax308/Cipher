from fastapi import FastAPI, HTTPException, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import List, Optional
import os
import secrets
import json
import csv
import io
import time
import datetime
import base64
import hashlib
import re
import math
import threading
from fnmatch import fnmatch
from concurrent.futures import ThreadPoolExecutor
import requests
import database
import encryption
from ml_engine import ml_engine
from desktop import desktop_agent, force_foreground, url_resolver

PORT = int(os.environ.get("VALTR_PORT", "5000"))

app = FastAPI(title="Cipher API")

# Only the Electron UI may talk to this server. There is deliberately no CORS middleware: without
# Access-Control-Allow-Origin headers, web pages open in a browser cannot read any response, and
# the guard below rejects their requests outright (the Host check also blocks DNS rebinding).
_ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
_ALLOWED_ORIGINS = {"null", "file://", f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"}

@app.middleware("http")
async def local_only_guard(request: Request, call_next):
    host = request.headers.get("host", "")
    origin = request.headers.get("origin")
    if host not in _ALLOWED_HOSTS or (origin is not None and origin not in _ALLOWED_ORIGINS):
        return JSONResponse({"detail": "Forbidden"}, status_code=403)
    return await call_next(request)

CURRENT_KEY: bytes | None = None
ON_DB_UPDATE = []
# Bumped on every write, so windows that didn't make the change (the main window after a popup
# save, say) can tell their copy is stale from /api/status and reload.
DATA_REVISION = 0
_last_activity = time.time()

# ── Master password lockout ──
# Like a phone lock screen: 5 free tries, then a 30 second wait, and every further wrong try
# doubles it (1 min, 2 min, 4 min ... up to an hour). The count lives in the database so quitting
# the app doesn't reset it, and guesses are checked one at a time so parallel requests can't
# squeeze in extra tries. A correct password clears it.
FREE_ATTEMPTS = 5
FIRST_LOCKOUT_S = 30
MAX_LOCKOUT_S = 3600
_guess_lock = threading.Lock()


def _cfg_num(key: str) -> float:
    try:
        return float(database.get_config(key) or 0)
    except (TypeError, ValueError):
        return 0.0


def lockout_state():
    """(wrong tries so far, seconds left to wait)."""
    failures = int(_cfg_num('auth_failures'))
    until = _cfg_num('auth_locked_until')
    set_at = _cfg_num('auth_locked_at')
    now = time.time()
    if until and now < set_at:
        # The clock was wound back: restart the wait from now instead of letting it vanish
        until = now + (until - set_at)
        database.save_config('auth_locked_until', str(until))
        database.save_config('auth_locked_at', str(now))
    return failures, max(0, math.ceil(until - now))


def lockout_seconds_for(failures: int) -> int:
    if failures < FREE_ATTEMPTS:
        return 0
    return min(MAX_LOCKOUT_S, FIRST_LOCKOUT_S * 2 ** min(failures - FREE_ATTEMPTS, 12))


def _wait_text(seconds: int) -> str:
    if seconds < 60:
        return f"{seconds} second{'s' if seconds != 1 else ''}"
    minutes = math.ceil(seconds / 60)
    return f"{minutes} minute{'s' if minutes != 1 else ''}"


def _locked_out(seconds: int) -> HTTPException:
    return HTTPException(
        status_code=429,
        detail=f"Too many wrong attempts. Try again in {_wait_text(seconds)}.",
        headers={"Retry-After": str(seconds)},
    )


def check_master(password: str, wrong_status: int = 401) -> bytes:
    """Verify the master password, counting wrong tries. Every master password check goes through
    here, so a guess made from any screen counts. Returns the salt; raises 429 while locked out,
    and `wrong_status` for a wrong password."""
    with _guess_lock:
        failures, wait = lockout_state()
        if wait:
            raise _locked_out(wait)
        salt = base64.b64decode(database.get_config('salt'))
        test_cipher = base64.b64decode(database.get_config('test_cipher'))
        test_nonce = base64.b64decode(database.get_config('test_nonce'))
        if encryption.verify_master_password(password, salt, test_cipher, test_nonce):
            if failures:
                database.save_config('auth_failures', '0')
                database.save_config('auth_locked_until', '0')
                database.save_config('auth_locked_at', '0')
            return salt
        failures += 1
        database.save_config('auth_failures', str(failures))
        wait = lockout_seconds_for(failures)
        database.add_security_log('AUTH_FAILURE', f'Wrong master password (attempt {failures})', 'danger')
        if wait:
            now = time.time()
            database.save_config('auth_locked_until', str(now + wait))
            database.save_config('auth_locked_at', str(now))
            database.add_security_log('AUTH_LOCKOUT', f'Master password locked for {_wait_text(wait)} after {failures} wrong attempts', 'danger')
            raise _locked_out(wait)
        left = FREE_ATTEMPTS - failures
        detail = "Incorrect master password."
        if left <= 2:
            detail += f" {left} more {'try' if left == 1 else 'tries'} before a {FIRST_LOCKOUT_S}-second wait."
        raise HTTPException(status_code=wrong_status, detail=detail)


def notify_update():
    global DATA_REVISION
    DATA_REVISION += 1
    for cb in ON_DB_UPDATE:
        try: cb()
        except: pass

def get_user_info():
    name = database.get_config('user_name') or ""
    pet = database.get_config('pet_name') or ""
    words_str = database.get_config('custom_words')
    words = json.loads(words_str) if words_str else []
    return [name, pet] + words


def validate_master_password(password: str):
    if not password or not password.strip():
        raise HTTPException(status_code=400, detail="Master password cannot be empty or only whitespace.")
    if len(password) < 8:
        raise HTTPException(status_code=400, detail="Master password must be at least 8 characters.")
    
    has_upper = any(c.isupper() for c in password)
    has_lower = any(c.islower() for c in password)
    has_digit = any(c.isdigit() for c in password)
    has_symbol = any(not c.isalnum() for c in password)
    
    if not (has_upper and has_lower and has_digit and has_symbol):
        raise HTTPException(status_code=400, detail="Master password must contain a mix of uppercase, lowercase, numbers, and symbols.")

class SetupRequest(BaseModel):
    master_password: str
    user_name: str

class SettingsUpdateRequest(BaseModel):
    # Every field is optional so a view can save just the settings it owns
    user_name: Optional[str] = None
    pet_name: Optional[str] = None
    custom_words: Optional[List[str]] = None
    hotkey: Optional[str] = None
    popup_position: Optional[str] = None
    auto_lock_enabled: Optional[bool] = None
    auto_lock_minutes: Optional[int] = None
    fetch_favicons: Optional[bool] = None

class ResetRequest(BaseModel):
    confirm: str

class ImportExportRequest(BaseModel):
    master_password: str

class ImportRequest(ImportExportRequest):
    csv_content: str


class UnlockRequest(BaseModel):
    master_password: str

class ChangeMasterRequest(BaseModel):
    old_password: str
    new_password: str

class PasswordSaveRequest(BaseModel):
    domain: str
    username: str
    password: str
    note_id: Optional[int] = None
    category: Optional[str] = None
    tags: Optional[List[str]] = None  # None: use category, or the auto-tag rules

class PasswordUpdateRequest(BaseModel):
    domain: str
    username: str
    password: str
    note_id: Optional[int] = None
    category: Optional[str] = None
    tags: Optional[List[str]] = None  # None: keep the login's tags

class PasswordResponse(BaseModel):
    id: int
    domain: str
    username: str
    password: str
    created_at: str
    updated_at: str
    ttl_days: int
    strength_score: float
    is_decayed: bool
    note_id: Optional[int] = None
    history: List[dict] = []
    category: Optional[str] = None
    dont_care: bool = False
    breach_count: Optional[int] = None
    breach_checked_at: Optional[str] = None
    tags: List[str] = []
    # The tag rule that sets this login's rotation, if any (see database.rotation_rule)
    rule_ttl_days: Optional[int] = None
    rule_dont_care: bool = False
    rule_tag: Optional[str] = None

class DontCareRequest(BaseModel):
    dont_care: bool

class SplitAccount(BaseModel):
    username: str
    source: str = "current"  # "current", or the index of a password in the login's history

class SplitRequest(BaseModel):
    accounts: List[SplitAccount]

class BulkRequest(BaseModel):
    ids: List[int]
    action: str  # tag | dont_care | track | delete
    category: Optional[str] = None
    tags: Optional[List[str]] = None
    mode: str = "add"  # for tag: add | remove | replace

class TagMetaRequest(BaseModel):
    name: str
    color: Optional[str] = None
    icon: Optional[str] = None
    description: Optional[str] = None
    rotate_days: Optional[int] = None
    dont_care: bool = False
    patterns: List[str] = []

class TagMergeRequest(BaseModel):
    into: str

class NoteSaveRequest(BaseModel):
    title: str
    content: str
    tags: List[str] = []
    is_hidden: bool = True

class NoteUpdateRequest(BaseModel):
    title: str
    content: str
    tags: List[str] = []
    is_hidden: bool = True

class NoteResponse(BaseModel):
    id: int
    title: str
    content: str
    tags: List[str]
    is_hidden: bool
    created_at: str
    updated_at: str

class CategoryRequest(BaseModel):
    name: str

class CategoryRenameRequest(BaseModel):
    new_name: str

POPUP_POSITIONS = {"cursor", "center", "top_left", "top_right", "bottom_left", "bottom_right"}

@app.on_event("startup")
def startup():
    database.init_db()
    database.write_rotation_file()  # for Motion: rotation dates as of now
    # Older builds dumped keystroke-buffer credentials here in plaintext; make sure it is gone
    try:
        os.remove(os.path.join(os.environ.get("TEMP", "."), "valtr_popup_trigger.json"))
    except OSError:
        pass
    try:
        desktop_agent.start_listener()
        url_resolver.warm_up()
    except Exception as e:
        print(f"Warning: Could not start keyboard listener: {e}")

def _auto_lock_minutes() -> int | None:
    if (database.get_config('auto_lock_enabled') or "true") != "true":
        return None
    try:
        return max(1, int(database.get_config('auto_lock_minutes') or "15"))
    except ValueError:
        return 15

def _enforce_auto_lock():
    """Lock the vault if it has been idle longer than the configured auto-lock timeout."""
    global CURRENT_KEY
    minutes = _auto_lock_minutes()
    if CURRENT_KEY and minutes and time.time() - _last_activity > minutes * 60:
        CURRENT_KEY = None
        database.add_security_log('AUTO_LOCK', f'Vault auto-locked after {minutes} min of inactivity', 'info')

def require_auth():
    global _last_activity
    _enforce_auto_lock()
    if not CURRENT_KEY:
        raise HTTPException(status_code=401, detail="Vault is locked")
    _last_activity = time.time()
    return CURRENT_KEY

def _verify_master(password: str) -> bytes:
    # Used while unlocked (export, import): a wrong password must not read as "vault locked" (401)
    return check_master(password, wrong_status=403)

@app.post("/api/setup")
def setup_vault(req: SetupRequest):
    if database.is_vault_setup():
        raise HTTPException(status_code=400, detail="Vault is already set up")
    
    if not req.user_name or not req.user_name.strip():
        raise HTTPException(status_code=400, detail="User name is required.")
        
    validate_master_password(req.master_password)
    
    salt, test_cipher, test_nonce = encryption.setup_vault_keys(req.master_password)
    
    database.save_config('salt', base64.b64encode(salt).decode('utf-8'))
    database.save_config('test_cipher', base64.b64encode(test_cipher).decode('utf-8'))
    database.save_config('test_nonce', base64.b64encode(test_nonce).decode('utf-8'))
    
    # Store creation and TTL
    database.save_config('user_name', req.user_name.strip())
    database.save_config('custom_words', json.dumps([]))
    score, master_ttl = ml_engine.score_password(req.master_password, get_user_info())
    database.save_config('master_created_at', str(int(time.time())))
    database.save_config('master_ttl', str(master_ttl))
    
    # Automatically unlock
    global CURRENT_KEY, _last_activity
    CURRENT_KEY = encryption.derive_key(req.master_password, salt)
    _last_activity = time.time()
    database.add_security_log('VAULT_SETUP', 'Vault created and unlocked', 'info')

    return {"message": "Vault configured successfully"}

@app.post("/api/unlock")
def unlock_vault(req: UnlockRequest):
    if not database.is_vault_setup():
        raise HTTPException(status_code=400, detail="Vault not configured")

    salt = check_master(req.master_password)
    global CURRENT_KEY, _last_activity
    CURRENT_KEY = encryption.derive_key(req.master_password, salt)
    _last_activity = time.time()
    database.add_security_log('VAULT_UNLOCK', 'Vault master authentication successful', 'info')
    return {"message": "Vault unlocked"}

@app.post("/api/lock")
def lock_vault():
    # Locking leaves the wrong-try count alone, otherwise lock/unlock cycles would reset it
    global CURRENT_KEY
    was_unlocked = CURRENT_KEY is not None
    CURRENT_KEY = None
    if was_unlocked:
        database.add_security_log('VAULT_LOCK', 'Vault locked', 'info')
    return {"message": "Vault locked"}

@app.post("/api/activity")
def register_activity(key: bytes = Depends(require_auth)):
    """Pinged by the UI on user input so reading the vault without API calls doesn't auto-lock it."""
    return {"ok": True}

@app.get("/api/logs")
def get_security_logs(key: bytes = Depends(require_auth)):
    return database.get_security_logs(200)

@app.post("/api/change-master")
def change_master(req: ChangeMasterRequest, key: bytes = Depends(require_auth)):
    # 1. Verify old password
    salt = check_master(req.old_password, wrong_status=403)
    if req.old_password == req.new_password:
        raise HTTPException(status_code=400, detail="New master password must be different from the current one.")
        
    # 2. Validate new password
    validate_master_password(req.new_password)
    
    # 3. Decrypt all passwords using old key
    rows = database.get_passwords()
    decrypted_items = []
    skipped_passwords = 0
    for r in rows:
        c = base64.b64decode(r["encrypted_password"])
        n = base64.b64decode(r["nonce"])
        try:
            pt = encryption.decrypt_data(c, n, key)
            dec_hist = []
            if r.get("history") and r["history"] != "[]":
                try:
                    hist_arr = json.loads(r["history"])
                    for h in hist_arr:
                        hc = base64.b64decode(h["encrypted_password"])
                        hn = base64.b64decode(h["nonce"])
                        try:
                            hpt = encryption.decrypt_data(hc, hn, key)
                            dec_hist.append({"pt": hpt, "timestamp": h["timestamp"]})
                        except Exception:
                            pass
                except Exception:
                    pass
            decrypted_items.append((r["id"], r["domain"], r["username"], pt, r["ttl_days"], r["strength_score"], r.get("note_id"), dec_hist, r.get("category")))
        except Exception:
            skipped_passwords += 1
            
    # 3b. Decrypt all notes
    note_rows = database.get_notes()
    decrypted_notes = []
    skipped_notes = 0
    for nr in note_rows:
        nc = base64.b64decode(nr["encrypted_content"])
        nn = base64.b64decode(nr["nonce"])
        try:
            n_pt = encryption.decrypt_data(nc, nn, key)
            decrypted_notes.append((nr["id"], nr["title"], n_pt))
        except Exception:
            skipped_notes += 1
            
    # 4. Generate new master derivation
    new_salt, new_tc, new_tn = encryption.setup_vault_keys(req.new_password)
    new_key = encryption.derive_key(req.new_password, new_salt)
    
    # 5. Re-encrypt and update DB — use a single connection for transactional safety
    import sqlite3
    conn = sqlite3.connect(database.DB_PATH)
    try:
        cursor = conn.cursor()
        
        for pid, domain, username, pt, ttl, score, note_id, dec_hist, category in decrypted_items:
            new_c, new_n = encryption.encrypt_data(pt, new_key)
            new_hist = []
            for h in dec_hist:
                hc, hn = encryption.encrypt_data(h["pt"], new_key)
                new_hist.append({
                    "encrypted_password": base64.b64encode(hc).decode('utf-8'),
                    "nonce": base64.b64encode(hn).decode('utf-8'),
                    "timestamp": h["timestamp"]
                })
                
            cursor.execute('''
                UPDATE passwords 
                SET domain = ?, username = ?, encrypted_password = ?, nonce = ?, ttl_days = ?, strength_score = ?, note_id = ?, history = ?, category = ?
                WHERE id = ?
            ''', (domain, username, base64.b64encode(new_c).decode('utf-8'),
                  base64.b64encode(new_n).decode('utf-8'), ttl, score, note_id,
                  json.dumps(new_hist), category, pid))
            
        for nid, title, n_pt in decrypted_notes:
            n_new_c, n_new_n = encryption.encrypt_data(n_pt, new_key)
            cursor.execute('''
                UPDATE notes SET title = ?, encrypted_content = ?, nonce = ?
                WHERE id = ?
            ''', (title, base64.b64encode(n_new_c).decode('utf-8'),
                  base64.b64encode(n_new_n).decode('utf-8'), nid))

        # 6. Update config within the same transaction
        cursor.execute('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)',
                       ('salt', base64.b64encode(new_salt).decode('utf-8')))
        cursor.execute('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)',
                       ('test_cipher', base64.b64encode(new_tc).decode('utf-8')))
        cursor.execute('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)',
                       ('test_nonce', base64.b64encode(new_tn).decode('utf-8')))
        
        conn.commit()
    except Exception as exc:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Re-encryption failed, vault unchanged. Error: {exc}")
    finally:
        conn.close()
    
    score, master_ttl = ml_engine.score_password(req.new_password, get_user_info())
    database.save_config('master_created_at', str(int(time.time())))
    database.save_config('master_ttl', str(master_ttl))
    
    # 7. Update current session key
    global CURRENT_KEY
    CURRENT_KEY = new_key
    
    database.add_security_log('MASTER_CHANGE', 'Master password changed and vault re-encrypted', 'warn')
    msg = "Master password changed successfully."
    if skipped_passwords or skipped_notes:
        msg += f" ({skipped_passwords} passwords and {skipped_notes} notes could not be decrypted and were left unchanged.)"
    
    return {"message": msg}

@app.post("/api/reset")
def reset_vault(req: ResetRequest):
    # Reachable while locked (forgotten master password), so require an explicit JSON confirmation;
    # a cross-site form post can neither send a JSON body nor get past local_only_guard.
    if req.confirm != "RESET":
        raise HTTPException(status_code=400, detail='Type RESET to confirm.')
    database.wipe_all()
    global CURRENT_KEY
    CURRENT_KEY = None
    notify_update()
    return {"message": "Vault successfully wiped and reset."}

@app.get("/api/status")
def get_status():
    global CURRENT_KEY
    is_setup = database.is_vault_setup()
    _enforce_auto_lock()

    master_decayed = False
    master_ttl_days = 90
    
    if is_setup:
        created_str = database.get_config('master_created_at')
        ttl_str = database.get_config('master_ttl')
        if created_str and ttl_str:
            created_at = int(created_str)
            master_ttl_days = int(float(ttl_str))
            age_days = (time.time() - created_at) / (24 * 3600)
            if age_days > master_ttl_days:
                master_decayed = True
                
    return {
        "is_setup": is_setup,
        "is_unlocked": CURRENT_KEY is not None,
        "master_decayed": master_decayed,
        "master_ttl_days": master_ttl_days,
        "auto_lock_minutes": _auto_lock_minutes(),
        "revision": DATA_REVISION,
        # Lets Electron tell its own backend from one started by another copy of Cipher
        "data_dir": database.DATA_DIR,
        **_lockout_status(is_setup),
    }


def _lockout_status(is_setup: bool) -> dict:
    if not is_setup:
        return {"lockout_seconds": 0, "failed_attempts": 0}
    failures, wait = lockout_state()
    return {"lockout_seconds": wait, "failed_attempts": failures}

@app.post("/api/passwords")
def save_password(req: PasswordSaveRequest, key: bytes = Depends(require_auth)):
    if not req.domain.strip() or not req.username.strip() or not req.password:
        raise HTTPException(status_code=400, detail="Domain, username and password are required.")
    # Test if it already exists
    existing = database.get_password_by_domain_user(req.domain, req.username)
    if existing:
        raise HTTPException(status_code=409, detail="Login already exists for this domain and username. Use update instead.")
        
    # Calculate ML Score and TTL
    score, ttl_days = ml_engine.score_password(req.password, get_user_info())
    
    # Encrypt
    ciphertext, nonce = encryption.encrypt_data(req.password, key)
    
    # Save
    database.add_password(
        req.domain, 
        req.username, 
        base64.b64encode(ciphertext).decode('utf-8'),
        base64.b64encode(nonce).decode('utf-8'),
        ttl_days=ttl_days,
        strength_score=score,
        note_id=req.note_id,
        tags=_tags_for_new(req.domain, req.tags, req.category)
    )
    database.add_security_log('PASSWORD_CREATE', f'Created credential entry for {req.domain}', 'info')
    notify_update()
    return {"message": "Password saved successfully"}

@app.put("/api/passwords/{item_id}")
def update_password(item_id: int, req: PasswordUpdateRequest, key: bytes = Depends(require_auth)):
    existing_item = database.get_password_by_id(item_id)
    if not existing_item:
        raise HTTPException(status_code=404, detail="Password not found")
    clash = database.get_password_by_domain_user(req.domain, req.username)
    if clash and clash["id"] != item_id:
        raise HTTPException(status_code=409, detail="Another entry already uses this domain and username.")

    old_c = base64.b64decode(existing_item["encrypted_password"])
    old_n = base64.b64decode(existing_item["nonce"])
    
    try:
        old_pt = encryption.decrypt_data(old_c, old_n, key)
    except Exception:
        old_pt = ""
        
    history_arr = []
    if existing_item.get("history") and existing_item["history"] != "[]":
        try:
            history_arr = json.loads(existing_item["history"])
        except ValueError:
            pass

    if old_pt and old_pt != req.password:
        now_str = datetime.datetime.now().isoformat()
        history_arr.append({
            "encrypted_password": existing_item["encrypted_password"],
            "nonce": existing_item["nonce"],
            "timestamp": now_str
        })
        history_arr = history_arr[-20:]  # keep the 20 most recent previous passwords

    score, ttl_days = ml_engine.score_password(req.password, get_user_info())
    ciphertext, nonce = encryption.encrypt_data(req.password, key)
    
    database.update_password(
        p_id=item_id,
        domain=req.domain,
        username=req.username,
        enc_pass=base64.b64encode(ciphertext).decode('utf-8'),
        nonce=base64.b64encode(nonce).decode('utf-8'),
        ttl_days=ttl_days,
        strength_score=score,
        note_id=req.note_id,
        history=json.dumps(history_arr),
        tags=req.tags if req.tags is not None else existing_item.get("tags", []),
        password_changed=old_pt != req.password
    )
    database.add_security_log('PASSWORD_UPDATE', f'Updated credential entry for {req.domain}', 'info')
    notify_update()
    return {"message": "Password updated successfully"}

@app.put("/api/passwords/{item_id}/dont-care")
def set_dont_care(item_id: int, req: DontCareRequest, key: bytes = Depends(require_auth)):
    existing = database.get_password_by_id(item_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Password not found")
    database.set_dont_care(item_id, req.dont_care)
    what = "marked as don't care" if req.dont_care else "tracked for rotation again"
    database.add_security_log('PASSWORD_UPDATE', f'{existing["domain"]} {what}', 'info')
    notify_update()
    return {"message": "Saved", "dont_care": req.dont_care}

@app.delete("/api/passwords/{item_id}")
def remove_password(item_id: int, key: bytes = Depends(require_auth)):
    existing = database.get_password_by_id(item_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Password not found")
    database.delete_password(item_id)
    database.add_security_log('PASSWORD_DELETE', f'Deleted credential entry for {existing["domain"]}', 'warn')
    notify_update()
    return {"message": "Password deleted successfully"}

@app.get("/api/passwords", response_model=List[PasswordResponse])
def get_all_passwords(key: bytes = Depends(require_auth)):
    rows = database.get_passwords()
    results = []
    meta = database.get_tag_meta()
    
    now = datetime.datetime.now()
    
    for r in rows:
        ciphertext = base64.b64decode(r["encrypted_password"])
        nonce = base64.b64decode(r["nonce"])
        
        try:
            plaintext = encryption.decrypt_data(ciphertext, nonce, key)
        except Exception:
            continue # Skip corrupted/invalid
            
        # The rotation clock is updated_at (only a new password restarts it), not created_at
        changed_at = datetime.datetime.fromisoformat(r["updated_at"] or r["created_at"])
        ttl_days = r["ttl_days"] or 90
        rule_days, rule_dont_care, rule_tag = database.rotation_rule(r.get("tags", []), meta)

        age_days = (now - changed_at).days
        is_decayed = age_days > (rule_days or ttl_days) and not r.get("dont_care") and not rule_dont_care
            
        history_plain = []
        if r.get("history") and r["history"] != "[]":
            try:
                hist_arr = json.loads(r["history"])
                for h in hist_arr:
                    hc = base64.b64decode(h["encrypted_password"])
                    hn = base64.b64decode(h["nonce"])
                    try:
                        hpt = encryption.decrypt_data(hc, hn, key)
                        history_plain.append({
                            "password": hpt,
                            "timestamp": h["timestamp"]
                        })
                    except Exception:
                        pass
            except Exception:
                pass

        results.append(PasswordResponse(
            id=r["id"],
            domain=r["domain"],
            username=r["username"],
            password=plaintext,
            created_at=r["created_at"],
            updated_at=r["updated_at"],
            ttl_days=ttl_days,
            strength_score=r["strength_score"] if r["strength_score"] is not None else 0.5,
            is_decayed=is_decayed,
            note_id=r.get("note_id"),
            history=history_plain,
            category=r.get("category"),
            dont_care=bool(r.get("dont_care")),
            breach_count=r.get("breach_count"),
            breach_checked_at=r.get("breach_checked_at"),
            tags=r.get("tags", []),
            rule_ttl_days=rule_days,
            rule_dont_care=rule_dont_care,
            rule_tag=rule_tag
        ))
    return results

@app.post("/api/passwords/{item_id}/split")
def split_login(item_id: int, req: SplitRequest, key: bytes = Depends(require_auth)):
    """Split a login that holds several usernames ("a@x.com, 555-0100") into one login per account.
    Each account takes the current password or one from the login's history, so an account whose
    password was overwritten by a shared change gets its own password back."""
    row = database.get_password_by_id(item_id)
    if not row:
        raise HTTPException(status_code=404, detail="Password not found")
    accounts = [(a.username.strip(), a.source) for a in req.accounts]
    names = [u for u, _ in accounts]
    if len(accounts) < 2 or not all(names):
        raise HTTPException(status_code=400, detail="Give at least two usernames to split into.")
    if len({u.lower() for u in names}) != len(names):
        raise HTTPException(status_code=400, detail="Each account needs a different username.")
    for u in names:
        clash = database.get_password_by_domain_user(row["domain"], u)
        if clash and clash["id"] != item_id:
            raise HTTPException(status_code=409, detail=f"{row['domain']} already has a separate login for {u}.")

    try:
        history = json.loads(row.get("history") or "[]")
    except ValueError:
        history = []

    def decrypt(enc, nonce):
        return encryption.decrypt_data(base64.b64decode(enc), base64.b64decode(nonce), key)

    current_pw = decrypt(row["encrypted_password"], row["nonce"])
    info = get_user_info()

    def resolve(source):
        """(password, when it was set, history older than it) for a source."""
        if source == "current":
            return current_pw, row["updated_at"], history
        try:
            i = int(source)
            h = history[i]
        except (ValueError, IndexError):
            raise HTTPException(status_code=400, detail="That previous password isn't in this login's history.")
        # A history entry's timestamp is when it was replaced, so it was set when the one before it was
        set_at = history[i - 1]["timestamp"] if i > 0 else row["created_at"]
        return decrypt(h["encrypted_password"], h["nonce"]), set_at, history[:i]

    built = []
    for username, source in accounts:
        pw, set_at, older = resolve(source)
        score, ttl = ml_engine.score_password(pw, info)
        enc, nonce = encryption.encrypt_data(pw, key)
        built.append({"username": username, "password": pw, "enc": base64.b64encode(enc).decode(), "nonce": base64.b64encode(nonce).decode(),
                      "score": score, "ttl": ttl, "updated_at": set_at, "history": older})

    first, rest = built[0], built[1:]
    first_history = first["history"]
    if first["password"] != current_pw:
        # The row's current password isn't this account's: keep it in history rather than drop it
        first_history = first_history + [{"encrypted_password": row["encrypted_password"], "nonce": row["nonce"], "timestamp": datetime.datetime.now().isoformat()}]
    new_ids = database.split_password(
        item_id,
        {"username": first["username"], "enc": first["enc"], "nonce": first["nonce"], "ttl": first["ttl"], "score": first["score"],
         "history": json.dumps(first_history[-20:]), "updated_at": first["updated_at"], "password_changed": first["password"] != current_pw},
        [{"domain": row["domain"], "username": b["username"], "enc": b["enc"], "nonce": b["nonce"], "created_at": row["created_at"],
          "updated_at": b["updated_at"], "ttl": b["ttl"], "score": b["score"], "history": json.dumps(b["history"][-20:]),
          "category": row.get("category"), "tags": row.get("tags", [])} for b in rest])
    database.add_security_log('PASSWORD_UPDATE', f'Split the {row["domain"]} login into {len(built)} accounts', 'info')
    notify_update()
    return {"ids": {first["username"]: item_id, **{b["username"]: i for b, i in zip(rest, new_ids)}}}

@app.post("/api/passwords/bulk")
def bulk_update(req: BulkRequest, key: bytes = Depends(require_auth)):
    known = {r["id"]: r for r in database.get_passwords()}
    ids = sorted({i for i in req.ids if i in known})
    if not ids:
        raise HTTPException(status_code=400, detail="No logins selected.")
    n = len(ids)
    what = f"{n} login{'s' if n != 1 else ''}"
    if req.action == "tag":
        tags = database.clean_tags(req.tags if req.tags is not None else ([req.category] if req.category else []))
        mode = req.mode if req.mode in ("add", "remove", "replace") else "add"
        if mode != "replace" and not tags:
            raise HTTPException(status_code=400, detail="Pick a tag.")
        database.set_tags_many(ids, tags, mode)
        if mode != "remove":
            _remember_tags(tags)
        names = ", ".join(tags)
        database.add_security_log('PASSWORD_UPDATE', {"add": f'Tagged {what} {names}', "remove": f'Removed {names} from {what}', "replace": f'Set the tags of {what} to {names}' if tags else f'Cleared the tags of {what}'}[mode], 'info')
    elif req.action in ("dont_care", "track"):
        database.set_dont_care_many(ids, req.action == "dont_care")
        database.add_security_log('PASSWORD_UPDATE', f"Marked {what} as don't care" if req.action == "dont_care" else f'Tracked {what} for rotation again', 'info')
    elif req.action == "delete":
        database.delete_passwords(ids)
        sites = ", ".join(sorted({known[i]["domain"] for i in ids})[:5])
        database.add_security_log('PASSWORD_DELETE', f'Deleted {what}: {sites}{" and more" if n > 5 else ""}', 'warn')
    else:
        raise HTTPException(status_code=400, detail="Unknown action.")
    notify_update()
    return {"updated": n}

# ── Breach check (Have I Been Pwned, k-anonymity) ──
# Only the first 5 hex characters of each password's SHA-1 hash are sent; the service returns every
# breached hash suffix with that prefix, and the match happens here. Padding hides how many real
# matches a prefix has. Passwords, usernames and sites never leave this machine.
PWNED_RANGE_URL = "https://api.pwnedpasswords.com/range/"

def _pwned_range(prefix: str) -> dict:
    res = requests.get(PWNED_RANGE_URL + prefix, headers={"Add-Padding": "true", "User-Agent": "Cipher-password-manager"}, timeout=12)
    res.raise_for_status()
    found = {}
    for line in res.text.splitlines():
        suffix, _, count = line.partition(":")
        try:
            n = int(count.strip())
        except ValueError:
            continue
        if n > 0:  # padding lines carry a count of 0
            found[suffix.strip().upper()] = n
    return found

@app.post("/api/breach-check")
def breach_check(key: bytes = Depends(require_auth)):
    rows = database.get_passwords()
    hashes = {}
    for r in rows:
        try:
            plaintext = encryption.decrypt_data(base64.b64decode(r["encrypted_password"]), base64.b64decode(r["nonce"]), key)
        except Exception:
            continue
        hashes[r["id"]] = (hashlib.sha1(plaintext.encode("utf-8")).hexdigest().upper(), r["encrypted_password"])
    if not hashes:
        return {"checked": 0, "breached": 0, "checked_at": None}
    prefixes = sorted({h[:5] for h, _ in hashes.values()})
    try:
        with ThreadPoolExecutor(max_workers=6) as pool:
            ranges = dict(zip(prefixes, pool.map(_pwned_range, prefixes)))
    except requests.RequestException:
        raise HTTPException(status_code=502, detail="Couldn't reach Have I Been Pwned. Check your internet connection and try again.")
    checked_at = datetime.datetime.now().isoformat()
    results = [(ranges[h[:5]].get(h[5:], 0), checked_at, pid, enc) for pid, (h, enc) in hashes.items()]
    database.set_breach_results(results)
    breached = sum(1 for count, *_ in results if count)
    database.add_security_log('BREACH_CHECK', f'Checked {len(results)} passwords against known breaches: {breached} found', 'warn' if breached else 'info')
    notify_update()
    return {"checked": len(results), "breached": breached, "checked_at": checked_at}

@app.get("/api/generate")
def generate_personalized_password(key: bytes = Depends(require_auth)):
    """Decrypts all passwords, feeds them to ML engine, and gets a new secure one matching user style"""
    rows = database.get_passwords()
    plaintexts = []
    for r in rows:
        ciphertext = base64.b64decode(r["encrypted_password"])
        nonce = base64.b64decode(r["nonce"])
        try:
            pt = encryption.decrypt_data(ciphertext, nonce, key)
            plaintexts.append(pt)
        except Exception:
            pass
            
    generated = ml_engine.generate_personalized_password(plaintexts)
    score, ttl = ml_engine.score_password(generated, get_user_info())
    return {
        "generated_password": generated,
        "score": score,
        "ttl_days": ttl
    }

def _csv_field(row: dict, *names: str) -> str:
    for n in names:
        if row.get(n):
            return row[n]
    return ""

def _host_from_url(url: str) -> str:
    url = url.strip()
    if "//" in url:
        url = url.split("//", 1)[1]
    host = url.split("/", 1)[0].split("?", 1)[0].split(":", 1)[0].lower()
    return host[4:] if host.startswith("www.") else host

@app.post("/api/import")
def import_csv(req: ImportRequest, _: bytes = Depends(require_auth)):
    salt = _verify_master(req.master_password)
    key = encryption.derive_key(req.master_password, salt)
    # Accept Chrome/Edge, Firefox and Bitwarden export headers (case-insensitive)
    reader = csv.DictReader(io.StringIO(req.csv_content.lstrip("\ufeff")))
    imported_count = 0
    skipped_count = 0
    info = get_user_info()

    for raw_row in reader:
        row = {(k or "").strip().lower(): (v or "") for k, v in raw_row.items()}
        url = _csv_field(row, 'url', 'login_uri', 'website').strip()
        name = _csv_field(row, 'name', 'title').strip()
        username = _csv_field(row, 'username', 'login_username', 'email').strip()
        password = _csv_field(row, 'password', 'login_password')

        if not password:
            skipped_count += 1
            continue

        # Prefer the real host from the URL so entries match sites during AutoFill
        name = (_host_from_url(url) if url else "") or name
        if not name:
            name = "Unknown Website"
            
        # Deduplication Check
        existing = database.get_password_by_domain_user(name, username)
        if existing:
            skipped_count += 1
            continue
            
        score, ttl_days = ml_engine.score_password(password, info)
        ciphertext, nonce = encryption.encrypt_data(password, key)
        
        try:
            database.add_password(
                name,
                username,
                base64.b64encode(ciphertext).decode('utf-8'),
                base64.b64encode(nonce).decode('utf-8'),
                ttl_days=ttl_days,
                strength_score=score,
                tags=auto_tags(name)
            )
            imported_count += 1
        except Exception:
            pass
            
    if imported_count > 0:
        database.add_security_log('VAULT_IMPORT', f'Imported {imported_count} credentials from CSV', 'info')
        notify_update()
    return {"message": f"Imported {imported_count} passwords ({skipped_count} skipped)",
            "count": imported_count, "skipped": skipped_count}

@app.post("/api/export")
def export_csv(req: ImportExportRequest, _: bytes = Depends(require_auth)):
    salt = _verify_master(req.master_password)
    key = encryption.derive_key(req.master_password, salt)
    rows = database.get_passwords()
    
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(['name', 'url', 'username', 'password'])
    
    for r in rows:
        c = base64.b64decode(r["encrypted_password"])
        n = base64.b64decode(r["nonce"])
        try:
            pt = encryption.decrypt_data(c, n, key)
            is_host = "." in r["domain"] and " " not in r["domain"]
            writer.writerow([r["domain"], f"https://{r['domain']}" if is_host else "", r["username"], pt])
        except Exception:
            pass
    database.add_security_log('VAULT_EXPORT', 'Vault exported to plaintext CSV', 'warn')
    return {"csv_content": output.getvalue()}

@app.get("/api/hotkey")
def get_hotkey_config():
    """Non-sensitive popup config Electron needs at startup, before the vault is unlocked."""
    position = database.get_config('popup_position') or "cursor"
    return {
        "hotkey": database.get_config('hotkey') or "ctrl+shift+l",
        "popup_position": position if position in POPUP_POSITIONS else "cursor",
    }

@app.get("/api/settings")
def get_settings(_: bytes = Depends(require_auth)):
    name = database.get_config('user_name') or ""
    pet = database.get_config('pet_name') or ""
    words_str = database.get_config('custom_words')
    words = json.loads(words_str) if words_str else []
    hotkey = database.get_config('hotkey') or "ctrl+shift+l"
    popup_position = database.get_config('popup_position') or "cursor"
    if popup_position not in POPUP_POSITIONS:
        popup_position = "cursor"
    auto_lock_enabled = database.get_config('auto_lock_enabled') or "true"
    auto_lock_minutes = database.get_config('auto_lock_minutes') or "15"
    fetch_favicons = database.get_config('fetch_favicons') or "false"
    return {
        "user_name": name, "pet_name": pet, "custom_words": words,
        "hotkey": hotkey, "popup_position": popup_position,
        "auto_lock_enabled": auto_lock_enabled == "true",
        "auto_lock_minutes": int(auto_lock_minutes),
        "fetch_favicons": fetch_favicons == "true"
    }

@app.post("/api/settings")
def update_settings(req: SettingsUpdateRequest, _: bytes = Depends(require_auth)):
    if req.user_name is not None:
        database.save_config('user_name', req.user_name.strip())
    if req.pet_name is not None:
        database.save_config('pet_name', req.pet_name.strip())
    if req.custom_words is not None:
        words = [w.strip() for w in req.custom_words if w and w.strip()]
        database.save_config('custom_words', json.dumps(words))
    if req.hotkey is not None:
        if not req.hotkey.strip():
            raise HTTPException(status_code=400, detail="Hotkey cannot be empty.")
        database.save_config('hotkey', req.hotkey.strip().lower())
    if req.popup_position is not None:
        if req.popup_position not in POPUP_POSITIONS:
            raise HTTPException(status_code=400, detail="Unknown popup position.")
        database.save_config('popup_position', req.popup_position)
    if req.auto_lock_enabled is not None:
        database.save_config('auto_lock_enabled', "true" if req.auto_lock_enabled else "false")
    if req.auto_lock_minutes is not None:
        database.save_config('auto_lock_minutes', str(max(1, min(240, req.auto_lock_minutes))))
    if req.fetch_favicons is not None:
        database.save_config('fetch_favicons', "true" if req.fetch_favicons else "false")
    return {"message": "Settings updated"}

DEFAULT_PRESET_TAGS = ["Work", "Personal", "Finance", "Social", "Entertainment", "Gaming", "Shopping", "Other"]

def get_stored_tags() -> List[str]:
    config_tags_str = database.get_config('all_tags')
    if config_tags_str is None:
        tags = list(DEFAULT_PRESET_TAGS)
        database.save_config('all_tags', json.dumps(tags))
        return tags
    try:
        return json.loads(config_tags_str)
    except Exception:
        return list(DEFAULT_PRESET_TAGS)

def save_stored_tags(tags: List[str]):
    database.save_config('all_tags', json.dumps(tags))

@app.get("/api/categories")
@app.get("/api/tags")
def get_categories_and_tags(_: bytes = Depends(require_auth)):
    """Return all active tags, combining stored tag list + any tags currently used in DB."""
    stored_tags = get_stored_tags()
    user_cats = database.get_categories()
    
    all_tags = list(stored_tags)
    for c in user_cats:
        if c and c not in all_tags:
            all_tags.append(c)
    return all_tags

@app.post("/api/categories")
@app.post("/api/tags")
def create_category_or_tag(req: CategoryRequest, _: bytes = Depends(require_auth)):
    tag_name = req.name.strip()
    if not tag_name:
        raise HTTPException(status_code=400, detail="Tag name cannot be empty")
    stored_tags = get_stored_tags()
    if not any(t.lower() == tag_name.lower() for t in stored_tags):
        stored_tags.append(tag_name)
        save_stored_tags(stored_tags)
    notify_update()
    return tag_name

@app.put("/api/categories/{old_name}")
@app.put("/api/tags/{old_name}")
def rename_category_or_tag(old_name: str, req: CategoryRenameRequest, _: bytes = Depends(require_auth)):
    new_name = req.new_name.strip()
    if not new_name:
        raise HTTPException(status_code=400, detail="Tag name cannot be empty")

    stored_tags = get_stored_tags()
    updated_tags = []
    for t in stored_tags:
        if t.lower() == old_name.lower():
            if new_name not in updated_tags:
                updated_tags.append(new_name)
        else:
            if t not in updated_tags:
                updated_tags.append(t)
    save_stored_tags(updated_tags)
    
    database.rename_tag_in_db(old_name, new_name)
    meta = database.get_tag_meta()
    src = meta.pop(old_name.lower(), None)
    if src and new_name.lower() not in meta:
        meta[new_name.lower()] = {**src, "name": new_name}
    database.save_tag_meta(meta)
    database.write_rotation_file()
    notify_update()
    return {"message": "Tag renamed successfully"}

@app.delete("/api/categories/{name}")
@app.delete("/api/tags/{name}")
def delete_category_or_tag(name: str, _: bytes = Depends(require_auth)):
    stored_tags = get_stored_tags()
    updated_tags = [t for t in stored_tags if t.lower() != name.lower()]
    save_stored_tags(updated_tags)
        
    database.delete_tag_in_db(name)
    meta = database.get_tag_meta()
    if meta.pop(name.lower(), None) is not None:
        database.save_tag_meta(meta)
    database.write_rotation_file()
    notify_update()
    return {"message": "Tag deleted successfully"}

# ── Tag settings: colour, icon, description, rotation rule, auto-tag patterns ──
TAG_COLOR_RE = re.compile(r'^#[0-9a-fA-F]{6}$')
TAG_ICON_RE = re.compile(r'^[a-zA-Z]{1,24}$')

def _remember_tags(tags: List[str]):
    stored = get_stored_tags()
    added = [t for t in tags if not any(s.lower() == t.lower() for s in stored)]
    if added:
        save_stored_tags(stored + added)

def _pattern_matches(pattern: str, domain: str) -> bool:
    """"*.edu" style patterns match the whole host; anything else matches part of the site name."""
    p, d = pattern.strip().lower(), (domain or "").strip().lower()
    if not p or not d:
        return False
    if "*" in p or "?" in p:
        return fnmatch(d, p) or fnmatch(d, "*." + p.lstrip("*."))
    return p in d

def auto_tags(domain: str, meta: dict = None) -> List[str]:
    meta = database.get_tag_meta() if meta is None else meta
    return [m.get("name") or key for key, m in meta.items() if any(_pattern_matches(p, domain) for p in m.get("patterns") or [])]

def _tags_for_new(domain: str, tags, category) -> List[str]:
    if tags is not None:
        chosen = database.clean_tags(tags)
    elif category:
        chosen = [category]
    else:
        chosen = auto_tags(domain)
    _remember_tags(chosen)
    return chosen

def _tag_meta_list() -> list:
    meta = database.get_tag_meta()
    names = list(get_stored_tags())
    for c in database.get_categories():
        if not any(n.lower() == c.lower() for n in names):
            names.append(c)
    counts = {}
    for r in database.get_passwords():
        for t in r.get("tags", []):
            counts[t.lower()] = counts.get(t.lower(), 0) + 1
    out = []
    for n in names:
        m = meta.get(n.lower()) or {}
        out.append({"name": n, "color": m.get("color"), "icon": m.get("icon"), "description": m.get("description") or "",
                    "rotate_days": m.get("rotate_days"), "dont_care": bool(m.get("dont_care")), "patterns": m.get("patterns") or [],
                    "count": counts.get(n.lower(), 0)})
    return out

@app.get("/api/tag-meta")
def list_tag_meta(_: bytes = Depends(require_auth)):
    return _tag_meta_list()

@app.put("/api/tag-meta/{name}")
def save_tag_settings(name: str, req: TagMetaRequest, _: bytes = Depends(require_auth)):
    new_name = req.name.strip()
    if not new_name:
        raise HTTPException(status_code=400, detail="Tag name cannot be empty")
    if len(new_name) > 40:
        raise HTTPException(status_code=400, detail="Keep tag names under 40 characters.")
    if req.color and not TAG_COLOR_RE.match(req.color):
        raise HTTPException(status_code=400, detail="Pick a colour from the palette.")
    if req.icon and not TAG_ICON_RE.match(req.icon):
        raise HTTPException(status_code=400, detail="Unknown icon.")
    if req.rotate_days is not None and not (1 <= req.rotate_days <= 3650):
        raise HTTPException(status_code=400, detail="Rotation must be between 1 day and 10 years.")
    existing = [t["name"] for t in _tag_meta_list()]
    if new_name.lower() != name.lower() and any(t.lower() == new_name.lower() for t in existing):
        raise HTTPException(status_code=409, detail=f"There's already a tag called {new_name}. Use Merge to combine them.")

    meta = database.get_tag_meta()
    if new_name != name:
        stored = get_stored_tags()
        save_stored_tags([new_name if t.lower() == name.lower() else t for t in stored] if any(t.lower() == name.lower() for t in stored) else stored + [new_name])
        database.rename_tag_in_db(name, new_name)
        meta.pop(name.lower(), None)
    else:
        _remember_tags([new_name])
    patterns = [p.strip() for p in req.patterns if p and p.strip()][:20]
    meta[new_name.lower()] = {"name": new_name, "color": req.color, "icon": req.icon, "description": (req.description or "").strip()[:200],
                              "rotate_days": None if req.dont_care else req.rotate_days, "dont_care": req.dont_care, "patterns": patterns}
    database.save_tag_meta(meta)
    database.write_rotation_file()
    database.add_security_log('SETTINGS_UPDATE', f'Updated the {new_name} tag', 'info')
    notify_update()
    return next(t for t in _tag_meta_list() if t["name"].lower() == new_name.lower())

@app.post("/api/tags/{name}/merge")
def merge_tags(name: str, req: TagMergeRequest, _: bytes = Depends(require_auth)):
    into = req.into.strip()
    if not into or into.lower() == name.lower():
        raise HTTPException(status_code=400, detail="Pick a different tag to merge into.")
    database.rename_tag_in_db(name, into)
    save_stored_tags([t for t in get_stored_tags() if t.lower() != name.lower()])
    _remember_tags([into])
    meta = database.get_tag_meta()
    src = meta.pop(name.lower(), None)
    if src and into.lower() not in meta:
        # Nothing set on the target yet: it inherits the merged tag's settings
        meta[into.lower()] = {**src, "name": into}
    elif src:
        meta[into.lower()]["patterns"] = list(dict.fromkeys((meta[into.lower()].get("patterns") or []) + (src.get("patterns") or [])))[:20]
    database.save_tag_meta(meta)
    database.write_rotation_file()
    database.add_security_log('SETTINGS_UPDATE', f'Merged the {name} tag into {into}', 'info')
    notify_update()
    return {"message": "Tags merged"}

@app.post("/api/tags/apply-rules")
def apply_tag_rules(_: bytes = Depends(require_auth)):
    """Add every tag whose auto-tag patterns match a login's site. Never removes a tag."""
    meta = database.get_tag_meta()
    changed = 0
    for r in database.get_passwords():
        extra = [t for t in auto_tags(r["domain"], meta) if not any(t.lower() == x.lower() for x in r.get("tags", []))]
        if extra:
            changed += database.set_tags_many([r["id"]], extra, "add")
    if changed:
        database.add_security_log('PASSWORD_UPDATE', f'Auto-tagged {changed} login{"s" if changed != 1 else ""}', 'info')
        notify_update()
    return {"updated": changed}

def _ensure_notes_tag(tags: List[str]) -> List[str]:
    res = list(tags)
    if not any(t.lower() == 'notes' for t in res):
        res.insert(0, 'notes')
    return res

@app.post("/api/notes")
def save_note(req: NoteSaveRequest, key: bytes = Depends(require_auth)):
    if not req.title.strip():
        raise HTTPException(status_code=400, detail="Note title is required.")
    existing = database.get_note_by_title(req.title)
    if existing:
        raise HTTPException(status_code=409, detail="Note with this title already exists. Use update instead.")
        
    ciphertext, nonce = encryption.encrypt_data(req.content, key)
    final_tags = _ensure_notes_tag(req.tags)
    
    note_id = database.add_note(
        req.title,
        base64.b64encode(ciphertext).decode('utf-8'),
        json.dumps(final_tags),
        base64.b64encode(nonce).decode('utf-8'),
        req.is_hidden
    )
    notify_update()
    return {"message": "Note saved successfully", "id": note_id}

@app.put("/api/notes/{item_id}")
def update_note(item_id: int, req: NoteUpdateRequest, key: bytes = Depends(require_auth)):
    if not any(n["id"] == item_id for n in database.get_notes()):
        raise HTTPException(status_code=404, detail="Note not found")
    clash = database.get_note_by_title(req.title)
    if clash and clash["id"] != item_id:
        raise HTTPException(status_code=409, detail="Another note already has this title.")
    ciphertext, nonce= encryption.encrypt_data(req.content, key)
    final_tags = _ensure_notes_tag(req.tags)
    database.update_note(
        n_id=item_id,
        title=req.title,
        enc_content=base64.b64encode(ciphertext).decode('utf-8'),
        tags=json.dumps(final_tags),
        nonce=base64.b64encode(nonce).decode('utf-8'),
        is_hidden=req.is_hidden
    )
    notify_update()
    return {"message": "Note updated successfully"}

@app.delete("/api/notes/{item_id}")
def remove_note(item_id: int, key: bytes = Depends(require_auth)):
    database.delete_note(item_id)
    notify_update()
    return {"message": "Note deleted successfully"}

@app.get("/api/notes", response_model=List[NoteResponse])
def get_all_notes(key: bytes = Depends(require_auth)):
    rows = database.get_notes()
    results = []
    for r in rows:
        ciphertext = base64.b64decode(r["encrypted_content"])
        nonce = base64.b64decode(r["nonce"])
        try:
            plaintext = encryption.decrypt_data(ciphertext, nonce, key)
        except Exception:
            continue
            
        tags_list = []
        try:
            tags_list = json.loads(r["tags"])
        except:
            pass
            
        tags_list = _ensure_notes_tag(tags_list)

        results.append(NoteResponse(
            id=r["id"],
            title=r["title"],
            content=plaintext,
            tags=tags_list,
            is_hidden=r.get("is_hidden", True),
            created_at=r["created_at"],
            updated_at=r["updated_at"]
        ))
    return results

# ── POPUP & HOTKEY AUTOTYPE ENDPOINTS ──
# Flow: Electron's global hotkey fires -> POST /api/popup/capture records the window the user is in
# (before the popup steals focus) -> popup is shown -> POST /api/popup/focus -> the popup renderer
# fetches GET /api/popup/context, which needs the vault unlocked since it exposes typed credentials.

class CaptureRequest(BaseModel):
    own_pids: List[int] = []

class FocusRequest(BaseModel):
    hwnd: int

class AutoTypePayload(BaseModel):
    username: str
    password: str
    submit: bool = True

@app.post("/api/popup/capture")
def capture_popup_target(req: CaptureRequest):
    desktop_agent.capture_target(set(req.own_pids))
    return {"ok": True}

@app.post("/api/popup/focus")
def focus_popup(req: FocusRequest):
    return {"ok": force_foreground(req.hwnd)}

@app.get("/api/popup/context")
def get_popup_context(_: bytes = Depends(require_auth)):
    return desktop_agent.context()

@app.post("/api/popup/autotype")
def execute_autotype(req: AutoTypePayload, _: bytes = Depends(require_auth)):
    ok, message = desktop_agent.autotype(req.username, req.password, req.submit)
    if not ok:
        raise HTTPException(status_code=409, detail=message)
    return {"status": "success", "message": message}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=PORT)
