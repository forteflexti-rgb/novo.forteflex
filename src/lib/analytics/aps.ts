/**
 * Motor analítico de PCP e APS (FASE 14).
 * Compara carga comprometida de OPs abertas/em andamento contra a capacidade disponível de calendário,
 * permitindo simulações isoladas (nunca altera ordens oficiais do Iniflex).
 */

export interface ApsMachineLoad {
  machineId: string;
  machineCode: string;
  machineName: string;
  openOrdersCount: number;
  delayedOrdersCount: number;
  committedMinutes: number;
  availableMinutes: number;
  utilizationPercent: number | null;
  status: 'gargalo' | 'atencao' | 'disponivel' | 'sem_calendario';
}

export interface ApsSummary {
  totalOpenOrders: number;
  totalDelayedOrders: number;
  bottleneckCount: number;
  machines: ApsMachineLoad[];
}

export function analyzeMachineLoad(input: {
  today: string;
  capacityMultiplier?: number; // 1.0 = oficial; >1 ou <1 = cenário simulado
  machines: Array<{ id: string; code: string; name: string; active: boolean }>;
  orders: Array<{
    id: string;
    order_number: string;
    machine_id?: string | null;
    planned_quantity: number;
    status: string;
    due_date?: string | null;
  }>;
  calendars: Array<{ machine_id: string | null; available_minutes: number }>;
  standards: Array<{ machine_id: string; theoretical_capacity_per_hour: number | null; is_current?: boolean }>;
  horizonDays?: number;
}): ApsSummary {
  const horizon = Math.max(1, input.horizonDays ?? 7);
  const mult = input.capacityMultiplier && input.capacityMultiplier > 0 ? input.capacityMultiplier : 1;

  const activeMachines = input.machines.filter((m) => m.active);
  const openOrders = input.orders.filter((o) => o.status === 'open' || o.status === 'in_progress');
  const delayed = openOrders.filter((o) => o.due_date && o.due_date < input.today);

  const machines: ApsMachineLoad[] = activeMachines.map((m) => {
    const mOrders = openOrders.filter((o) => o.machine_id === m.id);
    const mDelayed = mOrders.filter((o) => o.due_date && o.due_date < input.today).length;

    const mCal = input.calendars.filter((c) => c.machine_id === m.id);
    const avgDailyMinutes =
      mCal.length > 0 ? mCal.reduce((s, c) => s + Number(c.available_minutes || 0), 0) / Math.min(6, mCal.length) : 0;
    const availableMinutes = Math.round(avgDailyMinutes * horizon * mult);

    const std = input.standards.find((s) => s.machine_id === m.id && (s.is_current ?? true) && (s.theoretical_capacity_per_hour ?? 0) > 0);
    const ratePerHour = std?.theoretical_capacity_per_hour ?? null;
    const committedMinutes =
      ratePerHour && ratePerHour > 0
        ? Math.round(mOrders.reduce((s, o) => s + (Number(o.planned_quantity || 0) / ratePerHour) * 60, 0))
        : 0;

    const utilizationPercent =
      availableMinutes > 0 ? Math.round((committedMinutes / availableMinutes) * 1000) / 10 : null;

    let status: ApsMachineLoad['status'] = 'sem_calendario';
    if (availableMinutes > 0) {
      if ((utilizationPercent ?? 0) > 100) status = 'gargalo';
      else if ((utilizationPercent ?? 0) >= 85) status = 'atencao';
      else status = 'disponivel';
    }

    return {
      machineId: m.id,
      machineCode: m.code,
      machineName: m.name,
      openOrdersCount: mOrders.length,
      delayedOrdersCount: mDelayed,
      committedMinutes,
      availableMinutes,
      utilizationPercent,
      status,
    };
  });

  return {
    totalOpenOrders: openOrders.length,
    totalDelayedOrders: delayed.length,
    bottleneckCount: machines.filter((m) => m.status === 'gargalo').length,
    machines: machines.sort((a, b) => (b.utilizationPercent ?? -1) - (a.utilizationPercent ?? -1)),
  };
}
