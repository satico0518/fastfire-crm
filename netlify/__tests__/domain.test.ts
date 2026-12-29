import assert from 'node:assert/strict';
import type { CatalogItem, QuoteRequest } from '../../src/interfaces/Quote';
import { learn, matchLine, parse } from '../../src/utils/quotes/normalizer';
import { issues } from '../../src/utils/quotes/pricing';
import { buildQuote } from '../lib/excel';
import { CATALOG } from './sample';

const load = () => JSON.parse(JSON.stringify(CATALOG)) as CatalogItem[];
const line = (description: string) => ({ description, quantity: 2, unit: 'und' });
const today = new Date('2026-12-28');

test('reconoce sinónimos y pulgadas escritas en texto', () => {
  const m = matchLine(line('Sprinkler colgante 1/2 pulgada'), load());
  assert.equal(m.item?.code, 'EJ-001');
  assert.equal(m.status, 'auto');
});

test('nunca auto-aprueba un diámetro distinto', () => {
  const m = matchLine(line('Tubería acero al carbón SCH 10 6"'), load());
  assert.notEqual(m.status, 'auto');
});

test('aprende de una corrección', () => {
  const catalog = load();
  learn(catalog[5]!, 'Arcomercial hidráulico tipo 3');
  assert.equal(matchLine(line('Arcomercial hidráulico tipo 3'), catalog).status, 'auto');
});

test('marca precio faltante y vencido', () => {
  const c = load();
  assert.deepEqual(issues(matchLine(line(c[4]!.description), c), today), ['sin_precio']);
  assert.deepEqual(issues(matchLine({ ...line(c[2]!.description), unit: 'm' }, c), today), ['precio_vencido']);
});

for (const [type, factor] of [['obra', 1 + 0.2 + 0.05 * 0.19], ['suministro', 1.19]] as const) {
  test(`total con fórmulas: ${type}`, () => {
    const c = load();
    const req: QuoteRequest = { customer: 'X', type, route: 'A', lines: [line(c[0]!.description)] };
    const ws = buildQuote(req, req.lines.map((l) => matchLine(l, c)), { number: '1', version: 1, date: today }).worksheets[0]!;
    let total: { formula?: string; result?: number } | undefined;
    ws.eachRow((r) => { if (r.getCell(6).value === 'TOTAL') total = r.getCell(7).value as typeof total; });
    assert.ok(total?.formula);
    assert.ok(Math.abs(total.result! - 56000 * factor) < 0.01);
  });
}

const cat = (code: string, description: string, unit = 'und'): CatalogItem =>
  ({ code, description, unit, price: 1000, priceDate: '2026-12-01', synonyms: [] });

test('no aprueba solo un producto técnicamente distinto', () => {
  const c = load();
  for (const d of [
    'Tubería acero al carbón SCH 40 4"', 'Tubería acero al carbón cédula 40 4"', 'Tubería acero al carbón 4"',
    'Rociador pendent K5.6 1/2" 93°C', 'Rociador pendent K8.0 1/2" 68°C', 'Rociador pendent K5.6 1/2" 200°F',
    'Rociador pendent K5.6 1/2"', 'Rociador pendent K5.6 3/4" 68°C', 'Válvula mariposa ranurada 4"',
    'Gabinete contra incendio clase II', 'Tubería acero inoxidable SCH 10 4"',
  ]) assert.notEqual(matchLine(line(d), c).status, 'auto', d);
});

test('reconoce el mismo producto escrito de otra forma', () => {
  const c = load();
  for (const [d, code] of [
    ['Rociador pendent 1/2" K5.6 68°C', 'EJ-001'], ['Rociadores colgantes K 5,6 de ½" 155°F', 'EJ-001'],
    ['rociador montante k=5.6 1/2 pulg 68 C', 'EJ-002'], ['Tubos acero carbón cédula 10 DN100', 'EJ-004'],
    ['Tuberia acero al carbon sch10 2"', 'EJ-003'], ['Gabinetes contra incendios clase 3', 'EJ-006'], ['ej-005', 'EJ-005'],
  ] as const) {
    const m = matchLine(line(d), c);
    assert.equal(`${m.item?.code} ${m.status}`, `${code} auto`, d);
  }
});

test('distingue fracciones, mixtos y reducciones', () => {
  const d = (t: string) => parse(t).attrs.get('diámetro');
  assert.equal(d('K5.6 1/2"'), '0.5');
  assert.equal(d('Tubería SCH 40 1/2"'), '0.5');
  assert.equal(d('Codo 2 1/2"'), '2.5');
  assert.equal(d('Codo 2½"'), '2.5');
  assert.equal(d('Codo 2.5"'), '2.5');
  assert.equal(d('Reducción 4x2"'), d('Reducción 4" x 2"'));
  assert.notEqual(d('Reducción 4x2"'), d('Reducción 4x3"'));
});

test('dos productos idénticos los decide una persona', () => {
  assert.equal(matchLine(line('Codo 2"'), [cat('A', 'Codo 2"'), cat('B', 'Codo 2"')]).status, 'revisar');
});

test('no aprende un reemplazo técnicamente distinto', () => {
  const c = load();
  assert.equal(learn(c[3]!, 'Tubería acero al carbón SCH 40 4"'), false);
  assert.notEqual(matchLine(line('Tubería acero al carbón SCH 40 4"'), c).status, 'auto');
});

test('avisa sobre cantidad y unidad', () => {
  const m = matchLine(line('Tubería acero al carbón SCH 10 4"'), load());
  assert.deepEqual(issues(m, today), ['unidad_distinta']);
  assert.deepEqual(issues({ ...m, line: { ...m.line, unit: 'metros', quantity: 0 } }, today), ['cantidad_invalida']);
  assert.deepEqual(issues({ ...m, line: { ...m.line, unit: 'ML' } }, today), []);
});
