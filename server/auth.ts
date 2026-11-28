import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthUser, UserRole } from '../shared/types';
import { db, recordActivityLog } from './db';

export const SESSION_COOKIE_NAME = 'atelier_session';
const SHORT_SESSION_MS = 12 * 60 * 60 * 1000; // 12 hours
const REMEMBER_SESSION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function extractSessionToken(req: Request): {
  token: string | null;
  source: 'bearer' | 'cookie' | null;
} {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) return { token: cookieToken, source: 'cookie' };
  return { token: null, source: null };
}

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

export function setSessionCookie(
  req: Request,
  res: Response,
  rawToken: string,
  rememberMe: boolean
): void {
  const maxAgeSeconds = Math.floor(
    (rememberMe ? REMEMBER_SESSION_MS : SHORT_SESSION_MS) / 1000
  );
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createUserSession(
  userId: string,
  rememberMe: boolean,
  ipAddress: string
): { rawToken: string; expiresAt: number } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();
  const expiresAt = now + (rememberMe ? REMEMBER_SESSION_MS : SHORT_SESSION_MS);

  db.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, remember_me, expires_at, created_at, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), tokenHash, userId, rememberMe ? 1 : 0, expiresAt, now, ipAddress);

  return { rawToken, expiresAt };
}

export function revokeUserSessions(userId: string): void {
  db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(userId);
}

interface UserRow {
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

interface SessionRow {
  id: string;
  token_hash: string;
  user_id: string;
  expires_at: number;
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const { token, source } = extractSessionToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  // CSRF check for cookie-only state-changing requests
  if (
    source === 'cookie' &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())
  ) {
    const requestedWith = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const expectedHost =
      (typeof req.headers['x-forwarded-host'] === 'string' &&
        req.headers['x-forwarded-host'].split(',')[0].trim()) ||
      req.headers.host;

    let originMatches = false;
    if (typeof origin === 'string' && expectedHost) {
      try {
        originMatches = new URL(origin).host === expectedHost;
      } catch {
        originMatches = false;
      }
    }

    if (requestedWith !== 'XMLHttpRequest' && !originMatches) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
  }

  const tokenHash = hashSessionToken(token);
  const session = db
    .prepare(`SELECT id, token_hash, user_id, expires_at FROM sessions WHERE token_hash = ?`)
    .get(tokenHash) as SessionRow | undefined;

  if (!session) {
    res.status(401).json({ error: 'Invalid or expired session.' });
    return;
  }

  const user = db
    .prepare(
      `SELECT id, username, full_name, email, role, is_active, is_archived, created_at, last_login_at
       FROM users WHERE id = ?`
    )
    .get(session.user_id) as UserRow | undefined;

  if (session.expires_at <= Date.now()) {
    db.prepare(`DELETE FROM sessions WHERE id = ?`).run(session.id);
    clearSessionCookie(req, res);
    if (user) {
      recordActivityLog({
        userId: user.id,
        usernameSnapshot: user.username,
        roleSnapshot: user.role,
        action: 'SESSION_EXPIRED',
        module: 'Authentication',
        description: `Session expired for ${user.username}.`,
        targetRecordId: user.id,
        ipAddress: getClientIp(req),
        status: 'FAILURE',
      });
    }
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  if (!user || user.is_archived === 1 || user.is_active === 0) {
    db.prepare(`DELETE FROM sessions WHERE id = ?`).run(session.id);
    clearSessionCookie(req, res);
    res.status(401).json({ error: 'Account is inactive or unavailable.' });
    return;
  }

  req.user = {
    id: user.id,
    username: user.username,
    fullName: user.full_name,
    email: user.email,
    role: user.role,
    isActive: user.is_active === 1,
    createdAt: user.created_at,
    lastLoginAt: user.last_login_at,
  };
  req.sessionTokenHash = tokenHash;
  next();
}

export function requireSuperadmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'SUPERADMIN') {
    recordActivityLog({
      userId: req.user.id,
      usernameSnapshot: req.user.username,
      roleSnapshot: req.user.role,
      action: 'UNAUTHORIZED_ACCESS',
      module: 'Security',
      description: `Blocked unauthorized ${req.method} ${req.path} attempt by ${req.user.username}.`,
      ipAddress: getClientIp(req),
      status: 'FAILURE',
    });
    res.status(403).json({
      error: 'Forbidden. Superadmin privileges are required for this operation.',
    });
    return;
  }
  next();
}
