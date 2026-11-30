import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  Loader2,
  Package,
  Plus,
  Search,
} from 'lucide-react';
import {
  computeExpirationState,
  formatManilaDate,
  formatManilaTimestamp,
  formatPHP,
  getManilaToday,
  isValidYYYYMMDD,
} from '../../shared/manilaTime';
import type { ExpirationStatus, ProductRecord } from '../../shared/types';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Modal } from '../components/ui/Modal';
import { TableSkeleton } from '../components/ui/Skeleton';
import { StatusIndicator } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';

type FilterMode = 'ALL' | ExpirationStatus | 'OUT_OF_STOCK';
type SortKey = 'updated' | 'expiration' | 'name' | 'quantity' | 'price';
type ProductPdfDatePreset = 'ALL' | 'WEEK' | 'MONTH' | 'CUSTOM';
const PRODUCTS_PAGE_SIZE = 10;

export function ProductsPage({
  onProductsChanged,
}: {
  onProductsChanged?: () => void;
}) {
  const { user, subscribeSync } = useAuth();
  const { showToast } = useToast();

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [manilaToday, setManilaToday] = useState(getManilaToday());
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterMode>('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('updated');
  const [currentPage, setCurrentPage] = useState(1);
  const [pdfExportOpen, setPdfExportOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfDateFrom, setPdfDateFrom] = useState('');
  const [pdfDateTo, setPdfDateTo] = useState('');
  const [pdfDatePreset, setPdfDatePreset] = useState<ProductPdfDatePreset>('ALL');

  // Add / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRecord | null>(null);
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0.00');
  const [expirationDate, setExpirationDate] = useState(getManilaToday());
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // View modal
  const [viewingProduct, setViewingProduct] = useState<ProductRecord | null>(null);

  // Archive (soft delete) confirmation
  const [archivingProduct, setArchivingProduct] = useState<ProductRecord | null>(
    null
  );

  const loadProducts = useCallback(async () => {
    try {
      const res = await apiRequest<{
        manilaToday: string;
        products: ProductRecord[];
      }>('/api/products');
      setProducts(res.products);
      setManilaToday(res.manilaToday);
    } catch (err) {
      showToast(
        'Failed to load products',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadProducts();
    return subscribeSync((topics) => {
      if (topics.includes('products')) {
        void loadProducts();
      }
    });
  }, [loadProducts, subscribeSync]);

  // Automatic date-change monitor every 60s for Asia/Manila calendar boundary
  useEffect(() => {
    const timer = window.setInterval(() => {
      const currentManila = getManilaToday();
      if (currentManila !== manilaToday) {
        void loadProducts();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [manilaToday, loadProducts]);

  const openAddModal = () => {
    setEditingProduct(null);
    setName('');
    setQuantity('0');
    setSellingPrice('0.00');
    setExpirationDate(manilaToday);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (product: ProductRecord) => {
    setEditingProduct(product);
    setName(product.name);
    setQuantity(String(product.quantity));
    setSellingPrice(String(product.sellingPrice));
    setExpirationDate(product.expirationDate);
    setFormError(null);
    setFormOpen(true);
  };

  const previewExpState = useMemo(() => {
    if (!isValidYYYYMMDD(expirationDate)) return null;
    const qty = Number.isInteger(Number(quantity)) ? Number(quantity) : 0;
    return computeExpirationState(expirationDate, Math.max(0, qty), manilaToday);
  }, [expirationDate, quantity, manilaToday]);

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (name.trim().length < 2) {
      setFormError('Product name must be at least 2 characters.');
      return;
    }
    const parsedQty = Number(quantity);
    if (!Number.isInteger(parsedQty) || parsedQty < 0) {
      setFormError('Quantity must be a non-negative whole number.');
      return;
    }
    const parsedPrice = Number(sellingPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setFormError('Selling price cannot be negative.');
      return;
    }
    if (!isValidYYYYMMDD(expirationDate)) {
      setFormError('Please select a valid expiration date.');
      return;
    }

    setSaving(true);
    try {
      if (editingProduct) {
        await apiRequest(`/api/products/${editingProduct.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: name.trim(),
            quantity: parsedQty,
            sellingPrice: parsedPrice,
            expirationDate,
          }),
        });
        showToast('Product updated', 'success', `${name.trim()} has been saved.`);
      } else {
        await apiRequest('/api/products', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            quantity: parsedQty,
            sellingPrice: parsedPrice,
            expirationDate,
          }),
        });
        showToast('Product added', 'success', `${name.trim()} added to inventory.`);
      }
      setFormOpen(false);
      await loadProducts();
      onProductsChanged?.();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save product.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveProduct = async (reason?: string) => {
    if (!archivingProduct) return;
    try {
      await apiRequest(`/api/products/${archivingProduct.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason }),
      });
      showToast(
        'Product archived',
        'info',
        `${archivingProduct.name} was moved to the Archive.`
      );
      await loadProducts();
      onProductsChanged?.();
    } catch (err) {
      showToast(
        'Unable to archive product',
        'error',
        err instanceof Error ? err.message : undefined
      );
    }
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (statusFilter === 'OUT_OF_STOCK') {
        if (p.quantity > 0 || p.expirationStatus === 'EXPIRED') return false;
      } else if (statusFilter !== 'ALL') {
        if (p.expirationStatus !== statusFilter) return false;
      }
      if (q) {
        const hay = `${p.name} ${p.productCode} ${p.createdByName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'expiration':
          return a.expirationDate.localeCompare(b.expirationDate);
        case 'name':
          return a.name.localeCompare(b.name);
        case 'quantity':
          return b.quantity - a.quantity;
        case 'price':
          return b.sellingPrice - a.sellingPrice;
        case 'updated':
        default:
          return b.updatedAt - a.updatedAt;
      }
    });
    return list;
  }, [products, search, statusFilter, sortBy]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, sortBy]);

  const pageCount = Math.max(1, Math.ceil(filteredProducts.length / PRODUCTS_PAGE_SIZE));
  const activePage = Math.min(currentPage, pageCount);
  const visibleProducts = filteredProducts.slice(
    (activePage - 1) * PRODUCTS_PAGE_SIZE,
    activePage * PRODUCTS_PAGE_SIZE
  );

  const pdfRangeInvalid = Boolean(
    pdfDateFrom && pdfDateTo && pdfDateFrom > pdfDateTo
  );
  const productsForPdf = useMemo(() => {
    if (pdfRangeInvalid) return [];
    return filteredProducts.filter((product) => {
      if (pdfDateFrom && product.expirationDate < pdfDateFrom) return false;
      if (pdfDateTo && product.expirationDate > pdfDateTo) return false;
      return true;
    });
  }, [filteredProducts, pdfDateFrom, pdfDateTo, pdfRangeInvalid]);

  const applyPdfDatePreset = (preset: ProductPdfDatePreset) => {
    setPdfDatePreset(preset);
    const today = manilaToday;
    if (preset === 'ALL') {
      setPdfDateFrom('');
      setPdfDateTo('');
      return;
    }
    if (preset === 'WEEK' || preset === 'MONTH') {
      const [year, month, day] = today.split('-').map(Number);
      const endOffset = preset === 'WEEK' ? 6 : 29;
      const endDate = new Date(Date.UTC(year, month - 1, day + endOffset));
      setPdfDateFrom(today);
      setPdfDateTo(endDate.toISOString().slice(0, 10));
    }
  };

  const handleExportProductsPdf = async () => {
    if (pdfRangeInvalid) return;
    if (productsForPdf.length === 0) {
      showToast('No products to export', 'info', 'There are no products in this expiration date range.');
      return;
    }

    setExportingPdf(true);
    try {
      const { downloadProductsPdf } = await import('../lib/productsPdf');
      const periodLabel =
        pdfDateFrom || pdfDateTo
          ? `${pdfDateFrom ? formatManilaDate(pdfDateFrom) : 'Beginning'} - ${
              pdfDateTo ? formatManilaDate(pdfDateTo) : 'Present'
            }`
          : 'All product expiration dates';
      await downloadProductsPdf({
        rows: productsForPdf,
        periodLabel,
        preparedBy: user?.fullName ?? 'Store administrator',
      });
      setPdfExportOpen(false);
      showToast(
        'Product PDF downloaded',
        'success',
        `${productsForPdf.length} products exported.`
      );
    } catch (err) {
      showToast(
        'PDF export failed',
        'error',
        err instanceof Error ? err.message : 'Unable to create the product report.'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs text-[#8E8E8E]">
            Asia/Manila calendar baseline: <strong className="text-[#171717]">{formatManilaDate(manilaToday)}</strong> · Products expiring today or earlier are marked unavailable
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setPdfExportOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E8E8E8] bg-white px-4 py-2 text-sm font-medium text-[#3A1F2B] transition-colors hover:border-[#B89976] hover:bg-[#FCFAFB] whitespace-nowrap cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#3A1F2B] hover:bg-[#2C1720] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-[#E8E8E8] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#8E8E8E] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name or ID..."
            className="w-full pl-9 pr-3.5 py-2 text-sm bg-[#F8F9FC] border border-[#E8E8E8] rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center p-1 bg-[#F8F9FC] border border-[#E8E8E8] rounded-lg">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'AVAILABLE', label: 'Available' },
                { id: 'EXPIRING_SOON', label: 'Expiring Soon' },
                { id: 'EXPIRED', label: 'Expired' },
                { id: 'OUT_OF_STOCK', label: 'Out of Stock' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-[#3A1F2B] text-white'
                    : 'text-[#8E8E8E] hover:text-[#171717]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-[#E8E8E8] rounded-lg text-xs">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#8E8E8E]" />
            <select
              aria-label="Sort products"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
            >
              <option value="updated">Sort: Recently Updated</option>
              <option value="expiration">Sort: Earliest Expiration</option>
              <option value="name">Sort: Product Name</option>
              <option value="quantity">Sort: Highest Quantity</option>
              <option value="price">Sort: Highest Price</option>
            </select>
          </div>
        </div>
      </div>

      {/* Product Table */}
      {loading ? (
        <TableSkeleton rows={6} cols={7} />
      ) : filteredProducts.length === 0 ? (
        <div className="bg-white border border-[#E8E8E8] rounded-xl p-10 text-center">
          <Package className="w-8 h-8 text-[#8E8E8E] mx-auto mb-2.5" />
          <h2 className="text-sm font-semibold text-[#171717]">
            {products.length === 0
              ? 'No products in inventory yet'
              : 'No matching products'}
          </h2>
          <p className="text-xs text-[#8E8E8E] mt-1">
            {products.length === 0
              ? 'Add your first store product to begin tracking stock valuation and expiration alerts.'
              : 'Adjust your search query or expiration filter to view products.'}
          </p>
          {products.length === 0 && (
            <button
              type="button"
              onClick={openAddModal}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#3A1F2B] rounded-lg hover:bg-[#2C1720] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add First Product</span>
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-[#E8E8E8] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(23,23,23,0.03)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E8E8E8] bg-[#F8F9FC] text-[11px] font-semibold text-[#8E8E8E] uppercase tracking-wider">
                  <th className="py-3 px-5">Product ID &amp; Name</th>
                  <th className="py-3 px-4 text-right">Quantity</th>
                  <th className="py-3 px-4 text-right">Selling Price</th>
                  <th className="py-3 px-4">Expiration Date</th>
                  <th className="py-3 px-4 text-right">Days Left</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Updated</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8E8] text-sm">
                {visibleProducts.map((p) => {
                  const tone =
                    p.expirationStatus === 'EXPIRED'
                      ? 'danger'
                      : p.expirationStatus === 'EXPIRING_SOON'
                        ? 'warning'
                        : p.quantity === 0
                          ? 'neutral'
                          : 'success';

                  return (
                    <tr
                      key={p.id}
                      className={`hover:bg-[#F8F9FC]/70 transition-colors ${
                        p.expirationStatus === 'EXPIRED' ? 'bg-[#FEF2F2]/25' : ''
                      }`}
                    >
                      <td className="py-3.5 px-5">
                        <p className="font-medium text-[#171717]">{p.name}</p>
                        <p className="text-xs text-[#8E8E8E] font-mono mt-0.5">
                          {p.productCode}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#171717]">
                        {p.quantity}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#171717]">
                        {formatPHP(p.sellingPrice)}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-[#171717]">
                        {formatManilaDate(p.expirationDate)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs">
                        {p.daysRemaining <= 0 ? (
                          <span className="text-[#B91C1C] font-medium">
                            {p.daysRemaining === 0
                              ? '0d (Today)'
                              : `${p.daysRemaining}d`}
                          </span>
                        ) : (
                          <span
                            className={
                              p.daysRemaining <= 10
                                ? 'text-[#B45309] font-medium'
                                : 'text-[#171717]'
                            }
                          >
                            {p.daysRemaining}d
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusIndicator tone={tone} label={p.productStatus} />
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#8E8E8E]">
                        <p className="text-[#171717]">
                          {formatManilaTimestamp(p.updatedAt).date}
                        </p>
                        <p className="truncate max-w-[140px]">
                          by {p.updatedByName}
                        </p>
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setViewingProduct(p)}
                            aria-label={`View ${p.name}`}
                            className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#171717] hover:bg-[#F8F9FC] transition-colors cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            aria-label={`Edit ${p.name}`}
                            className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#3A1F2B] hover:bg-[#DFEDFF]/60 transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setArchivingProduct(p)}
                            aria-label={`Archive ${p.name}`}
                            className="p-1.5 rounded-md text-[#8E8E8E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-3 border-t border-[#EEE9EC] bg-gradient-to-r from-white to-[#FCFAFB] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <p className="text-xs text-[#8E8E8E]">
              Showing{' '}
              <span className="font-semibold tabular-nums text-[#5F4A54]">
                {(activePage - 1) * PRODUCTS_PAGE_SIZE + 1}
                {'–'}
                {Math.min(activePage * PRODUCTS_PAGE_SIZE, filteredProducts.length)}
              </span>{' '}
              of {filteredProducts.length} {filteredProducts.length === 1 ? 'product' : 'products'}
              <span className="mx-1.5 text-[#D2C7CC]">·</span>
              10 per page
            </p>
            <nav className="flex items-center gap-2 self-end sm:self-auto" aria-label="Product table pages">
              <button
                type="button"
                onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                disabled={activePage <= 1}
                aria-label="Previous product page"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E0E4] bg-white text-[#5F4A54] shadow-sm transition hover:border-[#C9B4BF] hover:bg-[#F8F3F5] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#E8E0E4] disabled:hover:bg-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-16 rounded-lg bg-[#F7F2F4] px-3 py-2 text-center text-xs font-semibold tabular-nums text-[#3A1F2B]">
                {activePage} / {pageCount}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))}
                disabled={activePage >= pageCount}
                aria-label="Next product page"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E0E4] bg-white text-[#5F4A54] shadow-sm transition hover:border-[#C9B4BF] hover:bg-[#F8F3F5] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#E8E0E4] disabled:hover:bg-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </nav>
          </div>
        </div>
      )}

      <Modal
        open={pdfExportOpen}
        onClose={() => setPdfExportOpen(false)}
        title="Export product report"
        subtitle="Choose the expiration date range for your premium PDF."
        maxWidthClass="max-w-2xl"
      >
        <section className="rounded-2xl border border-[#E9E0E4] bg-gradient-to-br from-[#FCFAFB] to-[#F7F1F4] p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#3A1F2B] text-white shadow-sm">
              <CalendarDays className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-[#321B27]">Expiration date range</h3>
              <p className="mt-1 text-xs text-[#8E8E8E]">
                Select which products to include by their expiration date.
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {(
              [
                { id: 'ALL', label: 'All dates' },
                { id: 'WEEK', label: 'Next 7 days' },
                { id: 'MONTH', label: 'Next 30 days' },
                { id: 'CUSTOM', label: 'Custom range' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPdfDatePreset(preset.id)}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                  pdfDatePreset === preset.id
                    ? 'border-[#3A1F2B] bg-[#3A1F2B] text-white shadow-sm'
                    : 'border-[#E6DDE1] bg-white/80 text-[#6E5B64] hover:border-[#B89976] hover:text-[#3A1F2B]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[#8E7D86]">
                Expiration from
              </span>
              <input
                type="date"
                value={pdfDateFrom}
                onChange={(event) => {
                  setPdfDateFrom(event.target.value);
                  setPdfDatePreset('CUSTOM');
                }}
                className="w-full rounded-lg border border-[#E8E0E4] bg-white px-3 py-2.5 text-sm text-[#321B27] shadow-sm outline-none transition focus:border-[#8D6878] focus:ring-2 focus:ring-[#3A1F2B]/10"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[#8E7D86]">
                Expiration to
              </span>
              <input
                type="date"
                value={pdfDateTo}
                onChange={(event) => {
                  setPdfDateTo(event.target.value);
                  setPdfDatePreset('CUSTOM');
                }}
                className="w-full rounded-lg border border-[#E8E0E4] bg-white px-3 py-2.5 text-sm text-[#321B27] shadow-sm outline-none transition focus:border-[#8D6878] focus:ring-2 focus:ring-[#3A1F2B]/10"
              />
            </label>
          </div>

          {pdfRangeInvalid && (
            <p role="alert" className="mt-2 text-xs font-medium text-[#B91C1C]">
              The start date must be before or the same as the end date.
            </p>
          )}
        </section>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-[#E8E0E4] bg-white p-3.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8E7D86]">
              Products
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-[#321B27]">
              {productsForPdf.length}
            </p>
          </div>
          <div className="rounded-xl border border-[#E8E0E4] bg-white p-3.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8E7D86]">
              Total units
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-[#321B27]">
              {productsForPdf.reduce((sum, product) => sum + product.quantity, 0)}
            </p>
          </div>
          <div className="rounded-xl border border-[#E8E0E4] bg-white p-3.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8E7D86]">
              Current retail value
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-[#321B27]">
              {formatPHP(
                productsForPdf.reduce(
                  (sum, product) => sum + product.quantity * product.sellingPrice,
                  0
                )
              )}
            </p>
          </div>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-[#8E8E8E]">
          The report includes active products matching the selected expiration dates and current search/status filters. It includes the Store Stock &amp; Ledger logo, product status, stock totals, and page numbers.
        </p>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#EEE8EB] pt-4">
          <button
            type="button"
            onClick={() => setPdfExportOpen(false)}
            disabled={exportingPdf}
            className="rounded-lg border border-[#E8E8E8] bg-white px-4 py-2 text-sm font-medium text-[#6E5B64] hover:bg-[#F8F9FC] disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleExportProductsPdf()}
            disabled={exportingPdf || productsForPdf.length === 0 || pdfRangeInvalid}
            className="inline-flex items-center gap-2 rounded-lg bg-[#3A1F2B] px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#2C1720] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>{exportingPdf ? 'Preparing PDF...' : 'Download PDF'}</span>
          </button>
        </div>
      </Modal>

      {/* Add / Edit Product Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingProduct ? 'Edit Product' : 'Add New Product'}
        subtitle="Expiration status is automatically monitored using Asia/Manila time."
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
              {formError}
            </div>
          )}

          <div>
            <label
              htmlFor="prod-name"
              className="block text-xs font-medium text-[#171717] mb-1.5"
            >
              Product Name
            </label>
            <input
              id="prod-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Artisan Drip Coffee Blend 250g"
              className="w-full px-3.5 py-2 text-sm bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="prod-qty"
                className="block text-xs font-medium text-[#171717] mb-1.5"
              >
                Quantity
              </label>
              <input
                id="prod-qty"
                type="number"
                min={0}
                step={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
              />
            </div>

            <div>
              <label
                htmlFor="prod-price"
                className="block text-xs font-medium text-[#171717] mb-1.5"
              >
                Selling Price (PHP)
              </label>
              <input
                id="prod-price"
                type="number"
                min={0}
                step="0.01"
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="prod-exp"
              className="block text-xs font-medium text-[#171717] mb-1.5"
            >
              Expiration Date
            </label>
            <input
              id="prod-exp"
              type="date"
              required
              value={expirationDate}
              onChange={(e) => setExpirationDate(e.target.value)}
              className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-[#E8E8E8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#3A1F2B]/20 focus:border-[#3A1F2B]"
            />
            {previewExpState && (
              <div className="mt-2 flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-[#F8F9FC] border border-[#E8E8E8]">
                <span className="text-[#8E8E8E]">Computed Store Status:</span>
                <StatusIndicator
                  tone={
                    previewExpState.expirationStatus === 'EXPIRED'
                      ? 'danger'
                      : previewExpState.expirationStatus === 'EXPIRING_SOON'
                        ? 'warning'
                        : 'success'
                  }
                  label={`${previewExpState.productStatus} (${previewExpState.daysRemaining}d)`}
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E8E8E8]">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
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
              <span>{editingProduct ? 'Save Changes' : 'Add Product'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* View Product Details Modal */}
      <Modal
        open={Boolean(viewingProduct)}
        onClose={() => setViewingProduct(null)}
        title={viewingProduct?.name ?? 'Product Details'}
        subtitle={viewingProduct?.productCode}
      >
        {viewingProduct && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-4 p-4 rounded-lg bg-[#F8F9FC] border border-[#E8E8E8]">
              <div>
                <p className="text-xs text-[#8E8E8E]">Quantity in Stock</p>
                <p className="text-base font-semibold font-mono tabular-nums text-[#171717] mt-0.5">
                  {viewingProduct.quantity}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#8E8E8E]">Selling Price</p>
                <p className="text-base font-semibold font-mono tabular-nums text-[#171717] mt-0.5">
                  {formatPHP(viewingProduct.sellingPrice)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#8E8E8E]">Expiration Date</p>
                <p className="text-sm font-mono tabular-nums text-[#171717] mt-0.5">
                  {formatManilaDate(viewingProduct.expirationDate)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#8E8E8E]">Stock Valuation</p>
                <p className="text-sm font-mono tabular-nums text-[#171717] mt-0.5">
                  {viewingProduct.expirationStatus === 'EXPIRED'
                    ? '₱0.00 (Excluded · Expired)'
                    : formatPHP(
                        viewingProduct.quantity * viewingProduct.sellingPrice
                      )}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between py-2 border-b border-[#E8E8E8]">
              <span className="text-xs text-[#8E8E8E]">Expiration Status</span>
              <StatusIndicator
                tone={
                  viewingProduct.expirationStatus === 'EXPIRED'
                    ? 'danger'
                    : viewingProduct.expirationStatus === 'EXPIRING_SOON'
                      ? 'warning'
                      : 'success'
                }
                label={viewingProduct.productStatus}
              />
            </div>

            <div className="space-y-2 text-xs text-[#8E8E8E]">
              <div className="flex justify-between">
                <span>Created By</span>
                <span className="text-[#171717] font-medium">
                  {viewingProduct.createdByName} ·{' '}
                  {formatManilaTimestamp(viewingProduct.createdAt).date}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Last Updated By</span>
                <span className="text-[#171717] font-medium">
                  {viewingProduct.updatedByName} ·{' '}
                  {formatManilaTimestamp(viewingProduct.updatedAt).date}{' '}
                  {formatManilaTimestamp(viewingProduct.updatedAt).time}
                </span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Soft Delete / Archive Confirmation */}
      <ConfirmDialog
        open={Boolean(archivingProduct)}
        onClose={() => setArchivingProduct(null)}
        onConfirm={handleArchiveProduct}
        title="Archive Product"
        description={`"${archivingProduct?.name}" will be removed from active inventory and moved to the Archive recovery center.`}
        confirmLabel="Move to Archive"
        requireReason
        reasonLabel="Deletion / Archive Reason (optional)"
        reasonPlaceholder="e.g. Damaged packaging, discontinued SKU, expired stock..."
      />
    </div>
  );
}
