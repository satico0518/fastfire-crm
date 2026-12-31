import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { PublicRequest, QuoteView, ReadRequest } from '../../src/interfaces/Quote';
import { checkFile, INTAKE } from '../../src/utils/quotes/intake';
import { CONFIG } from '../../src/utils/quotes/pricing';
import { handle, type Deps } from '../lib/app';
import { handleIntake } from '../lib/intake';
import { readSheet } from '../lib/request';
import { FakeDb } from './fakeDb';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
const CSV = { name: 'lista.csv', base64: b64('descripcion;cantidad;unidad\nCodo 2";4;und\nTee 4";2;und\n') };
const FORM = {
  id: uuid(1), customer: 'Constructora Demo', contact: 'Ana', email: 'ana@example.com', phone: '300', city: 'Cali', type: 'suministro',
  neededBy: '', notes: '', consent: true, lines: [{ description: 'Extintor', quantity: 3, unit: 'und' }], files: [CSV],
};

function setup(extra = {}) {
  let clock = Date.parse('2026-12-28T15:00:00Z');
  const user = (key: string, permissions: string[]) => ({ id: key, key, firstName: key, lastName: '', email: `${key}@example.com`, isActive: true, permissions });
  const db = new FakeDb({
    users: { aux: user('aux', ['QUOTES']), otro: user('otro', ['TYG']) },
    quoteConfig: { ...CONFIG, taskWorkgroupKey: 'wg1', taskOwnerKey: 'aux', ...extra },
  });
  const stored = new Map<string, Buffer>();
  const files = { put: async (k: string, d: Uint8Array) => { stored.set(k, Buffer.from(d)); }, get: async (k: string) => stored.get(k) ?? null };
  let paid = 0;
  const deps: Deps = {
    db, files, verify: async (t) => t, now: () => clock,
    extract: async (_i, reserve) => { await reserve(); paid++; return { customer: '', contact: null, email: null, phone: null, lines: [], doubts: [] }; },
  };
  const post = async (body: unknown, ip = '1.1.1.1') => {
    const r = await handleIntake(new Request('http://x/api/quote-request', { method: 'POST', body: JSON.stringify(body) }), { db, files, ip, now: () => clock });
    return { status: r.status, data: await r.json() };
  };
  const staff = async <T>(action: string, data: object = {}, who = 'aux') => {
    const r = await handle(new Request('http://x', { method: 'POST', headers: who ? { authorization: `Bearer ${who}` } : {}, body: JSON.stringify({ action, ...data }) }), deps);
    return { status: r.status, data: await r.json() as T & { error?: string } };
  };
  return { db, stored, post, staff, paid: () => paid, nextDay: () => { clock += 86_400_000; } };
}

test('la solicitud crea radicado y tarea, y se convierte en cotización con esa misma tarea', async () => {
  const { db, stored, post, staff, paid } = setup();
  const sent = await post(FORM);
  expect(sent).toEqual({ status: 200, data: { number: 'SOL-2026-0001' } });
  assert.equal(stored.size, 1);
  const [r] = (await staff<PublicRequest[]>('inbox')).data;
  assert.equal(r!.customer, 'Constructora Demo');
  assert.ok(r!.consentAt > 0);
  const taskKey = r!.taskKey!;
  assert.match((await db.get(`tasks/${taskKey}`) as { name: string }).name, /^Solicitud SOL-2026-0001/);

  const read = (await staff<ReadRequest>('readRequestFile', { id: r!.id, index: 0 })).data;
  assert.equal(read.lines.length, 2);
  assert.equal(paid(), 0, 'el Excel no gasta IA');

  const request = { customer: r!.customer, email: r!.email, type: r!.type, route: 'B', lines: [...r!.lines, ...read.lines] };
  const twice = await Promise.all([1, 2].map(() => staff<{ id: string }>('create', { request, requestedBy: 'aux', doubts: [], requestId: r!.id })));
  assert.deepEqual(twice.map((x) => x.status).sort(), [200, 400], 'dos personas no la cotizan a la vez');
  const q = (await staff<QuoteView>('get', { id: twice.find((x) => x.status === 200)!.data.id })).data;
  assert.equal(q.taskKey, taskKey);
  assert.equal(q.source!.number, 'SOL-2026-0001');
  assert.match((await db.get(`tasks/${taskKey}`) as { name: string }).name, /^Cotización 1\//);
  assert.equal(Object.keys(await db.get('tasks') as object).length, 1);
  assert.equal((await staff<PublicRequest[]>('inbox')).data.length, 0);
});

test('eliminar el borrador devuelve la solicitud a la bandeja con su misma tarea', async () => {
  const { db, post, staff } = setup();
  await post(FORM);
  const [r] = (await staff<PublicRequest[]>('inbox')).data;
  const request = { customer: 'Constructora Demo', type: 'suministro', route: 'B', lines: r!.lines };
  const create = async () => (await staff<{ id: string }>('create', { request, requestedBy: 'aux', doubts: [], requestId: r!.id })).data.id;
  const id = await create();
  assert.equal((await staff<PublicRequest[]>('inbox')).data.length, 0);
  assert.equal((await staff<{ request: string }>('setStatus', { id, status: 'descartada' })).data.request, 'SOL-2026-0001');
  const task = async () => await db.get(`tasks/${r!.taskKey}`) as { name: string; status: string };
  assert.deepEqual([(await task()).name, (await task()).status], ['Solicitud SOL-2026-0001 · Constructora Demo', 'TODO']);
  assert.equal((await staff<PublicRequest[]>('inbox')).data[0]!.taskKey, r!.taskKey);
  const again = (await staff<QuoteView>('get', { id: await create() })).data;
  assert.equal(again.taskKey, r!.taskKey);
  assert.match(again.number, /^2\//, 'no reutiliza el consecutivo');
});

test('un reintento no duplica y descartar cierra la tarea', async () => {
  const { db, post, staff } = setup();
  assert.equal((await post(FORM)).data.number, (await post(FORM)).data.number);
  const [r, ...rest] = (await staff<PublicRequest[]>('inbox')).data;
  assert.equal(rest.length, 0);
  assert.equal((await staff('discardRequest', { id: r!.id })).status, 200);
  assert.equal((await db.get(`tasks/${r!.taskKey}`) as { status: string }).status, 'DONE');
  assert.equal((await staff('discardRequest', { id: r!.id })).status, 400);
});

test('el formulario no gasta IA, ni con PDF', async () => {
  const { post, staff, paid } = setup();
  await post({ ...FORM, files: [{ name: 'plano.pdf', base64: b64('%PDF-1.7 demo') }] });
  assert.equal(paid(), 0);
  await staff('readRequestFile', { id: FORM.id, index: 0 });
  assert.equal(paid(), 1, 'solo cuando alguien del equipo lo pide');
});

test('rechaza datos y archivos indebidos sin guardar nada', async () => {
  const { db, stored, post } = setup();
  const file = (name: string, content: string | Buffer) => ({ files: [{ name, base64: b64(content) }] });
  const cases: [object, RegExp][] = [
    [{ customer: ' ' }, /empresa/], [{ email: 'a@b' }, /correo/], [{ email: 'a@b.co,c@d.co' }, /correo/], [{ type: 'otro' }, /tipo/], [{ consent: false }, /autorizar/],
    [{ neededBy: '2020-01-01' }, /fecha/], [{ id: '../../users' }, /Recarga/], [{ lines: Array(101).fill({ description: 'x' }) }, /100/],
    [{ lines: [], files: [] }, /adjunta/], [file('virus.exe', 'MZ'), /Formato/], [file('macro.xlsm', 'PK\x03\x04'), /Formato/], [file('pagina.html', '<script>'), /Formato/],
    [file('falso.pdf', 'MZ\x90'), /no es del tipo/], [file('falso.xlsx', '<html>'), /no es del tipo/], [file('foto.png', ''), /vacío/],
    [{ files: Array(4).fill(CSV) }, /máximo 3/], [file('grande.csv', Buffer.alloc(INTAKE.maxBytes + 1, 65)), /4 MB/],
  ];
  for (const [change, message] of cases) {
    const r = await post({ ...FORM, ...change });
    assert.equal(r.status, 400, String(message));
    assert.match(r.data.error, message);
  }
  for (const body of [null, 'x', 7, []]) assert.equal((await post(body)).status, 400);
  assert.equal(stored.size, 0);
  assert.equal(await db.get('quoteRequests'), null);
  assert.equal(checkFile('../../a\u202e<b>.csv', Buffer.from('x')).name, 'ab.csv');
});

test('frena el spam: casilla trampa y topes por día', async () => {
  const { db, post, nextDay } = setup();
  assert.equal((await post({ ...FORM, website: 'http://spam' })).status, 200);
  assert.equal(await db.get('quoteRequests'), null);
  const send = (n: number, ip?: string) => post({ ...FORM, id: uuid(n), files: [] }, ip);
  const same = await Promise.all(Array.from({ length: INTAKE.perIpPerDay + 5 }, (_, i) => send(i + 10)));
  assert.equal(same.filter((r) => r.status === 200).length, INTAKE.perIpPerDay);
  const others = await Promise.all(Array.from({ length: INTAKE.perDay }, (_, i) => send(i + 100, `2.2.${i}.1`)));
  assert.equal(others.filter((r) => r.status === 200).length, INTAKE.perDay - INTAKE.perIpPerDay);
  nextDay();
  assert.equal((await send(900)).status, 200);
});

test('cerrado en Parámetros no recibe', async () => {
  const { db, post } = setup({ publicRequests: false });
  assert.equal((await post(FORM)).status, 403);
  assert.equal(await db.get('quoteRequests'), null);
});

test('desde el formulario público no se lee ni se cambia nada del CRM', async () => {
  const { db, stored, post, staff } = setup();
  const before = JSON.stringify(db.root);
  const get = await handleIntake(new Request('http://x/api/quote-request?action=list&id=users'), { db, files: { put: async () => {}, get: async () => null }, ip: '1' });
  expect(await get.json()).toEqual({ open: true, suggest: true });
  for (const action of ['state', 'list', 'inbox', 'saveConfig', 'request']) assert.equal((await post({ action, id: FORM.id })).status, 400);
  assert.equal(JSON.stringify(db.root), before);
  // Campos de más no llegan a la base, y la respuesta solo trae el radicado.
  const r = await post({ ...FORM, status: 'cotizada', number: 'X', taskKey: 'ajena', permissions: ['ADMIN'], users: { yo: {} } });
  assert.deepEqual(Object.keys(r.data), ['number']);
  const saved = await db.get(`quoteRequests/${FORM.id}`) as PublicRequest & { permissions?: unknown };
  assert.equal(saved.status, 'nueva');
  assert.notEqual(saved.taskKey, 'ajena');
  assert.equal(saved.permissions, undefined);
  assert.deepEqual(Object.keys(db.root).sort(), ['quoteConfig', 'quoteCounters', 'quoteInbox', 'quoteIntake', 'quoteRequests', 'tasks', 'users']);
  assert.equal(JSON.stringify(await db.get('users')), JSON.stringify(JSON.parse(before).users));
  assert.equal(stored.size, 1);
  // Y la función interna sigue cerrada sin sesión o sin permiso.
  for (const action of ['state', 'inbox', 'request', 'requestFile']) {
    assert.equal((await staff(action, { id: FORM.id, index: 0 }, '')).status, 401);
    assert.equal((await staff(action, { id: FORM.id, index: 0 }, 'otro')).status, 403);
  }
});

test('la plantilla que descarga el cliente se lee sin IA', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(readFileSync('public/plantilla-solicitud.xlsx') as unknown as ArrayBuffer);
  wb.getWorksheet('Solicitud')!.addRow(['Rociador 1/2"', 120, 'und']);
  const r = await readSheet(Buffer.from(await wb.xlsx.writeBuffer()), 'plantilla.xlsx');
  assert.equal(JSON.stringify(r.lines), JSON.stringify([{ description: 'Rociador 1/2"', quantity: 120, unit: 'und' }]));
  assert.equal(r.doubts.length, 0);
});
