import crypto from 'node:crypto';
import { Router } from 'express';
import {
  computeExpirationState,
  getManilaMonthRange,
  getManilaToday,
  getManilaWeekRange,
  isValidYYYYMMDD,
} from '../../shared/manilaTime';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpenseRecord,
  type InvestmentRecord,
  type SaleRecord,
} from '../../shared/types';
import { getClientIp, requireAuth, type AuthenticatedRequest } from '../auth';
import { broadcastDataUpdate, db, recordActivityLog } from '../db';

export const financeRouter = Router();
financeRouter.use(requireAuth);

class PosCheckoutError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'PosCheckoutError';
  }
}

interface DbSaleRow {
  id: string;
  transaction_date: string;
  amount: number;
  description: string;
  notes: string;
  product_id: string | null;
  product_name_snapshot: string | null;
  quantity_sold: number | null;
  is_archived: number;
  created_at: number;
  updated_at: number;
  created_by: string;
  created_by_name: string;
  updated_by: string;
  updated_by_name: string;
}

interface DbExpenseRow {
  id: string;
  expense_date: string;
  category: ExpenseCategory;
  amount: number;
  description: string;
  notes: string;
  is_archived: number;
  created_at: number;
  updated_at: number;
  created_by: string;
  created_by_name: string;
  updated_by: string;
  updated_by_name: string;
}

interface DbInvestmentRow {
  id: string;
  investment_date: string;
  amount: number;
  source: string;
  notes: string;
  is_archived: number;
  created_at: number;
  updated_at: number;
  created_by: string;
  created_by_name: string;
  updated_by: string;
  updated_by_name: string;
}

function mapSale(row: DbSaleRow): SaleRecord {
  return {
    id: row.id,
    transactionDate: row.transaction_date,
    amount: row.amount,
    description: row.description,
    notes: row.notes,
    productId: row.product_id,
    productNameSnapshot: row.product_name_snapshot,
    quantitySold: row.quantity_sold,
    isArchived: row.is_archived === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    updatedBy: row.updated_by,
    updatedByName: row.updated_by_name,
  };
}

function mapExpense(row: DbExpenseRow): ExpenseRecord {
  return {
    id: row.id,
    expenseDate: row.expense_date,
    category: row.category,
    amount: row.amount,
    description: row.description,
    notes: row.notes,
    isArchived: row.is_archived === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    updatedBy: row.updated_by,
    updatedByName: row.updated_by_name,
  };
}

function mapInvestment(row: DbInvestmentRow): InvestmentRecord {
  return {
    id: row.id,
    investmentDate: row.investment_date,
    amount: row.amount,
    source: row.source,
    notes: row.notes,
    isArchived: row.is_archived === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    updatedBy: row.updated_by,
    updatedByName: row.updated_by_name,
  };
}

financeRouter.get('/', (_req, res) => {
  const manilaToday = getManilaToday();
  const weekRange = getManilaWeekRange(manilaToday);
  const monthRange = getManilaMonthRange(manilaToday);

  const saleRows = db
    .prepare(
      `SELECT * FROM sales WHERE is_archived = 0 ORDER BY transaction_date DESC, created_at DESC`
    )
    .all() as DbSaleRow[];
  const expenseRows = db
    .prepare(
      `SELECT * FROM expenses WHERE is_archived = 0 ORDER BY expense_date DESC, created_at DESC`
    )
    .all() as DbExpenseRow[];
  const investmentRows = db
    .prepare(
      `SELECT * FROM investments WHERE is_archived = 0 ORDER BY investment_date DESC, created_at DESC`
    )
    .all() as DbInvestmentRow[];

  let dailySales = 0;
  let weeklySales = 0;
  let monthlySales = 0;
  let totalSales = 0;

  for (const s of saleRows) {
    totalSales += s.amount;
    if (s.transaction_date === manilaToday) dailySales += s.amount;
    if (s.transaction_date >= weekRange.start && s.transaction_date <= weekRange.end) {
      weeklySales += s.amount;
    }
    if (s.transaction_date >= monthRange.start && s.transaction_date <= monthRange.end) {
      monthlySales += s.amount;
    }
  }

  const totalExpenses = expenseRows.reduce((sum, e) => sum + e.amount, 0);
  const totalInvestments = investmentRows.reduce((sum, inv) => sum + inv.amount, 0);

  res.json({
    manilaToday,
    summary: {
      dailySales,
      weeklySales,
      monthlySales,
      totalSales,
      totalExpenses,
      totalInvestments,
      netOperatingResult: totalSales - totalExpenses,
    },
    sales: saleRows.map(mapSale),
    expenses: expenseRows.map(mapExpense),
    investments: investmentRows.map(mapInvestment),
  });
});

// --- SALES ---
financeRouter.post('/sales', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { transactionDate, amount, description, notes, productId, quantitySold } =
    req.body ?? {};

  if (typeof transactionDate !== 'string' || !isValidYYYYMMDD(transactionDate)) {
    res.status(400).json({ error: 'Please provide a valid transaction date (YYYY-MM-DD).' });
    return;
  }

  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    res.status(400).json({ error: 'Sales amount must be greater than zero.' });
    return;
  }

  if (typeof description !== 'string' || description.trim().length < 2) {
    res.status(400).json({ error: 'Please enter a valid description for the sale.' });
    return;
  }

  const cleanDesc = description.trim();
  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
  const roundedAmount = Math.round(parsedAmount * 100) / 100;
  const manilaToday = getManilaToday();

  let linkedProductId: string | null = null;
  let linkedProductName: string | null = null;
  let parsedQtySold: number | null = null;

  if (typeof productId === 'string' && productId.trim().length > 0) {
    linkedProductId = productId.trim();
    const productRow = db
      .prepare(`SELECT * FROM products WHERE id = ? AND is_archived = 0`)
      .get(linkedProductId) as
      | { id: string; name: string; quantity: number; expiration_date: string }
      | undefined;

    if (!productRow) {
      res.status(404).json({ error: 'Selected product was not found.' });
      return;
    }

    const expState = computeExpirationState(
      productRow.expiration_date,
      productRow.quantity,
      manilaToday
    );

    if (expState.expirationStatus === 'EXPIRED') {
      res.status(400).json({
        error: `Cannot record a sale for "${productRow.name}" because it has expired (${productRow.expiration_date}).`,
      });
      return;
    }

    if (productRow.quantity <= 0) {
      res.status(400).json({
        error: `"${productRow.name}" is currently out of stock.`,
      });
      return;
    }

    const qty = Number(quantitySold ?? 1);
    if (!Number.isInteger(qty) || qty <= 0) {
      res.status(400).json({ error: 'Quantity sold must be a positive whole number.' });
      return;
    }
    if (qty > productRow.quantity) {
      res.status(400).json({
        error: `Only ${productRow.quantity} unit(s) of "${productRow.name}" remain in stock.`,
      });
      return;
    }

    linkedProductName = productRow.name;
    parsedQtySold = qty;
  }

  const id = crypto.randomUUID();
  const now = Date.now();

  const tx = db.transaction(() => {
    if (linkedProductId && parsedQtySold) {
      db.prepare(
        `UPDATE products
         SET quantity = quantity - ?, updated_at = ?, updated_by = ?, updated_by_name = ?
         WHERE id = ? AND quantity >= ?`
      ).run(parsedQtySold, now, user.id, user.fullName, linkedProductId, parsedQtySold);
    }

    db.prepare(
      `INSERT INTO sales (
        id, transaction_date, amount, description, notes,
        product_id, product_name_snapshot, quantity_sold,
        is_archived, created_at, updated_at, created_by, created_by_name, updated_by, updated_by_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      transactionDate,
      roundedAmount,
      cleanDesc,
      cleanNotes,
      linkedProductId,
      linkedProductName,
      parsedQtySold,
      now,
      now,
      user.id,
      user.fullName,
      user.id,
      user.fullName
    );
  });

  tx();

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'SALE_ADDED',
    module: 'Finance',
    description: `Recorded daily sale "${cleanDesc}" for PHP ${roundedAmount.toFixed(2)} on ${transactionDate}.`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['finance', 'dashboard', 'products', 'logs']);

  const created = db.prepare(`SELECT * FROM sales WHERE id = ?`).get(id) as DbSaleRow;
  res.status(201).json({ sale: mapSale(created) });
});

financeRouter.post('/pos/checkout', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { items } = req.body ?? {};

  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    res.status(400).json({ error: 'Add between 1 and 100 product lines to the cart.' });
    return;
  }

  const requestedQuantities = new Map<string, number>();
  for (const item of items) {
    if (
      !item ||
      typeof item.productId !== 'string' ||
      item.productId.trim().length === 0 ||
      item.productId.length > 100 ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity <= 0 ||
      item.quantity > 100000
    ) {
      res.status(400).json({ error: 'Each cart line needs a valid product and quantity.' });
      return;
    }

    const productId = item.productId.trim();
    requestedQuantities.set(
      productId,
      (requestedQuantities.get(productId) ?? 0) + item.quantity
    );
  }

  const transactionDate = getManilaToday();
  const now = Date.now();
  const receiptCode = `POS-${transactionDate.replace(/-/g, '')}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;

  const checkout = db.transaction(() => {
      const createdRows: DbSaleRow[] = [];
      for (const [productId, quantity] of requestedQuantities) {
        const product = db
          .prepare(
            `SELECT id, name, quantity, selling_price, expiration_date
             FROM products WHERE id = ? AND is_archived = 0`
          )
          .get(productId) as
          | {
              id: string;
              name: string;
              quantity: number;
              selling_price: number;
              expiration_date: string;
            }
          | undefined;

        if (!product) {
          throw new PosCheckoutError(404, 'A selected product is no longer available.');
        }

        const expiration = computeExpirationState(
          product.expiration_date,
          product.quantity,
          transactionDate
        );
        if (expiration.expirationStatus === 'EXPIRED') {
          throw new PosCheckoutError(400, `${product.name} has expired and cannot be sold.`);
        }
        if (product.quantity <= 0) {
          throw new PosCheckoutError(409, `${product.name} is out of stock.`);
        }
        if (quantity > product.quantity) {
          throw new PosCheckoutError(
            409,
            `Only ${product.quantity} unit(s) of ${product.name} remain in stock.`
          );
        }
        if (!Number.isFinite(product.selling_price) || product.selling_price <= 0) {
          throw new PosCheckoutError(400, `${product.name} needs a selling price above zero.`);
        }

        const stockUpdate = db
          .prepare(
            `UPDATE products
             SET quantity = quantity - ?, updated_at = ?, updated_by = ?, updated_by_name = ?
             WHERE id = ? AND is_archived = 0 AND quantity >= ?`
          )
          .run(quantity, now, user.id, user.fullName, product.id, quantity);

        if (stockUpdate.changes !== 1) {
          throw new PosCheckoutError(409, `Stock for ${product.name} changed. Refresh and try again.`);
        }

        const saleId = crypto.randomUUID();
        const amount = Math.round(product.selling_price * quantity * 100) / 100;
        db.prepare(
          `INSERT INTO sales (
            id, transaction_date, amount, description, notes,
            product_id, product_name_snapshot, quantity_sold,
            is_archived, created_at, updated_at, created_by, created_by_name, updated_by, updated_by_name
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
        ).run(
          saleId,
          transactionDate,
          amount,
          `POS sale - ${product.name}`,
          receiptCode,
          product.id,
          product.name,
          quantity,
          now,
          now,
          user.id,
          user.fullName,
          user.id,
          user.fullName
        );
        createdRows.push(db.prepare(`SELECT * FROM sales WHERE id = ?`).get(saleId) as DbSaleRow);
      }
      return createdRows;
    });

  let createdRows: DbSaleRow[];
  try {
    createdRows = checkout();
  } catch (err) {
    if (err instanceof PosCheckoutError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Checkout failed. No sale was recorded.' });
    return;
  }

  const total = createdRows.reduce((sum, row) => sum + row.amount, 0);
  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'POS_CHECKOUT',
    module: 'Point of Sale',
    description: `Completed receipt ${receiptCode} with ${createdRows.length} product line(s), total PHP ${total.toFixed(2)}.`,
    targetRecordId: createdRows[0]?.id ?? null,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['finance', 'dashboard', 'products', 'logs']);
  res.status(201).json({
    receiptCode,
    total,
    sales: createdRows.map(mapSale),
  });
});

financeRouter.put('/sales/:id', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const { transactionDate, amount, description, notes } = req.body ?? {};

  const existing = db
    .prepare(`SELECT * FROM sales WHERE id = ? AND is_archived = 0`)
    .get(id) as DbSaleRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Sales record not found.' });
    return;
  }

  if (typeof transactionDate !== 'string' || !isValidYYYYMMDD(transactionDate)) {
    res.status(400).json({ error: 'Please provide a valid transaction date.' });
    return;
  }

  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    res.status(400).json({ error: 'Sales amount must be greater than zero.' });
    return;
  }

  if (typeof description !== 'string' || description.trim().length < 2) {
    res.status(400).json({ error: 'Description is required.' });
    return;
  }

  const now = Date.now();
  const roundedAmount = Math.round(parsedAmount * 100) / 100;
  const cleanDesc = description.trim();
  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';

  db.prepare(
    `UPDATE sales
     SET transaction_date = ?, amount = ?, description = ?, notes = ?,
         updated_at = ?, updated_by = ?, updated_by_name = ?
     WHERE id = ?`
  ).run(
    transactionDate,
    roundedAmount,
    cleanDesc,
    cleanNotes,
    now,
    user.id,
    user.fullName,
    id
  );

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'SALE_EDITED',
    module: 'Finance',
    description: `Edited sale "${cleanDesc}" (PHP ${roundedAmount.toFixed(2)} on ${transactionDate}).`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['finance', 'dashboard', 'logs']);

  const updated = db.prepare(`SELECT * FROM sales WHERE id = ?`).get(id) as DbSaleRow;
  res.json({ sale: mapSale(updated) });
});

financeRouter.delete('/sales/:id', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim().length > 0
      ? req.body.reason.trim().slice(0, 240)
      : 'Archived by store operator';

  const existing = db
    .prepare(`SELECT * FROM sales WHERE id = ? AND is_archived = 0`)
    .get(id) as DbSaleRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Sales record not found.' });
    return;
  }

  const now = Date.now();
  const archiveId = crypto.randomUUID();

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE sales SET is_archived = 1, archived_at = ?, archived_by = ?, archive_reason = ?, updated_at = ?, updated_by = ?, updated_by_name = ? WHERE id = ?`
    ).run(now, user.id, reason, now, user.id, user.fullName, id);

    db.prepare(
      `INSERT INTO archives (id, record_id, record_name, record_type, original_module, deleted_by, deleted_by_name, archived_at, deletion_reason, snapshot_json)
       VALUES (?, ?, ?, 'SALE', 'Investment & Finance', ?, ?, ?, ?, ?)`
    ).run(
      archiveId,
      id,
      `${existing.description} (PHP ${existing.amount.toFixed(2)})`,
      user.id,
      user.fullName,
      now,
      reason,
      JSON.stringify(existing)
    );
  });

  tx();

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'SALE_DELETED',
    module: 'Finance',
    description: `Archived sale "${existing.description}" (PHP ${existing.amount.toFixed(2)}). Reason: ${reason}`,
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
    description: `Sales record "${existing.description}" moved to Archive.`,
    targetRecordId: archiveId,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['finance', 'dashboard', 'archives', 'logs']);
  res.json({ ok: true, archiveId });
});

// --- EXPENSES ---
financeRouter.post('/expenses', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { expenseDate, category, amount, description, notes } = req.body ?? {};

  if (typeof expenseDate !== 'string' || !isValidYYYYMMDD(expenseDate)) {
    res.status(400).json({ error: 'Please provide a valid expense date (YYYY-MM-DD).' });
    return;
  }

  if (!EXPENSE_CATEGORIES.includes(category as ExpenseCategory)) {
    res.status(400).json({ error: 'Please select a valid expense category.' });
    return;
  }

  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    res.status(400).json({ error: 'Expense amount must be greater than zero.' });
    return;
  }

  if (typeof description !== 'string' || description.trim().length < 2) {
    res.status(400).json({ error: 'Please enter a valid expense description.' });
    return;
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  const roundedAmount = Math.round(parsedAmount * 100) / 100;
  const cleanDesc = description.trim();
  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';

  db.prepare(
    `INSERT INTO expenses (
      id, expense_date, category, amount, description, notes,
      is_archived, created_at, updated_at, created_by, created_by_name, updated_by, updated_by_name
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    expenseDate,
    category,
    roundedAmount,
    cleanDesc,
    cleanNotes,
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
    action: 'EXPENSE_ADDED',
    module: 'Finance',
    description: `Recorded ${category} expense "${cleanDesc}" for PHP ${roundedAmount.toFixed(2)}.`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['finance', 'dashboard', 'logs']);
  const created = db
    .prepare(`SELECT * FROM expenses WHERE id = ?`)
    .get(id) as DbExpenseRow;
  res.status(201).json({ expense: mapExpense(created) });
});

financeRouter.put('/expenses/:id', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const { expenseDate, category, amount, description, notes } = req.body ?? {};

  const existing = db
    .prepare(`SELECT * FROM expenses WHERE id = ? AND is_archived = 0`)
    .get(id) as DbExpenseRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Expense record not found.' });
    return;
  }

  if (typeof expenseDate !== 'string' || !isValidYYYYMMDD(expenseDate)) {
    res.status(400).json({ error: 'Please provide a valid expense date.' });
    return;
  }

  if (!EXPENSE_CATEGORIES.includes(category as ExpenseCategory)) {
    res.status(400).json({ error: 'Invalid expense category.' });
    return;
  }

  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    res.status(400).json({ error: 'Expense amount must be greater than zero.' });
    return;
  }

  if (typeof description !== 'string' || description.trim().length < 2) {
    res.status(400).json({ error: 'Description is required.' });
    return;
  }

  const now = Date.now();
  const roundedAmount = Math.round(parsedAmount * 100) / 100;
  const cleanDesc = description.trim();
  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';

  db.prepare(
    `UPDATE expenses
     SET expense_date = ?, category = ?, amount = ?, description = ?, notes = ?,
         updated_at = ?, updated_by = ?, updated_by_name = ?
     WHERE id = ?`
  ).run(
    expenseDate,
    category,
    roundedAmount,
    cleanDesc,
    cleanNotes,
    now,
    user.id,
    user.fullName,
    id
  );

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'EXPENSE_EDITED',
    module: 'Finance',
    description: `Edited expense "${cleanDesc}" (${category} · PHP ${roundedAmount.toFixed(2)}).`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['finance', 'dashboard', 'logs']);
  const updated = db
    .prepare(`SELECT * FROM expenses WHERE id = ?`)
    .get(id) as DbExpenseRow;
  res.json({ expense: mapExpense(updated) });
});

financeRouter.delete('/expenses/:id', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim().length > 0
      ? req.body.reason.trim().slice(0, 240)
      : 'Archived by store operator';

  const existing = db
    .prepare(`SELECT * FROM expenses WHERE id = ? AND is_archived = 0`)
    .get(id) as DbExpenseRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Expense record not found.' });
    return;
  }

  const now = Date.now();
  const archiveId = crypto.randomUUID();

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE expenses SET is_archived = 1, archived_at = ?, archived_by = ?, archive_reason = ?, updated_at = ?, updated_by = ?, updated_by_name = ? WHERE id = ?`
    ).run(now, user.id, reason, now, user.id, user.fullName, id);

    db.prepare(
      `INSERT INTO archives (id, record_id, record_name, record_type, original_module, deleted_by, deleted_by_name, archived_at, deletion_reason, snapshot_json)
       VALUES (?, ?, ?, 'EXPENSE', 'Investment & Finance', ?, ?, ?, ?, ?)`
    ).run(
      archiveId,
      id,
      `${existing.category}: ${existing.description} (PHP ${existing.amount.toFixed(2)})`,
      user.id,
      user.fullName,
      now,
      reason,
      JSON.stringify(existing)
    );
  });

  tx();

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'EXPENSE_DELETED',
    module: 'Finance',
    description: `Archived expense "${existing.description}" (PHP ${existing.amount.toFixed(2)}). Reason: ${reason}`,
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
    description: `Expense record "${existing.description}" moved to Archive.`,
    targetRecordId: archiveId,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['finance', 'dashboard', 'archives', 'logs']);
  res.json({ ok: true, archiveId });
});

// --- INVESTMENTS ---
financeRouter.post('/investments', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { investmentDate, amount, source, notes } = req.body ?? {};

  if (typeof investmentDate !== 'string' || !isValidYYYYMMDD(investmentDate)) {
    res.status(400).json({ error: 'Please provide a valid investment date (YYYY-MM-DD).' });
    return;
  }

  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    res.status(400).json({ error: 'Investment amount must be greater than zero.' });
    return;
  }

  if (typeof source !== 'string' || source.trim().length < 2) {
    res.status(400).json({ error: 'Investment source or description is required.' });
    return;
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  const roundedAmount = Math.round(parsedAmount * 100) / 100;
  const cleanSource = source.trim();
  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';

  db.prepare(
    `INSERT INTO investments (
      id, investment_date, amount, source, notes,
      is_archived, created_at, updated_at, created_by, created_by_name, updated_by, updated_by_name
    ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    investmentDate,
    roundedAmount,
    cleanSource,
    cleanNotes,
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
    action: 'INVESTMENT_ADDED',
    module: 'Finance',
    description: `Recorded capital investment "${cleanSource}" for PHP ${roundedAmount.toFixed(2)}.`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['finance', 'dashboard', 'logs']);
  const created = db
    .prepare(`SELECT * FROM investments WHERE id = ?`)
    .get(id) as DbInvestmentRow;
  res.status(201).json({ investment: mapInvestment(created) });
});

financeRouter.put('/investments/:id', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const { investmentDate, amount, source, notes } = req.body ?? {};

  const existing = db
    .prepare(`SELECT * FROM investments WHERE id = ? AND is_archived = 0`)
    .get(id) as DbInvestmentRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Investment record not found.' });
    return;
  }

  if (typeof investmentDate !== 'string' || !isValidYYYYMMDD(investmentDate)) {
    res.status(400).json({ error: 'Please provide a valid investment date.' });
    return;
  }

  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    res.status(400).json({ error: 'Investment amount must be greater than zero.' });
    return;
  }

  if (typeof source !== 'string' || source.trim().length < 2) {
    res.status(400).json({ error: 'Investment source or description is required.' });
    return;
  }

  const now = Date.now();
  const roundedAmount = Math.round(parsedAmount * 100) / 100;
  const cleanSource = source.trim();
  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';

  db.prepare(
    `UPDATE investments
     SET investment_date = ?, amount = ?, source = ?, notes = ?,
         updated_at = ?, updated_by = ?, updated_by_name = ?
     WHERE id = ?`
  ).run(
    investmentDate,
    roundedAmount,
    cleanSource,
    cleanNotes,
    now,
    user.id,
    user.fullName,
    id
  );

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'INVESTMENT_EDITED',
    module: 'Finance',
    description: `Edited investment "${cleanSource}" (PHP ${roundedAmount.toFixed(2)}).`,
    targetRecordId: id,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['finance', 'dashboard', 'logs']);
  const updated = db
    .prepare(`SELECT * FROM investments WHERE id = ?`)
    .get(id) as DbInvestmentRow;
  res.json({ investment: mapInvestment(updated) });
});

financeRouter.delete('/investments/:id', (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const ip = getClientIp(req);
  const { id } = req.params;
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim().length > 0
      ? req.body.reason.trim().slice(0, 240)
      : 'Archived by store operator';

  const existing = db
    .prepare(`SELECT * FROM investments WHERE id = ? AND is_archived = 0`)
    .get(id) as DbInvestmentRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Investment record not found.' });
    return;
  }

  const now = Date.now();
  const archiveId = crypto.randomUUID();

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE investments SET is_archived = 1, archived_at = ?, archived_by = ?, archive_reason = ?, updated_at = ?, updated_by = ?, updated_by_name = ? WHERE id = ?`
    ).run(now, user.id, reason, now, user.id, user.fullName, id);

    db.prepare(
      `INSERT INTO archives (id, record_id, record_name, record_type, original_module, deleted_by, deleted_by_name, archived_at, deletion_reason, snapshot_json)
       VALUES (?, ?, ?, 'INVESTMENT', 'Investment & Finance', ?, ?, ?, ?, ?)`
    ).run(
      archiveId,
      id,
      `${existing.source} (PHP ${existing.amount.toFixed(2)})`,
      user.id,
      user.fullName,
      now,
      reason,
      JSON.stringify(existing)
    );
  });

  tx();

  recordActivityLog({
    userId: user.id,
    usernameSnapshot: user.username,
    roleSnapshot: user.role,
    action: 'INVESTMENT_DELETED',
    module: 'Finance',
    description: `Archived investment "${existing.source}" (PHP ${existing.amount.toFixed(2)}). Reason: ${reason}`,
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
    description: `Investment record "${existing.source}" moved to Archive.`,
    targetRecordId: archiveId,
    ipAddress: ip,
    status: 'SUCCESS',
  });

  broadcastDataUpdate(['finance', 'dashboard', 'archives', 'logs']);
  res.json({ ok: true, archiveId });
});
