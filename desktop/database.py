import sqlite3
import os
import json
from datetime import datetime, timedelta

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# The installed app keeps its data in %APPDATA%\Cipher (Electron passes CIPHER_DATA_DIR); running
# from source keeps it next to the code as before.
DATA_DIR = os.environ.get("CIPHER_DATA_DIR") or BASE_DIR
os.makedirs(DATA_DIR, exist_ok=True)
DB_PATH = os.environ.get("VALTR_DB", os.path.join(DATA_DIR, "vault.db"))
# When each password is due for rotation, for Motion (the task app) to remind you. Only the site
# and the date: never usernames or passwords. The site names are already unencrypted in vault.db.
ROTATION_FILE = os.environ.get("VALTR_ROTATION_FILE", os.path.join(os.path.dirname(DB_PATH), "rotation.json"))
DEFAULT_TTL_DAYS = 365  # as the vault's health check (web_ui/app.js computeFlags)

def _connect():
    return sqlite3.connect(DB_PATH, timeout=10)

def init_db():
    conn = _connect()
    cursor = conn.cursor()

    # Table to store master password verification data and settings
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS config (
            key TEXT PRIMARY KEY,
            value TEXT
        )
    ''')

    # Table to store encrypted passwords (created before the column migrations below run)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS passwords (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            domain TEXT NOT NULL,
            username TEXT NOT NULL,
            encrypted_password TEXT NOT NULL,
            nonce TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            ttl_days INTEGER,
            strength_score REAL,
            note_id INTEGER,
            history TEXT DEFAULT '[]',
            category TEXT DEFAULT NULL
        )
    ''')

    # Table to store secure notes
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            encrypted_content TEXT NOT NULL,
            tags TEXT DEFAULT '[]',
            nonce TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            is_hidden INTEGER DEFAULT 1
        )
    ''')

    # Table to store security and audit log events
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS security_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            description TEXT NOT NULL,
            severity TEXT NOT NULL DEFAULT 'info',
            timestamp TEXT NOT NULL,
            ip_address TEXT DEFAULT '127.0.0.1'
        )
    ''')

    # Migrations for databases created by older versions
    migrations = [
        "ALTER TABLE notes ADD COLUMN tags TEXT DEFAULT '[]'",
        "ALTER TABLE notes ADD COLUMN is_hidden INTEGER DEFAULT 1",
        "ALTER TABLE passwords ADD COLUMN note_id INTEGER",
        "ALTER TABLE passwords ADD COLUMN history TEXT DEFAULT '[]'",
        "ALTER TABLE passwords ADD COLUMN category TEXT DEFAULT NULL",
        # "Don't care": a login kept for the record, never rotated (no expiry warnings, no Motion task)
        "ALTER TABLE passwords ADD COLUMN dont_care INTEGER DEFAULT 0",
        # Breach check (Have I Been Pwned): times the password appears in known breaches, and when it
        # was checked. NULL = not checked since the password was set.
        "ALTER TABLE passwords ADD COLUMN breach_count INTEGER DEFAULT NULL",
        "ALTER TABLE passwords ADD COLUMN breach_checked_at TEXT DEFAULT NULL",
        # Several tags per login, as a JSON list. category stays in step as the first (main) tag.
        "ALTER TABLE passwords ADD COLUMN tags TEXT DEFAULT NULL",
    ]
    for stmt in migrations:
        try:
            cursor.execute(stmt)
        except sqlite3.OperationalError:
            pass

    # Carry single tags over into the tag list
    for pid, cat in cursor.execute("SELECT id, category FROM passwords WHERE tags IS NULL").fetchall():
        cursor.execute('UPDATE passwords SET tags = ? WHERE id = ?', (json.dumps([cat] if cat else []), pid))

    # Drop dangling note links left behind by deleted notes
    cursor.execute('UPDATE passwords SET note_id = NULL WHERE note_id IS NOT NULL AND note_id NOT IN (SELECT id FROM notes)')

    conn.commit()
    conn.close()

def wipe_all():
    """Delete every record (used by vault reset)."""
    conn = _connect()
    conn.execute("DELETE FROM config")
    conn.execute("DELETE FROM passwords")
    conn.execute("DELETE FROM notes")
    conn.execute("DELETE FROM security_logs")
    conn.commit()
    conn.close()
    write_rotation_file()

def get_password_by_id(p_id: int):
    return next((r for r in get_passwords() if r["id"] == p_id), None)

def save_config(key: str, value: str):
    conn = _connect()
    cursor = conn.cursor()
    cursor.execute('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)', (key, value))
    conn.commit()
    conn.close()

def get_config(key: str):
    conn = _connect()
    cursor = conn.cursor()
    cursor.execute('SELECT value FROM config WHERE key = ?', (key,))
    row = cursor.fetchone()
    conn.close()
    return row[0] if row else None

def is_vault_setup() -> bool:
    return get_config('salt') is not None

# ── Tags ──
def clean_tags(tags) -> list:
    """Trimmed, de-duplicated (case-insensitively) tag names, in order."""
    out, seen = [], set()
    for t in tags or []:
        t = str(t or '').strip()
        if t and t.lower() not in seen:
            seen.add(t.lower())
            out.append(t)
    return out

def _tags_from(tags_json, category) -> list:
    try:
        tags = json.loads(tags_json) if tags_json else None
    except ValueError:
        tags = None
    if tags is None:
        tags = [category] if category else []
    return clean_tags(tags)

def get_tag_meta() -> dict:
    """Per-tag settings keyed by lower-case name: name, color, icon, description, rotate_days,
    dont_care, patterns (auto-tag rules)."""
    try:
        meta = json.loads(get_config('tag_meta') or '{}')
        return meta if isinstance(meta, dict) else {}
    except ValueError:
        return {}

def save_tag_meta(meta: dict):
    save_config('tag_meta', json.dumps(meta))

def rotation_rule(tags: list, meta: dict = None):
    """The tag rule that governs a login's rotation: (days or None, dont_care, tag name or None).
    "Don't care" on any tag wins; otherwise the strictest (shortest) rotation applies."""
    meta = get_tag_meta() if meta is None else meta
    days, by = None, None
    for t in tags:
        m = meta.get(t.lower()) or {}
        if m.get('dont_care'):
            return None, True, m.get('name') or t
        d = m.get('rotate_days')
        if isinstance(d, int) and d > 0 and (days is None or d < days):
            days, by = d, m.get('name') or t
    return days, False, by

def write_rotation_file():
    """Rewrite rotation.json from the vault. Never raises: a reminder file must not break saving."""
    try:
        conn = _connect()
        rows = conn.execute('SELECT id, domain, created_at, updated_at, ttl_days, dont_care, tags, category FROM passwords').fetchall()
        conn.close()
        meta = get_tag_meta()
        items = []
        for pid, domain, created_at, updated_at, ttl_days, dont_care, tags_json, category in rows:
            rule_days, rule_dont_care, _ = rotation_rule(_tags_from(tags_json, category), meta)
            if dont_care or rule_dont_care:
                continue  # marked "don't care", by hand or by a tag rule: no rotation reminders
            ttl_days = rule_days or ttl_days
            try:
                changed = datetime.fromisoformat(updated_at or created_at)
            except (TypeError, ValueError):
                continue
            ttl = ttl_days or DEFAULT_TTL_DAYS
            items.append({
                "id": pid,
                "site": domain,
                "changed": changed.date().isoformat(),
                "due": (changed + timedelta(days=ttl)).date().isoformat(),
            })
        out = {"app": "valtr", "version": 1, "written_at": datetime.now().isoformat(timespec="seconds"), "passwords": items}
        tmp = ROTATION_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(out, f, indent=1)
        os.replace(tmp, ROTATION_FILE)
    except Exception:
        pass

def add_password(domain: str, username: str, enc_pass: str, nonce: str, ttl_days: int, strength_score: float, note_id: int = None, history: str = '[]', category: str = None, tags: list = None):
    tags = clean_tags(tags if tags is not None else ([category] if category else []))
    conn = _connect()
    cursor = conn.cursor()
    now = datetime.now().isoformat()
    cursor.execute('''
        INSERT INTO passwords (domain, username, encrypted_password, nonce, created_at, updated_at, ttl_days, strength_score, note_id, history, category, tags)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ''', (domain, username, enc_pass, nonce, now, now, ttl_days, strength_score, note_id, history, tags[0] if tags else None, json.dumps(tags)))
    conn.commit()
    conn.close()
    write_rotation_file()

def update_password(p_id: int, domain: str, username: str, enc_pass: str, nonce: str, ttl_days: int, strength_score: float, note_id: int = None, history: str = '[]', category: str = None, password_changed: bool = True, tags: list = None):
    tags = clean_tags(tags if tags is not None else ([category] if category else []))
    category = tags[0] if tags else None
    conn = _connect()
    cursor = conn.cursor()
    cursor.execute('''
        UPDATE passwords
        SET domain = ?, username = ?, encrypted_password = ?, nonce = ?, ttl_days = ?, strength_score = ?, note_id = ?, history = ?, category = ?, tags = ?
        WHERE id = ?
    ''', (domain, username, enc_pass, nonce, ttl_days, strength_score, note_id, history, category, json.dumps(tags), p_id))
    # updated_at is the rotation clock: only a new password restarts it, not a rename or re-tag.
    # A new password also hasn't been breach-checked yet.
    if password_changed:
        cursor.execute('UPDATE passwords SET updated_at = ?, breach_count = NULL, breach_checked_at = NULL WHERE id = ?', (datetime.now().isoformat(), p_id))
    conn.commit()
    conn.close()
    write_rotation_file()

def set_dont_care(p_id: int, value: bool) -> bool:
    """Mark a login as "don't care" (or track it again). Returns False if there is no such login."""
    conn = _connect()
    cur = conn.execute('UPDATE passwords SET dont_care = ? WHERE id = ?', (1 if value else 0, p_id))
    conn.commit()
    conn.close()
    write_rotation_file()
    return cur.rowcount > 0

def set_dont_care_many(ids: list, value: bool) -> int:
    conn = _connect()
    cur = conn.executemany('UPDATE passwords SET dont_care = ? WHERE id = ?', [(1 if value else 0, i) for i in ids])
    conn.commit()
    conn.close()
    write_rotation_file()
    return cur.rowcount

def set_tags_many(ids: list, tags: list, mode: str = 'add') -> int:
    """mode: add (keep existing tags), remove, or replace."""
    tags = clean_tags(tags)
    lower = {t.lower() for t in tags}
    conn = _connect()
    cur = conn.cursor()
    q = 'SELECT id, tags, category FROM passwords WHERE id IN (%s)' % ','.join('?' * len(ids))
    changed = 0
    for pid, tj, cat in cur.execute(q, ids).fetchall():
        current = _tags_from(tj, cat)
        if mode == 'replace':
            new = tags
        elif mode == 'remove':
            new = [t for t in current if t.lower() not in lower]
        else:
            new = clean_tags(current + tags)
        if new != current:
            cur.execute('UPDATE passwords SET tags = ?, category = ? WHERE id = ?', (json.dumps(new), new[0] if new else None, pid))
            changed += 1
    conn.commit()
    conn.close()
    write_rotation_file()
    return changed

def delete_passwords(ids: list) -> int:
    conn = _connect()
    cur = conn.executemany('DELETE FROM passwords WHERE id = ?', [(i,) for i in ids])
    conn.commit()
    conn.close()
    write_rotation_file()
    return cur.rowcount

def set_breach_results(results: list) -> int:
    """results: (count, checked_at, id, encrypted_password) tuples. A row whose password changed while
    the check ran keeps its NULL (unchecked) state rather than a result for the old password."""
    conn = _connect()
    cur = conn.executemany('UPDATE passwords SET breach_count = ?, breach_checked_at = ? WHERE id = ? AND encrypted_password = ?', results)
    conn.commit()
    conn.close()
    return cur.rowcount

def split_password(p_id: int, first: dict, others: list) -> list:
    """Turn one login with several usernames into one login per account, in one transaction.
    first: new values for the existing row; others: rows to add. Returns the new rows' ids."""
    conn = _connect()
    cur = conn.cursor()
    cur.execute('SELECT dont_care FROM passwords WHERE id = ?', (p_id,))
    dont_care = (cur.fetchone() or [0])[0] or 0
    reset_breach = ', breach_count = NULL, breach_checked_at = NULL' if first["password_changed"] else ''
    cur.execute(f'UPDATE passwords SET username = ?, encrypted_password = ?, nonce = ?, ttl_days = ?, strength_score = ?, history = ?, updated_at = ?{reset_breach} WHERE id = ?',
                (first["username"], first["enc"], first["nonce"], first["ttl"], first["score"], first["history"], first["updated_at"], p_id))
    ids = []
    for o in others:
        tags = clean_tags(o.get("tags") or ([o["category"]] if o.get("category") else []))
        cur.execute('INSERT INTO passwords (domain, username, encrypted_password, nonce, created_at, updated_at, ttl_days, strength_score, note_id, history, category, dont_care, tags) '
                    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)',
                    (o["domain"], o["username"], o["enc"], o["nonce"], o["created_at"], o["updated_at"], o["ttl"], o["score"], o["history"], tags[0] if tags else None, dont_care, json.dumps(tags)))
        ids.append(cur.lastrowid)
    conn.commit()
    conn.close()
    write_rotation_file()
    return ids

def delete_password(p_id: int):
    conn = _connect()
    cursor = conn.cursor()
    cursor.execute('DELETE FROM passwords WHERE id = ?', (p_id,))
    conn.commit()
    conn.close()
    write_rotation_file()

def get_passwords():
    conn = _connect()
    cursor = conn.cursor()
    cursor.execute('SELECT id, domain, username, encrypted_password, nonce, created_at, updated_at, ttl_days, strength_score, note_id, history, category, dont_care, breach_count, breach_checked_at, tags FROM passwords')
    rows = cursor.fetchall()
    conn.close()
    
    results = []
    for r in rows:
        results.append({
            "id": r[0],
            "domain": r[1],
            "username": r[2],
            "encrypted_password": r[3],
            "nonce": r[4],
            "created_at": r[5],
            "updated_at": r[6],
            "ttl_days": r[7],
            "strength_score": r[8],
            "note_id": r[9] if len(r) > 9 else None,
            "history": r[10] if len(r) > 10 and r[10] else '[]',
            "category": r[11] if len(r) > 11 else None,
            "dont_care": bool(r[12]) if len(r) > 12 else False,
            "breach_count": r[13] if len(r) > 13 else None,
            "breach_checked_at": r[14] if len(r) > 14 else None,
            "tags": _tags_from(r[15] if len(r) > 15 else None, r[11])
        })
    return results

def get_password_by_domain_user(domain: str, username: str):
    conn = _connect()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT id, encrypted_password, nonce, created_at, updated_at, ttl_days, strength_score, note_id, history, category 
        FROM passwords 
        WHERE lower(domain) = lower(?) AND lower(username) = lower(?)
    ''', (domain, username))
    row = cursor.fetchone()
    conn.close()
    if row:
        return {
            "id": row[0],
            "encrypted_password": row[1],
            "nonce": row[2],
            "created_at": row[3],
            "updated_at": row[4],
            "ttl_days": row[5],
            "strength_score": row[6],
            "note_id": row[7] if len(row) > 7 else None,
            "history": row[8] if len(row) > 8 and row[8] else '[]',
            "category": row[9] if len(row) > 9 else None
        }
    return None

def get_categories():
    """Return list of distinct non-null categories from passwords."""
    conn = _connect()
    cursor = conn.cursor()
    rows = cursor.execute("SELECT tags, category FROM passwords").fetchall()
    conn.close()
    return sorted(clean_tags(t for tj, cat in rows for t in _tags_from(tj, cat)), key=str.lower)

def rename_category_in_db(old_name: str, new_name: str):
    rename_tag_in_db(old_name, new_name)

def delete_category_in_db(name: str):
    delete_tag_in_db(name)

def rename_tag_in_db(old_name: str, new_name: str):
    conn = _connect()
    cursor = conn.cursor()
    for pid, tj, cat in cursor.execute('SELECT id, tags, category FROM passwords').fetchall():
        current = _tags_from(tj, cat)
        if any(t.lower() == old_name.lower() for t in current):
            new = clean_tags([new_name if t.lower() == old_name.lower() else t for t in current])
            cursor.execute('UPDATE passwords SET tags = ?, category = ? WHERE id = ?', (json.dumps(new), new[0] if new else None, pid))
    cursor.execute('SELECT id, tags FROM notes')
    rows = cursor.fetchall()
    for n_id, tags_json in rows:
        try:
            tags = json.loads(tags_json) if tags_json else []
            updated = False
            new_tags = []
            for t in tags:
                if t.lower() == old_name.lower():
                    new_tags.append(new_name)
                    updated = True
                else:
                    new_tags.append(t)
            if updated:
                cursor.execute('UPDATE notes SET tags = ? WHERE id = ?', (json.dumps(new_tags), n_id))
        except Exception:
            pass
    conn.commit()
    conn.close()

def delete_tag_in_db(name: str):
    conn = _connect()
    cursor = conn.cursor()
    for pid, tj, cat in cursor.execute('SELECT id, tags, category FROM passwords').fetchall():
        current = _tags_from(tj, cat)
        new = [t for t in current if t.lower() != name.lower()]
        if new != current:
            cursor.execute('UPDATE passwords SET tags = ?, category = ? WHERE id = ?', (json.dumps(new), new[0] if new else None, pid))
    cursor.execute('SELECT id, tags FROM notes')
    rows = cursor.fetchall()
    for n_id, tags_json in rows:
        try:
            tags = json.loads(tags_json) if tags_json else []
            new_tags = [t for t in tags if t.lower() != name.lower()]
            if len(new_tags) != len(tags):
                cursor.execute('UPDATE notes SET tags = ? WHERE id = ?', (json.dumps(new_tags), n_id))
        except Exception:
            pass
    conn.commit()
    conn.close()

def add_note(title: str, enc_content: str, tags: str, nonce: str, is_hidden: bool = True):
    conn = _connect()
    cursor = conn.cursor()
    now = datetime.now().isoformat()
    cursor.execute('''
        INSERT INTO notes (title, encrypted_content, tags, nonce, created_at, updated_at, is_hidden)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    ''', (title, enc_content, tags, nonce, now, now, int(is_hidden)))
    note_id = cursor.lastrowid
    conn.commit()
    conn.close()
    return note_id

def update_note(n_id: int, title: str, enc_content: str, tags: str, nonce: str, is_hidden: bool = True):
    conn = _connect()
    cursor = conn.cursor()
    now = datetime.now().isoformat()
    cursor.execute('''
        UPDATE notes 
        SET title = ?, encrypted_content = ?, tags = ?, nonce = ?, updated_at = ?, is_hidden = ?
        WHERE id = ?
    ''', (title, enc_content, tags, nonce, now, int(is_hidden), n_id))
    conn.commit()
    conn.close()

def delete_note(n_id: int):
    conn = _connect()
    cursor = conn.cursor()
    cursor.execute('UPDATE passwords SET note_id = NULL WHERE note_id = ?', (n_id,))
    cursor.execute('DELETE FROM notes WHERE id = ?', (n_id,))
    conn.commit()
    conn.close()

def get_notes():
    conn = _connect()
    cursor = conn.cursor()
    cursor.execute('SELECT id, title, encrypted_content, tags, nonce, created_at, updated_at, is_hidden FROM notes')
    rows = cursor.fetchall()
    conn.close()
    
    results = []
    for r in rows:
        results.append({
            "id": r[0],
            "title": r[1],
            "encrypted_content": r[2],
            "tags": r[3],
            "nonce": r[4],
            "created_at": r[5],
            "updated_at": r[6],
            "is_hidden": bool(r[7] if r[7] is not None else 1)
        })
    return results

def get_note_by_title(title: str):
    conn = _connect()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT id, encrypted_content, tags, nonce, created_at, updated_at, is_hidden
        FROM notes 
        WHERE title = ?
    ''', (title,))
    row = cursor.fetchone()
    conn.close()
    if row:
        return {
            "id": row[0],
            "encrypted_content": row[1],
            "tags": row[2],
            "nonce": row[3],
            "created_at": row[4],
            "updated_at": row[5],
            "is_hidden": bool(row[6] if row[6] is not None else 1)
        }
    return None

def add_security_log(event_type: str, description: str, severity: str = 'info'):
    conn = _connect()
    cursor = conn.cursor()
    now = datetime.now().isoformat()
    cursor.execute('''
        INSERT INTO security_logs (event_type, description, severity, timestamp)
        VALUES (?, ?, ?, ?)
    ''', (event_type, description, severity, now))
    conn.commit()
    conn.close()

def get_security_logs(limit: int = 100):
    conn = _connect()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT id, event_type, description, severity, timestamp, ip_address
        FROM security_logs
        ORDER BY id DESC
        LIMIT ?
    ''', (limit,))
    rows = cursor.fetchall()
    conn.close()
    return [{
        "id": r[0],
        "event_type": r[1],
        "description": r[2],
        "severity": r[3],
        "timestamp": r[4],
        "ip_address": r[5]
    } for r in rows]

if __name__ == "__main__":
    init_db()
