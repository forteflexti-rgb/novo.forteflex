import { supabase } from './supabase';

export const priority = { critical: 'Crítica', high: 'Alta', medium: 'Média', low: 'Baixa' };
export const category = {
  systems_erp: 'Sistemas e Iniflex',
  hardware: 'Computadores e equipamentos',
  network_internet: 'Rede e internet',
  printers_labels: 'Impressoras e etiquetas',
  access_passwords: 'Contas e acessos',
  telephony: 'Telefonia',
  other: 'Outras demandas',
};
export const status = {
  open: 'Aberto',
  in_progress: 'Em atendimento',
  waiting: 'Aguardando solicitante',
  completed: 'Resolvido',
  closed: 'Encerrado',
  cancelled: 'Cancelado',
};
export const actions = {
  open: 'Abertura',
  manage: 'Atualização da TI',
  note: 'Nota interna',
  reply: 'Mensagem',
  reopen: 'Reabertura',
  close: 'Solução confirmada',
  cancel: 'Cancelamento',
};
export type State = keyof typeof status;
export type Priority = keyof typeof priority;
export type Category = keyof typeof category;
export type Action = keyof typeof actions;
export type Settings = {
  staff: boolean;
  sectors: { id: string; name: string }[];
  agents: { id: string; name: string }[];
  targets: { priority: Priority; response: number; resolve: number }[];
};
export type Ticket = {
  id: string;
  ticket_number: string;
  title: string;
  category: Category;
  priority: Priority;
  status: State;
  created_at: string;
  updated_at: string;
  requester_id: string;
  requester: string;
  assigned_to_id: string | null;
  agent_name: string | null;
  sector: string;
  line_or_location: string | null;
  equipment: string | null;
  response_due: string | null;
  resolve_due: string | null;
  first_response_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  rating: number | null;
  unread: boolean;
};
export type Detail = {
  ticket: Ticket & {
    revision: number;
    contact: string | null;
    description: string;
    solution: string | null;
    sector_id: string;
  };
  events: {
    id: number;
    author: string;
    author_name: string;
    staff: boolean;
    internal: boolean;
    action: Action;
    message: string;
    changes: { status?: State; priority?: Priority; category?: Category; agent?: string; rating?: number };
    at_time: string;
    file_name: string | null;
  }[];
};
export const active = (t: Ticket) => ['open', 'in_progress', 'waiting'].includes(t.status);
export const stamp = (s: string | null) =>
  s
    ? new Date(s).toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : '—';
export const deadline = (t: Ticket) =>
  !active(t) ? null : !t.first_response_at && t.response_due ? t.response_due : t.resolve_due;
export const late = (t: Ticket) => !!deadline(t) && Date.parse(deadline(t)!) < Date.now();
export async function portal<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw Error('Conexão com a central indisponível.');
  const { data, error } = await supabase.rpc('ti_portal', { p_action: action, p_data: params });
  if (error)
    throw Error(
      error.code === 'P0001'
        ? error.message
        : 'O servidor não confirmou a operação. Atualize a fila antes de tentar novamente.',
    );
  return data as T;
}
export async function listTickets() {
  const items = new Map<string, Ticket>();
  for (let offset = 0; ; offset += 200) {
    const page = await portal<Ticket[]>('list', { offset });
    for (const t of page) items.set(t.id, t);
    if (page.length < 200) return Array.from(items.values());
  }
}
export async function attachment(file: File | null) {
  if (!file?.size) return {};
  if (file.size > 2097152 || !['image/png', 'image/jpeg', 'application/pdf'].includes(file.type))
    throw Error('Escolha um PDF, PNG ou JPEG de até 2 MB.');
  const bytes = await new Promise<string>((ok, fail) => {
    const reader = new FileReader();
    reader.onerror = () => fail(Error('Não foi possível ler o anexo.'));
    reader.onload = () => ok(String(reader.result).split(',')[1]);
    reader.readAsDataURL(file);
  });
  return { bytes, mime: file.type };
}
export async function downloadFile(id: string, event: number) {
  const f = await portal<{ bytes: string; name: string }>('file', { id, event });
  saveFile(
    new Blob([Uint8Array.from(atob(f.bytes), (c) => c.charCodeAt(0))], { type: 'application/octet-stream' }),
    f.name,
  );
}
function saveFile(data: Blob, name: string) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function exportTickets(rows: Ticket[]) {
  const cells = [
    [
      'Protocolo',
      'Assunto',
      'Setor',
      'Solicitante',
      'Categoria',
      'Prioridade',
      'Situação',
      'Responsável',
      'Abertura',
      'Prazo de resposta',
      'Resposta',
      'Prazo de resolução',
      'Resolução',
      'Encerramento',
      'Nota',
    ],
    ...rows.map((t) => [
      t.ticket_number,
      t.title,
      t.sector,
      t.requester,
      category[t.category],
      priority[t.priority],
      status[t.status],
      t.agent_name,
      stamp(t.created_at),
      stamp(t.response_due),
      stamp(t.first_response_at),
      stamp(t.resolve_due),
      stamp(t.resolved_at),
      stamp(t.closed_at),
      t.rating,
    ]),
  ];
  const csv = cells
    .map((line) =>
      line
        .map(
          (x) =>
            '"' +
            String(x ?? '')
              .replace(/^([\s]*[=+@-])/, "'$1")
              .replaceAll('"', '""') +
            '"',
        )
        .join(';'),
    )
    .join('\r\n');
  saveFile(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), 'chamados-ti.csv');
}
