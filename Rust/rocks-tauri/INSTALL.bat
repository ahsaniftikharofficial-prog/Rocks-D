@echo off
title Rocks D. — Setup
cd /d "%~dp0"
echo.
echo  Rocks D. Downloader — Setup
echo  ============================
echo.

echo [1/2] npm install...
call npm install
echo npm done.
echo.

echo [2/2] Building Go server...
cd /d "%~dp0go-server"
echo Now in: %CD%
call go mod tidy
if %errorlevel% neq 0 (
    echo ERROR: go mod tidy failed
    pause & exit /b
)
call go build -ldflags="-s -w" -o "..\src-tauri\binaries\server-x86_64-pc-windows-msvc.exe" .
if %errorlevel% neq 0 (
    echo ERROR: go build failed
    pause & exit /b
)
echo Go server built.
echo.
echo  Done! Run START.bat to launch.
pause
