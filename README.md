# Wholesale Billing System (Web)

Bottled-water wholesale billing, stock, credit and empty-can tracking. English + Tamil.

- Front end: React 19 + Vite (`src/`)
- Server: Express (`server.ts`, `src/server/`)
- Database: one SQLite file, `data/wholesale-billing.db`, created automatically on first start

## Run (Windows)
Install Node.js 22.5 or newer, then double-click `start-web.bat`.
Open http://localhost:3000

## Run (any OS)
    npm install --legacy-peer-deps
    npm run dev

First start shows the setup screen (trial shop or your own shop).

## Production build
    npm run build
    set NODE_ENV=production && npm start

## Backup
Copy the `data/` folder while the server is stopped.

## Check
    npx tsx scripts/verify-all-gates.ts
