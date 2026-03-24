@echo off
echo Starting...
echo.

cd /d "%~dp0"

if not exist "node_modules" (
    echo ERROR: node_modules not found. Run INSTALL.bat first.
    pause
    exit /b 1
)

if not exist "out\renderer\index.html" (
    echo First run - building app. This takes about 60 seconds...
    echo.
    call npm run build
    if errorlevel 1 (
        echo ERROR: Build failed.
        pause
        exit /b 1
    )
)

echo Starting Python backend...
start "Rocks-Backend" /d "%~dp0backend" python server/main.py

echo Waiting for backend...
python "%~dp0_check_backend.py" 7433 30

echo Launching app...
node_modules\.bin\electron .

echo Shutting down backend...
powershell -NoProfile -WindowStyle Hidden -Command "Get-NetTCPConnection -LocalPort 7433 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
