import type {
  CatalogItem, FollowupDue, Match, Quote, QuoteConfig, QuoteLine, QuoteStatus, QuoteSummary, QuoteUser, QuoteView, RequestLine,
} from '../../interfaces/Quote';
import { differences, matchLine, parse } from './normalizer';
import { QuoteError } from './error';
import { addsIva, ISSUE_TEXT, issues, totals, type Issue } from './pricing';

/**
 * Reglas de una cotización, sin base de datos ni pantalla. Cada función recibe la
 * cotización y devuelve una nueva, o lanza QuoteError con un mensaje para la persona.
 */
export { QuoteError };

export const DAY = 86_400_000;
export const STATUS_TEXT: Record<QuoteStatus, string> = {
  borrador: 'Borrador', por_aprobar: 'Por aprobar', aprobada: 'Aprobada', enviada: 'Enviada',
  negociacion: 'En negociación', ganada: 'Ganada', perdida: 'Perdida', descartada: 'Eliminada',
};
export const TYPE_TEXT = { obra: 'Obra o cantidades (AIU + IVA)', diseno: 'Diseño (solo IVA)', mantenimiento: 'Mantenimiento (solo IVA)', suministro: 'Suministro (solo IVA)' } as const;
export const NEXT: Record<QuoteStatus, QuoteStatus[]> = {
  borrador: ['por_aprobar', 'descartada'],
  por_aprobar: ['aprobada', 'borrador'],
  aprobada: ['enviada'],
  enviada: ['negociacion', 'ganada', 'perdida'],
  negociacion: ['ganada', 'perdida'],
  ganada: [],
  perdida: [],
  descartada: [],
};
const NEEDS_PRICE: Issue[] = ['sin_match', 'sin_precio', 'precio_vencido'];

export const bogotaDate = (at: number): string => new Date(at).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
/** Como numera la empresa: 1234/31-12-2026 y, en su primer cambio, 1234-1/31-12-2026. */
export const quoteNumber = (n: number, version: number, at: number): string =>
  `${n}${version > 1 ? `-${version - 1}` : ''}/${bogotaDate(at).split('-').reverse().join('-')}`;

/** Ítems agrupados por capítulo, en el orden en que aparecen. */
export function byChapter<T extends { chapter?: string }>(lines: T[]): { chapter: string; lines: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const l of lines) groups.set(l.chapter ?? '', [...(groups.get(l.chapter ?? '') ?? []), l]);
  return [...groups].map(([chapter, all]) => ({ chapter, lines: all }));
}

/** Diámetro de un producto como se escribe en la plantilla: 2.1/2" x 1". */
export function diameter(description: string): string {
  const FRACTIONS: Record<string, string> = { '0.125': '1/8', '0.25': '1/4', '0.375': '3/8', '0.5': '1/2', '0.625': '5/8', '0.75': '3/4' };
  return (parse(description).attrs.get('diámetro') ?? '').split(' x ').filter(Boolean).sort((a, b) => Number(b) - Number(a)).map((d) => {
    const whole = Math.trunc(Number(d));
    const fraction = FRACTIONS[String(Number(d) - whole)];
    return `${fraction ? [whole || '', fraction].filter(Boolean).join(' ') : d}"`;
  }).join(' x ');
}

/** Qué ítems llevan IVA incluido. En obra no se distingue: el IVA va sobre la utilidad. */
export function ivaIncluded(type: Quote['type'], items: (CatalogItem | null)[]): 'todos' | 'algunos' | 'ninguno' {
  const n = type === 'obra' ? 0 : items.filter((i) => !addsIva(i)).length;
  return n === 0 ? 'ninguno' : n === items.length ? 'todos' : 'algunos';
}
export const IVA_NOTE = { todos: ['Los precios incluyen IVA.'], algunos: ['Los precios marcados con (*) incluyen IVA.'], ninguno: [] as string[] };

/** Máximo de caracteres de las notas de una cotización. */
export const MAX_NOTES = 2000;

/** Líneas de las notas propias de la cotización, iguales en el PDF y el Excel. */
export const ownNotes = (q: Pick<Quote, 'notes'>): string[] => (q.notes ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

/** Notas generales, validez, forma de pago y cuenta, iguales en el PDF y el Excel. */
export function closingNotes(q: Pick<Quote, 'type' | 'route' | 'paymentTerms'>, config: QuoteConfig): string[] {
  return [
    ...(q.route === 'B' ? ['Cotizado sobre el cuadro de cantidades del cliente, sin validación de diseño por parte de Fast Fire.'] : []),
    ...config.notes[q.type].split('\n'),
    `Validez de la oferta: ${config.validityDays} días.`,
    `Forma de pago: ${(q.paymentTerms || config.paymentTerms[q.type]).replace(/\.$/, '')}.`,
    ...config.company.bank.split('\n'),
  ].map((l) => l.trim()).filter(Boolean);
}
export const isDraft = (q: Pick<Quote, 'status'>): boolean => ['borrador', 'por_aprobar', 'descartada'].includes(q.status);

export function newLine(l: RequestLine, id: string, catalog: CatalogItem[]): QuoteLine {
  const description = String(l.description ?? '').trim();
  if (!description) throw new QuoteError('Hay un ítem sin descripción');
  const quantity = Number.isFinite(l.quantity) && l.quantity > 0 ? l.quantity : 0;
  const m = matchLine({ description, quantity, unit: String(l.unit ?? '').trim() }, catalog);
  return { ...m.line, chapter: String(l.chapter ?? '').trim(), id, status: m.status, score: m.score, itemCode: m.item?.code ?? null, item: null, priceRequest: null };
}

export function matchOf(l: QuoteLine, catalog: CatalogItem[]): Match {
  return {
    line: { description: l.description, quantity: l.quantity, unit: l.unit, chapter: l.chapter ?? '' }, status: l.status, score: l.score, candidates: [],
    item: l.item ?? catalog.find((i) => i.code === l.itemCode) ?? null,
  };
}

const matches = (q: Quote, catalog: CatalogItem[]): Match[] => q.lines.map((l) => matchOf(l, catalog));

function draft(q: Quote): void {
  if (q.status !== 'borrador') throw new QuoteError('Esta cotización ya no es un borrador. Si está aprobada, usa "Crear versión corregida" para cambiarla');
}

const next = (q: Quote, change: Partial<Quote>): Quote => ({ ...q, ...change, rev: q.rev + 1 });

const changeLine = (q: Quote, lineId: string, fn: (l: QuoteLine) => QuoteLine): Quote => {
  draft(q);
  if (!q.lines.some((l) => l.id === lineId)) throw new QuoteError('Ese ítem no existe');
  return next(q, { lines: q.lines.map((l) => (l.id === lineId ? fn(l) : l)) });
};

export const addLine = (q: Quote, line: QuoteLine): Quote => { draft(q); return next(q, { lines: [...q.lines, line] }); };

export function removeLine(q: Quote, lineId: string): Quote {
  draft(q);
  if (q.lines.length === 1) throw new QuoteError('La cotización debe tener al menos un ítem');
  return next(q, { lines: q.lines.filter((l) => l.id !== lineId) });
}

export function setQuantity(q: Quote, lineId: string, quantity: number, unit: string, chapter?: string): Quote {
  if (!(Number.isFinite(quantity) && quantity > 0 && quantity < 1e11)) throw new QuoteError('La cantidad debe ser mayor que 0');
  return changeLine(q, lineId, (l) => ({ ...l, quantity, unit: String(unit ?? '').trim(), chapter: chapter === undefined ? l.chapter : String(chapter).trim() }));
}

export const confirmItem = (q: Quote, lineId: string, code: string): Quote =>
  changeLine(q, lineId, (l) => ({ ...l, itemCode: code, status: 'confirmado' }));

export function setTerms(q: Quote, t: { discount: number; paymentTerms: string; project: string; city: string; scope: string; notes?: string; requestedBy: Quote['requestedBy'] }): Quote {
  draft(q);
  if (!(t.discount >= 0 && t.discount < 1)) throw new QuoteError('El descuento debe estar entre 0 y 100');
  // Una pestaña abierta con la versión anterior no manda las notas: se conservan.
  const notes = String(t.notes ?? q.notes ?? '').trim();
  if (notes.length > MAX_NOTES) throw new QuoteError(`Las notas pueden tener hasta ${MAX_NOTES} caracteres`);
  return next(q, { notes, discount: t.discount, paymentTerms: String(t.paymentTerms ?? '').trim(), project: String(t.project ?? '').trim(), city: String(t.city ?? '').trim(), scope: String(t.scope ?? '').trim(), requestedBy: t.requestedBy });
}

type Approval = Pick<Quote, 'requestedBy' | 'submittedBy' | 'discount'>;

/** Quien pide la aprobación no aprueba lo suyo. Un administrador sí: no tiene a quién pedírsela. */
export const canApprove = (q: Approval, user: QuoteUser): boolean =>
  user.isAdmin || (user.key === q.requestedBy.key && user.key !== q.submittedBy?.key && !q.discount);

/** Quién puede aprobarla, para decirlo en pantalla y en los errores. */
export const approverText = (q: Approval): string =>
  q.discount ? 'un administrador, porque tiene descuento'
    : q.submittedBy?.key === q.requestedBy.key ? `un administrador, porque ${q.requestedBy.name} la solicitó y también pidió la aprobación`
      : `${q.requestedBy.name}, que la solicitó, o un administrador`;

/** Pasos que se le ofrecen a la persona. Un administrador aprueba el borrador directamente. */
export const nextFor = (q: Pick<Quote, 'status'>, user: QuoteUser): QuoteStatus[] =>
  q.status === 'borrador' && user.isAdmin ? ['aprobada', 'descartada'] : NEXT[q.status];

export function changeStatus(
  q: Quote, status: QuoteStatus, ctx: { user: QuoteUser; now: number; note?: string; config: QuoteConfig; catalog: CatalogItem[] },
): Quote {
  const { user, now, config, catalog } = ctx;
  const note = String(ctx.note ?? '').trim();
  if (!NEXT[q.status].includes(status) && !nextFor(q, user).includes(status)) throw new QuoteError(`Una cotización en estado "${STATUS_TEXT[q.status]}" no puede pasar a "${STATUS_TEXT[status] ?? status}"`);
  const history = [...q.history, { status, by: user.name, at: now, ...(note ? { note } : {}) }];
  /** Se congela aquí para que se apruebe exactamente lo que se revisó. */
  const freeze = (): Partial<Quote> => {
    if (!config.confirmed) throw new QuoteError('Primero Gerencia debe confirmar el AIU y el IVA en Parámetros');
    const all = matches(q, catalog);
    const open = all.filter((m) => issues(m, new Date(now), config).length).length;
    if (open) throw new QuoteError(`Faltan ${open} ítem(s) por resolver`);
    return { config, reviewNote: null, submittedBy: { key: user.key, name: user.name }, lines: q.lines.map((l, i) => ({ ...l, item: all[i]!.item })) };
  };
  switch (status) {
    case 'por_aprobar':
      return next(q, { ...freeze(), status, history });
    case 'borrador':
      if (!note) throw new QuoteError('Escribe qué se debe ajustar');
      return next(q, { status, history, config: null, submittedBy: null, reviewNote: `${user.name}: ${note}`, lines: q.lines.map((l) => ({ ...l, item: null })) });
    case 'aprobada':
      if (!canApprove(q, user)) throw new QuoteError(`La debe aprobar ${approverText(q)}`);
      return next(q, { ...(q.status === 'borrador' ? freeze() : {}), status, history, approvedBy: user.name, approvedAt: now });
    case 'enviada':
      return next(q, { status, history, sentAt: now });
    case 'perdida':
      if (!note) throw new QuoteError('Escribe por qué se perdió');
      return next(q, { status, history, lostReason: note });
    default:
      return next(q, { status, history });
  }
}

/** Copia como borrador, con los precios de hoy. */
export function newVersion(q: Quote, id: string, version: number, user: QuoteUser, now: number): Quote {
  if (isDraft(q)) throw new QuoteError('Esta versión aún no se ha aprobado: puedes cambiarla directamente');
  return {
    ...q, id, version, number: quoteNumber(q.consecutive, version, now), rev: 1, status: 'borrador', createdBy: { key: user.key, name: user.name }, createdAt: now,
    submittedBy: null, approvedAt: null, approvedBy: null, sentAt: null, reviewNote: null, lostReason: null, config: null, taskKey: null, followups: [],
    history: [{ status: 'borrador', by: user.name, at: now }], lines: q.lines.map((l) => ({ ...l, item: null, priceRequest: null })),
  };
}

export function addFollowup(q: Quote, user: QuoteUser, note: string, now: number): Quote {
  const text = String(note ?? '').trim();
  if (!text) throw new QuoteError('Escribe el resultado del contacto');
  if (q.status !== 'enviada' && q.status !== 'negociacion') throw new QuoteError('Solo se hace seguimiento a cotizaciones enviadas');
  return next(q, { followups: [...q.followups, { note: text, by: user.name, at: now }] });
}

/** A las 24 horas del envío y luego cada 2 días. */
export function followupDue(s: QuoteSummary, now: number): FollowupDue {
  const due = s.lastFollowup ? s.lastFollowup.at + 2 * DAY : (s.sentAt ?? now) + DAY;
  return { ...s, due, overdue: due <= now };
}

/** Ítems que no se pueden cotizar todavía por falta de un precio vigente. */
export function missingPrices(q: Quote, catalog: CatalogItem[], config: QuoteConfig, now: number) {
  if (q.status !== 'borrador') return [];
  return q.lines.flatMap((l) => {
    const m = matchOf(l, catalog);
    if (!issues(m, new Date(now), config).some((i) => NEEDS_PRICE.includes(i))) return [];
    return [{
      quoteId: q.id, number: q.number, customer: q.customer, lineId: l.id, ...m.line, item: m.item,
      supplier: l.priceRequest?.supplier ?? m.item?.supplier ?? '', requestedAt: l.priceRequest?.at ?? null,
    }];
  });
}

export const markPriceRequest = (q: Quote, lineIds: string[], supplier: string, now: number): Quote => {
  draft(q);
  return next(q, { lines: q.lines.map((l) => (lineIds.includes(l.id) ? { ...l, priceRequest: { supplier, at: now } } : l)) });
};

export function summaryOf(q: Quote, catalog: CatalogItem[], config: QuoteConfig): QuoteSummary {
  return {
    id: q.id, rev: q.rev, number: q.number, version: q.version, status: q.status, customer: q.customer, type: q.type, route: q.route,
    businessLine: q.businessLine, requestedBy: q.requestedBy, submittedBy: q.submittedBy, discount: q.discount, createdAt: q.createdAt, sentAt: q.sentAt, approvedBy: q.approvedBy, lostReason: q.lostReason,
    contact: q.contact ?? null, email: q.email ?? null, phone: q.phone ?? null,
    total: totals(q, matches(q, catalog), q.config ?? config).total, lastFollowup: q.followups.at(-1) ?? null,
    discarded: q.status === 'descartada' ? { by: q.history.at(-1)!.by, at: q.history.at(-1)!.at } : null,
  };
}

export function viewOf(q: Quote, catalog: CatalogItem[], current: QuoteConfig, now: number): QuoteView {
  const config = q.config ?? current;
  const all = matches(q, catalog);
  return {
    ...q, config, totals: totals(q, all, config),
    lines: all.map((m, i) => {
      const found = q.status === 'borrador' ? issues(m, new Date(now), config) : [];
      const review = found.includes('revisar') || found.includes('sin_match');
      const diff = m.item && found.includes('revisar') ? differences(m.line.description, m.item) : { conflicts: [], notes: [] };
      return {
        id: q.lines[i]!.id, ...m.line, status: m.status, item: m.item,
        candidates: review ? matchLine(m.line, catalog).candidates.map((c) => c.item) : [],
        issues: found.map((code) => ({ code, text: code === 'sin_match' && m.candidates.length ? 'No lo reconocí con seguridad. Elige uno de los parecidos, búscalo o créalo' : ISSUE_TEXT[code] })),
        differences: [...diff.conflicts, ...diff.notes],
      };
    }),
  };
}
