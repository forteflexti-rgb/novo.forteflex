import Chat from './Chat';
import {mail} from './Communication';
import {Mail} from 'lucide-react';
import { portal } from '../lib/tickets';
import { CalculationHelp } from './CalculationHelp';
import React, { useState } from 'react';
import {
  Search,
  ChevronDown,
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
  MonitorPlay,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { canUseAiReports, canViewIrog, isAdminUser } from '../lib/access';
import { BrandMark } from './BrandMark';
import { usePortalConfig, DEFAULT_PORTAL_CONFIG } from '../lib/portalConfig';

export type AppRoute =
  | 'irog-balance'
  | 'irog-iniflex'
  | 'quality-log'
  | 'maintenance-log'
  | 'mes-session'
  | 'production-entry'
  | 'my-records'
  | 'commercial'
  | 'admin-shifts'
  | 'communication' | 'mine' | 'admin-links'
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
  'irog-balance': { section: 'Máquinas', title: 'Desempenho por máquina' },
  'irog-iniflex': { section: 'MES Industrial', title: 'Apontamentos Iniflex' },
  'quality-log': { section: 'Qualidade e manutenção', title: 'Inspeções e lotes' },
  'maintenance-log': { section: 'Qualidade e manutenção', title: 'Manutenção industrial' },
  'mes-session': { section: 'MES Industrial', title: 'Diário de execução' },
  'production-entry': { section: 'Produção', title: 'Registro de Produção' },
  'my-records': { section: 'Produção', title: 'Meus Registros' },
  commercial:{section:'Planejamento e análises',title:'Prazos por cliente'},
  'admin-shifts': {section:'Administração',title:'Turnos dos operadores'},
  'communication':{section:'Comunicação interna',title:'Mensagens e comunicados'},
  'mine': {section:'IROG e eficiência',title:'Minha produção'},
  'admin-links': {section:'Administração',title:'Contas dos operadores'},
  'service-orders': { section: 'Tecnologia & Suporte', title: 'Central de TI' },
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
  board: { section: 'Visão Geral', title: 'Visão da Diretoria' },
  'orders-analytics': { section: 'Produção', title: 'Produção por OP' },
  'loss-analytics': { section: 'Perdas', title: 'Análise de Perdas (Pareto)' },
  'downtime-analytics': { section: 'Paradas', title: 'Análise de Paradas (Pareto)' },
  'irog-drilldown': { section: 'Setores e Linhas', title: 'Setores e Linhas' },
  'irog-history101': { section: 'Operadores', title: 'Evolução na Extrusora 101' },
  'irog-operators': { section: 'Operadores', title: 'Índice de Eficiência do Operador' },
  'irog-efficiency': { section: 'Máquinas', title: 'Eficiência por equipamento' },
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

  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  React.useEffect(() => setExpanded({}), [activeRoute]);
  const [unread,setUnread]=useState(0);
  React.useEffect(()=>{
    setUnread(0);
    if(!user)return;
    let alive=true;
    const update=()=>{if(!document.hidden)portal<{count:number}>('badge').then(v=>{if(alive)setUnread(v.count)}).catch(()=>{})};
    update();const timer=setInterval(update,60000);
    window.addEventListener('tickets:change',update);window.addEventListener('focus',update);
    return ()=>{alive=false;clearInterval(timer);window.removeEventListener('tickets:change',update);window.removeEventListener('focus',update)};
  },[user?.id]);
  const [pending,setPending]=useState(0)
  React.useEffect(()=>{
    setPending(0)
    if(!user||user.permissions.communication===false)return
    let alive=true
    const update=()=>{if(!document.hidden)mail('count').then(n=>{if(alive)setPending(n)}).catch(()=>{})}
    update()
    const timer=setInterval(update,30000)
    window.addEventListener('mail:change',update)
    return ()=>{alive=false;clearInterval(timer);window.removeEventListener('mail:change',update)}
  },[user?.id,user?.permissions.communication])
  if (!user) return null;

  const isAdmin = isAdminUser(user);
  const irog = canViewIrog(user);
  const ai = canUseAiReports(user);

  const ownRecords = user.permissions.can_view_own_records || user.permissions.can_view_sector_records;
  type Link = [AppRoute, string, NavItem['icon'], boolean?];
  function section(title: string, entries: Link[]): NavGroup {
    return {
      title,
      items: entries.filter((e) => e[3] !== false).map(([id, label, icon]) => ({ id, label, icon })),
    };
  }
  const sections = [
    section('IROG e eficiência', [
      ['mine','Minha produção',Gauge,user.role==='operator'],
      ['irog-factory', 'IROG da fábrica', Gauge, irog],
      ['irog-balance','Desempenho por máquina',BarChart3,irog],
      ['irog-operators','Eficiência individual (IEO)',UserCheck,irog],
      ['board', 'Diretoria', Briefcase, irog],
      ['admin-dashboard', 'Resumo da produção', BarChart3, isAdmin],
      ['irog-iniflex', 'Apontamentos Iniflex', ClipboardList, irog],
      ['admin-records', 'Todos os registros', ClipboardList, isAdmin],
      ['irog-drilldown', 'Setores e linhas', Network, irog],
      ['admin-tv', 'Modo TV', Tv, isAdmin],
    ]),
    section('Comunicação interna',[['communication','Mensagens'+(pending?' ('+pending+')':''),Mail,user.permissions.communication!==false]]),
    section('Suporte de TI', [['service-orders',isAdmin?'Fila de chamados':'Meus chamados',LifeBuoy]]),
    section('Contingência', [
      ['mes-session', 'Diário de execução', CalendarClock],
      ['production-entry', 'Registrar produção', ClipboardPlus,!!user.permissions.can_create_records],
      ['downtimes', 'Apontar parada', PauseCircle],
      ['losses', 'Registrar perda', PackageX],
      ['my-records', 'Meus registros', ClipboardList, !isAdmin && ownRecords],
    ]),
    section('Máquinas', [

      ['irog-resource-panel', 'Painel do turno', MonitorPlay, irog],
      ['irog-machines', 'Indicadores industriais', Factory, irog],
      ['irog-efficiency', 'Eficiência por equipamento', Activity, irog],
    ]),
    section('Operadores', [
      ['irog-history101', 'Evolução da 101', CalendarClock, irog],

    ]),
    section('Qualidade e manutenção', [
      ['quality-log', 'Inspeções e lotes', ShieldCheck],
      ['maintenance-log', 'Manutenção industrial', Settings2],
    ]),
    section('Planejamento e análises', [
      ['commercial','Prazos por cliente',Briefcase,['admin','director','industrial_manager'].includes(user.role)],
      ['aps-planning', 'PCP e Gantt', CalendarClock, irog],
      ['orders-analytics', 'Produção por OP', ClipboardList, irog],
      ['downtime-analytics', 'Análise de paradas', PauseCircle, irog],
      ['loss-analytics', 'Análise de perdas', PackageX, irog],
      ['economic-impact', 'Impacto econômico', DollarSign, irog],
    ]),
    section('Relatórios e painéis', [
      ['admin-reports', 'Relatórios', FileSpreadsheet, isAdmin],
      ['ai-reports', 'Relatórios com IA', Sparkles, ai],
      ['dashboard-builder', 'Criar painéis', LayoutGrid, irog],
      ['ai-formulas', 'Fórmulas e metas', Calculator, ai],
      ['indicator-dictionary', 'Guia de indicadores', BookOpen, irog],
    ]),
    section('Dados e integração', [
      ['data-quality', 'Qualidade dos dados', ShieldCheck, irog],
      ['admin-imports', 'Integração Iniflex', UploadCloud, isAdmin],
      ['admin-alerts', 'Alertas e auditoria', BellRing, irog],
      ['platform-hub', 'MES, IoT e segurança', Layers, irog],
    ]),
    section('Administração', [
      ['admin-shifts','Turnos dos operadores',CalendarClock,user.role==='admin'],
      ['admin-links','Contas dos operadores',UserCheck,user.role==='admin'],
      ['admin-catalog', 'Cadastros industriais', Settings2, isAdmin],
      ['admin-users', 'Usuários e permissões', Users, user.role==='admin'],
      ['admin-settings', 'Configurações', SlidersHorizontal, isAdmin],
    ]),

  ].filter((g) => g.items.length);
  const normalize = (v: string) =>
    v
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  const term = normalize(search);
  const groups = sections
    .map((g) => ({
      ...g,
      items: g.items.filter((i) =>
        normalize(
          [
            g.title,
            i.label,
            ROUTE_TITLES[i.id].title,
            i.id,
            i.id === 'irog-balance' ? '101 201 301 501 502' : '',
          ].join(' '),
        ).includes(term),
      ),
    }))
    .filter((g) => g.items.length);
  const meta = {
    ...ROUTE_TITLES[activeRoute],
    section:
      sections.find((g) => g.items.some((i) => i.id === activeRoute))?.title ??
      ROUTE_TITLES[activeRoute].section,
  };

  const handleSelect = (route: AppRoute) => {
    setSearch('');
    setExpanded({});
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
        className={`fixed lg:sticky lg:top-0 h-dvh inset-y-0 left-0 z-50 w-72 max-w-[90vw] bg-[#0a3832] text-slate-100 flex flex-col shrink-0 transition-transform duration-200 shadow-xl lg:shadow-none border-r border-black/15 ${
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

        <label className="mx-3 mt-3 flex items-center gap-2 rounded-lg bg-black/15 border border-white/15 px-3 focus-within:border-teal-300">
          <Search className="w-4 h-4 text-teal-200" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSearch('');
              if (e.key === 'Enter' && groups.length === 1 && groups[0].items.length === 1)
                handleSelect(groups[0].items[0].id);
            }}
            className="min-w-0 w-full py-2.5 bg-transparent outline-none text-sm text-white placeholder:text-teal-100/70"
            aria-label="Buscar no menu"
            placeholder="Buscar no menu"
          />
        </label>
        <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto" aria-label="Navegação principal">
          {!groups.length && <p className="p-3 text-sm">Nenhuma opção encontrada.</p>}
          {groups.map((g) => {
            const current = g.items.some((i) => i.id === activeRoute);
            const open = !!term || (expanded[g.title] ?? current);
            const Icon = g.items[0].icon;
            return (
              <div key={g.title} className="border-b border-white/10 pb-1">
                <button
                  type="button"
                  aria-expanded={open}
                  disabled={!!term}
                  onClick={() => setExpanded((s) => ({ ...s, [g.title]: !open }))}
                  className="flex w-full gap-2.5 items-center py-3 px-2 font-semibold text-sm hover:bg-white/10 rounded-lg"
                >
                  <Icon className="w-4 h-4 text-teal-300" />
                  <span>{g.title}</span>
                  {g.title==='Suporte de TI' && unread>0 && <span className="bg-amber-300 text-slate-950 px-2 rounded-full text-xs" aria-label={unread+' chamados com novidades'}>{unread}</span>}
                  <ChevronDown
                    className={'ml-auto w-4 h-4 transition-transform ' + (open ? 'rotate-180' : '')}
                  />
                </button>
                {open && (
                  <div className="ml-4 pl-2 border-l border-teal-200/25 space-y-1 mb-2">
                    {g.items.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        aria-current={item.id === activeRoute ? 'page' : undefined}
                        onClick={() => handleSelect(item.id)}
                        className={
                          'w-full min-h-10 text-left text-sm px-3 py-2 rounded-md ' +
                          (item.id === activeRoute
                            ? 'bg-teal-600 text-white font-semibold'
                            : 'text-teal-50/90 hover:bg-white/10')
                        }
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-teal-500/15 bg-[#082e29]/50 text-xs text-teal-100/80 space-y-1">
          <div className="font-medium text-white truncate">{user.full_name}</div>
          <div className="text-teal-300/80 truncate">
            {{admin:'Administração',ti:'Tecnologia',operator:'Operador',director:'Diretoria',sector_manager:'Gestão de setor',industrial_manager:'Gestão industrial'}[user.role]}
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
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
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
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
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
          <CalculationHelp route={activeRoute} title={meta.title}>
            <div className="mt-3">{children}</div>
          </CalculationHelp>
        </main>
        {activeRoute!=='admin-tv' && user.permissions.communication!==false && <Chat key={user.id} canSend={user.permissions.direct!==false}/>}
      </div>
    </div>
  );
}
