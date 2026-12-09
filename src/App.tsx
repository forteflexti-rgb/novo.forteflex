/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { api } from './lib/api';
import type { CatalogData } from './types';
import { LoginScreen } from './components/LoginScreen';
import { LayoutShell, type AppRoute } from './components/LayoutShell';
import { ProductionForm } from './components/ProductionForm';
import { MyRecordsView } from './components/MyRecordsView';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { AdminRecordsView } from './components/admin/AdminRecordsView';
import { AdminReportsView } from './components/admin/AdminReportsView';
import { AdminUsersView } from './components/admin/AdminUsersView';
import { AdminCatalogView } from './components/admin/AdminCatalogView';
import { AdminImportsView } from './components/admin/AdminImportsView';
import { AdminSettingsView } from './components/admin/AdminSettingsView';
import { TvProjectionView } from './components/admin/TvProjectionView';
import { ServiceOrdersView } from './components/ServiceOrdersView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IrogFactoryDashboard } from './components/irog/IrogFactoryDashboard';
import { IrogDrilldownView } from './components/irog/IrogDrilldownView';
import { OperatorEfficiencyView } from './components/irog/OperatorEfficiencyView';
import { ProductionEfficiencyView } from './components/irog/ProductionEfficiencyView';
import { DowntimeModule } from './components/DowntimeModule';
import { LossesModule } from './components/LossesModule';
import { OrdersAnalyticsView } from './components/analytics/OrdersAnalyticsView';
import { MachinePageView } from './components/irog/MachinePageView';
import { ResourcePanelView } from './components/irog/ResourcePanelView';
import { BoardView } from './components/analytics/BoardView';
import { LossAnalyticsView } from './components/analytics/LossAnalyticsView';
import { DowntimeAnalyticsView } from './components/analytics/DowntimeAnalyticsView';
import { AdminAlertsAuditView } from './components/admin/AdminAlertsAuditView';
import { canUseAiReports, canViewIrog, isAdminUser } from './lib/access';
import { AiReportsView } from './components/ai/AiReportsView';
import { FormulasView } from './components/ai/FormulasView';
import { AlertCircle } from 'lucide-react';
import { GlobalFiltersProvider } from './context/GlobalFiltersContext';
import { GlobalFilterBar } from './components/GlobalFilterBar';

function Workspace() {
  const { user, loading: authLoading } = useAuth();
  const [route, setRoute] = useState<AppRoute>('production-entry');
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [drilldownTarget, setDrilldownTarget] = useState<{ level: 'sector' | 'line' | 'machine'; id: string } | null>(null);

  const loadCatalog = useCallback(async () => {
    if (!user) return;
    setCatalogError(null);
    try {
      const data = await api.getCatalog();
      setCatalog(data);
    } catch (err: any) {
      setCatalogError(err.message || 'Erro ao carregar catálogos operacionais.');
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      setRoute(canViewIrog(user) ? 'irog-factory' : 'production-entry');
      loadCatalog();
    } else {
      setCatalog(null);
    }
  }, [user, loadCatalog]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-600 font-medium">Verificando sessão...</div>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  // Enforce strict role guard in UI navigation
  const isAdmin = isAdminUser(user);
  const irog = canViewIrog(user);
  const ai = canUseAiReports(user);
  const blocked =
    ((route === 'ai-reports' || route === 'ai-formulas') && !ai) ||
    (route.startsWith('irog-') && !irog) ||
    ((route === 'admin-alerts' || route === 'board' || route.endsWith('-analytics')) && !irog) ||
    (route.startsWith('admin-') && route !== 'admin-alerts' && !isAdmin);
  const safeRoute: AppRoute = blocked ? 'production-entry' : route;

  const handleDrilldown = (target: { level: 'sector' | 'line' | 'machine'; id: string }) => {
    setDrilldownTarget(target);
    setRoute(target.level === 'machine' ? 'irog-machines' : 'irog-drilldown');
  };

  if (isAdmin && safeRoute === 'admin-tv' && catalog) {
    return (
      <TvProjectionView
        catalog={catalog}
        onExit={() => setRoute('admin-dashboard')}
      />
    );
  }

  return (
    <LayoutShell activeRoute={safeRoute} onNavigate={(r) => { setDrilldownTarget(null); setRoute(r); }}>
      {catalogError && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{catalogError}</span>
        </div>
      )}

      {!catalog ? (
        <div className="space-y-4">
          <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      ) : (
        <>
          <GlobalFilterBar route={safeRoute} catalog={catalog} />

          {irog && safeRoute === 'irog-factory' && (
            <IrogFactoryDashboard
              catalog={catalog}
              onOpenTvMode={isAdmin ? () => setRoute('admin-tv') : undefined}
              onDrilldown={handleDrilldown}
              onOpenOperators={() => setRoute('irog-operators')}
            />
          )}

          {irog && safeRoute === 'irog-operators' && <OperatorEfficiencyView catalog={catalog} />}

          {irog && safeRoute === 'irog-efficiency' && <ProductionEfficiencyView catalog={catalog} />}

          {irog && safeRoute === 'irog-resource-panel' && <ResourcePanelView />}

          {irog && safeRoute === 'irog-drilldown' && (
            <IrogDrilldownView key="sectors" route="irog-drilldown" catalog={catalog} initialTarget={drilldownTarget} />
          )}

          {irog && safeRoute === 'irog-machines' && (
            <MachinePageView catalog={catalog} initialMachineId={drilldownTarget?.level === 'machine' ? drilldownTarget.id : undefined} />
          )}

          {safeRoute === 'downtimes' && <DowntimeModule catalog={catalog} onCatalogUpdated={loadCatalog} />}

          {safeRoute === 'losses' && <LossesModule catalog={catalog} />}

          {irog && safeRoute === 'board' && <BoardView catalog={catalog} />}
          {irog && safeRoute === 'orders-analytics' && <OrdersAnalyticsView catalog={catalog} />}
          {irog && safeRoute === 'loss-analytics' && <LossAnalyticsView catalog={catalog} />}
          {irog && safeRoute === 'downtime-analytics' && <DowntimeAnalyticsView catalog={catalog} />}

          {irog && safeRoute === 'admin-alerts' && <AdminAlertsAuditView />}

          {ai && safeRoute === 'ai-reports' && <AiReportsView catalog={catalog} />}
          {ai && safeRoute === 'ai-formulas' && <FormulasView />}

          {safeRoute === 'service-orders' && (
            <ServiceOrdersView catalog={catalog} />
          )}

          {safeRoute === 'production-entry' && (
            <ProductionForm catalog={catalog} />
          )}

          {safeRoute === 'my-records' && (
            <MyRecordsView
              catalog={catalog}
              onGoToEntry={() => setRoute('production-entry')}
            />
          )}

          {isAdmin && safeRoute === 'admin-dashboard' && (
            <AdminDashboard
              catalog={catalog}
              onOpenTvMode={() => setRoute('admin-tv')}
            />
          )}

          {isAdmin && safeRoute === 'admin-records' && (
            <AdminRecordsView catalog={catalog} />
          )}

          {isAdmin && safeRoute === 'admin-reports' && (
            <AdminReportsView catalog={catalog} />
          )}

          {isAdmin && safeRoute === 'admin-users' && (
            <AdminUsersView catalog={catalog} onCatalogUpdated={loadCatalog} />
          )}

          {isAdmin && safeRoute === 'admin-catalog' && (
            <AdminCatalogView catalog={catalog} onCatalogUpdated={loadCatalog} />
          )}

          {isAdmin && safeRoute === 'admin-imports' && (
            <AdminImportsView />
          )}

          {isAdmin && safeRoute === 'admin-settings' && (
            <AdminSettingsView />
          )}
        </>
      )}
    </LayoutShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <GlobalFiltersProvider>
          <Workspace />
        </GlobalFiltersProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
