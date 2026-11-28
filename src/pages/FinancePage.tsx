import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Download,
  Edit3,
  Loader2,
  Plus,
  Search,
  Wallet,
} from 'lucide-react';
import {
  formatManilaDate,
  formatPHP,
  getManilaToday,
} from '../../shared/manilaTime';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpenseRecord,
  type InvestmentRecord,
  type ProductRecord,
  type SaleRecord,
} from '../../shared/types';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Modal } from '../components/ui/Modal';
import { KpiGridSkeleton, TableSkeleton } from '../components/ui/Skeleton';
import { StatusIndicator } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';

type TxKind = 'SALE' | 'EXPENSE' | 'INVESTMENT';
type FilterKind = 'ALL' | TxKind;

interface UnifiedTransaction {
  id: string;
  kind: TxKind;
  date: string;
  title: string;
  categoryOrSource: string;
  notes: string;
  amount: number;
  createdByName: string;
  createdAt: number;
  rawSale?: SaleRecord;
  rawExpense?: ExpenseRecord;
  rawInvestment?: InvestmentRecord;
}

interface FinanceResponse {
  manilaToday: string;
  summary: {
    dailySales: number;
    weeklySales: number;
    monthlySales: number;
    totalSales: number;
    totalExpenses: number;
    totalInvestments: number;
    netOperatingResult: number;
  };
  sales: SaleRecord[];
  expenses: ExpenseRecord[];
  investments: InvestmentRecord[];
}

function sanitizeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const trimmed = str.trimStart();
  const safe =
    trimmed.startsWith('=') ||
    trimmed.startsWith('+') ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('@')
      ? `'${str}`
      : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function FinancePage() {
  const { subscribeSync } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState<FinanceResponse | null>(null);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [typeFilter, setTypeFilter] = useState<FilterKind>('ALL');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Modal state
  const [modalKind, setModalKind] = useState<TxKind | null>(null);
  const [editingTx, setEditingTx] = useState<UnifiedTransaction | null>(null);

  const [txDate, setTxDate] = useState(getManilaToday());
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Electricity');
  const [source, setSource] = useState('');
  const [notes, setNotes] = useState('');
  const [linkedProductId, setLinkedProductId] = useState('');
  const [quantitySold, setQuantitySold] = useState('1');

  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deletingTx, setDeletingTx] = useState<UnifiedTransaction | null>(null);

  const loadFinance = useCallback(async () => {
    try {
      const [finRes, prodRes] = await Promise.all([
        apiRequest<FinanceResponse>('/api/finance'),
        apiRequest<{ products: ProductRecord[] }>('/api/products'),
      ]);
      setData(finRes);
      setProducts(prodRes.products);
    } catch (err) {
      showToast(
        'Failed to load financial records',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadFinance();
    return subscribeSync((topics) => {
      if (topics.includes('finance') || topics.includes('products')) {
        void loadFinance();
      }
    });
  }, [loadFinance, subscribeSync]);

  const openCreateModal = (kind: TxKind) => {
    setEditingTx(null);
    setModalKind(kind);
    setTxDate(data?.manilaToday ?? getManilaToday());
    setAmount('');
    setDescription('');
    setCategory('Electricity');
    setSource('');
    setNotes('');
    setLinkedProductId('');
    setQuantitySold('1');
    setFormError(null);
  };

  const openEditModal = (tx: UnifiedTransaction) => {
    setEditingTx(tx);
    setModalKind(tx.kind);
    setTxDate(tx.date);
    setAmount(String(tx.amount));
    setNotes(tx.notes);
    setLinkedProductId('');
    setQuantitySold('1');
    setFormError(null);

    if (tx.kind === 'SALE' && tx.rawSale) {
      setDescription(tx.rawSale.description);
    } else if (tx.kind === 'EXPENSE' && tx.rawExpense) {
      setCategory(tx.rawExpense.category);
      setDescription(tx.rawExpense.description);
    } else if (tx.kind === 'INVESTMENT' && tx.rawInvestment) {
      setSource(tx.rawInvestment.source);
    }
  };

  const handleProductSelect = (pid: string) => {
    setLinkedProductId(pid);
    if (!pid) return;
    const prod = products.find((p) => p.id === pid);
    if (prod) {
      const qty = Math.max(1, Number(quantitySold) || 1);
      setAmount((prod.sellingPrice * qty).toFixed(2));
      if (!description.trim()) {
        setDescription(`${prod.name} (${qty} unit${qty === 1 ? '' : 's'})`);
      }
    }
  };

  const handleQtyChange = (val: string) => {
    setQuantitySold(val);
    if (!linkedProductId) return;
    const prod = products.find((p) => p.id === linkedProductId);
    const qty = Number(val);
    if (prod && Number.isInteger(qty) && qty > 0) {
      setAmount((prod.sellingPrice * qty).toFixed(2));
      setDescription(`${prod.name} (${qty} unit${qty === 1 ? '' : 's'})`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalKind) return;
    setFormError(null);

    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Amount must be greater than zero.');
      return;
    }

    setSaving(true);
    try {
      if (modalKind === 'SALE') {
        if (description.trim().length < 2) {
          setFormError('Please enter a description for this sale.');
          setSaving(false);
          return;
        }
        if (editingTx) {
          await apiRequest(`/api/finance/sales/${editingTx.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              transactionDate: txDate,
              amount: parsedAmount,
              description: description.trim(),
              notes: notes.trim(),
            }),
          });
          showToast('Sales record updated', 'success');
        } else {
          await apiRequest('/api/finance/sales', {
            method: 'POST',
            body: JSON.stringify({
              transactionDate: txDate,
              amount: parsedAmount,
              description: description.trim(),
              notes: notes.trim(),
              productId: linkedProductId || undefined,
              quantitySold: linkedProductId ? Number(quantitySold) : undefined,
            }),
          });
          showToast('Daily sale recorded', 'success');
        }
      } else if (modalKind === 'EXPENSE') {
        if (description.trim().length < 2) {
          setFormError('Please enter an expense description.');
          setSaving(false);
          return;
        }
        if (editingTx) {
          await apiRequest(`/api/finance/expenses/${editingTx.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              expenseDate: txDate,
              category,
              amount: parsedAmount,
              description: description.trim(),
              notes: notes.trim(),
            }),
          });
          showToast('Expense record updated', 'success');
        } else {
          await apiRequest('/api/finance/expenses', {
            method: 'POST',
            body: JSON.stringify({
              expenseDate: txDate,
              category,
              amount: parsedAmount,
              description: description.trim(),
              notes: notes.trim(),
            }),
          });
          showToast('Expense recorded', 'success');
        }
      } else if (modalKind === 'INVESTMENT') {
        if (source.trim().length < 2) {
          setFormError('Please enter the investment source or description.');
          setSaving(false);
          return;
        }
        if (editingTx) {
          await apiRequest(`/api/finance/investments/${editingTx.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              investmentDate: txDate,
              amount: parsedAmount,
              source: source.trim(),
              notes: notes.trim(),
            }),
          });
          showToast('Investment record updated', 'success');
        } else {
          await apiRequest('/api/finance/investments', {
            method: 'POST',
            body: JSON.stringify({
              investmentDate: txDate,
              amount: parsedAmount,
              source: source.trim(),
              notes: notes.trim(),
            }),
          });
          showToast('Investment recorded', 'success');
        }
      }

      setModalKind(null);
      await loadFinance();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save transaction.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveTx = async (reason?: string) => {
    if (!deletingTx) return;
    const endpoint =
      deletingTx.kind === 'SALE'
        ? `/api/finance/sales/${deletingTx.id}`
        : deletingTx.kind === 'EXPENSE'
          ? `/api/finance/expenses/${deletingTx.id}`
          : `/api/finance/investments/${deletingTx.id}`;

    try {
      await apiRequest(endpoint, {
        method: 'DELETE',
        body: JSON.stringify({ reason }),
      });
      showToast('Record archived', 'info', 'Moved to the Archive module.');
      await loadFinance();
    } catch (err) {
      showToast(
        'Failed to archive record',
        'error',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const unifiedList = useMemo<UnifiedTransaction[]>(() => {
    if (!data) return [];
    const list: UnifiedTransaction[] = [];

    for (const s of data.sales) {
      list.push({
        id: s.id,
        kind: 'SALE',
        date: s.transactionDate,
        title: s.description,
        categoryOrSource: s.productNameSnapshot
          ? `Linked: ${s.productNameSnapshot} (${s.quantitySold ?? 1})`
          : 'Daily Sales Revenue',
        notes: s.notes,
        amount: s.amount,
        createdByName: s.createdByName,
        createdAt: s.createdAt,
        rawSale: s,
      });
    }

    for (const e of data.expenses) {
      list.push({
        id: e.id,
        kind: 'EXPENSE',
        date: e.expenseDate,
        title: e.description,
        categoryOrSource: e.category,
        notes: e.notes,
        amount: e.amount,
        createdByName: e.createdByName,
        createdAt: e.createdAt,
        rawExpense: e,
      });
    }

    for (const inv of data.investments) {
      list.push({
        id: inv.id,
        kind: 'INVESTMENT',
        date: inv.investmentDate,
        title: inv.source,
        categoryOrSource: 'Store Capital Investment',
        notes: inv.notes,
        amount: inv.amount,
        createdByName: inv.createdByName,
        createdAt: inv.createdAt,
        rawInvestment: inv,
      });
    }

    list.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt - a.createdAt;
    });

    return list;
  }, [data]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedList.filter((item) => {
      if (typeFilter !== 'ALL' && item.kind !== typeFilter) return false;
      if (dateFrom && item.date < dateFrom) return false;
      if (dateTo && item.date > dateTo) return false;
      if (q) {
        const hay = `${item.title} ${item.categoryOrSource} ${item.notes} ${item.createdByName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedList, typeFilter, dateFrom, dateTo, search]);

  const handleExportCsv = () => {
    if (filteredList.length === 0) {
      showToast('Nothing to export', 'info', 'No matching transactions found.');
      return;
    }

    const headers = [
      'Date',
      'Transaction Type',
      'Description / Source',
      'Category / Detail',
      'Amount (PHP)',
      'Notes',
      'Recorded By',
    ];

    const rows = filteredList.map((tx) =>
      [
        sanitizeCsvCell(tx.date),
        sanitizeCsvCell(tx.kind),
        sanitizeCsvCell(tx.title),
        sanitizeCsvCell(tx.categoryOrSource),
        sanitizeCsvCell(tx.amount.toFixed(2)),
        sanitizeCsvCell(tx.notes),
        sanitizeCsvCell(tx.createdByName),
      ].join(',')
    );

    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `atelier-financial-report-${getManilaToday()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('CSV exported', 'success', `${filteredList.length} records downloaded.`);
  };

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <KpiGridSkeleton count={6} />
        <TableSkeleton rows={6} cols={6} />
      </div>
    );
  }

  const { summary } = data;
  const eligibleProducts = products.filter(
    (p) => p.expirationStatus !== 'EXPIRED' && p.quantity > 0
  );
  const expiredOrEmptyProducts = products.filter(
    (p) => p.expirationStatus === 'EXPIRED' || p.quantity <= 0
  );

  return (
    <div className="space-y-6">
      {/* Financial Summary Reports */}
      <section aria-label="Financial summary reports">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5">
            <p className="text-xs font-medium text-[#8E8E8E]">Total Daily Sales</p>
            <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#171717]">
              {data.sales.length > 0 ? formatPHP(summary.dailySales) : '—'}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">
              Today ({formatManilaDate(data.manilaToday)})
            </p>
          </div>

          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5">
            <p className="text-xs font-medium text-[#8E8E8E]">Total Weekly Sales</p>
            <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#171717]">
              {data.sales.length > 0 ? formatPHP(summary.weeklySales) : '—'}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">Current week sales revenue</p>
          </div>

          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5">
            <p className="text-xs font-medium text-[#8E8E8E]">Total Monthly Sales</p>
            <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#3A1F2B]">
              {data.sales.length > 0 ? formatPHP(summary.monthlySales) : '—'}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">Current calendar month</p>
          </div>

          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5">
            <p className="text-xs font-medium text-[#8E8E8E]">Total Expenses</p>
            <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#B91C1C]">
              {data.expenses.length > 0 ? formatPHP(summary.totalExpenses) : '—'}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">
              Cumulative operating expenses
            </p>
          </div>

          <div className="bg-[#DFEDFF]/50 border border-[#C4DAFA] rounded-xl p-5">
            <p className="text-xs font-medium text-[#3A1F2B]">
              Total Store Investments
            </p>
            <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#3A1F2B]">
              {data.investments.length > 0
                ? formatPHP(summary.totalInvestments)
                : '—'}
            </p>
            <p className="mt-1 text-xs text-[#3A1F2B]/75">
              Tracked separately from sales revenue
            </p>
          </div>

          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5">
            <p className="text-xs font-medium text-[#8E8E8E]">
              Net Operating Result
            </p>
            <p
              className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
                summary.netOperatingResult < 0
                  ? 'text-[#B91C1C]'
                  : 'text-[#15803D]'
              }`}
            >
              {data.sales.length > 0 || data.expenses.length > 0
                ? formatPHP(summary.netOperatingResult)
                : '—'}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">
              Total Sales ({formatPHP(summary.totalSales)}) − Total Expenses
            </p>
          </div>
        </div>
      </section>

      {/* Action Buttons Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openCreateModal('SALE')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#3A1F2B] hover:bg-[#2C1720] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record Daily Sale</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('EXPENSE')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#171717] bg-white border border-[#E8E8E8] hover:bg-[#F8F9FC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record Expense</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('INVESTMENT')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#3A1F2B] bg-[#DFEDFF] hover:bg-[#CFE3FE] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record Investment</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#171717] bg-white border border-[#E8E8E8] hover:bg-[#F8F9FC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#8E8E8E]" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-[#E8E8E8] rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center p-1 bg-[#F8F9FC] border border-[#E8E8E8] rounded-lg">
            {(
              [
                { id: 'ALL', label: 'All Entries' },
                { id: 'SALE', label: 'Daily Sales' },
                { id: 'EXPENSE', label: 'Expenses' },
                { id: 'INVESTMENT', label: 'Investments' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  typeFilter === tab.id
                    ? 'bg-[#3A1F2B] text-white'
                    : 'text-[#8E8E8E] hover:text-[#171717]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <Search className="w-4 h-4 text-[#8E8E8E] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search description, category..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#F8F9FC] border border-[#E8E8E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#3A1F2B]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-[#8E8E8E]">
            <span>From</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-[#E8E8E8] rounded-lg font-mono text-[#171717] focus:outline-none focus:border-[#3A1F2B]"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[#8E8E8E]">
            <span>To</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-[#E8E8E8] rounded-lg font-mono text-[#171717] focus:outline-none focus:border-[#3A1F2B]"
            />
          </label>
          {(dateFrom || dateTo || search || typeFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
                setSearch('');
                setTypeFilter('ALL');
              }}
              className="px-2.5 py-1.5 text-xs text-[#3A1F2B] hover:underline cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Transaction History Table */}
      {filteredList.length === 0 ? (
        <div className="bg-white border border-[#E8E8E8] rounded-xl p-10 text-center">
          <Wallet className="w-8 h-8 text-[#8E8E8E] mx-auto mb-2.5" />
          <h2 className="text-sm font-semibold text-[#171717]">
            {unifiedList.length === 0
              ? 'No financial transactions recorded yet'
              : 'No matching transactions'}
          </h2>
          <p className="text-xs text-[#8E8E8E] mt-1">
            {unifiedList.length === 0
              ? 'Record a daily sale, store expense, or capital investment to start tracking financial performance.'
              : 'Adjust your date range, type filter, or search query.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E8E8E8] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E8E8E8] bg-[#F8F9FC] text-[11px] font-semibold text-[#8E8E8E] uppercase tracking-wider">
                  <th className="py-3 px-5">Date</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Description / Source</th>
                  <th className="py-3 px-4">Category &amp; Notes</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Recorded By</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8] text-sm">
                {filteredList.map((tx) => (
                  <tr
                    key={`${tx.kind}-${tx.id}`}
                    className="hover:bg-[#F8F9FC]/70 transition-colors"
                  >
                    <td className="py-3.5 px-5 font-mono tabular-nums text-xs text-[#171717] whitespace-nowrap">
                      {formatManilaDate(tx.date)}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusIndicator
                        tone={
                          tx.kind === 'SALE'
                            ? 'success'
                            : tx.kind === 'EXPENSE'
                              ? 'danger'
                              : 'info'
                        }
                        label={
                          tx.kind === 'SALE'
                            ? 'Daily Sale'
                            : tx.kind === 'EXPENSE'
                              ? 'Expense'
                              : 'Investment'
                        }
                      />
                    </td>
                    <td className="py-3.5 px-4 font-medium text-[#171717]">
                      {tx.title}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#8E8E8E] max-w-xs">
                      <p className="text-[#171717]">{tx.categoryOrSource}</p>
                      {tx.notes && (
                        <p className="truncate text-[#8E8E8E] mt-0.5">
                          {tx.notes}
                        </p>
                      )}
                    </td>
                    <td
                      className={`py-3.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        tx.kind === 'EXPENSE'
                          ? 'text-[#B91C1C]'
                          : tx.kind === 'SALE'
                            ? 'text-[#15803D]'
                            : 'text-[#3A1F2B]'
                      }`}
                    >
                      {tx.kind === 'EXPENSE' ? '−' : '+'}
                      {formatPHP(tx.amount)}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#171717] whitespace-nowrap">
                      {tx.createdByName}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(tx)}
                          aria-label={`Edit ${tx.title}`}
                          className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#3A1F2B] hover:bg-[#DFEDFF]/60 transition-colors cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingTx(tx)}
                          aria-label={`Archive ${tx.title}`}
                          className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Financial Entry Modal */}
      <Modal
        open={Boolean(modalKind)}
        onClose={() => setModalKind(null)}
        title={
          editingTx
            ? `Edit ${
                modalKind === 'SALE'
                  ? 'Daily Sale'
                  : modalKind === 'EXPENSE'
                    ? 'Expense'
                    : 'Investment'
              }`
            : modalKind === 'SALE'
              ? 'Record Daily Sale'
              : modalKind === 'EXPENSE'
                ? 'Record Store Expense'
                : 'Record Store Investment'
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
              {formError}
            </div>
          )}

          {modalKind === 'SALE' && !editingTx && (
            <div className="p-3.5 rounded-lg bg-[#F8F9FC] border border-[#E8E8E8] space-y-3">
              <div>
                <label
                  htmlFor="sale-product"
                  className="block text-xs font-medium text-[#171717] mb-1.5"
                >
                  Link Inventory Product (Optional)
                </label>
                <select
                  id="sale-product"
                  value={linkedProductId}
                  onChange={(e) => handleProductSelect(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
                >
                  <option value="">Manual sales entry (no SKU deduction)</option>
                  {eligibleProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · Qty: {p.quantity} · {formatPHP(p.sellingPrice)}
                    </option>
                  ))}
                  {expiredOrEmptyProducts.map((p) => (
                    <option key={p.id} value={p.id} disabled>
                      {p.name} —{' '}
                      {p.expirationStatus === 'EXPIRED'
                        ? 'Unavailable (Expired)'
                        : 'Out of stock'}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[#8E8E8E] mt-1">
                  Expired products are automatically locked and cannot be selected for sales.
                </p>
              </div>

              {linkedProductId && (
                <div>
                  <label
                    htmlFor="sale-qty"
                    className="block text-xs font-medium text-[#171717] mb-1"
                  >
                    Units Sold
                  </label>
                  <input
                    id="sale-qty"
                    type="number"
                    min={1}
                    step={1}
                    value={quantitySold}
                    onChange={(e) => handleQtyChange(e.target.value)}
                    className="w-32 px-3 py-1.5 text-sm font-mono bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
                  />
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="tx-date"
                className="block text-xs font-medium text-[#171717] mb-1.5"
              >
                {modalKind === 'SALE'
                  ? 'Transaction Date'
                  : modalKind === 'EXPENSE'
                    ? 'Expense Date'
                    : 'Investment Date'}
              </label>
              <input
                id="tx-date"
                type="date"
                required
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
              />
            </div>

            <div>
              <label
                htmlFor="tx-amount"
                className="block text-xs font-medium text-[#171717] mb-1.5"
              >
                Amount (PHP)
              </label>
              <input
                id="tx-amount"
                type="number"
                min="0.01"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
              />
            </div>
          </div>

          {modalKind === 'EXPENSE' && (
            <div>
              <label
                htmlFor="tx-category"
                className="block text-xs font-medium text-[#171717] mb-1.5"
              >
                Expense Category
              </label>
              <select
                id="tx-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          )}

          {modalKind === 'INVESTMENT' ? (
            <div>
              <label
                htmlFor="tx-source"
                className="block text-xs font-medium text-[#171717] mb-1.5"
              >
                Investment Source or Description
              </label>
              <input
                id="tx-source"
                type="text"
                required
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="e.g. Owner Capital Injection, Equipment Expansion"
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
              />
            </div>
          ) : (
            <div>
              <label
                htmlFor="tx-desc"
                className="block text-xs font-medium text-[#171717] mb-1.5"
              >
                Description
              </label>
              <input
                id="tx-desc"
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  modalKind === 'SALE'
                    ? 'e.g. Daily Counter Sales Batch'
                    : 'e.g. Monthly Store Electricity Bill'
                }
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="tx-notes"
              className="block text-xs font-medium text-[#171717] mb-1.5"
            >
              Notes (Optional)
            </label>
            <textarea
              id="tx-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Reference number, invoice details, or remarks..."
              className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:border-[#3A1F2B]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E8E8E8]">
            <button
              type="button"
              onClick={() => setModalKind(null)}
              className="px-4 py-2 text-sm font-medium text-[#171717] bg-white border border-[#E8E8E8] rounded-lg hover:bg-[#F8F9FC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#3A1F2B] hover:bg-[#2C1720] rounded-lg disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{editingTx ? 'Save Changes' : 'Record Entry'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Soft Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingTx)}
        onClose={() => setDeletingTx(null)}
        onConfirm={handleArchiveTx}
        title="Archive Financial Record"
        description={`"${deletingTx?.title}" (${
          deletingTx ? formatPHP(deletingTx.amount) : ''
        }) will be removed from active financial reports and moved to the Archive.`}
        confirmLabel="Move to Archive"
        requireReason
        reasonPlaceholder="e.g. Duplicate entry, corrected receipt..."
      />
    </div>
  );
}
