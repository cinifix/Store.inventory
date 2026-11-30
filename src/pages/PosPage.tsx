import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Minus,
  Package,
  Plus,
  RotateCcw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { formatManilaDate, formatPHP, getManilaToday } from '../../shared/manilaTime';
import type { ProductRecord, SaleRecord } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';

interface CartLine {
  product: ProductRecord;
  quantity: number;
}

interface PosCheckoutResponse {
  receiptCode: string;
  total: number;
  sales: SaleRecord[];
}

const PRODUCTS_PER_PAGE = 10;

function productAvailability(product: ProductRecord): {
  label: string;
  className: string;
  canSell: boolean;
} {
  if (product.expirationStatus === 'EXPIRED') {
    return {
      label: 'Expired',
      className: 'bg-[#FEF2F2] text-[#B91C1C] ring-[#FECACA]',
      canSell: false,
    };
  }
  if (product.quantity <= 0) {
    return {
      label: 'Out of stock',
      className: 'bg-[#F4F4F5] text-[#71717A] ring-[#E4E4E7]',
      canSell: false,
    };
  }
  if (product.sellingPrice <= 0) {
    return {
      label: 'Price required',
      className: 'bg-[#FFF7ED] text-[#C2410C] ring-[#FED7AA]',
      canSell: false,
    };
  }
  if (product.expirationStatus === 'EXPIRING_SOON') {
    return {
      label: 'Expiring soon',
      className: 'bg-[#FFF7ED] text-[#B45309] ring-[#FED7AA]',
      canSell: true,
    };
  }
  return {
    label: 'Available',
    className: 'bg-[#F0FDF4] text-[#15803D] ring-[#BBF7D0]',
    canSell: true,
  };
}

export function PosPage() {
  const { subscribeSync } = useAuth();
  const { showToast } = useToast();
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [checkingOut, setCheckingOut] = useState(false);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const checkoutInProgress = useRef(false);

  useEffect(() => {
    if (!cartModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCartModalOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [cartModalOpen]);

  const loadProducts = useCallback(async () => {
    try {
      const response = await apiRequest<{ products: ProductRecord[] }>(
        '/api/products'
      );
      setProducts(response.products);
      setCart((currentCart) =>
        currentCart.map((line) => {
          const updatedProduct = response.products.find(
            (product) => product.id === line.product.id
          );
          return updatedProduct ? { ...line, product: updatedProduct } : line;
        })
      );
    } catch (err) {
      showToast(
        'Could not load POS products',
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
      if (topics.includes('products')) void loadProducts();
    });
  }, [loadProducts, subscribeSync]);

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return products;
    return products.filter((product) =>
      `${product.name} ${product.productCode}`.toLowerCase().includes(query)
    );
  }, [products, search]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PRODUCTS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageProducts = filteredProducts.slice(
    (safePage - 1) * PRODUCTS_PER_PAGE,
    safePage * PRODUCTS_PER_PAGE
  );

  const cartUnits = useMemo(
    () => cart.reduce((sum, line) => sum + line.quantity, 0),
    [cart]
  );
  const cartTotal = useMemo(
    () =>
      cart.reduce(
        (sum, line) => sum + line.product.sellingPrice * line.quantity,
        0
      ),
    [cart]
  );
  const availableCount = useMemo(
    () => products.filter((product) => productAvailability(product).canSell).length,
    [products]
  );

  const addToCart = (product: ProductRecord) => {
    const availability = productAvailability(product);
    if (!availability.canSell) return;

    const existing = cart.find((line) => line.product.id === product.id);
    if (existing && existing.quantity >= product.quantity) {
      showToast('Stock limit reached', 'info', `Only ${product.quantity} unit(s) are available.`);
      return;
    }

    setCart((currentCart) => {
      const currentLine = currentCart.find((line) => line.product.id === product.id);
      if (!currentLine) return [...currentCart, { product, quantity: 1 }];
      return currentCart.map((line) =>
        line.product.id === product.id
          ? { product, quantity: line.quantity + 1 }
          : line
      );
    });
    setJustAddedId(product.id);
    window.setTimeout(() => {
      setJustAddedId((currentId) => (currentId === product.id ? null : currentId));
    }, 650);
  };

  const changeQuantity = (productId: string, change: number) => {
    const line = cart.find((item) => item.product.id === productId);
    if (!line) return;
    const nextQuantity = line.quantity + change;
    if (nextQuantity > line.product.quantity) {
      showToast(
        'Stock limit reached',
        'info',
        `Only ${line.product.quantity} unit(s) of ${line.product.name} are available.`
      );
      return;
    }
    if (nextQuantity <= 0) {
      setCart((currentCart) =>
        currentCart.filter((item) => item.product.id !== productId)
      );
      return;
    }
    setCart((currentCart) =>
      currentCart.map((item) =>
        item.product.id === productId ? { ...item, quantity: nextQuantity } : item
      )
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((currentCart) =>
      currentCart.filter((line) => line.product.id !== productId)
    );
  };

  const handleCheckout = async () => {
    if (cart.length === 0 || checkoutInProgress.current) return;
    checkoutInProgress.current = true;
    setCheckingOut(true);
    try {
      const result = await apiRequest<PosCheckoutResponse>(
        '/api/finance/pos/checkout',
        {
          method: 'POST',
          body: JSON.stringify({
            items: cart.map((line) => ({
              productId: line.product.id,
              quantity: line.quantity,
            })),
          }),
        }
      );
      setCart([]);
      setCartModalOpen(false);
      await loadProducts();
      showToast(
        'Sale completed',
        'success',
        `${result.receiptCode} · ${formatPHP(result.total)} recorded.`
      );
    } catch (err) {
      void loadProducts();
      showToast(
        'Checkout was not completed',
        'error',
        err instanceof Error ? err.message : 'Refresh stock and try again.'
      );
    } finally {
      checkoutInProgress.current = false;
      setCheckingOut(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <section className="relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-[#472637] via-[#3A1F2B] to-[#25141D] px-5 py-6 text-white shadow-[0_16px_40px_rgba(58,31,43,0.16)] sm:px-7 sm:py-7">
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-24 h-64 w-64 rounded-full bg-[#C7A77B]/15 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute bottom-[-7rem] right-1/3 h-48 w-48 rounded-full bg-[#DFEDFF]/10 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#F2E8EC]">
              <Sparkles className="h-3.5 w-3.5 text-[#D8B98F]" />
              Store checkout
            </div>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
              Point of Sale
            </h2>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-white/70">
              Search your live inventory, build a cart, and complete a stock-checked sale in one step.
            </p>
          </div>
          <div className="flex gap-3">
            <div className="min-w-28 rounded-xl border border-white/10 bg-white/5 px-4 py-3 backdrop-blur">
              <p className="text-[10px] font-medium uppercase tracking-wide text-white/60">Sellable items</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{availableCount}</p>
            </div>
            <div className="min-w-28 rounded-xl border border-white/10 bg-white/5 px-4 py-3 backdrop-blur">
              <p className="text-[10px] font-medium uppercase tracking-wide text-white/60">Store date</p>
              <p className="mt-1 text-sm font-semibold">{formatManilaDate(getManilaToday())}</p>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_370px]">
        <section className="overflow-hidden rounded-2xl border border-[#E8E8E8] bg-white shadow-[0_2px_10px_rgba(23,23,23,0.03)]">
          <div className="flex flex-col gap-4 border-b border-[#EEE9EC] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div>
              <h3 className="text-sm font-semibold text-[#171717]">Product catalog</h3>
              <p className="mt-1 text-xs text-[#8E8E8E]">
                {filteredProducts.length} matching {filteredProducts.length === 1 ? 'product' : 'products'}
              </p>
            </div>
            <label className="relative block w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A8A91]" />
              <input
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search product name or code..."
                aria-label="Search products"
                className="w-full rounded-xl border border-[#E8E0E4] bg-[#FCFAFB] py-2.5 pl-10 pr-3 text-sm text-[#321B27] outline-none transition placeholder:text-[#A799A0] focus:border-[#8D6878] focus:bg-white focus:ring-4 focus:ring-[#3A1F2B]/[0.06]"
              />
            </label>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-5 2xl:grid-cols-3">
              {Array.from({ length: PRODUCTS_PER_PAGE }).map((_, index) => (
                <div key={index} className="h-44 animate-pulse rounded-xl border border-[#EEE9EC] bg-[#FAF8F9]" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="flex min-h-72 flex-col items-center justify-center px-6 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5EFF2] text-[#735367]">
                <Package className="h-6 w-6" />
              </span>
              <h4 className="mt-4 text-sm font-semibold text-[#321B27]">
                {products.length === 0 ? 'No products in inventory' : 'No matching products'}
              </h4>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#8E8E8E]">
                {products.length === 0
                  ? 'Add products in the Products module and they will appear here automatically.'
                  : 'Try another product name or product code.'}
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-5 2xl:grid-cols-3">
                <AnimatePresence mode="popLayout">
                  {pageProducts.map((product) => {
                    const availability = productAvailability(product);
                    const inCart = cart.find((line) => line.product.id === product.id);
                    const added = justAddedId === product.id;
                    return (
                      <motion.article
                        key={product.id}
                        layout
                        initial={{ opacity: 0, y: 12 }}
                        animate={{
                          opacity: 1,
                          y: 0,
                          scale: added ? [1, 1.025, 1] : 1,
                        }}
                        exit={{ opacity: 0, scale: 0.97 }}
                        transition={{ duration: 0.22, ease: 'easeOut' }}
                        className={`group flex min-h-[178px] flex-col rounded-xl border p-4 transition-colors ${
                          added
                            ? 'border-[#B89976] bg-[#FCFAF7] shadow-[0_8px_24px_rgba(58,31,43,0.09)]'
                            : inCart
                              ? 'border-[#C9B4BF] bg-[#FEFCFD]'
                              : 'border-[#EEE9EC] bg-white hover:border-[#D5C7CE] hover:shadow-[0_6px_20px_rgba(58,31,43,0.06)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F6F0F3] to-[#EEE4E9] text-[#5A3548]">
                              <Package className="h-4.5 w-4.5" />
                            </span>
                            <div className="min-w-0">
                              <h4 className="truncate text-sm font-semibold text-[#21171C]" title={product.name}>
                                {product.name}
                              </h4>
                              <p className="mt-1 truncate font-mono text-[10px] tracking-wide text-[#94828B]">
                                {product.productCode}
                              </p>
                            </div>
                          </div>
                          <span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-semibold ring-1 ring-inset ${availability.className}`}>
                            {availability.label}
                          </span>
                        </div>

                        <div className="mt-auto flex items-end justify-between gap-3 pt-5">
                          <div>
                            <p className="text-[10px] font-medium uppercase tracking-wide text-[#A09198]">Unit price</p>
                            <p className="mt-1 font-mono text-base font-semibold tabular-nums text-[#3A1F2B]">
                              {formatPHP(product.sellingPrice)}
                            </p>
                            <p className="mt-1 text-[10px] text-[#8E8E8E]">
                              {product.quantity} in stock
                              {product.daysRemaining <= 10 && product.expirationStatus !== 'EXPIRED'
                                ? ` · expires ${formatManilaDate(product.expirationDate)}`
                                : ''}
                            </p>
                          </div>
                          <motion.button
                            type="button"
                            whileTap={availability.canSell ? { scale: 0.94 } : undefined}
                            onClick={() => addToCart(product)}
                            disabled={!availability.canSell}
                            aria-label={`Add ${product.name} to cart`}
                            className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:bg-[#F4F4F5] disabled:text-[#A1A1AA] ${
                              inCart
                                ? 'bg-[#F3EAF0] text-[#3A1F2B] hover:bg-[#EBDDE5]'
                                : 'bg-[#3A1F2B] text-white shadow-sm hover:bg-[#2C1720]'
                            }`}
                          >
                            {added || inCart ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                            <span>{inCart ? `In cart · ${inCart.quantity}` : 'Add'}</span>
                          </motion.button>
                        </div>
                      </motion.article>
                    );
                  })}
                </AnimatePresence>
              </div>

              <div className="flex flex-col gap-3 border-t border-[#EEE9EC] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <p className="text-xs text-[#8E8E8E]">
                  Showing{' '}
                  <span className="font-semibold text-[#5F4A54]">
                    {(safePage - 1) * PRODUCTS_PER_PAGE + 1}
                    {' - '}
                    {Math.min(safePage * PRODUCTS_PER_PAGE, filteredProducts.length)}
                  </span>{' '}
                  of {filteredProducts.length} products · 10 per page
                </p>
                <div className="flex items-center gap-2 self-end sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                    disabled={safePage <= 1}
                    aria-label="Previous product page"
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E0E4] bg-white text-[#5F4A54] transition hover:bg-[#F7F2F4] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-16 text-center text-xs font-medium tabular-nums text-[#5F4A54]">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                    disabled={safePage >= totalPages}
                    aria-label="Next product page"
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E0E4] bg-white text-[#5F4A54] transition hover:bg-[#F7F2F4] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        <aside className="hidden overflow-hidden rounded-2xl border border-[#E8E8E8] bg-white shadow-[0_8px_28px_rgba(58,31,43,0.06)] xl:sticky xl:top-24 xl:block">
          <div className="bg-gradient-to-r from-[#3A1F2B] to-[#513347] px-5 py-4 text-white">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <motion.span
                  animate={justAddedId ? { rotate: [0, -8, 8, 0], scale: [1, 1.12, 1] } : { rotate: 0, scale: 1 }}
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10"
                >
                  <ShoppingCart className="h-4.5 w-4.5" />
                </motion.span>
                <div>
                  <h3 className="text-sm font-semibold">Current sale</h3>
                  <p className="mt-0.5 text-[11px] text-white/65">
                    {cartUnits} {cartUnits === 1 ? 'item' : 'items'} in cart
                  </p>
                </div>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  aria-label="Clear cart"
                  className="rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex min-h-[270px] flex-col">
            {cart.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F6F0F3] text-[#765468]">
                  <ShoppingBag className="h-6 w-6" />
                </span>
                <h4 className="mt-4 text-sm font-semibold text-[#321B27]">Your cart is ready</h4>
                <p className="mt-1.5 max-w-[230px] text-xs leading-relaxed text-[#8E8E8E]">
                  Add a product from the catalog to start a sale.
                </p>
              </div>
            ) : (
              <div className="max-h-[420px] divide-y divide-[#F0EBEE] overflow-y-auto px-4">
                <AnimatePresence initial={false}>
                  {cart.map((line) => (
                    <motion.div
                      layout
                      key={line.product.id}
                      initial={{ opacity: 0, x: 18, scale: 0.97 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: 18, height: 0, marginTop: 0, marginBottom: 0 }}
                      transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                      className="py-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#21171C]">
                            {line.product.name}
                          </p>
                          <p className="mt-1 font-mono text-[10px] text-[#94828B]">
                            {formatPHP(line.product.sellingPrice)} each
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFromCart(line.product.id)}
                          aria-label={`Remove ${line.product.name} from cart`}
                          className="rounded-md p-1 text-[#A09198] transition hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3">
                        <div className="inline-flex items-center rounded-lg border border-[#E8E0E4] bg-[#FCFAFB] p-0.5">
                          <button
                            type="button"
                            onClick={() => changeQuantity(line.product.id, -1)}
                            aria-label={`Decrease ${line.product.name} quantity`}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-[#6E5B64] transition hover:bg-white hover:text-[#3A1F2B]"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <motion.span
                            key={line.quantity}
                            initial={{ scale: 0.8, opacity: 0.6 }}
                            animate={{ scale: 1, opacity: 1 }}
                            className="min-w-8 text-center text-xs font-semibold tabular-nums text-[#321B27]"
                          >
                            {line.quantity}
                          </motion.span>
                          <button
                            type="button"
                            onClick={() => changeQuantity(line.product.id, 1)}
                            disabled={line.quantity >= line.product.quantity}
                            aria-label={`Increase ${line.product.name} quantity`}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-[#6E5B64] transition hover:bg-white hover:text-[#3A1F2B] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                        <motion.p
                          key={(line.product.sellingPrice * line.quantity).toFixed(2)}
                          initial={{ y: 3, opacity: 0.65 }}
                          animate={{ y: 0, opacity: 1 }}
                          className="font-mono text-xs font-semibold tabular-nums text-[#3A1F2B]"
                        >
                          {formatPHP(line.product.sellingPrice * line.quantity)}
                        </motion.p>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>

          <div className="border-t border-[#EEE9EC] bg-[#FCFAFB] p-5">
            <div className="flex items-center justify-between text-xs text-[#8E8E8E]">
              <span>Subtotal</span>
              <span className="font-mono font-medium tabular-nums text-[#5F4A54]">{formatPHP(cartTotal)}</span>
            </div>
            <div className="mt-3 flex items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#321B27]">Total due</p>
                <p className="mt-1 text-[10px] text-[#9A8A91]">No additional tax applied</p>
              </div>
              <motion.p
                key={cartTotal.toFixed(2)}
                initial={{ y: 5, opacity: 0.6 }}
                animate={{ y: 0, opacity: 1 }}
                className="font-mono text-xl font-semibold tabular-nums tracking-tight text-[#3A1F2B]"
              >
                {formatPHP(cartTotal)}
              </motion.p>
            </div>
            <motion.button
              type="button"
              whileTap={cart.length > 0 && !checkingOut ? { scale: 0.985 } : undefined}
              onClick={() => void handleCheckout()}
              disabled={cart.length === 0 || checkingOut}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#3A1F2B] px-4 py-3 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(58,31,43,0.2)] transition hover:bg-[#2C1720] disabled:cursor-not-allowed disabled:bg-[#C9C2C6] disabled:shadow-none"
            >
              {checkingOut ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Processing sale...</span>
                </>
              ) : (
                <>
                  <span>Complete sale</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </motion.button>
            <p className="mt-3 text-center text-[10px] leading-relaxed text-[#9A8A91]">
              Stock is rechecked before checkout. All cart items are recorded together.
            </p>
          </div>
        </aside>
      </div>

      <div className="fixed bottom-5 right-5 z-40 xl:hidden">
        <motion.button
          type="button"
          whileTap={{ scale: 0.94 }}
          onClick={() => setCartModalOpen(true)}
          aria-label={`Open current sale, ${cartUnits} ${cartUnits === 1 ? 'item' : 'items'}, total ${formatPHP(cartTotal)}`}
          className="relative flex h-14 items-center gap-2.5 rounded-full bg-[#3A1F2B] px-5 text-white shadow-[0_12px_32px_rgba(58,31,43,0.32)] ring-1 ring-white/20 transition hover:bg-[#2C1720]"
        >
          <ShoppingCart className="h-5 w-5" />
          <span className="text-sm font-semibold">{formatPHP(cartTotal)}</span>
          <span className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-[#F8F9FC] bg-[#D8B98F] px-1 text-[10px] font-bold text-[#321B27]">
            {cartUnits > 99 ? '99+' : cartUnits}
          </span>
        </motion.button>
      </div>

      <AnimatePresence>
        {cartModalOpen && (
          <motion.div
            className="fixed inset-0 z-50 flex items-end justify-center bg-[#1B1117]/55 p-0 backdrop-blur-[3px] xl:hidden sm:items-center sm:p-5"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setCartModalOpen(false);
            }}
          >
            <motion.section
              role="dialog"
              aria-modal="true"
              aria-labelledby="pos-cart-modal-title"
              initial={{ opacity: 0, y: 28, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 340, damping: 32 }}
              className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
            >
              <div className="flex items-center justify-between border-b border-[#EEE9EC] bg-gradient-to-r from-[#3A1F2B] to-[#513347] px-5 py-4 text-white">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
                    <ShoppingCart className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 id="pos-cart-modal-title" className="text-sm font-semibold">Current sale</h2>
                    <p className="mt-0.5 text-[11px] text-white/65">{cartUnits} {cartUnits === 1 ? 'item' : 'items'} in cart</p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCart([])}
                      aria-label="Clear cart"
                      className="rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCartModalOpen(false)}
                    aria-label="Close current sale"
                    className="rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-5">
                {cart.length === 0 ? (
                  <div className="flex min-h-44 flex-col items-center justify-center py-8 text-center">
                    <ShoppingBag className="h-8 w-8 text-[#9B7D8C]" />
                    <p className="mt-3 text-sm font-semibold text-[#321B27]">Your cart is ready</p>
                    <p className="mt-1 text-xs text-[#8E8E8E]">Add products from the catalog to start a sale.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F0EBEE]">
                    <AnimatePresence initial={false}>
                      {cart.map((line) => (
                        <motion.div
                          layout
                          key={line.product.id}
                          initial={{ opacity: 0, x: 16 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, height: 0 }}
                          className="py-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#21171C]">{line.product.name}</p>
                              <p className="mt-1 font-mono text-[11px] text-[#94828B]">{formatPHP(line.product.sellingPrice)} each</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeFromCart(line.product.id)}
                              aria-label={`Remove ${line.product.name} from cart`}
                              className="rounded-lg p-2 text-[#A09198] transition hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="mt-3 flex items-center justify-between gap-3">
                            <div className="inline-flex items-center rounded-lg border border-[#E8E0E4] bg-[#FCFAFB] p-0.5">
                              <button type="button" onClick={() => changeQuantity(line.product.id, -1)} aria-label={`Decrease ${line.product.name} quantity`} className="flex h-9 w-9 items-center justify-center rounded-md text-[#6E5B64] hover:bg-white"><Minus className="h-4 w-4" /></button>
                              <span className="min-w-9 text-center text-sm font-semibold tabular-nums text-[#321B27]">{line.quantity}</span>
                              <button type="button" onClick={() => changeQuantity(line.product.id, 1)} disabled={line.quantity >= line.product.quantity} aria-label={`Increase ${line.product.name} quantity`} className="flex h-9 w-9 items-center justify-center rounded-md text-[#6E5B64] hover:bg-white disabled:opacity-40"><Plus className="h-4 w-4" /></button>
                            </div>
                            <p className="font-mono text-sm font-semibold tabular-nums text-[#3A1F2B]">{formatPHP(line.product.sellingPrice * line.quantity)}</p>
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </div>

              <div className="border-t border-[#EEE9EC] bg-[#FCFAFB] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                <div className="flex items-center justify-between text-xs text-[#8E8E8E]">
                  <span>Subtotal</span>
                  <span className="font-mono font-medium tabular-nums text-[#5F4A54]">{formatPHP(cartTotal)}</span>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#321B27]">Total due</span>
                  <motion.span key={cartTotal.toFixed(2)} initial={{ y: 4, opacity: 0.6 }} animate={{ y: 0, opacity: 1 }} className="font-mono text-xl font-semibold tabular-nums text-[#3A1F2B]">{formatPHP(cartTotal)}</motion.span>
                </div>
                <motion.button
                  type="button"
                  whileTap={cart.length > 0 && !checkingOut ? { scale: 0.985 } : undefined}
                  onClick={() => void handleCheckout()}
                  disabled={cart.length === 0 || checkingOut}
                  className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#3A1F2B] px-4 py-3 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(58,31,43,0.2)] transition hover:bg-[#2C1720] disabled:cursor-not-allowed disabled:bg-[#C9C2C6] disabled:shadow-none"
                >
                  {checkingOut ? <><Loader2 className="h-4 w-4 animate-spin" />Processing sale...</> : <>Complete sale<ArrowRight className="h-4 w-4" /></>}
                </motion.button>
                <p className="mt-2 text-center text-[10px] text-[#9A8A91]">Stock is rechecked before checkout.</p>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex items-start gap-2 rounded-xl border border-[#E9E0E4] bg-white px-4 py-3 text-[11px] leading-relaxed text-[#7D6C74]">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9B7D8C]" />
        <p>Expired products and products with no stock are shown for reference and cannot be added to a sale. Checkout records each product line in Finance and reduces inventory automatically.</p>
      </div>
    </div>
  );
}
