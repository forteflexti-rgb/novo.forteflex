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
// Plano gratuito: o gemini-3.5-flash aceita só 20 chamadas/dia e cada pedido gasta de 5 a 8.
// Quando a cota de um modelo acaba (429), o pedido continua no próximo da lista.
const MODELOS = [...new Set([MODEL, ...(Deno.env.get('IA_MODELOS_RESERVA') || 'gemini-3.5-flash-lite').split(',').map((m) => m.trim()).filter(Boolean)])];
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
- PREFIRA a visão ia_maquina_dia (uma linha por máquina × dia, tudo em kg/minutos, já somado sem duplicar):
  resource_id, maquina_codigo ('101'...), maquina, dia (date), kg_produzido, kg_perda, apontamentos,
  minutos_apontados, minutos_programados (calendário aprovado: turnos − feriados + turnos extras; inclui dias
  programados sem produção), minutos_parada, paradas, lancamentos_perda, ops, operadores.
  Ex.: % de perda = 100 * sum(kg_perda) / nullif(sum(kg_produzido), 0).
  Atenção: minutos_apontados soma apontamentos que podem se sobrepor; limite com least(..., minutos_programados).
- ia_calendario_dia(resource_id, dia, minutos_programados, minutos_grade, minutos_retirados, minutos_extra): calendário
  também para datas futuras (até 60 dias) — use para "quanto falta até o fim do mês" em dias/minutos programados.

## Glossário de eficiência (para fórmulas em SQL)
- Ritmo (kg/h) = sum(kg_produzido) / (sum(minutos_apontados)/60).
- Aproveitamento do tempo programado (%) = 100 * least(sum(minutos_apontados), sum(minutos_programados)) / sum(minutos_programados).
- Produtividade sobre o programado (kg/h programada) = sum(kg_produzido) / (sum(minutos_programados)/60).
- Qualidade (%) = 100 * (1 − sum(kg_perda)/sum(kg_produzido)).
- Eficiência aproximada (%) = aproveitamento × (ritmo ÷ ritmo-meta) × qualidade — o ritmo-meta é dado pelo dono ou
  vem de resource_standards (standard_type 'rate_per_hour', unit 'kg', product_id null = padrão geral da máquina).
- O IROG OFICIAL (disponibilidade × desempenho × qualidade) é calculado pelo motor do sistema e não é reproduzível
  exatamente em SQL; se o dono pedir "IROG", diga nas observações que a fórmula é uma aproximação e que o valor
  oficial está nos painéis.
- REGRA CRÍTICA: nunca faça JOIN direto entre duas tabelas de fatos (production_events, production_records,
  loss_events, downtime_records): as linhas se multiplicam e os totais saem errados. Agregue cada uma numa
  subconsulta (GROUP BY) e só depois junte, ou use ia_maquina_dia.
- Produção em kg = production_events.net_weight_kg (approved_quantity/produced_quantity de production_records
  vêm na unidade do produto: mt, mil ou kg — não some unidades diferentes).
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

const SYSTEM_FORMULA = `
## MODO FÓRMULA (este pedido)
O dono quer um CÁLCULO que vire um indicador salvo, com meta, recalculado sozinho depois (sem IA).
1. Entenda o cálculo pedido. Explore o banco com consultar_banco se precisar.
2. Escreva UMA consulta SELECT que devolve a coluna "valor" (número). Use ia_maquina_dia sempre que der. Se o cálculo for por item
   (máquina, operador, produto, turno...), devolva também "rotulo" (texto), uma linha por item, ordenadas.
   Use {{inicio}} e {{fim}} (já são date) para o período escolhido na tela; NUNCA fixe datas.
   Pode usar current_date (ex.: dias que faltam no mês). Divisões com nullif(...,0). Arredonde no SQL.
3. Antes de propor, CONFIRA a ordem de grandeza com uma consulta simples (ex.: total de kg e de perda do
   período); se o resultado da fórmula não bater, ela está errada.
4. Chame propor_formula. O sistema testa a consulta no período; se der erro, corrija e chame de novo.
- Meta: use a meta que o dono disse. Se ele não disse, meta_sugerida = null (não invente);
  em caminho_para_meta explique o que seria preciso para melhorar, com números reais do período.
- "caminho_para_meta": passos concretos e calculados (ex.: "faltam 8.200 kg em 12 dias úteis = 683 kg/dia").
- Explique a fórmula em palavras simples, como para o dono da fábrica (sem SQL).`;

const SYSTEM_PERGUNTA = `
## DÚVIDAS: PERGUNTE ANTES DE CALCULAR
Se o pedido puder ser entendido de mais de um jeito que muda o resultado (qual máquina ou setor; qual definição de
eficiência; base de cálculo — tempo programado ou apontado, kg ou unidade; período da meta — dia, mês; a meta em si),
chame perguntar_ao_dono UMA vez, com uma pergunta curta e de 2 a 4 opções concretas. Não pergunte o que dá para
descobrir no banco, nem o período (vem da tela). Se o pedido já está claro, calcule direto.
Palavras que SEMPRE exigem pergunta, a não ser que o pedido já diga a definição:
- "eficiência", "rendimento", "desempenho", "produtividade", "OEE" sozinhos → pergunte qual definição, ex.:
  ["IROG aproximado (disponibilidade × ritmo × qualidade)", "Aproveitamento do tempo programado (%)",
   "Ritmo em kg/h comparado a uma meta de kg/h", "Produção em kg por hora programada"].
- meta sem unidade ou sem período (ex.: "meta de 80") → pergunte se é %, kg/h, kg por dia ou por mês.
- "da fábrica" em cálculo que pode ser por máquina → pergunte se quer um número só ou por máquina.
Exemplo claro (não perguntar): "percentual de perda sobre a produção em kg por máquina, meta abaixo de 1,5%".`;

const TOOL_PERGUNTA: FunctionDeclaration = {
  name: 'perguntar_ao_dono',
  description: 'Faz UMA pergunta de esclarecimento ao dono antes de calcular, quando o pedido é ambíguo. Encerra este pedido; a resposta dele vem num novo pedido.',
  parametersJsonSchema: {
    type: 'object',
    properties: {
      pergunta: { type: 'string', description: 'A pergunta, curta e direta.' },
      opcoes: { type: 'array', items: { type: 'string' }, description: 'De 2 a 4 respostas possíveis, concretas.' },
      motivo: { type: 'string', description: 'Por que a resposta muda o cálculo (uma frase).' },
    },
    required: ['pergunta', 'opcoes', 'motivo'],
    additionalProperties: false,
  },
};

const TOOL_FORMULA: FunctionDeclaration = {
  name: 'propor_formula',
  description: 'Propõe a fórmula final. O sistema executa a consulta no período e devolve o resultado ou o erro.',
  parametersJsonSchema: {
    type: 'object',
    properties: {
      nome: { type: 'string', description: 'Nome curto do indicador (ex.: "kg por dia — extrusora 101").' },
      explicacao: { type: 'string', description: 'A fórmula em palavras simples.' },
      sql: { type: 'string', description: 'SELECT com coluna valor (e rotulo, se por item), usando {{inicio}} e {{fim}}.' },
      unidade: { type: 'string', description: 'Ex.: kg, kg/h, %, min, OPs.' },
      casas_decimais: { type: 'integer', minimum: 0, maximum: 4 },
      meta_sugerida: { type: ['number', 'null'], description: 'Meta dita pelo dono; null se ele não disse.' },
      direcao: { type: 'string', enum: ['maior', 'menor'], description: '"maior" se quanto maior melhor; "menor" se quanto menor melhor (perdas, paradas).' },
      resultado_comentado: { type: 'string', description: 'O que o resultado no período mostra, em 1 a 3 frases.' },
      caminho_para_meta: { type: 'array', items: { type: 'string' } },
      observacoes: { type: 'array', items: { type: 'string' }, description: 'Ressalvas sobre os dados.' },
    },
    required: ['nome', 'explicacao', 'sql', 'unidade', 'casas_decimais', 'meta_sugerida', 'direcao', 'resultado_comentado', 'caminho_para_meta', 'observacoes'],
    additionalProperties: false,
  },
};

interface Pedido {
  tipo?: 'relatorio' | 'formula';
  /** Pedido anterior quando este responde a uma pergunta da IA. */
  anterior?: string;
  pergunta: string;
  periodo: { inicio: string; fim: string };
  escopo?: string;
  indicadores?: unknown;
}

async function gerar(db: SupabaseClient, id: string, pedido: Pedido) {
  const ai = new GoogleGenAI({ apiKey: Deno.env.get('GEMINI_API_KEY') });
  const formula = pedido.tipo === 'formula';
  // Até 2 rodadas de esclarecimento por cálculo; depois a IA decide e explica nas observações.
  const rodadas = (pedido.pergunta.match(/Resposta do dono:/g) ?? []).length;
  const podePerguntar = rodadas < 2;
  const tools = [...(formula ? [TOOLS[0], TOOL_FORMULA] : TOOLS), ...(podePerguntar ? [TOOL_PERGUNTA] : [])];
  const finalTool = formula ? 'propor_formula' : 'entregar_relatorio';
  let tentativasFormula = 0;
  let modeloAtual = 0;
  let sobrecarga = 0;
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
        { text: `${formula ? 'Cálculo pedido pelo dono' : 'Pedido do usuário'}:\n${pedido.pergunta}` },
        ...(podePerguntar
          ? [{ text: 'Antes de consultar o banco, decida: este pedido é ambíguo segundo as regras de DÚVIDAS? Se for, chame perguntar_ao_dono agora.' }]
          : [{ text: 'Já houve esclarecimentos suficientes: não pergunte mais; decida e registre as premissas nas observações.' }]),
      ],
    },
  ];

  try {
    for (let turno = 0; turno < MAX_TURNS; turno++) {
      let resp;
      try {
        resp = await ai.models.generateContent({
        model: MODELOS[modeloAtual],
        contents,
        config: { systemInstruction: (formula ? SYSTEM + SYSTEM_FORMULA : SYSTEM) + (podePerguntar ? SYSTEM_PERGUNTA : ''), tools: [{ functionDeclarations: tools }], maxOutputTokens: 32000 },
        });
      } catch (e) {
        const st = (e as { status?: number })?.status;
        if ((st === 503 || st === 500) && sobrecarga < 3) {
          sobrecarga++;
          await new Promise((r) => setTimeout(r, 4000 * sobrecarga));
          turno--;
          continue;
        }
        if ((st === 429 || st === 503) && modeloAtual < MODELOS.length - 1) {
          sobrecarga = 0;
          modeloAtual++;
          turno--;
          // As assinaturas de raciocínio valem só para o modelo que as gerou; o Gemini aceita
          // este valor documentado para pular a validação ao trocar de modelo no meio da conversa.
          for (const c of contents) {
            for (const part of c.parts ?? []) {
              if (part.functionCall) part.thoughtSignature = 'skip_thought_signature_validator';
              else delete part.thoughtSignature;
            }
          }
          continue;
        }
        throw e;
      }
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

      const duvida = podePerguntar ? chamadas.find((c) => c.name === 'perguntar_ao_dono') : undefined;
      if (duvida) {
        await db
          .from('ai_reports')
          .update({
            status: 'pergunta',
            report: duvida.args,
            model: resp.modelVersion ?? MODELOS[modeloAtual],
            queries: consultas,
            input_tokens: entrada,
            output_tokens: saida,
            finished_at: new Date().toISOString(),
          })
          .eq('id', id);
        return;
      }

      const entrega = chamadas.find((c) => c.name === finalTool);
      let relatorio: unknown = entrega?.args;
      if (entrega && formula) {
        // Testa a fórmula no período antes de entregar; erro volta para a IA corrigir.
        const args = (entrega.args ?? {}) as { sql?: unknown };
        const { data, error } = await db.rpc('formula_calcular', {
          p_sql: typeof args.sql === 'string' ? args.sql : '',
          p_inicio: pedido.periodo.inicio,
          p_fim: pedido.periodo.fim,
        });
        const linhas = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
        const semValor = !error && (linhas.length === 0 || !('valor' in linhas[0]));
        consultas.push({ motivo: 'Teste da fórmula no período', sql: String(args.sql ?? ''), linhas: error ? null : linhas.length, erro: error?.message ?? null });
        if ((error || semValor) && ++tentativasFormula < 4) {
          const problema = error
            ? `Erro do banco: ${error.message}`
            : linhas.length === 0
              ? 'A consulta não devolveu nenhuma linha no período. Ajuste (ex.: coalesce para 0) ou confira os filtros.'
              : 'A consulta precisa devolver uma coluna chamada "valor".';
          contents.push({ role: 'user', parts: [{ functionResponse: { id: entrega.id, name: entrega.name, response: { erro: problema } } }] });
          continue;
        }
        if (error) throw new Error(`A IA não conseguiu montar uma fórmula válida: ${error.message}`);
        relatorio = { ...(entrega.args as Record<string, unknown>), resultado: linhas };
      }
      if (entrega) {
        await db
          .from('ai_reports')
          .update({
            status: 'pronto',
            report: relatorio,
            model: resp.modelVersion ?? MODELOS[modeloAtual],
            queries: consultas,
            input_tokens: entrada,
            output_tokens: saida,
            finished_at: new Date().toISOString(),
          })
          .eq('id', id);
        return;
      }

      if (chamadas.length === 0) {
        contents.push({ role: 'user', parts: [{ text: `Conclua agora chamando a ferramenta ${finalTool}.` }] });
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
        const sqlPeriodo = args.sql
          .replace(/'?\{\{inicio\}\}'?(::date)?/g, `('${pedido.periodo.inicio}'::date)`)
          .replace(/'?\{\{fim\}\}'?(::date)?/g, `('${pedido.periodo.fim}'::date)`);
        const { data, error } = await db.rpc('ia_consulta', { p_sql: sqlPeriodo });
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
    else if (status === 503) msg = 'O Gemini está sobrecarregado agora (alta demanda no Google). Tente de novo em alguns minutos.';
    else if (status === 429) msg = 'Acabou a cota do Gemini no plano gratuito (limite por dia). Tente amanhã ou ative a cobrança da chave no Google AI Studio.';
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
  if (pergunta.length > 8000) return json({ erro: 'Pedido longo demais (máximo 8.000 caracteres).' }, 400);
  if (!dataOk(pedido.periodo?.inicio) || !dataOk(pedido.periodo?.fim)) return json({ erro: 'Período inválido.' }, 400);

  const { data: linha, error } = await db
    .from('ai_reports')
    .insert({
      question: pergunta,
      period_start: pedido.periodo.inicio,
      period_end: pedido.periodo.fim,
      scope_label: pedido.escopo ?? null,
      kind: pedido.tipo === 'formula' ? 'formula' : 'relatorio',
      parent_id: typeof pedido.anterior === 'string' ? pedido.anterior : null,
      model: MODEL,
    })
    .select('id')
    .single();
  if (error || !linha) return json({ erro: `Não foi possível registrar o pedido: ${error?.message ?? 'sem retorno'}` }, 500);

  EdgeRuntime.waitUntil(gerar(db, linha.id, { ...pedido, pergunta }));
  return json({ id: linha.id }, 202);
});
