import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INDICATOR_CATALOG, getIndicatorByCode } from './indicatorCatalog';

test('catálogo de indicadores possui códigos únicos e metadados obrigatórios preenchidos', () => {
  const codes = new Set<string>();
  assert.ok(INDICATOR_CATALOG.length >= 10, 'esperado catálogo completo com pelo menos 10 indicadores');

  for (const ind of INDICATOR_CATALOG) {
    assert.ok(ind.code.trim().length > 0, 'código obrigatório');
    assert.ok(!codes.has(ind.code), `código duplicado: ${ind.code}`);
    codes.add(ind.code);

    assert.ok(ind.name.trim().length > 0, `${ind.code}: nome obrigatório`);
    assert.ok(ind.formula.trim().length > 0, `${ind.code}: fórmula obrigatória`);
    assert.ok(ind.numerator.trim().length > 0, `${ind.code}: numerador obrigatório`);
    assert.ok(ind.denominator.trim().length > 0, `${ind.code}: denominador obrigatório`);
    assert.ok(ind.source.trim().length > 0, `${ind.code}: fonte obrigatória`);
    assert.ok(ind.roundingPolicy.trim().length > 0, `${ind.code}: política de arredondamento obrigatória`);
    assert.ok(ind.version.trim().length > 0, `${ind.code}: versão obrigatória`);
    assert.ok(ind.referenceFiles.length > 0, `${ind.code}: arquivos de referência obrigatórios`);
  }
});

test('getIndicatorByCode localiza indicadores sem diferenciar maiúsculas/minúsculas', () => {
  const irog = getIndicatorByCode('irog');
  assert.ok(irog);
  assert.equal(irog.version, 'irog-1.6.0');
  assert.equal(irog.homologationStatus, 'pendente_homologacao');
  assert.equal(getIndicatorByCode('INEXISTENTE'), undefined);
});
