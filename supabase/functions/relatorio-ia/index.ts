// Edge Function relatorio-ia — Relatórios com IA (Google Gemini) para a diretoria.
//
// POST { pergunta, periodo: { inicio, fim }, escopo, indicadores }
//   1. confere o usuário (admin, TI ou diretoria) pelo token da sessão;
//   2. grava o pedido em ai_reports (status "gerando") e responde { id } na hora;
//   3. em segundo plano, o Gemini lê o pacote de indicadores (os mesmos números das telas),
//      busca detalhes com consultas somente leitura (public.ia_consulta, com as permissões do
//      usuário) e entrega o relatório estruturado, gravado em ai_reports (status "pronto").
//
// Segredos: GEMINI_API_KEY (obrigatório); IA_MODELO (opcional, padrão gemini-3.5-flash —
// o plano gratuito da chave não libera os modelos Pro).
import { GoogleGenAI, type Content, type FunctionDeclaration, type Part } from 'npm:@google/genai@2';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const MODEL = Deno.env.get('IA_MODELO') || 'gemini-3.5-flash';
const MAX_TURNS = 12;
const MAX_RESULT_CHARS = 40_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const SYSTEM = `Você é o analista de dados industriais da FORTEFLEX, fábrica de embalagens plásticas flexíveis.
Quem pede o relatório é o dono da empresa ou a diretoria. Escreva em português do Brasil, direto,
para quem decide: primeiro a conclusão, depois os números que a sustentam.

## Regras
- NUNCA invente números. Todo valor do relatório vem do pacote de indicadores ou de uma consulta ao banco.
  Se um dado falta ou está "pendente", diga isso; não estime capacidade, meta, ciclo ou calendário.
- IROG, Disponibilidade, Desempenho (performance) e Qualidade: use SEMPRE os valores do pacote de
  indicadores, que são os mesmos das telas do sistema. Não recalcule o IROG a partir das tabelas.
- Use o banco (ferramenta consultar_banco) para detalhes que o pacote não traz: apontamentos, OPs,
  produtos, perdas por motivo/operador, paradas, comparações de outros períodos etc.
- Faça poucas consultas e objetivas (agregue com GROUP BY; no máximo 300 linhas voltam).
- Formatos: datas DD/MM/AAAA, números no padrão brasileiro (1.234,5), kg, minutos/horas, percentuais com 1 casa.
- Termine SEMPRE chamando a ferramenta entregar_relatorio, uma única vez, com o relatório completo.
- Tabelas: no máximo 8 colunas e 40 linhas; valores já formatados como texto.

## Fábrica (recursos = máquinas)
res-101 Extrusora Carnevalli 50 mm (3 turnos, seg–sáb) · res-201 Impressora 1 (2 turnos, seg–sex)
· res-301 Rebobinadeira 1 (sob demanda) · res-501 Corte e solda lateral · res-502 Corte e solda fundo
(501/502: 2 turnos seg–sáb + 3º turno extra). Turno = 420 min líquidos. Fonte dos dados: ERP Iniflex
(agente lê a API a cada ~20 min; só apontamentos ENCERRADOS aparecem). Out/2026 veio de planilha.

## Metodologia IROG (cálculo por recurso × dia × turno, consolidado somando tempos)
Disponibilidade = tempo de operação ÷ tempo programado; Desempenho = tempo padrão produzido ÷ tempo de operação;
Qualidade = (kg produzido − kg perdido) ÷ kg produzido; IROG = D × P × Q.
Padrões de ciclo PROVISÓRIOS (ritmo demonstrado) valem até a engenharia cadastrar os oficiais.
IEO (Índice de Eficiência do Operador) só existe para a extrusora 101.

## Banco (PostgreSQL, esquema public; só SELECT)
- production_events: apontamentos do Iniflex. resource_id, product_id, order_id, shift_id, operator_name,
  production_date (date), started_at, ended_at, worked_minutes, quantity, unit (kg|mt|mil|un), net_weight_kg, source.
- production_records: consolidado diário por recurso × turno × produto × OP. production_date, resource_id,
  shift_id, product_id, order_number, produced_quantity, approved_quantity, loss_quantity, unit_of_measure,
  operating_minutes, total_downtime_minutes, operator_names, source ('iniflex_api' | 'iniflex_report' | ...).
- loss_events: perdas. resource_id, production_date, reason_id → loss_reasons(id, name, category), reason_text,
  weight_kg, quantity, unit, order_id, product_id, machine_operator_name (operador da máquina), operator_name (quem lançou).
- downtime_records: paradas. resource_id, production_date, reason_id → downtime_reasons(id, name, category, is_planned),
  reason, duration_minutes, shift_id, description, source.
- production_orders: OPs. order_number, product_id, planned_quantity, unit, planned_weight_kg, status, iniflex_status,
  planned_start, planned_end, due_date, resource_id.
- production_order_operations: roteiro da OP. order_number, step_code, resource_id, planned_quantity, planned_minutes,
  status_label, scheduled_start/end, actual_start/end.
- products(id, sku, name, category, unit_of_measure) · resources(id, code, name, schedule_mode) ·
  shifts(id, code, name, start_time, end_time) · sectors(id, name) · production_lines(id, name)
- resource_standards: padrões de ciclo (resource_id, product_id, standard_type, value, unit, source, valid_from/to).
- work_calendars / calendar_exceptions: calendário aprovado e exceções (feriados, turnos extras).
- sync_runs: execuções do agente do Iniflex (status, started_at, finished_at, command).
Dica: filtre sempre por production_date no período pedido; para nomes, faça JOIN com products/resources.`;

const TOOLS: FunctionDeclaration[] = [
  {
    name: 'consultar_banco',
    description:
      'Executa UMA consulta SQL somente leitura (SELECT ou WITH ... SELECT) no banco da fábrica e devolve as linhas em JSON (no máximo 300). Use agregações para resumir.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        motivo: { type: 'string', description: 'Em uma frase, o que esta consulta busca (aparece para o usuário).' },
        sql: { type: 'string', description: 'A consulta SELECT, sem ponto e vírgula no meio.' },
      },
      required: ['motivo', 'sql'],
      additionalProperties: false,
    },
  },
  {
    name: 'entregar_relatorio',
    description: 'Entrega o relatório final ao usuário. Chame uma única vez, no fim.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        resumo: { type: 'string', description: 'Conclusão principal em 2 a 4 frases.' },
        destaques: {
          type: 'array',
          description: 'De 2 a 6 números-chave.',
          items: {
            type: 'object',
            properties: {
              rotulo: { type: 'string' },
              valor: { type: 'string' },
              comentario: { type: 'string' },
              tendencia: { type: 'string', enum: ['bom', 'ruim', 'neutro'] },
            },
            required: ['rotulo', 'valor', 'comentario', 'tendencia'],
            additionalProperties: false,
          },
        },
        secoes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              titulo: { type: 'string' },
              texto: { type: 'string', description: 'Parágrafos separados por linha em branco.' },
              colunas: { type: 'array', items: { type: 'string' }, description: 'Cabeçalho da tabela; vazio se não houver tabela.' },
              linhas: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
            },
            required: ['titulo', 'texto', 'colunas', 'linhas'],
            additionalProperties: false,
          },
        },
        recomendacoes: { type: 'array', items: { type: 'string' } },
        limitacoes: { type: 'array', items: { type: 'string' }, description: 'Dados pendentes ou ressalvas.' },
      },
      required: ['titulo', 'resumo', 'destaques', 'secoes', 'recomendacoes', 'limitacoes'],
      additionalProperties: false,
    },
  },
];

interface Pedido {
  pergunta: string;
  periodo: { inicio: string; fim: string };
  escopo?: string;
  indicadores?: unknown;
}

async function gerar(db: SupabaseClient, id: string, pedido: Pedido) {
  const ai = new GoogleGenAI({ apiKey: Deno.env.get('GEMINI_API_KEY') });
  const consultas: Array<{ motivo: string; sql: string; linhas: number | null; erro: string | null }> = [];
  let entrada = 0;
  let saida = 0;

  const fmt = (d: string) => d.split('-').reverse().join('/');
  const contents: Content[] = [
    {
      role: 'user',
      parts: [
        {
          text:
            `Período: ${fmt(pedido.periodo.inicio)} a ${fmt(pedido.periodo.fim)}. Escopo: ${pedido.escopo || 'fábrica inteira'}.\n` +
            `Hoje é ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.\n\n` +
            `<indicadores>\n${JSON.stringify(pedido.indicadores ?? {})}\n</indicadores>`,
        },
        { text: `Pedido do usuário:\n${pedido.pergunta}` },
      ],
    },
  ];

  try {
    for (let turno = 0; turno < MAX_TURNS; turno++) {
      const resp = await ai.models.generateContent({
        model: MODEL,
        contents,
        config: { systemInstruction: SYSTEM, tools: [{ functionDeclarations: TOOLS }], maxOutputTokens: 32000 },
      });
      entrada += resp.usageMetadata?.promptTokenCount ?? 0;
      saida += (resp.usageMetadata?.candidatesTokenCount ?? 0) + (resp.usageMetadata?.thoughtsTokenCount ?? 0);

      const cand = resp.candidates?.[0];
      const motivoFim = String(cand?.finishReason ?? '');
      if (resp.promptFeedback?.blockReason || motivoFim === 'SAFETY' || motivoFim === 'PROHIBITED_CONTENT') {
        throw new Error('A IA recusou este pedido. Reformule a pergunta.');
      }
      if (motivoFim === 'MAX_TOKENS') throw new Error('O relatório ficou grande demais. Peça um recorte menor.');
      if (!cand?.content) throw new Error(`A IA não respondeu (${motivoFim || 'sem conteúdo'}).`);

      contents.push(cand.content);
      const chamadas = resp.functionCalls ?? [];

      const entrega = chamadas.find((c) => c.name === 'entregar_relatorio');
      if (entrega) {
        await db
          .from('ai_reports')
          .update({
            status: 'pronto',
            report: entrega.args,
            model: resp.modelVersion ?? MODEL,
            queries: consultas,
            input_tokens: entrada,
            output_tokens: saida,
            finished_at: new Date().toISOString(),
          })
          .eq('id', id);
        return;
      }

      if (chamadas.length === 0) {
        contents.push({ role: 'user', parts: [{ text: 'Entregue agora o relatório completo chamando a ferramenta entregar_relatorio.' }] });
        continue;
      }

      const respostas: Part[] = [];
      for (const c of chamadas) {
        const args = (c.args ?? {}) as { motivo?: unknown; sql?: unknown };
        const responder = (response: Record<string, unknown>) => respostas.push({ functionResponse: { id: c.id, name: c.name, response } });
        if (c.name !== 'consultar_banco' || typeof args.sql !== 'string') {
          responder({ erro: 'Ferramenta ou parâmetros inválidos.' });
          continue;
        }
        const motivo = typeof args.motivo === 'string' ? args.motivo : '';
        const { data, error } = await db.rpc('ia_consulta', { p_sql: args.sql });
        if (error) {
          consultas.push({ motivo, sql: args.sql, linhas: null, erro: error.message });
          responder({ erro: `Erro do banco: ${error.message}` });
          continue;
        }
        const linhas = Array.isArray(data) ? data.length : 0;
        consultas.push({ motivo, sql: args.sql, linhas, erro: null });
        let texto = JSON.stringify(data);
        if (texto.length > MAX_RESULT_CHARS) {
          texto = texto.slice(0, MAX_RESULT_CHARS) + `\n[resultado cortado: ${linhas} linhas no total; agregue mais a consulta]`;
        }
        responder({ linhas, resultado: texto });
      }
      contents.push({ role: 'user', parts: respostas });
      await db.from('ai_reports').update({ queries: consultas }).eq('id', id);
    }
    throw new Error('A IA não concluiu o relatório no limite de etapas. Tente um pedido mais específico.');
  } catch (err) {
    let msg = err instanceof Error ? err.message : String(err);
    const status = (err as { status?: number })?.status;
    if (status === 400 && /API key/i.test(msg)) msg = 'Chave da API do Gemini inválida (segredo GEMINI_API_KEY no Supabase).';
    else if (status === 401 || status === 403) msg = 'Chave da API do Gemini sem permissão (segredo GEMINI_API_KEY no Supabase).';
    else if (status === 429) msg = 'Limite de uso da API do Gemini atingido (plano gratuito). Tente de novo em alguns minutos.';
    else if (status) msg = `Erro da API do Gemini (${status}): ${msg.slice(0, 300)}`;
    await db
      .from('ai_reports')
      .update({ status: 'erro', error_message: msg, queries: consultas, input_tokens: entrada, output_tokens: saida, finished_at: new Date().toISOString() })
      .eq('id', id);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ erro: 'Use POST.' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ erro: 'Faça login para gerar relatórios.' }, 401);
  if (!Deno.env.get('GEMINI_API_KEY')) {
    return json({ erro: 'A chave da API do Gemini ainda não foi cadastrada no Supabase (segredo GEMINI_API_KEY).' }, 503);
  }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });

  const { data: pode, error: errPode } = await db.rpc('can_use_ai_reports');
  if (errPode) return json({ erro: 'Sessão inválida. Entre de novo no sistema.' }, 401);
  if (!pode) return json({ erro: 'Relatórios com IA são liberados só para administração e diretoria.' }, 403);

  let pedido: Pedido;
  try {
    pedido = await req.json();
  } catch {
    return json({ erro: 'Pedido inválido.' }, 400);
  }
  const pergunta = (pedido?.pergunta ?? '').trim();
  const dataOk = (d: unknown) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (pergunta.length < 5) return json({ erro: 'Escreva ou dite o que você quer saber.' }, 400);
  if (pergunta.length > 4000) return json({ erro: 'Pedido longo demais (máximo 4.000 caracteres).' }, 400);
  if (!dataOk(pedido.periodo?.inicio) || !dataOk(pedido.periodo?.fim)) return json({ erro: 'Período inválido.' }, 400);

  const { data: linha, error } = await db
    .from('ai_reports')
    .insert({
      question: pergunta,
      period_start: pedido.periodo.inicio,
      period_end: pedido.periodo.fim,
      scope_label: pedido.escopo ?? null,
      model: MODEL,
    })
    .select('id')
    .single();
  if (error || !linha) return json({ erro: `Não foi possível registrar o pedido: ${error?.message ?? 'sem retorno'}` }, 500);

  EdgeRuntime.waitUntil(gerar(db, linha.id, { ...pedido, pergunta }));
  return json({ id: linha.id }, 202);
});
