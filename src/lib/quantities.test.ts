import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvedQuantityOf, approvedTotalForDisplay, isApprovedDerived } from './quantities';

test('Iniflex: aprovado = produzido − perda (approved_quantity gravado é cópia do produzido)', () => {
  const r = { source: 'iniflex_api', produced_quantity: 500, approved_quantity: 500, loss_quantity: 38 };
  assert.equal(isApprovedDerived(r), true);
  assert.equal(approvedQuantityOf(r), 462);
  assert.equal(approvedQuantityOf({ ...r, source: 'iniflex_report' }), 462);
});

test('lançamento do app mantém o aprovado digitado', () => {
  const r = { source: null, produced_quantity: 500, approved_quantity: 470, loss_quantity: 38 };
  assert.equal(isApprovedDerived(r), false);
  assert.equal(approvedQuantityOf(r), 470);
  assert.equal(approvedQuantityOf({ ...r, source: 'manual' }), 470);
});

test('registro só de perda não infla o aprovado do período; total exibido nunca negativo', () => {
  const recs = [
    { source: 'iniflex_api', produced_quantity: 100, approved_quantity: 100, loss_quantity: 0 },
    { source: 'iniflex_api', produced_quantity: 0, approved_quantity: 0, loss_quantity: 10 }, // perda sem produção no turno
  ];
  const sum = recs.reduce((s, r) => s + approvedQuantityOf(r), 0);
  assert.equal(sum, 90); // Σ produzido − Σ perda (limitar cada registro a 0 daria 100)
  assert.equal(approvedTotalForDisplay(-10), 0);
  assert.equal(approvedTotalForDisplay(90), 90);
});
