import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { LogStatus } from '../shared/types';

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
    last_login_at INTEGER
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
