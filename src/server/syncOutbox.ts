import crypto from 'node:crypto';
import { getColomboTimestamp } from '../shared/colomboTime.ts';
import {
  db,
  getActiveBusinessIdSafe,
  hasActiveBusiness,
  hashPayload,
  isTutorialActive,
} from './db.ts';
import { getDeviceId } from './registry.ts';

export type SyncOutboxStatus = 'pending' | 'processing' | 'acked' | 'conflict' | 'failed';

export type SyncConflictType =
  | 'concurrent_product_edit'
  | 'concurrent_customer_edit'
  | 'offline_stock_oversell'
  | 'duplicate_or_invalid_op'
  | 'permission_change'
  | 'access_revoked';

export interface SyncOutboxRecord {
  opId: string;
  seq: number;
  businessId: string;
  deviceId: string;
  operationType: string;
  entityType: string;
  entityId: string;
  payloadJson: string;
  payloadHash: string;
  createdAt: string;
  attemptCount: number;
  status: SyncOutboxStatus;
  lastError: string | null;
  nextRetryAtMs: number | null;
  processedAt: string | null;
}

export interface SyncConflictRecord {
  conflictId: string;
  opId: string;
  businessId: string;
  entityType: string;
  entityId: string;
  conflictType: SyncConflictType;
  localData: string;
  serverData: string | null;
  resolutionStatus: 'open' | 'resolved_local' | 'resolved_server' | 'dismissed';
  createdAt: string;
  resolvedAt: string | null;
}

export interface LocalSyncStatusSummary {
  businessId: string | null;
  deviceId: string;
  syncStatus: string;
  cloudAvailable: false;
  lastPulledCursor: string;
  lastSuccessfulSyncAt: string | null;
  pendingCount: number;
  processingCount: number;
  failedCount: number;
  conflictCount: number;
  totalOutboxCount: number;
}

const SENSITIVE_KEYS = new Set([
  'pin',
  'pin_salt',
  'pin_hash',
  'pinsalt',
  'pinhash',
  'currentpin',
  'newpin',
  'password',
  'password_hash',
  'token',
  'token_hash',
  'tokenhash',
  'access_token',
  'secret',
]);

export function sanitizeSyncPayload(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeSyncPayload(item));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) continue;
      out[k] = sanitizeSyncPayload(v);
    }
    return out;
  }
  return value;
}

function mapOutboxRow(row: Record<string, unknown>): SyncOutboxRecord {
  return {
    opId: String(row.op_id),
    seq: Number(row.seq),
    businessId: String(row.business_id),
    deviceId: String(row.device_id),
    operationType: String(row.operation_type),
    entityType: String(row.entity_type),
    entityId: String(row.entity_id),
    payloadJson: String(row.payload_json),
    payloadHash: String(row.payload_hash),
    createdAt: String(row.created_at),
    attemptCount: Number(row.attempt_count ?? 0),
    status: row.status as SyncOutboxStatus,
    lastError: row.last_error ? String(row.last_error) : null,
    nextRetryAtMs:
      typeof row.next_retry_at_ms === 'number' ? row.next_retry_at_ms : null,
    processedAt: row.processed_at ? String(row.processed_at) : null,
  };
}

/**
 * Enqueues a domain operation into `sync_outbox` inside the caller's active SQLite transaction.
 * Automatically skips when tutorial mode is active so training data never pollutes the outbox.
 */
export function enqueueOutboxEvent(input: {
  operationType: string;
  entityType: string;
  entityId: string;
  payload: unknown;
  operationId?: string | null;
}): { enqueued: boolean; opId: string | null; deduplicated?: boolean } {
  if (!hasActiveBusiness() || isTutorialActive()) {
    return { enqueued: false, opId: null };
  }

  const businessId = getActiveBusinessIdSafe();
  if (!businessId) {
    throw new Error('ERR_OUTBOX_NO_BUSINESS: Cannot enqueue outbox operation without an active business.');
  }

  const deviceId = getDeviceId();
  const opId =
    input.operationId && String(input.operationId).trim()
      ? String(input.operationId).trim()
      : crypto.randomUUID();

  const sanitized = sanitizeSyncPayload(input.payload ?? {});
  const payloadJson = JSON.stringify(sanitized);
  const payloadHash = hashPayload(sanitized);

  const existing = db
    .prepare(`SELECT op_id, payload_hash FROM sync_outbox WHERE op_id = ?`)
    .get(opId) as { op_id?: string; payload_hash?: string } | undefined;

  if (existing?.op_id) {
    if (existing.payload_hash === payloadHash) {
      return { enqueued: false, opId, deduplicated: true };
    }
    throw new Error(`ERR_OUTBOX_DUPLICATE_OP_CONFLICT: Operation ID ${opId} reused with different payload.`);
  }

  const seqRow = db
    .prepare(`SELECT COALESCE(MAX(seq), 0) AS max_seq FROM sync_outbox`)
    .get() as { max_seq?: number };
  const nextSeq = Number(seqRow?.max_seq ?? 0) + 1;
  const now = getColomboTimestamp();

  db.prepare(
    `INSERT INTO sync_outbox (
       op_id, seq, business_id, device_id, operation_type, entity_type, entity_id,
       payload_json, payload_hash, created_at, attempt_count, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending')`,
  ).run(
    opId,
    nextSeq,
    businessId,
    deviceId,
    input.operationType,
    input.entityType,
    input.entityId,
    payloadJson,
    payloadHash,
    now,
  );

  return { enqueued: true, opId };
}

export function getPendingOutboxOperations(limit = 50, nowMs = Date.now()): SyncOutboxRecord[] {
  if (!hasActiveBusiness()) return [];
  const rows = db
    .prepare(
      `SELECT * FROM sync_outbox
       WHERE status = 'pending'
         AND (next_retry_at_ms IS NULL OR next_retry_at_ms <= ?)
       ORDER BY seq ASC
       LIMIT ?`,
    )
    .all(nowMs, limit) as Record<string, unknown>[];
  return rows.map(mapOutboxRow);
}

export function markOutboxProcessing(opId: string): boolean {
  const res = db
    .prepare(`UPDATE sync_outbox SET status = 'processing' WHERE op_id = ? AND status = 'pending'`)
    .run(opId);
  return Number(res.changes) === 1;
}

export function markOutboxAcked(opId: string): boolean {
  const res = db
    .prepare(
      `UPDATE sync_outbox
       SET status = 'acked', last_error = NULL, next_retry_at_ms = NULL, processed_at = ?
       WHERE op_id = ? AND status IN ('pending', 'processing')`,
    )
    .run(getColomboTimestamp(), opId);
  return Number(res.changes) === 1;
}

export function computeBackoffMs(attemptCount: number): number {
  const exp = Math.min(Math.max(0, attemptCount - 1), 8);
  return Math.min(300_000, 1000 * 2 ** exp);
}

export function recordOutboxFailure(
  opId: string,
  errorMessage: string,
  nowMs = Date.now(),
): { attemptCount: number; nextRetryAtMs: number } {
  const row = db
    .prepare(`SELECT attempt_count FROM sync_outbox WHERE op_id = ?`)
    .get(opId) as { attempt_count?: number } | undefined;
  const nextAttempts = Number(row?.attempt_count ?? 0) + 1;
  const nextRetryAtMs = nowMs + computeBackoffMs(nextAttempts);

  db.prepare(
    `UPDATE sync_outbox
     SET status = 'failed', attempt_count = ?, last_error = ?, next_retry_at_ms = ?
     WHERE op_id = ?`,
  ).run(nextAttempts, String(errorMessage || 'Unknown sync error').slice(0, 500), nextRetryAtMs, opId);

  return { attemptCount: nextAttempts, nextRetryAtMs };
}

export function retryFailedOutboxOperations(nowMs = Date.now()): number {
  const res = db
    .prepare(
      `UPDATE sync_outbox
       SET status = 'pending'
       WHERE status = 'failed'
         AND (next_retry_at_ms IS NULL OR next_retry_at_ms <= ?)`,
    )
    .run(nowMs);
  return Number(res.changes);
}

export function recoverInterruptedOutboxOperations(): number {
  if (!hasActiveBusiness()) return 0;
  const res = db
    .prepare(
      `UPDATE sync_outbox
       SET status = 'pending', last_error = COALESCE(last_error, 'Recovered after interrupted run')
       WHERE status = 'processing'`,
    )
    .run();
  return Number(res.changes);
}

export function recordSyncConflict(input: {
  opId: string;
  entityType: string;
  entityId: string;
  conflictType: SyncConflictType;
  localData: unknown;
  serverData?: unknown;
}): SyncConflictRecord {
  const businessId = getActiveBusinessIdSafe();
  if (!businessId) {
    throw new Error('Cannot record sync conflict without an active business.');
  }
  const conflictId = `CONF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = getColomboTimestamp();
  const localDataJson = JSON.stringify(sanitizeSyncPayload(input.localData));
  const serverDataJson =
    input.serverData !== undefined ? JSON.stringify(sanitizeSyncPayload(input.serverData)) : null;

  db.prepare(
    `INSERT INTO sync_conflicts (
       conflict_id, op_id, business_id, entity_type, entity_id, conflict_type,
       local_data, server_data, resolution_status, created_at, resolved_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, NULL)`,
  ).run(
    conflictId,
    input.opId,
    businessId,
    input.entityType,
    input.entityId,
    input.conflictType,
    localDataJson,
    serverDataJson,
    now,
  );

  db.prepare(`UPDATE sync_outbox SET status = 'conflict' WHERE op_id = ?`).run(input.opId);

  return {
    conflictId,
    opId: input.opId,
    businessId,
    entityType: input.entityType,
    entityId: input.entityId,
    conflictType: input.conflictType,
    localData: localDataJson,
    serverData: serverDataJson,
    resolutionStatus: 'open',
    createdAt: now,
    resolvedAt: null,
  };
}

export function listSyncConflicts(status?: 'open' | 'resolved_local' | 'resolved_server' | 'dismissed'): SyncConflictRecord[] {
  if (!hasActiveBusiness()) return [];
  const rows = (
    status
      ? db
          .prepare(`SELECT * FROM sync_conflicts WHERE resolution_status = ? ORDER BY created_at DESC`)
          .all(status)
      : db.prepare(`SELECT * FROM sync_conflicts ORDER BY created_at DESC`).all()
  ) as Record<string, unknown>[];

  return rows.map((r) => ({
    conflictId: String(r.conflict_id),
    opId: String(r.op_id),
    businessId: String(r.business_id),
    entityType: String(r.entity_type),
    entityId: String(r.entity_id),
    conflictType: r.conflict_type as SyncConflictType,
    localData: String(r.local_data),
    serverData: r.server_data ? String(r.server_data) : null,
    resolutionStatus: r.resolution_status as SyncConflictRecord['resolutionStatus'],
    createdAt: String(r.created_at),
    resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
  }));
}

export function getLocalSyncStatus(): LocalSyncStatusSummary {
  const deviceId = getDeviceId();
  const businessId = getActiveBusinessIdSafe();
  if (!hasActiveBusiness() || !businessId) {
    return {
      businessId: null,
      deviceId,
      syncStatus: 'uninitialized',
      cloudAvailable: false,
      lastPulledCursor: '0',
      lastSuccessfulSyncAt: null,
      pendingCount: 0,
      processingCount: 0,
      failedCount: 0,
      conflictCount: 0,
      totalOutboxCount: 0,
    };
  }

  const stateRow = db
    .prepare(`SELECT * FROM sync_state WHERE business_id = ?`)
    .get(businessId) as Record<string, unknown> | undefined;

  const countByStatus = (st: SyncOutboxStatus) =>
    Number(
      (
        db
          .prepare(`SELECT COUNT(*) AS c FROM sync_outbox WHERE status = ?`)
          .get(st) as { c: number }
      ).c ?? 0,
    );

  const conflictCount = Number(
    (
      db
        .prepare(`SELECT COUNT(*) AS c FROM sync_conflicts WHERE resolution_status = 'open'`)
        .get() as { c: number }
    ).c ?? 0,
  );
  const totalOutboxCount = Number(
    (db.prepare(`SELECT COUNT(*) AS c FROM sync_outbox`).get() as { c: number }).c ?? 0,
  );

  return {
    businessId,
    deviceId,
    syncStatus: stateRow ? String(stateRow.sync_status) : 'local_only',
    cloudAvailable: false,
    lastPulledCursor: stateRow ? String(stateRow.last_pulled_cursor) : '0',
    lastSuccessfulSyncAt: stateRow?.last_successful_sync_at
      ? String(stateRow.last_successful_sync_at)
      : null,
    pendingCount: countByStatus('pending'),
    processingCount: countByStatus('processing'),
    failedCount: countByStatus('failed'),
    conflictCount,
    totalOutboxCount,
  };
}
