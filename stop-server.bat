@echo off
setlocal EnableExtensions
title Stop Wholesale Billing Server
echo This stops the shop server. While it is stopped, the 11:00 PM automatic backup will NOT run.
echo.
choice /c YN /m "Stop the server now"
if errorlevel 2 goto :end
set "FOUND="
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do (
    taskkill /PID %%p /F >nul 2>nul
    set "FOUND=1"
)
if defined FOUND (echo Server stopped.) else (echo The server was not running.)
:end
pause
endlocal
