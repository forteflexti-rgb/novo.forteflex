import type React from 'react';
import type { UserProfile, UserPermissions } from '../types';
import { canUseAiReports, canViewIrog, isAdminUser } from './access';
import { Mail } from 'lucide-react';
import {
  BarChart3,
  ClipboardPlus,
  ClipboardList,
  Users,
  Settings2,
  FileSpreadsheet,
  UploadCloud,
  SlidersHorizontal,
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
  MonitorPlay,
} from 'lucide-react';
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
  | 'communication'
  | 'mine'
  | 'admin-links'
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

export type Viewer = Pick<UserProfile, 'role' | 'permissions'>;
export function profileGroups(user: Viewer, pending = 0) {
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
    section('Diretoria e indicadores', [
      ['board', 'Diretoria', Briefcase, irog],
      ['admin-dashboard', 'Resumo da produção', BarChart3, isAdmin],
      ['admin-tv', 'Modo TV', Tv, isAdmin],
    ]),
    section('Dashboard Personalizado', [
      ['dashboard-builder', 'Dashboard Personalizado', LayoutGrid, irog],
    ]),
    section('MES · Chão de fábrica', [
      ['irog-resource-panel', 'Painel do turno', MonitorPlay, irog],
      ['irog-iniflex', 'Apontamentos Iniflex', ClipboardList, irog],
      ['mes-session', 'Diário de execução', CalendarClock],
    ]),
    section('IROG e eficiência', [
      ['irog-factory', 'IROG da fábrica', Gauge, irog],
      ['irog-drilldown', 'Setores e linhas', Network, irog],
      ['irog-machines', 'IROG por máquina', Factory, irog],
      ['irog-history101', 'Extrusora 101 · Conferência e histórico', CalendarClock, irog],
      ['irog-balance', 'Desempenho por máquina', BarChart3, irog],
      ['irog-efficiency', 'Eficiência por turno e OP', Activity, irog],
      ['irog-operators', 'Eficiência individual (IEO)', UserCheck, irog],
      ['mine', 'Minha produção', Gauge, user.role === 'operator'],
      ['downtime-analytics', 'Análise de paradas', PauseCircle, irog],
      ['indicator-dictionary', 'Guia de indicadores', BookOpen, irog],
    ]),
    section('PCP e APS', [
      ['aps-planning', 'Simulação e Gantt', CalendarClock, irog],
      ['orders-analytics', 'Produção por OP', ClipboardList, irog],
      ['commercial', 'Prazos por cliente', Briefcase, ['admin', 'director', 'industrial_manager'].includes(user.role)],
    ]),
    section('Qualidade', [
      ['quality-log', 'Inspeções e lotes', ShieldCheck],
      ['loss-analytics', 'Análise de perdas', PackageX, irog],
    ]),
    section('Manutenção', [
      ['maintenance-log', 'Manutenção industrial', Settings2],
    ]),
    section('Inteligência industrial e BI', [
      ['economic-impact', 'Impacto econômico', DollarSign, irog],
      ['admin-reports', 'Relatórios', FileSpreadsheet, isAdmin],
      ['ai-reports', 'Relatórios com IA', Sparkles, ai],
    ]),
    section('Comunicação interna', [
      ['communication', 'Mensagens' + (pending ? ' (' + pending + ')' : ''), Mail, user.permissions.communication !== false],
    ]),
    section('Central de TI', [
      ['service-orders', isAdmin ? 'Fila de chamados' : 'Meus chamados', LifeBuoy],
    ]),
    section('Integrações e auditoria', [
      ['data-quality', 'Qualidade dos dados', ShieldCheck, irog],
      ['admin-imports', 'Integração Iniflex', UploadCloud, isAdmin],
      ['admin-alerts', 'Alertas e auditoria', BellRing, irog],
      ['platform-hub', 'MES, IoT e segurança', Layers, irog],
    ]),
    section('Administração e parâmetros', [
      ['admin-users', 'Usuários e permissões', Users, user.role === 'admin'],
      ['admin-links', 'Contas dos operadores', UserCheck, user.role === 'admin'],
      ['admin-shifts', 'Turnos dos operadores', CalendarClock, user.role === 'admin'],
      ['admin-catalog', 'Cadastros industriais', Settings2, isAdmin],
      ['ai-formulas', 'Fórmulas e metas', Calculator, ai],
      ['admin-settings', 'Configurações', SlidersHorizontal, isAdmin],
    ]),
    section('Contingência', [
      ['production-entry', 'Registrar produção', ClipboardPlus, !!user.permissions.can_create_records],
      ['downtimes', 'Apontar parada', PauseCircle],
      ['losses', 'Registrar perda', PackageX],
      ['my-records', 'Meus registros', ClipboardList, !isAdmin && ownRecords],
      ['admin-records', 'Todos os registros', ClipboardList, isAdmin],
    ]),
  ].filter((g) => g.items.length);

  return sections;
}
export function enabled(p: UserPermissions, id: AppRoute) {
  return id === 'admin-users' || !p.custom_menu || p[`screen_${id}`] === true;
}
export function visibleGroups(user: Viewer, pending = 0) {
  return profileGroups(user, pending)
    .map((g) => ({ ...g, items: g.items.filter((i) => enabled(user.permissions, i.id)) }))
    .filter((g) => g.items.length);
}
export function routeIds(user?: Viewer | null) {
  return user ? visibleGroups(user).flatMap((g) => g.items.map((i) => i.id)) : [];
}
export function changeScreens(user: Viewer, ids: AppRoute[], on: boolean) {
  const next = { ...user.permissions };
  if (!next.custom_menu) for (const id of routeIds(user)) next[`screen_${id}`] = true;
  next.custom_menu = true;
  for (const id of ids) next[`screen_${id}`] = on;
  return next;
}
export function restoreMenu(p: UserPermissions) {
  return Object.fromEntries(
    Object.entries(p).filter(([k]) => !k.startsWith('screen_') && k !== 'custom_menu'),
  ) as unknown as UserPermissions;
}
