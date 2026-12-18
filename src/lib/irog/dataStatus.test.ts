import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeSources, formatAge, summarizeSync, type SyncRunRow } from './dataStatus';

const NOW = Date.parse('2026-12-03T15:20:00Z');
const run = (command: string, minAgo: number, status = 'success', extra: Partial<SyncRunRow> = {}): SyncRunRow => {
  const t = new Date(NOW - minAgo * 60000).toISOString();
  return { command, status, started_at: t, finished_at: t, inserted_count: 0, updated_count: 0, removed_count: 0, ...extra };
};
const cycle = (minAgo: number) => [run('EXP_AP_PRODUCAO_V1', minAgo), run('EXP_AP_PERDA_V1', minAgo), run('EXP_AP_PARADA_V1', minAgo)];

test('sincronização em dia: ok, com a idade do apontamento mais atrasado', () => {
  const s = summarizeSync([...cycle(3), ...cycle(13), run('EXP_ORDEM_PRODUCAO_V1', 2)], NOW);
  assert.equal(s.health, 'ok');
  assert.equal(Math.round(s.minutesSinceUpdate!), 3);
  assert.equal(s.activeFailures.length, 0);
});

test('falha superada pela execução seguinte não fica ativa, mas conta nas últimas 24 h', () => {
  const s = summarizeSync([run('EXP_AP_PRODUCAO_V1', 60, 'failed', { error_detail: { erro: 'fetch failed' } }), ...cycle(5)], NOW);
  assert.equal(s.health, 'ok');
  assert.equal(s.activeFailures.length, 0);
  assert.equal(s.failuresLast24h, 1);
});

test('última execução de um comando falhou: falha ativa com mensagem legível', () => {
  const s = summarizeSync([...cycle(15), run('EXP_AP_PERDA_V1', 4, 'failed', { error_detail: { erro: 'fetch failed' } })], NOW);
  assert.equal(s.health, 'falha');
  assert.equal(s.activeFailures[0].label, 'Perdas');
  assert.match(s.activeFailures[0].lastError!, /rede/);
});

test('sem sincronizar há mais de 45 min: atrasada; mais de 2 h: parada; nada gravado: sem dados', () => {
  assert.equal(summarizeSync(cycle(60), NOW).health, 'atrasada');
  assert.equal(summarizeSync(cycle(180), NOW).health, 'parada');
  // um comando de apontamento parado segura a "data de atualização" dos dados
  assert.equal(summarizeSync([...cycle(500), run('EXP_AP_PRODUCAO_V1', 2), run('EXP_AP_PERDA_V1', 2)], NOW).health, 'parada');
  assert.equal(summarizeSync([run('TESTE', 1)], NOW).health, 'sem_dados');
  assert.equal(summarizeSync([], NOW).health, 'sem_dados');
});

test('dados novos depois de a tela carregar: só apontamento que gravou algo', () => {
  const loadedAt = NOW - 10 * 60000;
  assert.equal(summarizeSync([...cycle(5), run('EXP_ORDEM_PRODUCAO_V1', 5, 'success', { updated_count: 100 })], NOW, loadedAt).newDataSinceLoad, false);
  assert.equal(summarizeSync([run('EXP_AP_PRODUCAO_V1', 5, 'success', { inserted_count: 3 })], NOW, loadedAt).newDataSinceLoad, true);
  assert.equal(summarizeSync([run('EXP_AP_PRODUCAO_V1', 15, 'success', { inserted_count: 3 })], NOW, loadedAt).newDataSinceLoad, false);
});

test('origem e idade em texto', () => {
  assert.deepEqual(describeSources({ iniflexApi: 10, iniflexReport: 5, other: 0 }), [
    'Iniflex — integração automática (API)',
    'Histórico de relatório excluído da API · período parcial',
  ]);
  assert.deepEqual(describeSources(null), []);
  assert.equal(formatAge(0.4), 'agora');
  assert.equal(formatAge(12), 'há 12 min');
  assert.equal(formatAge(185), 'há 3 h 05 min');
  assert.equal(formatAge(3 * 1440), 'há 3 dias');
});

test('limite por hora do Iniflex (HTTP 429): um aviso só, com mensagem clara', () => {
  const now = Date.parse('2026-12-03T17:20:00Z');
  const err = { erro: 'HTTP 429: {\n  "retorno" : "Muitas requisições!",\n  "detalhes" : "Chave utilizada muitas vezes na última hora!"\n}' };
  const runs = ['EXP_AP_PRODUCAO_V1', 'EXP_AP_PERDA_V1', 'EXP_AP_PARADA_V1'].flatMap((command) => [
    { command, status: 'success', started_at: '2026-12-03T17:00:00Z', finished_at: '2026-12-03T17:00:10Z' },
    { command, status: 'failed', started_at: '2026-12-03T17:15:00Z', finished_at: '2026-12-03T17:15:05Z', error_detail: err },
  ]);
  const s = summarizeSync(runs as any, now);
  assert.equal(s.rateLimited, true);
  assert.equal(s.activeFailures.length, 3);
  assert.match(s.activeFailures[0].lastError!, /limitou a chave/);
});

test('aviso antigo de catálogo só é separado após os três fluxos voltarem',()=>{
 const old=run('EXP_MOTIVO_PARADA_V1',7200,'failed');
 const ok=summarizeSync([...cycle(3),old],NOW);
 assert.equal(ok.health,'ok');
 assert.equal(ok.optionalWarning?.command,old.command);
 assert.equal(summarizeSync([...cycle(3).slice(1),old],NOW).health,'falha');
 assert.equal(summarizeSync([...cycle(3),run(old.command!,4,'failed')],NOW).health,'falha');
 assert.equal(summarizeSync([...cycle(3),old,run('EXP_AP_PERDA_V1',1,'failed')],NOW).health,'falha');
 assert.equal(summarizeSync([...cycle(3),old,run(old.command!,1)],NOW).optionalWarning,undefined);
});

import {matchingAccount,stopDiagnosis,type PilotStatus} from './pilotStatus';
test('101 distingue retorno vazio, atraso e diferença de data local',()=>{
  const sample:PilotStatus={roster:null,lastProduction:'2026-12-03',lastStop:'2026-12-02',lastManual:null,
    lastRaw:'2026-12-03T01:00:00Z',sync:{successes:2,empty:2,failures:0,lastAttempt:null,lastStatus:'success',lastSuccess:new Date(NOW).toISOString()}};
  assert.equal(stopDiagnosis(sample,NOW).rawDay,'2026-12-02');
  assert.equal(stopDiagnosis(sample,NOW).issues.length,2);
  assert.equal(stopDiagnosis({...sample,lastStop:null},NOW+3600000).issues.length,4);
  assert.equal(stopDiagnosis({...sample,lastProduction:null,sync:{...sample.sync,empty:0}},NOW).issues.length,0);
});
test('101 só sugere uma conta livre com nome completo único',()=>{
  const account={name:'João Silva',code:null,id:'A'};
  assert.equal(matchingAccount(' JOÃO  SILVA ',[account]),'A');
  assert.equal(matchingAccount('João Silva',[account,account]),'');
  assert.equal(matchingAccount('João Silva',[{...account,code:'2'}]),'');
  assert.equal(matchingAccount('João',[account]),'');
});
