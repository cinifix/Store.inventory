export type UserRole = 'SUPERADMIN' | 'ADMIN';

export type ExpirationStatus = 'AVAILABLE' | 'EXPIRING_SOON' | 'EXPIRED';

export type ExpenseCategory =
  | 'Electricity'
  | 'Water'
  | 'Transportation'
  | 'Store Supplies'
  | 'Rent'
  | 'Employee Expenses'
  | 'Other Expenses';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Electricity',
  'Water',
  'Transportation',
  'Store Supplies',
  'Rent',
  'Employee Expenses',
  'Other Expenses',
];

export type ArchiveRecordType =
  | 'PRODUCT'
  | 'SALE'
  | 'EXPENSE'
  | 'INVESTMENT'
  | 'USER';

export type LogStatus = 'SUCCESS' | 'FAILURE';

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}

export interface ProductRecord {
  id: string;
  productCode: string;
  name: string;
  quantity: number;
  sellingPrice: number;
  expirationDate: string; // YYYY-MM-DD
  expirationStatus: ExpirationStatus;
  daysRemaining: number;
  isAvailable: boolean;
  productStatus: string;
  isArchived: boolean;
  archivedAt: number | null;
  archivedBy: string | null;
  archiveReason: string | null;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedByName: string;
}

export interface SaleRecord {
  id: string;
  transactionDate: string; // YYYY-MM-DD
  amount: number;
  description: string;
  notes: string;
  productId: string | null;
  productNameSnapshot: string | null;
  quantitySold: number | null;
  isArchived: boolean;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedByName: string;
}

export interface ExpenseRecord {
  id: string;
  expenseDate: string; // YYYY-MM-DD
  category: ExpenseCategory;
  amount: number;
  description: string;
  notes: string;
  isArchived: boolean;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedByName: string;
}

export interface InvestmentRecord {
  id: string;
  investmentDate: string; // YYYY-MM-DD
  amount: number;
  source: string;
  notes: string;
  isArchived: boolean;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedByName: string;
}

export interface ActivityLogRecord {
  id: string;
  activityCode: string;
  userId: string | null;
  usernameSnapshot: string;
  roleSnapshot: string;
  action: string;
  module: string;
  description: string;
  targetRecordId: string | null;
  ipAddress: string;
  status: LogStatus;
  timestamp: number;
}

export interface ArchiveRecord {
  id: string;
  recordId: string;
  recordName: string;
  recordType: ArchiveRecordType;
  originalModule: string;
  deletedBy: string;
  deletedByName: string;
  archivedAt: number;
  deletionReason: string;
  snapshot: Record<string, unknown>;
}

export interface MonthlySalesPoint {
  monthKey: string;
  label: string;
  totalSales: number;
  totalExpenses: number;
  transactionCount: number;
}

export interface DashboardSummary {
  manilaToday: string;
  totalProducts: number;
  availableProducts: number;
  expiringSoonCount: number;
  expiredProductsCount: number;
  outOfStockCount: number;
  totalInventoryValue: number;
  dailySales: number;
  weeklySales: number;
  monthlySales: number;
  totalSalesAllTime: number;
  totalExpensesAllTime: number;
  totalInvestmentsAllTime: number;
  netOperatingResult: number;
  hasAnyProducts: boolean;
  hasAnySales: boolean;
  hasAnyExpenses: boolean;
  hasAnyInvestments: boolean;
  monthlySeries: MonthlySalesPoint[];
  expirationAlerts: ProductRecord[];
}
