# Water Business Manager — User Manual

Bilingual (**English / தமிழ்**) guide for day-to-day shop operations.

---

## 1. First-Time Setup & Signing In

1. **First Launch:**
   - **Trial Shop:** Loads sample products, staff, and customers so you can test everything safely.
   - **Your Own Shop:** Enter the Owner name, Shop name (English & optional Tamil), phone number, and a 4–8 digit Owner PIN.
2. **Signing In:**
   - Click your staff role card (**Owner**, **Manager**, or **Cashier / Staff**) — the PIN box automatically focuses so you can type immediately.
   - Use `ArrowUp` / `ArrowDown` to switch roles, `Enter` to sign in, `Escape` to clear, or **Show/Hide** to check your digits.
3. **Screen Lock & Settings:**
   - Click the **Lock** button in the top bar (or wait for the idle timer) to lock the screen without losing your current screen.
   - Open **Settings** from the sidebar to change your own PIN or adjust the auto-lock timeout.

---

## 2. Cashier / Billing (`Sale`)

- **Keyboard Shortcuts:**
  - Press `F2` anytime on the Billing screen to jump to customer search.
  - Press `Ctrl+Enter` on Step 3 to confirm and save the bill immediately.
  - Press `Ctrl+L` anytime to lock the terminal.
- **Walk-in Customers:** Click **Walk-in Customer** to bill cash/bank sales immediately without creating a customer profile.
- **Regular Customers:** Search or select a customer, or click **+ New Customer** to register one.
- **Quick Order Actions:**
  - Click products to add/adjust quantities, or use **Repeat Last Order** for regular customers.
  - Choose **Cash**, **Bank Transfer**, or **Credit** (for registered customers).
  - Optionally apply payment toward prior debt when enabled.
- **Unconfigured Bottle Types:**
  - Starter bottle slots that haven't been priced yet show **Ask Manager to Set Up** — click it to send a **Setup Request** straight to the Manager/Owner Dashboard and Stock page.

---

## 3. Manager & Owner — Stock & Product Setup (`Stock`)

- **Handling Staff Setup Requests:**
  - Pending requests appear on the **Dashboard** (**Staff Setup Requests**) and at the top of the **Stock** page.
  - Click **Set Up Now** to open the **Product Setup** dialog, enter the selling price, buying cost, and opening stock, and click **Save & Activate**.
  - You can also click **Mark Done** or **Dismiss (`✕`)** once handled.
- **Adding Stock (FIFO Batches):**
  - Select a product on the left, enter **Add Stock Quantity**, optionally override **This Batch Buying Cost**, and click **+ ADD STOCK**.
- **Updating Selling Price:**
  - Edit **Selling Price / Rate (Rs.)** and click **Update Price** (or press `Enter`).
- **Returnable Empties:**
  - For returnable cans, track **Used Empties** and **Damaged Empties** directly in the shop panel (non-sellable physical counts).

---

## 4. Payments & Customers (`Payments`, `Customers`)

- Record **Cash** or **Bank Transfer** payments against customer balances and log **Empty Cans Returned**.
- Process **Goods Returns** or reverse/void eligible entries with full audit trail tracking.
- Customers with unpaid debt or unreturned cans are protected from accidental archiving.

---

## 5. Owner Administration (`Staff`, `Shop Details`, `Reports`, `Audit Log`)

- **Staff & PINs:** Create staff accounts, deactivate/reactivate staff, or reset forgotten/locked PINs.
- **Shop Details:** Update shop name (English & Tamil), address, and phone shown on printed invoices.
- **Reports:** Review sales, collections, credit balances, and gross profit.
- **Printer & Invoice Defaults:** In **Settings**, choose your default receipt paper size (**80mm Thermal POS** or **A4 Full Invoice**) and default invoice language (**Follow App Language**, **English**, or **Tamil**).
- **Database Backup:** Owners can click **Download Backup (.db)** in **Settings** anytime. The desktop app also saves automatic daily backups in `data/backups/` (or `%APPDATA%\Water Business Manager\backups\` in the installed Windows app), keeping the latest 7 daily copies.
- **Customer Statement CSV:** On the **Customers** page, click **Statement CSV** to export a customer's running ledger for Excel.
- **19 L Can Circulation:** Click **Manage →** or any plant count on the Dashboard **19 L Can Circulation** card to jump straight to the 19 L stock & empties panel, or click **At Customers** to view customer-wise held cans.
