# Water Business Manager - User Manual

## 1. Overview
**Water Business Manager** is a billing, inventory, customer credit, and 19 L bottle circulation management system built for bottled drinking water wholesale and distribution operations in Sri Lanka. It provides:
- **Desktop Application (`start.bat` / `main.py`):** Offline Windows PySide6 GUI backed by an authoritative PostgreSQL database.
- **Web Interface (`start-web.bat` / `http://localhost:3000`):** Responsive browser interface with dark-navy collapsible navigation rail, live executive dashboard, and full **English / தமிழ் (Tamil)** bilingual support.

---

## 2. Executive Dashboard & Navigation
- **Live Operational Metrics:** Today's total sales/revenue, cash & bank collections, estimated gross profit (hidden from cashier/employee roles), and live 19 L returnable bottle status.
- **19 L Circulation Pool:** Tracks full cans at plant, empty cans in warehouse, cans held by customers, and damaged cans.
- **Actionable Feeds (Web):** Displays inventory low-stock alerts with one-click restocking, today's recent bills, and priority overdue customer balances / held cans.
- **Keyboard Shortcuts:**
  - **Desktop:** `F1` New Bill, `F2` Stock Management, `F3` Daily Closing, `Ctrl+L` Lock Screen.
  - **Web:** `Alt+1` New Invoice, `Alt+2` Stock, `Alt+3` Credit & Payments, `Alt+4` Reports, `Ctrl+Enter` Advance / Save Bill.
- **Responsive Layout (Web):** Click the `☰` button in the top bar to collapse the sidebar on wide monitors or open the slide-over drawer on tablets/smaller viewports.

---

## 3. Key Modules & Daily Operations

### 3.1 First-Time Setup & Security
When launching for the first time:
- **Desktop:** The Setup Wizard prompts for Business Name, Owner details, 4-digit PIN, Language (`English` / `தமிழ்`), and invoice prefix (`INV-`). Default seed products (`W0500`, `W1000`, `W1500`, `W5000`, `W19000`) are created automatically.
- **Web:** Choose **Quick Demo Setup** (loads sample products, customers, and 3 demo PIN roles) or **Custom Shop** to create your Owner PIN (4–8 digits).
- **Security:** 5 wrong PIN attempts trigger temporary account lockout; sessions auto-lock after 10 minutes of inactivity.

### 3.2 Fast Billing & Sales
1. **Customer Selection:** Search by Customer ID, Name (English or Tamil), or Phone — or click **Walk-in Cash** (`நேரடி ரொக்கம்`) for instant counter cash sales.
2. **Pre-Set Agreed Pricing & Suggestions:**
   - Desktop automatically detects customer-agreed rates (`🏷 Agreed Price (Pre-Set)`), and lets you update customer contract rates right from the bill.
3. **Repeat Last Order:** Click **🔁 Repeat** (`முந்தைய ஆர்டர்`) to reload the customer's most recent order quantities up to currently available stock.
4. **Product & Packaging Unit:** Choose bottles, cans, or multi-pack cases (`Case of 12`, `Case of 24`). Real-time available stock is displayed and enforced.
5. **19 L Reusable Bottle Exchange:** Enter empty cans returned during delivery; customer container balances update atomically.
6. **Payment Settlement:** Supports Cash, Bank Transfer, Credit, or Partial payment with allocation to current invoice or oldest outstanding debt.
7. **Receipts & Sharing:** Print or download A4 / 80mm thermal PDFs (English or Tamil) and click **📲 WhatsApp** to send a formatted bill summary directly to the customer.

### 3.3 19 L Returnable Bottle Lifecycle
- **Bottle Delivery / Exchange:** Tracks full bottles delivered vs. empty bottles returned.
- **Empty Return Without Purchase:** Record returned good or damaged empty cans without selling water.
- **Refill Operation (Desktop):** Convert warehouse empty bottles into full stock while recording treatment, cap, and labor costs into a new FIFO batch.

### 3.4 Customer Credit, Ledgers & WhatsApp Reminders
- View customer account balances, credit limits, and FIFO aging buckets (`Current`, `1–30`, `31–60`, `>60` days).
- Record Cash or Bank Transfer collections (allocating to oldest unpaid bills or creating customer advance credit).
- Click **📲 WhatsApp** on any customer profile to open a pre-filled Tamil or English balance & 19 L can reminder.

### 3.5 Stock & FIFO Batch Management
- Traceable FIFO batch inventory: inspect remaining quantities, receiving dates, selling prices, and buying costs (Manager/Owner only).
- Adjust stock for damage, expiration, or stocktake discrepancies with mandatory audit reasons.

### 3.6 Backups & Data Safety
- **Desktop (PostgreSQL):** Create online `.dump` backups via **Settings & Backup** (stored in `%LOCALAPPDATA%\WaterBusinessManager\backups`) with pre-restore safety checks.
- **Web (SQLite):** Stored locally in `data/wholesale-billing.db` with an append-only immutable `audit_log`.
