@echo off
setlocal
cd /d "%~dp0"
title Wholesale Water Billing - Web Interface

echo =====================================================================
echo       Wholesale Water Billing System - Web Server
echo =====================================================================
echo.

if not exist "%~dp0node_modules" (
    echo [INFO] Installing web dependencies...
    npm install --legacy-peer-deps
)

echo [INFO] Starting web server on http://localhost:3000 ...
npm run dev
