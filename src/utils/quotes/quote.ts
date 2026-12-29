import type {
  CatalogItem, FollowupDue, Match, Quote, QuoteConfig, QuoteLine, QuoteStatus, QuoteSummary, QuoteUser, QuoteView, RequestLine,
} from '../../interfaces/Quote';
import { differences, matchLine } from './normalizer';
import { QuoteError } from './error';
import { ISSUE_TEXT, issues, totals, type Issue } from './pricing';

/**
 * Reglas de una cotización, sin base de datos ni pantalla. Cada función recibe la
 * cotización y devuelve una nueva, o lanza QuoteError con un mensaje para la persona.
 */
export { QuoteError };

export const DAY = 86_400_000;
export const STATUS_TEXT: Record<QuoteStatus, string> = {
  borrador: 'Borrador', por_aprobar: 'Por aprobar', aprobada: 'Aprobada', enviada: 'Enviada',
  negociacion: 'En negociación', ganada: 'Ganada', perdida: 'Perdida',
};
export const TYPE_TEXT = { obra: 'Obra (AIU + IVA)', diseno: 'Diseño (solo IVA)', suministro: 'Suministro (solo IVA)' } as const;
export const NEXT: Record<QuoteStatus, QuoteStatus[]> = {
  borrador: ['por_aprobar'],
  por_aprobar: ['aprobada', 'borrador'],
  aprobada: ['enviada'],
  enviada: ['negociacion', 'ganada', 'perdida'],
  negociacion: ['ganada', 'perdida'],
  ganada: [],
  perdida: [],
};
const NEEDS_PRICE: Issue[] = ['sin_match', 'sin_precio', 'precio_vencido'];

export const bogotaDate = (at: number): string => new Date(at).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
// PENDIENTE: formato de consecutivo supuesto; ajustarlo al que use la empresa.
export const quoteNumber = (year: number, n: number): string => `FF-${year}-${String(n).padStart(4, '0')}`;
export const isDraft = (q: Pick<Quote, 'status'>): boolean => q.status === 'borrador' || q.status === 'por_aprobar';

export function newLine(l: RequestLine, id: string, catalog: CatalogItem[]): QuoteLine {
  const description = String(l.description ?? '').trim();
  if (!description) throw new QuoteError('Hay un ítem sin descripción');
  const quantity = Number.isFinite(l.quantity) && l.quantity > 0 ? l.quantity : 0;
  const m = matchLine({ description, quantity, unit: String(l.unit ?? '').trim() }, catalog);
  return { ...m.line, id, status: m.status, score: m.score, itemCode: m.item?.code ?? null, item: null, priceRequest: null };
}

export function matchOf(l: QuoteLine, catalog: CatalogItem[]): Match {
  return {
    line: { description: l.description, quantity: l.quantity, unit: l.unit }, status: l.status, score: l.score, candidates: [],
    item: l.item ?? catalog.find((i) => i.code === l.itemCode) ?? null,
  };
}

const matches = (q: Quote, catalog: CatalogItem[]): Match[] => q.lines.map((l) => matchOf(l, catalog));

function draft(q: Quote): void {
  if (q.status !== 'borrador') throw new QuoteError('Esta cotización ya no es un borrador. Si está aprobada, crea una nueva versión para cambiarla');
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

export function setQuantity(q: Quote, lineId: string, quantity: number, unit: string): Quote {
  if (!(Number.isFinite(quantity) && quantity > 0 && quantity < 1e11)) throw new QuoteError('La cantidad debe ser mayor que 0');
  return changeLine(q, lineId, (l) => ({ ...l, quantity, unit: String(unit ?? '').trim() }));
}

export const confirmItem = (q: Quote, lineId: string, code: string): Quote =>
  changeLine(q, lineId, (l) => ({ ...l, itemCode: code, status: 'confirmado' }));

export function setTerms(q: Quote, t: { discount: number; paymentTerms: string; requestedBy: Quote['requestedBy'] }): Quote {
  draft(q);
  if (!(t.discount >= 0 && t.discount < 1)) throw new QuoteError('El descuento debe estar entre 0 y 100');
  return next(q, { discount: t.discount, paymentTerms: String(t.paymentTerms ?? '').trim(), requestedBy: t.requestedBy });
}

export const canApprove = (q: Pick<Quote, 'requestedBy' | 'discount'>, user: QuoteUser): boolean =>
  user.isAdmin || (user.key === q.requestedBy.key && !q.discount);

export function changeStatus(
  q: Quote, status: QuoteStatus, ctx: { user: QuoteUser; now: number; note?: string; config: QuoteConfig; catalog: CatalogItem[] },
): Quote {
  const { user, now, config, catalog } = ctx;
  const note = String(ctx.note ?? '').trim();
  if (!NEXT[q.status].includes(status)) throw new QuoteError(`Una cotización en estado "${STATUS_TEXT[q.status]}" no puede pasar a "${STATUS_TEXT[status] ?? status}"`);
  const history = [...q.history, { status, by: user.name, at: now, ...(note ? { note } : {}) }];
  switch (status) {
    case 'por_aprobar': {
      if (!config.confirmed) throw new QuoteError('Primero Gerencia debe confirmar el AIU y el IVA en Parámetros');
      const all = matches(q, catalog);
      const open = all.filter((m) => issues(m, new Date(now), config).length).length;
      if (open) throw new QuoteError(`Faltan ${open} ítem(s) por resolver`);
      // Se congela aquí para que se apruebe exactamente lo que se revisó.
      return next(q, { status, history, config, reviewNote: null, lines: q.lines.map((l, i) => ({ ...l, item: all[i]!.item })) });
    }
    case 'borrador':
      if (!note) throw new QuoteError('Escribe qué se debe ajustar');
      return next(q, { status, history, config: null, reviewNote: `${user.name}: ${note}`, lines: q.lines.map((l) => ({ ...l, item: null })) });
    case 'aprobada':
      if (!canApprove(q, user)) {
        throw new QuoteError(user.key === q.requestedBy.key ? 'Tiene descuento: la debe aprobar Gerencia' : `La debe aprobar ${q.requestedBy.name}, que la solicitó, o Gerencia`);
      }
      return next(q, { status, history, approvedBy: user.name, approvedAt: now });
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
    ...q, id, version, rev: 1, status: 'borrador', createdBy: { key: user.key, name: user.name }, createdAt: now,
    approvedAt: null, approvedBy: null, sentAt: null, reviewNote: null, lostReason: null, config: null, taskKey: null, followups: [],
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
    businessLine: q.businessLine, requestedBy: q.requestedBy, createdAt: q.createdAt, sentAt: q.sentAt, approvedBy: q.approvedBy, lostReason: q.lostReason,
    contact: q.contact ?? null, email: q.email ?? null, phone: q.phone ?? null,
    total: totals(q, matches(q, catalog), q.config ?? config).total, lastFollowup: q.followups.at(-1) ?? null,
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
        issues: found.map((code) => ({ code, text: ISSUE_TEXT[code] })),
        differences: [...diff.conflicts, ...diff.notes],
      };
    }),
  };
}
