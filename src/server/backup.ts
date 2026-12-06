import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.ts';

/**
 * Automatic database backups.
 *
 * - Saved in the separate "backups" folder (next to "data"). Override with BACKUP_DIR.
 * - Runs every night at 11:00 PM Sri Lanka time (Asia/Colombo) while the server is running.
 * - If the computer/server was off at 11:00 PM, a catch-up backup is taken the next time the server starts.
 * - Uses SQLite "VACUUM INTO", which makes a clean, consistent copy even while the shop is in use.
 * - Keeps the newest BACKUP_KEEP files (default 30) and removes older ones.
 */

const BACKUP_DIR = process.env.BACKUP_DIR
  ? path.resolve(process.cwd(), process.env.BACKUP_DIR)
  : path.resolve(process.cwd(), 'backups');
const BACKUP_HOUR_COLOMBO = 23; // 11:00 PM
const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+05:30, no daylight saving
const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP = Math.max(1, Number(process.env.BACKUP_KEEP ?? 30) || 30);
const FILE_PREFIX = 'wholesale-billing_';
const FILE_SUFFIX = '.db';

export interface BackupInfo {
  file: string;
  sizeBytes: number;
  createdAt: string;
}

let timer: NodeJS.Timeout | null = null;
let running = false;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function colomboStamp(ms: number): string {
  const d = new Date(ms + COLOMBO_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}_${pad(d.getUTCHours())}-${pad(d.getUTCMinutes())}`;
}

/** The most recent 11:00 PM (Colombo) that is already in the past, as a UTC timestamp. */
export function lastScheduledSlotMs(nowMs: number): number {
  const colomboNow = nowMs + COLOMBO_OFFSET_MS;
  let slot = Math.floor(colomboNow / DAY_MS) * DAY_MS + BACKUP_HOUR_COLOMBO * 3600000;
  if (slot > colomboNow) slot -= DAY_MS;
  return slot - COLOMBO_OFFSET_MS;
}

export function msUntilNextSlot(nowMs: number): number {
  return lastScheduledSlotMs(nowMs) + DAY_MS - nowMs;
}

export function listBackups(): BackupInfo[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith(FILE_PREFIX) && f.endsWith(FILE_SUFFIX))
    .map((f) => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      return { file: f, sizeBytes: st.size, createdAt: st.mtime.toISOString(), mtimeMs: st.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .map(({ file, sizeBytes, createdAt }) => ({ file, sizeBytes, createdAt }));
}

function pruneOldBackups(): void {
  const all = listBackups();
  for (const old of all.slice(KEEP)) {
    try {
      fs.unlinkSync(path.join(BACKUP_DIR, old.file));
    } catch {
      // ignore: file may be open in another program
    }
  }
}

export function runBackup(reason: 'scheduled' | 'catch-up' | 'manual' = 'manual'): BackupInfo {
  if (running) throw new Error('A backup is already running.');
  running = true;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const file = `${FILE_PREFIX}${colomboStamp(Date.now())}${FILE_SUFFIX}`;
    const target = path.join(BACKUP_DIR, file);
    if (fs.existsSync(target)) fs.unlinkSync(target); // same minute -> replace
    const sqlPath = target.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${sqlPath}'`);
    const size = fs.statSync(target).size;
    if (size <= 0) throw new Error('Backup file is empty.');
    pruneOldBackups();
    console.log(`[backup] ${reason} backup saved: ${target} (${Math.round(size / 1024)} KB)`);
    return { file, sizeBytes: size, createdAt: new Date().toISOString() };
  } finally {
    running = false;
  }
}

function scheduleNext(): void {
  if (timer) clearTimeout(timer);
  const delay = msUntilNextSlot(Date.now());
  // setTimeout cannot exceed ~24.8 days; our delay is at most 24h.
  timer = setTimeout(() => {
    try {
      runBackup('scheduled');
    } catch (err) {
      console.error('[backup] scheduled backup failed:', err);
    }
    scheduleNext();
  }, delay + 1000);
  timer.unref?.();
}

export function startBackupScheduler(): void {
  // Catch-up: if the 11:00 PM backup was missed (computer off), back up now.
  try {
    const slot = lastScheduledSlotMs(Date.now());
    const newest = listBackups()[0];
    const hasDb = Number((db.prepare(`SELECT COUNT(*) AS c FROM staff`).get() as { c: number }).c) > 0;
    if (hasDb && (!newest || new Date(newest.createdAt).getTime() < slot)) {
      runBackup('catch-up');
    }
  } catch (err) {
    console.error('[backup] catch-up backup failed:', err);
  }
  scheduleNext();
  console.log(`[backup] nightly backup at 11:00 PM (Sri Lanka time) -> ${BACKUP_DIR}`);
}
