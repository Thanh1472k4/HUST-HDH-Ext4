@echo off
chcp 65001 >nul
title EXT4 Visualizer Web Demo
cd /d "%~dp0"

echo ==================================================================
echo     KHOI CHAY EXT4 VISUALIZER WEB DEMO (WINDOWS LAUNCHER)
echo ==================================================================
echo.

:: Khoi chay run.py de ho tro ca nut Dung Server (/shutdown) va Fallback tinh
python "%~dp0run.py"
if %ERRORLEVEL% NEQ 0 (
    py "%~dp0run.py"
    if %ERRORLEVEL% NEQ 0 (
        echo [!] Khong tim thay Python. Dang mo truc tiep index.html...
        start "" "index.html"
    )
)

pause
