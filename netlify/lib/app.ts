import Anthropic from '@anthropic-ai/sdk';
import ExcelJS from 'exceljs';
import type { MissingPrice, Quote, QuotesState, QuoteSummary, QuoteUser, ReadRequest, Sheet } from '../../src/interfaces/Quote';
import { normalize } from '../../src/utils/quotes/normalizer';
import {
  addFollowup, addLine, bogotaDate, changeStatus, followupDue, isDraft, markPriceRequest, matchOf, missingPrices, QuoteError, removeLine, setQuantity,
  setTerms, STATUS_TEXT, viewOf,
} from '../../src/utils/quotes/quote';
import { importCatalog } from './catalog';
import type { Db } from './db';
import { buildQuote } from './excel';
import type { Files } from './files';
import type { Input } from './extractor';
import { readSheet, readText } from './request';
import { AiLimitError, Store } from './store';
import { unitText } from '../../src/utils/quotes/pricing';

export interface Deps {
  db: Db;
  verify: (token: string) => Promise<string | null>;
  files: Files;
  extract: ((input: Input, reserve: () => Promise<void>) => Promise<ReadRequest>) | null;
  now?: () => number;
}

const MAX_FILE = 4 * 1024 * 1024; // Netlify admite 6 MB por solicitud y el archivo viaja en base64

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

function fileOf(b: Body): { name: string; base64: string; data: Buffer } {
  const base64 = String(b.base64 ?? '');
  const data = Buffer.from(base64, 'base64');
  if (!data.length) throw new QuoteError('El archivo está vacío');
  if (data.length > MAX_FILE) throw new QuoteError('El archivo es demasiado grande (máximo 4 MB)');
  return { name: String(b.name ?? ''), base64, data };
}

/** El listado se lee en el navegador, porque el archivo supera lo que Netlify recibe. */
function sheetsOf(v: unknown): Sheet[] {
  if (!Array.isArray(v) || !v.every((s) => s && typeof s.name === 'string' && Array.isArray(s.rows) && s.rows.every(Array.isArray))) throw new QuoteError('No pude leer el archivo');
  if (v.reduce((n: number, s: Sheet) => n + s.rows.length, 0) > 20_000) throw new QuoteError('El listado tiene demasiadas filas (máximo 20.000)');
  return v as Sheet[];
}

const readable = async <T>(fn: () => Promise<T>): Promise<T> => {
  try { return await fn(); }
  catch (e) { throw e instanceof QuoteError ? e : new QuoteError(e instanceof Error && !/zip|central directory|undefined|null/i.test(e.message) ? e.message : 'No pude leer el archivo'); }
};

async function read(b: Body, extract: Deps['extract'], store: Store): Promise<ReadRequest> {
  if (typeof b.text === 'string') {
    if (!b.text.trim()) throw new QuoteError('Pega el texto de la solicitud');
    if (!extract) return readText(b.text);
    try {
      return await extract({ text: b.text }, () => store.reserveAi());
    } catch (e) {
      if (!(e instanceof AiLimitError)) throw e;
      const r = readText(b.text); // sin cupo se sigue trabajando, con la lectura sencilla
      return { ...r, doubts: ['Se alcanzó el tope de lecturas con IA de este mes. El texto se leyó sin IA: revisa los ítems', ...r.doubts] };
    }
  }
  const { name, base64, data } = fileOf(b);
  if (/\.(xlsx|csv)$/i.test(name)) return readable(() => readSheet(data, name));
  const image = /\.(png|jpe?g|webp)$/i.exec(name)?.[1]?.toLowerCase();
  if (!image && !/\.pdf$/i.test(name)) throw new QuoteError('Formato no admitido: usa Excel (.xlsx), CSV, PDF o una imagen');
  if (!extract) throw new QuoteError('Para leer PDF o fotos falta conectar la IA. Puedes pegar el texto o subir un Excel');
  return extract(image
    ? { imageBase64: base64, mediaType: image === 'png' ? 'image/png' : image === 'webp' ? 'image/webp' : 'image/jpeg' }
    : { pdfBase64: base64 }, () => store.reserveAi());
}

async function requestFile(store: Store, files: Files, id: string, index: number): Promise<{ name: string; type: string; base64: string }> {
  const info = (await store.request(id)).files[index];
  const data = info ? await files.get(`${id}/${index}`) : null;
  if (!info || !data) throw new QuoteError('No encontré ese archivo');
  return { name: info.name, type: info.type, base64: data.toString('base64') };
}

async function excelOf(q: Quote, store: Store, now: number): Promise<string> {
  const [catalog, config] = await Promise.all([store.catalog(), store.config()]);
  const wb = buildQuote(q, q.lines.map((l) => matchOf(l, catalog)), {
    number: q.number, date: new Date(q.approvedAt ?? now), config: q.config ?? config, approved: !isDraft(q),
  });
  return Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
}

/** Libro de control de consecutivos con los campos de PROC-COM-001, 5.4. */
export async function controlBook(quotes: QuoteSummary[]): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Consecutivos', { views: [{ state: 'frozen', ySplit: 1 }] });
  const columns: [string, number][] = [
    ['Cotización', 16], ['Versión', 8], ['Cliente', 36], ['Línea', 14], ['Teléfono', 16], ['Correo', 30], ['Fecha', 12],
    ['Valor total', 18], ['Estado', 16], ['Solicitó', 24], ['Aprobó', 24], ['Enviada', 12], ['Observaciones', 60],
  ];
  ws.columns = columns.map(([header, width]) => ({ header, width }));
  ws.getRow(1).font = { bold: true };
  for (const q of [...quotes].sort((a, b) => parseInt(a.number, 10) - parseInt(b.number, 10) || a.version - b.version)) {
    ws.addRow([q.number, q.version, q.customer, q.businessLine, q.phone, q.email, bogotaDate(q.createdAt), q.total, STATUS_TEXT[q.status],
      q.requestedBy.name, q.approvedBy, q.sentAt ? bogotaDate(q.sentAt) : '',
      [q.route === 'B' ? 'Cotizado sobre cuadro de cantidades del cliente' : 'Cantidades validadas por Diseño', q.lostReason ? `Perdida: ${q.lostReason}` : '',
        q.discarded ? `Borrador eliminado por ${q.discarded.by} el ${bogotaDate(q.discarded.at)}` : ''].filter(Boolean).join('. ')]);
  }
  ws.getColumn(8).numFmt = '[$$-240A] #,##0';
  return Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
}

async function run(b: Body, user: QuoteUser, store: Store, { files, extract, now = Date.now }: Deps): Promise<unknown> {
  const id = String(b.id ?? '');
  const lineId = String(b.lineId ?? '');
  const view = async (q: Quote) => viewOf(q, await store.catalog(), await store.config(), now());

  switch (b.action) {
    case 'state': {
      const [users, config, catalog, aiUsed] = await Promise.all([store.people(), store.config(), store.catalog(), store.aiUsed()]);
      return { user, users, config, ai: !!extract, aiUsed, products: catalog.length } satisfies QuotesState;
    }
    case 'saveConfig':
      if (!user.isAdmin) throw new QuoteError('Solo un administrador puede cambiar los parámetros');
      await store.saveConfig(b.config);
      return {};
    case 'searchCatalog': {
      const words = normalize(String(b.query ?? '')).split(' ').filter(Boolean);
      return (await store.catalog()).filter((i) => {
        const text = normalize(`${i.code} ${i.description} ${i.brand ?? ''} ${i.synonyms.join(' ')}`);
        return words.every((w) => text.includes(w));
      }).slice(0, 50);
    }
    case 'importCatalog': {
      const r = await readable(async () => importCatalog(sheetsOf(b.sheets), String(b.date ?? ''), bogotaDate(now())));
      await store.loadCatalog(r.items, r.margin);
      return { loaded: r.items.length, warnings: r.warnings };
    }
    case 'setPrice': await store.setPrice(String(b.code), Number(b.price), b.ivaIncluded === true, b.supplier, user); return {};
    case 'read': return read(b, extract, store);
    case 'create': return { id: (await store.create(b.request, String(b.requestedBy ?? ''), b.doubts, user, b.requestId ? String(b.requestId) : undefined)).id };
    case 'inbox': return store.inbox();
    case 'request': return store.request(id);
    case 'discardRequest': await store.closeRequest(id, 'descartada', user); return {};
    case 'requestFile': return requestFile(store, files, id, Number(b.index));
    case 'readRequestFile': return read(await requestFile(store, files, id, Number(b.index)), extract, store);
    case 'list': return (await store.summaries()).filter((s) => s.status !== 'descartada');
    case 'get': return view(await store.quote(id));
    case 'addLine': {
      const line = await store.line({ description: b.description, quantity: Number(b.quantity), unit: b.unit, chapter: b.chapter });
      return view(await store.change(id, (q) => addLine(q, line)));
    }
    case 'removeLine': return view(await store.change(id, (q) => removeLine(q, lineId)));
    case 'setQuantity': return view(await store.change(id, (q) => setQuantity(q, lineId, Number(b.quantity), b.unit, b.chapter)));
    case 'confirmItem': return { learned: await store.confirm(id, lineId, String(b.code ?? '')) };
    case 'createProduct': await store.createProduct(id, lineId, b as never, user); return {};
    case 'setTerms': {
      const requestedBy = await store.person(String(b.requestedBy ?? ''));
      return view(await store.change(id, (q) => setTerms(q, { discount: Number(b.discount), paymentTerms: b.paymentTerms, project: b.project, city: b.city, scope: b.scope, notes: b.notes, requestedBy })));
    }
    case 'setStatus': {
      const [config, catalog] = await Promise.all([store.config(), store.catalog()]);
      const q = await store.change(id, (x) => changeStatus(x, b.status, { user, now: now(), note: b.note, config, catalog }));
      return { taskClosed: q.status === 'enviada' ? await store.closeTask(q, user) : null, request: q.status === 'descartada' ? (await store.release(q, user)).request : null };
    }
    case 'newVersion': return { id: (await store.version(id, user)).id };
    case 'followups':
      return (await store.summaries()).filter((s) => s.status === 'enviada' || s.status === 'negociacion').map((s) => followupDue(s, now())).sort((x, y) => x.due - y.due);
    case 'addFollowup': await store.change(id, (q) => addFollowup(q, user, b.note, now())); return {};
    case 'missingPrices': return missing(store, now());
    case 'requestPrices': {
      const supplier = String(b.supplier ?? '').trim();
      if (!supplier) throw new QuoteError('Escribe el nombre del proveedor');
      const lines = (await missing(store, now())).filter((l) => Array.isArray(b.lineIds) && b.lineIds.includes(l.lineId));
      if (!lines.length) throw new QuoteError('Elige al menos un ítem');
      for (const quoteId of new Set(lines.map((l) => l.quoteId))) {
        await store.change(quoteId, (q) => markPriceRequest(q, lines.map((l) => l.lineId), supplier, now()));
      }
      // Sin nombre del cliente ni número de cotización: el proveedor no los necesita.
      return { message: `Buen día. Por favor cotizar con precio unitario antes de IVA, marca, disponibilidad y vigencia:\n\n${
        lines.map((l, i) => `${i + 1}. ${l.item?.description ?? l.description} - ${l.quantity || 'cantidad por definir'} ${unitText(l.unit)}`.trim()).join('\n')}\n\nQuedamos atentos. Fast Fire de Colombia` };
    }
    case 'excel': return { base64: await excelOf(await store.quote(id), store, now()) };
    case 'control': {
      const year = Number(b.year) || Number(bogotaDate(now()).slice(0, 4));
      return { year, base64: await controlBook((await store.summaries()).filter((s) => bogotaDate(s.createdAt).startsWith(String(year)))) };
    }
    default: throw new QuoteError('No existe esa función');
  }
}

async function missing(store: Store, now: number): Promise<MissingPrice[]> {
  const [all, catalog, config] = await Promise.all([store.summaries(), store.catalog(), store.config()]);
  const drafts = await Promise.all(all.filter((s) => s.status === 'borrador').map((s) => store.quote(s.id)));
  return drafts.flatMap((q) => missingPrices(q, catalog, config, now));
}

const json = (status: number, data: unknown): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'Solicitud no válida' });
  try {
    const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
    const uid = token ? await deps.verify(token) : null;
    if (!uid) return json(401, { error: 'Tu sesión venció. Vuelve a entrar' });
    const store = new Store(deps.db, deps.now);
    const user = await store.userFor(uid);
    if (!user) return json(403, { error: 'No tienes permiso para usar Cotizaciones' });
    let body: Body;
    try { body = await req.json(); } catch { throw new QuoteError('Solicitud no válida'); }
    return json(200, await run(body, user, store, deps));
  } catch (e) {
    if (e instanceof QuoteError) return json(400, { error: e.message });
    console.error(e);
    if (e instanceof Anthropic.APIConnectionTimeoutError) return json(502, { error: 'La IA tardó demasiado. Divide el documento o sube un Excel' });
    if (e instanceof Anthropic.AuthenticationError) return json(502, { error: 'La clave de la IA no es válida' });
    if (e instanceof Anthropic.APIError) return json(502, { error: 'La IA no respondió. Intenta de nuevo en un minuto' });
    return json(500, { error: 'Algo falló en el servidor. Intenta de nuevo' });
  }
}
