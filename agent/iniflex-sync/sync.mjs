#!/usr/bin/env node
/**
 * Agente de sincronização Iniflex → Supabase (IROG FORTEFLEX)
 *
 * Roda num PC/servidor DENTRO da rede da fábrica. Busca os apontamentos na API
 * do Iniflex e envia os registros crus para a função public.iniflex_ingest()
 * do Supabase, que converte para as tabelas do IROG.
 *
 * Sem dependências: precisa apenas do Node.js 18 ou mais novo.
 *
 *   node sync.mjs testar                     confere acesso ao Iniflex e ao Supabase
 *   node sync.mjs uma-vez                    sincroniza a janela recente (LOOKBACK_DAYS)
 *   node sync.mjs carga 2026-11-01 2026-11-30   carga de um período
 *   node sync.mjs ops 2026-10-01 2026-12-02     só as OPs (fila + OPs citadas nos apontamentos)
 *   node sync.mjs rodar                      fica rodando a cada INTERVAL_MINUTES
 *
 * Com GRAVAR=nao (padrão) nada é enviado ao Supabase: os dados vão para ./saida/
 * para conferência.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const COMMANDS = {
  producao: 'EXP_AP_PRODUCAO_V1',
  parada: 'EXP_AP_PARADA_V1',
  perda: 'EXP_AP_PERDA_V1',
  motivos: 'EXP_MOTIVO_PARADA_V1',
  produtos: 'EXP_PRODUTOS_V1',
  ops: 'EXP_ORDEM_PRODUCAO_V1',
  pedidos: 'EXP_PEDIDO_V1',
};
// Resposta do Iniflex quando o comando não está liberado no grupo da PINT002
const NOT_ENABLED = /Não foi passado o comando a ser executado/i;

// ---------------------------------------------------------------- configuração
function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trimStart().startsWith('#')) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}
const env = { ...loadEnv(path.join(DIR, '.env')), ...process.env };
const cfg = {
  iniflexUrl: env.INIFLEX_URL || 'http://10.1.47.250:8000/api/v1/runtime/endpoint/integracao/iniflex/json',
  tokenFile: env.INIFLEX_TOKEN_FILE || '',
  token: env.INIFLEX_TOKEN || '',
  empresa: Number(env.INIFLEX_EMPRESA || 0),
  dateFormat: env.INIFLEX_DATE_FORMAT || 'DD/MM/YYYY',
  supabaseUrl: (env.SUPABASE_URL || '').replace(/\/$/, ''),
  anonKey: env.SUPABASE_ANON_KEY || '',
  agentId: env.AGENT_ID || '',
  agentSecret: env.AGENT_SECRET || '',
  startDate: env.START_DATE || '2026-11-01',
  lookbackDays: Number(env.LOOKBACK_DAYS || 3),
  marginDays: Number(env.MARGEM_DIAS || 2),
  intervalMinutes: Number(env.INTERVAL_MINUTES || 20),
  removeMissing: /^(sim|true|1)$/i.test(env.REMOVER_APAGADOS || ''),
  commit: /^(sim|true|1)$/i.test(env.GRAVAR || ''),
  // Máquinas cuja fila de OPs (aprovadas e em produção) é sincronizada a cada execução
  customerDays: Number(env.CLIENTES_DIAS || 7),
  opResources: (env.OP_RECURSOS || '101,201,301,501,502').split(',').map((s) => s.trim()).filter(Boolean),
};
if (!cfg.token && cfg.tokenFile && fs.existsSync(cfg.tokenFile)) {
  cfg.token = fs.readFileSync(cfg.tokenFile, 'utf8').replace(/\s+/g, '');
}

// ---------------------------------------------------------------------- log
const LOG_DIR = path.join(DIR, 'logs');
fs.mkdirSync(LOG_DIR, { recursive: true });
function log(...parts) {
  const now = new Date();
  const line = `[${now.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}] ${parts.join(' ')}`;
  console.log(line);
  fs.appendFileSync(path.join(LOG_DIR, `sync-${isoDate(now)}.log`), line + '\n');
}

// -------------------------------------------------------------------- datas
function isoDate(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d); // YYYY-MM-DD
}
function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function fmtIniflex(iso) {
  const [y, m, d] = iso.split('-');
  return cfg.dateFormat.replace('YYYY', y).replace('MM', m).replace('DD', d);
}
function daysBetween(a, b) {
  const out = [];
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
  return out;
}

// ------------------------------------------------------------------ Iniflex
async function iniflex(grupoComando, filtros = {}) {
  // O catálogo de produtos usa outro tipo de comando e não leva empresa (ver documentação Projedata)
  const body = grupoComando === COMMANDS.produtos
    ? { tipoComando: 'ASDCOMANDO', grupoComando, ...filtros }
    : { tipoComando: 'ASDCOMANDOJSONTMP', grupoComando, empresa: cfg.empresa, ...filtros };
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(cfg.iniflexUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.token}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120_000),
      });
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        // O Iniflex às vezes manda quebra de linha/caractere de controle crus dentro de textos
        // (ex.: observação da OP), o que o JSON não aceita. Fora das aspas eles são só espaço,
        // então trocar por espaço não muda a estrutura.
        try {
          json = JSON.parse(text.replace(/[\u0000-\u001F]+/g, ' '));
        } catch (e2) {
          const pos = Number(/position (\d+)/.exec(String(e2.message))?.[1] ?? 0);
          throw new Error(`Resposta não é JSON (HTTP ${res.status}): ${e2.message} — trecho: ${text.slice(Math.max(0, pos - 120), pos + 80)}`);
        }
      }
      if (res.status === 401 || json?.retorno === 'Erro ao validar acesso!') {
        // erro de acesso não adianta repetir
        throw Object.assign(new Error(`Acesso negado pelo Iniflex: ${String(json.detalhes || '').split('Caused by')[0].trim()}`), { fatal: true });
      }
      if (NOT_ENABLED.test(String(json?.detalhes || ''))) {
        throw Object.assign(new Error('comando não liberado no grupo de integração (PINT002)'), { notEnabled: true });
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
      if (json && !Array.isArray(json) && json.erro) throw Object.assign(new Error(`Iniflex retornou erro: ${JSON.stringify(json.erro)}`), { fatal: true });
      if (!Array.isArray(json)) {
        // algumas consultas podem embrulhar a lista; aceita o primeiro array encontrado
        const arr = Object.values(json || {}).find(Array.isArray);
        if (arr) return arr;
        throw new Error(`Formato inesperado: ${text.slice(0, 300)}`);
      }
      return json;
    } catch (e) {
      lastErr = e;
      if (e.fatal || e.notEnabled) break;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
  throw lastErr;
}

// ----------------------------------------------------------------- Supabase
async function rpc(fn, args) {
  const res = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cfg.anonKey,
      Authorization: `Bearer ${cfg.anonKey}`,
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${fn} HTTP ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}
async function logFailure(command, start, end, error) {
  if (!cfg.commit) return;
  try {
    await rpc('iniflex_log_run', {
      p_agent_id: cfg.agentId, p_secret: cfg.agentSecret, p_command: command, p_status: 'failed',
      p_period_start: start, p_period_end: end, p_detail: { erro: String(error?.message || error) },
    });
  } catch (e) {
    log('  (não foi possível registrar a falha no Supabase:', e.message + ')');
  }
}
async function send(command, start, end, records) {
  if (!cfg.commit) {
    const outDir = path.join(DIR, 'saida');
    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, `${command}_${start}${end && end !== start ? '_' + end : ''}.json`);
    fs.writeFileSync(file, JSON.stringify(records, null, 2));
    return { status: 'prévia', recebidos: records.length, arquivo: path.relative(DIR, file) };
  }
  const r = await rpc('iniflex_ingest', {
    p_agent_id: cfg.agentId, p_secret: cfg.agentSecret, p_command: command, p_empresa: cfg.empresa,
    p_period_start: start, p_period_end: end, p_records: records, p_remove_missing: cfg.removeMissing,
  });
  return r;
}
function summary(r) {
  if (r.arquivo) return `${r.recebidos} registros → ${r.arquivo}`;
  const avisos = (r.avisos || []).length;
  return `${r.status}: recebidos ${r.recebidos}, novos ${r.inseridos}, alterados ${r.atualizados}, sem mudança ${r.sem_mudanca}, ignorados ${r.ignorados}, erros ${r.erros}${r.removidos ? `, removidos ${r.removidos}` : ''}${avisos ? ` (${avisos} avisos)` : ''}`;
}

// ------------------------------------------------------------------- tarefas
function checkConfig({ needSupabase }) {
  const miss = [];
  if (!cfg.token) miss.push('INIFLEX_TOKEN_FILE (arquivo com a chave da PINT002)');
  if (!cfg.empresa) miss.push('INIFLEX_EMPRESA');
  if (needSupabase) {
    if (!cfg.supabaseUrl) miss.push('SUPABASE_URL');
    if (!cfg.anonKey) miss.push('SUPABASE_ANON_KEY');
    if (!cfg.agentId) miss.push('AGENT_ID');
    if (!cfg.agentSecret) miss.push('AGENT_SECRET');
  }
  if (miss.length) {
    log('Configuração incompleta no .env:', miss.join(', '));
    process.exit(2);
  }
}

async function syncRange(start, end) {
  log(`Sincronizando ${start} a ${end} — empresa ${cfg.empresa} — ${cfg.commit ? 'GRAVANDO no Supabase' : 'PRÉVIA (nada é gravado)'}`);
  let failures = 0;

  // motivos de parada primeiro: definem o que é parada planejada (opcional)
  try {
    const motivos = await iniflex(COMMANDS.motivos, { lista_etapas: 'N' });
    log(`  motivos de parada: ${summary(await send(COMMANDS.motivos, null, null, motivos))}`);
  } catch (e) {
    if (e.notEnabled) {
      log('  motivos de parada: não liberado na PINT002 — paradas sem classificação contam como não planejadas');
    } else {
      failures++;
      log('  motivos de parada: FALHA —', e.message);
      await logFailure(COMMANDS.motivos, null, null, e);
      if (e.fatal) return failures;
    }
  }

  // Blocos de até 7 dias (consultas leves, recomendação da Projedata).
  // No Iniflex o apontamento só volta se INÍCIO e FIM estiverem em [data_inicio, data_fim):
  // o 3º turno atravessa a meia-noite, então cada bloco é pedido com MARGEM_DIAS para
  // trás e para a frente. A chave única (sequencial) evita duplicar o que vier repetido.
  const productKeys = new Set();
  const opNumbers = new Set();
  const days = daysBetween(start, end);
  for (let i = 0; i < days.length; i += 7) {
    const bStart = days[i];
    const bEnd = days[Math.min(i + 6, days.length - 1)];
    const filtros = {
      data_inicio: fmtIniflex(addDays(bStart, -cfg.marginDays)),
      data_fim: fmtIniflex(addDays(bEnd, 1 + cfg.marginDays)),
    };
    const label = bStart === bEnd ? bStart : `${bStart} a ${bEnd}`;
    for (const [nome, cmd] of [['produção', COMMANDS.producao], ['paradas', COMMANDS.parada], ['perdas', COMMANDS.perda]]) {
      try {
        const extra = cmd === COMMANDS.producao ? { exibir_lotes: 'N' } : {};
        const rows = await iniflex(cmd, { ...filtros, ...extra });
        for (const r of rows) {
          if (r.produto) productKeys.add(`${r.produto}/${r.versao ?? '0'}`);
          if (r.op && String(r.op) !== '0') opNumbers.add(String(r.op));
        }
        log(`  ${label} ${nome}: ${summary(await send(cmd, bStart, bEnd, rows))}`);
      } catch (e) {
        failures++;
        log(`  ${label} ${nome}: FALHA —`, e.message);
        await logFailure(cmd, bStart, bEnd, e);
        if (e.fatal) return failures;
      }
    }
    // registros diários (TV, relatórios, lista de registros) do bloco + margem
    if (cfg.commit) {
      const rFrom = addDays(bStart, -cfg.marginDays);
      const rTo = addDays(bEnd, cfg.marginDays);
      try {
        const r = await rpc('iniflex_refresh_records', { p_agent_id: cfg.agentId, p_secret: cfg.agentSecret, p_from: rFrom, p_to: rTo });
        log(`  ${label} registros diários: ${r.criados} montados (${r.paradas_vinculadas} com parada vinculada)`);
      } catch (e) {
        failures++;
        log(`  ${label} registros diários: FALHA —`, e.message);
        await logFailure('REGISTROS_DIARIOS', rFrom, rTo, e);
      }
    }
  }

  // descrições dos produtos apontados (só dá nome aos produtos criados pela API)
  if (productKeys.size) {
    try {
      const keys = [...productKeys];
      const rows = [];
      for (let i = 0; i < keys.length; i += 50) {
        rows.push(...await iniflex(COMMANDS.produtos, { data_alteracao: '01/01/2000 00:00:00', $produto: keys.slice(i, i + 50) }));
      }
      const unique = [...new Map(rows.map((r) => [r.produto, r])).values()];
      log(`  produtos: ${summary(await send(COMMANDS.produtos, start, end, unique))}`);
    } catch (e) {
      if (e.notEnabled) log('  produtos: catálogo não liberado na PINT002 — produtos novos ficam com o código como nome');
      else { failures++; log('  produtos: FALHA —', e.message); await logFailure(COMMANDS.produtos, start, end, e); }
    }
  }

  // OPs: fila das máquinas configuradas + todas as OPs citadas nos apontamentos do período
  failures += await syncOrders(opNumbers, start, end);
  // cliente das OPs: pedidos dos últimos dias (OP nova vem de pedido recente)
  failures += await syncCustomers(addDays(end, -cfg.customerDays), end);

  log(failures ? `Concluído com ${failures} falha(s).` : 'Concluído.');
  return failures;
}

/**
 * Ordens de produção (EXP_ORDEM_PRODUCAO_V1): guarda a OP inteira (dado cru) e, por etapa × máquina,
 * o planejado, o tempo previsto e a situação — base da meta do operador (IEO).
 */
async function syncOrders(opNumbers, start, end) {
  const byNum = new Map();
  const filtrosBase = { lista_acessorios: 'N', lista_conjugadas: 'N' };
  try {
    for (const recurso of cfg.opResources) {
      for (const situacao of ['A', 'P']) {
        const rows = await iniflex(COMMANDS.ops, { ...filtrosBase, situacao, recurso: Number(recurso) });
        for (const o of rows) byNum.set(String(o.ordem_producao), o);
      }
    }
    const missing = [...opNumbers].filter((n) => !byNum.has(n));
    for (let i = 0; i < missing.length; i += 4) {
      const parts = await Promise.all(missing.slice(i, i + 4).map((n) => iniflex(COMMANDS.ops, { ...filtrosBase, numero_op: Number(n) })));
      for (const rows of parts) for (const o of rows) byNum.set(String(o.ordem_producao), o);
    }
    const all = [...byNum.values()];
    let sent = 0;
    for (let i = 0; i < all.length; i += 50) {
      const chunk = all.slice(i, i + 50);
      if (!cfg.commit) {
        const outDir = path.join(DIR, 'saida');
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(path.join(outDir, `${COMMANDS.ops}_${start}_${end}_${i / 50 + 1}.json`), JSON.stringify(chunk, null, 2));
      } else {
        const r = await rpc('iniflex_ingest_orders', { p_agent_id: cfg.agentId, p_secret: cfg.agentSecret, p_empresa: cfg.empresa, p_records: chunk });
        if (r?.erros) log(`  OPs: ${r.erros} erro(s) no bloco —`, JSON.stringify(r.avisos).slice(0, 300));
      }
      sent += chunk.length;
    }
    log(`  OPs: ${sent} sincronizadas (fila das máquinas ${cfg.opResources.join(', ')} + ${opNumbers.size} citadas nos apontamentos)${cfg.commit ? '' : ' → ./saida'}`);
    return 0;
  } catch (e) {
    if (e.notEnabled) { log('  OPs: comando não liberado na PINT002'); return 0; }
    log('  OPs: FALHA —', e.message);
    await logFailure(COMMANDS.ops, start, end, e);
    return 1;
  }
}

/**
 * Cliente das OPs (EXP_PEDIDO_V1): o filtro data_pedido é de UM dia (sem ele a consulta não termina),
 * então lê dia a dia. Do pedido só vão número, código e nome do cliente — preços, financeiro e
 * vendedor não saem da fábrica. O Supabase liga pedido → OP (iniflex_ingest_customers).
 */
async function syncCustomers(start, end) {
  const days = daysBetween(start, end);
  const out = [];
  try {
    for (const day of days) {
      const rows = await iniflex(COMMANDS.pedidos, { data_pedido: fmtIniflex(day) });
      for (const x of rows) {
        if (x.pedido_erp == null) continue;
        out.push({ pedido: x.pedido_erp, codigo_cliente: x.codigo_cliente ?? null, nome_cliente: x.nome_cliente ?? null });
      }
      if (days.length > 15) await new Promise((r) => setTimeout(r, 1500)); // carga longa: não estourar o limite por hora
    }
    if (!cfg.commit) {
      const outDir = path.join(DIR, 'saida');
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, `${COMMANDS.pedidos}_${start}_${end}.json`), JSON.stringify(out, null, 2));
      log(`  clientes: ${out.length} pedido(s) de ${start} a ${end} → ./saida`);
      return 0;
    }
    let ops = 0;
    for (let i = 0; i < out.length; i += 200) {
      const r = await rpc('iniflex_ingest_customers', { p_agent_id: cfg.agentId, p_secret: cfg.agentSecret, p_empresa: cfg.empresa, p_records: out.slice(i, i + 200) });
      ops += Number(r?.ops_atualizadas ?? 0);
    }
    if (out.length === 0) await rpc('iniflex_ingest_customers', { p_agent_id: cfg.agentId, p_secret: cfg.agentSecret, p_empresa: cfg.empresa, p_records: [] });
    log(`  clientes: ${out.length} pedido(s) de ${start} a ${end}, ${ops} OP(s) com cliente atualizado`);
    return 0;
  } catch (e) {
    if (e.notEnabled) { log('  clientes: comando EXP_PEDIDO_V1 não liberado na PINT002'); return 0; }
    log('  clientes: FALHA —', e.message);
    await logFailure(COMMANDS.pedidos, start, end, e);
    return 1;
  }
}

/** Só as OPs: lê os apontamentos do período para saber quais OPs buscar, sem reenviá-los. */
async function syncOrdersOnly(start, end) {
  log(`Sincronizando OPs de ${start} a ${end} — ${cfg.commit ? 'GRAVANDO no Supabase' : 'PRÉVIA (nada é gravado)'}`);
  const opNumbers = new Set();
  const days = daysBetween(start, end);
  for (let i = 0; i < days.length; i += 7) {
    const bStart = days[i];
    const bEnd = days[Math.min(i + 6, days.length - 1)];
    const rows = await iniflex(COMMANDS.producao, {
      data_inicio: fmtIniflex(addDays(bStart, -cfg.marginDays)),
      data_fim: fmtIniflex(addDays(bEnd, 1 + cfg.marginDays)),
      exibir_lotes: 'N',
    });
    for (const r of rows) if (r.op && String(r.op) !== '0') opNumbers.add(String(r.op));
  }
  const failures = await syncOrders(opNumbers, start, end);
  log(failures ? 'Concluído com falha.' : 'Concluído.');
  return failures;
}

async function testar() {
  checkConfig({ needSupabase: false });
  log('Teste de acesso ao Iniflex em', cfg.iniflexUrl);
  try {
    const hoje = isoDate(new Date());
    const ontem = addDays(hoje, -1);
    for (const [nome, cmd, extra] of [
      ['produção', COMMANDS.producao, { exibir_lotes: 'N' }],
      ['paradas', COMMANDS.parada, {}],
      ['perdas', COMMANDS.perda, {}],
    ]) {
      const rows = await iniflex(cmd, { data_inicio: fmtIniflex(ontem), data_fim: fmtIniflex(addDays(hoje, 1)), ...extra });
      log(`  OK — ${rows.length} apontamentos de ${nome} entre ${ontem} e ${hoje}.`);
    }
    for (const [nome, cmd, filtros] of [
      ['motivos de parada', COMMANDS.motivos, { lista_etapas: 'N' }],
      ['catálogo de produtos', COMMANDS.produtos, { data_alteracao: fmtIniflex(ontem) + ' 00:00:00' }],
    ]) {
      try {
        const rows = await iniflex(cmd, filtros);
        log(`  OK — ${nome}: ${rows.length} registros.`);
      } catch (e) {
        log(`  AVISO — ${nome}: ${e.message}`);
      }
    }
  } catch (e) {
    log('  FALHA no Iniflex —', e.message);
  }
  if (cfg.supabaseUrl && cfg.anonKey && cfg.agentId && cfg.agentSecret) {
    try {
      await rpc('iniflex_log_run', {
        p_agent_id: cfg.agentId, p_secret: cfg.agentSecret, p_command: 'TESTE', p_status: 'success',
        p_period_start: null, p_period_end: null, p_detail: { teste: true },
      });
      log('  OK — Supabase aceitou o agente', cfg.agentId);
    } catch (e) {
      log('  FALHA no Supabase —', e.message);
    }
  } else {
    log('  (Supabase não configurado — teste pulado)');
  }
}

function recentWindow() {
  const today = isoDate(new Date());
  const from = addDays(today, -cfg.lookbackDays);
  return [from < cfg.startDate ? cfg.startDate : from, today];
}

// ---------------------------------------------------------------------- main
const [cmd = 'uma-vez', a1, a2] = process.argv.slice(2);
try {
  if (cmd === 'diagnostico-paradas') {
    checkConfig({ needSupabase: false });
    const day = a1 || isoDate(new Date());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || addDays(day, 0) !== day)
      throw new Error('Informe uma data válida no formato AAAA-MM-DD.');
    for (const ref of new Set(['2026-05-08', day])) {
      const dates = { data_inicio: fmtIniflex(addDays(ref, -1)), data_fim: fmtIniflex(addDays(ref, 2)) };
      log('Somente leitura · empresa', cfg.empresa, dates.data_inicio, 'até', dates.data_fim);
      for (const filter of [{}, { recurso: 101 }]) {
        const label = filter.recurso ? 'Com filtro 101' : 'Todas as máquinas';
        try {
          const rows = await iniflex(COMMANDS.parada, { ...dates, ...filter });
          log(label, '· total', rows.length, '· da 101', rows.filter(r => Number(r.recurso) === 101).length);
        } catch (error) {
          process.exitCode = 1;
          log(label, error.notEnabled ? 'Confira a liberação na PINT002.' : 'Falha na consulta ao Iniflex.');
        }
      }
    }
    log('Compare as janelas com a aba Paradas do PPCP026. Retorno vazio não comprova ausência de paradas.');
  } else if (cmd === 'testar') {
    await testar();
  } else if (cmd === 'uma-vez') {
    checkConfig({ needSupabase: cfg.commit });
    const [s, e] = recentWindow();
    process.exitCode = (await syncRange(s, e)) ? 1 : 0;
  } else if (cmd === 'carga') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a1 || '') || !/^\d{4}-\d{2}-\d{2}$/.test(a2 || '')) {
      console.error('Uso: node sync.mjs carga AAAA-MM-DD AAAA-MM-DD');
      process.exit(2);
    }
    checkConfig({ needSupabase: cfg.commit });
    process.exitCode = (await syncRange(a1, a2)) ? 1 : 0;
  } else if (cmd === 'ops') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a1 || '') || !/^\d{4}-\d{2}-\d{2}$/.test(a2 || '')) {
      console.error('Uso: node sync.mjs ops AAAA-MM-DD AAAA-MM-DD');
      process.exit(2);
    }
    checkConfig({ needSupabase: cfg.commit });
    process.exitCode = (await syncOrdersOnly(a1, a2)) ? 1 : 0;
  } else if (cmd === 'clientes') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a1 || '') || !/^\d{4}-\d{2}-\d{2}$/.test(a2 || '')) {
      console.error('Uso: node sync.mjs clientes AAAA-MM-DD AAAA-MM-DD');
      process.exit(2);
    }
    checkConfig({ needSupabase: cfg.commit });
    log(`Clientes das OPs de ${a1} a ${a2} — ${cfg.commit ? 'GRAVANDO no Supabase' : 'PRÉVIA (nada é gravado)'}`);
    process.exitCode = (await syncCustomers(a1, a2)) ? 1 : 0;
  } else if (cmd === 'rodar') {
    checkConfig({ needSupabase: cfg.commit });
    log(`Agente em execução contínua a cada ${cfg.intervalMinutes} min. Ctrl+C para parar.`);
    for (;;) {
      const [s, e] = recentWindow();
      await syncRange(s, e).catch((err) => log('Erro inesperado:', err.message));
      await new Promise((r) => setTimeout(r, cfg.intervalMinutes * 60_000));
    }
  } else {
    console.error('Comandos: testar | uma-vez | carga INICIO FIM | ops INICIO FIM | clientes INICIO FIM | rodar');
    process.exit(2);
  }
} catch (e) {
  log('Erro inesperado:', e.stack || e.message);
  process.exit(1);
}
