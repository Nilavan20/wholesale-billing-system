# Wholesale Billing System

Offline-first bottled-water wholesale billing, FIFO stock, customer credit and returnable-can tracking, in **English** and **Tamil (தமிழ்)**.

- **Front end:** React 19 + Vite (`src/`)
- **Server:** Express (`server.ts`, `src/server/`)
- **Database:** one SQLite file, `data/wholesale-billing.db`, created automatically on first start

## Key features
- **Role-based PIN security:** Owner / Manager / Cashier, lock screen, self-service PIN change in Settings.
- **Customers:** Wholesale / Retail marking, 10-digit phone lock, compulsory address, Statement CSV export.
- **Billing:** per-product discounts added up automatically (invoice shows one total discount), extra discount, keyboard shortcuts, Walk-in customer, Repeat Last Order, no negative numbers anywhere.
- **Stock:** FIFO batches, used/damaged empties, staff Setup Requests.
- **Reports & Audit:** clickable summaries with CSV export, immutable audit log.
- **Backups:** automatic nightly backup at 11:00 PM into `backups/`, plus owner Download Backup in Settings.

## Run (Windows)
Install Node.js 22.5 or newer, then:
- `start-desktop.bat` — opens the app in its own window (first run installs components; needs internet once).
- The first run also adds a Desktop icon. After that, double-click the icon; no black window appears.
- `create-desktop-shortcut.bat` — re-creates the Desktop icon if needed.
- `start-web.bat` — runs in the browser at http://localhost:3000.
- `stop-server.bat` — stops the server.

Closing the app window stops the server about 10 seconds later (when started from the icon or `start-desktop.bat`). A backup missed at 11:00 PM is taken at the next start.

## Run (any OS)
    npm install --legacy-peer-deps
    npm run dev

## Production build
    npm run build
    set NODE_ENV=production && npm start

## Backup & restore
See section 7 of `USER_MANUAL.md`. Short version: backups are in `backups/`; to restore, stop the server and copy a backup over `data/wholesale-billing.db`.

## Checks
    npx tsx scripts/verify-all-gates.ts
