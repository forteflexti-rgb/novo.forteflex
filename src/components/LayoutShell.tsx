import { CalculationHelp } from './CalculationHelp';
import React, { useState } from 'react';
import {
  BarChart3,
  ClipboardPlus,
  ClipboardList,
  Users,
  Settings2,
  FileSpreadsheet,
  UploadCloud,
  SlidersHorizontal,
  LogOut,
  Menu,
  X,
  Tv,
  LifeBuoy,
  Gauge,
  Factory,
  PauseCircle,
  PackageX,
  BellRing,
  UserCheck,
  Activity,
  Briefcase,
  Network,
  Sparkles,
  Calculator,
  BookOpen,
  CalendarClock,
  DollarSign,
  LayoutGrid,
  ShieldCheck,
  Layers,
  Sun,
  Moon,
 MonitorPlay } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { canUseAiReports, canViewIrog, isAdminUser } from '../lib/access';
import { BrandMark } from './BrandMark';
import { usePortalConfig, DEFAULT_PORTAL_CONFIG } from '../lib/portalConfig';

export type AppRoute =
  | 'irog-iniflex'
  | 'mes-session'
  | 'production-entry'
  | 'my-records'
  | 'service-orders'
  | 'admin-dashboard'
  | 'admin-records'
  | 'admin-reports'
  | 'admin-users'
  | 'admin-catalog'
  | 'admin-imports'
  | 'admin-settings'
  | 'admin-tv'
  | 'irog-factory'
  | 'irog-drilldown'
  | 'irog-machines'
  | 'board'
  | 'orders-analytics'
  | 'loss-analytics'
  | 'downtime-analytics'
  | 'irog-history101'
  | 'irog-operators'
  | 'irog-efficiency'
  | 'irog-resource-panel'
  | 'downtimes'
  | 'losses'
  | 'admin-alerts'
  | 'ai-reports'
  | 'ai-formulas'
  | 'indicator-dictionary'
  | 'data-quality'
  | 'aps-planning'
  | 'economic-impact'
  | 'dashboard-builder'
  | 'platform-hub';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Mostra a etiqueta "Novo" no menu (abas lançadas recentemente). */
  isNew?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

interface LayoutShellProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  children: React.ReactNode;
}

const ROUTE_TITLES: Record<AppRoute, { section: string; title: string }> = {
  'irog-iniflex': { section: 'MES Industrial', title: 'Apontamentos Iniflex' },
  'mes-session': { section: 'MES Industrial', title: 'Apontamento por OP' },
  'production-entry': { section: 'Produção', title: 'Registro de Produção' },
  'my-records': { section: 'Produção', title: 'Meus Registros' },
  'service-orders': { section: 'Tecnologia & Suporte', title: 'Ordens de Serviço (OS)' },
  'admin-dashboard': { section: 'Visão Geral', title: 'Resumo da Produção' },
  'admin-records': { section: 'Operações', title: 'Todos os Registros' },
  'admin-reports': { section: 'Análises', title: 'Relatórios e Exportação' },
  'admin-users': { section: 'Administração', title: 'Usuários e Permissões' },
  'admin-catalog': { section: 'Administração', title: 'Cadastros Industriais' },
  'admin-imports': { section: 'Integrações', title: 'Importação e ERP Iniflex' },
  'admin-settings': { section: 'Sistema', title: 'Configurações Gerais' },
  'admin-tv': { section: 'Gestão à Vista', title: 'Modo TV / Projeção' },
  'irog-factory': { section: 'Visão Geral', title: 'Visão Geral da Fábrica' },
  'irog-machines': { section: 'Máquinas', title: 'Indicadores por Máquina' },
  'board': { section: 'Visão Geral', title: 'Visão da Diretoria' },
  'orders-analytics': { section: 'Produção', title: 'Produção por OP' },
  'loss-analytics': { section: 'Perdas', title: 'Análise de Perdas (Pareto)' },
  'downtime-analytics': { section: 'Paradas', title: 'Análise de Paradas (Pareto)' },
  'irog-drilldown': { section: 'Setores e Linhas', title: 'Setores e Linhas' },
  'irog-history101': { section: 'Operadores', title: 'Evolução na Extrusora 101' },
  'irog-operators': { section: 'Operadores', title: 'Índice de Eficiência do Operador' },
  'irog-efficiency': { section: 'Máquinas', title: 'Eficiência da Extrusora 101' },
  'irog-resource-panel': { section: 'Máquinas', title: 'Painel do Recurso' },
  downtimes: { section: 'Chão de Fábrica', title: 'Gestão de Paradas' },
  losses: { section: 'Chão de Fábrica', title: 'Perdas e Qualidade' },
  'admin-alerts': { section: 'IROG ForteFlex', title: 'Alertas e Auditoria' },
  'ai-reports': { section: 'Relatórios', title: 'Relatórios com IA' },
  'ai-formulas': { section: 'Relatórios', title: 'Fórmulas e Metas' },
  'indicator-dictionary': { section: 'Central de Dados', title: 'Dicionário de Indicadores' },
  'data-quality': { section: 'Central de Dados', title: 'Qualidade dos Dados' },
  'aps-planning': { section: 'PCP e APS Analytics', title: 'Carga Máquina & Simulação' },
  'economic-impact': { section: 'Inteligência Econômica', title: 'Custos Estimados de Perdas e Paradas' },
  'dashboard-builder': { section: 'Business Intelligence', title: 'Construtor de Dashboards' },
  'platform-hub': { section: 'Central de Dados', title: 'Hub MES, IoT & Segurança' },
};

export function LayoutShell({ activeRoute, onNavigate, children }: LayoutShellProps) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const config = usePortalConfig();
  const portalConfig = config || DEFAULT_PORTAL_CONFIG;
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const isAdmin = isAdminUser(user);
  const irog = canViewIrog(user);
  const ai = canUseAiReports(user);

  // Menu da plataforma de indicadores (prompt mestre, seção 7): 1 Visão Geral … 8 Relatórios.
  // Telas de digitação e suporte ficam em "Administração" / "Lançamentos e suporte".
  const ownRecords = user.permissions.can_view_own_records || user.permissions.can_view_sector_records;
  const groups: NavGroup[] = (
    [
      irog && {
        title: '1. Visão Geral',
        items: [
          { id: 'irog-factory', label: 'Visão Geral da Fábrica', icon: Gauge },
          { id: 'irog-iniflex', label: 'Apontamentos Iniflex', icon: ClipboardList, isNew: true },
          { id: 'board', label: 'Visão da Diretoria', icon: Briefcase },
          ...(isAdmin ? [{ id: 'admin-dashboard' as AppRoute, label: 'Resumo da Produção', icon: BarChart3 }] : []),
        ],
      },
      irog && {
        title: '2. Máquinas',
        items: [
          { id: 'irog-resource-panel', label: 'Painel do Recurso', icon: MonitorPlay, isNew: true },
          { id: 'irog-machines', label: 'Máquinas', icon: Factory },
          { id: 'irog-efficiency', label: 'Eficiência da Extrusora 101', icon: Activity },
        ],
      },
      irog && { title: '3. Operadores', items: [{ id: 'irog-history101', label: 'Evolução na Extrusora 101', icon: CalendarClock, isNew: true }, { id: 'irog-operators', label: 'Operadores (IEO)', icon: UserCheck }] },
      (irog || isAdmin) && {
        title: '4. Produção',
        items: [
          ...(irog ? [{ id: 'orders-analytics' as AppRoute, label: 'Produção por OP', icon: ClipboardList }] : []),
          ...(isAdmin ? [{ id: 'admin-records' as AppRoute, label: 'Registros de Produção', icon: ClipboardList }] : []),
        ],
      },
      {
        title: '5. Paradas',
        items: [
          ...(irog ? [{ id: 'downtime-analytics' as AppRoute, label: 'Análise de Paradas', icon: PauseCircle }] : []),
          { id: 'downtimes', label: 'Apontar Parada', icon: PauseCircle },
        ],
      },
      {
        title: '6. Perdas',
        items: [
          ...(irog ? [{ id: 'loss-analytics' as AppRoute, label: 'Análise de Perdas', icon: PackageX }] : []),
          { id: 'losses', label: 'Registrar Perda', icon: PackageX },
        ],
      },
      irog && { title: '7. Setores e Linhas', items: [{ id: 'irog-drilldown', label: 'Setores e Linhas', icon: Network }] },
      (irog || isAdmin || ai) && {
        title: '8. Relatórios',
        items: [
          ...(ai ? [{ id: 'ai-reports' as AppRoute, label: 'Relatórios com IA', icon: Sparkles, isNew: true }] : []),
          ...(ai ? [{ id: 'ai-formulas' as AppRoute, label: 'Fórmulas e Metas', icon: Calculator, isNew: true }] : []),
          ...(isAdmin ? [{ id: 'admin-reports' as AppRoute, label: 'Relatórios', icon: FileSpreadsheet }] : []),
          ...(irog ? [{ id: 'aps-planning' as AppRoute, label: 'PCP, Gantt e Carga Máquina', icon: CalendarClock, isNew: true }] : []),
          ...(irog ? [{ id: 'economic-impact' as AppRoute, label: 'Inteligência Econômica', icon: DollarSign, isNew: true }] : []),
          ...(irog ? [{ id: 'dashboard-builder' as AppRoute, label: 'Construtor de Painéis', icon: LayoutGrid, isNew: true }] : []),
          ...(irog ? [{ id: 'indicator-dictionary' as AppRoute, label: 'Dicionário de Indicadores', icon: BookOpen, isNew: true }] : []),
          ...(irog ? [{ id: 'data-quality' as AppRoute, label: 'Qualidade dos Dados', icon: ShieldCheck, isNew: true }] : []),
          ...(irog ? [{ id: 'platform-hub' as AppRoute, label: 'Hub MES, IoT & Segurança', icon: Layers, isNew: true }] : []),
          ...(irog ? [{ id: 'admin-alerts' as AppRoute, label: 'Alertas e Auditoria', icon: BellRing }] : []),
          ...(isAdmin ? [{ id: 'admin-tv' as AppRoute, label: 'Modo TV / Projeção', icon: Tv }] : []),
        ],
      },
      isAdmin
        ? {
            title: 'Administração',
            items: [
              { id: 'admin-imports', label: 'Integração Iniflex', icon: UploadCloud },
              { id: 'admin-catalog', label: 'Cadastros Industriais', icon: Settings2 },
              { id: 'admin-users', label: 'Usuários e Permissões', icon: Users },
              { id: 'admin-settings', label: 'Configurações Gerais', icon: SlidersHorizontal },
              { id: 'mes-session', label: 'Apontamento MES · Piloto', icon: CalendarClock, isNew: true },
              { id: 'production-entry', label: 'Lançamento Manual', icon: ClipboardPlus },
              { id: 'service-orders', label: 'Ordens de Serviço (OS)', icon: LifeBuoy },
            ],
          }
        : {
            title: 'Lançamentos e suporte',
            items: [
              { id: 'mes-session', label: 'Apontamento MES · Piloto', icon: CalendarClock, isNew: true },
              { id: 'production-entry', label: 'Registrar Produção', icon: ClipboardPlus },
              ...(ownRecords ? [{ id: 'my-records' as AppRoute, label: 'Meus Registros', icon: ClipboardList }] : []),
              { id: 'service-orders', label: 'Chamados TI / Abrir OS', icon: LifeBuoy },
            ],
          },
    ] as Array<NavGroup | false>
  ).filter((g): g is NavGroup => !!g && g.items.length > 0);

  const meta = ROUTE_TITLES[activeRoute];

  const handleSelect = (route: AppRoute) => {
    onNavigate(route);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Mobile Sidebar Overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Institutional Sea Green / Teal Sidebar */}
      <aside
        style={{ backgroundColor: portalConfig.accentColor }}
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-[#0a3832] text-slate-100 flex flex-col shrink-0 transition-transform duration-200 shadow-xl lg:shadow-none border-r border-black/15 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-teal-500/15 shrink-0 bg-[#082e29]/40">
          <BrandMark variant="light" size="md" />
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Fechar menu"
            className="lg:hidden p-1.5 text-teal-200 hover:text-white rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-3 overflow-y-auto" aria-label="Navegação principal">
          {groups.map((g) => (
            <div key={g.title} className="space-y-0.5">
              <div className="px-3.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-teal-200/60">{g.title}</div>
              {g.items.map((item) => {
                const Icon = item.icon;
                const active = activeRoute === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={`w-full min-h-[38px] px-3.5 py-2 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-teal-600 text-white shadow-sm shadow-teal-950/40'
                        : 'text-teal-100/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0 text-teal-300" />
                    <span className="truncate">{item.label}</span>
                    {item.isNew && (
                      <span className="ml-auto shrink-0 rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-950">
                        Novo
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-teal-500/15 bg-[#082e29]/50 text-xs text-teal-100/80 space-y-1">
          <div className="font-medium text-white truncate">{user.full_name}</div>
          <div className="text-teal-300/80 truncate">
            {isAdmin ? 'Administrador da Empresa' : 'Operador de Produção'}
            {user.sector_name ? ` · ${user.sector_name}` : ''}
          </div>
        </div>
      </aside>

      {/* Main Workspace Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, User & Logout on right */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 shrink-0 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menu lateral"
              className="lg:hidden p-2 -ml-1 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">{meta.section}</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-display font-semibold text-[#0f2544] truncate">{meta.title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
              className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap mr-1">
              <span className="font-medium text-slate-900">{user.full_name}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span>{isAdmin ? 'Administrador' : 'Produção'}</span>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleSelect('admin-tv')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#0a3832] hover:bg-[#0f4f46] text-white text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Tv className="w-3.5 h-3.5" />
                <span>Projetar na TV</span>
              </button>
            )}
            <button
              type="button"
              onClick={logout}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <CalculationHelp route={activeRoute} title={meta.title}><div className="mt-3">{children}</div></CalculationHelp>
        </main>
      </div>
    </div>
  );
}
