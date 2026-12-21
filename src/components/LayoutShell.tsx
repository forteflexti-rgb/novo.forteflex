import Chat from './Chat';
import {mail} from './Communication';

import { portal } from '../lib/tickets';
import { CalculationHelp } from './CalculationHelp';
import React, { useState } from 'react';
import {Search,ChevronDown,LogOut,Menu,X,Tv,Sun,Moon} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

import { BrandMark } from './BrandMark';
import { usePortalConfig, DEFAULT_PORTAL_CONFIG } from '../lib/portalConfig';

export type {AppRoute} from '../lib/navigation';
import {visibleGroups,routeIds,type AppRoute} from '../lib/navigation';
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
  const allowed=routeIds(user)
  const tickets=allowed.includes('service-orders')
  const communication=allowed.includes('communication')
  const [unread,setUnread]=useState(0);
  React.useEffect(()=>{
    setUnread(0);
    if(!user||!tickets)return;
    let alive=true;
    const update=()=>{if(!document.hidden)portal<{count:number}>('badge').then(v=>{if(alive)setUnread(v.count)}).catch(()=>{})};
    update();const timer=setInterval(update,60000);
    window.addEventListener('tickets:change',update);window.addEventListener('focus',update);
    return ()=>{alive=false;clearInterval(timer);window.removeEventListener('tickets:change',update);window.removeEventListener('focus',update)};
  },[user?.id,tickets]);
  const [pending,setPending]=useState(0)
  React.useEffect(()=>{
    setPending(0)
    if(!communication)return
    let alive=true
    const update=()=>{if(!document.hidden)mail('count').then(n=>{if(alive)setPending(n)}).catch(()=>{})}
    update()
    const timer=setInterval(update,30000)
    window.addEventListener('mail:change',update)
    return ()=>{alive=false;clearInterval(timer);window.removeEventListener('mail:change',update)}
  },[user?.id,communication])
  if (!user) return null;


  const sections=visibleGroups(user,pending)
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
            i.id==='service-orders' ? 'suporte de ti' : '',
            i.id==='dashboard-builder' ? 'criar painéis' : '',
            ROUTE_TITLES[i.id].title,
            i.id,
            i.id === 'irog-balance' ? '101 201 301 501 502' : '',
          ].join(' '),
        ).includes(term),
      ),
    }))
    .filter((g) => g.items.length);
  const activeGroup = sections.find(g=>g.items.some(i=>i.id===activeRoute));
  const meta = {
    section: activeGroup?.title ?? ROUTE_TITLES[activeRoute].section,
    title: activeGroup?.items.find(i=>i.id===activeRoute)?.label ?? ROUTE_TITLES[activeRoute].title,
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
            const Icon = g.items[0].icon;
            if (g.items[0].id === 'dashboard-builder') return (
              <button key={g.title} type="button" aria-current={current?'page':undefined}
                onClick={()=>handleSelect('dashboard-builder')}
                className={'flex w-full text-left gap-2 items-center rounded-lg px-2 py-3 text-sm font-semibold '+(current?'bg-teal-600 text-white':'bg-white/10 hover:bg-white/20')}>
                <Icon className="w-4 h-4 shrink-0"/>
                <span>{g.title}<span className="block text-xs font-normal text-teal-100">Em desenvolvimento</span></span>
              </button>
            );
            const open = !!term || (expanded[g.title] ?? current);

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
                  {g.items.some(i=>i.id==='service-orders') && unread>0 && <span className="bg-amber-300 text-slate-950 px-2 rounded-full text-xs" aria-label={unread+' chamados com novidades'}>{unread}</span>}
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
            {user.is_master?'Admin Master':{admin:'Administração',ti:'Tecnologia',operator:'Operador',director:'Diretoria',sector_manager:'Gestão de setor',industrial_manager:'Gestão industrial'}[user.role]}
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
              {meta.section!==meta.title && <>
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">{meta.section}</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              </>}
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
              <span>{user.is_master?'Admin Master':{admin:'Administrador',ti:'TI',operator:'Operador',director:'Diretoria',industrial_manager:'Gestor industrial',sector_manager:'Gestor de setor'}[user.role]}</span>
            </div>
            {allowed.includes('admin-tv') && (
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
          {activeRoute==='dashboard-builder' ? children : <CalculationHelp route={activeRoute} title={meta.title}>
            <div className="mt-3">{children}</div>
          </CalculationHelp>}
        </main>
        {activeRoute!=='admin-tv' && communication && <Chat key={user.id} canSend={user.permissions.direct!==false}/>}
      </div>
    </div>
  );
}
