import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Bell,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ShoppingCart,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { ProductRecord } from '../../shared/types';
import { formatManilaDate } from '../../shared/manilaTime';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export type NavRoute =
  | 'dashboard'
  | 'finance'
  | 'pos'
  | 'products'
  | 'users'
  | 'activity-logs'
  | 'archive';

interface NavItem {
  id: NavRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  superadminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'pos', label: 'Point of Sale', icon: ShoppingCart },
  { id: 'finance', label: 'Investment & Finance', icon: Wallet },
  { id: 'products', label: 'Products', icon: Package },
  { id: 'users', label: 'User Management', icon: Users, superadminOnly: true },
  {
    id: 'activity-logs',
    label: 'Activity Logs',
    icon: ClipboardList,
    superadminOnly: true,
  },
  { id: 'archive', label: 'Archive', icon: Archive, superadminOnly: true },
];

interface LayoutProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  expirationAlerts: ProductRecord[];
  children: React.ReactNode;
}

export function Layout({
  activeRoute,
  onNavigate,
  expirationAlerts,
  children,
}: LayoutProps) {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!user) return null;

  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.superadminOnly || user.role === 'SUPERADMIN'
  );

  const activeNav =
    visibleItems.find((i) => i.id === activeRoute) ?? visibleItems[0];

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      showToast('Signed out', 'info', 'Your session has been terminated.');
    } finally {
      setLoggingOut(false);
    }
  };

  const handleSelectNav = (id: NavRoute) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex flex-col h-full bg-[#3A1F2B] text-white select-none">
      {/* Sidebar Brand Header */}
      <div className="h-16 flex items-center justify-between px-4 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#DFEDFF] text-[#3A1F2B] flex items-center justify-center shrink-0">
            <Boxes className="w-4 h-4" />
          </div>
          {(!collapsed || isMobile) && (
            <span className="text-sm font-semibold tracking-tight text-white truncate">
              Store Ledger
            </span>
          )}
        </div>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeRoute === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectNav(item.id)}
              title={collapsed && !isMobile ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#DFEDFF] text-[#3A1F2B]'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              } ${collapsed && !isMobile ? 'justify-center px-2' : ''}`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {(!collapsed || isMobile) && (
                <span className="truncate whitespace-nowrap">{item.label}</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Sidebar User Footer */}
      <div className="p-3 border-t border-white/10 shrink-0">
        {(!collapsed || isMobile) ? (
          <div className="px-2.5 py-2 rounded-lg bg-white/5">
            <p className="text-xs font-medium text-white truncate">
              {user.fullName}
            </p>
            <p className="text-[11px] text-[#DFEDFF]/80 mt-0.5 truncate">
              {user.role === 'SUPERADMIN' ? 'Superadmin' : 'Admin'} · @{user.username}
            </p>
          </div>
        ) : (
          <div
            title={`${user.fullName} (${user.role})`}
            className="w-9 h-9 mx-auto rounded-lg bg-white/10 flex items-center justify-center text-xs font-semibold text-[#DFEDFF]"
          >
            {user.fullName.slice(0, 2).toUpperCase()}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8F9FC] flex">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 border-r border-[#2B1620] ${
          collapsed ? 'w-[76px]' : 'w-[260px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent(false)}</div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#171717]/40"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navigation Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-[#E8E8E8] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-[#171717] hover:bg-[#F8F9FC]"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-[#8E8E8E]">
                <span className="hidden sm:inline">Operations</span>
                <span className="hidden sm:inline" aria-hidden="true">
                  /
                </span>
                <span className="truncate">{activeNav.label}</span>
              </div>
              <h1 className="text-base sm:text-lg font-semibold text-[#171717] tracking-tight truncate">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Real Expiration Notification Indicator */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Expiration alerts"
                className="relative p-2 rounded-lg border border-[#E8E8E8] bg-white text-[#171717] hover:bg-[#F8F9FC] transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {expirationAlerts.length > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-md bg-[#3A1F2B] text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums">
                    {expirationAlerts.length > 99 ? '99+' : expirationAlerts.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-[#E8E8E8] rounded-xl shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E8E8E8] flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#171717]">
                      Expiration Monitor ({expirationAlerts.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onNavigate('products');
                      }}
                      className="text-xs font-medium text-[#3A1F2B] hover:underline whitespace-nowrap"
                    >
                      View Inventory
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#E8E8E8]">
                    {expirationAlerts.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-[#8E8E8E]">
                        No expiring or expired products right now.
                      </div>
                    ) : (
                      expirationAlerts.slice(0, 8).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            onNavigate('products');
                          }}
                          className="w-full text-left px-4 py-3 hover:bg-[#F8F9FC] transition-colors flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#171717] truncate">
                              {item.name}
                            </p>
                            <p className="text-[11px] text-[#8E8E8E] mt-0.5 tabular-nums">
                              Exp: {formatManilaDate(item.expirationDate)} · Qty:{' '}
                              {item.quantity}
                            </p>
                          </div>
                          <span
                            className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                              item.expirationStatus === 'EXPIRED'
                                ? 'text-[#B91C1C]'
                                : 'text-[#B45309]'
                            }`}
                          >
                            {item.expirationStatus === 'EXPIRED'
                              ? 'Expired'
                              : `${item.daysRemaining}d left`}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile & Role */}
            <div className="hidden md:flex flex-col items-end pr-1 border-r border-[#E8E8E8] mr-0.5">
              <span className="text-xs font-semibold text-[#171717] leading-tight whitespace-nowrap">
                {user.fullName}
              </span>
              <span className="text-[11px] text-[#8E8E8E] leading-tight whitespace-nowrap">
                {user.role === 'SUPERADMIN' ? 'Superadmin' : 'Admin'}
              </span>
            </div>

            {/* Logout Button */}
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#171717] bg-white border border-[#E8E8E8] rounded-lg hover:bg-[#F8F9FC] hover:border-[#D4D4D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <LogOut className="w-3.5 h-3.5 text-[#8E8E8E]" />
              <span>{loggingOut ? 'Signing out...' : 'Logout'}</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
