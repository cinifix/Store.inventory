import crypto from 'node:crypto';
import { Router } from 'express';
import {
  getLast12MonthsManila,
  getManilaMonthRange,
  getManilaToday,
  getManilaWeekRange,
} from '../../shared/manilaTime';
import type { DashboardSummary, MonthlySalesPoint } from '../../shared/types';
import {
  getClientIp,
  requireAuth,
  requireSuperadmin,
  type AuthenticatedRequest,
} from '../auth';
import { broadcastDataUpdate, db, recordActivityLog } from '../db';
import { mapProductRow } from './productsRoutes';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

function addDaysYYYYMMDD(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function shiftMonthDate(baseDate: string, monthsBack: number, day: number): string {
  const [y, m] = baseDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 - monthsBack, 1));
  const maxDay = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(day, maxDay);
  const target = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), clamped));
  return target.toISOString().slice(0, 10);
}

dashboardRouter.get('/', (_req, res) => {
  const manilaToday = getManilaToday();
  const weekRange = getManilaWeekRange(manilaToday);
  const monthRange = getManilaMonthRange(manilaToday);

  const productRows = db
    .prepare(`SELECT * FROM products WHERE is_archived = 0`)
    .all() as Array<{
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
  }>;

  const products = productRows.map((row) => mapProductRow(row, manilaToday));

  let availableProducts = 0;
  let expiringSoonCount = 0;
  let expiredProductsCount = 0;
  let outOfStockCount = 0;
  let totalInventoryValue = 0;

  for (const p of products) {
    if (p.expirationStatus === 'EXPIRED') {
      expiredProductsCount++;
      continue;
    }
    if (p.expirationStatus === 'EXPIRING_SOON') {
      expiringSoonCount++;
    }
    if (p.quantity > 0) {
      availableProducts++;
      totalInventoryValue += p.quantity * p.sellingPrice;
    } else {
      outOfStockCount++;
    }
  }

  const expirationAlerts = products
    .filter((p) => p.expirationStatus === 'EXPIRED' || p.expirationStatus === 'EXPIRING_SOON')
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  const salesRows = db
    .prepare(`SELECT transaction_date, amount FROM sales WHERE is_archived = 0`)
    .all() as Array<{ transaction_date: string; amount: number }>;

  const expenseRows = db
    .prepare(`SELECT expense_date, amount FROM expenses WHERE is_archived = 0`)
    .all() as Array<{ expense_date: string; amount: number }>;

  const invRow = db
    .prepare(`SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total FROM investments WHERE is_archived = 0`)
    .get() as { cnt: number; total: number };

  let dailySales = 0;
  let weeklySales = 0;
  let monthlySales = 0;
  let totalSalesAllTime = 0;

  const months = getLast12MonthsManila(manilaToday);
  const monthMap = new Map<string, MonthlySalesPoint>();
  for (const m of months) {
    monthMap.set(m.monthKey, {
      monthKey: m.monthKey,
      label: m.label,
      totalSales: 0,
      totalExpenses: 0,
      transactionCount: 0,
    });
  }

  for (const s of salesRows) {
    totalSalesAllTime += s.amount;
    if (s.transaction_date === manilaToday) dailySales += s.amount;
    if (s.transaction_date >= weekRange.start && s.transaction_date <= weekRange.end) {
      weeklySales += s.amount;
    }
    if (s.transaction_date >= monthRange.start && s.transaction_date <= monthRange.end) {
      monthlySales += s.amount;
    }
    const key = s.transaction_date.slice(0, 7);
    const bucket = monthMap.get(key);
    if (bucket) {
      bucket.totalSales += s.amount;
      bucket.transactionCount += 1;
    }
  }

  let totalExpensesAllTime = 0;
  for (const e of expenseRows) {
    totalExpensesAllTime += e.amount;
    const key = e.expense_date.slice(0, 7);
    const bucket = monthMap.get(key);
    if (bucket) {
      bucket.totalExpenses += e.amount;
    }
  }

  const summary: DashboardSummary = {
    manilaToday,
    totalProducts: products.length,
    availableProducts,
    expiringSoonCount,
    expiredProductsCount,
    outOfStockCount,
    totalInventoryValue: Math.round(totalInventoryValue * 100) / 100,
    dailySales: Math.round(dailySales * 100) / 100,
    weeklySales: Math.round(weeklySales * 100) / 100,
    monthlySales: Math.round(monthlySales * 100) / 100,
    totalSalesAllTime: Math.round(totalSalesAllTime * 100) / 100,
    totalExpensesAllTime: Math.round(totalExpensesAllTime * 100) / 100,
    totalInvestmentsAllTime: Math.round(invRow.total * 100) / 100,
    netOperatingResult: Math.round((totalSalesAllTime - totalExpensesAllTime) * 100) / 100,
    hasAnyProducts: products.length > 0,
    hasAnySales: salesRows.length > 0,
    hasAnyExpenses: expenseRows.length > 0,
    hasAnyInvestments: invRow.cnt > 0,
    monthlySeries: Array.from(monthMap.values()),
    expirationAlerts,
  };

  res.json(summary);
});

// Optional Superadmin action to populate realistic initial store records for evaluation when empty
dashboardRouter.post(
  '/seed-sample',
  requireSuperadmin,
  (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const ip = getClientIp(req);
    const manilaToday = getManilaToday();

    const existingCount = db
      .prepare(`SELECT COUNT(*) as cnt FROM products WHERE is_archived = 0`)
      .get() as { cnt: number };

    if (existingCount.cnt > 0) {
      res.status(409).json({
        error: 'Store already contains active inventory records.',
      });
      return;
    }

    const now = Date.now();
    const sampleProducts = [
      {
        code: 'PRD-0001-AT',
        name: 'Artisan Drip Coffee Blend 250g',
        qty: 48,
        price: 385,
        exp: addDaysYYYYMMDD(manilaToday, 120),
      },
      {
        code: 'PRD-0002-AT',
        name: 'Cold-Pressed Calamansi Concentrate 500ml',
        qty: 22,
        price: 245,
        exp: addDaysYYYYMMDD(manilaToday, 7),
      },
      {
        code: 'PRD-0003-AT',
        name: 'Organic Muscovado Sugar Pack 1kg',
        qty: 65,
        price: 165,
        exp: addDaysYYYYMMDD(manilaToday, 95),
      },
      {
        code: 'PRD-0004-AT',
        name: 'Fresh Tablea Cacao Discs 300g',
        qty: 14,
        price: 310,
        exp: addDaysYYYYMMDD(manilaToday, 3),
      },
      {
        code: 'PRD-0005-AT',
        name: 'Pasture-Raised Dairy Butter 225g',
        qty: 9,
        price: 295,
        exp: manilaToday, // Exact expiration day -> Expired
      },
      {
        code: 'PRD-0006-AT',
        name: 'Matcha Ceremonial Tin 100g',
        qty: 18,
        price: 890,
        exp: addDaysYYYYMMDD(manilaToday, 180),
      },
    ];

    const sampleSales = [
      { date: manilaToday, amount: 8450, desc: 'Morning Counter Retail Sales', notes: 'Walk-in customers & beverage bundles' },
      { date: addDaysYYYYMMDD(manilaToday, -2), amount: 14280, desc: 'Midweek Store Checkout Batch', notes: 'Pantry & coffee restock orders' },
      { date: shiftMonthDate(manilaToday, 0, 5), amount: 26400, desc: 'Early Month Wholesale Dispatch', notes: 'Cafe partner order' },
      { date: shiftMonthDate(manilaToday, 1, 14), amount: 52300, desc: 'Prior Month Consolidated Sales', notes: 'Full month counter & delivery' },
      { date: shiftMonthDate(manilaToday, 2, 18), amount: 46800, desc: 'Retail & Gift Box Sales', notes: 'Seasonal curated sets' },
      { date: shiftMonthDate(manilaToday, 3, 20), amount: 41200, desc: 'Monthly Store Revenue', notes: 'Regular store operations' },
      { date: shiftMonthDate(manilaToday, 4, 15), amount: 38900, desc: 'Monthly Store Revenue', notes: 'Regular store operations' },
      { date: shiftMonthDate(manilaToday, 5, 12), amount: 34500, desc: 'Monthly Store Revenue', notes: 'Opening quarter ramp' },
    ];

    const sampleExpenses = [
      { date: manilaToday, cat: 'Electricity', amount: 4850, desc: 'Meralco Store & Chiller Utility', notes: 'Monthly billing cycle' },
      { date: addDaysYYYYMMDD(manilaToday, -4), cat: 'Store Supplies', amount: 2150, desc: 'Kraft Packaging & Thermal Paper', notes: 'POS & counter consumables' },
      { date: shiftMonthDate(manilaToday, 0, 2), cat: 'Rent', amount: 18000, desc: 'Commercial Space Lease', notes: 'Monthly stall & storage lease' },
      { date: shiftMonthDate(manilaToday, 1, 2), cat: 'Rent', amount: 18000, desc: 'Commercial Space Lease', notes: 'Prior month lease' },
      { date: shiftMonthDate(manilaToday, 1, 15), cat: 'Employee Expenses', amount: 14500, desc: 'Store Associate Payroll', notes: 'Mid-month payroll release' },
    ];

    const sampleInvestments = [
      { date: shiftMonthDate(manilaToday, 5, 1), amount: 250000, source: 'Owner Initial Store Capital', notes: 'Opening inventory & shelving fixtures' },
      { date: shiftMonthDate(manilaToday, 2, 10), amount: 75000, source: 'Cold-Chain Display Expansion', notes: 'Additional refrigerated display capital' },
    ];

    const tx = db.transaction(() => {
      const insertProd = db.prepare(`
        INSERT INTO products (
          id, product_code, name, quantity, selling_price, expiration_date,
          is_archived, created_at, updated_at, created_by, created_by_name, updated_by, updated_by_name
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
      `);
      for (const p of sampleProducts) {
        insertProd.run(
          crypto.randomUUID(),
          p.code,
          p.name,
          p.qty,
          p.price,
          p.exp,
          now,
          now,
          user.id,
          user.fullName,
          user.id,
          user.fullName
        );
      }

      const insertSale = db.prepare(`
        INSERT INTO sales (
          id, transaction_date, amount, description, notes,
          product_id, product_name_snapshot, quantity_sold,
          is_archived, created_at, updated_at, created_by, created_by_name, updated_by, updated_by_name
        ) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, 0, ?, ?, ?, ?, ?, ?)
      `);
      for (const s of sampleSales) {
        insertSale.run(
          crypto.randomUUID(),
          s.date,
          s.amount,
          s.desc,
          s.notes,
          now,
          now,
          user.id,
          user.fullName,
          user.id,
          user.fullName
        );
      }

      const insertExp = db.prepare(`
        INSERT INTO expenses (
          id, expense_date, category, amount, description, notes,
          is_archived, created_at, updated_at, created_by, created_by_name, updated_by, updated_by_name
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
      `);
      for (const e of sampleExpenses) {
        insertExp.run(
          crypto.randomUUID(),
          e.date,
          e.cat,
          e.amount,
          e.desc,
          e.notes,
          now,
          now,
          user.id,
          user.fullName,
          user.id,
          user.fullName
        );
      }

      const insertInv = db.prepare(`
        INSERT INTO investments (
          id, investment_date, amount, source, notes,
          is_archived, created_at, updated_at, created_by, created_by_name, updated_by, updated_by_name
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
      `);
      for (const inv of sampleInvestments) {
        insertInv.run(
          crypto.randomUUID(),
          inv.date,
          inv.amount,
          inv.source,
          inv.notes,
          now,
          now,
          user.id,
          user.fullName,
          user.id,
          user.fullName
        );
      }
    });

    tx();

    recordActivityLog({
      userId: user.id,
      usernameSnapshot: user.username,
      roleSnapshot: user.role,
      action: 'SAMPLE_DATA_POPULATED',
      module: 'Dashboard',
      description: `Populated initial store catalog, sales, expenses, and investment records.`,
      ipAddress: ip,
      status: 'SUCCESS',
    });

    broadcastDataUpdate(['dashboard', 'products', 'finance', 'logs']);
    res.status(201).json({ ok: true });
  }
);
