# Product

## Platform

web

## Users

The owner first: a student developer on one Windows laptop who keeps 40+ logins across study, gaming, social and dev sites, and uses Cipher every day. Others may install it too (friends, or anyone who finds it on GitHub), so nothing may assume the owner's own setup, names or data.

Two jobs, used about equally:
- **Fill a login fast**: press the global hotkey from any browser or app, pick the login Cipher put on top, press Enter, and it types the credentials into that window.
- **Keep the vault in order**: look up and copy logins, add and edit them, read Health (weak, reused, due for rotation), mark old sites "don't care", keep secure notes, generate passwords.

## Product Purpose

A local-first password manager that needs no browser extension. It reads the site from the window the hotkey was pressed in, types credentials as real keystrokes, and audits the vault with an ML strength model that also sets how long each password should live before rotation. Success: filling a login takes a couple of seconds, and the vault's health is honest and actionable.

## Positioning

- No browser extension and no cloud: one global hotkey works in any browser or desktop app, and the vault never leaves the laptop.
- An ML strength model (breach dictionary, personal-info matching, a structural HMM) scores each password, generates personal-feeling ones, and sets its rotation lifetime: stronger passwords may live longer.
- Rotation is part of the owner's routine: Cipher hands Motion (the owner's task app) site names and due dates, and Motion makes a "Change your <site> password" task 15 days ahead.

## Operating Context

- Electron window plus a frameless quick-access popup summoned by a global hotkey (default Ctrl+Shift+L) over whatever window is in front; the popup must not steal attention for longer than the fill takes.
- Python (FastAPI + SQLite) backend on 127.0.0.1; AES-256-GCM, PBKDF2 480k; the key lives in memory until the vault locks (auto-lock timer).
- Lives in the tray; can start with Windows.
- Sibling apps by the same owner: Motion (tasks, its own distinct look), Recall (DSA revision).

## Capabilities and Constraints

- Main window views: Passwords (list + detail, filters All/Weak/Reused/Expiring/Don't care, tags), Secure notes, Generator, Health, Activity log, Settings (theme, accent, hotkey, auto-lock, startup, import/export CSV, change master password, reset).
- Per login: username(s), password with reveal/copy, strength score, rotation due date, password history, linked note, tag, "don't care" switch.
- Popup: search, logins for the detected site on top, keyboard selection and fill, save the login just typed, create, generate.
- **Fully offline:** no web fonts, CDNs or remote assets; everything ships in the app.
- **Keyboard-first popup:** arrow keys and Enter fill a login without the mouse.
- **Theme choice stays:** light, dark or follow Windows, plus a user-picked accent colour.
- **The ML angle stays visible:** strength scoring and the personal generator are central features, not hidden settings.
- Terminology: "login" for a saved entry, "vault", "master password", "don't care", "rotation".
- Formerly named Valtr; some internal ids keep that name.

## Brand Commitments

- Name: Cipher. Tagline in the README: "Because I can't remember my passwords".
- Its own identity, deliberately not Motion's game-like look: calm and trustworthy.
- Icon: `desktop/assets/icon.svg` (with `icon.png` and `icon.ico`), a blue "C" ring with a keyhole on a midnight-blue tile.

## Evidence on Hand

- No real usage data, testimonials or screenshots to publish. Mockups and demos must use invented sites and usernames, never the owner's vault.

## Product Principles

1. Fast to fill: the hotkey path beats every other path in speed and in keystrokes.
2. Honest health: warnings mean something; logins the user doesn't care about don't nag.
3. Local and private by construction: nothing leaves the laptop except what the user turns on (site names and due dates for Motion).
4. The model explains itself: scores and rotation dates come with a reason the user can read.

## Accessibility & Inclusion

Full keyboard operation in both windows; readable contrast in light and dark themes.
