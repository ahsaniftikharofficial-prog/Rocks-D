@echo off
title Rocks D. Downloader
cd /d "%~dp0"
echo.
echo Starting Rocks D. Downloader...
echo.

:: Start Go server if built, else Python
if exist "src-tauri\binaries\server-x86_64-pc-windows-msvc.exe" (
    echo Using Go server...
    start "" /B "src-tauri\binaries\server-x86_64-pc-windows-msvc.exe"
    timeout /t 1 /nobreak >nul
) else if exist "backend\server\main.py" (
    echo Go server not found, using Python...
    start "Rocks Backend" cmd /k "cd /d "%~dp0backend" && python server/main.py"
    timeout /t 3 /nobreak >nul
) else (
    echo ERROR: No server found. Run INSTALL.bat first.
    pause
    exit /b
)

echo Starting UI...
npm run dev
