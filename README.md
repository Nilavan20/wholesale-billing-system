# Wholesale Billing System (Desktop & Web)

Offline-first bottled-water wholesale billing, FIFO inventory, customer credit, and returnable empty-can tracking system with full **English** and **Tamil (தமிழ்)** support.

- **Desktop Shell:** Electron (`electron/main.cjs`) — standalone native Windows desktop application
- **Frontend:** React 19 + Vite + Tailwind CSS v4 (`src/`)
- **Server:** Express (`server.ts`, `electron/server-entry.ts`, `src/server/`)
- **Database:** Local SQLite (`data/wholesale-billing.db`), created automatically on first start

---

## Key Features

- **Role-Based PIN Security & Lock Screen:** Separate **Owner**, **Manager**, and **Cashier / Staff** accounts with salted PINs, automatic brute-force lockout protection, configurable auto-lock timeout, and self-service PIN change in **Settings**.
- **Fast Billing (`Sale`):** One-click **Walk-in Customer** billing, regular customer credit/cash/bank billing, **Repeat Last Order**, automatic change calculation, printable A4/receipt invoices, and cashier **Setup Requests** for unconfigured bottle types.
- **FIFO Stock & Empty-Can Management (`Stock`):** Batch-wise FIFO inventory tracking, per-batch buying cost overrides, instant selling-price updates, damaged/adjustment logging, **Used / Damaged** physical empty-can counts, and **Pending Staff Setup Requests** review.
- **Payments & Customer Ledger (`Payments`, `Customers`):** Record cash/bank collections, empty-can returns, invoice reversals, and proportional goods returns with customer balance and held-can safeguards.
- **Executive Dashboard, Reports & Audit (`Home`, `Reports`, `Audit Log`):** Daily/period sales, collections, gross profit, low-stock alerts, pending setup requests, and immutable SQLite audit logs.

---

## Quick Start

### Run as Desktop App (Windows)
Install **Node.js 22.5+** and double-click `start-desktop.bat`, or run:
```bash
npm run desktop
```
If the desktop bundle is already built and you just want to launch Electron immediately:
```bash
npm run desktop:fast
```

### Run in Browser (Windows)
Double-click `start-web.bat` and open `http://localhost:3000`.

### Run from Source (Any OS)
```bash
npm install --legacy-peer-deps
npm run desktop      # Build and launch standalone Desktop App
npm run dev          # Or launch Express + Vite server at http://localhost:3000
```

First launch shows the setup screen where you can start a **Disposable Trial Shop** or initialize **Your Own Shop**.

---

## Build, Lint & Verification

```bash
npm run lint                       # TypeScript check (tsc --noEmit)
npm run build                      # Production Vite client build (dist/)
npm run build:desktop              # Client + bundled Electron server (dist-server/server.mjs)
npx tsx scripts/verify-all-gates.ts # Run all 14 backend & security verification gates
```

## Backup

Stop the app/server and copy the `data/` folder (contains `wholesale-billing.db`).

## User Guide

See [USER_MANUAL.md](./USER_MANUAL.md) for day-to-day instructions for Cashiers, Managers, and Owners.
