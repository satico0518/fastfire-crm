import type { CatalogItem, Match, QuoteConfig, QuoteRequest, QuoteTotals } from '../../interfaces/Quote';

const INTRO = 'Atendiendo su amable invitación, hacemos entrega de la propuesta técnica y económica.';
const SERVICE_TERMS = '50 % de anticipo y 50 % contra entrega';

// Valores de arranque: los de la empresa se escriben y confirman en la pantalla "Parámetros".
export const CONFIG: QuoteConfig = {
  iva: 0.19,
  aiu: { administracion: 0, imprevistos: 0, utilidad: 0 },
  maxPriceAgeDays: 90,
  validityDays: 30,
  paymentTerms: { obra: '50 % de anticipo, 30 % con corte por avance de obra y 20 % contra entrega final', diseno: SERVICE_TERMS, mantenimiento: SERVICE_TERMS, suministro: SERVICE_TERMS },
  scope: { obra: INTRO, diseno: INTRO, mantenimiento: INTRO, suministro: INTRO },
  notes: { obra: '', diseno: '', mantenimiento: '', suministro: '' },
  company: { header: '', footer: '', bank: '', signer: '', signerRole: '' },
  margin: 0,
  confirmed: false,
  directorEmail: '',
  lastConsecutive: 0,
  taskWorkgroupKey: '',
  taskOwnerKey: '',
  aiMonthlyLimit: 100,
  publicRequests: true,
  publicSuggestions: true,
};

export const ISSUE_TEXT = {
  sin_match: 'No está en el catálogo',
  revisar: 'Confirmar el producto',
  sin_precio: 'Falta el precio',
  precio_vencido: 'Precio vencido o sin fecha',
  cantidad_invalida: 'Cantidad en 0 o ilegible',
  unidad_distinta: 'La unidad no coincide con la del catálogo',
} as const;
export type Issue = keyof typeof ISSUE_TEXT;

const UNITS: Record<string, string[]> = {
  und: ['und', 'un', 'u', 'ud', 'uds', 'unds', 'unid', 'unidad', 'unidades', 'pza', 'pzas', 'pieza', 'piezas', 'pz', 'c/u', 'cu', 'ea'],
  m: ['m', 'ml', 'mt', 'mts', 'mtr', 'metro', 'metros', 'metro lineal', 'metros lineales', 'mt lineal', 'mts lineales'],
  m2: ['m2', 'm²', 'metro cuadrado', 'metros cuadrados'],
  gl: ['gl', 'glb', 'global'],
  kg: ['kg', 'kgs', 'kilo', 'kilos', 'kilogramo', 'kilogramos'],
  gal: ['gal', 'galon', 'galones'],
  jgo: ['jgo', 'juego', 'juegos', 'kit', 'set'],
  tramo: ['tramo', 'tramos', 'tubo', 'tubos'],
};

/** Unidad canónica, o null si no se reconoce. */
export function canonicalUnit(unit: string): string | null {
  const u = unit.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f.]/g, '').trim();
  return Object.keys(UNITS).find((k) => UNITS[k]!.includes(u)) ?? null;
}

/** Fast Fire escribe el metro como metro lineal en sus cotizaciones, sin importar cómo venga en el listado. */
export const unitText = (unit: string): string => (canonicalUnit(unit) === 'm' ? 'ml' : unit);

const sameUnit = (a: string, b: string): boolean =>
  (canonicalUnit(a) ?? a.trim().toLowerCase()) === (canonicalUnit(b) ?? b.trim().toLowerCase());

export function issues(m: Match, today: Date, config: QuoteConfig = CONFIG): Issue[] {
  const out: Issue[] = [];
  if (!m.item) out.push('sin_match');
  else {
    if (m.status === 'revisar' || m.status === 'sin_match') out.push('revisar');
    if (m.item.price === null || !(m.item.price > 0)) out.push('sin_precio');
    else {
      const age = (today.getTime() - Date.parse(m.item.priceDate ?? '')) / 86_400_000;
      if (!(age <= config.maxPriceAgeDays)) out.push('precio_vencido'); // también si la fecha falta o no se lee
    }
    if (!sameUnit(m.line.unit, m.item.unit)) out.push('unidad_distinta');
  }
  if (!Number.isFinite(m.line.quantity) || m.line.quantity <= 0) out.push('cantidad_invalida');
  return out;
}

/** Precio de venta a partir de un costo antes de IVA, con la regla del listado. */
export const saleFromCost = (cost: number, config: Pick<QuoteConfig, 'iva' | 'margin'>): number =>
  Math.round((cost * (1 + config.iva)) / (1 - config.margin));

/** Si el IVA de la cotización se suma sobre este ítem. En obra va sobre la utilidad y no por ítem. */
export const addsIva = (item: CatalogItem | null): boolean => !item?.ivaIncluded;

export function totals(req: Pick<QuoteRequest, 'type' | 'discount'>, matches: Match[], config: QuoteConfig): QuoteTotals {
  const subtotal = matches.reduce((s, m) => s + (m.item?.price ?? 0) * m.line.quantity, 0);
  const discount = subtotal * (req.discount ?? 0);
  const base = subtotal - discount;
  const aiu = req.type === 'obra' ? config.aiu : { administracion: 0, imprevistos: 0, utilidad: 0 };
  const administracion = base * aiu.administracion;
  const imprevistos = base * aiu.imprevistos;
  const utilidad = base * aiu.utilidad;
  // En obra con AIU el IVA se liquida sobre la utilidad. En lo demás, solo sobre los precios que no lo traen.
  const taxable = matches.reduce((s, m) => s + (addsIva(m.item) ? (m.item?.price ?? 0) * m.line.quantity : 0), 0) * (1 - (req.discount ?? 0));
  const iva = (req.type === 'obra' ? utilidad : taxable) * config.iva;
  return { subtotal, discount, administracion, imprevistos, utilidad, iva, total: base + administracion + imprevistos + utilidad + iva };
}
