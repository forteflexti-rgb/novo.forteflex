import Communication from './components/Communication';
import ShiftSetup from './components/ShiftSetup';
import {LinkOperators, PersonalProduction} from './components/PersonalProduction';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { api } from './lib/api';
import type { CatalogData } from './types';
import { LoginScreen } from './components/LoginScreen';
import { LayoutShell, type AppRoute } from './components/LayoutShell';
import { ProductionForm } from './components/ProductionForm';
import { MyRecordsView } from './components/MyRecordsView';
import { ServiceOrdersView } from './components/ServiceOrdersView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DowntimeModule } from './components/DowntimeModule';
import { LossesModule } from './components/LossesModule';
import { canUseAiReports, canViewIrog, isAdminUser } from './lib/access';
import { AlertCircle } from 'lucide-react';
import { GlobalFiltersProvider } from './context/GlobalFiltersContext';
import { GlobalFilterBar } from './components/GlobalFilterBar';
import { ThemeProvider } from './context/ThemeContext';

const AdminDashboard = lazy(() => import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminRecordsView = lazy(() => import('./components/admin/AdminRecordsView').then((m) => ({ default: m.AdminRecordsView })));
const AdminReportsView = lazy(() => import('./components/admin/AdminReportsView').then((m) => ({ default: m.AdminReportsView })));
const AdminUsersView = lazy(() => import('./components/admin/AdminUsersView').then((m) => ({ default: m.AdminUsersView })));
const AdminCatalogView = lazy(() => import('./components/admin/AdminCatalogView').then((m) => ({ default: m.AdminCatalogView })));
const AdminImportsView = lazy(() => import('./components/admin/AdminImportsView').then((m) => ({ default: m.AdminImportsView })));
const AdminSettingsView = lazy(() => import('./components/admin/AdminSettingsView').then((m) => ({ default: m.AdminSettingsView })));
const TvProjectionView = lazy(() => import('./components/admin/TvProjectionView').then((m) => ({ default: m.TvProjectionView })));
const AdminAlertsAuditView = lazy(() => import('./components/admin/AdminAlertsAuditView').then((m) => ({ default: m.AdminAlertsAuditView })));
const IrogFactoryDashboard = lazy(() => import('./components/irog/IrogFactoryDashboard').then((m) => ({ default: m.IrogFactoryDashboard })));
const IrogDrilldownView = lazy(() => import('./components/irog/IrogDrilldownView').then((m) => ({ default: m.IrogDrilldownView })));
const ExtruderHistory = lazy(() => import('./components/irog/ExtruderHistory'));
const OperatorEfficiencyView = lazy(() => import('./components/irog/OperatorEfficiencyView').then((m) => ({ default: m.OperatorEfficiencyView })));
const ProductionEfficiencyView = lazy(() => import('./components/irog/ProductionEfficiencyView').then((m) => ({ default: m.ProductionEfficiencyView })));
const MachinePageView = lazy(() => import('./components/irog/MachinePageView').then((m) => ({ default: m.MachinePageView })));
const ResourcePanelView = lazy(() => import('./components/irog/ResourcePanelView').then((m) => ({ default: m.ResourcePanelView })));
const OrdersAnalyticsView = lazy(() => import('./components/analytics/OrdersAnalyticsView').then((m) => ({ default: m.OrdersAnalyticsView })));
const BoardView = lazy(() => import('./components/analytics/BoardView').then((m) => ({ default: m.BoardView })));
const LossAnalyticsView = lazy(() => import('./components/analytics/LossAnalyticsView').then((m) => ({ default: m.LossAnalyticsView })));
const DowntimeAnalyticsView = lazy(() => import('./components/analytics/DowntimeAnalyticsView').then((m) => ({ default: m.DowntimeAnalyticsView })));
const IndicatorDictionaryView = lazy(() => import('./components/analytics/IndicatorDictionaryView').then((m) => ({ default: m.IndicatorDictionaryView })));
const DataQualityView = lazy(() => import('./components/analytics/DataQualityView').then((m) => ({ default: m.DataQualityView })));
const MesIniflex = lazy(() => import('./components/MesIniflex'));
const MesPanel = lazy(() => import('./components/MesPanel'));
const ApsPlanningView = lazy(() => import('./components/analytics/ApsPlanningView').then((m) => ({ default: m.ApsPlanningView })));
const EconomicIntelligenceView = lazy(() => import('./components/analytics/EconomicIntelligenceView').then((m) => ({ default: m.EconomicIntelligenceView })));
const Portfolio = lazy(()=>import('./components/analytics/Portfolio'));
const DashboardBuilderView = lazy(() => import('./components/analytics/DashboardBuilderView').then((m) => ({ default: m.DashboardBuilderView })));
const IndustrialCases = lazy(() => import('./components/IndustrialCases'));
const MachineReview = lazy(() => import('./components/analytics/MachineReview'));
const PlatformHubView = lazy(() => import('./components/analytics/PlatformHubView').then((m) => ({ default: m.PlatformHubView })));
const AiReportsView = lazy(() => import('./components/ai/AiReportsView').then((m) => ({ default: m.AiReportsView })));
const FormulasView = lazy(() => import('./components/ai/FormulasView').then((m) => ({ default: m.FormulasView })));

function Workspace() {
  const { user, loading: authLoading } = useAuth();
  const [route, setRoute] = useState<AppRoute>('service-orders');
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
      setRoute(user.role==='operator'?'mine':user.role==='ti'?'service-orders':canViewIrog(user)?'irog-factory':'service-orders');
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
    (route==='communication' && user.permissions.communication===false) ||
    (route==='production-entry' && !user.permissions.can_create_records) ||
    (route==='my-records' && !(user.permissions.can_view_own_records||user.permissions.can_view_sector_records)) ||
    (route==='admin-users' && user.role!=='admin') ||
    (route==='commercial' && !['admin','director','industrial_manager'].includes(user.role)) ||
    (route === 'mine' && user.role !== 'operator') ||
    ((route === 'admin-links'||route==='admin-shifts') && user.role !== 'admin') ||
    ((route === 'ai-reports' || route === 'ai-formulas') && !ai) ||
    (route.startsWith('irog-') && !irog) ||
    ((route === 'admin-alerts' ||
      route === 'board' ||
      route === 'indicator-dictionary' ||
      route === 'data-quality' ||
      route === 'aps-planning' ||
      route === 'economic-impact' ||
      route === 'dashboard-builder' ||
      route === 'platform-hub' ||
      route.endsWith('-analytics')) &&
      !irog) ||
    (route.startsWith('admin-') && route !== 'admin-alerts' && !isAdmin);
  const safeRoute: AppRoute = blocked ? 'service-orders' : route;

  const handleDrilldown = (target: { level: 'sector' | 'line' | 'machine'; id: string }) => {
    setDrilldownTarget(target);
    setRoute(target.level === 'machine' ? 'irog-machines' : 'irog-drilldown');
  };

  if (isAdmin && safeRoute === 'admin-tv' && catalog) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-slate-950 flex items-center justify-center text-sm text-slate-300">Carregando Modo TV...</div>}>
        <TvProjectionView
          catalog={catalog}
          onExit={() => setRoute('admin-dashboard')}
        />
      </Suspense>
    );
  }

  return (
    <LayoutShell activeRoute={safeRoute} onNavigate={(r) => { setDrilldownTarget(null); setRoute(r); }}>
      {catalogError && !['communication','mine','admin-links','service-orders'].includes(safeRoute) && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2.5 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{catalogError}</span>
        </div>
      )}

      {safeRoute==='communication'?<Communication key={user.id} catalog={catalog}/>:safeRoute==='mine'? <PersonalProduction key={user.id}/> : safeRoute==='admin-links'? <LinkOperators key={user.id}/> : safeRoute==='service-orders' ? <ServiceOrdersView key={user.id}/> : !catalog ? (
        <div className="space-y-4">
          <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      ) : (
        <>
          {['production-entry','mes-session','downtimes','losses','my-records'].includes(safeRoute) &&
            <p className="mb-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-950"><b>Contingência.</b> Use somente se necessário. A produção oficial é registrada no Iniflex. Estes lançamentos não entram no IROG nem na eficiência.</p>}
          {safeRoute==='commercial'&&<Portfolio key={user.id}/>}
          {safeRoute==='admin-shifts' && <ShiftSetup catalog={catalog} key={user.id}/>}
          <GlobalFilterBar route={safeRoute} catalog={catalog} />

          <Suspense fallback={<div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />}>
          {irog && safeRoute === 'irog-factory' && (
            <IrogFactoryDashboard
              catalog={catalog}
              onOpenTvMode={isAdmin ? () => setRoute('admin-tv') : undefined}
              onDrilldown={handleDrilldown}
              onOpenPerformance={() => setRoute('irog-balance')}
              onOpenOperators={() => setRoute('irog-operators')}
            />
          )}

          {irog && safeRoute === 'irog-balance' && <MachineReview key={user.id} catalog={catalog} />}
          {irog && safeRoute === 'irog-history101' && <ExtruderHistory admin={user.role === 'admin'} key={user.id} catalog={catalog} />}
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
          {irog && safeRoute === 'indicator-dictionary' && <IndicatorDictionaryView />}
          {irog && safeRoute === 'data-quality' && <DataQualityView catalog={catalog} />}
          {irog && safeRoute === 'aps-planning' && <ApsPlanningView catalog={catalog} />}
          {irog && safeRoute === 'economic-impact' && <EconomicIntelligenceView catalog={catalog} />}
          {irog && safeRoute === 'dashboard-builder' && <DashboardBuilderView catalog={catalog} />}
          {irog && safeRoute === 'platform-hub' && <PlatformHubView key={user.id} catalog={catalog} materials={user.role==='admin'||user.role==='director'} />}

          {ai && safeRoute === 'ai-reports' && <AiReportsView catalog={catalog} />}
          {ai && safeRoute === 'ai-formulas' && <FormulasView />}

          {irog && safeRoute === 'irog-iniflex' && <MesIniflex key={user.id} catalog={catalog} />}
          {(safeRoute === 'quality-log' || safeRoute === 'maintenance-log') &&
            <IndustrialCases key={user.id+safeRoute} quality={safeRoute==='quality-log'} user={user} catalog={catalog}/>}
          {safeRoute === 'mes-session' && <MesPanel key={user.id} user={user} catalog={catalog} />}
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
          </Suspense>
        </>
      )}
    </LayoutShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <GlobalFiltersProvider>
            <Workspace />
          </GlobalFiltersProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
