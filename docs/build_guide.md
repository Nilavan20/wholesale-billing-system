# Developer Build & Windows Packaging Guide

## 1. Prerequisites
- **Operating System:** Windows 10 or Windows 11 (64-bit)
- **Python:** 3.11, 3.12, or 3.13 (64-bit)
- **PostgreSQL:** 14–18 (64-bit, service running on `localhost:5432`)
- **Node.js:** 22.5+ *(required for the Web interface & `verify-all-gates.ts`)*
- **Inno Setup:** Version 6.x *(optional, for generating `WaterBusinessManager_Setup.exe`)*

---

## 2. Setting Up the Python Desktop Environment
```powershell
cd d:\stock

# Create virtual environment (.venv or venv — both are supported by start.bat)
python -m venv .venv

# Install runtime, PostgreSQL driver, env loader, and test dependencies
.\.venv\Scripts\pip.exe install -r requirements.txt "psycopg[binary]>=3.2.0" "python-dotenv>=1.0.0" pytest
```

### Initialize Local PostgreSQL Database (One-Time)
```powershell
.\.venv\Scripts\python.exe scripts\setup_production_db.py --super-pass YOUR_POSTGRES_PASSWORD
```
This creates the database/role, executes `install.sql` / `database/*.sql`, and writes credentials to `%LOCALAPPDATA%\WaterBusinessManager\.env`.

---

## 3. Running in Development

### Desktop App (PySide6 + PostgreSQL)
Double-click `start.bat` or run:
```powershell
.\.venv\Scripts\python.exe main.py
```

### Web Interface (`http://localhost:3000`)
Double-click `start-web.bat` or run:
```powershell
npm install --legacy-peer-deps
npm run dev
```

---

## 4. Running Automated Tests & Builds

### Desktop Test Suite (Pytest + PostgreSQL Test DB)
```powershell
.\.venv\Scripts\python.exe scripts\clean_test_db.py
.\.venv\Scripts\python.exe -m pytest tests/ -v
```

### Web Typecheck, Production Build & 14 Verification Gates
```powershell
npm run lint
npm run build
npx tsx scripts/verify-all-gates.ts
```

---

## 5. Building the Standalone Windows Executable
Execute the provided build script:
```powershell
.\packaging\build_windows.ps1
```
Or with Command Prompt:
```cmd
packaging\build_windows.bat
```
The standalone application will be assembled into:
`dist\WaterBusinessManager\WaterBusinessManager.exe`

---

## 6. Creating the Windows Installer with Inno Setup
1. Open `packaging\installer.iss` in Inno Setup Compiler.
2. Click **Build -> Compile** (or run `iscc packaging\installer.iss` from command line).
3. The setup installer will be generated at:
   `dist\WaterBusinessManager_Setup.exe`
