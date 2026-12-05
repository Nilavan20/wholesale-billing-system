# Wholesale Billing System — User Manual

Bilingual (**English / தமிழ்**) guide for day-to-day shop operations.

---

## 1. Starting the App & Signing In

1. **Start:** double-click `start-desktop.bat` (opens the app in its own window) or `start-web.bat` (opens in the browser at http://localhost:3000).
   The first run of `start-desktop.bat` puts an icon on the Desktop; use that icon afterwards.
2. **First launch:**
   - **Trial Shop:** loads sample products, staff and customers so you can test safely.
   - **Your Own Shop:** enter the Owner name, shop name (English & optional Tamil), phone number and a 4–8 digit Owner PIN.
3. **Signing in:** click your staff card (**Owner**, **Manager**, **Cashier / Staff**). The PIN box is focused automatically.
   - `ArrowUp` / `ArrowDown` switch staff, `Enter` signs in, `Escape` clears, **Show/Hide** shows the digits.
   - **Trial shop only:** the *Demo PIN* buttons (Owner 1234, Mgr 2345, Staff 3456) sign you in with one click, and these three demo accounts never lock.
   - **Any other account:** 5 wrong PINs lock it for 5 minutes. The Owner can reset the PIN in **Staff**.
4. **Lock & Settings:** **Lock** in the top bar locks the screen. **Settings** (sidebar) lets every user change their own PIN and the auto-lock time.

---

## 2. Customers

- **New customer rules:**
  - Mark the customer as **Wholesale** or **Retail** (required — pick one before saving).
  - **Phone:** numbers only, exactly 10 digits starting with 0 (e.g. `0771234567`). The box will not accept letters, dashes or more than 10 digits. Phone is optional.
  - **Address is compulsory.**
- The customer type shows as a badge (blue = Wholesale, amber = Retail) in the customer list and on the customer page. You can change it with **Edit**.
- **Statement CSV:** on the **Customers** page click **Statement CSV** to export the customer's ledger for Excel.
- Customers with unpaid debt or unreturned cans cannot be archived by accident.
- **Walk-in Customer** (for quick counter sales) is always a **Retail** customer.

---

## 3. Products, Stock & Discounts (`Stock`)

- **Adding / editing a product:** enter the name, unit, selling price, buying cost and stock. Use **Discount per unit (Rs.)** to give that product an automatic discount (leave 0 for none). The discount cannot be more than the selling price.
- **Adding stock (FIFO batches):** pick a product, enter the quantity, optionally the batch buying cost, then **ADD STOCK**.
- **Updating the selling price:** edit **Selling Price / Rate (Rs.)** and click **Update Price**.
- **Returnable empties:** track **Used** and **Damaged** empties in the product panel.
- **Staff setup requests:** a cashier can click **Ask Manager to Set Up** on an unconfigured bottle slot. Pending requests appear on the Dashboard and the top of the Stock page. Click **Set Up Now**, fill in the price/cost/stock and **Save & Activate**, or **Mark Done / Dismiss**.

---

## 4. Billing (`New Bill / Sale`)

- **Shortcuts:** `F2` customer search • `Ctrl+Enter` confirm and save the bill (Step 3) • `Ctrl+L` lock.
- **Customer:** search, pick one, **New** to add a customer (with the rules above), or **Walk-in** for a quick cash sale.
- **Items:** click products to add quantity, or use the filter box. **Repeat Last Order** copies the customer's last bill.
- **Discounts:**
  - In Step 3 each item shows its discount per unit, filled from the product. You can change it for that bill.
  - You may also type an **Extra Discount (Rs.)**.
  - The invoice and receipt show **one combined discount value**.
- **Payment:** Cash, Bank Transfer or Credit (registered customers). Walk-in customers cannot buy on credit.
- **Empty cans:** enter cans returned, or tap **Match** to match the cans delivered.
- **Negative numbers are blocked** in every money and quantity box.

---

## 5. Payments (`Credit & Payments`)

- Record **Cash** or **Bank Transfer** payments against customer balances and log **Empty Cans Returned**.
- Process **Goods Returns** or reverse eligible entries; everything is recorded in the audit log.

---

## 6. Owner Administration

- **Staff & PINs:** create staff, deactivate/reactivate, reset forgotten or locked PINs.
- **Shop Details:** shop name (English & Tamil), address and phone printed on invoices.
- **Reports:** click any summary card to see the breakdown and matching invoices; **Export CSV** saves it for Excel.
- **Settings → Printer & Invoice Defaults:** default receipt size (**80mm Thermal** or **A4**) and invoice language.
- **19 L Can Circulation (Dashboard):** **Manage →** or a plant count opens the 19 L stock panel; **At Customers** shows who holds cans.

---

## 7. Backups (important)

- **Automatic:** every night at **11:00 PM (Sri Lanka time)** a copy of the database is saved in the **`backups`** folder next to `data`. File names look like `wholesale-billing_2026-12-04_23-00.db`. The newest 30 are kept.
- **Closing the app stops the server.** If the app is closed at 11:00 PM, the missed backup is made the next time you open it.
- **Download a copy:** the Owner can click **Download Backup (.db)** in **Settings** at any time. Keep copies on a USB drive or cloud folder — a backup on the same computer will not survive a failed disk.
- **Restore:** stop the server (`stop-server.bat`), copy a backup file over `data\wholesale-billing.db`, then start again.
- The `backups` and `data` folders are never uploaded to GitHub.

## Demo shop guide and first setup screen
- The demo shop shows a step-by-step guide with arrows (sign in as Owner or Manager).
- To see the Demo / Custom Shop choice again, run `show-setup-screen.bat`. Old data is moved to the `saved` folder, not deleted.
