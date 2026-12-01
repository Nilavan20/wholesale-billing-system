# Wholesale Billing and Stock Management System
### Bottled Water Stock, Billing, Credit, 19L Refill, Revenue & Accounting System

A complete, production-grade wholesale billing and stock management system built specifically for bottled water wholesale distributors in Sri Lanka.

The repository includes:
- **Desktop Application (Primary):** Developed with **Python 3.13**, **PySide6 (Qt6)**, and an authoritative **PostgreSQL** relational database backend containing business logic, FIFO inventory picking algorithms, and transaction safeguards.
- **Web Interface (`http://localhost:3000`):** Responsive **React 19 + TypeScript + Vite** frontend served by **Express** (`server.ts`) with SQLite persistence (`data/wholesale-billing.db`), matching the Water Business Manager executive theme, dark-navy collapsible sidebar, and full English/Tamil (`தமிழ்`) support.

---

## Table of Contents
1. [Project Overview and Main Features](#1-project-overview-and-main-features)
2. [Technology Stack and System Architecture](#2-technology-stack-and-system-architecture)
3. [System Requirements and Prerequisites](#3-system-requirements-and-prerequisites)
4. [Git Clone Instructions for New Collaborators](#4-git-clone-instructions-for-new-collaborators)
5. [Git Pull Instructions for Existing Collaborators](#5-git-pull-instructions-for-existing-collaborators)
6. [Virtual Environment Creation and Activation](#6-virtual-environment-creation-and-activation)
7. [Dependency Installation](#7-dependency-installation)
8. [PostgreSQL Installation and Configuration](#8-postgresql-installation-and-configuration)
9. [Safe Creation of Local Development & Testing Databases](#9-safe-creation-of-local-development--testing-databases)
10. [Database Initialization Using install.sql](#10-database-initialization-using-installsql)
11. [Environment Variables and .env Configuration](#11-environment-variables-and-env-configuration)
12. [Secure First-Time Owner Account Creation](#12-secure-first-time-owner-account-creation)
13. [Creating and Testing Manager and Cashier Accounts](#13-creating-and-testing-manager-and-cashier-accounts)
14. [Application Launch Command](#14-application-launch-command)
15. [Common Errors and Troubleshooting](#15-common-errors-and-troubleshooting)
16. [Manual Testing Checklist](#16-manual-testing-checklist)
17. [Automated Testing Commands](#17-automated-testing-commands)
18. [Safe Backup and Restore Verification](#18-safe-backup-and-restore-verification)
19. [Git Collaboration and Bug-Reporting Guidelines](#19-git-collaboration-and-bug-reporting-guidelines)
20. [Current Project Status](#20-current-project-status)

---

## 1. Project Overview and Main Features

This system provides end-to-end management for bottled water distribution:
- **Product Inventory & Multi-Packaging:** Tracks 500 ml, 1 L, 1.5 L, 5 L single bottles, multi-pack cases (Case of 12, Case of 24), and 19 L returnable bottles.
- **Traceable FIFO Batch Costing:** Automatically picks the oldest inventory batches using the PostgreSQL FIFO engine (`pick_batches`), ensuring exact cost-of-goods-sold (COGS) tracking.
- **High-Speed POS Billing:** Fast invoice entry with customer search, customer-specific agreed selling prices, custom price overrides, and mixed payment settlements.
- **19L Returnable Bottle Lifecycle:** Tracks 5 physical container states: Full in warehouse, Empty in warehouse, Held by customers, In cleaning/refill, and Damaged/lost. Supports refill batch costing (water treatment, caps, direct costs) and empty bottle returns without requiring a water purchase.
- **Customer Ledger & Credit Management:** Real-time customer balances, credit limits, overdue tracking, payment allocation against oldest invoices, and automatic handling of customer advance overpayments.
- **Executive Dashboards (Desktop & Web):** Real-time revenue, collections, gross profit, 19L circulation matrix (filled at plant, empty at plant, with customers, damaged), low-stock replenishment alerts, today's recent bills, and priority collections.
- **Bilingual Interface & Documents:** Full bilingual interface supporting English and Tamil (தமிழ் Unicode) with consistent Noto Sans Tamil typography and instant language toggling across all screens, modals, tables, and receipts.
- **Keyboard-First & Rapid POS Workflows:** Global navigation shortcuts (`F1`–`F3`, `Ctrl+L` on desktop; `Alt+1`–`Alt+4`, `Ctrl+Enter` on web), one-click **Walk-in Cash**, **Repeat Last Order**, and **WhatsApp** invoice/balance sharing.
- **Financial Accounting & Multi-Tab Excel Export:** Reconciled Cashbook, Profit & Loss statements, Product Sales summaries with returns deduction, and Customer Balances exported to formatted Excel spreadsheets.
- **Daily Register Closing:** Denomination counting sheet tailored for Sri Lankan Rupee currency notes and coins (Rs. 5000, 1000, 500, 100, 50, 20, etc.) with system cash reconciliation.
- **Role-Based Security:** Distinct permissions for Owner (Admin), Manager, and Cashier (Employee) with Quick PIN access, password hashing, and failed-attempt account lockout.

---

## 2. Technology Stack and System Architecture

### Architectural Pattern: Desktop Client with Authoritative PostgreSQL Backend
```
┌────────────────────────────────────────────────────────┐
│                   PySide6 (Qt6) GUI                   │
│   13 Operational Pages & Dialogs (English / தமிழ்)    │
└───────────────────────────┬────────────────────────────┘
                            │ SQLAlchemy 2.0 ORM
                            ▼
┌────────────────────────────────────────────────────────┐
│             Application Services Layer                 │
│  AuthService, AccountingService, BottleService, etc.   │
└───────────────────────────┬────────────────────────────┘
                            │ Psycopg 3 Driver (psycopg-binary)
                            ▼
┌────────────────────────────────────────────────────────┐
│         Authoritative PostgreSQL Database              │
│  Tables, Stored Functions, FIFO Allocation Engine,     │
│  Triggers, Immutable Activity Log, and Views           │
└────────────────────────────────────────────────────────┘
```

- **Frontend / Desktop UI:** Python 3.13, PySide6 6.6+ (Qt6), Custom stylesheet with responsive desktop layout.
- **Web Interface:** React 19, TypeScript, Vite 8, Express 4, SQLite (`node:sqlite`), Noto Sans Tamil & Nunito fonts.
- **Authentication & Security:** Argon2id password hashing with legacy pgcrypto `crypt()` fallback, session tokens, salted PINs, 5-attempt lockout, and automatic screen locking.
- **Database Driver & ORM:** PostgreSQL 14–18, SQLAlchemy 2.0+, `psycopg` 3.2+ (binary), Alembic.
- **Reporting & Data Export:** OpenPyXL 3.1+ for styled multi-tab Excel workbooks; Canvas + jsPDF offline A4/80mm Tamil & English PDFs on Web.
- **Test Frameworks:** Pytest 8.0+ (Desktop/PostgreSQL) and `tsx` 14-gate verification suite (Web).

---

## 3. System Requirements and Prerequisites

Before setting up the project, ensure your workstation meets the following requirements:

| Component | Minimum Version | Recommended Version | Verification Command |
| :--- | :--- | :--- | :--- |
| **Operating System** | Windows 10 (64-bit) | Windows 11 (64-bit) | `[System.Environment]::OSVersion` |
| **Python** | Python 3.11 (64-bit) | Python 3.13 (64-bit) | `python --version` |
| **PostgreSQL** | PostgreSQL 14 (64-bit) | PostgreSQL 18 (64-bit) | `psql --version` |
| **Git** | Git for Windows 2.30+ | Git for Windows 2.40+ | `git --version` |
| **PowerShell** | PowerShell 5.1 | PowerShell 7+ | `$PSVersionTable.PSVersion` |
| **Node.js** *(Web UI)* | Node.js 22.5+ | Node.js 22+ LTS | `node --version` |

> [!IMPORTANT]
> Ensure both **Python** and **PostgreSQL** `bin` directories (e.g. `C:\Program Files\PostgreSQL\18\bin`) are added to your Windows system `PATH` so `python` and `psql` can be executed from any PowerShell window.

---

## 4. Git Clone Instructions for New Collaborators

Open **PowerShell** and run the following commands to clone the repository:

```powershell
# 1. Navigate to your desired working directory
cd C:\Users\User\Downloads\billsystem

# 2. Clone the repository
git clone https://github.com/Nilavan20/wholesale-billing-system.git

# 3. Enter the project folder
cd wholesale-billing-system

# 4. Confirm you are on the main branch
git branch
```

---

## 5. Git Pull Instructions for Existing Collaborators

If you already have a local clone, pull the latest verified commits from `main`:

```powershell
# 1. Enter the repository directory
cd C:\Users\User\Downloads\billsystem\wholesale-billing-system

# 2. Check for any local uncommitted files
git status

# 3. Checkout the main branch and pull latest changes
git checkout main
git pull origin main

# 4. Verify the latest commit matches origin/main
git log -n 1 --oneline
```

---

## 6. Virtual Environment Creation and Activation

Always run the application inside an isolated Python virtual environment:

```powershell
# 1. Navigate to the repository root
cd C:\Users\User\Downloads\billsystem\wholesale-billing-system

# 2. Create the virtual environment named .venv
python -m venv .venv

# 3. If PowerShell blocks script execution, run this once:
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser

# 4. Activate the virtual environment
.\.venv\Scripts\Activate.ps1
```

When activated, `(.venv)` will appear at the start of your PowerShell prompt.

---

## 7. Dependency Installation

With the virtual environment activated, install all required dependencies:

```powershell
# 1. Upgrade pip to the latest release
.\.venv\Scripts\python.exe -m pip install --upgrade pip

# 2. Install core application dependencies
.\.venv\Scripts\pip.exe install -r requirements.txt

# 3. Install database driver, environment loader, and testing libraries
.\.venv\Scripts\pip.exe install "psycopg[binary]>=3.2.0" "python-dotenv>=1.0.0" "pytest>=8.0.0"
```

To verify the installation:
```powershell
.\.venv\Scripts\python.exe -c "import PySide6, sqlalchemy, psycopg, openpyxl, argon2; print('All core libraries imported successfully!')"
```

---

## 8. PostgreSQL Installation and Configuration

The application requires a running PostgreSQL instance on `localhost:5432`.

### Step 8.1: Install PostgreSQL
If not already installed:
1. Download the official PostgreSQL Windows installer from [EnterpriseDB](https://www.enterprisedb.com/downloads/postgres-postgresql-downloads).
2. Install with default port `5432`.
3. Set and remember the master `postgres` superuser password during installation.

### Step 8.2: Verify the PostgreSQL Windows Service
Ensure the PostgreSQL background service is active:
```powershell
Get-Service -Name postgresql*
```
If it is stopped, start it:
```powershell
Start-Service -Name postgresql*
```

---

## 9. Safe Creation of Local Development & Testing Databases

To protect existing data and keep tests isolated, create two separate databases:
- `wholesale_billing_dev`: Your local development database.
- `wholesale_billing_test`: Disposable database used exclusively by automated tests.

> [!CAUTION]
> Do NOT drop or overwrite any existing databases on your machine. The commands below safely create new databases only if they do not already exist.

Open PowerShell and execute:

```powershell
# Prompt for postgres superuser password and execute setup commands
$env:PGPASSWORD = Read-Host -Prompt "Enter PostgreSQL postgres superuser password"

# 1. Create the dedicated application user (least-privileged)
psql -h localhost -p 5432 -U postgres -c "DO `$do`$ BEGIN IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'wholesale_app') THEN CREATE ROLE wholesale_app WITH LOGIN PASSWORD 'wholesale_dev_2026'; END IF; END `$do`$;"

# 2. Create the development database
psql -h localhost -p 5432 -U postgres -c "SELECT 'CREATE DATABASE wholesale_billing_dev OWNER wholesale_app' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'wholesale_billing_dev')\gexec"

# 3. Create the automated testing database
psql -h localhost -p 5432 -U postgres -c "SELECT 'CREATE DATABASE wholesale_billing_test OWNER wholesale_app' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'wholesale_billing_test')\gexec"

# 4. Grant schema permissions to the application user
psql -h localhost -p 5432 -U postgres -d wholesale_billing_dev -c "GRANT ALL PRIVILEGES ON DATABASE wholesale_billing_dev TO wholesale_app; GRANT ALL ON SCHEMA public TO wholesale_app;"
psql -h localhost -p 5432 -U postgres -d wholesale_billing_test -c "GRANT ALL PRIVILEGES ON DATABASE wholesale_billing_test TO wholesale_app; GRANT ALL ON SCHEMA public TO wholesale_app;"

# Clear the temporary environment variable
Remove-Item Env:\PGPASSWORD
```

---

## 10. Database Initialization Using install.sql

The repository contains `install.sql`, which executes all 20 authoritative database modules (`00_extension.sql` through `19_reports.sql`) in sequence.

> [!IMPORTANT]
> **Preserve Schema Files:** Never modify `install.sql` or files in `database/`. Stored procedures, triggers, views, and FIFO picking functions are the single source of truth.

Initialize both your development and testing databases:

```powershell
$env:PGPASSWORD = "wholesale_dev_2026"

# 1. Initialize wholesale_billing_dev
psql -h localhost -p 5432 -U wholesale_app -d wholesale_billing_dev -v ON_ERROR_STOP=1 -f install.sql

# 2. Initialize wholesale_billing_test
psql -h localhost -p 5432 -U wholesale_app -d wholesale_billing_test -v ON_ERROR_STOP=1 -f install.sql

Remove-Item Env:\PGPASSWORD
```

---

## 11. Environment Variables and .env Configuration

The application loads connection parameters from a `.env` file in the project root.

### Step 11.1: Copy the Template
```powershell
cd C:\Users\User\Downloads\billsystem\wholesale-billing-system
Copy-Item .env.example .env
```

### Step 11.2: Verify `.env` File Contents
Open `.env` in any text editor and verify that it matches your local setup:

```ini
# Wholesale Billing & Stock Management System — Local Development Environment
DB_USER=wholesale_app
DB_PASSWORD=wholesale_dev_2026
DB_HOST=localhost
DB_PORT=5432
DB_NAME=wholesale_billing_dev
TEST_DB_NAME=wholesale_billing_test
```

> [!WARNING]
> `.env` contains local database credentials and is automatically ignored by Git. Never commit `.env` to version control.

---

## 12. Secure First-Time Owner Account Creation

The application requires an authenticated user account with the `owner` role.

### Automatic Seeding on First Launch
When `wholesale_billing_dev` is first initialized, the database migration manager automatically creates the initial Owner account if no users exist:
- **Default Username:** `admin`
- **Default Quick PIN:** `1234`
- **Role:** `owner`

### First-Time Setup Wizard
On the initial launch, the application opens the **Setup Wizard** dialog to let the shop owner configure:
1. **Business Name** (e.g. `AquaPure Lanka Wholesale`)
2. **Owner Full Name** (e.g. `K. Sathurjika`)
3. **Contact Phone Number** (10-digit Sri Lankan phone number, e.g. `0771234567`)
4. **Owner Secure 4-Digit PIN** (Replaces the default `1234` PIN with a hashed PIN)

### Manual Owner Creation via SQL (Optional)
If you prefer to create a custom Owner account directly in PostgreSQL:
```powershell
$env:PGPASSWORD = "wholesale_dev_2026"
psql -h localhost -p 5432 -U wholesale_app -d wholesale_billing_dev -c "SELECT create_user('System Administrator', 'admin_user', '9876', 'owner');"
Remove-Item Env:\PGPASSWORD
```

---

## 13. Creating and Testing Manager and Cashier Accounts

Role-based access control enforces least-privilege security across all 13 application views.

### Step 13.1: Create Manager and Cashier Accounts via SQL
Run the following PowerShell command to seed test accounts:

```powershell
$env:PGPASSWORD = "wholesale_dev_2026"

# Create a Manager account (PIN: 5566)
psql -h localhost -p 5432 -U wholesale_app -d wholesale_billing_dev -c "SELECT create_user('Store Manager', 'manager1', '5566', 'manager');"

# Create a Cashier / Employee account (PIN: 7788)
psql -h localhost -p 5432 -U wholesale_app -d wholesale_billing_dev -c "SELECT create_user('Counter Cashier', 'cashier1', '7788', 'employee');"

Remove-Item Env:\PGPASSWORD
```

### Step 13.2: Verify Role Access Permissions

| Role | Allowed Modules | Restricted Modules | Expected Behavior |
| :--- | :--- | :--- | :--- |
| **Owner** | All 13 modules, full administration, Settings | None | Full unrestricted access |
| **Manager** | POS Billing, Customers, Bottles, Stock, Purchases, Suppliers, Expenses, Reports, Closing | **Settings** (Business profile & system config) | Warning dialog: "Access Denied — Owner permissions required." |
| **Cashier** | **POS Billing**, **Customers**, **Collections**, **Daily Closing** | Stock, Purchases, Suppliers, Expenses, Reports, History, Settings | Warning dialog: "Access Denied — Administrative permissions required." |

> [!TIP]
> Use the **"🚪 Sign Out"** button on the top right navigation bar to log out and switch between Cashier, Manager, and Owner accounts without restarting the application.

---

## 14. Application Launch Command

### Desktop Application (PySide6 + PostgreSQL)

Double-click **`start.bat`** (auto-detects `.venv` or `venv`, installs dependencies if missing, verifies PostgreSQL and `.env`, and launches `main.py`), or run manually from PowerShell:

```powershell
# Using .venv (or .\venv\Scripts\python.exe if using venv)
.\.venv\Scripts\python.exe main.py
```

*(Tip: For one-command local PostgreSQL setup before launching, you can also run `scripts\setup_database.bat` or `.\venv\Scripts\python.exe scripts\setup_production_db.py --super-pass YOUR_POSTGRES_PASSWORD`.)*

### Web Interface (`http://localhost:3000`)

Double-click **`start-web.bat`**, or run in PowerShell:

```powershell
npm install --legacy-peer-deps   # First time only
npm run dev
```

Then open **`http://localhost:3000`** in your browser.

### What Happens on Desktop Startup:
1. Verifies that no other instance is currently running (single-instance protection).
2. Connects to PostgreSQL using `.env` credentials.
3. Checks for master tables and seeds default product types (`W0500`, `W1000`, `W1500`, `W5000`, `W19000`) if empty.
4. Checks for an existing "Remember this PC" session token.
5. If no active session exists, displays the **Login Dialog** (enter Username/Password or Quick PIN).
6. Maximizes the main application window.

---

## 15. Common Errors and Troubleshooting

### 15.1 "Unable to connect to the authoritative PostgreSQL database"
- **Cause:** PostgreSQL service is stopped, or port/password in `.env` is incorrect.
- **Fix:**
  1. Check service: `Get-Service postgresql*`
  2. Start service: `Start-Service postgresql*`
  3. Test manual connection:
     ```powershell
     psql -h localhost -p 5432 -U wholesale_app -d wholesale_billing_dev
     ```
  4. Verify `.env` host, port, username, and password.

### 15.2 "ModuleNotFoundError: No module named 'psycopg'"
- **Cause:** Running with global system Python instead of the virtual environment.
- **Fix:** Ensure you run using `.\.venv\Scripts\python.exe main.py` or run `.\.venv\Scripts\pip.exe install "psycopg[binary]>=3.2.0"`.

### 15.3 "Already Running: Water Business Manager is already open"
- **Cause:** A previous instance is still running in the background, or an orphaned local lock socket exists.
- **Fix:**
  1. Check Task Manager: `Get-Process python*`
  2. Terminate stale process: `Stop-Process -Name python -Force`

### 15.4 "Running scripts is disabled on this system"
- **Cause:** PowerShell script execution policy restricts running `Activate.ps1`.
- **Fix:** Run once in PowerShell:
  ```powershell
  Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
  ```

### 15.5 "password authentication failed for user 'wholesale_app'"
- **Cause:** The password in `.env` does not match the password stored in PostgreSQL.
- **Fix:** Reset the password in PostgreSQL:
  ```powershell
  psql -h localhost -p 5432 -U postgres -c "ALTER USER wholesale_app WITH PASSWORD 'wholesale_dev_2026';"
  ```

### 15.6 Persistent Application Logs
Application logs are written to:
`%LOCALAPPDATA%\WaterBusinessManager\logs\app.log`

To inspect the latest logs in PowerShell:
```powershell
Get-Content "$env:LOCALAPPDATA\WaterBusinessManager\logs\app.log" -Tail 50
```

---

## 16. Manual Testing Checklist

Use this checklist to verify that all 13 application views function properly:

- [ ] **1. Login & Security:**
  - Login using Username `admin` and Password.
  - Login using Quick PIN `1234`.
  - Check "Remember this PC" and confirm next launch skips the login prompt.
  - Enter incorrect PIN 5 times and verify 60-second account lockout.
  - Click "🚪 Sign Out" to verify session termination.
- [ ] **2. Dashboard:**
  - Verify KPI summary cards (Today's Sales, Cash Balance, Low Stock, Empty Bottles).
  - Test quick-action navigation buttons.
- [ ] **3. POS Billing & Invoicing:**
  - Select an existing customer or proceed with Walk-in.
  - Add items (500ml, 1L, 19L). Verify automatic total calculation.
  - Test custom selling price override.
  - Complete a cash sale and verify stock decrement.
  - Complete a credit sale and verify customer balance increment.
- [ ] **4. Customer Management:**
  - Search customer by Name, Phone, Code, or Area.
  - Add a new customer with a 10-digit Sri Lankan phone number.
  - View Customer Ledger to inspect debits, credits, and invoice history.
  - Click WhatsApp button to test formatted message generation.
- [ ] **5. 19L Bottle Lifecycle:**
  - Inspect warehouse counts: Full, Empty, Held by Customers.
  - Execute a Refill batch (verify empty bottles convert to full bottles).
  - Verify that the Refill button is disabled with a tooltip when 0 empty bottles are available.
  - Test empty bottle return without water purchase.
  - Run discrepancy check (must report 0 discrepancy).
- [ ] **6. Stock & Inventory:**
  - View all 5 product types and stock levels.
  - Test packaging unit conversion (e.g. Case of 24 -> 24 individual bottles).
  - Record stock correction (damage write-off) and confirm inventory adjustment.
- [ ] **7. Purchases & Goods Inward:**
  - Select supplier and add incoming stock batch with unit purchase cost.
  - Verify sequential batch number generation (`B-00000X`).
  - Confirm stock increases in the inventory view.
- [ ] **8. Suppliers:**
  - Add a supplier and inspect outstanding supplier balance.
  - Record supplier payment and verify balance update.
- [ ] **9. Expenses:**
  - Record an operating expense with category, amount, payee, and payment method.
  - Verify expenses load in the list with correct formatting.
- [ ] **10. Reports & Excel Export:**
  - Generate Cashbook report (verify customer cash inflows and expense outflows).
  - Generate Profit & Loss statement (verify FIFO COGS deduction).
  - Export Cashbook, P&L, Product Sales, and Customer Balances to Excel.
  - Open generated `.xlsx` files in Excel or LibreOffice to confirm formatting.
- [ ] **11. Daily Closing:**
  - Enter cash denomination counts (Rs. 5000, 1000, 500, etc.).
  - Reconcile system calculated cash vs physical drawer cash.
- [ ] **12. Credit & Collections:**
  - View customer credit aging buckets (0-7 days, 8-30 days, 31-60 days, >60 days).
  - Collect payment on oldest invoice; test overpayment to verify advance credit creation.
- [ ] **13. Settings & Localization:**
  - Change business name, address, and invoice prefix; save and restart to confirm persistence.
  - Toggle language between English and Tamil (தமிழ்) and verify UI retranslation.

---

## 17. Automated Testing Commands

The automated test suite runs against the dedicated disposable database (`wholesale_billing_test`) using transactional rollback fixtures.

### Clean Test Database Before Running Tests
```powershell
.\.venv\Scripts\python.exe scripts/clean_test_db.py
```

### Run the Full Regression Test Suite (62 Tests)
```powershell
.\.venv\Scripts\python.exe -m pytest tests/ -v
```

### Run Targeted Test Suites
```powershell
# 1. Live PostgreSQL Integration Tests
.\.venv\Scripts\python.exe -m pytest tests/integration/ -v

# 2. Financial & Business Logic Unit Tests
.\.venv\Scripts\python.exe -m pytest tests/unit/ -v

# 3. GUI Smoke & Dialog Instantiation Tests
.\.venv\Scripts\python.exe -m pytest tests/ui/ -v
```

### Run Web Interface Build & Verification Gates
```powershell
# TypeScript typecheck & Vite production bundle
npm run lint
npm run build

# 14 end-to-end Web API & accounting verification gates
npx tsx scripts/verify-all-gates.ts
```

---

## 18. Safe Backup and Restore Verification

The system includes automated, transactionally consistent PostgreSQL database backups using `pg_dump`.

### Step 18.1: Create a Database Backup
```powershell
.\.venv\Scripts\python.exe -c "from app.services.backup_service import BackupService; f = BackupService.create_backup(); print('Backup created successfully at:', f)"
```
Backups are saved as `.dump` files (custom binary archive format) in `%LOCALAPPDATA%\WaterBusinessManager\backups`.

### Step 18.2: Safely Verify Restore on the Test Database
> [!NOTE]
> Never restore into `wholesale_billing_dev` during routine verification. Always target the disposable `wholesale_billing_test` database.

```powershell
.\.venv\Scripts\python.exe -c "from app.services.backup_service import BackupService; backups = BackupService.list_backups(); latest = backups[0]['path']; ok = BackupService.restore_backup(latest, target_db='wholesale_billing_test'); print('Restored into wholesale_billing_test:', ok)"
```

---

## 19. Git Collaboration and Bug-Reporting Guidelines

### Branching Strategy
- `main`: Production-ready, fully verified baseline.
- `sathu-development`: Active integration and desktop/PostgreSQL development branch.
- `nithilaa`: Active branch for Web UI, executive dashboards, and bilingual English/Tamil localization.
- Feature branches: Create dedicated branches for individual tasks from `main`:
  ```powershell
  git checkout -b feat/your-feature-name main
  ```

### Commit Guidelines
- Use clear Conventional Commit prefixes: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`.
- Run `git diff --check` to eliminate trailing whitespace before committing.
- Ensure all 62 automated tests pass before opening a pull request.
- **Never commit `.env` files, `.dump` backups, virtual environments (`.venv`), or SQLite databases.**

### Bug Reporting Template
When reporting issues, open a GitHub Issue with:
1. **OS & Environment:** Windows 10/11, Python version, PostgreSQL version.
2. **Steps to Reproduce:** Exact sequence of UI actions or SQL queries.
3. **Observed vs. Expected Behavior.**
4. **Log Output:** Attach relevant lines from `%LOCALAPPDATA%\WaterBusinessManager\logs\app.log`.

---

## 20. Current Project Status

- [x] **Phase 1: Architecture Audit & Remediation** — Complete.
- [x] **Phase 2: Authoritative PostgreSQL Integration** — Complete.
- [x] **Phase 3: Business Requirements Implementation** — Complete.
- [x] **Phase 4: Bug Fixes, Security Hardening & Reconciliations** — Complete & Merged to `main` (62/62 Tests Passed).
- [ ] **Phase 5: Production Windows Packaging & Installer** — Pending (PyInstaller standalone executable and Inno Setup Windows installer bundle).
