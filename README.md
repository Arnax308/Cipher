<p align="center">
  <img src="desktop/assets/icon.png" width="112" alt="Cipher icon">
</p>

<h1 align="center">Cipher</h1>

<p align="center"><em>Because I can't remember my passwords</em> (formerly Valtr)</p>

<p align="center">
  <a href="https://github.com/Arnax308/Cipher/releases/latest"><strong>⬇️ Download Cipher for Windows</strong></a>
</p>

Cipher is a local-first, ML-powered password manager for Windows. No browser extension and no cloud: press a hotkey anywhere, pick a login, and Cipher types it into whatever window you were in. Your vault stays on your PC, encrypted with AES-256-GCM.

## ⬇️ Download and install

**You need:** Windows 10 or 11 (64-bit). Nothing else; Python and everything Cipher runs on come inside the installer.

1. Open the [latest release](https://github.com/Arnax308/Cipher/releases/latest) and download **`Cipher-Setup-<version>.exe`** under *Assets*. (The `.blockmap` and `latest.yml` files there are for automatic updates; you don't need them.)
2. Run the installer. Windows may show **"Windows protected your PC"** because the installer isn't code-signed yet: click **More info**, then **Run anyway**.
3. Pick where to install (the default is fine). Cipher installs for your Windows account only, so no admin rights are needed, and it adds Start menu and desktop shortcuts.
4. Cipher opens when the installer finishes. **Create your master password.** It encrypts everything and there is no way to recover it: if you forget it, the vault can only be reset, and everything in it is gone.

### First steps
A short tour walks you through Cipher the first time your vault opens (replay it any time from Settings → Help → Show the tour).
- **Quick access:** press **`Ctrl+Shift+L`** in any app or browser. Cipher detects the site, puts its logins on top, and fills the one you pick with Enter. You can change the hotkey in Settings → Quick access.
- **Bring your passwords in:** Settings → Data → Import from CSV takes exports from Chrome, Edge, Firefox and Bitwarden.
- **Start with Windows:** Settings → Quick access → Launch at startup. Cipher then starts quietly in the tray when you sign in, with no window popping up.
- Closing the window keeps Cipher running in the tray (bottom-right of the taskbar). To quit for real, right-click the tray icon → Quit Cipher.

### Updates
Cipher updates itself. It checks the [Releases page](https://github.com/Arnax308/Cipher/releases) when it starts and every 6 hours, downloads a new version in the background, and installs it the next time Cipher restarts. To install straight away, use **Settings → Updates → Restart and update**, or the tray menu. You can turn automatic checks off in Settings → Updates.

### Where your data lives
Your vault is `%APPDATA%\Cipher\data\vault.db` (paste that into File Explorer's address bar to open the folder). Back that file up to keep a copy; it's encrypted, so it's useless without your master password.

### Uninstalling
Windows Settings → Apps → Installed apps → Cipher → Uninstall. Your vault is **kept** in `%APPDATA%\Cipher` so a reinstall picks up where you left off. Delete that folder too if you want everything gone.

### Moving from a copy you ran from source
Quit it first (tray icon → Quit Cipher), then install. If that copy had "Launch at startup" on, the installed app finds its `vault.db` and copies it over on first launch (the original is left untouched) and takes over the startup entry. Otherwise, copy `desktop\vault.db` into `%APPDATA%\Cipher\data\` yourself before opening the installed app for the first time.

## ✨ Features
- ⚡ **Hotkey overlay**: a Spotlight-style popup from anywhere. It reads the browser's address bar (or the window title) to find the site. A login matches its own site and subdomains (`login.github.com` ~ `github.com`), never a lookalike on another ending (`paypal.xyz`) or someone else's page on a shared host (`alice.github.io`).
- 🎯 **Autofill**: types your username and password straight into the window you were using, as Unicode keystrokes, so symbols like `+ ^ ( ) { }` come through exactly.
- 🥷 **Catch new logins**: Cipher keeps a short, in-memory buffer of what you just typed. If you just signed up somewhere, press the hotkey and the "Add login" form is already filled in.
- 🧠 **ML password generator and scoring**: a structural Hidden Markov Model learns your password *rhythm* and generates new passwords that feel personal without reusing old ones. Strength scoring checks a 100k-entry breach dictionary and your own personal details.
- 🏥 **Health**: overdue, due-soon, weak and reused passwords at a glance, plus a **breach check** against Have I Been Pwned that never sends your passwords (only the first 5 characters of each password's hash leave your PC).
- 🔁 **Guided password changes** and full encrypted **password history** for every login.
- 👥 **Several accounts on one site**: keep them separate, merge sign-ins that are really one account, or split a merged login back apart.
- 🏷️ **Tags**: colours and icons, several tags per login, a rotation schedule per tag (or "don't care"), and auto-tagging of new logins by site.
- ☑️ **Bulk actions**: select many logins to tag, mark as don't care, or delete at once.
- 📝 **Secure notes**: encrypted notes with tags.
- 🌙 **Don't care**: mark a login you only keep for the record; it stops getting rotation warnings but is still flagged if it shares a password with one you do care about.
- ✅ **Motion tasks**: Cipher writes `rotation.json` next to the vault (site names and dates only, never usernames or passwords), and Motion turns each password due within 15 days into a "Change your <site> password" task.
- 🔒 **Local crypto**: PBKDF2 (480k iterations) and AES-256-GCM. The key lives only in memory while the vault is unlocked.
- ⏰ **Auto-lock** after a period of inactivity you choose.
- 🧱 **Lockout**: after 5 wrong master passwords you wait 30 seconds, and each further miss doubles the wait (1 min, 2 min, 4 min... up to an hour), like a phone lock screen. Restarting the app doesn't reset it.
- 🎨 **Themes**: dark, light or follow Windows, with a choice of accent colours.

## 🔐 What goes online
Your vault never leaves your PC. Cipher only goes online for:
- **Update checks**: the version number of the latest release on GitHub.
- **Site icons**: fetched by site name from Google's favicon service and cached locally.
- **Breach check**: only when you click it, and only the first 5 characters of each password's SHA-1 hash (Have I Been Pwned's k-anonymity range API).

## 🛠️ For developers

### Run from source
```bash
git clone https://github.com/Arnax308/Cipher.git
cd Cipher
pip install -r desktop/requirements.txt
cd desktop
npm install
npm start
```
Or double-click `desktop/Run-Cipher.bat`. Electron starts the Python backend for you. If your `python.exe` isn't the default install, point Cipher at it with the `VALTR_PYTHON` environment variable. When run from source the vault and logs (`valtr_backend.log`) live in `desktop/`.

### Build the installer
```powershell
powershell -ExecutionPolicy Bypass -File desktop\build_installer.ps1
```
It bundles the backend with PyInstaller (`desktop/cipher-backend.spec`), then packages everything with electron-builder into `desktop/dist/Cipher-Setup-<version>.exe`.

### Publish a release
1. Bump `"version"` in `desktop/package.json` (say `1.0.1`) and commit it.
2. Tag and push: `git tag v1.0.1`, then `git push origin main v1.0.1`.

The [Release workflow](.github/workflows/release.yml) builds the installer on GitHub and publishes it with its `.blockmap` and `latest.yml`, which installed copies read to update themselves. The tag must match the version in `package.json`, or the workflow stops.

### Stack
- **App**: Electron, plain HTML/CSS/JS (no CDN, works fully offline)
- **Backend**: FastAPI + SQLite, bundled with PyInstaller
- **ML**: custom structural HMM with PageRank-style 80/20 damping
- **Desktop integration**: Win32 `SendInput`, UI Automation (address-bar detection) and `keyboard`
- **Crypto**: `cryptography` (PBKDF2 + AES-256-GCM)
- **Installer and updates**: electron-builder (NSIS) and electron-updater

## 🤝 Contributing
Found a bug or have an idea? [Open an issue](https://github.com/Arnax308/Cipher/issues) or send a pull request.
