# Database Compatibility & Migration Blueprint

**Authoritative Database:** PostgreSQL 18 (`database/*.sql` & `install.sql`)  
**Teammate Application Models:** SQLAlchemy SQLite (`app/database/models/*.py`)  
**Node.js Database:** `node:sqlite` (`src/server/db.ts`)  
**Target Migration Phase:** Phase 2 (Design & Specification in Phase 1)  

---

## 1. Executive Technical Summary

The authoritative data layer of the project is defined by the 20 PostgreSQL schema and stored function scripts in `database/`. However, the PySide6 desktop application contributed in the `nithilaa` branch was implemented using SQLAlchemy with an embedded SQLite engine (`data/business.db`), and the legacy web prototype used `node:sqlite` (`data/wholesale-billing.db`).

To fulfill the non-negotiable project requirements:
1. **The PostgreSQL database from `main` is the single authoritative business database.**
2. **PostgreSQL schema, functions, triggers, views, constraints, and indexes must be preserved.**
3. **SQLite must not replace PostgreSQL, and no secondary business database shall exist.**

This document provides the exact mapping between the existing SQLite SQLAlchemy models and the authoritative PostgreSQL schema, establishes function reuse specifications, and details the Phase 2 migration execution strategy.

---

## 2. Comprehensive Type & Convention Mapping

| Dimension | Teammate SQLite Models (`app/database/models/`) | Authoritative PostgreSQL Schema (`database/`) | Architectural Reconciliation & Phase 2 Strategy |
| :--- | :--- | :--- | :--- |
| **Primary Keys (PK)** | Integer auto-increment (`id = Column(Integer, primary_key=True, autoincrement=True)`) | UUID v4 (`uuid_generate_v4()`) | Transition SQLAlchemy models to use `UUID(as_uuid=True)` primary keys. Generate client-side or leverage PostgreSQL default `uuid_generate_v4()`. |
| **Document Numbers** | Timestamp-based string (`INV-202611-0001`, `BATCH-W0500-20261129-001`) | PostgreSQL Sequences with text prefix formatting (`B-000001`, `INV-000001`) | Preserve PostgreSQL sequences (`batch_num_seq`, `sale_invoice_seq`) and display formatted text identifiers in PySide6 UI tables. |
| **Currency & Amounts** | 64-bit integer minor units / Sri Lankan cents (`amount_cents = Column(Integer)`) | Fixed-point numeric (`NUMERIC(10,2)` and `NUMERIC(12,2)`) | Add a transparent SQLAlchemy `TypeDecorator` or property converter in Python: `cents = int(numeric_val * 100)` and `numeric_val = Decimal(cents) / 100`. Eliminates float errors while preserving PostgreSQL schema. |
| **Dates & Timestamps** | ISO 8601 Strings or naive `DateTime` | `TIMESTAMPTZ` (`DEFAULT CURRENT_TIMESTAMP`) | Use timezone-aware UTC or Asia/Colombo `TIMESTAMPTZ` in SQLAlchemy sessions. |
| **User Roles** | String constants (`ADMIN`, `MANAGER`, `CASHIER`) | PostgreSQL Enum `user_role` (`'owner'`, `'manager'`, `'employee'`) | Map Python enum: `ADMIN`/`OWNER` $\rightarrow$ `'owner'`, `MANAGER` $\rightarrow$ `'manager'`, `CASHIER` $\rightarrow$ `'employee'`. |
| **PIN & Authentication** | Argon2id string hashes (`pin_hash`) | pgcrypto bcrypt (`crypt(pin, gen_salt('bf'))`) with separate `pin_salt` | Reconcile auth with PostgreSQL `sign_in(username, pin)` stored function. Authentication logic executes inside PostgreSQL, returning the authenticated `user_id`. |
| **Product Structure** | 2-tier: `Product` $\rightarrow$ `ProductPackagingUnit` | 3-tier: `categories` $\rightarrow$ `products` $\rightarrow$ `product_types` | Map SQLite `Product` to PostgreSQL `product_types`, linking to `products` and `categories`. Packaging factors map to `units`. |
| **Audit Logs** | Python service writes `ActivityLog` table | PostgreSQL `activity_log` with trigger `prevent_activity_log_tamper` | Route logging through PostgreSQL `log_activity()` function. Database triggers enforce that logs can never be updated or deleted. |

---

## 3. Entity-by-Entity Schema Compatibility Table

### 3.1. Users & Authentication

| SQLite Model (`app/database/models/auth.py`) | PostgreSQL Table (`02_users_and_activity.sql`) | Field-by-Field Mapping | Notes & Required Actions |
| :--- | :--- | :--- | :--- |
| `User.id` (Integer) | `app_users.user_id` (UUID) | `id` $\rightarrow$ `user_id` | Primary key type change from Integer to UUID. |
| `User.username` (String) | `app_users.username` (TEXT) | `username` $\rightarrow$ `username` | Direct 1:1 match. |
| `User.full_name` (String) | `app_users.full_name` (TEXT) | `full_name` $\rightarrow$ `full_name` | Direct 1:1 match. |
| `User.role` (String) | `app_users.role` (user_role enum) | `'ADMIN'` $\rightarrow$ `'owner'`<br>`'MANAGER'` $\rightarrow$ `'manager'`<br>`'CASHIER'` $\rightarrow$ `'employee'` | Update role enum mapping in `app/config/constants.py`. |
| `User.password_hash` (String) | `app_users.pin_hash` & `pin_salt` | `password_hash` $\rightarrow$ `pin_hash` | Authenticate via `SELECT sign_in(:username, :pin)`. |
| `User.is_active` (Boolean) | `app_users.is_active` (BOOLEAN) | `is_active` $\rightarrow$ `is_active` | Direct 1:1 match. |

### 3.2. Products, Categories & Inventory Batches

| SQLite Model (`app/database/models/inventory.py`) | PostgreSQL Table (`04_products.sql`, `06_stock_tables.sql`) | Field-by-Field Mapping | Notes & Required Actions |
| :--- | :--- | :--- | :--- |
| `Product.id` (Integer) | `product_types.type_id` (UUID) | `id` $\rightarrow$ `type_id` | Top-level variant maps to `product_types`. |
| `Product.code` (String: `W0500`) | `product_types.type_name` | `code` + `name` $\rightarrow$ `type_name` | PostgreSQL groups under `products` and `categories`. |
| `Product.default_selling_price_cents` | `product_types` / `stock_batches.selling_price` | `cents / 100` $\rightarrow$ `selling_price` | Numeric decimal conversion. |
| `InventoryBatch.id` (Integer) | `stock_batches.batch_id` (UUID) | `id` $\rightarrow$ `batch_id` | UUID primary key. |
| `InventoryBatch.batch_number` (String) | `stock_batches.batch_number` (TEXT) | `batch_number` $\rightarrow$ `batch_number` | Generated via sequence `batch_num_seq`. |
| `InventoryBatch.unit_cost_cents` | `stock_batches.buying_price` | `cents / 100` $\rightarrow$ `buying_price` | Numeric decimal conversion. |
| `InventoryBatch.initial_qty` | `stock_batches.initial_quantity` | `initial_qty` $\rightarrow$ `initial_quantity` | Integer count of items. |
| `InventoryBatch.remaining_qty` | `stock_batches.current_quantity` | `remaining_qty` $\rightarrow$ `current_quantity` | Depleted atomically via `pick_batches()`. |

### 3.3. Customers & Customer Ledgers

| SQLite Model (`app/database/models/customer.py`, `payment.py`) | PostgreSQL Table (`05_customers_suppliers.sql`, `15_customer_accounts.sql`) | Field-by-Field Mapping | Notes & Required Actions |
| :--- | :--- | :--- | :--- |
| `Customer.id` (Integer) | `customers.customer_id` (UUID) | `id` $\rightarrow$ `customer_id` | UUID primary key. |
| `Customer.name` (String) | `customers.customer_name` (TEXT) | `name` $\rightarrow$ `customer_name` | Direct 1:1 match. |
| `Customer.phone` (String) | `customers.phone` (TEXT) | `phone` $\rightarrow$ `phone` | Direct 1:1 match. |
| `Customer.credit_limit_cents` | `customers.credit_limit` | `credit_limit_cents / 100` $\rightarrow$ `credit_limit` | Numeric decimal conversion. |
| `Customer.current_balance_cents` | `customers.balance` | Calculated / Stored | PostgreSQL triggers auto-update `balance` from `customer_account_entries`. |
| `CustomerLedgerEntry` | `customer_account_entries` | `entry_type`, `amount_cents` $\rightarrow$ `debit`, `credit`, `running_balance` | PostgreSQL triggers guarantee running balance integrity. |

### 3.4. Sales, Invoices & Allocations

| SQLite Model (`app/database/models/sales.py`) | PostgreSQL Table (`13_sales_tables.sql`) | Field-by-Field Mapping | Notes & Required Actions |
| :--- | :--- | :--- | :--- |
| `SalesInvoice.id` (Integer) | `sales.sale_id` (UUID) | `id` $\rightarrow$ `sale_id` | UUID primary key. |
| `SalesInvoice.invoice_number` | `sales.invoice_number` (TEXT) | `invoice_number` $\rightarrow$ `invoice_number` | Generated by `sale_invoice_seq`. |
| `SalesInvoice.total_amount_cents` | `sales.total_amount` | `cents / 100` $\rightarrow$ `total_amount` | Numeric decimal conversion. |
| `SalesInvoice.discount_cents` | `sales.discount_amount` | `cents / 100` $\rightarrow$ `discount_amount` | Numeric decimal conversion. |
| `SalesInvoice.net_total_cents` | `sales.net_amount` | `cents / 100` $\rightarrow$ `net_amount` | Numeric decimal conversion. |
| `SalesInvoice.paid_amount_cents` | `sales.paid_amount` | `cents / 100` $\rightarrow$ `paid_amount` | Numeric decimal conversion. |
| `InvoiceItem` | `sale_items` | `item_id`, `qty`, `unit_price`, `cogs` | Stored in `sale_items` with batch attribution. |
| `SaleBatchAllocation` | `sale_items` (embedded `batch_id`) | Handled natively inside `create_sale()` | PostgreSQL directly assigns batch and buying price per line. |

---

## 4. Authoritative PostgreSQL Stored Functions to Reuse

Instead of duplicating complex transaction logic, race-condition handling, and inventory math in Python, the application service layer must reuse the authoritative PostgreSQL stored functions:

```mermaid
flowchart TD
    UI["PySide6 UI Layer"] --> Serv["Python Business Service Layer"]
    Serv -->|SELECT receive_stock| F1["receive_stock()"]
    Serv -->|SELECT create_sale| F2["create_sale()"]
    Serv -->|SELECT adjust_stock| F3["adjust_stock()"]
    Serv -->|SELECT return_sale_item| F4["return_sale_item()"]
    Serv -->|SELECT receive_payment| F5["receive_payment()"]
    Serv -->|SELECT pay_supplier| F6["pay_supplier()"]
    
    F1 --> T1[("stock_batches")]
    F2 --> T2[("sales & sale_items")]
    F3 --> T3[("stock_adjustments")]
    F4 --> T4[("sales_returns")]
    F5 --> T5[("payments & customer_account_entries")]
    F6 --> T6[("supplier_payments & supplier_account_entries")]
```

### Stored Functions Reference:
1. **`receive_stock(p_user_id, p_type_id, p_quantity, p_buying_price, p_selling_price, p_supplier_id, p_expiry_date)`**
   - Automatically generates `batch_number` (`B-XXXXXX`).
   - Inserts into `stock_batches`.
   - Records buying and selling price changes in `price_history`.
   - Updates supplier balance if supplier is provided.
   - Automatically logs activity in `activity_log`.

2. **`create_sale(p_user_id, p_customer_id, p_items JSONB, p_discount, p_paid_amount, p_payment_method_id, p_notes, p_allow_credit_override)`**
   - Atomically checks stock availability and credit limits.
   - Depletes stock using FIFO (`pick_batches()`) or designated manual batch.
   - Generates sequential invoice number (`INV-XXXXXX`).
   - Inserts `sales` and `sale_items`.
   - Records customer debit and credit in `customer_account_entries`.
   - Records payment in `payments` if `p_paid_amount > 0`.
   - Updates customer running balance.
   - Logs action in `activity_log`.

3. **`adjust_stock(p_user_id, p_batch_id, p_new_quantity, p_reason, p_adjustment_type)`**
   - Validates user role (Owner or Manager only).
   - Validates mandatory reason.
   - Updates `current_quantity` on `stock_batches`.
   - Inserts audit record into `stock_adjustments`.
   - Logs activity in `activity_log`.

4. **`return_sale_item(p_user_id, p_sale_item_id, p_quantity, p_reason)`**
   - Restores returned quantity back to original stock batch.
   - Inserts record into `sales_returns`.
   - Creates credit entry in `customer_account_entries` to reduce customer debt.
   - Logs activity in `activity_log`.

5. **`cancel_sale(p_user_id, p_sale_id, p_reason)`**
   - Reverses all item stock deductions back into respective batches.
   - Marks invoice as cancelled with timestamp and reason.
   - Reverses customer ledger entries.
   - Enforces role permission (Manager/Owner only).

6. **`receive_payment(p_user_id, p_customer_id, p_amount, p_method_id, p_reference, p_sale_id)`**
   - Inserts into `payments`.
   - Updates `customer_account_entries` credit and reduces customer balance.

7. **`record_container_movement(p_user_id, p_customer_id, p_container_id, p_direction, p_quantity, p_ref_type, p_ref_id)`**
   - Updates `customer_containers.quantity_held` (`+` for dispatch, `-` for return).
   - Inserts audit trail into `container_movements`.

8. **`sign_in(p_username, p_pin)`**
   - Verifies username and bcrypt-hashed PIN against `app_users`.
   - Handles failed login tracking and account lockout.
   - Returns authenticated `user_id`.

---

## 5. Phase 2 Migration Execution Strategy

```mermaid
flowchart TD
    Step1["Step 2.1: PostgreSQL Connection Adapter & Config"] --> Step2["Step 2.2: SQLAlchemy Models Alignment (UUID, Numeric)"]
    Step2 --> Step3["Step 2.3: Service Layer Refactoring (Stored Functions)"]
    Step3 --> Step4["Step 2.4: Eliminate SQLite Storage & Bridges"]
    Step4 --> Step5["Step 2.5: Authentication & Session Bridge"]
    Step5 --> Step6["Step 2.6: Comprehensive Test Suite Validation"]
```

### Step 2.1: PostgreSQL Connection Adapter & Configuration
- Create `app/database/pg_connection.py` providing SQLAlchemy engine and session factory configured for PostgreSQL:
  ```python
  url = "postgresql+psycopg://postgres:postgres@localhost:5432/billing"
  ```
- Support environment overrides via `.env` file (`DATABASE_URL`).
- Remove SQLite pragmas (`PRAGMA journal_mode`, `PRAGMA foreign_keys`).

### Step 2.2: SQLAlchemy Models Alignment
- Refactor SQLAlchemy models in `app/database/models/` to map directly to the authoritative PostgreSQL tables (`app_users`, `categories`, `products`, `product_types`, `stock_batches`, `customers`, `suppliers`, `sales`, `sale_items`, `payments`, `activity_log`).
- Set primary keys to `UUID(as_uuid=True)`.
- Use `NUMERIC(12,2)` for currency fields with transparent cents properties.

### Step 2.3: Service Layer Refactoring to Call Stored Procedures
- Modify `app/services/sales_service.py` to call `SELECT create_sale(...)`.
- Modify `app/services/purchase_service.py` to call `SELECT receive_stock(...)`.
- Modify `app/services/stocktake_service.py` to call `SELECT adjust_stock(...)`.
- Modify `app/services/credit_service.py` to call `SELECT receive_payment(...)`.
- Modify `app/services/bottle_service.py` to call `SELECT record_container_movement(...)`.

### Step 2.4: Eliminate SQLite Storage & Deprecate Redundant Backends
- Remove `data/business.db` and SQLite file handlers.
- Deprecate `app/services/teammate_db_service.py` (which synced from `wholesale-billing.db`).
- Deprecate Node/Express server (`server.ts`, `src/server/db.ts`) and standalone FastAPI backend (`backend/app/main.py`), routing all PySide6 desktop calls directly to PostgreSQL via the optimized Python service layer.

### Step 2.5: User Authentication & Role Bridge
- Adapt `app/services/auth_service.py` to authenticate using `SELECT sign_in(:username, :pin)`.
- Enforce UI role restrictions based on PostgreSQL `user_role` enum values (`owner`, `manager`, `employee`).

### Step 2.6: Verification & Test Suite Execution
- Update `tests/conftest.py` to spin up a disposable PostgreSQL test database for automated test suites.
- Verify all 52 unit, integration, and UI tests execute and pass against the PostgreSQL backend.
