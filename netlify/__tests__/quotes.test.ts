import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import type { QuotesState, QuoteStatus, QuoteView } from '../../src/interfaces/Quote';
import { buildEmail } from '../../src/utils/quotes/email';
import { CONFIG } from '../../src/utils/quotes/pricing';
import { handle, type Deps } from '../lib/app';
import { readSheets } from '../../src/utils/quotes/sheets';
import { FakeDb } from './fakeDb';
import { CATALOG } from './sample';

// Las respuestas vienen de otro contexto de Jest, donde assert.deepEqual no reconoce los objetos.
const same = (actual: unknown, expected: unknown, message?: string) => { try { expect(actual).toEqual(expected); } catch (e) { throw message ? new Error(`${message}\n${(e as Error).message}`) : e; } };
const sheets = (csv: string) => readSheets(new TextEncoder().encode(csv).buffer as ArrayBuffer, 'c.csv');
const HOUR = 3_600_000;
const user = (key: string, firstName: string, permissions: string[], extra = {}) => ({ id: key, key, firstName, lastName: '', email: `${key}@example.com`, isActive: true, permissions, ...extra });
const LINES = [
  { description: 'Sprinkler colgante 1/2 pulgada', quantity: 120, unit: 'und' },
  { description: 'Válvula mariposa 4" ranurada', quantity: 2, unit: 'und' },
  { description: 'Bomba jockey 10 GPM', quantity: 1, unit: 'und' },
];
const REQUEST = { customer: 'Cliente X', email: 'cliente@example.com', type: 'obra', route: 'B', lines: LINES };

function setup() {
  let clock = Date.parse('2026-12-28T15:00:00Z');
  const db = new FakeDb({ users: {
    gerente: user('gerente', 'Gerente', ['ADMIN']), comercial: user('comercial', 'Comercial', ['QUOTES']), aux: user('aux', 'Aux 1', ['QUOTES']),
    otro: user('otro', 'Otro', ['TYG']), viejo: user('viejo', 'Viejo', ['QUOTES'], { isActive: false }),
  } });
  const deps: Deps = { db, files: { put: async () => {}, get: async () => null }, verify: async (t) => (t === 'malo' ? null : t), extract: null, now: () => clock };
  const send = async (who: string, action: string, data: object = {}) => {
    const r = await handle(new Request('http://x/api/quotes', { method: 'POST', headers: { authorization: `Bearer ${who}` }, body: JSON.stringify({ action, ...data }) }), deps);
    return { status: r.status, data: await r.json() };
  };
  const ok = async <T = Record<string, never>>(who: string, action: string, data: object = {}): Promise<T> => {
    const r = await send(who, action, data);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data as T;
  };
  const fails = async (who: string, action: string, data: object, message: RegExp) => {
    const r = await send(who, action, data);
    assert.equal(r.status, 400);
    assert.match(r.data.error, message);
  };
  const csv = 'codigo;descripcion;unidad;precio;fecha;sinonimos\n' + CATALOG.map((i) =>
    [i.code, i.description, i.unit, i.price ?? '', i.priceDate ?? '', i.synonyms.join(';')].map((x) => `"${String(x).replaceAll('"', '""')}"`).join(';')).join('\n');
  const config = (extra = {}) => ok('gerente', 'saveConfig', { config: { ...CONFIG, aiu: { administracion: 0.1, imprevistos: 0.05, utilidad: 0.05 }, confirmed: true, taskWorkgroupKey: 'wg1', taskOwnerKey: 'aux', directorEmail: 'director@example.com', ...extra } });
  const load = async () => ok('aux', 'importCatalog', { sheets: await sheets(csv) });
  return { db, deps, send, ok, fails, config, load, advance: (h: number) => { clock += h * HOUR; } };
}

test('solo entran usuarios activos con permiso', async () => {
  const { send } = setup();
  assert.equal((await send('malo', 'state')).status, 401);
  for (const who of ['otro', 'viejo', 'desconocido']) assert.equal((await send(who, 'list')).status, 403, who);
  const r = await send('comercial', 'state');
  same((r.data as QuotesState).users.map((u) => u.name), ['Aux 1', 'Comercial', 'Gerente']);
  assert.equal((await send('comercial', 'saveConfig', { config: CONFIG })).status, 400);
});

test('flujo completo según PROC-COM-001', async () => {
  const { db, ok, fails, config, load, advance } = setup();
  await config({ confirmed: false, lastConsecutive: 412 });
  await load();
  const { id } = await ok<{ id: string }>('aux', 'create', { request: REQUEST, requestedBy: 'comercial', doubts: ['duda'] });
  const get = () => ok<QuoteView>('aux', 'get', { id });
  const status = (who: string, s: QuoteStatus, note?: string) => ok<{ taskClosed: boolean | null }>(who, 'setStatus', { id, status: s, note });
  let q = await get();
  assert.equal(q.number, '413/28-12-2026');
  same(q.lines.map((l) => l.status), ['auto', 'revisar', 'sin_match']);
  const task = () => db.get(`tasks/${q.taskKey}`) as Promise<{ name: string; status: string; ownerKeys: string[]; history: unknown[] }>;
  same([(await task()).name, (await task()).status, (await task()).ownerKeys], ['Cotización 413/28-12-2026 · Cliente X', 'TODO', ['aux']]);

  await fails('aux', 'setStatus', { id, status: 'por_aprobar' }, /AIU/);
  await config();
  await fails('aux', 'setStatus', { id, status: 'por_aprobar' }, /2 ítem/);

  const missing = await ok<{ lineId: string }[]>('aux', 'missingPrices');
  assert.equal(missing.length, 2);
  const { message } = await ok<{ message: string }>('aux', 'requestPrices', { supplier: 'Proveedor X', lineIds: missing.map((m) => m.lineId) });
  assert.match(message, /Bomba jockey 10 GPM - 1 und/);
  assert.doesNotMatch(message, /Cliente X|413/);
  assert.ok((await ok<{ supplier: string }[]>('aux', 'missingPrices')).every((m) => m.supplier === 'Proveedor X'));

  same(await ok('aux', 'confirmItem', { id, lineId: q.lines[1]!.id, code: 'EJ-005' }), { learned: true });
  await ok('aux', 'setPrice', { code: 'EJ-005', price: 890000 });
  await ok('aux', 'createProduct', { id, lineId: q.lines[2]!.id, description: 'Bomba jockey 10 GPM', unit: 'und', price: 4_000_000 });
  assert.equal((await ok<unknown[]>('aux', 'missingPrices')).length, 0);

  await ok('aux', 'setTerms', { id, discount: 0.1, paymentTerms: 'Contado', project: 'Bodega', city: 'Cali', scope: '', notes: '  Se incluye una visita sin costo.\n\nEntrega el sábado. ', requestedBy: 'comercial' });
  await fails('aux', 'setTerms', { id, discount: 0, notes: 'x'.repeat(2001), requestedBy: 'comercial' }, /hasta 2000/);
  await status('aux', 'por_aprobar');
  await fails('aux', 'removeLine', { id, lineId: q.lines[0]!.id }, /no es un borrador/);
  await fails('gerente', 'setStatus', { id, status: 'enviada' }, /no puede pasar/);
  await fails('aux', 'setStatus', { id, status: 'aprobada' }, /descuento/);
  await fails('comercial', 'setStatus', { id, status: 'aprobada' }, /descuento/);
  await status('comercial', 'borrador', 'quitar descuento');
  assert.equal((await get()).reviewNote, 'Comercial: quitar descuento');
  await ok('aux', 'setTerms', { id, discount: 0, paymentTerms: '', requestedBy: 'comercial' });
  await status('aux', 'por_aprobar');
  await status('comercial', 'aprobada');

  await ok('aux', 'setPrice', { code: 'EJ-001', price: 99000 });
  await config({ iva: 0.05 });
  q = await get();
  assert.equal(q.lines[0]!.item!.price, 28000, 'lo aprobado no cambia');
  assert.equal(q.config.iva, 0.19);
  const base = 120 * 28000 + 2 * 890000 + 4_000_000;
  assert.ok(Math.abs(q.totals.total - base * (1.2 + 0.05 * 0.19)) < 0.01);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from((await ok<{ base64: string }>('aux', 'excel', { id })).base64, 'base64') as never);
  const texts: string[] = [];
  wb.worksheets[0]!.eachRow((r) => texts.push(String(r.getCell(1).value ?? ''), String(r.getCell(2).value ?? '')));
  const at = texts.indexOf('NOTAS:');
  assert.ok(at > texts.indexOf('TOTAL PROPUESTA'), 'las notas van después de los totales y sobreviven a guardar sin mandarlas');
  assert.ok(texts.indexOf('Entrega el sábado.') > at && texts.includes('Se incluye una visita sin costo.'));
  let total = 0;
  wb.worksheets[0]!.eachRow((r) => { if (r.getCell(2).value === 'TOTAL PROPUESTA') total = (r.getCell(7).value as { result: number }).result; });
  assert.ok(Math.abs(total - q.totals.total) < 0.01, 'pantalla y Excel coinciden');

  const mail = buildEmail(q, [{ name: 'a.xlsx', type: 'x/y', base64: 'QQ==' }]);
  assert.match(mail, /^To: cliente@example\.com\r$/m);
  assert.match(mail, /^Cc: director@example\.com\r$/m);

  same(await status('aux', 'enviada'), { taskClosed: true, request: null });
  assert.equal((await task()).status, 'DONE');
  assert.equal((await task()).history.length, 2);

  const { id: v2 } = await ok<{ id: string }>('aux', 'newVersion', { id });
  const second = await ok<QuoteView>('aux', 'get', { id: v2 });
  assert.match(second.notes!, /visita sin costo/, 'la versión corregida conserva las notas');
  same([second.number, second.version, second.status, second.lines[0]!.item!.price], ['413-1/28-12-2026', 2, 'borrador', 99000]);

  const { id: other } = await ok<{ id: string }>('aux', 'create', { request: { ...REQUEST, lines: [{ description: 'valvula mariposa 4" RANURADA', quantity: 1, unit: 'und' }] }, requestedBy: 'gerente' });
  const o = await ok<QuoteView>('aux', 'get', { id: other });
  same([o.number, o.lines[0]!.status], ['414/28-12-2026', 'auto'], 'sigue el consecutivo y recuerda la corrección');

  const overdue = async () => (await ok<{ overdue: boolean }[]>('gerente', 'followups'))[0]?.overdue;
  advance(23); assert.equal(await overdue(), false);
  advance(1); assert.equal(await overdue(), true);
  await ok('gerente', 'addFollowup', { id, note: 'Llamar luego' });
  advance(47); assert.equal(await overdue(), false);
  advance(1); assert.equal(await overdue(), true);
  await fails('gerente', 'setStatus', { id, status: 'perdida' }, /por qué/);
  await status('gerente', 'perdida', 'Precio');
  assert.equal(await overdue(), undefined);

  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from((await ok<{ base64: string }>('aux', 'control', { year: 2026 })).base64, 'base64') as never);
  assert.equal(book.worksheets[0]!.rowCount, 4);
  assert.match(String(book.worksheets[0]!.getRow(2).getCell(13).value), /cuadro de cantidades del cliente\. Perdida: Precio/);
});

test('quien pide la aprobación no aprueba lo suyo; un administrador aprueba el borrador directamente', async () => {
  const { ok, fails, config, load } = setup();
  await load();
  const request = { ...REQUEST, lines: [LINES[0]] };
  const create = async (who: string) => (await ok<{ id: string }>(who, 'create', { request, requestedBy: 'comercial' })).id;
  const id = await create('comercial');
  await fails('gerente', 'setStatus', { id, status: 'aprobada' }, /AIU/); // la aprobación directa valida lo mismo
  await config();
  await fails('comercial', 'setStatus', { id, status: 'aprobada' }, /no puede pasar/);
  await ok('comercial', 'setStatus', { id, status: 'por_aprobar' });
  await fails('comercial', 'setStatus', { id, status: 'aprobada' }, /administrador, porque Comercial la solicitó/);
  await fails('aux', 'setStatus', { id, status: 'aprobada' }, /administrador/);
  await ok('gerente', 'setStatus', { id, status: 'aprobada' });

  // Devuelta para ajustes, cuenta quién la pide la segunda vez.
  const other = await create('comercial');
  await ok('comercial', 'setStatus', { id: other, status: 'por_aprobar' });
  await ok('gerente', 'setStatus', { id: other, status: 'borrador', note: 'ajustar' });
  await ok('aux', 'setStatus', { id: other, status: 'por_aprobar' });
  await ok('comercial', 'setStatus', { id: other, status: 'aprobada' });

  const direct = await create('aux');
  await ok('gerente', 'setTerms', { id: direct, discount: 0.1, paymentTerms: '', requestedBy: 'comercial' });
  await ok('gerente', 'setStatus', { id: direct, status: 'aprobada' });
  await ok('aux', 'setPrice', { code: 'EJ-001', price: 99000 });
  const q = await ok<QuoteView>('aux', 'get', { id: direct });
  same([q.status, q.approvedBy, q.lines[0]!.item!.price], ['aprobada', 'Gerente', 28000]);
});

test('eliminar un borrador lo saca de la lista, lo deja en el control y no toca la versión anterior', async () => {
  const { db, ok, fails, config, load } = setup();
  await load();
  await config();
  const { id } = await ok<{ id: string }>('aux', 'create', { request: { ...REQUEST, lines: [LINES[0]] }, requestedBy: 'comercial' });
  await ok('aux', 'setStatus', { id, status: 'por_aprobar' });
  await fails('aux', 'setStatus', { id, status: 'descartada' }, /no puede pasar/);
  await ok('comercial', 'setStatus', { id, status: 'aprobada' });
  await fails('gerente', 'setStatus', { id, status: 'descartada' }, /no puede pasar/);
  await ok('aux', 'setStatus', { id, status: 'enviada' });
  const before = await db.get(`quotes/${id}`);

  const { id: copy } = await ok<{ id: string }>('aux', 'newVersion', { id });
  const { taskKey } = await ok<QuoteView>('aux', 'get', { id: copy });
  same(await ok('aux', 'setStatus', { id: copy, status: 'descartada' }), { taskClosed: null, request: null });
  same((await db.get(`tasks/${taskKey}`) as { status: string }).status, 'DONE');
  same(await db.get(`quotes/${id}`), before);
  same((await ok<{ id: string }[]>('aux', 'list')).map((q) => q.id), [id]);
  assert.equal((await ok<unknown[]>('aux', 'followups')).length, 1);
  await fails('aux', 'addLine', { id: copy, description: 'Tee', quantity: 1, unit: 'und' }, /ya no es un borrador/);
  await fails('aux', 'newVersion', { id: copy }, /no se ha aprobado/);

  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from((await ok<{ base64: string }>('aux', 'control', { year: 2026 })).base64, 'base64') as never);
  assert.match(String(book.worksheets[0]!.getRow(3).getCell(13).value), /Borrador eliminado por Aux 1 el 2026-12-28/);
});

test('sin grupo configurado no crea tarea, y borrar la tarea no impide enviar', async () => {
  const { db, ok, config, load } = setup();
  await load();
  const request = { ...REQUEST, lines: [LINES[0]] };
  const create = async () => (await ok<{ id: string }>('aux', 'create', { request, requestedBy: 'comercial' })).id;
  await create();
  assert.equal(await db.get('tasks'), null);
  await config();
  const id = await create();
  await db.update({ tasks: null });
  await ok('aux', 'setStatus', { id, status: 'por_aprobar' });
  await ok('comercial', 'setStatus', { id, status: 'aprobada' });
  same(await ok('aux', 'setStatus', { id, status: 'enviada' }), { taskClosed: false, request: null });
  same(await db.get('tasks') ?? {}, {}, 'no la vuelve a crear');
});

test('recargar el catálogo no borra precios ni sinónimos', async () => {
  const { ok, load } = setup();
  await load();
  await ok('aux', 'importCatalog', { sheets: await sheets('codigo;descripcion;precio\nEJ-001;"Rociador pendent K5.6 1/2"" 68°C";\n') });
  const [i] = await ok<{ price: number; priceDate: string; synonyms: string[] }[]>('aux', 'searchCatalog', { query: 'EJ-001' });
  same([i!.price, i!.priceDate, i!.synonyms.length], [28000, '2026-12-01', 1]);
  assert.equal((await ok<QuotesState>('aux', 'state')).products, CATALOG.length, 'lo que no viene en el archivo no se borra');
  await ok('aux', 'setPrice', { code: 'EJ-001', price: 31000 });
  await load();
  same((await ok<{ price: number }[]>('aux', 'searchCatalog', { query: 'EJ-001' }))[0]!.price, 28000, 'el listado reemplaza el precio suelto');
});

test('archivos no válidos dan un mensaje claro', async () => {
  const { fails } = setup();
  await fails('aux', 'read', { name: 'a.pdf', base64: 'QQ==' }, /conectar la IA/);
  await fails('aux', 'read', { name: 'a.xlsx', base64: 'QQ==' }, /./);
  await fails('aux', 'importCatalog', { sheets: 'x' }, /No pude leer/);
  await fails('aux', 'read', { name: 'a.dwg', base64: 'QQ==' }, /no admitido/);
  await fails('aux', 'get', { id: '../users/gerente' }, /no existe/);
});

test('el tope mensual de IA se cumple y se puede seguir sin IA', async () => {
  const { deps, ok, fails, config, advance } = setup();
  let paid = 0;
  deps.extract = async (_input, reserve) => { await reserve(); paid++; return { customer: 'IA', contact: null, email: null, phone: null, lines: [], doubts: [] }; };
  const text = { text: '2 und Sprinkler' };
  const pdf = { name: 'a.pdf', base64: 'AAAA' };
  await config({ aiMonthlyLimit: 2 });
  await Promise.all([1, 2, 3, 4].map(() => ok('aux', 'read', text)));
  assert.equal(paid, 2, 'ni a la vez se pasa del tope');
  await fails('aux', 'read', pdf, /tope de 2 lecturas/);
  const r = await ok<{ lines: unknown[]; doubts: string[] }>('aux', 'read', text);
  assert.equal(r.lines.length, 1);
  assert.match(r.doubts[0]!, /sin IA/);
  assert.equal((await ok<QuotesState>('aux', 'state')).aiUsed, 2);
  await fails('gerente', 'saveConfig', { config: { ...CONFIG, aiMonthlyLimit: -1 } }, /tope/);
  await fails('gerente', 'saveConfig', { config: { ...CONFIG, aiMonthlyLimit: null } }, /tope/);
  advance(24 * 5); // cambia el mes
  await ok('aux', 'read', pdf);
  assert.equal(paid, 3);
  await config({ aiMonthlyLimit: 0 });
  await fails('aux', 'read', pdf, /tope/);
});
