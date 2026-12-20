# Cipher 🔐
*Because I can't remember my passwords* (formerly Valtr)

Cipher is a strictly local-first, ML-powered desktop password manager. Built with Electron and a Python backend, it completely ditches the need for clunky browser extensions by relying on a sleek global hotkey overlay and OS-level window injection. 

Your vault never touches the cloud. It's just you, AES-256-GCM encryption, and some unreasonably smart heuristics.

## ✨ Features
- 🧠 **ML-Driven Security**: A Structural Hidden Markov Model (HMM) with PageRank-style damping learns your password *rhythm* and generates new passwords that feel personal — without regurgitating existing ones. Password strength scoring uses a 100k-entry RockYou-derived breach dictionary and personal info negative matching.
- ⚡ **Native Hotkey Overlay**: Press `Ctrl+Shift+L` globally from anywhere. A Spotlight-style popup opens, reads the browser's address bar (or the window title) to detect the site, and puts matching logins on top. A login matches its own site and subdomains (`login.github.com` ~ `github.com`), never a lookalike on another ending (`paypal.xyz`) or someone else's page on a shared host (`alice.github.io`). Arrow keys to pick, Enter to fill. The hotkey is fully customizable.
- 🥷 **Ghost-Mode Keylogging**: No extension? No problem. The app runs a highly-local ephemeral sliding-window key buffer. If you literally just typed out a new login on some website, hitting the hotkey instantly parses the buffer and pre-fills the "Add Account" menu for you. 
- 🎯 **Smart Autofill**: Types your credentials straight into whatever app/browser window you were using, as Unicode keystrokes, so symbols like `+ ^ ( ) { }` come through exactly.
- 🔒 **Zero Trust Local Crypto**: Secured with PBKDF2 (480k iterations) and AES-256-GCM. Your key lives cleanly in memory and dies the second you close the app.
- 📝 **Secure Notes**: Encrypted notes with tagging, visibility toggle, and association to passwords.
- 🏥 **Vault Health Dashboard**: At-a-glance audit of reused, weak, and expiring passwords with an overall vault health score.
- 🌙 **Don't care**: Mark a login you keep only for the record (a site you no longer use). It stops getting rotation warnings and Motion tasks; it's still flagged if it shares a password with a site you do care about.
- ✅ **Motion tasks**: Cipher writes `rotation.json` next to the vault (`%APPDATA%\Cipher\data` when installed, `desktop/` when run from source) (site names and rotation dates only, never usernames or passwords). Motion turns each password due within 15 days into a "Change your <site> password" task.
- 🔁 **Password History**: Full encrypted history of previous passwords for every credential.
- 📂 **Categories**: Organize passwords into categories (Work, Personal, Finance, etc.) with custom category support.
- ⏰ **Auto-Lock**: Configurable inactivity timer that automatically locks your vault.
- 🧱 **Lockout**: After 5 wrong master passwords Cipher makes you wait 30 seconds, and each further miss doubles the wait (1 min, 2 min, 4 min ... up to an hour), like a phone lock screen. The count survives restarts, and guesses are checked one at a time.
- 🎨 **Themes**: Dark, light or follow Windows, with a choice of accent colours.

## 📦 Install
Grab `Cipher-Setup-<version>.exe` from the [Releases page](https://github.com/Arnax308/Cipher/releases/latest) and run it. It installs per user (no admin), adds Start menu and desktop shortcuts, and needs no Python: the backend is bundled. Your vault lives in `%APPDATA%\Cipher\data` and stays put if you uninstall. With "Start with Windows" on, Cipher starts straight into the tray, no console window.

**Updates are automatic.** The installed app checks the Releases page at launch and every 6 hours, downloads a new version in the background and installs it the next time Cipher restarts (or right away: Settings → Updates → Restart and update, or the tray menu). Only the version number is fetched from GitHub; nothing from your vault leaves the machine. You can turn automatic checks off in Settings → Updates.

Moving from a copy you ran from source? Quit it first (tray icon → Quit Cipher). If its "Start with Windows" was on, the installed app finds that copy's `vault.db` and copies it over on first launch (the original is left alone), then takes over the startup entry. Otherwise copy `desktop\vault.db` into `%APPDATA%\Cipher\data\` yourself before the first launch.

### Publishing a release
1. Bump `"version"` in `desktop/package.json` (say `1.0.1`) and commit it.
2. Tag and push: `git tag v1.0.1` then `git push origin main v1.0.1`.

The [Release workflow](.github/workflows/release.yml) builds the installer on GitHub and publishes it with `latest.yml`, which installed copies read to update themselves. The tag must match the version in `package.json`, or the workflow stops.

To build the installer locally:
```powershell
powershell -ExecutionPolicy Bypass -File desktop\build_installer.ps1
```
It bundles the backend with PyInstaller (`desktop/cipher-backend.spec`), then packages everything with electron-builder into `desktop/dist/Cipher-Setup-<version>.exe`. The installer isn't code-signed, so Windows SmartScreen will warn the first time: More info → Run anyway.

## 🚀 Run from source
First off, clone the repo and get your environment sorted:
```bash
git clone https://github.com/Arnax308/Cipher.git
cd Cipher
pip install -r desktop/requirements.txt
```

Install the Electron shell, then launch the app (or just double-click `desktop/Run-Cipher.bat`):
```bash
cd desktop
npm install
npm start
```
Electron starts the Python backend for you. If your `python.exe` isn't the default install, point Cipher at it with the `VALTR_PYTHON` environment variable (the `VALTR_*` variables and log names keep the old name so existing setups still work). Backend logs go to `desktop/valtr_backend.log`.
*Pro tip: The first time you launch it, it'll ask you to set up a master password. Don't forget it, because there is literally zero password recovery. If you lose it, your vault is cooked.*

## 🛠️ Stack
- **Frontend**: Electron, plain HTML/CSS/JS (no CDN, works fully offline)
- **Backend**: FastAPI + SQLite
- **ML Engine**: Custom Structural HMM with PageRank-style 80/20 damping
- **Injection & Hooks**: Win32 `SendInput`, `pywinauto` (UI Automation for URL detection) and `keyboard`
- **Crypto**: `cryptography` package (PBKDF2 + AES-256-GCM)

---
### To-Do / Contributing
If you find a bug or think of a feature to make this even smoother, feel free to open an issue or drop a PR.
