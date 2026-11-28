import crypto from 'node:crypto';
import { Router } from 'express';
import {
  computeExpirationState,
  getManilaToday,
  isValidYYYYMMDD,
} from '../../shared/manilaTime';
import type { ProductRecord } from '../../shared/types';
import { getClientIp, requireAuth, type AuthenticatedRequest } from '../auth';
import { broadcastDataUpdate, db, recordActivityLog } from '../db';

export const productsRouter = Router();
productsRouter.use(requireAuth);

interface DbProductRow {
  id: string;
  product_code: string;
  name: string;
  quantity: number;
  selling_price: number;
  expiration_date: string;
  is_archived: number;
  archived_at: number | null;
  archived_by: string | null;
  archive_reason: string | null;
  created_at: number;
  updated_at: number;
  created_by: string;
  created_by_name: string;
  updated_by: string;
  updated_by_name: string;
}

export function mapProductRow(row: DbProductRow, manilaToday: string): ProductRecord {
  const exp = computeExpirationState(row.expiration_date, row.quantity, manilaToday);
  return {
    id: row.id,
    productCode: row.product_code,
    name: row.name,
    quantity: row.quantity,
    sellingPrice: row.selling_price,
    expirationDate: row.expiration_date,
    expirationStatus: exp.expirationStatus,
    daysRemaining: exp.daysRemaining,
    isAvailable: exp.isAvailable,
    productStatus: exp.productStatus,
    isArchived: row.is_archived === 1,
    archivedAt: row.archived_at,
    archivedBy: row.archived_by,
    archiveReason: row.archive_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    updatedBy: row.updated_by,
    updatedByName: row.updated_by_name,
  };
}

function generateProductCode(): string {
  const row = db
    .prepare(`SELECT COUNT(*) as cnt FROM products`)
    .get() as { cnt: number };
  const base = row.cnt + 1;
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `PRD-${String(base).padStart(4, '0')}-${suffix}`;
}

productsRouter.get('/', (_req, res) => {
  const manilaToday = getManilaToday();
  const rows = db
    .prepare(
      `SELECT * FROM products WHERE is_archived = 0 ORDER BY updated_at DESC, created_at DESC`
    )
    .all() as DbProductRow[];

  res.json({
    manilaToday,
    products: rows.map((r) => mapProductRow(r, manilaToday)),
  });
});

productsRouter.post('/', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { name, quantity, sellingPrice, expirationDate } = req.body ?? {};

  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Product name must be at least 2 characters.' });
    return;
  }

  const parsedQty = Number(quantity);
  const parsedPrice = Number(sellingPrice);

  if (!Number.isInteger(parsedQty) || parsedQty < 0) {
    res.status(400).json({ error: 'Quantity must be a non-negative whole number.' });
    return;
  }

  if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
    res.status(400).json({ error: 'Selling price must be a non-negative amount.' });
    return;
  }

  if (typeof expirationDate !== 'string' || !isValidYYYYMMDD(expirationDate)) {
    res.status(400).json({ error: 'Please provide a valid expiration date (YYYY-MM-DD).' });
    return;
  }

  const cleanName = name.trim();
  const duplicate = db
    .prepare(
      `SELECT id FROM products WHERE name = ? COLLATE NOCASE AND expiration_date = ? AND is_archived = 0`
    )
    .get(cleanName, expirationDate);

  if (duplicate) {
    res.status(409).json({
      error: 'A product with the same name and expiration date already exists in inventory.',
    });
    return;
  }

  const id = crypto.randomUUID();
  const productCode = generateProductCode();
  const now = Date.now();
  const roundedPrice = Math.round(parsedPrice * 100) / 100;

  db.prepare(
    `INSERT INTO products (
      id, product_code, name, quantity, selling_price, expiration_date,
      is_archived, created_at, updated_at, created_by, created_by_name, updated_by, updated_by_name
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    productCode,
    cleanName,
    parsedQty,
    roundedPrice,
    expirationDate,
    now,
    now,
    user.id,
    user.fullName,
    user.id,
    user.fullName
  );

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'PRODUCT_ADDED',
    module: 'Products',
    description: `Added product "${cleanName}" (${productCode}) · Qty: ${parsedQty} · Exp: ${expirationDate}.`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['products', 'dashboard', 'logs']);

  const createdRow = db
    .prepare(`SELECT * FROM products WHERE id = ?`)
    .get(id) as DbProductRow;

  res.status(201).json({ product: mapProductRow(createdRow, getManilaToday()) });
});

productsRouter.put('/:id', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const { name, quantity, sellingPrice, expirationDate } = req.body ?? {};

  const existing = db
    .prepare(`SELECT * FROM products WHERE id = ? AND is_archived = 0`)
    .get(id) as DbProductRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Product name must be at least 2 characters.' });
    return;
  }

  const parsedQty = Number(quantity);
  const parsedPrice = Number(sellingPrice);

  if (!Number.isInteger(parsedQty) || parsedQty < 0) {
    res.status(400).json({ error: 'Quantity must be a non-negative whole number.' });
    return;
  }

  if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
    res.status(400).json({ error: 'Selling price must be a non-negative amount.' });
    return;
  }

  if (typeof expirationDate !== 'string' || !isValidYYYYMMDD(expirationDate)) {
    res.status(400).json({ error: 'Please provide a valid expiration date (YYYY-MM-DD).' });
    return;
  }

  const cleanName = name.trim();
  const duplicate = db
    .prepare(
      `SELECT id FROM products
       WHERE name = ? COLLATE NOCASE AND expiration_date = ? AND is_archived = 0 AND id != ?`
    )
    .get(cleanName, expirationDate, id);

  if (duplicate) {
    res.status(409).json({
      error: 'Another active product already uses this name and expiration date.',
    });
    return;
  }

  const now = Date.now();
  const roundedPrice = Math.round(parsedPrice * 100) / 100;

  db.prepare(
    `UPDATE products
     SET name = ?, quantity = ?, selling_price = ?, expiration_date = ?,
         updated_at = ?, updated_by = ?, updated_by_name = ?
     WHERE id = ?`
  ).run(
    cleanName,
    parsedQty,
    roundedPrice,
    expirationDate,
    now,
    user.id,
    user.fullName,
    id
  );

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'PRODUCT_EDITED',
    module: 'Products',
    description: `Updated product "${cleanName}" (${existing.product_code}) · Qty: ${parsedQty} · Price: PHP ${roundedPrice.toFixed(2)}.`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['products', 'dashboard', 'logs']);

  const updatedRow = db
    .prepare(`SELECT * FROM products WHERE id = ?`)
    .get(id) as DbProductRow;

  res.json({ product: mapProductRow(updatedRow, getManilaToday()) });
});

productsRouter.delete('/:id', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim().length > 0
      ? req.body.reason.trim().slice(0, 240)
      : 'Archived by store operator';

  const existing = db
    .prepare(`SELECT * FROM products WHERE id = ? AND is_archived = 0`)
    .get(id) as DbProductRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const now = Date.now();
  const archiveId = crypto.randomUUID();

  const archiveTx = db.transaction(() => {
    db.prepare(
      `UPDATE products
       SET is_archived = 1, archived_at = ?, archived_by = ?, archive_reason = ?, updated_at = ?, updated_by = ?, updated_by_name = ?
       WHERE id = ?`
    ).run(now, user.id, reason, now, user.id, user.fullName, id);

    db.prepare(
      `INSERT INTO archives (
        id, record_id, record_name, record_type, original_module,
        deleted_by, deleted_by_name, archived_at, deletion_reason, snapshot_json
      ) VALUES (?, ?, ?, 'PRODUCT', 'Products', ?, ?, ?, ?, ?)`
    ).run(
      archiveId,
      id,
      `${existing.name} (${existing.product_code})`,
      user.id,
      user.fullName,
      now,
      reason,
      JSON.stringify(existing)
    );
  });

  archiveTx();

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'PRODUCT_DELETED',
    module: 'Products',
    description: `Archived product "${existing.name}" (${existing.product_code}). Reason: ${reason}`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'RECORD_ARCHIVED',
    module: 'Archive',
    description: `Product "${existing.name}" moved to Archive.`,
    targetRecordId: archiveId,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['products', 'dashboard', 'archives', 'logs']);

  res.json({ ok: true, archiveId });
});
