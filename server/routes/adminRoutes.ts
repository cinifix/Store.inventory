import crypto from 'node:crypto';
import { Router } from 'express';
import { formatManilaTimestamp } from '../../shared/manilaTime';
import type {
  ActivityLogRecord,
  ArchiveRecord,
  ArchiveRecordType,
  AuthUser,
  UserRole,
} from '../../shared/types';
import {
  getClientIp,
  hashPassword,
  requireAuth,
  requireSuperadmin,
  revokeUserSessions,
  type AuthenticatedRequest,
} from '../auth';
import { broadcastDataUpdate, db, recordActivityLog } from '../db';

export const adminRouter = Router();
// Restrict only this router's own Superadmin endpoints. This router is mounted
// at /api, so a blanket guard would incorrectly reject unmatched routes such as
// POST /api/finance/pos/checkout.
adminRouter.use('/users', requireAuth, requireSuperadmin);
adminRouter.use('/activity-logs', requireAuth, requireSuperadmin);
adminRouter.use('/archives', requireAuth, requireSuperadmin);

interface DbUserRow {
  id: string;
  username: string;
  full_name: string;
  email: string;
  role: UserRole;
  is_active: number;
  is_archived: number;
  created_at: number;
  last_login_at: number | null;
}

function mapUser(row: DbUserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

// --- USER MANAGEMENT (SUPERADMIN ONLY) ---
adminRouter.get('/users', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT id, username, full_name, email, role, is_active, is_archived, created_at, last_login_at
       FROM users
       WHERE is_archived = 0
       ORDER BY CASE WHEN role = 'SUPERADMIN' THEN 0 ELSE 1 END, created_at DESC`
    )
    .all() as DbUserRow[];

  res.json({ users: rows.map(mapUser) });
});

adminRouter.post('/users', (req: AuthenticatedRequest, res) => {
  const actor = req.user!;
  const ip = getClientIp(req);
  const { fullName, username, email, password, role } = req.body ?? {};

  // Strict security guard: only ADMIN accounts can be created via User Management
  if (role && role !== 'ADMIN') {
    res.status(403).json({
      error: 'Creating additional Superadmin accounts is prohibited.',
    });
    return;
  }

  if (
    typeof fullName !== 'string' ||
    fullName.trim().length < 2 ||
    typeof username !== 'string' ||
    username.trim().length < 3 ||
    typeof email !== 'string' ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    typeof password !== 'string' ||
    password.length < 8
  ) {
    res.status(400).json({
      error:
        'Provide a valid full name, username (min 3 chars), email, and password (min 8 chars).',
    });
    return;
  }

  const cleanFullName = fullName.trim();
  const cleanUsername = username.trim();
  const cleanEmail = email.trim().toLowerCase();

  const existing = db
    .prepare(
      `SELECT id FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE`
    )
    .get(cleanUsername, cleanEmail);

  if (existing) {
    res.status(409).json({
      error: 'An account with that username or email already exists.',
    });
    return;
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  const passwordHash = hashPassword(password);

  db.prepare(
    `INSERT INTO users (
      id, username, full_name, email, password_hash, role,
      is_active, is_archived, created_at, updated_at, last_login_at
    ) VALUES (?, ?, ?, ?, ?, 'ADMIN', 1, 0, ?, ?, NULL)`
  ).run(id, cleanUsername, cleanFullName, cleanEmail, passwordHash, now, now);

  recordActivityLog({
    userId: actor.id,
    usernameSnapshot: actor.username,
    roleSnapshot: actor.role,
    action: 'ADMIN_CREATED',
    module: 'User Management',
    description: `Created Admin account "${cleanUsername}" (${cleanFullName}).`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['users', 'logs']);

  const created = db
    .prepare(
      `SELECT id, username, full_name, email, role, is_active, is_archived, created_at, last_login_at
       FROM users WHERE id = ?`
    )
    .get(id) as DbUserRow;

  res.status(201).json({ user: mapUser(created) });
});

adminRouter.put('/users/:id', (req: AuthenticatedRequest, res) => {
  const actor = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const { fullName, username, email } = req.body ?? {};

  const target = db
    .prepare(`SELECT * FROM users WHERE id = ? AND is_archived = 0`)
    .get(id) as DbUserRow | undefined;

  if (!target) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }

  if (
    typeof fullName !== 'string' ||
    fullName.trim().length < 2 ||
    typeof username !== 'string' ||
    username.trim().length < 3 ||
    typeof email !== 'string' ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  ) {
    res.status(400).json({ error: 'Invalid full name, username, or email.' });
    return;
  }

  const cleanFullName = fullName.trim();
  const cleanUsername = username.trim();
  const cleanEmail = email.trim().toLowerCase();

  const conflict = db
    .prepare(
      `SELECT id FROM users WHERE (username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE) AND id != ?`
    )
    .get(cleanUsername, cleanEmail, id);

  if (conflict) {
    res.status(409).json({ error: 'Username or email is already in use.' });
    return;
  }

  db.prepare(
    `UPDATE users SET full_name = ?, username = ?, email = ?, updated_at = ? WHERE id = ?`
  ).run(cleanFullName, cleanUsername, cleanEmail, Date.now(), id);

  recordActivityLog({
    userId: actor.id,
    usernameSnapshot: actor.username,
    roleSnapshot: actor.role,
    action: 'ADMIN_EDITED',
    module: 'User Management',
    description: `Updated account details for "${cleanUsername}" (${cleanFullName}).`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['users', 'logs']);

  const updated = db
    .prepare(
      `SELECT id, username, full_name, email, role, is_active, is_archived, created_at, last_login_at
       FROM users WHERE id = ?`
    )
    .get(id) as DbUserRow;

  res.json({ user: mapUser(updated) });
});

adminRouter.patch('/users/:id/status', (req: AuthenticatedRequest, res) => {
  const actor = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const { isActive } = req.body ?? {};

  if (typeof isActive !== 'boolean') {
    res.status(400).json({ error: 'isActive boolean is required.' });
    return;
  }

  const target = db
    .prepare(`SELECT * FROM users WHERE id = ? AND is_archived = 0`)
    .get(id) as DbUserRow | undefined;

  if (!target) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }

  if (target.id === actor.id || target.role === 'SUPERADMIN') {
    res.status(403).json({
      error: 'The active Superadmin account cannot be deactivated.',
    });
    return;
  }

  db.prepare(`UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?`).run(
    isActive ? 1 : 0,
    Date.now(),
    id
  );

  if (!isActive) {
    revokeUserSessions(id);
  }

  recordActivityLog({
    userId: actor.id,
    usernameSnapshot: actor.username,
    roleSnapshot: actor.role,
    action: isActive ? 'ADMIN_ACTIVATED' : 'ADMIN_DEACTIVATED',
    module: 'User Management',
    description: `${isActive ? 'Activated' : 'Deactivated'} Admin account "${target.username}".`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['users', 'logs']);
  res.json({ ok: true });
});

adminRouter.post('/users/:id/reset-password', (req: AuthenticatedRequest, res) => {
  const actor = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const { newPassword } = req.body ?? {};

  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    res.status(400).json({
      error: 'New password must be at least 8 characters long.',
    });
    return;
  }

  const target = db
    .prepare(`SELECT * FROM users WHERE id = ? AND is_archived = 0`)
    .get(id) as DbUserRow | undefined;

  if (!target) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }

  if (target.role === 'SUPERADMIN' && target.id !== actor.id) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }

  const passwordHash = hashPassword(newPassword);
  db.prepare(
    `UPDATE users
     SET password_hash = ?, updated_at = ?, failed_login_attempts = 0, locked_until = NULL
     WHERE id = ?`
  ).run(
    passwordHash,
    Date.now(),
    id
  );
  revokeUserSessions(id);

  recordActivityLog({
    userId: actor.id,
    usernameSnapshot: actor.username,
    roleSnapshot: actor.role,
    action: 'PASSWORD_RESET_INITIATED',
    module: 'User Management',
    description: `Reset password for account "${target.username}" and revoked active sessions.`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['logs']);
  res.json({ ok: true });
});

adminRouter.delete('/users/:id', (req: AuthenticatedRequest, res) => {
  const actor = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim().length > 0
      ? req.body.reason.trim().slice(0, 240)
      : 'Archived by Superadmin';

  const target = db
    .prepare(`SELECT * FROM users WHERE id = ? AND is_archived = 0`)
    .get(id) as DbUserRow | undefined;

  if (!target) {
    res.status(404).json({ error: 'User account not found.' });
    return;
  }

  if (target.id === actor.id || target.role === 'SUPERADMIN') {
    res.status(403).json({
      error: 'The Superadmin account cannot be deleted or archived.',
    });
    return;
  }

  const now = Date.now();
  const archiveId = crypto.randomUUID();
  const safeSnapshot = {
    id: target.id,
    username: target.username,
    full_name: target.full_name,
    email: target.email,
    role: target.role,
    is_active: target.is_active,
    created_at: target.created_at,
    last_login_at: target.last_login_at,
  };

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE users SET is_archived = 1, is_active = 0, archived_at = ?, archived_by = ?, archive_reason = ?, updated_at = ? WHERE id = ?`
    ).run(now, actor.id, reason, now, id);

    revokeUserSessions(id);

    db.prepare(
      `INSERT INTO archives (id, record_id, record_name, record_type, original_module, deleted_by, deleted_by_name, archived_at, deletion_reason, snapshot_json)
       VALUES (?, ?, ?, 'USER', 'User Management', ?, ?, ?, ?, ?)`
    ).run(
      archiveId,
      id,
      `${target.full_name} (@${target.username})`,
      actor.id,
      actor.fullName,
      now,
      reason,
      JSON.stringify(safeSnapshot)
    );
  });

  tx();

  recordActivityLog({
    userId: actor.id,
    usernameSnapshot: actor.username,
    roleSnapshot: actor.role,
    action: 'ADMIN_DELETED',
    module: 'User Management',
    description: `Archived Admin account "${target.username}". Reason: ${reason}`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  recordActivityLog({
    userId: actor.id,
    usernameSnapshot: actor.username,
    roleSnapshot: actor.role,
    action: 'RECORD_ARCHIVED',
    module: 'Archive',
    description: `Admin account "${target.username}" moved to Archive.`,
    targetRecordId: archiveId,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['users', 'archives', 'logs']);
  res.json({ ok: true, archiveId });
});

// --- ACTIVITY LOGS (SUPERADMIN ONLY, APPEND-ONLY) ---
adminRouter.get('/activity-logs', (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const userFilter = typeof req.query.user === 'string' ? req.query.user.trim() : '';
  const moduleFilter =
    typeof req.query.module === 'string' ? req.query.module.trim() : '';
  const actionFilter =
    typeof req.query.action === 'string' ? req.query.action.trim() : '';
  const statusFilter =
    typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const dateFrom =
    typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
  const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';

  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 20));

  const rows = db
    .prepare(`SELECT * FROM activity_logs ORDER BY timestamp DESC`)
    .all() as Array<{
    id: string;
    activity_code: string;
    user_id: string | null;
    username_snapshot: string;
    role_snapshot: string;
    action: string;
    module: string;
    description: string;
    target_record_id: string | null;
    ip_address: string;
    status: 'SUCCESS' | 'FAILURE';
    timestamp: number;
  }>;

  const uniqueUsers = Array.from(new Set(rows.map((r) => r.username_snapshot))).sort();
  const uniqueModules = Array.from(new Set(rows.map((r) => r.module))).sort();
  const uniqueActions = Array.from(new Set(rows.map((r) => r.action))).sort();

  const searchLower = search.toLowerCase();
  const filtered = rows.filter((row) => {
    if (userFilter && row.username_snapshot !== userFilter) return false;
    if (moduleFilter && row.module !== moduleFilter) return false;
    if (actionFilter && row.action !== actionFilter) return false;
    if (statusFilter && row.status !== statusFilter) return false;

    if (dateFrom || dateTo) {
      const { dateKey } = formatManilaTimestamp(row.timestamp);
      if (dateFrom && dateKey < dateFrom) return false;
      if (dateTo && dateKey > dateTo) return false;
    }

    if (searchLower) {
      const haystack = `${row.activity_code} ${row.username_snapshot} ${row.role_snapshot} ${row.action} ${row.module} ${row.description} ${row.ip_address}`.toLowerCase();
      if (!haystack.includes(searchLower)) return false;
    }
    return true;
  });

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const items: ActivityLogRecord[] = filtered
    .slice(startIdx, startIdx + pageSize)
    .map((r) => ({
      id: r.id,
      activityCode: r.activity_code,
      userId: r.user_id,
      usernameSnapshot: r.username_snapshot,
      roleSnapshot: r.role_snapshot,
      action: r.action,
      module: r.module,
      description: r.description,
      targetRecordId: r.target_record_id,
      ipAddress: r.ip_address,
      status: r.status,
      timestamp: r.timestamp,
    }));

  res.json({
    logs: items,
    pagination: {
      page: safePage,
      pageSize,
      totalCount,
      totalPages,
    },
    facets: {
      users: uniqueUsers,
      modules: uniqueModules,
      actions: uniqueActions,
    },
  });
});

// --- ARCHIVE MANAGEMENT (SUPERADMIN ONLY) ---
adminRouter.get('/archives', (_req, res) => {
  const rows = db
    .prepare(`SELECT * FROM archives ORDER BY archived_at DESC`)
    .all() as Array<{
    id: string;
    record_id: string;
    record_name: string;
    record_type: ArchiveRecordType;
    original_module: string;
    deleted_by: string;
    deleted_by_name: string;
    archived_at: number;
    deletion_reason: string;
    snapshot_json: string;
  }>;

  const archives: ArchiveRecord[] = rows.map((r) => {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(r.snapshot_json) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    return {
      id: r.id,
      recordId: r.record_id,
      recordName: r.record_name,
      recordType: r.record_type,
      originalModule: r.original_module,
      deletedBy: r.deleted_by,
      deletedByName: r.deleted_by_name,
      archivedAt: r.archived_at,
      deletionReason: r.deletion_reason,
      snapshot: parsed,
    };
  });

  res.json({ archives });
});

adminRouter.post('/archives/:id/restore', (req: AuthenticatedRequest, res) => {
  const actor = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;

  const archive = db
    .prepare(`SELECT * FROM archives WHERE id = ?`)
    .get(id) as
    | {
        id: string;
        record_id: string;
        record_name: string;
        record_type: ArchiveRecordType;
        original_module: string;
      }
    | undefined;

  if (!archive) {
    res.status(404).json({ error: 'Archived record not found.' });
    return;
  }

  const now = Date.now();
  const tx = db.transaction(() => {
    switch (archive.record_type) {
      case 'PRODUCT':
        db.prepare(
          `UPDATE products SET is_archived = 0, archived_at = NULL, archived_by = NULL, archive_reason = NULL, updated_at = ?, updated_by = ?, updated_by_name = ? WHERE id = ?`
        ).run(now, actor.id, actor.fullName, archive.record_id);
        break;
      case 'SALE':
        db.prepare(
          `UPDATE sales SET is_archived = 0, archived_at = NULL, archived_by = NULL, archive_reason = NULL, updated_at = ?, updated_by = ?, updated_by_name = ? WHERE id = ?`
        ).run(now, actor.id, actor.fullName, archive.record_id);
        break;
      case 'EXPENSE':
        db.prepare(
          `UPDATE expenses SET is_archived = 0, archived_at = NULL, archived_by = NULL, archive_reason = NULL, updated_at = ?, updated_by = ?, updated_by_name = ? WHERE id = ?`
        ).run(now, actor.id, actor.fullName, archive.record_id);
        break;
      case 'INVESTMENT':
        db.prepare(
          `UPDATE investments SET is_archived = 0, archived_at = NULL, archived_by = NULL, archive_reason = NULL, updated_at = ?, updated_by = ?, updated_by_name = ? WHERE id = ?`
        ).run(now, actor.id, actor.fullName, archive.record_id);
        break;
      case 'USER':
        db.prepare(
          `UPDATE users SET is_archived = 0, is_active = 1, archived_at = NULL, archived_by = NULL, archive_reason = NULL, updated_at = ? WHERE id = ?`
        ).run(now, archive.record_id);
        break;
    }

    db.prepare(`DELETE FROM archives WHERE id = ?`).run(id);
  });

  tx();

  recordActivityLog({
    userId: actor.id,
    usernameSnapshot: actor.username,
    roleSnapshot: actor.role,
    action: 'RECORD_RESTORED',
    module: 'Archive',
    description: `Restored ${archive.record_type.toLowerCase()} "${archive.record_name}" back to ${archive.original_module}.`,
    targetRecordId: archive.record_id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  if (archive.record_type === 'PRODUCT') {
    recordActivityLog({
      userId: actor.id,
      usernameSnapshot: actor.username,
      roleSnapshot: actor.role,
      action: 'PRODUCT_RESTORED',
      module: 'Products',
      description: `Product "${archive.record_name}" restored from Archive.`,
      targetRecordId: archive.record_id,
      ipAddress: ip,
      status: 'SUCCESS',
    });
  }

  broadcastDataUpdate([
    'archives',
    'dashboard',
    'products',
    'finance',
    'users',
    'logs',
  ]);

  res.json({ ok: true });
});

adminRouter.delete('/archives/:id/permanent', (req: AuthenticatedRequest, res) => {
  const actor = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;

  const archive = db
    .prepare(`SELECT * FROM archives WHERE id = ?`)
    .get(id) as
    | {
        id: string;
        record_id: string;
        record_name: string;
        record_type: ArchiveRecordType;
        original_module: string;
      }
    | undefined;

  if (!archive) {
    res.status(404).json({ error: 'Archived record not found.' });
    return;
  }

  const tx = db.transaction(() => {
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

    db.prepare(`DELETE FROM archives WHERE id = ?`).run(id);
  });

  tx();

  // Preserve all activity logs and log permanent deletion event
  recordActivityLog({
    userId: actor.id,
    usernameSnapshot: actor.username,
    roleSnapshot: actor.role,
    action: 'RECORD_PERMANENTLY_DELETED',
    module: 'Archive',
    description: `Permanently deleted ${archive.record_type.toLowerCase()} "${archive.record_name}" (${archive.original_module}).`,
    targetRecordId: archive.record_id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['archives', 'logs']);
  res.json({ ok: true });
});
