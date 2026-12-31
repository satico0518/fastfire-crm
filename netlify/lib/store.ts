import { createHash, randomUUID } from 'node:crypto';
import type { Task } from '../../src/interfaces/Task';
import type { User } from '../../src/interfaces/User';
import type { CatalogItem, IntakeFileInfo, PublicRequest, Quote, QuoteConfig, QuoteLine, QuotePerson, QuoteRequest, QuoteSummary, QuoteType, QuoteUser, RequestLine } from '../../src/interfaces/Quote';
import { INTAKE, type IntakeData } from '../../src/utils/quotes/intake';
import { learn } from '../../src/utils/quotes/normalizer';
import { CONFIG } from '../../src/utils/quotes/pricing';
import { bogotaDate, confirmItem, newLine, newVersion, QuoteError, quoteNumber, summaryOf, TYPE_TEXT } from '../../src/utils/quotes/quote';
import { temporaryCode } from './catalog';
import type { Db } from './db';

/** Rutas en Realtime Database. Solo las toca el servidor: el navegador pasa por la función. */
const P = { config: 'quoteConfig', catalog: 'quoteCatalog', prices: 'quotePrices', quotes: 'quotes', index: 'quoteIndex', counters: 'quoteCounters', requests: 'quoteRequests', inbox: 'quoteInbox', intake: 'quoteIntake' };

// Un código puede tener caracteres que Firebase no acepta en una ruta (. # $ [ ] /).
const itemKey = (code: string): string => createHash('sha256').update(code).digest('hex').slice(0, 24);
const list = <T>(v: unknown): T[] => (v ? Object.values(v as Record<string, T>) : []).filter((x) => x !== null && x !== undefined);
/** Firebase rechaza undefined y no guarda null ni listas vacías. */
const clean = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const readItem = (v: unknown): CatalogItem => {
  const i = v as CatalogItem;
  return { ...i, unit: i.unit ?? '', price: i.price ?? null, synonyms: list<string>(i.synonyms) };
};
/** Completa cada grupo, para que un parámetro nuevo tenga valor en configuraciones ya guardadas. */
const readConfig = (v: unknown): QuoteConfig => {
  const c = (v ?? {}) as Partial<QuoteConfig>;
  return { ...CONFIG, ...c, paymentTerms: { ...CONFIG.paymentTerms, ...c.paymentTerms }, scope: { ...CONFIG.scope, ...c.scope }, notes: { ...CONFIG.notes, ...c.notes }, company: { ...CONFIG.company, ...c.company } };
};
function readQuote(v: unknown): Quote {
  const q = v as Quote;
  return {
    ...q, discount: q.discount ?? 0, submittedBy: q.submittedBy ?? null, approvedBy: q.approvedBy ?? null, approvedAt: q.approvedAt ?? null, sentAt: q.sentAt ?? null,
    reviewNote: q.reviewNote ?? null, source: q.source ?? null, lostReason: q.lostReason ?? null, taskKey: q.taskKey ?? null, doubts: list<string>(q.doubts),
    config: q.config ? readConfig(q.config) : null, followups: list(q.followups), history: list(q.history),
    lines: list<QuoteLine>(q.lines).map((l) => ({
      ...l, unit: l.unit ?? '', itemCode: l.itemCode ?? null, item: l.item ? readItem(l.item) : null, priceRequest: l.priceRequest ?? null,
    })),
  };
}
const readSummary = (v: unknown): QuoteSummary => {
  const s = v as QuoteSummary;
  return {
    ...s, discount: s.discount ?? 0, submittedBy: s.submittedBy ?? null, sentAt: s.sentAt ?? null, approvedBy: s.approvedBy ?? null, lostReason: s.lostReason ?? null, lastFollowup: s.lastFollowup ?? null,
    contact: s.contact ?? null, email: s.email ?? null, phone: s.phone ?? null, total: s.total ?? 0, discarded: s.discarded ?? null,
  };
};

const fullName = (u: User): string => [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email;
const isQuoter = (u: User): boolean => u.isActive && list<string>(u.permissions).some((p) => p === 'QUOTES' || p === 'ADMIN');

const taskName = (q: Quote): string => `Cotización ${q.number} · ${q.customer}`;
const withChange = (t: Task, user: QuoteUser, at: number, field: 'name' | 'status', oldValue: string, newValue: string): Task['history'] =>
  [{ action: 'UPDATED' as const, modifierUserId: user.key, modifiedDate: at, changes: [{ field, oldValue, newValue }] }, ...list<Task['history'][number]>(t.history)].slice(0, 20);
const readRequest = (v: unknown): PublicRequest => {
  const r = v as PublicRequest;
  return {
    ...r, taxId: r.taxId ?? '', neededBy: r.neededBy ?? '', notes: r.notes ?? '', taskKey: r.taskKey ?? null, closedBy: r.closedBy ?? null,
    lines: list<RequestLine>(r.lines).map((l) => ({ ...l, unit: l.unit ?? '' })), files: list(r.files),
  };
};

export class AiLimitError extends QuoteError {
  constructor(limit: number) {
    super(`Se alcanzó el tope de ${limit} lecturas con IA de este mes. Sube un Excel o pega un ítem por línea; un administrador puede cambiar el tope en Parámetros`);
  }
}

export class Store {
  constructor(private db: Db, private now: () => number = Date.now) {}

  // ---- Usuarios del CRM ----

  private async crmUsers(): Promise<User[]> {
    return Object.entries((await this.db.get('users') ?? {}) as Record<string, User>).map(([key, u]) => ({ ...u, key: u.key ?? key }));
  }

  /** Usuario activo del CRM con permiso de cotizaciones, o null. */
  async userFor(uid: string): Promise<QuoteUser | null> {
    const u = (await this.crmUsers()).find((x) => x.id === uid);
    return u && isQuoter(u) ? { key: u.key!, name: fullName(u), isAdmin: list<string>(u.permissions).includes('ADMIN') } : null;
  }

  async people(): Promise<QuotePerson[]> {
    return (await this.crmUsers()).filter(isQuoter).map((u) => ({ key: u.key!, name: fullName(u) })).sort((a, b) => a.name.localeCompare(b.name));
  }

  async person(key: string): Promise<QuotePerson> {
    const p = (await this.people()).find((u) => u.key === key);
    if (!p) throw new QuoteError('Elige quién solicita la cotización');
    return p;
  }

  // ---- Parámetros ----

  async config(): Promise<QuoteConfig> { return readConfig(await this.db.get(P.config)); }

  private year(): number { return Number(bogotaDate(this.now()).slice(0, 4)); }

  async saveConfig(c: QuoteConfig): Promise<void> {
    const rates = [c.iva, c.aiu?.administracion, c.aiu?.imprevistos, c.aiu?.utilidad];
    if (rates.some((x) => typeof x !== 'number' || !(x >= 0 && x <= 1))) throw new QuoteError('Los porcentajes deben estar entre 0 y 100');
    if (![c.maxPriceAgeDays, c.validityDays].every((x) => Number.isInteger(x) && x > 0)) throw new QuoteError('Los días deben ser números enteros mayores que 0');
    if (!Number.isInteger(c.aiMonthlyLimit) || c.aiMonthlyLimit < 0 || c.aiMonthlyLimit > 5000) throw new QuoteError('El tope de lecturas con IA debe ser un número entero entre 0 y 5000');
    const last = Number(c.lastConsecutive ?? 0);
    if (!Number.isInteger(last) || last < 0) throw new QuoteError('El último consecutivo debe ser un número entero');
    const text = (v: unknown) => String(v ?? '').trim();
    const perType = (v: unknown) => Object.fromEntries(Object.keys(TYPE_TEXT).map((t) => [t, text((v as Record<string, unknown> | undefined)?.[t])])) as Record<QuoteType, string>;
    const { margin } = await this.config();
    await this.db.update({ [P.config]: {
      iva: c.iva, aiu: { administracion: c.aiu.administracion, imprevistos: c.aiu.imprevistos, utilidad: c.aiu.utilidad },
      maxPriceAgeDays: c.maxPriceAgeDays, validityDays: c.validityDays, paymentTerms: perType(c.paymentTerms), scope: perType(c.scope), notes: perType(c.notes), margin,
      company: { header: text(c.company?.header), footer: text(c.company?.footer), bank: text(c.company?.bank), signer: text(c.company?.signer), signerRole: text(c.company?.signerRole) }, confirmed: c.confirmed === true,
      directorEmail: text(c.directorEmail), lastConsecutive: last,
      taskWorkgroupKey: text(c.taskWorkgroupKey), taskOwnerKey: text(c.taskOwnerKey), aiMonthlyLimit: c.aiMonthlyLimit, publicRequests: c.publicRequests === true, publicSuggestions: c.publicSuggestions === true,
    } satisfies QuoteConfig });
  }

  // ---- Tope de IA ----

  private aiPath(): string { return `${P.counters}/ai/${bogotaDate(this.now()).slice(0, 7)}`; }

  async aiUsed(): Promise<number> { return Number((await this.db.get(this.aiPath())) ?? 0); }

  /** Descuenta una lectura del mes. En transacción, para que dos personas a la vez no pasen el tope. */
  async reserveAi(): Promise<void> {
    const { aiMonthlyLimit } = await this.config();
    let allowed = false;
    await this.db.transaction(this.aiPath(), (n) => {
      allowed = Number(n ?? 0) < aiMonthlyLimit;
      return allowed ? Number(n ?? 0) + 1 : undefined;
    });
    if (!allowed) throw new AiLimitError(aiMonthlyLimit);
  }

  // ---- Solicitudes del formulario público ----

  /** Topes diarios, en un solo dato que se reinicia cada día. */
  async countIntake(today: string, ipHash: string): Promise<void> {
    let allowed = false;
    await this.db.transaction(P.intake, (current) => {
      const c = current as { date: string; total: number; ips?: Record<string, number> } | null;
      const day = c?.date === today ? c : { date: today, total: 0, ips: {} };
      const mine = day.ips?.[ipHash] ?? 0;
      allowed = day.total < INTAKE.perDay && mine < INTAKE.perIpPerDay;
      return allowed ? { date: today, total: day.total + 1, ips: { ...day.ips, [ipHash]: mine + 1 } } : undefined;
    });
    if (!allowed) throw new QuoteError('Hoy recibimos demasiadas solicitudes por este medio. Intenta mañana o escríbenos por correo');
  }

  /** Radicado de una solicitud ya recibida, para no duplicarla en un reintento. */
  async receivedNumber(id: string): Promise<string | null> {
    return ((await this.db.get(`${P.requests}/${id}/number`)) as string | null) ?? null;
  }

  async receive({ id, ...data }: IntakeData, files: IntakeFileInfo[]): Promise<string> {
    const config = await this.config();
    const year = this.year();
    const n = Number(await this.db.transaction(`${P.counters}/requests/${year}`, (x) => Number(x ?? 0) + 1));
    const number = `SOL-${year}-${String(n).padStart(4, '0')}`;
    const task = this.newTask(`Solicitud ${number} · ${data.customer}`, 'Llegó por el formulario público. Se atiende en Cotizaciones, pestaña Solicitudes.', config, config.taskOwnerKey);
    const r: PublicRequest = { ...data, id, number, status: 'nueva', createdAt: this.now(), consentAt: this.now(), files, taskKey: task?.key ?? null, closedBy: null };
    await this.db.update({ [`${P.requests}/${id}`]: clean(r), [`${P.inbox}/${id}`]: true, ...(task ? { [`tasks/${task.key}`]: clean(task) } : {}) });
    return number;
  }

  async request(id: string): Promise<PublicRequest> {
    const r = /^[0-9a-f-]{36}$/.test(id) ? await this.db.get(`${P.requests}/${id}`) : null;
    if (!r) throw new QuoteError('No encontré esa solicitud');
    return readRequest(r);
  }

  /** Solo las que faltan por atender, para no descargar todo el historial. */
  async inbox(): Promise<PublicRequest[]> {
    const ids = Object.keys((await this.db.get(P.inbox) ?? {}) as object);
    return (await Promise.all(ids.map((id) => this.request(id)))).filter((r) => r.status === 'nueva').sort((a, b) => a.createdAt - b.createdAt);
  }

  async closeRequest(id: string, status: 'cotizada' | 'descartada', user: QuoteUser): Promise<PublicRequest> {
    await this.request(id);
    let closed = false;
    const saved = await this.db.transaction(`${P.requests}/${id}`, (current) => {
      const r = current as PublicRequest | null;
      closed = r?.status === 'nueva';
      return closed ? { ...r, status, closedBy: user.name } : r ? undefined : null;
    });
    if (!closed) throw new QuoteError('Otra persona ya atendió esa solicitud');
    await this.db.update({ [`${P.inbox}/${id}`]: null });
    const r = readRequest(saved);
    if (status === 'descartada') await this.closeTask(r, user);
    return r;
  }

  /**
   * Al eliminar un borrador no se pierde la solicitud de la que salió: vuelve a la pestaña Solicitudes con su tarea.
   * Si no venía de una, o era una versión nueva, se cierra la tarea que se creó para él.
   */
  async release(q: Quote, user: QuoteUser): Promise<{ request: string | null }> {
    if (!q.source || q.version > 1) {
      await this.closeTask(q, user);
      return { request: null };
    }
    const saved = await this.db.transaction(`${P.requests}/${q.source.id}`, (current) => {
      const r = current as PublicRequest | null;
      return r && clean({ ...r, status: 'nueva', closedBy: null, taskKey: q.taskKey });
    });
    if (!saved) return { request: null };
    await this.db.update({ [`${P.inbox}/${q.source.id}`]: true });
    if (q.taskKey) await this.renameTask(q.taskKey, `Solicitud ${q.source.number} · ${readRequest(saved).customer}`, user);
    return { request: q.source.number };
  }

  // ---- Catálogo ----

  async catalog(): Promise<CatalogItem[]> {
    return list(await this.db.get(P.catalog)).map(readItem).sort((a, b) => a.code.localeCompare(b.code));
  }

  /** Agrega o actualiza. No borra productos ausentes ni reemplaza un precio por un vacío. */
  async loadCatalog(items: CatalogItem[], margin?: number): Promise<void> {
    const current = new Map((await this.catalog()).map((i) => [i.code, i]));
    const values: Record<string, unknown> = {};
    for (const i of items) {
      const old = current.get(i.code);
      const hasPrice = i.price !== null;
      const k = itemKey(i.code);
      const merged: CatalogItem = {
        ...old, ...i, synonyms: [...new Set([...(old?.synonyms ?? []), ...i.synonyms])],
        ...(!hasPrice && old ? { price: old.price, priceDate: old.priceDate, supplier: old.supplier, ivaIncluded: old.ivaIncluded } : {}),
      };
      values[`${P.catalog}/${k}`] = clean(merged);
      if (hasPrice && (old?.price !== i.price || old.priceDate !== i.priceDate)) {
        values[`${P.prices}/${k}/${this.db.newKey(`${P.prices}/${k}`)}`] = clean({ price: i.price, date: i.priceDate ?? null, supplier: i.supplier ?? null, at: this.now() });
      }
    }
    if (margin !== undefined) values[`${P.config}/margin`] = margin;
    await this.db.update(values);
  }

  async setPrice(code: string, price: number, ivaIncluded: boolean, supplier: string | undefined, user: QuoteUser): Promise<void> {
    if (!Number.isFinite(price) || price < 0.01 || price >= 1e12) throw new QuoteError('El precio debe ser mayor que 0');
    const k = itemKey(code);
    if (!(await this.db.get(`${P.catalog}/${k}`))) throw new QuoteError('Ese producto no está en el catálogo');
    const date = bogotaDate(this.now());
    const from = supplier?.trim();
    await this.db.update({
      [`${P.catalog}/${k}/price`]: price, [`${P.catalog}/${k}/priceDate`]: date, [`${P.catalog}/${k}/ivaIncluded`]: ivaIncluded, ...(from ? { [`${P.catalog}/${k}/supplier`]: from } : {}),
      [`${P.prices}/${k}/${this.db.newKey(`${P.prices}/${k}`)}`]: { price, date, ivaIncluded, supplier: from ?? null, by: user.name, at: this.now() },
    });
  }

  // ---- Cotizaciones ----

  async quote(id: string): Promise<Quote> {
    const v = /^[\w-]+$/.test(id) ? await this.db.get(`${P.quotes}/${id}`) : null;
    if (!v) throw new QuoteError('Esa cotización no existe');
    return readQuote(v);
  }

  async summaries(): Promise<QuoteSummary[]> {
    return list(await this.db.get(P.index)).map(readSummary).sort((a, b) => b.createdAt - a.createdAt);
  }

  /** Aplica una regla sobre el valor más reciente, aunque otra persona esté editando a la vez. */
  async change(id: string, fn: (q: Quote) => Quote): Promise<Quote> {
    await this.quote(id);
    let error: unknown;
    const saved = await this.db.transaction(`${P.quotes}/${id}`, (current) => {
      error = undefined;
      // Firebase llama primero con null si aún no tiene el dato: devolver null lo obliga a consultarlo.
      if (!current) return null;
      try { return clean(fn(readQuote(current))); }
      catch (e) { error = e; return undefined; }
    });
    if (error) throw error;
    const q = readQuote(saved);
    await this.saveSummary(q);
    return q;
  }

  private async saveSummary(q: Quote): Promise<void> {
    const [catalog, config] = await Promise.all([this.catalog(), this.config()]);
    const s = clean(summaryOf(q, catalog, config));
    await this.db.transaction(`${P.index}/${q.id}`, (current) => ((current as QuoteSummary | null)?.rev ?? 0) > q.rev ? undefined : s);
  }

  async create(req: QuoteRequest, requestedBy: string, doubts: string[], user: QuoteUser, requestId?: string): Promise<Quote> {
    const customer = String(req?.customer ?? '').trim();
    if (!customer) throw new QuoteError('Falta el nombre del cliente');
    if (!req.lines?.length) throw new QuoteError('La solicitud no tiene ítems');
    if (!Object.keys(TYPE_TEXT).includes(req.type) || !['A', 'B'].includes(req.route)) throw new QuoteError('Falta el tipo de cotización o la ruta');
    const [requester, catalog, config] = await Promise.all([this.person(requestedBy), this.catalog(), this.config()]);
    const lines = req.lines.map((l) => newLine(l, randomUUID(), catalog));
    // Se reserva al final de las validaciones: dos personas no pueden cotizar la misma solicitud.
    const source = requestId ? await this.closeRequest(requestId, 'cotizada', user) : null;
    const consecutive = Number(await this.db.transaction(`${P.counters}/last`, (n) => Math.max(Number(n ?? 0), config.lastConsecutive) + 1));
    const now = this.now();
    const text = (v: unknown) => String(v ?? '').trim();
    const q: Quote = {
      id: this.db.newKey(P.quotes), rev: 1, number: quoteNumber(consecutive, 1, now), consecutive, version: 1, status: 'borrador',
      customer, contact: text(req.contact), email: text(req.email), phone: text(req.phone), city: text(req.city), project: text(req.project), scope: text(req.scope), type: req.type, route: req.route,
      businessLine: text(req.businessLine) || 'PCI', discount: 0, paymentTerms: '', requestedBy: requester, createdBy: { key: user.key, name: user.name },
      createdAt: now, submittedBy: null, approvedBy: null, approvedAt: null, sentAt: null, reviewNote: null, lostReason: null, taskKey: source?.taskKey ?? null,
      source: source && { id: source.id, number: source.number },
      doubts: (Array.isArray(doubts) ? doubts : []).map(String), lines, config: null, followups: [], history: [{ status: 'borrador', by: user.name, at: now }],
    };
    return this.insert(q, config, user);
  }

  async version(id: string, user: QuoteUser): Promise<Quote> {
    const q = await this.quote(id);
    const now = this.now();
    newVersion(q, '', 0, user, now); // valida antes de gastar un número
    const version = Number(await this.db.transaction(`${P.counters}/versions/${q.consecutive}`, (n) => Math.max(Number(n ?? 1), q.version) + 1));
    return this.insert(newVersion(q, this.db.newKey(P.quotes), version, user, now), await this.config(), user);
  }

  private async insert(q: Quote, config: QuoteConfig, user: QuoteUser): Promise<Quote> {
    const reused = q.taskKey ? await this.renameTask(q.taskKey, taskName(q), user) : false;
    const task = reused ? null : this.newTask(taskName(q), `Solicitó: ${q.requestedBy.name}. Ruta ${q.route}.`, config, user.key);
    const saved: Quote = { ...q, taskKey: reused ? q.taskKey : task?.key ?? null };
    await this.db.update({
      [`${P.quotes}/${q.id}`]: clean(saved), [`${P.index}/${q.id}`]: clean(summaryOf(saved, await this.catalog(), config)),
      ...(task ? { [`tasks/${task.key}`]: clean(task) } : {}),
    });
    return saved;
  }

  // ---- Tarea del CRM (PROC-COM-001, 5.2 y 5.7) ----

  private newTask(name: string, notes: string, config: QuoteConfig, by: string): Task | null {
    if (!config.taskWorkgroupKey) return null;
    const now = this.now();
    return {
      id: randomUUID(), key: this.db.newKey('tasks'), name, status: 'TODO', priority: 'NORMAL', tags: [], createdDate: now, dueDate: '',
      createdByUserKey: by, ownerKeys: config.taskOwnerKey ? [config.taskOwnerKey] : [], workgroupKeys: [config.taskWorkgroupKey],
      notes,
      history: [{ action: 'CREATED', modifierUserId: by, modifiedDate: now, changes: [{ field: 'status', oldValue: null, newValue: 'TODO' }, { field: 'name', oldValue: null, newValue: name }] }],
    };
  }

  /** La tarea de la solicitud sigue como tarea de su cotización. Devuelve false si alguien la borró. */
  private async renameTask(key: string, name: string, user: QuoteUser): Promise<boolean> {
    return Boolean(await this.db.transaction(`tasks/${key}`, (current) => {
      const t = current as Task | null;
      return t && clean({ ...t, name, history: withChange(t, user, this.now(), 'name', t.name, name) });
    }));
  }

  /** Cierra la tarea al enviar. Devuelve false si no había tarea, o si alguien la borró. */
  async closeTask(q: { taskKey: string | null }, user: QuoteUser): Promise<boolean> {
    if (!q.taskKey) return false;
    const saved = await this.db.transaction(`tasks/${q.taskKey}`, (current) => {
      const t = current as Task | null;
      if (!t) return null;
      if (t.status === 'DONE' || t.status === 'DELETED' || t.status === 'ARCHIVED') return undefined;
      return clean({ ...t, status: 'DONE', history: withChange(t, user, this.now(), 'status', t.status, 'DONE') });
    }) as Task | null;
    return saved?.status === 'DONE';
  }

  // ---- Ítems ----

  /** Confirma el producto. Devuelve si quedó aprendido para próximas solicitudes. */
  async confirm(id: string, lineId: string, code: string): Promise<boolean> {
    if (!(await this.db.get(`${P.catalog}/${itemKey(code)}`))) throw new QuoteError('Ese producto no está en el catálogo');
    const q = await this.change(id, (x) => confirmItem(x, lineId, code));
    const { description } = q.lines.find((l) => l.id === lineId)!;
    let learned = false;
    await this.db.transaction(`${P.catalog}/${itemKey(code)}`, (current) => {
      if (!current) return null;
      const item = readItem(current);
      learned = learn(item, description);
      return learned ? clean(item) : undefined;
    });
    return learned;
  }

  /** Producto que no estaba en el listado: queda en el catálogo y confirmado en la cotización. */
  async createProduct(id: string, lineId: string, p: { code?: string; unit: string; description: string; price?: number; ivaIncluded?: boolean; supplier?: string }, user: QuoteUser): Promise<void> {
    const q = await this.quote(id);
    if (q.status !== 'borrador' || !q.lines.some((l) => l.id === lineId)) throw new QuoteError('Ese ítem ya no se puede cambiar');
    const description = String(p.description ?? '').trim();
    const unit = String(p.unit ?? '').trim();
    if (!description || !unit) throw new QuoteError('Escribe la descripción y la unidad del producto');
    if (p.price !== undefined && !(p.price > 0)) throw new QuoteError('El precio debe ser mayor que 0');
    const code = p.code?.trim() || temporaryCode(description);
    if (await this.db.get(`${P.catalog}/${itemKey(code)}`)) throw new QuoteError(`Ya existe un producto con el código ${code}`);
    await this.loadCatalog([{ code, description, unit, price: null, synonyms: [] }]);
    if (p.price !== undefined) await this.setPrice(code, p.price, p.ivaIncluded === true, p.supplier, user);
    await this.confirm(id, lineId, code);
  }

  async line(l: RequestLine): Promise<QuoteLine> { return newLine(l, randomUUID(), await this.catalog()); }
}
