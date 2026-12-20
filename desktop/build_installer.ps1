# Builds the Cipher installer: dist\Cipher-Setup-<version>.exe
#   1. bundles the Python backend into build\backend\cipher-backend (PyInstaller)
#   2. packages Electron and the backend into an NSIS setup exe (electron-builder)
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File desktop\build_installer.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$python = $env:VALTR_PYTHON
if (-not $python) {
    $default = Join-Path $env:LOCALAPPDATA 'Python\pythoncore-3.14-64\python.exe'
    $python = if (Test-Path $default) { $default } else { 'python' }
}
Write-Host "Using $python"

& $python -m PyInstaller --version *> $null
if ($LASTEXITCODE -ne 0) { & $python -m pip install pyinstaller; if ($LASTEXITCODE -ne 0) { throw 'Could not install PyInstaller' } }

Write-Host 'Bundling the backend...'
& $python -m PyInstaller --noconfirm --clean --distpath build\backend --workpath build\pyi cipher-backend.spec
if ($LASTEXITCODE -ne 0) { throw 'Backend build failed' }

if (-not (Test-Path node_modules\.bin\electron-builder.cmd)) { npm install; if ($LASTEXITCODE -ne 0) { throw 'npm install failed' } }

Write-Host 'Packaging the installer...'
npx electron-builder --win nsis
if ($LASTEXITCODE -ne 0) { throw 'Installer build failed' }

Get-ChildItem dist\Cipher-Setup-*.exe | ForEach-Object { Write-Host "Built $($_.FullName)" }
