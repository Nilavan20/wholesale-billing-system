import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getColomboBusinessDate, getColomboTimestamp } from '../shared/colomboTime.ts';
import { getDeviceId } from './registry.ts';

export type BackupKind = 'manual' | 'daily' | 'pre_migration' | 'pre_restore' | 'pre_update';

export interface BackupMetadata {
  backupId: string;
  filename: string;
  kind: BackupKind;
  businessId: string | null;
  deviceId: string;
  appVersion: string;
  schemaVersion: number;
  createdAt: string;
  sizeBytes: number;
  sha256: string;
  integrityOk: boolean;
  fkOk: boolean;
  counts: {
    staff: number;
    products: number;
    customers: number;
    invoices: number;
    payments: number;
  };
  note?: string;
}

export interface DatabaseBackupInfo {
  filename: string;
  sizeBytes: number;
  modifiedAt: string;
  kind: BackupKind | 'legacy';
  verified: boolean;
  schemaVersion?: number;
  businessId?: string | null;
  createdAt?: string;
}

export interface BackupVerificationResult {
  valid: boolean;
  error?: string;
  schemaVersion: number;
  businessId: string | null;
  deviceId: string | null;
  integrityOk: boolean;
  fkOk: boolean;
  counts: {
    staff: number;
    products: number;
    customers: number;
    invoices: number;
    payments: number;
  };
}

const REQUIRED_TABLES = [
  'app_meta',
  'schema_migrations',
  'shop_details',
  'staff',
  'products',
  'stock_batches',
  'customers',
  'invoices',
  'payments',
  'audit_log',
];

let cachedAppVersion: string | null = null;
export function getAppVersion(): string {
  if (cachedAppVersion) return cachedAppVersion;
  try {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
      if (pkg.version) {
        cachedAppVersion = pkg.version;
        return cachedAppVersion;
      }
    }
  } catch {
    // ignore
  }
  cachedAppVersion = '1.0.3';
  return cachedAppVersion;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

export function appendExternalBackupAudit(
  backupsDir: string,
  entry: {
    event: string;
    businessId: string | null;
    actorId?: string;
    actorName?: string;
    filename?: string;
    ok: boolean;
    detail?: string;
  },
): void {
  try {
    fs.mkdirSync(backupsDir, { recursive: true });
    const logPath = path.join(backupsDir, 'restore-audit.jsonl');
    const record = {
      timestamp: getColomboTimestamp(),
      deviceId: getDeviceId(),
      ...entry,
    };
    fs.appendFileSync(logPath, `${JSON.stringify(record)}\n`, 'utf8');
  } catch {
    // never block core operation if external audit log append fails
  }
}

export function verifyBackupFile(
  backupPath: string,
  options: {
    maxSupportedSchemaVersion: number;
    expectedBusinessId?: string | null;
    requireNonEmptyStaff?: boolean;
  },
): BackupVerificationResult {
  const emptyCounts = { staff: 0, products: 0, customers: 0, invoices: 0, payments: 0 };
  if (!backupPath || !fs.existsSync(backupPath)) {
    return {
      valid: false,
      error: 'Backup file does not exist.',
      schemaVersion: 0,
      businessId: null,
      deviceId: null,
      integrityOk: false,
      fkOk: false,
      counts: emptyCounts,
    };
  }
  const stat = fs.statSync(backupPath);
  if (stat.size <= 0) {
    return {
      valid: false,
      error: 'Backup file is empty (0 bytes).',
      schemaVersion: 0,
      businessId: null,
      deviceId: null,
      integrityOk: false,
      fkOk: false,
      counts: emptyCounts,
    };
  }

  let rdb: DatabaseSync | null = null;
  try {
    rdb = new DatabaseSync(backupPath, { readOnly: true });
    const integrityRow = rdb.prepare(`PRAGMA integrity_check;`).get() as
      | { integrity_check?: string }
      | undefined;
    const integrityOk = integrityRow?.integrity_check === 'ok';
    if (!integrityOk) {
      return {
        valid: false,
        error: `Backup failed SQLite integrity verification (${integrityRow?.integrity_check || 'unknown'}).`,
        schemaVersion: 0,
        businessId: null,
        deviceId: null,
        integrityOk: false,
        fkOk: false,
        counts: emptyCounts,
      };
    }

    const fkRows = rdb.prepare(`PRAGMA foreign_key_check;`).all();
    const fkOk = fkRows.length === 0;
    if (!fkOk) {
      return {
        valid: false,
        error: `Backup failed foreign key verification (${fkRows.length} violation(s)).`,
        schemaVersion: 0,
        businessId: null,
        deviceId: null,
        integrityOk: true,
        fkOk: false,
        counts: emptyCounts,
      };
    }

    const presentTables = new Set(
      (
        rdb
          .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`)
          .all() as Array<{ name: string }>
      ).map((r) => r.name),
    );
    const missing = REQUIRED_TABLES.filter((t) => !presentTables.has(t));
    if (missing.length > 0) {
      return {
        valid: false,
        error: `Backup is missing required business tables: ${missing.join(', ')}.`,
        schemaVersion: 0,
        businessId: null,
        deviceId: null,
        integrityOk: true,
        fkOk: true,
        counts: emptyCounts,
      };
    }

    const svRow = rdb.prepare(`SELECT value FROM app_meta WHERE key = 'schema_version'`).get() as
      | { value?: string }
      | undefined;
    const schemaVersion = Number(svRow?.value ?? 0);
    if (!Number.isFinite(schemaVersion) || schemaVersion < 1) {
      return {
        valid: false,
        error: 'Backup has an invalid or missing schema_version.',
        schemaVersion: 0,
        businessId: null,
        deviceId: null,
        integrityOk: true,
        fkOk: true,
        counts: emptyCounts,
      };
    }
    if (schemaVersion > options.maxSupportedSchemaVersion) {
      return {
        valid: false,
        error: `Backup schema v${schemaVersion} is newer than supported v${options.maxSupportedSchemaVersion}.`,
        schemaVersion,
        businessId: null,
        deviceId: null,
        integrityOk: true,
        fkOk: true,
        counts: emptyCounts,
      };
    }

    const bizRow = rdb.prepare(`SELECT value FROM app_meta WHERE key = 'business_id'`).get() as
      | { value?: string }
      | undefined;
    const devRow = rdb.prepare(`SELECT value FROM app_meta WHERE key = 'device_id'`).get() as
      | { value?: string }
      | undefined;
    const backupBusinessId = bizRow?.value ? String(bizRow.value) : null;
    const backupDeviceId = devRow?.value ? String(devRow.value) : null;

    if (
      options.expectedBusinessId &&
      backupBusinessId &&
      backupBusinessId !== options.expectedBusinessId
    ) {
      return {
        valid: false,
        error: `Backup belongs to a different business (${backupBusinessId}) and cannot be restored into ${options.expectedBusinessId}.`,
        schemaVersion,
        businessId: backupBusinessId,
        deviceId: backupDeviceId,
        integrityOk: true,
        fkOk: true,
        counts: emptyCounts,
      };
    }

    // Recalculate SHA-256 and compare against .meta.json sidecar if present
    const sidecar = readBackupMetadata(backupPath);
    if (sidecar) {
      const actualSha = sha256File(backupPath);
      if (sidecar.sha256 && sidecar.sha256 !== actualSha) {
        return {
          valid: false,
          error: `Backup SHA-256 mismatch against metadata sidecar (expected ${sidecar.sha256.slice(0, 12)}..., got ${actualSha.slice(0, 12)}...).`,
          schemaVersion,
          businessId: backupBusinessId,
          deviceId: backupDeviceId,
          integrityOk: true,
          fkOk: true,
          counts: emptyCounts,
        };
      }
      if (sidecar.businessId && backupBusinessId && sidecar.businessId !== backupBusinessId) {
        return {
          valid: false,
          error: `Backup metadata businessId (${sidecar.businessId}) does not match database business_id (${backupBusinessId}).`,
          schemaVersion,
          businessId: backupBusinessId,
          deviceId: backupDeviceId,
          integrityOk: true,
          fkOk: true,
          counts: emptyCounts,
        };
      }
    }

    const counts = {
      staff: Number((rdb.prepare(`SELECT COUNT(*) AS c FROM staff`).get() as { c: number }).c ?? 0),
      products: Number((rdb.prepare(`SELECT COUNT(*) AS c FROM products`).get() as { c: number }).c ?? 0),
      customers: Number((rdb.prepare(`SELECT COUNT(*) AS c FROM customers`).get() as { c: number }).c ?? 0),
      invoices: Number((rdb.prepare(`SELECT COUNT(*) AS c FROM invoices`).get() as { c: number }).c ?? 0),
      payments: Number((rdb.prepare(`SELECT COUNT(*) AS c FROM payments`).get() as { c: number }).c ?? 0),
    };

    if (options.requireNonEmptyStaff && counts.staff <= 0) {
      return {
        valid: false,
        error: 'Backup contains no staff/owner accounts (empty database).',
        schemaVersion,
        businessId: backupBusinessId,
        deviceId: backupDeviceId,
        integrityOk: true,
        fkOk: true,
        counts,
      };
    }

    return {
      valid: true,
      schemaVersion,
      businessId: backupBusinessId,
      deviceId: backupDeviceId,
      integrityOk: true,
      fkOk: true,
      counts,
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Backup verification failed.',
      schemaVersion: 0,
      businessId: null,
      deviceId: null,
      integrityOk: false,
      fkOk: false,
      counts: emptyCounts,
    };
  } finally {
    if (rdb) {
      try {
        rdb.close();
      } catch {
        // ignore
      }
    }
  }
}

export function createWalSafeVerifiedBackup(input: {
  activeDb: DatabaseSync;
  targetPath: string;
  kind: BackupKind;
  businessId: string | null;
  maxSupportedSchemaVersion: number;
  note?: string;
}): BackupMetadata {
  const resolved = path.resolve(input.targetPath);
  if (fs.existsSync(resolved)) {
    throw new Error(`Refusing to overwrite existing backup file: ${path.basename(resolved)}`);
  }
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const tmpPath = `${resolved}.tmp-${crypto.randomUUID().slice(0, 6)}`;
  if (fs.existsSync(tmpPath)) {
    fs.unlinkSync(tmpPath);
  }

  try {
    const escaped = tmpPath.replace(/'/g, "''");
    input.activeDb.exec(`VACUUM INTO '${escaped}';`);

    const check = verifyBackupFile(tmpPath, {
      maxSupportedSchemaVersion: input.maxSupportedSchemaVersion,
      expectedBusinessId: input.businessId,
      requireNonEmptyStaff: false,
    });
    if (!check.valid) {
      throw new Error(check.error || 'Backup verification failed.');
    }

    fs.renameSync(tmpPath, resolved);

    const meta: BackupMetadata = {
      backupId: `BKP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      filename: path.basename(resolved),
      kind: input.kind,
      businessId: input.businessId ?? check.businessId,
      deviceId: getDeviceId(),
      appVersion: getAppVersion(),
      schemaVersion: check.schemaVersion,
      createdAt: getColomboTimestamp(),
      sizeBytes: fs.statSync(resolved).size,
      sha256: sha256File(resolved),
      integrityOk: check.integrityOk,
      fkOk: check.fkOk,
      counts: check.counts,
      note: input.note,
    };

    const metaPath = `${resolved}.meta.json`;
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
    return meta;
  } finally {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

export function formatBackupFilename(businessId: string | null, kind: BackupKind): string {
  const shortBiz = (businessId || 'default').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'default';
  const now = new Date();
  const stamp = getColomboBusinessDate(now).replace(/-/g, '');
  const colombo = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const hh = String(colombo.getUTCHours()).padStart(2, '0');
  const mm = String(colombo.getUTCMinutes()).padStart(2, '0');
  const ss = String(colombo.getUTCSeconds()).padStart(2, '0');
  const rand = crypto.randomUUID().slice(0, 4);
  return `business-${shortBiz}-${stamp}-${hh}${mm}${ss}-${kind}-${rand}.db`;
}

export function inferBackupKind(filename: string): BackupKind | 'legacy' {
  if (filename.includes('-manual-')) return 'manual';
  if (filename.includes('-daily-') || filename.startsWith('wholesale-billing-')) return 'daily';
  if (filename.includes('-pre_migration-') || filename.startsWith('pre-migration-')) return 'pre_migration';
  if (filename.includes('-pre_restore-') || filename.startsWith('pre-restore-') || filename.startsWith('replaced-before-restore-')) return 'pre_restore';
  if (filename.includes('-pre_update-') || filename.startsWith('pre-update-')) return 'pre_update';
  return 'legacy';
}

export function readBackupMetadata(backupFilePath: string): BackupMetadata | null {
  const metaPath = `${backupFilePath}.meta.json`;
  if (!fs.existsSync(metaPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(metaPath, 'utf8')) as BackupMetadata;
  } catch {
    return null;
  }
}

export function listBusinessBackups(
  backupsDir: string,
  maxSupportedSchemaVersion: number,
  expectedBusinessId: string | null,
): DatabaseBackupInfo[] {
  if (!fs.existsSync(backupsDir)) return [];
  return fs
    .readdirSync(backupsDir)
    .filter((f) => f.endsWith('.db'))
    .map((filename) => {
      const fullPath = path.join(backupsDir, filename);
      const stat = fs.statSync(fullPath);
      const meta = readBackupMetadata(fullPath);
      let verified = Boolean(meta?.integrityOk && meta?.fkOk);
      let schemaVersion = meta?.schemaVersion;
      let businessId = meta?.businessId;
      if (!meta) {
        const quick = verifyBackupFile(fullPath, {
          maxSupportedSchemaVersion,
          expectedBusinessId,
        });
        verified = quick.valid;
        schemaVersion = quick.schemaVersion || undefined;
        businessId = quick.businessId;
      }
      return {
        filename,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        kind: meta?.kind ?? inferBackupKind(filename),
        verified,
        schemaVersion,
        businessId,
        createdAt: meta?.createdAt ?? stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

export function pruneDailyBackupsSafely(input: {
  backupsDir: string;
  activeDbFile: string;
  maxDailyBackups: number;
  maxSupportedSchemaVersion: number;
  businessId: string | null;
}): { deleted: string[]; errors: string[]; skippedReason?: string } {
  const deleted: string[] = [];
  const errors: string[] = [];

  if (!fs.existsSync(input.backupsDir)) {
    return { deleted, errors };
  }
  if (
    fs.existsSync(`${input.activeDbFile}.pending-restore`) ||
    fs.existsSync(`${input.activeDbFile}.restore.lock`)
  ) {
    return { deleted, errors, skippedReason: 'restore_in_progress' };
  }

  const allBackups = listBusinessBackups(
    input.backupsDir,
    input.maxSupportedSchemaVersion,
    input.businessId,
  );
  const verifiedTotal = allBackups.filter((b) => b.verified).length;
  const dailyBackups = allBackups.filter((b) => b.kind === 'daily');

  const keepCount = Math.max(1, input.maxDailyBackups);
  const candidates = dailyBackups.slice(keepCount);

  let remainingVerified = verifiedTotal;
  for (const cand of candidates) {
    // Never delete unverified backups automatically or the last valid backup!
    if (!cand.verified) continue;
    if (input.businessId && cand.businessId && cand.businessId !== input.businessId) continue;
    if (remainingVerified <= 1) break;

    try {
      const target = path.join(input.backupsDir, cand.filename);
      const meta = `${target}.meta.json`;
      fs.unlinkSync(target);
      if (fs.existsSync(meta)) fs.unlinkSync(meta);
      deleted.push(cand.filename);
      remainingVerified -= 1;
    } catch (err) {
      errors.push(`${cand.filename}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { deleted, errors };
}
