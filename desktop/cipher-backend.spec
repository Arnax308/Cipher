# PyInstaller recipe for the bundled Python backend (cipher-backend.exe).
# Built by build_installer.ps1; electron-builder then ships the result inside the installer, so the
# installed app needs no Python on the machine.
from PyInstaller.utils.hooks import collect_submodules

hiddenimports = (
    collect_submodules('uvicorn')
    # UI Automation wrappers (desktop.py reads the browser address bar through comtypes)
    + collect_submodules('comtypes', filter=lambda name: not name.startswith('comtypes.test'))
)

a = Analysis(
    ['app.py'],
    pathex=['.'],
    datas=[('common_passwords.txt', '.')],
    hiddenimports=hiddenimports,
    excludes=['comtypes.test', 'tkinter', 'flet', 'pystray', 'PIL', 'numpy', 'matplotlib', 'IPython', 'pytest'],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='cipher-backend',
    icon='assets/icon.ico',
    # A console app, but Electron starts it with windowsHide, so no window ever shows
    console=True,
    upx=False,
)
coll = COLLECT(exe, a.binaries, a.datas, name='cipher-backend', upx=False)
