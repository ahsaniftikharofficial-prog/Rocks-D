@echo off
:: Helper called by START.bat — runs in its own visible window so errors are readable
cd /d "%~dp0backend"
echo  Backend directory: %CD%
echo  Starting server...
echo.
python server/main.py
echo.
echo  *** Backend exited (code %ERRORLEVEL%) — press any key to close ***
pause >nul
