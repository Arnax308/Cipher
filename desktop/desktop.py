"""Desktop integration: target-window capture, browser URL resolution, focus handling and autotype.

The global hotkey itself is owned by Electron (globalShortcut). When it fires, Electron asks the
backend to capture the *current* foreground window before the popup is shown, so the window the
user was working in becomes the AutoFill target.
"""
import ctypes
import logging
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from ctypes import wintypes

import keyboard

logger = logging.getLogger(__name__)

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

# Segment-based keylogger: captures discrete tokens, not sentences
# Each segment is a space-free string. Tab/Enter create field-break markers.
_current_word = []       # Characters of the word currently being typed
_segments = []           # List of (text, delimiter) tuples — delimiter is 'space'/'tab'/'enter'/None
_buffer_lock = threading.Lock()
_suppress_logging = False  # True while we are autotyping, so we never record our own keystrokes


def _is_password_like(s):
    """Heuristic: 8+ chars with at least 3 of uppercase, lowercase, digits and symbols."""
    if len(s) < 8:
        return False
    has_upper = any(c.isupper() for c in s)
    has_lower = any(c.islower() for c in s)
    has_digit = any(c.isdigit() for c in s)
    has_symbol = any(not c.isalnum() for c in s)
    return sum([has_upper, has_lower, has_digit, has_symbol]) >= 3


def _finalize_word(delimiter):
    """Push the current word into segments with its trailing delimiter."""
    word = "".join(_current_word).strip()
    if word:
        _segments.append((word, delimiter))
    _current_word.clear()
    if len(_segments) > 30:
        _segments.pop(0)


def _extract_credentials():
    """Analyze segments to find the best (username, password) candidate pair."""
    if not _segments:
        return "", ""

    # Strategy 1: a password-like segment, with its tab-delimited predecessor as the username
    for i in range(len(_segments) - 1, -1, -1):
        text, _ = _segments[i]
        if _is_password_like(text):
            username = ""
            if i > 0:
                prev_text, prev_delim = _segments[i - 1]
                if prev_delim == 'tab':
                    username = prev_text
            return username, text

    # Strategy 2: fall back to tab/enter delimited groups (e.g. user[TAB]short_pass)
    groups, current = [], []
    for text, delim in _segments:
        current.append(text)
        if delim in ('tab', 'enter'):
            groups.append(" ".join(current))
            current = []
    if current:
        groups.append(" ".join(current))
    if len(groups) >= 2:
        return groups[-2], groups[-1]
    return "", ""


def keylog_callback(e):
    if _suppress_logging or e.event_type != keyboard.KEY_DOWN or not e.name:
        return
    with _buffer_lock:
        if e.name in ('shift', 'ctrl', 'alt', 'win', 'cmd', 'caps lock', 'esc'):
            return
        if len(e.name) == 1:
            _current_word.append(e.name)
        elif e.name == "space":
            _finalize_word('space')
        elif e.name == "tab":
            _finalize_word('tab')
        elif e.name == "enter":
            _finalize_word('enter')
        elif e.name == "backspace" and _current_word:
            _current_word.pop()


# ── Typing via SendInput ──
# Each character is sent as a KEYEVENTF_UNICODE event. Unlike pywinauto's send_keys this involves no
# Shift/AltGr presses (which raced and occasionally dropped the next character), works with any
# keyboard layout, and needs no escaping of characters like + ^ % ~ ( ) { }.
INPUT_KEYBOARD = 1
KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004
VK_TAB = 0x09
VK_RETURN = 0x0D
_MODIFIER_VKS = (0x10, 0x11, 0x12, 0x5B, 0x5C)  # Shift, Ctrl, Alt, LWin, RWin


class _KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]


class _MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]


class _INPUTUNION(ctypes.Union):
    _fields_ = [("ki", _KEYBDINPUT), ("mi", _MOUSEINPUT)]  # mouse member sizes the union correctly


class _INPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("u", _INPUTUNION)]


def _key_input(vk=0, scan=0, flags=0):
    return _INPUT(type=INPUT_KEYBOARD, u=_INPUTUNION(ki=_KEYBDINPUT(wVk=vk, wScan=scan, dwFlags=flags, time=0, dwExtraInfo=0)))


def _send_inputs(*inputs):
    arr = (_INPUT * len(inputs))(*inputs)
    return user32.SendInput(len(inputs), arr, ctypes.sizeof(_INPUT))


def press_key(vk):
    _send_inputs(_key_input(vk=vk), _key_input(vk=vk, flags=KEYEVENTF_KEYUP))


def type_text(text: str, delay: float = 0.008):
    for ch in text:
        if ch == "\t":
            press_key(VK_TAB)
        elif ch in "\r\n":
            press_key(VK_RETURN)
        else:
            units = ch.encode("utf-16-le")
            for i in range(0, len(units), 2):  # astral characters need a surrogate pair
                code = int.from_bytes(units[i:i + 2], "little")
                _send_inputs(_key_input(scan=code, flags=KEYEVENTF_UNICODE),
                             _key_input(scan=code, flags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP))
        time.sleep(delay)


def wait_for_modifiers_released(timeout: float = 1.5):
    """Held Ctrl/Shift/Alt (e.g. from the hotkey) would turn typed characters into shortcuts."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        if not any(user32.GetAsyncKeyState(vk) & 0x8000 for vk in _MODIFIER_VKS):
            return
        time.sleep(0.03)


def _window_title(hwnd) -> str:
    length = user32.GetWindowTextLengthW(hwnd)
    buff = ctypes.create_unicode_buffer(length + 1)
    user32.GetWindowTextW(hwnd, buff, length + 1)
    return buff.value


def _window_pid(hwnd) -> int:
    pid = ctypes.c_ulong(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def force_foreground(hwnd) -> bool:
    """Bring a window to the foreground even when our process does not own the current foreground.

    Windows refuses SetForegroundWindow from background processes; temporarily attaching our input
    queue to the foreground thread's lifts that restriction.
    """
    if not hwnd or not user32.IsWindow(hwnd):
        return False
    if user32.GetForegroundWindow() == hwnd:
        return True
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, 9)  # SW_RESTORE

    fg = user32.GetForegroundWindow()
    fg_thread = user32.GetWindowThreadProcessId(fg, None) if fg else 0
    our_thread = kernel32.GetCurrentThreadId()
    target_thread = user32.GetWindowThreadProcessId(hwnd, None)
    attached = []
    try:
        for t in {fg_thread, target_thread}:
            if t and t != our_thread and user32.AttachThreadInput(our_thread, t, True):
                attached.append(t)
        user32.BringWindowToTop(hwnd)
        user32.SetForegroundWindow(hwnd)
        user32.SetFocus(hwnd)
    finally:
        for t in attached:
            user32.AttachThreadInput(our_thread, t, False)

    if user32.GetForegroundWindow() != hwnd:
        # Last resort: a synthetic ALT tap grants this process foreground rights
        user32.keybd_event(0x12, 0, 0, 0)
        user32.keybd_event(0x12, 0, 2, 0)
        user32.SetForegroundWindow(hwnd)
    return user32.GetForegroundWindow() == hwnd


# ── Browser URL resolution ──
# Reads the address bar through UI Automation directly (one FindAll over the window's Edit controls)
# instead of pywinauto's Python-side tree walk, whose lookups retried for 5 s on every miss.
_BROWSER_EXES = {
    "chrome.exe", "msedge.exe", "brave.exe", "opera.exe", "opera_gx.exe", "vivaldi.exe", "chromium.exe",
    "thorium.exe", "arc.exe", "firefox.exe", "librewolf.exe", "waterfox.exe", "floorp.exe", "zen.exe",
}
# Locale-independent markers: Chromium's omnibox class ('OmniboxViewViews', Brave: 'BraveOmniboxViewViews')
# and Firefox's URL bar automation id; English names are only a last resort.
_ADDRESS_BAR_NAMES = {"Address and search bar", "Search or enter address", "Search with Google or enter address"}


def _process_exe(pid: int) -> str:
    handle = kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return ""
    try:
        size = wintypes.DWORD(1024)
        buf = ctypes.create_unicode_buffer(size.value)
        if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
            return os.path.basename(buf.value).lower()
        return ""
    finally:
        kernel32.CloseHandle(handle)


class UrlResolver:
    """Resolves the URL shown in a browser window. All UI Automation calls run on one worker thread
    (COM objects stay in their apartment), and the address-bar element is cached per window so a
    repeat lookup is a single property read."""

    def __init__(self):
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="valtr-uia", initializer=self._init_thread)
        self._uia = None
        self._mod = None
        self._elements = {}  # hwnd -> address bar IUIAutomationElement

    def _init_thread(self):
        import comtypes
        import comtypes.client
        try:
            comtypes.CoInitializeEx(comtypes.COINIT_MULTITHREADED)
        except OSError:
            pass  # COM already initialised on this thread
        self._mod = comtypes.client.GetModule("UIAutomationCore.dll")
        self._uia = comtypes.client.CreateObject(self._mod.CUIAutomation, interface=self._mod.IUIAutomation)

    def warm_up(self):
        """Pay the one-off COM / UI Automation start-up cost before the first hotkey press."""
        self._pool.submit(lambda: None)

    def submit(self, hwnd):
        return self._pool.submit(self._resolve, hwnd)

    def resolve(self, hwnd, timeout: float = 2.0) -> str:
        try:
            return self.submit(hwnd).result(timeout)
        except Exception:
            return ""

    def _resolve(self, hwnd) -> str:
        if not hwnd or not user32.IsWindow(hwnd) or _process_exe(_window_pid(hwnd)) not in _BROWSER_EXES:
            return ""
        element = self._elements.get(hwnd)
        if element is not None:
            try:
                return self._normalise(self._value(element))
            except Exception:
                self._elements.pop(hwnd, None)  # browser rebuilt its toolbar; look it up again
        try:
            element = self._find_address_bar(hwnd)
        except Exception as exc:
            logger.debug(f"UIA lookup failed: {exc}")
            return ""
        if element is None:
            return ""
        self._elements = {h: e for h, e in self._elements.items() if user32.IsWindow(h)}
        self._elements[hwnd] = element
        try:
            return self._normalise(self._value(element))
        except Exception:
            return ""

    def _find_address_bar(self, hwnd):
        m = self._mod
        root = self._uia.ElementFromHandle(hwnd)
        edits = root.FindAll(m.TreeScope_Descendants,
                             self._uia.CreatePropertyCondition(m.UIA_ControlTypePropertyId, m.UIA_EditControlTypeId))
        for i in range(edits.Length):
            e = edits.GetElement(i)
            if ((e.CurrentClassName or "").endswith("OmniboxViewViews")
                    or e.CurrentAutomationId == "urlbar-input"
                    or e.CurrentName in _ADDRESS_BAR_NAMES):
                return e
        return None

    def _value(self, element) -> str:
        pattern = element.GetCurrentPattern(self._mod.UIA_ValuePatternId)
        return pattern.QueryInterface(self._mod.IUIAutomationValuePattern).CurrentValue or ""

    @staticmethod
    def _normalise(url: str) -> str:
        url = url.strip()
        if not url or " " in url:
            return ""  # empty, or the user is typing a search query
        if "://" in url:
            scheme = url.split("://", 1)[0].lower()
            # chrome://settings, edge://newtab, file:///C:/..., view-source: are not sites
            return url if scheme in ("http", "https") else ""
        if "." not in url.split("/", 1)[0]:
            return ""  # "localhost:3000", "newtab", a one-word search
        return "https://" + url


url_resolver = UrlResolver()


class DesktopIntegration:
    def __init__(self):
        self.target_hwnd = 0
        self.target_title = ""
        self.typed_user = ""
        self.typed_pass = ""
        self.captured_at = 0.0
        self.is_browser = False
        self._url_future = None  # URL lookup started by capture_target
        self._lock = threading.Lock()

    def start_listener(self):
        try:
            keyboard.unhook(keylog_callback)
        except Exception:
            pass
        try:
            keyboard.hook(keylog_callback)
        except Exception as exc:
            logger.warning(f"Keyboard hook unavailable: {exc}")

    def capture_target(self, own_pids=()):
        """Record the window the user was in when they pressed the hotkey. Must be fast."""
        hwnd = user32.GetForegroundWindow()
        if hwnd and _window_pid(hwnd) in own_pids:
            # Our own window is in front (e.g. the main Cipher window); keep the previous target
            hwnd = self.target_hwnd if user32.IsWindow(self.target_hwnd) else 0

        with _buffer_lock:
            _finalize_word(None)
            user_cand, pass_cand = _extract_credentials()
            _current_word.clear()
            _segments.clear()

        with self._lock:
            self.target_hwnd = hwnd or 0
            self.target_title = _window_title(hwnd) if hwnd else ""
            self.is_browser = bool(hwnd) and _process_exe(_window_pid(hwnd)) in _BROWSER_EXES
            self.typed_user = user_cand
            self.typed_pass = pass_cand
            self.captured_at = time.time()
            # Start reading the address bar now, while Electron is still showing the popup
            self._url_future = url_resolver.submit(self.target_hwnd)
        return self.target_title

    def context(self):
        """Return the captured context, including the URL lookup started at capture time."""
        with self._lock:
            hwnd, future = self.target_hwnd, self._url_future
            data = {
                "title": self.target_title,
                "is_browser": self.is_browser,
                "typed_user": self.typed_user,
                "typed_pass": self.typed_pass,
                "timestamp": self.captured_at,
            }
        url = ""
        if future is not None:
            try:
                url = future.result(timeout=2.0)
            except Exception:
                url = ""
        data["browser_url"] = url
        data["has_target"] = bool(hwnd)
        return data

    def autotype(self, username: str, password: str, submit: bool = True):
        """Type credentials into the captured target window. Returns (ok, message)."""
        global _suppress_logging
        hwnd = self.target_hwnd
        if not hwnd or not user32.IsWindow(hwnd):
            return False, "The window you were using is gone. Click into the login form and press the hotkey again."

        # Give Electron a moment to hide the popup so Windows can hand focus back
        time.sleep(0.15)
        if not force_foreground(hwnd):
            time.sleep(0.2)
            if user32.GetForegroundWindow() != hwnd:
                # Never type a password into whatever window happens to be in front
                return False, "Couldn't focus the target window. Click into it and try again."
        wait_for_modifiers_released()
        time.sleep(0.05)

        _suppress_logging = True
        try:
            if username:
                type_text(username)
                time.sleep(0.03)
                press_key(VK_TAB)
                time.sleep(0.05)
            type_text(password)
            if submit:
                time.sleep(0.05)
                press_key(VK_RETURN)
        except Exception as exc:
            logger.error(f"Failed to auto-type: {exc}")
            return False, "Auto-type failed."
        finally:
            time.sleep(0.05)
            _suppress_logging = False
            with _buffer_lock:
                _current_word.clear()
                _segments.clear()
        return True, "Credentials typed."


desktop_agent = DesktopIntegration()
