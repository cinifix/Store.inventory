import crypto from 'node:crypto';
import { Router } from 'express';
import {
  clearSessionCookie,
  createUserSession,
  getClientIp,
  hashPassword,
  requireAuth,
  setSessionCookie,
  verifyPassword,
  type AuthenticatedRequest,
} from '../auth';
import { broadcastDataUpdate, db, recordActivityLog } from '../db';
import type { AuthUser, UserRole } from '../../shared/types';

export const authRouter = Router();

interface DbUserRow {
  id: string;
  username: string;
  full_name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  is_active: number;
  is_archived: number;
  created_at: number;
  last_login_at: number | null;
}

function toAuthUser(row: DbUserRow): AuthUser {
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

authRouter.get('/status', (_req, res) => {
  const countRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM users WHERE role = 'SUPERADMIN' AND is_archived = 0`
    )
    .get() as { cnt: number };
  res.json({ setupRequired: countRow.cnt === 0 });
});

authRouter.post('/setup', (req, res) => {
  const { fullName, username, email, password, rememberMe } = req.body ?? {};
  const ip = getClientIp(req);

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

  try {
    const userId = crypto.randomUUID();
    const now = Date.now();
    const passwordHash = hashPassword(password);

    const setupTx = db.transaction(() => {
      const existingSuper = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM users WHERE role = 'SUPERADMIN' AND is_archived = 0`
        )
        .get() as { cnt: number };
      if (existingSuper.cnt > 0) {
        throw new Error('SETUP_LOCKED');
      }

      db.prepare(
        `INSERT INTO users (
          id, username, full_name, email, password_hash, role,
          is_active, is_archived, created_at, updated_at, last_login_at
        ) VALUES (?, ?, ?, ?, ?, 'SUPERADMIN', 1, 0, ?, ?, ?)`
      ).run(
        userId,
        cleanUsername,
        cleanFullName,
        cleanEmail,
        passwordHash,
        now,
        now,
        now
      );
    });

    setupTx();

    const { rawToken } = createUserSession(userId, Boolean(rememberMe), ip);
    setSessionCookie(req, res, rawToken, Boolean(rememberMe));

    recordActivityLog({
      userId,
      usernameSnapshot: cleanUsername,
      roleSnapshot: 'SUPERADMIN',
      action: 'LOGIN_SUCCESS',
      module: 'Authentication',
      description: `Initial Superadmin account "${cleanUsername}" configured and signed in.`,
      targetRecordId: userId,
      ipAddress: ip,
      status: 'SUCCESS',
    });

    const userRow = db
      .prepare(`SELECT * FROM users WHERE id = ?`)
      .get(userId) as DbUserRow;

    res.status(201).json({
      user: toAuthUser(userRow),
      token: rawToken,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'SETUP_LOCKED') {
      res.status(409).json({
        error: 'Initial Superadmin account has already been configured.',
      });
      return;
    }
    res.status(400).json({ error: 'Unable to complete initial account setup.' });
  }
});

authRouter.post('/login', (req, res) => {
  const { identifier, password, rememberMe } = req.body ?? {};
  const ip = getClientIp(req);

  if (
    typeof identifier !== 'string' ||
    !identifier.trim() ||
    typeof password !== 'string' ||
    !password
  ) {
    res.status(400).json({ error: 'Username/email and password are required.' });
    return;
  }

  const cleanIdentifier = identifier.trim();
  const userRow = db
    .prepare(
      `SELECT * FROM users
       WHERE (username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE)
         AND is_archived = 0
       LIMIT 1`
    )
    .get(cleanIdentifier, cleanIdentifier) as DbUserRow | undefined;

  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    recordActivityLog({
      userId: userRow?.id ?? null,
      usernameSnapshot: userRow?.username ?? cleanIdentifier.slice(0, 64),
      roleSnapshot: userRow?.role ?? 'UNKNOWN',
      action: 'LOGIN_FAILED',
      module: 'Authentication',
      description: `Failed login attempt for "${cleanIdentifier.slice(0, 64)}".`,
      targetRecordId: userRow?.id ?? null,
      ipAddress: ip,
      status: 'FAILURE',
    });
    broadcastDataUpdate(['logs']);
    res.status(401).json({ error: 'Invalid credentials. Please verify and try again.' });
    return;
  }

  if (userRow.is_active === 0) {
    recordActivityLog({
      userId: userRow.id,
      usernameSnapshot: userRow.username,
      roleSnapshot: userRow.role,
      action: 'LOGIN_FAILED',
      module: 'Authentication',
      description: `Blocked login for deactivated account "${userRow.username}".`,
      targetRecordId: userRow.id,
      ipAddress: ip,
      status: 'FAILURE',
    });
    broadcastDataUpdate(['logs']);
    res.status(403).json({
      error: 'This account has been deactivated. Contact your Superadmin.',
    });
    return;
  }

  const now = Date.now();
  db.prepare(`UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?`).run(
    now,
    now,
    userRow.id
  );

  const { rawToken } = createUserSession(userRow.id, Boolean(rememberMe), ip);
  setSessionCookie(req, res, rawToken, Boolean(rememberMe));

  recordActivityLog({
    userId: userRow.id,
    usernameSnapshot: userRow.username,
    roleSnapshot: userRow.role,
    action: 'LOGIN_SUCCESS',
    module: 'Authentication',
    description: `User "${userRow.username}" signed in successfully.`,
    targetRecordId: userRow.id,
    ipAddress: ip,
    status: 'SUCCESS',
  });
  broadcastDataUpdate(['logs', 'users']);

  const updatedRow = db
    .prepare(`SELECT * FROM users WHERE id = ?`)
    .get(userRow.id) as DbUserRow;

  res.json({
    user: toAuthUser(updatedRow),
    token: rawToken,
  });
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

authRouter.post('/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  const ip = getClientIp(req);
  if (req.sessionTokenHash) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(req.sessionTokenHash);
  }
  clearSessionCookie(req, res);

  if (req.user) {
    recordActivityLog({
      userId: req.user.id,
      usernameSnapshot: req.user.username,
      roleSnapshot: req.user.role,
      action: 'LOGOUT',
      module: 'Authentication',
      description: `User "${req.user.username}" signed out.`,
      targetRecordId: req.user.id,
      ipAddress: ip,
      status: 'SUCCESS',
    });
    broadcastDataUpdate(['logs']);
  }

  res.json({ ok: true });
});
