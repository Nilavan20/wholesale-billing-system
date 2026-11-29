# Wholesale Billing & Stock Management System — Project Roadmap

**Authoritative Database:** PostgreSQL 18  
**Client Target:** Windows 10 & 11 Desktop (Offline First)  
**Target Domain:** Bottled Water Wholesale Distribution (Sri Lanka)  
**Total Phases:** Exactly 5 Phases  

---

## Roadmap Overview

This roadmap defines the complete engineering lifecycle for the Sri Lankan Wholesale Billing and Stock Management System. The project transitions from dual-branch exploration into a unified, PostgreSQL-backed, single-device desktop application.

```mermaid
flowchart LR
    P1["Phase 1: Safe Merge & Baseline"] --> P2["Phase 2: PostgreSQL & Backend Integration"]
    P2 --> P3["Phase 3: Complete Business Features"]
    P3 --> P4["Phase 4: UI, Security & QA"]
    P4 --> P5["Phase 5: Production Deployment"]
    
    style P1 fill:#dcfce7,stroke:#16a34a,stroke-width:2px
    style P2 fill:#e0f2fe,stroke:#0284c7,stroke-width:2px
    style P3 fill:#fef3c7,stroke:#d97706,stroke-width:2px
    style P4 fill:#f3e8ff,stroke:#9333ea,stroke-width:2px
    style P5 fill:#ffedd5,stroke:#ea580c,stroke-width:2px
```

---

## Phase Breakdown

### Phase 1: Safe Merge, Repository Audit and Baseline Establishment
**Status:** In Progress / Baseline Established (Current Phase)  
**Objective:** Safely merge `main` and `nithilaa` branches without data loss or corruption, verify byte-level database equality, audit the full application architecture, execute the test baseline, and create traceability documentation.

**Key Deliverables:**
- Non-destructive integration merge preserving authoritative PostgreSQL database and advanced desktop UI.
- Byte-for-byte SHA256 integrity verification of `database/` and `install.sql`.
- Audit of existing PySide6 desktop app, FastAPI backend, and Node/Express prototypes.
- Requirements Traceability Matrix mapped to `Billing system.pdf`.
- PostgreSQL compatibility mapping and migration blueprint.
- Baseline test execution: 52 automated pytest cases passing, disposable PostgreSQL DB verification, headless UI launch verification.
- Phase 1 Audit Report and 5-Phase Roadmap documentation.

---

### Phase 2: PostgreSQL and Backend Integration
**Status:** Pending User Approval  
**Objective:** Transition the application from SQLite to the authoritative PostgreSQL database. Eliminate duplicate data stores, align schema models, implement database-level stored functions, and ensure secure authentication and transactional correctness.

**Key Deliverables:**
- Database layer adapter connecting the PySide6 application directly to PostgreSQL using SQLAlchemy with `psycopg3`.
- Model mapping bridging UUID primary keys, `NUMERIC(12,2)` currency representations, and PostgreSQL types.
- Integration of authoritative PostgreSQL stored procedures:
  - `receive_stock()` for batch creation and buying price recording.
  - `adjust_stock()` for damaged/expired inventory corrections with mandatory audit reasoning.
  - `pick_batches()` for FIFO stock depletion.
  - `create_sale()` for atomic sale creation, FIFO deduction, and ledger updates.
  - `return_sale_item()` and `cancel_sale()` for reversible corrections.
  - `receive_payment()` and `pay_supplier()` for financial accounting.
  - `record_container_movement()` for 19L can ledger tracking.
- Elimination of SQLite runtime dependency (`business.db` and `wholesale-billing.db`).
- Deprecation of redundant FastAPI / Node prototype servers in favor of direct, zero-latency desktop service architecture.
- PostgreSQL user authentication using `app_users` table and `sign_in()` function (bcrypt PIN hashing).

---

### Phase 3: Complete Business Features
**Status:** Pending (Post Phase 2)  
**Objective:** Implement all business requirements from `Billing system.pdf`, ensuring end-to-end operational readiness for daily wholesale transactions.

**Key Deliverables:**
- **Product & Category Hierarchy:** Full support for categories, products, packaging units (bottles, cases of 12, cases of 24), and low-stock limits.
- **FIFO Inventory Engine:** Automatic FIFO batch allocation across multiple incoming deliveries with manual batch override for managers/owners.
- **Wholesale Billing:** Fast counter billing UI with search-as-you-type customer and product autocomplete, real-time stock availability display, below-cost warnings, and customer-agreed pricing memory.
- **Financial Ledgers:** Real-time customer and supplier accounts, invoice-level and account-level payment allocation, overpayment advance handling, and credit limit blocks/warnings.
- **Returnable Container Management:** Comprehensive tracking of all 7 container states (*Full in Warehouse, Empty in Warehouse, Held by Customer, In Cleaning/Refill, Damaged, Lost/Written Off, Permanently Sold*) and FIFO bottle aging tracking.
- **Operational Routines:** Daily cash drawer closing with Sri Lankan rupee denomination counts, delivery route sheets, physical stocktaking audit reconciliation, and operating expense recording.

---

### Phase 4: UI, Security and Comprehensive Testing
**Status:** Pending (Post Phase 3)  
**Objective:** Refine user experience, enforce robust security and auditability, ensure complete bilingual accessibility, and execute exhaustive quality assurance.

**Key Deliverables:**
- **Bilingual Interface:** 100% complete Tamil and English localization across all 13 pages, dialogs, error messages, and thermal/A4 invoices.
- **Role-Based Access Control:** Strict UI privilege enforcement:
  - `Owner`: Full administrative access, profit margins, buying prices, user management, and activity history.
  - `Manager`: Operational management, billing, payments, stock corrections with reason, and customer credit management.
  - `Employee (Cashier)`: Counter billing, payments, customer lookup; barred from viewing buying prices, profits, or altering stock.
- **PIN Authentication & Screen Lock:** Rapid 4-digit PIN switching, automated inactivity lock (idle timer), and 5-attempt account lockout.
- **Immutable Audit Trail:** Append-only activity logging capturing all sales, payments, stock corrections, price updates, and cancellations.
- **Testing & Verification:** Comprehensive automated test coverage exceeding 95%, stress testing under high transaction volume, and financial reconciliation validation.

---

### Phase 5: Production Deployment
**Status:** Pending (Post Phase 4)  
**Objective:** Package the application into a turnkey Windows installer, configure automated offline database backups, conduct user acceptance testing, and deliver operational documentation.

**Key Deliverables:**
- **Windows Installer:** Standalone Inno Setup 6 installer (`.exe`) bundling the PySide6 application, dependencies, PostgreSQL client utilities, and initial schema scripts.
- **Offline Reliability:** Verified local operation on Windows 10 & 11 with zero internet dependency.
- **Automated Backup & Disaster Recovery:** 
  - Scheduled one-click hot database backup via `pg_dump`.
  - Automatic daily backup on application exit.
  - Point-in-time database restore with safety pre-checks.
- **Documentation:**
  - Owner & Administrator Operations Manual.
  - Cashier Quick Reference Card (English & Tamil).
  - Disaster Recovery and Database Migration Protocol.
- **Production Acceptance:** On-site simulated wholesale business day validation with shop stakeholders.
