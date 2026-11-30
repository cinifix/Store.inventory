import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ArchiveRecordType, LogStatus } from '../shared/types';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'store_inventory.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('SUPERADMIN', 'ADMIN')),
    is_active INTEGER NOT NULL DEFAULT 1,
    is_archived INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,
    archived_by TEXT,
    archive_reason TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_login_at INTEGER,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
  CREATE INDEX IF NOT EXISTS idx_users_archived ON users(is_archived);

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL,
    remember_me INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    ip_address TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    product_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity >= 0),
    selling_price REAL NOT NULL CHECK (selling_price >= 0),
    expiration_date TEXT NOT NULL,
    is_archived INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,
    archived_by TEXT,
    archive_reason TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    created_by TEXT NOT NULL,
    created_by_name TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    updated_by_name TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_products_archived ON products(is_archived);
  CREATE INDEX IF NOT EXISTS idx_products_expiration ON products(expiration_date);

  CREATE TABLE IF NOT EXISTS sales (
    id TEXT PRIMARY KEY,
    transaction_date TEXT NOT NULL,
    amount REAL NOT NULL CHECK (amount >= 0),
    description TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    product_id TEXT,
    product_name_snapshot TEXT,
    quantity_sold INTEGER,
    is_archived INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,
    archived_by TEXT,
    archive_reason TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    created_by TEXT NOT NULL,
    created_by_name TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    updated_by_name TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(transaction_date);
  CREATE INDEX IF NOT EXISTS idx_sales_archived ON sales(is_archived);

  CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY,
    expense_date TEXT NOT NULL,
    category TEXT NOT NULL,
    amount REAL NOT NULL CHECK (amount >= 0),
    description TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    is_archived INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,
    archived_by TEXT,
    archive_reason TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    created_by TEXT NOT NULL,
    created_by_name TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    updated_by_name TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
  CREATE INDEX IF NOT EXISTS idx_expenses_archived ON expenses(is_archived);

  CREATE TABLE IF NOT EXISTS investments (
    id TEXT PRIMARY KEY,
    investment_date TEXT NOT NULL,
    amount REAL NOT NULL CHECK (amount >= 0),
    source TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    is_archived INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,
    archived_by TEXT,
    archive_reason TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    created_by TEXT NOT NULL,
    created_by_name TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    updated_by_name TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_investments_date ON investments(investment_date);
  CREATE INDEX IF NOT EXISTS idx_investments_archived ON investments(is_archived);

  CREATE TABLE IF NOT EXISTS activity_logs (
    id TEXT PRIMARY KEY,
    activity_code TEXT NOT NULL UNIQUE,
    user_id TEXT,
    username_snapshot TEXT NOT NULL,
    role_snapshot TEXT NOT NULL,
    action TEXT NOT NULL,
    module TEXT NOT NULL,
    description TEXT NOT NULL,
    target_record_id TEXT,
    ip_address TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILURE')),
    timestamp INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON activity_logs(timestamp DESC);
  CREATE INDEX IF NOT EXISTS idx_logs_module ON activity_logs(module);
  CREATE INDEX IF NOT EXISTS idx_logs_action ON activity_logs(action);
  CREATE INDEX IF NOT EXISTS idx_logs_status ON activity_logs(status);

  CREATE TABLE IF NOT EXISTS archives (
    id TEXT PRIMARY KEY,
    record_id TEXT NOT NULL,
    record_name TEXT NOT NULL,
    record_type TEXT NOT NULL CHECK (record_type IN ('PRODUCT', 'SALE', 'EXPENSE', 'INVESTMENT', 'USER')),
    original_module TEXT NOT NULL,
    deleted_by TEXT NOT NULL,
    deleted_by_name TEXT NOT NULL,
    archived_at INTEGER NOT NULL,
    deletion_reason TEXT NOT NULL,
    snapshot_json TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_archives_type ON archives(record_type);
  CREATE INDEX IF NOT EXISTS idx_archives_at ON archives(archived_at DESC);
`);

// Keep existing SQLite databases compatible with the login lockout fields.
const userColumns = new Set(
  (db.pragma('table_info(users)') as Array<{ name: string }>).map((column) => column.name)
);
if (!userColumns.has('failed_login_attempts')) {
  db.exec('ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0');
}
if (!userColumns.has('locked_until')) {
  db.exec('ALTER TABLE users ADD COLUMN locked_until INTEGER');
}

export interface ActivityLogInput {
  userId: string | null;
  usernameSnapshot: string;
  roleSnapshot: string;
  action: string;
  module: string;
  description: string;
  targetRecordId?: string | null;
  ipAddress: string;
  status: LogStatus;
}

const ACTIVITY_LOG_RETENTION_MS = 15 * 24 * 60 * 60 * 1000;
const ARCHIVE_RETENTION_MONTHS = 2;

function getArchiveRetentionCutoff(now: number): number {
  const date = new Date(now);
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - ARCHIVE_RETENTION_MONTHS);
  const lastDayOfTargetMonth = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)
  ).getUTCDate();
  date.setUTCDate(Math.min(originalDay, lastDayOfTargetMonth));
  return date.getTime();
}

export function purgeExpiredActivityLogs(now = Date.now()): number {
  const cutoff = now - ACTIVITY_LOG_RETENTION_MS;
  const result = db
    .prepare(`DELETE FROM activity_logs WHERE timestamp < ?`)
    .run(cutoff);

  if (result.changes > 0) {
    broadcastDataUpdate(['logs']);
  }
  return result.changes;
}

export function purgeExpiredArchives(now = Date.now()): number {
  const cutoff = getArchiveRetentionCutoff(now);
  const expiredArchives = db
    .prepare(
      `SELECT id, record_id, record_name, record_type, original_module
       FROM archives WHERE archived_at < ?`
    )
    .all(cutoff) as Array<{
    id: string;
    record_id: string;
    record_name: string;
    record_type: ArchiveRecordType;
    original_module: string;
  }>;

  if (expiredArchives.length === 0) return 0;

  const purge = db.transaction(() => {
    for (const archive of expiredArchives) {
      switch (archive.record_type) {
        case 'PRODUCT':
          db.prepare(`DELETE FROM products WHERE id = ?`).run(archive.record_id);
          break;
        case 'SALE':
          db.prepare(`DELETE FROM sales WHERE id = ?`).run(archive.record_id);
          break;
        case 'EXPENSE':
          db.prepare(`DELETE FROM expenses WHERE id = ?`).run(archive.record_id);
          break;
        case 'INVESTMENT':
          db.prepare(`DELETE FROM investments WHERE id = ?`).run(archive.record_id);
          break;
        case 'USER':
          db.prepare(`DELETE FROM users WHERE id = ? AND role != 'SUPERADMIN'`).run(
            archive.record_id
          );
          break;
      }
      db.prepare(`DELETE FROM archives WHERE id = ?`).run(archive.id);
    }
  });

  purge();

  try {
    recordActivityLog({
      userId: null,
      usernameSnapshot: 'SYSTEM',
      roleSnapshot: 'SYSTEM',
      action: 'ARCHIVE_RETENTION_PURGE',
      module: 'Archive',
      description: `Automatically permanently deleted ${expiredArchives.length} archived record(s) past the two-month retention period.`,
      targetRecordId: null,
      ipAddress: 'SYSTEM',
      status: 'SUCCESS',
    });
  } catch (error) {
    console.error('Could not record the automatic archive retention event:', error);
  }

  broadcastDataUpdate(['archives', 'products', 'finance', 'users', 'logs']);
  return expiredArchives.length;
}

const insertActivityStmt = db.prepare(`
  INSERT INTO activity_logs (
    id, activity_code, user_id, username_snapshot, role_snapshot,
    action, module, description, target_record_id, ip_address, status, timestamp
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

export function recordActivityLog(input: ActivityLogInput): void {
  const id = crypto.randomUUID();
  const suffix = id.slice(0, 6).toUpperCase();
  const timestamp = Date.now();
  const activityCode = `ACT-${String(timestamp).slice(-6)}-${suffix}`;
  insertActivityStmt.run(
    id,
    activityCode,
    input.userId,
    input.usernameSnapshot,
    input.roleSnapshot,
    input.action,
    input.module,
    input.description,
    input.targetRecordId ?? null,
    input.ipAddress,
    input.status,
    timestamp
  );
}

// Real-time SSE subscribers registry
type SseClient = {
  id: string;
  userId: string;
  role: string;
  send: (event: string, payload: unknown) => void;
};

const sseClients = new Map<string, SseClient>();

export function registerSseClient(client: SseClient): () => void {
  sseClients.set(client.id, client);
  return () => {
    sseClients.delete(client.id);
  };
}

export function broadcastDataUpdate(
  topics: Array<'dashboard' | 'products' | 'finance' | 'users' | 'logs' | 'archives'>
): void {
  const payload = { topics, ts: Date.now() };
  for (const client of sseClients.values()) {
    // Only push restricted topics to SUPERADMIN
    const filtered =
      client.role === 'SUPERADMIN'
        ? topics
        : topics.filter((t) => t !== 'users' && t !== 'logs' && t !== 'archives');
    if (filtered.length > 0) {
      client.send('sync', { ...payload, topics: filtered });
    }
  }
}
