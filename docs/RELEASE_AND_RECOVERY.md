# Release, Update, & Recovery Guide — Water Business Manager

## 1. Architecture Overview
- **Packaging:** Electron `45.6.1` + `electron-builder` `26.18.0` (`nsis` primary auto-update target).
- **Updater:** `electron-updater` `6.8.12` using GitHub Releases (`Nilavan20/wholesale-billing-system`) with `.blockmap` differential downloads and SHA-512 verification.
- **Channels:**
  - `stable` (default): tracks `latest.yml` (`allowPrerelease = false`).
  - `beta`: tracks `beta.yml` (`allowPrerelease = true`), opt-in from **Settings → Software Updates & Version**.
- **Data Safety:** SQLite lives in `%APPDATA%\Water Business Manager\wholesale-billing.db` (outside the install folder).

---

## 2. Optional Ed25519 Manifest Signing Setup
`electron-builder` v26 / `electron-updater` 6.8.12 does not include built-in Ed25519 manifest signing, so this repo provides detached `.yml.sig` signing:

1. Generate a keypair locally:
   ```powershell
   node scripts/generate-updater-keys.mjs
   ```
2. Paste the printed **PUBLIC** key into `electron/updater-public-key.cjs` (`PUBLIC_KEY_PEM`).
3. Add the **PRIVATE** key to GitHub Actions Secrets as `ED25519_PRIVATE_KEY` (**never** commit the private key).
4. Once `PUBLIC_KEY_PEM` is set, the app verifies `<channel>.yml.sig` with Ed25519 before running `autoUpdater.checkForUpdates()`.

---

## 3. Building & Testing Locally
```powershell
npm run lint                       # TypeScript check
npx tsx scripts/verify-all-gates.ts # 14 backend & accounting gates
npm run test:updater               # Updater, Ed25519, channel & restore tests
npm run build:desktop              # Build React UI + embedded Express server
npx electron-builder --win nsis --publish never
```

---

## 4. Publishing a Release (GitHub Actions)
Ensure `package.json` `"version"` matches the Git tag:

- **Stable Release (e.g. `1.0.1`):**
  ```powershell
  git tag v1.0.1
  git push origin v1.0.1
  ```
- **Beta Pre-release (e.g. `1.0.2-beta.1`):**
  ```powershell
  git tag v1.0.2-beta.1
  git push origin v1.0.2-beta.1
  ```
  Tags containing `-beta.` automatically set `EP_PRE_RELEASE=true` so beta releases never overwrite `latest.yml` for stable customers.

---

## 5. Recovery & Rollback

### A. SQLite Database Restoration (Data Recovery)
- **Automatic Backups:** Daily backups (`wholesale-billing-YYYY-MM-DD.db`, 7-day retention), pre-migration backups (`pre-migration-*.db`), and pre-update backups (`pre-update-*.db`) are stored in `%APPDATA%\Water Business Manager\backups\`.
- **In-App Restore (Owner Only):**
  1. Open **Settings → Database Backup → Restore from Local Backup**.
  2. Select a backup and click **Verify & Restore Selected Backup**.
  3. The app verifies `PRAGMA integrity_check`, saves a `pre-restore-*.db` safety snapshot, stages `.pending-restore`, and restarts to swap the database atomically before `node:sqlite` opens it.

### B. Application Binary Rollback
- Database backups do **not** roll back the application binary.
- To roll back a faulty app version:
  1. Download the previous `Water Business Manager Setup <prev>.exe` from GitHub Releases.
  2. Run it to reinstall the previous version.
  3. Your `%APPDATA%\Water Business Manager\wholesale-billing.db` and backups remain untouched.
