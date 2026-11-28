import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calendar,
  Database,
  DollarSign,
  Loader2,
  Package,
  PackageCheck,
  PackageX,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatManilaDate, formatPHP } from '../../shared/manilaTime';
import type { DashboardSummary } from '../../shared/types';
import { KpiGridSkeleton, TableSkeleton } from '../components/ui/Skeleton';
import { StatusIndicator } from '../components/ui/StatusBadge';
import type { NavRoute } from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';

interface DashboardPageProps {
  onNavigate: (route: NavRoute) => void;
  onAlertsSync: (alerts: DashboardSummary['expirationAlerts']) => void;
}

export function DashboardPage({
  onNavigate,
  onAlertsSync,
}: DashboardPageProps) {
  const { user, subscribeSync } = useAuth();
  const { showToast } = useToast();

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<'sales' | 'comparison'>('sales');
  const [seeding, setSeeding] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      setError(null);
      const data = await apiRequest<DashboardSummary>('/api/dashboard');
      setSummary(data);
      onAlertsSync(data.expirationAlerts);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load dashboard metrics.'
      );
    } finally {
      setLoading(false);
    }
  }, [onAlertsSync]);

  useEffect(() => {
    void loadDashboard();
    return subscribeSync((topics) => {
      if (
        topics.includes('dashboard') ||
        topics.includes('products') ||
        topics.includes('finance')
      ) {
        void loadDashboard();
      }
    });
  }, [loadDashboard, subscribeSync]);

  const handleSeedSample = async () => {
    setSeeding(true);
    try {
      await apiRequest('/api/dashboard/seed-sample', { method: 'POST' });
      showToast(
        'Sample store data populated',
        'success',
        'Inventory, sales, expenses, and investments are now active.'
      );
      await loadDashboard();
    } catch (err) {
      showToast(
        'Could not populate sample data',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSeeding(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <KpiGridSkeleton count={8} />
        <TableSkeleton rows={5} cols={6} />
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="bg-white border border-[#FECACA] rounded-xl p-6 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" />
        <div>
          <h2 className="text-sm font-semibold text-[#171717]">
            Failed to load dashboard
          </h2>
          <p className="text-xs text-[#8E8E8E] mt-1">{error}</p>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="mt-3 px-3.5 py-1.5 text-xs font-medium bg-[#3A1F2B] text-white rounded-lg hover:bg-[#2C1720]"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const isStoreEmpty =
    !summary.hasAnyProducts &&
    !summary.hasAnySales &&
    !summary.hasAnyExpenses &&
    !summary.hasAnyInvestments;

  return (
    <div className="space-y-6">
      {/* Top Context Line */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#8E8E8E]">
          <Calendar className="w-3.5 h-3.5" />
          <span>
            Philippine Store Date:{' '}
            <strong className="font-medium text-[#171717]">
              {formatManilaDate(summary.manilaToday)}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>Asia/Manila</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('finance')}
            className="px-3.5 py-2 text-xs font-medium text-[#171717] bg-white border border-[#E8E8E8] rounded-lg hover:bg-[#F8F9FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Record Finance Entry
          </button>
          <button
            type="button"
            onClick={() => onNavigate('products')}
            className="px-3.5 py-2 text-xs font-medium text-white bg-[#3A1F2B] rounded-lg hover:bg-[#2C1720] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Manage Products
          </button>
        </div>
      </div>

      {/* Empty Store Onboarding Banner (only when database has no records yet) */}
      {isStoreEmpty && (
        <div className="bg-[#DFEDFF]/60 border border-[#C4DAFA] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#3A1F2B]">
              Your store ledger is currently empty
            </h2>
            <p className="text-xs text-[#171717]/80 max-w-2xl leading-relaxed">
              No products, sales, expenses, or investments have been recorded yet. Start by adding your first product or sales transaction, or load a starter retail dataset to evaluate reporting immediately.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="px-3.5 py-2 text-xs font-medium bg-white text-[#3A1F2B] border border-[#C4DAFA] rounded-lg hover:bg-[#F8F9FC] whitespace-nowrap cursor-pointer"
            >
              Add First Product
            </button>
            {user?.role === 'SUPERADMIN' && (
              <button
                type="button"
                onClick={handleSeedSample}
                disabled={seeding}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#3A1F2B] text-white rounded-lg hover:bg-[#2C1720] whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {seeding ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Database className="w-3.5 h-3.5" />
                )}
                <span>
                  {seeding ? 'Populating...' : 'Populate Sample Store Data'}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 8 Summary Metric Cards */}
      <section aria-label="Store performance summary">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* 1. Total Products */}
          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5 shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
            <div className="flex items-center justify-between text-xs font-medium text-[#8E8E8E]">
              <span>Total Products</span>
              <Package className="w-4 h-4 text-[#8E8E8E]" />
            </div>
            <p className="mt-2.5 text-2xl font-semibold text-[#171717] font-mono tabular-nums">
              {summary.totalProducts}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">
              {summary.hasAnyProducts
                ? 'Active catalog SKUs'
                : 'No products recorded'}
            </p>
          </div>

          {/* 2. Available Products */}
          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5 shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
            <div className="flex items-center justify-between text-xs font-medium text-[#8E8E8E]">
              <span>Available Products</span>
              <PackageCheck className="w-4 h-4 text-[#15803D]" />
            </div>
            <p className="mt-2.5 text-2xl font-semibold text-[#171717] font-mono tabular-nums">
              {summary.availableProducts}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">
              {summary.outOfStockCount > 0
                ? `${summary.outOfStockCount} out of stock`
                : 'In stock & non-expired'}
            </p>
          </div>

          {/* 3. Daily Sales */}
          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5 shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
            <div className="flex items-center justify-between text-xs font-medium text-[#8E8E8E]">
              <span>Daily Sales</span>
              <TrendingUp className="w-4 h-4 text-[#3A1F2B]" />
            </div>
            <p className="mt-2.5 text-2xl font-semibold text-[#171717] font-mono tabular-nums">
              {summary.hasAnySales ? formatPHP(summary.dailySales) : '—'}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">
              {summary.hasAnySales
                ? `Recorded ${formatManilaDate(summary.manilaToday)}`
                : 'No sales recorded yet'}
            </p>
          </div>

          {/* 4. Weekly Sales */}
          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5 shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
            <div className="flex items-center justify-between text-xs font-medium text-[#8E8E8E]">
              <span>Weekly Sales</span>
              <TrendingUp className="w-4 h-4 text-[#3A1F2B]" />
            </div>
            <p className="mt-2.5 text-2xl font-semibold text-[#171717] font-mono tabular-nums">
              {summary.hasAnySales ? formatPHP(summary.weeklySales) : '—'}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">
              {summary.hasAnySales
                ? 'Current week (Mon–Sun)'
                : 'No sales recorded yet'}
            </p>
          </div>

          {/* 5. Monthly Sales */}
          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5 shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
            <div className="flex items-center justify-between text-xs font-medium text-[#8E8E8E]">
              <span>Monthly Sales</span>
              <DollarSign className="w-4 h-4 text-[#3A1F2B]" />
            </div>
            <p className="mt-2.5 text-2xl font-semibold text-[#3A1F2B] font-mono tabular-nums">
              {summary.hasAnySales ? formatPHP(summary.monthlySales) : '—'}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">
              {summary.hasAnySales
                ? 'Current calendar month'
                : 'No sales recorded yet'}
            </p>
          </div>

          {/* 6. Total Inventory Value */}
          <div className="bg-[#DFEDFF]/45 border border-[#C4DAFA] rounded-xl p-5 shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
            <div className="flex items-center justify-between text-xs font-medium text-[#3A1F2B]">
              <span>Total Inventory Value</span>
              <Package className="w-4 h-4 text-[#3A1F2B]" />
            </div>
            <p className="mt-2.5 text-2xl font-semibold text-[#3A1F2B] font-mono tabular-nums">
              {summary.hasAnyProducts
                ? formatPHP(summary.totalInventoryValue)
                : '—'}
            </p>
            <p className="mt-1 text-xs text-[#3A1F2B]/75">
              Available qty × selling price (excludes expired)
            </p>
          </div>

          {/* 7. Products Expiring Soon */}
          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5 shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
            <div className="flex items-center justify-between text-xs font-medium text-[#8E8E8E]">
              <span>Products Expiring Soon</span>
              <AlertTriangle
                className={`w-4 h-4 ${
                  summary.expiringSoonCount > 0
                    ? 'text-[#B45309]'
                    : 'text-[#8E8E8E]'
                }`}
              />
            </div>
            <p
              className={`mt-2.5 text-2xl font-semibold font-mono tabular-nums ${
                summary.expiringSoonCount > 0
                  ? 'text-[#B45309]'
                  : 'text-[#171717]'
              }`}
            >
              {summary.expiringSoonCount}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">
              Within 10 days of expiration
            </p>
          </div>

          {/* 8. Expired Products */}
          <div className="bg-white border border-[#E8E8E8] rounded-xl p-5 shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
            <div className="flex items-center justify-between text-xs font-medium text-[#8E8E8E]">
              <span>Expired Products</span>
              <PackageX
                className={`w-4 h-4 ${
                  summary.expiredProductsCount > 0
                    ? 'text-[#B91C1C]'
                    : 'text-[#8E8E8E]'
                }`}
              />
            </div>
            <p
              className={`mt-2.5 text-2xl font-semibold font-mono tabular-nums ${
                summary.expiredProductsCount > 0
                  ? 'text-[#B91C1C]'
                  : 'text-[#171717]'
              }`}
            >
              {summary.expiredProductsCount}
            </p>
            <p className="mt-1 text-xs text-[#8E8E8E]">
              Marked unavailable for sales
            </p>
          </div>
        </div>
      </section>

      {/* Monthly Sales Chart (Recharts) */}
      <section className="bg-white border border-[#E8E8E8] rounded-xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-base font-semibold text-[#171717]">
              Monthly Sales Performance
            </h2>
            <p className="text-xs text-[#8E8E8E] mt-0.5">
              12-month revenue trend in Philippine Peso (PHP) sourced directly from ledger records
            </p>
          </div>

          <div className="inline-flex items-center p-1 bg-[#F8F9FC] border border-[#E8E8E8] rounded-lg self-start">
            <button
              type="button"
              onClick={() => setChartMode('sales')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                chartMode === 'sales'
                  ? 'bg-[#3A1F2B] text-white'
                  : 'text-[#8E8E8E] hover:text-[#171717]'
              }`}
            >
              Sales Trend
            </button>
            <button
              type="button"
              onClick={() => setChartMode('comparison')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                chartMode === 'comparison'
                  ? 'bg-[#3A1F2B] text-white'
                  : 'text-[#8E8E8E] hover:text-[#171717]'
              }`}
            >
              Sales vs Expenses
            </button>
          </div>
        </div>

        {!summary.hasAnySales && !summary.hasAnyExpenses ? (
          <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-[#E8E8E8] rounded-lg bg-[#F8F9FC]/60 p-6">
            <TrendingUp className="w-7 h-7 text-[#8E8E8E] mb-2" />
            <p className="text-sm font-medium text-[#171717]">
              No monthly financial data recorded yet
            </p>
            <p className="text-xs text-[#8E8E8E] mt-1 max-w-md">
              Record daily sales or expenses in the Investment &amp; Finance module to generate live monthly visualizations.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('finance')}
              className="mt-4 px-3.5 py-2 text-xs font-medium text-white bg-[#3A1F2B] rounded-lg hover:bg-[#2C1720] cursor-pointer"
            >
              Record First Transaction
            </button>
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={summary.monthlySeries}
                margin={{ top: 8, right: 12, left: 8, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E8E8E8" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#8E8E8E', fontSize: 11 }}
                  axisLine={{ stroke: '#E8E8E8' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#8E8E8E', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={72}
                  tickFormatter={(val: number) =>
                    val >= 1000 ? `₱${(val / 1000).toFixed(0)}k` : `₱${val}`
                  }
                />
                <Tooltip
                  cursor={{ fill: '#DFEDFF', fillOpacity: 0.35 }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    return (
                      <div className="bg-white border border-[#E8E8E8] rounded-lg shadow-lg px-3.5 py-2.5 text-xs">
                        <p className="font-semibold text-[#171717] mb-1.5">{label}</p>
                        {payload.map((entry) => (
                          <div
                            key={String(entry.dataKey)}
                            className="flex items-center justify-between gap-4 py-0.5"
                          >
                            <span className="text-[#8E8E8E]">{entry.name}:</span>
                            <span className="font-mono font-semibold text-[#171717] tabular-nums">
                              {formatPHP(Number(entry.value ?? 0))}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="totalSales"
                  name="Monthly Sales"
                  fill="#3A1F2B"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                />
                {chartMode === 'comparison' && (
                  <Bar
                    dataKey="totalExpenses"
                    name="Monthly Expenses"
                    fill="#93B8E8"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Product Expiration Alert Table */}
      <section className="bg-white border border-[#E8E8E8] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
        <div className="px-5 sm:px-6 py-4 border-b border-[#E8E8E8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#171717]">
              Product Expiration Alerts
            </h2>
            <p className="text-xs text-[#8E8E8E] mt-0.5">
              Items expiring within 10 days or already expired under Asia/Manila store calendar
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('products')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#3A1F2B] bg-[#DFEDFF] hover:bg-[#CFE3FE] rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            <span>View All Products</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {summary.expirationAlerts.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#171717]">
              {summary.hasAnyProducts
                ? 'All active inventory items have more than 10 days remaining'
                : 'No products in inventory yet'}
            </p>
            <p className="text-xs text-[#8E8E8E] mt-1">
              {summary.hasAnyProducts
                ? 'Automatic expiration monitoring checks all items daily against Asia/Manila time.'
                : 'Add products to begin automatic expiration monitoring.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E8E8E8] bg-[#F8F9FC] text-[11px] font-semibold text-[#8E8E8E] uppercase tracking-wider">
                  <th className="py-3 px-5">Product Name</th>
                  <th className="py-3 px-4 text-right">Quantity</th>
                  <th className="py-3 px-4 text-right">Selling Price</th>
                  <th className="py-3 px-4">Expiration Date</th>
                  <th className="py-3 px-4 text-right">Days Remaining</th>
                  <th className="py-3 px-4">Expiration Status</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8] text-sm">
                {summary.expirationAlerts.map((item) => {
                  const isExpired = item.expirationStatus === 'EXPIRED';
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[#F8F9FC]/70 transition-colors"
                    >
                      <td className="py-3.5 px-5">
                        <p className="font-medium text-[#171717]">{item.name}</p>
                        <p className="text-xs text-[#8E8E8E] font-mono">
                          {item.productCode}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#171717]">
                        {item.quantity}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#171717]">
                        {formatPHP(item.sellingPrice)}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-[#171717]">
                        {formatManilaDate(item.expirationDate)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs">
                        {isExpired ? (
                          <span className="text-[#B91C1C] font-medium">
                            {item.daysRemaining === 0
                              ? 'Expires today (0d)'
                              : `${Math.abs(item.daysRemaining)}d overdue`}
                          </span>
                        ) : (
                          <span className="text-[#B45309] font-medium">
                            {item.daysRemaining} day{item.daysRemaining === 1 ? '' : 's'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusIndicator
                          tone={isExpired ? 'danger' : 'warning'}
                          label={isExpired ? 'Expired' : 'Expiring Soon'}
                        />
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => onNavigate('products')}
                          className="px-2.5 py-1 text-xs font-medium text-[#3A1F2B] border border-[#E8E8E8] rounded-md hover:bg-[#DFEDFF] hover:border-[#C4DAFA] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
