import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeDataQuality } from './dataQuality';

test('detecta duração inválida, peso ausente, parada sem classificação e padrão provisório sem alterar dados', () => {
  const res = analyzeDataQuality({
    events: [
      {
        id: 'e1',
        resource_id: 'res-101',
        product_id: 'p1',
        production_date: '2026-12-01',
        started_at: '2026-12-01T08:00:00-03:00',
        ended_at: '2026-12-01T10:00:00-03:00',
        net_weight_kg: 120,
        operator_name: 'LUCAS',
        source: 'iniflex_api',
      },
      {
        id: 'e2',
        resource_id: 'res-101',
        product_id: null,
        production_date: '2026-12-01',
        started_at: '2026-12-01T09:00:00-03:00',
        ended_at: '2026-12-03T09:00:00-03:00', // 48h (> 24h)
        net_weight_kg: 0,
        operator_name: null,
        source: 'iniflex_api',
      },
      {
        id: 'demo1',
        resource_id: 'res-101',
        product_id: null,
        production_date: '2026-12-01',
        started_at: null,
        ended_at: null,
        net_weight_kg: 0,
        source: 'demo',
      },
    ],
    downtimes: [
      { id: 'd1', resource_id: 'res-101', production_date: '2026-12-01', duration_minutes: 30, reason_id: null, is_planned: null, source: 'iniflex_api' },
    ],
    standards: [
      { id: 's1', resource_id: 'res-101', product_id: 'p1', source: 'PROVISÓRIO — P90' },
      { id: 's2', resource_id: 'res-101', product_id: 'p2', source: 'Engenharia' },
    ],
  });

  assert.equal(res.totalEventsAnalyzed, 2); // demo ignorado
  assert.equal(res.provisionalStandardsCount, 1);
  assert.equal(res.officialStandardsCount, 1);
  assert.ok(res.issues.some((i) => i.type === 'DURACAO_INVALIDA'));
  assert.ok(res.issues.some((i) => i.type === 'PRODUTO_NAO_MAPEADO'));
  assert.ok(res.issues.some((i) => i.type === 'PESO_AUSENTE'));
  assert.ok(res.issues.some((i) => i.type === 'PARADA_SEM_CLASSIFICACAO'));
  assert.ok(res.issues.some((i) => i.type === 'PADRAO_PROVISORIO'));
});

test('origem vazia não confirma padrão e espaços não ocultam provisório', () => {
  const result = analyzeDataQuality({ events: [], downtimes: [],
    standards: [null, '  ', '  PROVISÓRIO P90', 'Engenharia'].map((source, i) =>
      ({id: String(i), source, resource_id: 'res-101', product_id: null})),
  });
  assert.equal(result.officialStandardsCount, 1);
  assert.equal(result.provisionalStandardsCount, 1);
  assert.deepEqual(result.issues.filter(i => i.type === 'PADRAO_SEM_ORIGEM').map(i => i.recordId), ['0', '1']);
  assert.equal(result.healthScorePercent, null);
});

test('paradas respeitam período inclusivo e ignoram demonstrações e substituições', () => {
  const result = analyzeDataQuality({events: [], standards: [],
    period: {from: '2026-12-02', to: '2026-12-03'},
    downtimes: ['01','02','03','04','02','02'].map((day, i) => ({
      id: String(i), production_date: '2026-12-' + day, resource_id: '101', duration_minutes: 5,
      reason_id: null, source: i === 4 ? 'demo' : i === 5 ? 'iniflex_report_substituido' : 'manual',
    })),
  });
  assert.deepEqual(result.issues.map(i => i.recordId), ['1','2']);
});
