/**
 * Gera os padrões PROVISÓRIOS que faltam, com os apontamentos REAIS (planilha + API do Iniflex),
 * pelo mesmo método aprovado em 26/11/2026 (scripts/irog_padroes_provisorios.ts):
 *   ritmo de cada apontamento = quantidade / tempo efetivo (trechos simultâneos no recurso divididos);
 *   padrão = P90 dos ritmos com tempo efetivo ≥ 30 min.
 *
 * 1. Por máquina × produto × etapa × unidade, só para combinações que ainda não têm padrão.
 *    Fallbacks: maior ritmo de apontamentos curtos; P90 da etapa no recurso.
 * 2. Padrão GERAL por máquina × etapa × unidade (sem produto): P90 de todos os apontamentos.
 *    O motor só usa o geral quando o produto não tem padrão próprio, então produto novo
 *    que entrar pela integração já é calculado em vez de deixar o IROG pendente.
 * Padrões existentes (oficiais ou provisórios) não são alterados.
 *
 * Uso: npx tsx scripts/irog_padroes_faltantes.ts <eventos.json> <padroes.json> > saida.sql
 *   eventos.json: production_events (id, resource_id, product_id, step_id, unit, quantity, started_at, ended_at, source)
 *   padroes.json: resource_standards (resource_id, product_id, step_id, unit)
 */
import fs from 'node:fs';

const [eventsFile, standardsFile] = process.argv.slice(2);
if (!eventsFile || !standardsFile) {
  console.error('Uso: npx tsx scripts/irog_padroes_faltantes.ts <eventos.json> <padroes.json>');
  process.exit(1);
}
const events: any[] = JSON.parse(fs.readFileSync(eventsFile, 'utf8')).filter((e: any) => e.source !== 'demo');
const standards: any[] = JSON.parse(fs.readFileSync(standardsFile, 'utf8'));
const MAX_MIN = 1440;
const unit = (u: string) => String(u ?? '').trim().toLowerCase();

// Tempo efetivo por apontamento (varredura dos intervalos por recurso)
const eff = new Map<string, number>();
const byRes = new Map<string, { id: string; a: number; b: number }[]>();
for (const e of events) {
  const a = Date.parse(e.started_at), b = Date.parse(e.ended_at);
  if (!(b > a) || (b - a) / 60000 > MAX_MIN) continue;
  if (!byRes.has(e.resource_id)) byRes.set(e.resource_id, []);
  byRes.get(e.resource_id)!.push({ id: e.id, a, b });
}
for (const list of byRes.values()) {
  const pts = [...new Set(list.flatMap((x) => [x.a, x.b]))].sort((x, y) => x - y);
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i], t = pts[i + 1];
    const active = list.filter((x) => x.a <= s && x.b >= t);
    for (const x of active) eff.set(x.id, (eff.get(x.id) ?? 0) + (t - s) / 60000 / active.length);
  }
}

const p90 = (xs: number[]) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = 0.9 * (s.length - 1), lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
};
const rate = (e: any) => Number(e.quantity) / ((eff.get(e.id) ?? 0) / 60);
const valid = (e: any, minEff: number) => Number(e.quantity) > 0 && (eff.get(e.id) ?? 0) >= minEff;
const round4 = (v: number) => Math.round(v * 10000) / 10000;

const has = new Set(standards.map((s) => `${s.resource_id}|${s.product_id ?? ''}|${s.step_id ?? ''}|${unit(s.unit)}`));
const group = (keyOf: (e: any) => string) => {
  const m = new Map<string, any[]>();
  for (const e of events) {
    const k = keyOf(e);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(e);
  }
  return m;
};
const stepGroups = group((e) => `${e.resource_id}|${e.step_id ?? ''}|${unit(e.unit)}`);
const stepP90 = new Map([...stepGroups].map(([k, l]) => [k, p90(l.filter((e) => valid(e, 30)).map(rate))]));

type Out = { resource: string; product: string | null; step: string | null; unit: string; value: number; source: string; note: string };
const out: Out[] = [];
const SRC_PROD = 'PROVISÓRIO — melhor ritmo demonstrado (P90) Iniflex Out–Nov/2026';
const SRC_GERAL = 'PROVISÓRIO — padrão geral da máquina na etapa (P90) Iniflex Out–Nov/2026';
const TAIL = ' Substituir pelo padrão oficial da engenharia.';

// 1. combinações produto × etapa sem padrão
for (const [k, list] of group((e) => `${e.resource_id}|${e.product_id ?? ''}|${e.step_id ?? ''}|${unit(e.unit)}`)) {
  if (has.has(k)) continue;
  const [res, prod, step, u] = k.split('|');
  if (!prod) continue; // sem produto: coberto pelo padrão geral
  const r30 = list.filter((e) => valid(e, 30)).map(rate);
  const rAny = list.filter((e) => valid(e, 1)).map(rate);
  let value = p90(r30);
  let note = `Base: P90 de ${r30.length} apontamento(s) com tempo efetivo ≥ 30 min (trechos simultâneos divididos).`;
  if (value === null && rAny.length) { value = Math.max(...rAny); note = `Base: maior ritmo de ${rAny.length} apontamento(s) curtos (tempo efetivo < 30 min).`; }
  if (value === null) { value = stepP90.get(`${res}|${step}|${u}`) ?? null; note = 'Base: P90 da etapa no recurso (combinação sem tempo efetivo válido).'; }
  if (value !== null && value > 0) out.push({ resource: res, product: prod, step: step || null, unit: u, value: round4(value), source: SRC_PROD, note: note + TAIL });
}

// 2. padrão geral por máquina × etapa × unidade
for (const [k, list] of stepGroups) {
  const [res, step, u] = k.split('|');
  if (has.has(`${res}||${step}|${u}`)) continue;
  const value = stepP90.get(k);
  const n = list.filter((e) => valid(e, 30)).length;
  if (value && value > 0) {
    out.push({ resource: res, product: null, step: step || null, unit: u, value: round4(value), source: SRC_GERAL,
      note: `Base: P90 de ${n} apontamento(s) de todos os produtos com tempo efetivo ≥ 30 min. Usado só para produto sem padrão próprio.` + TAIL });
  }
}

const q = (v: string | null) => (v === null ? 'null' : `'${v.replace(/'/g, "''")}'`);
console.log('insert into public.resource_standards (resource_id, product_id, step_id, standard_type, value, unit, valid_from, source, notes) values');
console.log(out.map((o) => `  (${q(o.resource)}, ${q(o.product)}, ${q(o.step)}, 'rate_per_hour', ${o.value}, ${q(o.unit)}, '2026-10-01', ${q(o.source)}, ${q(o.note)})`).join(',\n') + ';');
console.error(`padrões por produto: ${out.filter((o) => o.product).length} · padrões gerais: ${out.filter((o) => !o.product).length}`);
for (const o of out.filter((x) => !x.product)) console.error(`  geral ${o.resource} ${o.step} ${o.unit}: ${o.value}/h`);
