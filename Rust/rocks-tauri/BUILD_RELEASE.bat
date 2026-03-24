@echo off
title Rocks D. — Building Release
cd /d "%~dp0"
echo.
echo [1/3] Building Go server...
cd go-server
go build -ldflags="-s -w" -o "..\src-tauri\binaries\server-x86_64-pc-windows-msvc.exe" .
cd ..

echo [2/3] Building Tauri app...
npm run build

echo [3/3] Done! Installer is in src-tauri\target\release\bundle\
echo Look for: rocks-d-downloader_2.0.0_x64-setup.exe
pause
