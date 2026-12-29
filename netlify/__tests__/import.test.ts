import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { importCatalog } from '../lib/catalog';
import { readFileSync } from 'node:fs';
import { extractRequest } from '../lib/extractor';
import { isDatabaseOf } from '../lib/firebase';
import { readSheet, readText } from '../lib/request';
import { parseNumber } from '../lib/table';

test('lee números como se escriben en Colombia', () => {
  for (const [s, n] of [['1.250.000', 1250000], ['$ 28.000,50', 28000.5], ['45.000', 45000], ['1,250,000.75', 1250000.75], ['2,5', 2.5], ['0,125', 0.125], ['1200', 1200]] as const) {
    assert.equal(parseNumber(s), n, s);
  }
  assert.ok(Number.isNaN(parseNumber('consultar')));
});

test('importa el catálogo y avisa sin inventar', async () => {
  const csv = 'LISTADO 2026;;;;\nCódigo;Descripción;Unidad;Precio;Fecha\nA1;"Codo 2"" ranurado";und;45.000;01/12/2026\nA1;"Codo 2"" ranurado";und;1;\nA2;Tee 4";xx;consultar;\nA9;;und;5;\nA3;Unión 2";und;9.500;31/02/2026\n';
  const r = await importCatalog(Buffer.from(csv, 'latin1'), 'lista.csv');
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
  assert.deepEqual(r.lines, [{ description: 'Tubería SCH 10 4"', quantity: 60, unit: 'ml' }, { description: 'Codo 4"', quantity: 0, unit: 'und' }]);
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

test('importa las columnas del listado real y cuadra el total', async () => {
  const csv = 'Imagen;Código;Descripción;Marca;Precio base;Descuento;IVA;Total\n;V1;Válvula 2";ACME;100.000;10%;19%;107.100\n;V1;Otra válvula 3";ACME;200.000;;19%;238.000\n;;Codo 2";;5.000;0;19%;9.999\n';
  const r = await importCatalog(Buffer.from(csv), 'l.csv');
  assert.deepEqual(r.items.map((i) => [i.description, i.price, i.brand]), [['Válvula 2"', 90000, 'ACME'], ['Otra válvula 3"', 200000, 'ACME'], ['Codo 2"', 5000, undefined]]);
  assert.match(r.items[1]!.code, /^SC-/);
  assert.equal(r.warnings.filter((w) => /no cuadra/.test(w)).length, 1);
  const again = await importCatalog(Buffer.from(csv), 'l.csv');
  assert.deepEqual(again.items.map((i) => i.code), r.items.map((i) => i.code), 'los códigos provisionales no cambian');
});

test('no confunde la base de pruebas con la de producción', () => {
  assert.ok(isDatabaseOf('crm', 'https://crm-default-rtdb.firebaseio.com/'));
  assert.ok(isDatabaseOf('crm', 'https://crm.firebaseio.com'));
  assert.ok(!isDatabaseOf('crm', 'https://crm-test-default-rtdb.firebaseio.com'));
  assert.ok(!isDatabaseOf('crm-test', 'https://crm-default-rtdb.firebaseio.com'));
});

test('el catálogo ficticio de pruebas se importa', async () => {
  const r = await importCatalog(readFileSync('pruebas/catalogo-ficticio.csv'), 'catalogo-ficticio.csv');
  assert.deepEqual(r.items.map((i) => i.price), [28000, 1125000, 45000, 93100, 85000, null]);
});
