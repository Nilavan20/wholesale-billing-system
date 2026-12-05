@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Lanka Pure Springs - Desktop App
set "URL=http://localhost:3000"
set "HEALTH=http://127.0.0.1:3000/api/health"

echo =====================================================================
echo       Lanka Pure Springs Wholesale - Desktop App
echo =====================================================================
echo.

where node >nul 2>nul
if errorlevel 1 goto :nonode

if exist "node_modules" goto :checkbuild
echo [1/3] First-time setup: installing components. This needs internet and takes a few minutes...
call npm install --legacy-peer-deps
if errorlevel 1 goto :fail

:checkbuild
rem Rebuild the app screens only when the code changed since the last build.
powershell -NoProfile -Command "if(-not (Test-Path 'dist\index.html')){exit 1}; $d=(Get-Item 'dist\index.html').LastWriteTime; $n=Get-ChildItem 'src','public','server.ts','index.html','package.json','vite.config.ts' -Recurse -File | Where-Object { $_.LastWriteTime -gt $d } | Select-Object -First 1; if($n){exit 1}else{exit 0}"
if not errorlevel 1 goto :server
echo [2/3] Preparing the app screens...
call npm run build
if errorlevel 1 goto :fail

:server
if /i not "%~1"=="hidden" goto :handover
curl -s -o nul %HEALTH%
if not errorlevel 1 goto :ready
if not exist logs mkdir logs
set "NODE_ENV=production"
set "EXIT_ON_CLOSE=1"
start "" /b cmd /c "npm start > logs\server.log 2>&1"
set /a tries=0

:waitloop
curl -s -o nul %HEALTH%
if not errorlevel 1 goto :ready
set /a tries+=1
if %tries% geq 60 goto :fail
ping -n 2 127.0.0.1 >nul
goto :waitloop

:handover
rem Setup is complete: make the Desktop icon, then start without this window.
call "%~dp0create-desktop-shortcut.bat" quiet
start "" wscript.exe "%~dp0launch.vbs"
goto :end

:ready
echo Opening the app...

set "BROWSER="
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"

if defined BROWSER goto :openapp
start "" "%URL%"
goto :end

:openapp
rem --app gives a clean desktop-style window without tabs or the address bar.
start "" "%BROWSER%" --app=%URL% --window-size=1366,820
goto :end

:nonode
echo [ERROR] Node.js is not installed. Install Node.js 22.5 or newer from https://nodejs.org and run this again.
if /i not "%~1"=="hidden" pause
exit /b 1

:fail
echo.
echo [ERROR] Something went wrong while starting. Read the messages above, then try again.
if /i not "%~1"=="hidden" pause
exit /b 1

:end
endlocal
exit /b 0
