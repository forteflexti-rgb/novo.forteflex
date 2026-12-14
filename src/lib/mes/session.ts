/** Histórico local de uma sessão de apontamento. Não envia comandos ao equipamento. */
type Action = 'iniciar' | 'pausar' | 'retomar' | 'encerrar';
type State = 'nova' | 'ativa' | 'pausada' | 'encerrada';
export type SessionEvent = Readonly<{
  id: string;
  action: Action;
  at: number; // milissegundos UTC
  operator: string;
  reason?: string;
}>;
export type Session = Readonly<{
  id: string;
  resource: string;
  order: string;
  step: string;
  state: State;
  events: readonly SessionEvent[];
  workedMs: number;
  pausedMs: number;
}>;

const transitions: Record<State, Partial<Record<Action, State>>> = {
  nova: { iniciar: 'ativa' },
  ativa: { pausar: 'pausada', encerrar: 'encerrada' },
  pausada: { retomar: 'ativa', encerrar: 'encerrada' },
  encerrada: {},
};

export function newSession(id: string, resource: string, order: string, step: string): Session {
  if (![id, resource, order, step].every((value) => value.trim())) {
    throw new Error('Informe sessão, máquina, OP e etapa.');
  }
  return { id, resource, order, step, state: 'nova', events: [], workedMs: 0, pausedMs: 0 };
}

export function recordEvent(session: Session, event: SessionEvent): Session {
  if (!event.id.trim() || !event.operator.trim() || !Number.isSafeInteger(event.at) || event.at < 0) {
    throw new Error('Identificador, operador ou horário inválido.');
  }
  const previous = session.events.find((e) => e.id === event.id);
  if (previous) {
    if (
      previous.action === event.action &&
      previous.at === event.at &&
      previous.operator === event.operator &&
      previous.reason === event.reason
    )
      return session;
    throw new Error('Identificador de evento reutilizado com dados diferentes.');
  }
  const state = transitions[session.state][event.action];
  if (!Object.hasOwn(transitions[session.state], event.action) || !state) {
    throw new Error('Transição inválida para a sessão.');
  }
  if (event.action === 'pausar' && !event.reason?.trim()) throw new Error('Informe o motivo da pausa.');
  const last = session.events.at(-1);
  const elapsed = last ? event.at - last.at : 0;
  if (elapsed < 0) throw new Error('Horário anterior ao último registro.');
  return {
    ...session,
    state,
    events: [...session.events, { ...event }],
    workedMs: session.workedMs + (session.state === 'ativa' ? elapsed : 0),
    pausedMs: session.pausedMs + (session.state === 'pausada' ? elapsed : 0),
  };
}

/** Recalcula os totais pelo histórico, inclusive depois de reabrir a tela. */
export function restoreSession(session: Session, operator: string): Session {
  const start = newSession(session.id, session.resource, session.order, session.step);
  if (!session.events.length) throw new Error('Sessão sem histórico.');
  return session.events.reduce((current, event) => {
    if (event.operator !== operator) throw new Error('Operador incompatível.');
    return recordEvent(current, event);
  }, start);
}

export function elapsedTimes(session: Session, now: number) {
  const delta = Math.max(0, now - (session.events.at(-1)?.at ?? now));
  return {
    worked: session.workedMs + (session.state === 'ativa' ? delta : 0),
    paused: session.pausedMs + (session.state === 'pausada' ? delta : 0),
  };
}

export function updateJournal(history: Session[], expected: Session | null, event: SessionEvent, target: Session) {
  const active = history.find((s) => s.state !== 'encerrada');
  if (active?.id !== expected?.id || active?.events.length !== expected?.events.length)
    throw new Error('Outra aba alterou a sessão.');
  const next = recordEvent(active ?? target, event);
  return [next, ...history.filter((s) => s.id !== next.id)];
}
