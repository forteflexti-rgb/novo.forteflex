import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedRules,simulateStops,type Revision } from './stopPolicies';

function row(revision:number,state:Revision['state']):Revision{
  return {revision,state,reason:'R',machine_rule:'reduce',operator_rule:'excess',setup_minutes:15,
    department:'A',department_name:'Área',author_name:'Teste',note:'Teste',created_at:'2026-01-01'};
}
test('rascunho preserva aprovação e retirada não reativa versão anterior',()=>{
  const v=[row(3,'draft'),row(2,'approved'),row(1,'draft')];
  assert.equal(approvedRules(v).get('R')?.revision,2);
  assert.equal(approvedRules([row(4,'withdrawn'),...v]).size,0);
  assert.equal(approvedRules([row(1,'draft')]).size,0);
});
test('setup é descontado por ocorrência sem transferir saldo entre paradas',()=>{
  const r=simulateStops([{reason:'R',minutes:25,occurrences:2},{reason:'R',minutes:5,occurrences:1}],approvedRules([row(1,'approved')]));
  assert.equal(r.operator,20);
  assert.equal(r.excused,35);
  assert.equal(r.machine,55);
});
test('duração inválida, longa e sem motivo não geram desconto automático',()=>{
  const r=simulateStops([{reason:'R',minutes:1441,occurrences:2},{reason:'R',minutes:null,occurrences:1},{reason:null,minutes:10,occurrences:1}],approvedRules([row(1,'approved')]));
  assert.equal(r.longMinutes,2882);
  assert.equal(r.invalid,1);
  assert.equal(r.unclassified,10);
  assert.equal(r.operator+r.machine,0);
});
test('máquina e operador são independentes e revisão fica separada',()=>{
  const v=row(1,'approved');
  const simulate=()=>simulateStops([{reason:'R',minutes:30,occurrences:1}],approvedRules([v]));
  v.operator_rule='exclude';v.setup_minutes=0;
  assert.equal(simulate().excused,30);
  assert.equal(simulate().machine,30);
  v.operator_rule='review';v.machine_rule='exclude';
  assert.equal(simulate().review,30);
  assert.equal(simulate().excluded,30);
  v.operator_rule='full';
  assert.equal(simulate().operator,30);
});
