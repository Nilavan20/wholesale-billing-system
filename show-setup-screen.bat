@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Show the first setup screen again
echo This shows the "Demo shop / Custom shop" choice again.
echo Your present data is NOT deleted. It is moved into the "saved" folder.
echo.
choice /c YN /m "Continue"
if errorlevel 2 goto :end
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do taskkill /PID %%p /F >nul 2>nul
ping -n 3 127.0.0.1 >nul
for /f %%t in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm-ss"') do set "STAMP=%%t"
mkdir "saved\%STAMP%"
if exist data move data "saved\%STAMP%\data" >nul
if exist data goto :fail
if exist backups move backups "saved\%STAMP%\backups" >nul
echo.
echo Done. Old data is in saved\%STAMP%
echo Now open the app from the Desktop icon.
goto :end
:fail
echo Could not move the data folder. Close the app, pause OneDrive and try again.
:end
pause
endlocal
