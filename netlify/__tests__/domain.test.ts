import assert from 'node:assert/strict';
import type { CatalogItem, QuoteRequest } from '../../src/interfaces/Quote';
import { learn, matchLine, parse } from '../../src/utils/quotes/normalizer';
import { CONFIG, issues, saleFromCost, unitText } from '../../src/utils/quotes/pricing';
import { diameter, quoteNumber } from '../../src/utils/quotes/quote';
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
    const config = { ...CONFIG, aiu: { administracion: 0.1, imprevistos: 0.05, utilidad: 0.05 } };
    const c = load();
    const req: QuoteRequest = { customer: 'X', type, route: 'A', lines: [line(c[0]!.description)] };
    const ws = buildQuote(req, req.lines.map((l) => matchLine(l, c)), { number: '1', date: today, config }).worksheets[0]!;
    let total: { formula?: string; result?: number } | undefined;
    ws.eachRow((r) => { if (r.getCell(2).value === 'TOTAL PROPUESTA') total = r.getCell(7).value as typeof total; });
    assert.ok(total?.formula);
    assert.ok(Math.abs(total.result! - 56000 * factor) < 0.01);
  });
}

test('agrupa por capítulo con su valor, y numera como la empresa', () => {
  const c = load();
  const lines = [{ ...line(c[0]!.description), chapter: 'RED A' }, { ...line(c[5]!.description), chapter: 'RED B' }, { ...line(c[1]!.description), chapter: 'RED A' }];
  const ws = buildQuote({ customer: 'X', type: 'diseno', route: 'A', lines }, lines.map((l) => matchLine(l, c)), { number: '1', date: today }).worksheets[0]!;
  const found: Record<string, unknown> = {};
  ws.eachRow((r) => { const v = r.getCell(7).value as { result?: number } | null; if (v?.result !== undefined) found[String(r.getCell(2).value)] = v.result; });
  assert.equal(found['VALOR CAPÍTULO RED A'], 110_000);
  assert.equal(found['VALOR CAPÍTULO RED B'], 2_500_000);
  assert.equal(found['TOTAL PROPUESTA'], 2_610_000 * 1.19);
  const at = Date.parse('2027-01-01T03:00:00Z');
  assert.deepEqual([quoteNumber(500, 1, at), quoteNumber(500, 3, at)], ['500/31-12-2026', '500-2/31-12-2026']);
  assert.equal(diameter('Tee 2,1/2" x 1"'), '2 1/2" x 1"');
  assert.equal(saleFromCost(1000, { iva: 0.19, margin: 0.4 }), 1983);
});

test('no suma IVA a los precios que ya lo incluyen', () => {
  const c = load();
  c[0]!.ivaIncluded = true; // 28.000
  const run = (type: QuoteRequest['type'], codes: number[], discount = 0) => {
    const lines = codes.map((i) => line(c[i]!.description));
    const ms = lines.map((l) => matchLine(l, c));
    const ws = buildQuote({ customer: 'X', type, route: 'A', lines, discount }, ms, { number: '1', date: today }).worksheets[0]!;
    const rows: string[] = [];
    let total = 0;
    let formula = '';
    ws.eachRow((r) => {
      const label = String(r.getCell(2).value ?? r.getCell(1).value);
      rows.push(String(r.getCell(1).value), label);
      const v = r.getCell(7).value as { formula: string; result: number };
      if (label === 'TOTAL PROPUESTA') total = v.result;
      if (label.startsWith('IVA')) formula = v.formula;
    });
    return { text: rows.join('|'), total, formula };
  };
  const all = run('suministro', [0]);
  assert.equal(all.total, 56_000);
  assert.match(all.text, /Los precios incluyen IVA/);
  assert.equal(all.formula, '');
  const mixed = run('suministro', [0, 5], 0.1);
  assert.ok(Math.abs(mixed.total - (56_000 + 2_500_000 * 1.19) * 0.9) < 0.01);
  assert.match(mixed.text, /68°C \(\*\)/);
  assert.match(mixed.formula, /^\(G\d+\)\*\(1-F\d+\)\*F\d+$/);
  assert.equal(run('suministro', [5]).total, 2_500_000 * 1.19);
  assert.equal(run('obra', [0]).total, 56_000, 'en obra manda el AIU');
});

test('entiende las abreviaturas del listado', () => {
  for (const [asked, listed] of [
    ['Válvula mariposa ranurada 4"', "VALV MARIPOSA RANU 4''"], ['Codo 90° hierro dúctil ranurado 1 1/2"', "CODO 90º H.D. RANU 1-1/2''"],
    ['Tee acero carbón roscada 2 1/2"', "TEE A,C, ROS 2,1/2''"], ['Semicodo 45° 3"', "S/CODO 45º 3''"],
  ] as const) assert.equal(matchLine(line(asked), [cat('A', listed)]).status, 'auto', asked);
  assert.notEqual(matchLine(line('Codo 45° 2"'), [cat('A', "CODO 90º 2''")]).status, 'auto');
  assert.equal(parse('Codo 90° 2"').attrs.has('temperatura'), false);
});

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

test('reconoce libras, kilos y multipropósito en extintores, sin aprobar solo si falta un dato', () => {
  const extintor = (description: string): CatalogItem => ({ code: description, description, unit: 'und', price: 1, priceDate: '2026-12-20', synonyms: [] });
  const catalog = [extintor('Extintor PQS ABC 10 lb'), extintor('Extintor PQS ABC 20 lb'), extintor('Extintor CO2 5 kg')];
  const find = (description: string) => { const m = matchLine({ description, quantity: 1, unit: 'und' }, catalog); return [m.status, m.item?.description]; };
  assert.deepEqual(find('Extintor multipropósito ABC 10 libras'), ['revisar', 'Extintor PQS ABC 10 lb']);
  assert.deepEqual(find('Extintor PQS multipropósito 20 libras'), ['auto', 'Extintor PQS ABC 20 lb']);
  assert.deepEqual(find('Extintor CO2 5 kilos'), ['auto', 'Extintor CO2 5 kg']);
});

test('el metro se muestra como metro lineal', () => {
  assert.deepEqual(['m', 'MT LINEAL', 'metros', 'und', 'm2', 'rollo'].map(unitText), ['ml', 'ml', 'ml', 'und', 'm2', 'rollo']);
});
