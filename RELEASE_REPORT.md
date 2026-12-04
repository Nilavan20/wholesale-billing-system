# Water Business Manager — Release & Verification Report

**Version:** `1.0.0`  
**Branch:** `nithilaa`  
**Date:** `2026-12-05`

---

## 1. Summary of Improvements

### UI/UX & Performance
- **Auto-Focused Role Login & Lock Screen ([Login.tsx](src/pages/Login.tsx), [App.tsx](src/App.tsx)):** Clicking any staff role card immediately focuses the PIN input with a clear `#0284C7` focus ring; supports `ArrowUp`/`ArrowDown` role switching, `Escape` clear, and `Show/Hide` toggle. Fixed background `<select>` keystroke leak on `PinLockOverlay`.
- **Responsive Grids & Stock Layout ([Stock.tsx](src/pages/Stock.tsx), [index.css](src/index.css), [AdminPages.tsx](src/pages/AdminPages.tsx), [Payments.tsx](src/pages/Payments.tsx)):** Replaced unconstrained `1fr` grid tracks with `minmax(0, 1fr)` and added `min-width: 0` on `.large-cash-box` so inputs and **Update Price** buttons never clip or overflow on desktop screens.
- **Redesigned Setup & Request Cards ([AddProductModal.tsx](src/components/modals/AddProductModal.tsx), [Stock.tsx](src/pages/Stock.tsx), [Home.tsx](src/pages/Home.tsx)):** Clean white executive cards, `#0284C7` accents, and full English/Tamil parity.
- **Route-Based Code Splitting ([App.tsx](src/App.tsx)):** Lazy-loaded all main pages with `React.lazy` + `Suspense`, reducing the main entry bundle from `952.24 kB` to `291.73 kB` (`89.87 kB` gzip).

### Billing, Customers, 19 L Cans & Reports
- **Billing Keyboard Shortcuts ([Sale.tsx](src/pages/Sale.tsx)):** Added `F2` (jump to customer search) alongside `Ctrl+Enter` (confirm bill) and `Ctrl+L` (terminal lock), plus existing Walk-in Customer, Repeat Last Order, draft auto-save, and idempotency duplicate-invoice prevention.
- **Customer Statement CSV Export ([Customers.tsx](src/pages/Customers.tsx)):** Added one-click **Statement CSV** export on customer profiles alongside WhatsApp balance reminders, held 19 L can tracking, and clickable invoice details.
- **19 L Can Circulation Links ([Home.tsx](src/pages/Home.tsx)):** Wired **Manage →**, **Full at Plant**, **Empty at Plant**, and **Damaged** directly to the 19 L product on the Stock page, and **At Customers** to the Customers ledger.
- **Interactive Report Breakdowns & CSV Export ([Reports.tsx](src/pages/Reports.tsx), [Metric.tsx](src/components/Metric.tsx)):** Made all 6 KPI cards clickable to inspect period breakdowns and matching invoices, plus added **Export CSV** (UTF-8 BOM for Tamil/English Excel compatibility).

### Customization, Reliability & Packaging
- **Printer & Invoice Defaults ([AdminPages.tsx](src/pages/AdminPages.tsx), [PrintInvoiceModal.tsx](src/components/modals/PrintInvoiceModal.tsx)):** Configurable default receipt format (`80mm Thermal POS` / `A4 Full Invoice`) and default invoice language in **Settings**.
- **Automated Daily Backups & Owner Download ([db.ts](src/server/db.ts), [routes.ts](src/server/routes.ts), [server-entry.ts](electron/server-entry.ts)):** WAL-safe `VACUUM INTO` daily auto-backups (retaining 7 days) on desktop startup + Owner-only `GET /api/admin/backup` download button in **Settings**.
- **Windows Installer & Portable Distribution ([package.json](package.json)):** Configured `electron-builder` NSIS installer (`allowToChangeInstallationDirectory`, Desktop & Start Menu shortcuts, uninstaller, and `userData` DB preservation across updates/uninstalls) plus portable executable and source/portable ZIPs.

---

## 2. Verification Results (Executed After Final Code Edits)

- **TypeScript Check (`npm run lint` / `tsc --noEmit`):** **PASSED** (`0` errors)
- **Desktop Production Build (`npm run build:desktop`):** **PASSED** (`vite build` in `598ms`; `dist-server/server.mjs` `162.5kb` in `11ms`)
- **Regression & Business Logic Verification (`npx tsx scripts/verify-all-gates.ts`):** **ALL 14 / 14 GATES PASSED:**
  1. Fresh install reports `initialized=false` and zero default staff
  2. Disposable Trial bootstrap creates Owner/Manager/Employee and Phase 1A fixtures
  3. Owner, Manager, and Employee sign in via salted PINs
  4. 5 wrong PIN attempts trigger `423` DB lockout; Owner reset clears lockout & revokes active session
  5. Employee API responses strictly omit `buying_price`, batch costs, and profit
  6. Phase 1A: 20L Can never binds to 19L starter slot (resolver + server guard)
  7. Phase 1A: Updating default buying cost never rewrites past batches
  8. Phase 1B: Rs. 1,700 bill + Rs. 2,000 Cash + Rs. 500 prior debt (`applyToOldDebt=true`) + Idempotent Replay
  9. Phase 1B: Bank Transfer exceeding invoice total + prior debt is strictly blocked (`400`)
  10. Phase 2: Returning 2 used + 1 damaged empties updates empties counts & never increments sellable stock
  11. Phase 2: Archiving customer with debt or held cans is strictly blocked (`400`)
  12. Phase 2: Payments accept Cash/Bank only, one-time reversal enforced, paid invoice cancel blocked
  13. Phase 2: Proportional discounted goods return credits customer account without over-crediting
  14. Phase 3: Signed unclamped negative gross profit + immutable `audit_log` SQLite triggers
