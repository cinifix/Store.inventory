/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { DashboardSummary, ProductRecord } from '../shared/types';
import { Layout, type NavRoute } from './components/Layout';
import { LoginPage } from './components/LoginPage';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { apiRequest } from './lib/api';
import { ActivityLogsPage } from './pages/ActivityLogsPage';
import { ArchivePage } from './pages/ArchivePage';
import { DashboardPage } from './pages/DashboardPage';
import { FinancePage } from './pages/FinancePage';
import { ProductsPage } from './pages/ProductsPage';
import { PosPage } from './pages/PosPage';
import { UsersPage } from './pages/UsersPage';

const SUPERADMIN_ROUTES: NavRoute[] = ['users', 'activity-logs', 'archive'];

function WorkspaceApp() {
  const { user, loading, subscribeSync } = useAuth();
  const [activeRoute, setActiveRoute] = useState<NavRoute>('dashboard');
  const [expirationAlerts, setExpirationAlerts] = useState<ProductRecord[]>([]);

  const fetchExpirationAlerts = useCallback(async () => {
    if (!user) return;
    try {
      const data = await apiRequest<DashboardSummary>('/api/dashboard');
      setExpirationAlerts(data.expirationAlerts);
    } catch {
      // Handled by active views
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setActiveRoute('dashboard');
      setExpirationAlerts([]);
      return;
    }
    void fetchExpirationAlerts();
    return subscribeSync((topics) => {
      if (topics.includes('products') || topics.includes('dashboard')) {
        void fetchExpirationAlerts();
      }
    });
  }, [user, fetchExpirationAlerts, subscribeSync]);

  // Guard restricted routes for non-Superadmin accounts
  const handleNavigate = useCallback(
    (route: NavRoute) => {
      if (
        SUPERADMIN_ROUTES.includes(route) &&
        user?.role !== 'SUPERADMIN'
      ) {
        setActiveRoute('dashboard');
        return;
      }
      setActiveRoute(route);
    },
    [user]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8F9FC] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-6 h-6 text-[#3A1F2B] animate-spin" />
        <p className="text-xs text-[#8E8E8E]">Verifying store session...</p>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const effectiveRoute: NavRoute =
    SUPERADMIN_ROUTES.includes(activeRoute) && user.role !== 'SUPERADMIN'
      ? 'dashboard'
      : activeRoute;

  return (
    <Layout
      activeRoute={effectiveRoute}
      onNavigate={handleNavigate}
      expirationAlerts={expirationAlerts}
    >
      {effectiveRoute === 'dashboard' && (
        <DashboardPage
          onNavigate={handleNavigate}
          onAlertsSync={setExpirationAlerts}
        />
      )}
      {effectiveRoute === 'pos' && <PosPage />}
      {effectiveRoute === 'finance' && <FinancePage />}
      {effectiveRoute === 'products' && (
        <ProductsPage onProductsChanged={fetchExpirationAlerts} />
      )}
      {effectiveRoute === 'users' && user.role === 'SUPERADMIN' && (
        <UsersPage />
      )}
      {effectiveRoute === 'activity-logs' && user.role === 'SUPERADMIN' && (
        <ActivityLogsPage />
      )}
      {effectiveRoute === 'archive' && user.role === 'SUPERADMIN' && (
        <ArchivePage />
      )}
    </Layout>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <WorkspaceApp />
      </AuthProvider>
    </ToastProvider>
  );
}
