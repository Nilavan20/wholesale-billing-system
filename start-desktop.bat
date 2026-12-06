@echo off
setlocal
cd /d "%~dp0"
title Lanka Pure Springs Billing

rem Desktop-style start: runs the server and opens the app in its own window
rem (no tabs, no address bar). Closing that window stops the server after about 10 seconds.
rem No Electron, no build step.

if not exist "node_modules" (
    echo Installing packages, please wait...
    call npm install --legacy-peer-deps
    if errorlevel 1 (
        echo Install failed.
        if /i not "%~1"=="hidden" pause
        exit /b 1
    )
)

set "APPURL=http://localhost:3000"
set "BROWSER="
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"

rem If the server is already running, only open the window.
netstat -ano | findstr ":3000 " | findstr "LISTENING" >nul
if not errorlevel 1 goto openwindow

set "EXIT_ON_CLOSE=1"
start "Billing server" /min cmd /c npm run dev

set /a TRIES=0
:waitserver
set /a TRIES+=1
if %TRIES% gtr 90 goto failed
curl -s -o nul %APPURL%/api/health
if not errorlevel 1 goto openwindow
timeout /t 1 /nobreak >nul
goto waitserver

:openwindow
if defined BROWSER (
    start "" "%BROWSER%" --app=%APPURL%
) else (
    start "" %APPURL%
)
exit /b 0

:failed
echo The server did not start. Check the "Billing server" window for the error.
if /i not "%~1"=="hidden" pause
exit /b 1
