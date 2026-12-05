@echo off
setlocal
cd /d "%~dp0"
title Water Business Manager - Desktop App

echo =====================================================================
echo       Water Business Manager - Desktop Application
echo =====================================================================
echo.

if not exist "%~dp0node_modules" (
    echo [INFO] Installing dependencies...
    call npm install --legacy-peer-deps
    if errorlevel 1 (
        echo [ERROR] Failed to install dependencies.
        pause
        exit /b 1
    )
)

if not exist "%~dp0dist\index.html" goto do_build
if not exist "%~dp0dist-server\server.mjs" goto do_build
goto launch_app

:do_build
echo [INFO] Building Desktop App bundle...
call npm run build:desktop
if errorlevel 1 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
)

:launch_app
set "SHORTCUT=%USERPROFILE%\Desktop\Water Business Manager.lnk"
if not exist "%SHORTCUT%" (
    powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%SHORTCUT%'); $s.TargetPath = '%~dp0start-desktop.bat'; $s.WorkingDirectory = '%~dp0'; $s.Description = 'Water Business Manager Desktop App'; $s.Save()" >nul 2>nul
)
echo [INFO] Launching Water Business Manager Desktop App...
call npx electron .
