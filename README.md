# Wholesale Billing System (Desktop & Web)

Bottled-water wholesale billing, stock, credit and empty-can tracking. English + Tamil.

- Desktop shell: Electron (`electron/main.cjs`) — launches the app in a standalone native Windows desktop window
- Front end: React 19 + Vite (`src/`)
- Server: Express (`server.ts`, `electron/server-entry.ts`, `src/server/`)
- Database: one SQLite file, `data/wholesale-billing.db`, created automatically on first start

## Run as Desktop App (Windows)
Install Node.js 22.5 or newer, then double-click `start-desktop.bat` (or run `npm run desktop`).

## Run in Browser (Windows)
Double-click `start-web.bat` and open http://localhost:3000

## Run (any OS)
    npm install --legacy-peer-deps
    npm run desktop      # Launch standalone Desktop App
    npm run dev          # Or launch web server at http://localhost:3000

First start shows the setup screen (trial shop or your own shop).

## Production build
    npm run build
    set NODE_ENV=production && npm start

## Backup
Copy the `data/` folder while the server is stopped.

## Check
    npx tsx scripts/verify-all-gates.ts
