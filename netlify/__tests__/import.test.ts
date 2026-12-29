import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { importCatalog } from '../lib/catalog';
import { readFileSync } from 'node:fs';
import { extractRequest } from '../lib/extractor';
import { isDatabaseOf } from '../lib/firebase';
import { readSheet, readText } from '../lib/request';
import { parseNumber } from '../lib/table';
import { readSheets } from '../../src/utils/quotes/sheets';

const load = async (data: Buffer, name: string, date = '') =>
  importCatalog(await readSheets(new Uint8Array(data).buffer, name), date, '2026-12-28');

test('lee números como se escriben en Colombia', () => {
  for (const [s, n] of [['1.250.000', 1250000], ['$ 28.000,50', 28000.5], ['45.000', 45000], ['1,250,000.75', 1250000.75], ['2,5', 2.5], ['0,125', 0.125], ['1200', 1200]] as const) {
    assert.equal(parseNumber(s), n, s);
  }
  assert.ok(Number.isNaN(parseNumber('consultar')));
});

test('importa el catálogo y avisa sin inventar', async () => {
  const csv = 'LISTADO 2026;;;;\nCódigo;Descripción;Unidad;Precio;Fecha\nA1;"Codo 2"" ranurado";und;45.000;01/12/2026\nA1;"Codo 2"" ranurado";und;1;\nA2;Tee 4";xx;consultar;\nA9;;und;5;\nA3;Unión 2";und;9.500;31/02/2026\n';
  const r = await load(Buffer.from(csv, 'latin1'), 'lista.csv');
  assert.deepEqual(r.items.map((i) => [i.code, i.description, i.price, i.priceDate]), [
    ['A1', 'Codo 2" ranurado', 45000, '2026-12-01'], ['A2', 'Tee 4"', null, undefined], ['A3', 'Unión 2"', 9500, undefined]]);
  for (const w of [/A1 está repetido/, /"xx" no reconocida/, /"consultar" no válido/, /no tiene descripción/, /"31\/02\/2026" no válida/]) {
    assert.ok(r.warnings.some((x) => w.test(x)), String(w));
  }
});

test('lee un cuadro de cantidades en Excel', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Red');
  ws.addRows([['PROYECTO X'], [], ['Ítem', 'Descripción', 'Und.', 'Cant.'], [1, 'RED PRINCIPAL'], ['1.1', 'Tubería SCH 10 4"', 'ml', 60], ['1.2', 'Codo 4"', 'und', 'por definir'], ['', 'TOTAL', '', 60]]);
  const r = await readSheet(Buffer.from(await wb.xlsx.writeBuffer()), 'x.xlsx');
  assert.deepEqual(r.lines, [{ description: 'Tubería SCH 10 4"', quantity: 60, unit: 'ml', chapter: 'RED PRINCIPAL' }, { description: 'Codo 4"', quantity: 0, unit: 'und', chapter: 'RED PRINCIPAL' }]);
  assert.equal(r.doubts.length, 2);
});

test('lee texto sin IA y no confunde medidas con cantidades', () => {
  const r = readText('- 120 und de sprinkler colgante 1/2"\nTubería SCH 10 4" - 60 ml\n4" válvula mariposa\n35 codos 2"\n2 1/2" codo');
  assert.deepEqual(r.lines.map((l) => [l.quantity, l.unit, l.description]), [
    [120, 'und', 'sprinkler colgante 1/2"'], [60, 'ml', 'Tubería SCH 10 4"'], [0, '', '4" válvula mariposa'], [35, '', 'codos 2"'], [0, '', '2 1/2" codo']]);
});

test('extractor de IA: arma la solicitud y rechaza respuestas incompletas (respuesta simulada)', async () => {
  const out = { customer: 'X', contact: null, email: null, phone: null, lines: [], doubts: [] };
  let sent: { messages: { content: { type: string }[] }[] } = { messages: [] };
  let tokens = 900;
  let reserved = 0;
  const reserve = async () => { reserved++; };
  const client = (stop_reason: string) => ({ messages: { countTokens: async () => ({ input_tokens: tokens }), parse: async (p: typeof sent) => { sent = p; return { stop_reason, parsed_output: out }; } } }) as never;
  assert.deepEqual(await extractRequest({ imageBase64: 'AA', mediaType: 'image/png' }, reserve, client('end_turn')), out);
  assert.equal(sent.messages[0]!.content[0]!.type, 'image');
  await assert.rejects(extractRequest({ text: 'x' }, reserve, client('max_tokens')), /incompleta/);
  assert.equal(reserved, 2);
  tokens = 50_001;
  await assert.rejects(extractRequest({ pdfBase64: 'AA' }, reserve, client('end_turn')), /muy largo/);
  assert.equal(reserved, 2, 'un documento muy largo no gasta cupo');
});

/** Imita la forma del listado de la empresa, con productos, precios e incremento inventados. */
async function companyList(): Promise<Buffer> {
  const M = 0.4;
  const row = (description: string, base: number | null, extra: Record<number, unknown> = {}) => {
    const total = (base ?? 0) * 1.19;
    const out: unknown[] = ['', 'COD - 1', description, '', 'ACME', base, '', '', base, base, (base ?? 0) * 0.19, total, total, total / (1 - M)];
    for (const [k, v] of Object.entries(extra)) out[Number(k)] = v;
    return out;
  };
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('Maestra X').addRows([[], ['', '', '', '', '', 'ACME'], ['', '', '', '', '', 'FECHA 09/24'],
    ['DESCRIPCION 1', '', 'Descripción', '', 'MARCA', 'Precio Base', 'Dscto', '', 'Precio', 'ITEM', 0.19, 'total', 'TOTAL', M, 'mt lineal'],
    ['VÁLVULAS'], row("VALV PRUEBA RANU……2,1/2''", 1000, { 3: 'TEST VALVE 2 1/2"' }), row('TUBO PRUEBA SCH 10 4"', 6000, { 14: 1983.3 }), row('PUNTO DE PRUEBA', null),
    row('SOPORTE PRUEBA 1"', 1000, { 13: 5000 }), row("VALV PRUEBA RANU 2,1/2''", 2000), row('UNION 1"', 100), row('UNION 2"', 100)]);
  const pvc = (code: number, size: string, base: number) => ['', '', code, 'Codos 90º', size, 'ACME', base, '', base * 0.19, base * 1.19, base * 1.19, (base * 1.19) / (1 - M)];
  wb.addWorksheet('MAESTRA PVC').addRows([['Codos 90º', '', 'Descripcion', 'Descripcion', 'Medida', 'Marca', 'PRE', 'DCT', 0.19, 'total', 'TOTAL', M], pvc(2000001, '1½', 100), pvc(2000002, '1½', 200), pvc(2000003, '3 x 2*', 1)]);
  wb.addWorksheet('Vieja', { state: 'hidden' }).addRows([['Descripción', 'Precio'], ['Oculto', 1]]);
  wb.addWorksheet('precios 2020').addRows([['CODIGO', 'DESCRIPCION', 'PRECIO', 0.19, 0.4], ['A', 'Obsoleto', 5, 1, 2]]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test('importa el listado de la empresa con su precio de venta', async () => {
  const r = await load(await companyList(), 'l.xlsx');
  assert.deepEqual(r.items.map((i) => [i.description, i.unit, i.price, i.priceDate]), [
    ["VALV PRUEBA RANU 2,1/2''", 'und', 1983, undefined], ['TUBO PRUEBA SCH 10 4"', 'm', 1983, undefined], ['PUNTO DE PRUEBA', 'und', null, undefined],
    ['SOPORTE PRUEBA 1"', 'und', 5000, undefined], ['UNION 1"', 'und', 198, undefined], ['UNION 2"', 'und', 198, undefined],
    ['Codos 90º PVC 1½"', 'und', 198, undefined], ['Codos 90º PVC 1½"', 'und', 397, undefined], ['Codos 90º PVC 3" x 2"', 'und', null, undefined]]);
  assert.equal(r.margin, 0.4);
  assert.ok(r.items.every((i) => i.ivaIncluded));
  assert.deepEqual(r.items[0]!.synonyms, ['TEST VALVE 2 1/2"']);
  assert.match(r.items[0]!.code, /^SC-/, 'el código con número de fila no identifica');
  assert.equal(r.items[6]!.code, '2000001');
  for (const w of [/1 repetidos/, /1 con un precio de venta que no sale/, /1 sin precio: PUNTO/, /mismo nombre que otro/, /Vieja \(oculta\), precios 2020/, /Maestra X: sin fecha/, /MAESTRA PVC: sin fecha/]) {
    assert.ok(r.warnings.some((x) => w.test(x)), String(w));
  }
  const dated = await load(await companyList(), 'l.xlsx', '2026-12-01');
  assert.ok(dated.items.every((i) => i.price === null || i.priceDate === '2026-12-01'));
  await assert.rejects(load(await companyList(), 'l.xlsx', '2027-01-01'), /futura/);
});

test('no confunde la base de pruebas con la de producción', () => {
  assert.ok(isDatabaseOf('crm', 'https://crm-default-rtdb.firebaseio.com/'));
  assert.ok(isDatabaseOf('crm', 'https://crm.firebaseio.com'));
  assert.ok(!isDatabaseOf('crm', 'https://crm-test-default-rtdb.firebaseio.com'));
  assert.ok(!isDatabaseOf('crm-test', 'https://crm-default-rtdb.firebaseio.com'));
});

test('el catálogo ficticio de pruebas se importa', async () => {
  const r = await load(readFileSync('pruebas/catalogo-ficticio.csv'), 'catalogo-ficticio.csv');
  assert.deepEqual(r.items.map((i) => i.price), [28000, 1125000, 45000, 93100, 85000, null]);
});
