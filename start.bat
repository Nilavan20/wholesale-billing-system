@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title Wholesale Billing and Stock Management System

echo =====================================================================
echo       Wholesale Billing and Stock Management System
echo =====================================================================
echo.

:: 1. Check / Start PostgreSQL Service if stopped
echo [1/4] Checking PostgreSQL Service...
sc query postgresql-x64-18 2>nul | find "RUNNING" >nul 2>&1
if not errorlevel 1 goto pg_running

sc query postgresql 2>nul | find "RUNNING" >nul 2>&1
if not errorlevel 1 goto pg_running

echo [INFO] PostgreSQL service is not running. Attempting to start...
net start postgresql-x64-18 >nul 2>&1
if not errorlevel 1 goto pg_running

net start postgresql >nul 2>&1
if not errorlevel 1 goto pg_running

powershell -NoProfile -Command "Get-Service postgresql* | Where-Object { $_.Status -eq 'Running' } | Select-Object -First 1" >nul 2>&1
if not errorlevel 1 goto pg_running

echo [WARNING] Could not verify that PostgreSQL is running.
echo If database connection fails, start your PostgreSQL service via Services (services.msc).
goto pg_done

:pg_running
echo [OK] PostgreSQL service is running.
:pg_done
echo.

:: 2. Check Virtual Environment (.venv or venv)
echo [2/4] Verifying Python Virtual Environment...
set "VENV_DIR="
if exist "%~dp0.venv\Scripts\python.exe" (
    set "VENV_DIR=%~dp0.venv"
) else if exist "%~dp0venv\Scripts\python.exe" (
    set "VENV_DIR=%~dp0venv"
) else (
    set "VENV_DIR=%~dp0.venv"
    echo [INFO] Virtual environment not found. Creating .venv now...
    python -m venv .venv
    if errorlevel 1 (
        echo [ERROR] Failed to create virtual environment. Ensure Python is installed.
        pause
        exit /b 1
    )
    echo [INFO] Installing required dependencies...
    "%VENV_DIR%\Scripts\python.exe" -m pip install --upgrade pip
    "%VENV_DIR%\Scripts\pip.exe" install -r requirements.txt "psycopg[binary]>=3.2.0" "python-dotenv>=1.0.0" pytest
    if errorlevel 1 (
        echo [ERROR] Failed to install dependencies.
        pause
        exit /b 1
    )
)
echo [OK] Python virtual environment ready (%VENV_DIR%).
echo.

:: 3. Check Configuration File (.env)
echo [3/4] Checking .env configuration...
if not exist "%~dp0.env" (
    if exist "%~dp0.env.example" (
        echo [INFO] Creating .env from .env.example...
        copy "%~dp0.env.example" "%~dp0.env" >nul
        echo [OK] .env file created.
    ) else (
        echo [WARNING] .env file not found.
    )
) else (
    echo [OK] .env configuration file found.
)
echo.

:: 4. Launch Application
echo [4/4] Starting Application...
echo =====================================================================
echo Launching Wholesale Billing System...
echo =====================================================================
"%VENV_DIR%\Scripts\python.exe" "%~dp0main.py"
set APP_EXIT_CODE=%ERRORLEVEL%

if not "%APP_EXIT_CODE%"=="0" (
    echo.
    echo =====================================================================
    echo [ERROR] Application exited with error code %APP_EXIT_CODE%.
    echo Check logs in %%LOCALAPPDATA%%\WaterBusinessManager\logs for details.
    echo =====================================================================
    pause
)

exit /b %APP_EXIT_CODE%
