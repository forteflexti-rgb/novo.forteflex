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
    section('Dashboard Personalizado', [
      ['dashboard-builder', 'Dashboard Personalizado', LayoutGrid, irog],
    ]),
    section('Visão geral', [
      ['irog-factory', 'IROG da fábrica', Gauge, irog],
      ['board', 'Diretoria', Briefcase, irog],
      ['irog-drilldown', 'Setores e linhas', Network, irog],
      ['admin-tv', 'Modo TV', Tv, isAdmin],
    ]),
    section('Máquinas', [
      ['irog-history101', 'Extrusora 101 · Histórico', CalendarClock, irog],
      ['irog-resource-panel', 'Painel do turno', MonitorPlay, irog],
      ['irog-machines', 'IROG por máquina', Factory, irog],
      ['irog-balance', 'Desempenho por máquina', BarChart3, irog],
      ['irog-efficiency', 'Eficiência por turno e OP', Activity, irog],
    ]),
    section('Operadores', [
      ['mine', 'Minha produção', Gauge, user.role === 'operator'],
      ['irog-operators', 'Eficiência individual (IEO)', UserCheck, irog],
    ]),
    section('Produção e registros', [
      ['admin-dashboard', 'Resumo da produção', BarChart3, isAdmin],
      ['irog-iniflex', 'Apontamentos Iniflex', ClipboardList, irog],
      ['orders-analytics', 'Produção por OP', ClipboardList, irog],
      ['admin-records', 'Todos os registros', ClipboardList, isAdmin],
      ['my-records', 'Meus registros', ClipboardList, !isAdmin && ownRecords],
    ]),
    section('Comunicação interna', [
      [
        'communication',
        'Mensagens' + (pending ? ' (' + pending + ')' : ''),
        Mail,
        user.permissions.communication !== false,
      ],
    ]),
    section('Suporte de TI', [['service-orders', isAdmin ? 'Fila de chamados' : 'Meus chamados', LifeBuoy]]),
    section('Contingência', [
      ['mes-session', 'Diário de execução', CalendarClock],
      ['production-entry', 'Registrar produção', ClipboardPlus, !!user.permissions.can_create_records],
      ['downtimes', 'Apontar parada', PauseCircle],
      ['losses', 'Registrar perda', PackageX],
    ]),
    section('Qualidade e manutenção', [
      ['quality-log', 'Inspeções e lotes', ShieldCheck],
      ['maintenance-log', 'Manutenção industrial', Settings2],
    ]),
    section('Planejamento e análises', [
      [
        'commercial',
        'Prazos por cliente',
        Briefcase,
        ['admin', 'director', 'industrial_manager'].includes(user.role),
      ],
      ['aps-planning', 'PCP e Gantt', CalendarClock, irog],
      ['downtime-analytics', 'Análise de paradas', PauseCircle, irog],
      ['loss-analytics', 'Análise de perdas', PackageX, irog],
      ['economic-impact', 'Impacto econômico', DollarSign, irog],
    ]),
    section('Relatórios e metas', [
      ['admin-reports', 'Relatórios', FileSpreadsheet, isAdmin],
      ['ai-reports', 'Relatórios com IA', Sparkles, ai],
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
      ['admin-shifts', 'Turnos dos operadores', CalendarClock, user.role === 'admin'],
      ['admin-links', 'Contas dos operadores', UserCheck, user.role === 'admin'],
      ['admin-catalog', 'Cadastros industriais', Settings2, isAdmin],
      ['admin-users', 'Usuários e permissões', Users, user.role === 'admin'],
      ['admin-settings', 'Configurações', SlidersHorizontal, isAdmin],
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
