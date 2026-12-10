import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getColomboTimestamp } from '../shared/colomboTime.ts';
import { appendExternalBackupAudit, verifyBackupFile } from './backupManager.ts';

export type RestoreJournalState =
  | 'PREPARED'
  | 'SAFETY_BACKUP_CREATED'
  | 'STAGED_DATABASE_VERIFIED'
  | 'ACTIVE_DATABASE_MOVED'
  | 'STAGED_DATABASE_INSTALLED'
  | 'DATABASE_REOPENED'
  | 'RESTORE_COMPLETED'
  | 'RESTORE_ROLLED_BACK'
  | 'RESTORE_FAILED';

export interface RestoreJournalRecord {
  restoreOpId: string;
  businessId: string;
  deviceId: string;
  originalDbPath: string;
  stagedDbPath: string;
  rollbackDbPath: string;
  safetyBackupPath: string;
  selectedBackupFilename: string;
  selectedBackupId: string | null;
  selectedBackupSha256: string | null;
  state: RestoreJournalState;
  createdAt: string;
  updatedAt: string;
  lastError: string | null;
}

const VALID_JOURNAL_STATES = new Set<RestoreJournalState>([
  'PREPARED',
  'SAFETY_BACKUP_CREATED',
  'STAGED_DATABASE_VERIFIED',
  'ACTIVE_DATABASE_MOVED',
  'STAGED_DATABASE_INSTALLED',
  'DATABASE_REOPENED',
  'RESTORE_COMPLETED',
  'RESTORE_ROLLED_BACK',
  'RESTORE_FAILED',
]);

export function getRestoreJournalPath(dbPath: string): string {
  return path.join(path.dirname(dbPath), 'backups', 'restore-journal.json');
}

export function writeRestoreJournalAtomically(
  journalPath: string,
  record: RestoreJournalRecord,
): void {
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  const tmpPath = `${journalPath}.tmp-${crypto.randomUUID().slice(0, 6)}`;
  const payload = JSON.stringify(record, null, 2);
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, journalPath);
}

export function readAndValidateRestoreJournal(
  journalPath: string,
  expectedBusinessId: string,
): { exists: boolean; valid: boolean; record?: RestoreJournalRecord; error?: string } {
  if (!fs.existsSync(journalPath)) {
    return { exists: false, valid: true };
  }
  try {
    const raw = fs.readFileSync(journalPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<RestoreJournalRecord>;
    if (
      !parsed ||
      typeof parsed.restoreOpId !== 'string' ||
      typeof parsed.businessId !== 'string' ||
      typeof parsed.deviceId !== 'string' ||
      typeof parsed.originalDbPath !== 'string' ||
      typeof parsed.stagedDbPath !== 'string' ||
      typeof parsed.rollbackDbPath !== 'string' ||
      typeof parsed.selectedBackupFilename !== 'string' ||
      !VALID_JOURNAL_STATES.has(parsed.state as RestoreJournalState)
    ) {
      return { exists: true, valid: false, error: 'Restore journal is missing required fields or has invalid state.' };
    }
    if (parsed.businessId !== expectedBusinessId) {
      return {
        exists: true,
        valid: false,
        error: `Restore journal belongs to business ${parsed.businessId}, not active business ${expectedBusinessId}.`,
      };
    }
    return { exists: true, valid: true, record: parsed as RestoreJournalRecord };
  } catch (err) {
    return {
      exists: true,
      valid: false,
      error: `Restore journal is malformed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export interface StartupRecoveryResult {
  recovered: boolean;
  action:
    | 'none'
    | 'cancelled_incomplete'
    | 'rolled_back'
    | 'completed_restore';
  journalState?: RestoreJournalState;
}

/**
 * Deterministic, idempotent startup crash recovery executed BEFORE opening SQLite on `dbPath`.
 * Handles Scenarios A-F without guessing or silently creating an empty database.
 */
export function recoverInterruptedRestoreOnStartup(
  dbPath: string,
  businessId: string,
  maxSupportedSchemaVersion: number,
  checkpointHook?: (stage: string) => void,
): StartupRecoveryResult {
  const backupsDir = path.join(path.dirname(dbPath), 'backups');
  const journalPath = getRestoreJournalPath(dbPath);
  const stagedPath = `${dbPath}.staging-restore`;
  const rollbackPath = `${dbPath}.rollback-backup`;
  const lockPath = `${dbPath}.restore.lock`;

  const hasRollback = fs.existsSync(rollbackPath);
  const hasStaged = fs.existsSync(stagedPath);
  const journalRead = readAndValidateRestoreJournal(journalPath, businessId);

  // Scenario F: Journal malformed, wrong-business, or missing while rollback file exists
  if (journalRead.exists && !journalRead.valid) {
    appendExternalBackupAudit(backupsDir, {
      event: 'STARTUP_RECOVERY_REQUIRED',
      businessId,
      ok: false,
      detail: journalRead.error,
    });
    throw new Error(
      `ERR_RESTORE_RECOVERY_REQUIRED: ${journalRead.error} Available files in ${path.dirname(dbPath)} and ${backupsDir} have been preserved.`,
    );
  }

  if (!journalRead.exists) {
    if (hasRollback) {
      const msg =
        'Found an orphaned rollback database (.rollback-backup) without a valid restore-journal.json. Manual inspection required.';
      appendExternalBackupAudit(backupsDir, {
        event: 'STARTUP_RECOVERY_REQUIRED',
        businessId,
        ok: false,
        detail: msg,
      });
      throw new Error(`ERR_RESTORE_RECOVERY_REQUIRED: ${msg}`);
    }
    if (hasStaged) {
      try {
        fs.unlinkSync(stagedPath);
      } catch {
        // ignore
      }
    }
    if (fs.existsSync(lockPath)) {
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // ignore
      }
    }
    return { recovered: false, action: 'none' };
  }

  const journal = journalRead.record!;
  if (
    journal.state === 'RESTORE_COMPLETED' ||
    journal.state === 'RESTORE_ROLLED_BACK' ||
    journal.state === 'RESTORE_FAILED'
  ) {
    if (fs.existsSync(lockPath)) {
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // ignore
      }
    }
    return { recovered: false, action: 'none', journalState: journal.state };
  }

  const verifyOpts = {
    maxSupportedSchemaVersion,
    expectedBusinessId: businessId,
    requireNonEmptyStaff: true,
  };

  checkpointHook?.('BEFORE_STARTUP_RECOVERY_ACTION');

  // Scenario A: PREPARED / SAFETY_BACKUP_CREATED / STAGED_DATABASE_VERIFIED -> active DB untouched
  if (
    journal.state === 'PREPARED' ||
    journal.state === 'SAFETY_BACKUP_CREATED' ||
    journal.state === 'STAGED_DATABASE_VERIFIED'
  ) {
    const activeCheck = verifyBackupFile(dbPath, verifyOpts);
    if (!activeCheck.valid) {
      appendExternalBackupAudit(backupsDir, {
        event: 'STARTUP_RECOVERY_REQUIRED',
        businessId,
        filename: journal.selectedBackupFilename,
        ok: false,
        detail: `Original active DB invalid during Scenario A recovery: ${activeCheck.error}`,
      });
      throw new Error(
        `ERR_RESTORE_RECOVERY_REQUIRED: Original database failed verification (${activeCheck.error}). All backups remain preserved in ${backupsDir}.`,
      );
    }
    if (hasStaged) {
      try {
        fs.unlinkSync(stagedPath);
      } catch {
        // ignore
      }
    }
    if (fs.existsSync(lockPath)) {
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // ignore
      }
    }
    const updated: RestoreJournalRecord = {
      ...journal,
      state: 'RESTORE_ROLLED_BACK',
      updatedAt: getColomboTimestamp(),
      lastError: `Startup recovery cancelled incomplete restore from state ${journal.state}`,
    };
    writeRestoreJournalAtomically(journalPath, updated);
    appendExternalBackupAudit(backupsDir, {
      event: 'STARTUP_RECOVERY_CANCELLED_INCOMPLETE',
      businessId,
      filename: journal.selectedBackupFilename,
      ok: true,
      detail: `Preserved original DB from state ${journal.state}`,
    });
    return { recovered: true, action: 'cancelled_incomplete', journalState: 'RESTORE_ROLLED_BACK' };
  }

  // Scenario B: ACTIVE_DATABASE_MOVED -> restore rollback DB, preserve staged DB for investigation
  if (journal.state === 'ACTIVE_DATABASE_MOVED') {
    const rollbackCheck = verifyBackupFile(rollbackPath, verifyOpts);
    if (!rollbackCheck.valid) {
      appendExternalBackupAudit(backupsDir, {
        event: 'STARTUP_RECOVERY_REQUIRED',
        businessId,
        filename: journal.selectedBackupFilename,
        ok: false,
        detail: `Rollback DB invalid during Scenario B recovery: ${rollbackCheck.error}`,
      });
      throw new Error(
        `ERR_RESTORE_RECOVERY_REQUIRED: Neither active nor rollback database is valid (${rollbackCheck.error}). Preserving all files in ${path.dirname(dbPath)}.`,
      );
    }

    if (hasStaged) {
      const preservedStaged = path.join(
        backupsDir,
        `interrupted-staged-${Date.now()}.db`,
      );
      fs.renameSync(stagedPath, preservedStaged);
    }

    for (const suffix of ['', '-wal', '-shm']) {
      const s = `${dbPath}${suffix}`;
      if (fs.existsSync(s)) fs.unlinkSync(s);
    }
    fs.renameSync(rollbackPath, dbPath);

    if (fs.existsSync(lockPath)) {
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // ignore
      }
    }
    const updated: RestoreJournalRecord = {
      ...journal,
      state: 'RESTORE_ROLLED_BACK',
      updatedAt: getColomboTimestamp(),
      lastError: 'Startup recovery restored rollback database after crash in ACTIVE_DATABASE_MOVED',
    };
    writeRestoreJournalAtomically(journalPath, updated);
    appendExternalBackupAudit(backupsDir, {
      event: 'STARTUP_RECOVERY_ROLLED_BACK',
      businessId,
      filename: journal.selectedBackupFilename,
      ok: true,
      detail: 'Restored original database from .rollback-backup after interrupted restore',
    });
    return { recovered: true, action: 'rolled_back', journalState: 'RESTORE_ROLLED_BACK' };
  }

  // Scenario C & D: STAGED_DATABASE_INSTALLED / DATABASE_REOPENED -> verify installed DB, else recover rollback
  const activeCheck = verifyBackupFile(dbPath, verifyOpts);
  if (activeCheck.valid) {
    if (hasRollback) {
      try {
        fs.unlinkSync(rollbackPath);
      } catch {
        // ignore
      }
    }
    if (fs.existsSync(lockPath)) {
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // ignore
      }
    }
    const updated: RestoreJournalRecord = {
      ...journal,
      state: 'RESTORE_COMPLETED',
      updatedAt: getColomboTimestamp(),
      lastError: null,
    };
    writeRestoreJournalAtomically(journalPath, updated);
    appendExternalBackupAudit(backupsDir, {
      event: 'STARTUP_RECOVERY_COMPLETED_RESTORE',
      businessId,
      filename: journal.selectedBackupFilename,
      ok: true,
      detail: `Verified and finalized interrupted restore from state ${journal.state}`,
    });
    return { recovered: true, action: 'completed_restore', journalState: 'RESTORE_COMPLETED' };
  }

  // Installed staged DB was invalid; fall back to rollback DB if valid (Scenario E if neither valid)
  const rollbackCheck = verifyBackupFile(rollbackPath, verifyOpts);
  if (!rollbackCheck.valid) {
    appendExternalBackupAudit(backupsDir, {
      event: 'STARTUP_RECOVERY_REQUIRED',
      businessId,
      filename: journal.selectedBackupFilename,
      ok: false,
      detail: `Both active (${activeCheck.error}) and rollback (${rollbackCheck.error}) are invalid.`,
    });
    throw new Error(
      `ERR_RESTORE_RECOVERY_REQUIRED: Neither installed nor rollback database is valid. All files preserved in ${path.dirname(dbPath)} and ${backupsDir}.`,
    );
  }

  for (const suffix of ['', '-wal', '-shm']) {
    const s = `${dbPath}${suffix}`;
    if (fs.existsSync(s)) fs.unlinkSync(s);
  }
  fs.renameSync(rollbackPath, dbPath);
  if (fs.existsSync(lockPath)) {
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // ignore
    }
  }
  const updated: RestoreJournalRecord = {
    ...journal,
    state: 'RESTORE_ROLLED_BACK',
    updatedAt: getColomboTimestamp(),
    lastError: `Installed staged DB invalid (${activeCheck.error}); recovered rollback DB`,
  };
  writeRestoreJournalAtomically(journalPath, updated);
  appendExternalBackupAudit(backupsDir, {
    event: 'STARTUP_RECOVERY_ROLLED_BACK',
    businessId,
    filename: journal.selectedBackupFilename,
    ok: true,
    detail: `Recovered rollback DB because installed DB failed verification (${activeCheck.error})`,
  });
  return { recovered: true, action: 'rolled_back', journalState: 'RESTORE_ROLLED_BACK' };
}
