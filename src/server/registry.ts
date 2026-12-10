import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getColomboTimestamp } from '../shared/colomboTime.ts';
import type { StaffRole } from '../shared/types.ts';

export interface RegistryBusinessRecord {
  businessId: string;
  nameEn: string;
  nameTa: string;
  dbRelPath: string;
  createdAt: string;
  updatedAt: string;
  isArchived: boolean;
}

export interface DeviceInfoRecord {
  deviceId: string;
  deviceName: string;
  platform: string;
  createdAt: string;
  lastStartedAt: string;
}

let registryDb: DatabaseSync | null = null;
let cachedWorkspaceRoot: string | null = null;

export function resolveWorkspaceRoot(): string {
  if (cachedWorkspaceRoot) return cachedWorkspaceRoot;
  if (process.env.WBM_WORKSPACES_DIR) {
    cachedWorkspaceRoot = path.resolve(process.env.WBM_WORKSPACES_DIR);
    return cachedWorkspaceRoot;
  }
  if (process.env.DB_PATH) {
    cachedWorkspaceRoot = path.dirname(path.resolve(process.cwd(), process.env.DB_PATH));
    return cachedWorkspaceRoot;
  }
  cachedWorkspaceRoot = path.resolve(process.cwd(), 'data');
  return cachedWorkspaceRoot;
}

export function resolveLegacySingleDbPath(): string {
  if (process.env.DB_PATH) {
    return path.resolve(process.cwd(), process.env.DB_PATH);
  }
  return path.join(resolveWorkspaceRoot(), 'wholesale-billing.db');
}

export function isValidBusinessId(businessId: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(businessId || '').trim(),
  );
}

export function getBusinessDir(businessId: string): string {
  if (!isValidBusinessId(businessId)) {
    throw new Error('Invalid business identifier.');
  }
  return path.join(resolveWorkspaceRoot(), 'businesses', businessId);
}

export function getBusinessDbPath(businessId: string): string {
  return path.join(getBusinessDir(businessId), 'wholesale-billing.db');
}

function getRegistryDb(): DatabaseSync {
  if (registryDb) return registryDb;
  const root = resolveWorkspaceRoot();
  fs.mkdirSync(root, { recursive: true });
  const registryPath = path.join(root, 'device-registry.db');
  const instance = new DatabaseSync(registryPath);
  instance.exec('PRAGMA journal_mode = WAL;');
  instance.exec('PRAGMA foreign_keys = ON;');
  instance.exec('PRAGMA busy_timeout = 5000;');
  registryDb = instance;
  return instance;
}

export function initDeviceRegistry(): void {
  const rdb = getRegistryDb();
  rdb.exec(`
    CREATE TABLE IF NOT EXISTS registry_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS device_info (
      id TEXT PRIMARY KEY,
      device_name TEXT NOT NULL,
      platform TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_started_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS businesses (
      business_id TEXT PRIMARY KEY,
      name_en TEXT NOT NULL,
      name_ta TEXT NOT NULL DEFAULT '',
      db_rel_path TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      is_archived INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS user_business_mappings (
      business_id TEXT NOT NULL REFERENCES businesses(business_id) ON DELETE CASCADE,
      local_staff_id TEXT NOT NULL,
      staff_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner', 'manager', 'employee')),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (business_id, local_staff_id)
    );
  `);

  const now = getColomboTimestamp();
  const existingDevice = rdb
    .prepare(`SELECT value FROM registry_meta WHERE key = 'device_id'`)
    .get() as { value?: string } | undefined;

  let deviceId = existingDevice?.value;
  if (!deviceId) {
    deviceId = crypto.randomUUID();
    rdb.prepare(`INSERT OR REPLACE INTO registry_meta (key, value) VALUES ('device_id', ?)`).run(deviceId);
  }

  const hostName = os.hostname() || 'Windows-PC';
  const platform = `${process.platform}-${process.arch}`;
  const infoRow = rdb.prepare(`SELECT id FROM device_info WHERE id = ?`).get(deviceId) as
    | { id?: string }
    | undefined;
  if (!infoRow) {
    rdb
      .prepare(
        `INSERT INTO device_info (id, device_name, platform, created_at, last_started_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(deviceId, hostName, platform, now, now);
  } else {
    rdb
      .prepare(`UPDATE device_info SET device_name = ?, platform = ?, last_started_at = ? WHERE id = ?`)
      .run(hostName, platform, now, deviceId);
  }
}

export function getRegistryMeta(key: string): string | null {
  const rdb = getRegistryDb();
  const row = rdb.prepare(`SELECT value FROM registry_meta WHERE key = ?`).get(key) as
    | { value?: string }
    | undefined;
  return row?.value ?? null;
}

export function setRegistryMeta(key: string, value: string): void {
  const rdb = getRegistryDb();
  rdb.prepare(`INSERT OR REPLACE INTO registry_meta (key, value) VALUES (?, ?)`).run(key, value);
}

export function getDeviceId(): string {
  const existing = getRegistryMeta('device_id');
  if (existing) return existing;
  initDeviceRegistry();
  return getRegistryMeta('device_id')!;
}

export function getDeviceInfo(): DeviceInfoRecord {
  const rdb = getRegistryDb();
  const deviceId = getDeviceId();
  const row = rdb.prepare(`SELECT * FROM device_info WHERE id = ?`).get(deviceId) as Record<
    string,
    unknown
  >;
  return {
    deviceId: String(row.id),
    deviceName: String(row.device_name),
    platform: String(row.platform),
    createdAt: String(row.created_at),
    lastStartedAt: String(row.last_started_at),
  };
}

function mapBusinessRow(row: Record<string, unknown>): RegistryBusinessRecord {
  return {
    businessId: String(row.business_id),
    nameEn: String(row.name_en),
    nameTa: String(row.name_ta || ''),
    dbRelPath: String(row.db_rel_path),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    isArchived: Number(row.is_archived) === 1,
  };
}

export function listBusinesses(): RegistryBusinessRecord[] {
  const rdb = getRegistryDb();
  const rows = rdb
    .prepare(`SELECT * FROM businesses WHERE is_archived = 0 ORDER BY created_at ASC, name_en ASC`)
    .all() as Record<string, unknown>[];
  return rows.map(mapBusinessRow);
}

export function getBusinessById(businessId: string): RegistryBusinessRecord | null {
  if (!isValidBusinessId(businessId)) return null;
  const rdb = getRegistryDb();
  const row = rdb
    .prepare(`SELECT * FROM businesses WHERE business_id = ? AND is_archived = 0`)
    .get(businessId) as Record<string, unknown> | undefined;
  return row ? mapBusinessRow(row) : null;
}

export function getActiveBusinessId(): string | null {
  const activeId = getRegistryMeta('active_business_id');
  if (!activeId) return null;
  const biz = getBusinessById(activeId);
  return biz ? biz.businessId : null;
}

export function setActiveBusinessId(businessId: string): void {
  const biz = getBusinessById(businessId);
  if (!biz) {
    throw new Error(`Business ${businessId} is not registered on this device.`);
  }
  setRegistryMeta('active_business_id', businessId);
}

export function registerBusinessInRegistry(input: {
  businessId: string;
  nameEn: string;
  nameTa?: string;
  createdAt?: string;
}): RegistryBusinessRecord {
  if (!isValidBusinessId(input.businessId)) {
    throw new Error('Invalid business ID format.');
  }
  const rdb = getRegistryDb();
  const now = getColomboTimestamp();
  const createdAt = input.createdAt || now;
  const relPath = path.join('businesses', input.businessId, 'wholesale-billing.db');
  rdb
    .prepare(
      `INSERT OR REPLACE INTO businesses (business_id, name_en, name_ta, db_rel_path, created_at, updated_at, is_archived)
       VALUES (?, ?, ?, ?, ?, ?, 0)`,
    )
    .run(input.businessId, input.nameEn.trim(), (input.nameTa || '').trim(), relPath, createdAt, now);

  return getBusinessById(input.businessId)!;
}

export function updateBusinessNameInRegistry(
  businessId: string,
  nameEn: string,
  nameTa?: string,
): void {
  if (!isValidBusinessId(businessId)) return;
  const rdb = getRegistryDb();
  rdb
    .prepare(`UPDATE businesses SET name_en = ?, name_ta = ?, updated_at = ? WHERE business_id = ?`)
    .run(nameEn.trim(), (nameTa || '').trim(), getColomboTimestamp(), businessId);
}

export function syncStaffMappingsForBusiness(
  businessId: string,
  staffRows: Array<{ id: string; name: string; role: StaffRole }>,
): void {
  if (!isValidBusinessId(businessId)) return;
  const rdb = getRegistryDb();
  const now = getColomboTimestamp();
  rdb.exec('BEGIN IMMEDIATE;');
  try {
    rdb.prepare(`DELETE FROM user_business_mappings WHERE business_id = ?`).run(businessId);
    const stmt = rdb.prepare(
      `INSERT INTO user_business_mappings (business_id, local_staff_id, staff_name, role, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    for (const s of staffRows) {
      stmt.run(businessId, s.id, s.name, s.role, now);
    }
    rdb.exec('COMMIT;');
  } catch (err) {
    try {
      rdb.exec('ROLLBACK;');
    } catch {
      // ignore
    }
    throw err;
  }
}

export function listUserBusinessMappings(businessId?: string): Array<{
  businessId: string;
  localStaffId: string;
  staffName: string;
  role: StaffRole;
  updatedAt: string;
}> {
  const rdb = getRegistryDb();
  const rows = (
    businessId
      ? rdb.prepare(`SELECT * FROM user_business_mappings WHERE business_id = ?`).all(businessId)
      : rdb.prepare(`SELECT * FROM user_business_mappings`).all()
  ) as Record<string, unknown>[];
  return rows.map((r) => ({
    businessId: String(r.business_id),
    localStaffId: String(r.local_staff_id),
    staffName: String(r.staff_name),
    role: r.role as StaffRole,
    updatedAt: String(r.updated_at),
  }));
}

export function closeDeviceRegistry(): void {
  if (registryDb) {
    try {
      registryDb.close();
    } catch {
      // ignore
    }
    registryDb = null;
  }
  cachedWorkspaceRoot = null;
}
