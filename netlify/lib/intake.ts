import { createHash } from 'node:crypto';
import { QuoteError } from '../../src/utils/quotes/error';
import { checkFile, INTAKE, readIntake } from '../../src/utils/quotes/intake';
import { bogotaDate } from '../../src/utils/quotes/quote';
import type { Db } from './db';
import type { Files } from './files';
import { Store } from './store';

export interface IntakeDeps { db: Db; files: Files; ip: string; now?: () => number }

const json = (status: number, data: unknown): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

const MAX_BODY = 6 * 1024 * 1024;

/**
 * Formulario público, sin sesión. Solo sabe hacer dos cosas: decir si está abierto y sugiere productos, y recibir una
 * solicitud. No devuelve datos del CRM, no abre los archivos y no usa la IA.
 */
export async function handleIntake(req: Request, { db, files, ip, now = Date.now }: IntakeDeps): Promise<Response> {
  try {
    const store = new Store(db, now);
    if (req.method === 'GET') {
      const { publicRequests, publicSuggestions } = await store.config();
      return json(200, { open: publicRequests, suggest: publicRequests && publicSuggestions });
    }
    if (req.method !== 'POST') return json(405, { error: 'Solicitud no válida' });
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw new QuoteError('Los archivos superan 4 MB en total');
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { throw new QuoteError('Solicitud no válida'); }
    if (!body || typeof body !== 'object') throw new QuoteError('Solicitud no válida');
    // Casilla invisible: solo la llenan los programas de spam. Se responde igual para no darles pistas.
    if (body.website) return json(200, { number: 'SOL-RECIBIDA' });

    const today = bogotaDate(now());
    const data = readIntake(body, today);
    const raw = Array.isArray(body.files) ? body.files as { name?: unknown; base64?: unknown }[] : [];
    if (raw.length > INTAKE.maxFiles) throw new QuoteError(`Adjunta máximo ${INTAKE.maxFiles} archivos`);
    const attached = raw.map((f) => checkFile(String(f?.name ?? ''), Buffer.from(String(f?.base64 ?? ''), 'base64')));
    if (attached.reduce((n, f) => n + f.data.length, 0) > INTAKE.maxBytes) throw new QuoteError('Los archivos superan 4 MB en total');
    if (!attached.length && !data.lines.length && !data.notes) throw new QuoteError('Escribe los productos, adjunta un archivo o describe lo que necesitas');
    if (!(await store.config()).publicRequests) return json(403, { error: 'Por ahora no estamos recibiendo solicitudes por este medio' });

    const repeated = await store.receivedNumber(data.id); // reintento por mala conexión
    if (repeated) return json(200, { number: repeated });
    await store.countIntake(today, createHash('sha256').update(`${today}|${ip}`).digest('hex').slice(0, 16));
    await Promise.all(attached.map((f, i) => files.put(`${data.id}/${i}`, f.data)));
    const number = await store.receive(data, attached.map((f) => ({ name: f.name, type: f.type, size: f.data.length })));
    return json(200, { number });
  } catch (e) {
    if (e instanceof QuoteError) return json(400, { error: e.message });
    console.error(e);
    return json(500, { error: 'No pudimos recibir la solicitud. Intenta de nuevo en unos minutos' });
  }
}
