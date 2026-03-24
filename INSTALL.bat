@echo off
setlocal EnableDelayedExpansion
title Rocks D. Downloader - Setup
color 0A

set "ROOT=%~dp0"

echo.
echo  ============================================================
echo   Rocks D. Downloader - First-Time Setup
echo  ============================================================
echo.

:: ── Python check ──────────────────────────────────────────────────────────────
echo  [CHECK] Python 3.9+...
python --version >nul 2>&1
if errorlevel 1 (
    echo  [ERROR] Python not found.
    echo          Download from https://www.python.org/downloads/
    echo          Check "Add Python to PATH" during install.
    pause
    exit /b 1
)
for /f "tokens=2" %%v in ('python --version 2^>^&1') do set PY_VER=%%v
echo  [OK]    Python !PY_VER!

:: ── Node.js check ─────────────────────────────────────────────────────────────
echo  [CHECK] Node.js 18+...
node --version >nul 2>&1
if errorlevel 1 (
    echo  [ERROR] Node.js not found.
    echo          Download from https://nodejs.org/ (LTS version)
    pause
    exit /b 1
)
for /f %%v in ('node --version 2^>^&1') do set NODE_VER=%%v
echo  [OK]    Node.js !NODE_VER!

echo.
echo  ============================================================
echo   1 / 3  Python packages
echo  ============================================================
echo.
cd /d "%ROOT%backend"
python -m pip install --upgrade pip -q
pip install -r requirements.txt
if errorlevel 1 (
    echo  [ERROR] pip install failed.
    pause
    exit /b 1
)
echo  [OK] Python packages done.

echo.
echo  ============================================================
echo   2 / 3  yt-dlp
echo  ============================================================
echo.
yt-dlp --version >nul 2>&1
if errorlevel 1 (
    echo  Installing yt-dlp...
    pip install yt-dlp
) else (
    echo  Updating yt-dlp...
    yt-dlp -U >nul 2>&1
)
echo  [OK] yt-dlp ready.

echo.
echo  ============================================================
echo   3 / 3  Node packages + build
echo  ============================================================
echo.
cd /d "%ROOT%"
call npm install
if errorlevel 1 (
    echo  [ERROR] npm install failed.
    pause
    exit /b 1
)

echo.
echo  Building app (one-time - makes every future launch instant)...
call npm run build
if errorlevel 1 (
    echo  [ERROR] Build failed. Check errors above.
    pause
    exit /b 1
)

echo.
echo  ============================================================
echo   Setup complete!  Run START.bat to launch.
echo  ============================================================
echo.
pause
