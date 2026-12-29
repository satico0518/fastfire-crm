import type { Match, QuoteConfig, QuoteRequest, QuoteTotals } from '../../interfaces/Quote';

// SUPUESTOS: se cambian y confirman en la pantalla "Parámetros".
export const CONFIG: QuoteConfig = {
  iva: 0.19,
  aiu: { administracion: 0.1, imprevistos: 0.05, utilidad: 0.05 },
  maxPriceAgeDays: 90,
  validityDays: 30,
  paymentTerms: '50 % de anticipo, 30 % por avance y saldo contra entrega',
  confirmed: false,
  directorEmail: '',
  lastConsecutive: { year: 0, number: 0 },
  taskWorkgroupKey: '',
  taskOwnerKey: '',
  aiMonthlyLimit: 100,
  publicRequests: true,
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
  m: ['m', 'ml', 'mt', 'mts', 'mtr', 'metro', 'metros', 'metro lineal', 'metros lineales'],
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

export function totals(req: Pick<QuoteRequest, 'type' | 'discount'>, matches: Match[], config: QuoteConfig): QuoteTotals {
  const subtotal = matches.reduce((s, m) => s + (m.item?.price ?? 0) * m.line.quantity, 0);
  const discount = subtotal * (req.discount ?? 0);
  const base = subtotal - discount;
  const aiu = req.type === 'obra' ? config.aiu : { administracion: 0, imprevistos: 0, utilidad: 0 };
  const administracion = base * aiu.administracion;
  const imprevistos = base * aiu.imprevistos;
  const utilidad = base * aiu.utilidad;
  // En obra con AIU el IVA se liquida sobre la utilidad.
  const iva = (req.type === 'obra' ? utilidad : base) * config.iva;
  return { subtotal, discount, administracion, imprevistos, utilidad, iva, total: base + administracion + imprevistos + utilidad + iva };
}
