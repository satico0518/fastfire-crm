import { createHash } from 'node:crypto';
import { normalize } from '../../src/utils/quotes/normalizer';
import { canonicalUnit } from '../../src/utils/quotes/pricing';
import type { CatalogItem, Sheet } from '../../src/interfaces/Quote';
import { findHeader, parseNumber, str, type Cell } from './table';

export interface CatalogImport {
  items: CatalogItem[];
  warnings: string[];
  /** Incremento que usa el listado, si lo trae. */
  margin?: number;
}

const COLUMNS = {
  code: /^(cod|codigo|ref|referencia|sku)\b/,
  description: /^(descripcion|producto|nombre|detalle|articulo)\b/,
  unit: /^(und|un|unid|unidad|um|u\.m|medida)\b/,
  priceDate: /^(fecha|actualizado|vigencia)\b/,
  price: /^(precio|valor|vr|costo|v\. ?unit)\b(?!.*total)/,
  supplier: /^proveedor\b/,
  brand: /^(marca|fabricante)\b/,
  synonyms: /^(sinonimos?|alias|otros nombres)\b/,
};

function isoDate(c: string): string | undefined {
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(c);
  if (!m) {
    const d = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(c); // día/mes/año
    if (d) m = [d[0], d[3]!, d[2]!, d[1]!] as unknown as RegExpExecArray;
  }
  if (!m) return undefined;
  const iso = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(iso) ? iso : undefined;
}

/** Código estable para productos sin código propio: el mismo texto da siempre el mismo. */
export const temporaryCode = (description: string): string =>
  `SC-${createHash('sha256').update(normalize(description)).digest('hex').slice(0, 8).toUpperCase()}`;

/** Reúne los avisos iguales de una hoja, para que cientos de filas no escondan lo importante. */
class Notices {
  private groups = new Map<string, string[]>();
  add(text: string, example: string): void { this.groups.set(text, [...(this.groups.get(text) ?? []), example]); }
  list(sheet: string): string[] {
    return [...this.groups].map(([text, all]) => `${sheet}: ${all.length} ${text}: ${all.slice(0, 5).join('; ')}${all.length > 5 ? ` y ${all.length - 5} más` : ''}`);
  }
}

interface PriceSheet { first: number; description: number; base: number; sale: number; margin: number; code: number; size?: number; brand?: number; maker?: number; meter?: number; date?: string }

const follows = (row: Cell[], sale: number, margin: number): boolean =>
  Math.abs((parseNumber(row[sale - 1]) || 0) / (1 - margin) - parseNumber(row[sale])) <= parseNumber(row[sale]) * 0.01;

/** '1¼ x ½' -> 1¼" x ½". Las medidas de la hoja vienen aparte, sin comillas y a veces con un asterisco. */
const inches = (size: string): string => {
  const s = size.replace(/\*/g, '').trim();
  return /^[\d\s.,/x½¼¾⅜⅛⅝]+$/i.test(s) ? s.split(/\s*x\s*/i).map((d) => `${d}"`).join(' x ') : s;
};

/**
 * Listado de la empresa: el título de la columna de venta es el incremento (un número
 * entre 0,3 y 0,9) y a su izquierda está el costo con IVA. Se ubica por los títulos.
 */
function findPriceSheet(rows: Cell[][]): PriceSheet | null {
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const titles = rows[r]!.map((c) => normalize(str(c)));
    const numbers = [rows[r]!, rows[r + 1] ?? []];
    const offset = numbers.findIndex((row) => row.some((c) => typeof c === 'number' && c >= 0.3 && c < 0.9));
    if (offset < 0) continue;
    const row = numbers[offset]!;
    const sale = row.findIndex((c) => typeof c === 'number' && c >= 0.3 && c < 0.9);
    const iva = row.findIndex((c) => typeof c === 'number' && c > 0 && c < 0.3);
    const description = titles.findLastIndex((t, i) => i < iva && /^descripcion\b/.test(t));
    if (description < 0 || iva < 0 || iva > sale) continue;
    const find = (re: RegExp, from = 0) => { const i = titles.findIndex((t, j) => j >= from && re.test(t)); return i < 0 ? undefined : i; };
    const priced = rows.slice(r + offset + 1).filter((x) => typeof x[sale] === 'number' && (x[sale] as number) > 0);
    const formula = priced.filter((x) => follows(x, sale, row[sale] as number));
    if (!priced.length || formula.length < priced.length * 0.8) continue; // otra hoja con porcentajes en los títulos
    const date = rows.slice(0, r + offset + 1).flat().map((c) => /fecha\s*:?\s*(\d{1,2})\/(\d{2}|\d{4})$/i.exec(str(c))).find(Boolean);
    const size = find(/^medida\b/);
    return {
      first: r + offset + 1, description, sale, margin: row[sale] as number, code: description - 1,
      base: find(/^(precio base|pre)$/) ?? iva - 1, size, brand: find(/^marca\b/), meter: find(/^(mt|metro) lineal\b/, sale + 1),
      ...(titles[description + 1] === '' ? { maker: description + 1 } : {}),
      ...(date ? { date: `${date[2]!.length === 2 ? `20${date[2]}` : date[2]}-${date[1]!.padStart(2, '0')}-01` } : {}),
    };
  }
  return null;
}

/** Nunca inventa: lo que falta o no se lee queda vacío y aparece en `warnings`. */
export function importCatalog(sheets: Sheet[], date: string, today: string): CatalogImport {
  const items = new Map<string, CatalogItem>();
  const warnings: string[] = [];
  const listDate = date ? isoDate(date) : undefined;
  if (date && !listDate) throw new Error('La fecha de los precios no es válida');
  if (listDate && listDate > today) throw new Error('La fecha de los precios no puede ser futura');

  const visible = sheets.filter((s) => !s.hidden);
  const own = visible.flatMap((s) => { const layout = findPriceSheet(s.rows); return layout ? [{ ...s, layout }] : []; });
  if (own.length) {
    const margins = [...new Set(own.map((s) => s.layout.margin))];
    for (const s of own) readPriceSheet(s, s.layout, listDate, items, warnings);
    const ignored = sheets.filter((s) => !own.some((o) => o.name === s.name));
    if (ignored.length) warnings.push(`Hojas que no se cargaron: ${ignored.map((s) => `${s.name}${s.hidden ? ' (oculta)' : ''}`).join(', ')}`);
    if (margins.length > 1) warnings.push('Las hojas no usan el mismo incremento: revisa los precios');
    return { items: [...items.values()], warnings, ...(margins.length === 1 ? { margin: margins[0]! } : {}) };
  }
  if (!visible.filter((s) => readSimpleSheet(s, listDate, items, warnings)).length) throw new Error('No encontré una fila de títulos con descripción y precio');
  return { items: [...items.values()], warnings };
}

function readPriceSheet({ name, rows }: Sheet, c: PriceSheet, listDate: string | undefined, items: Map<string, CatalogItem>, warnings: string[]): void {
  const notices = new Notices();
  const priceDate = listDate ?? c.date;
  const text = (row: Cell[], i: number | undefined) => (i === undefined ? '' : str(row[i]).replace(/…|\.{3,}/g, ' ').replace(/\s+/g, ' ').trim());
  // La hoja nombra el material en su título y no en cada producto: sin él, un codo de PVC se confunde con uno de acero.
  const material = /\b(pvc|cobre)\b/i.exec(name)?.[1]?.toUpperCase() ?? '';
  const names = new Set<string>();
  const amount = (row: Cell[], i: number | undefined) => { const n = i === undefined ? NaN : parseNumber(row[i]); return n > 0 ? n : 0; };
  let loaded = 0;
  for (const row of rows.slice(c.first)) {
    const plain = text(row, c.description);
    if (!plain) continue;
    const size = text(row, c.size);
    const description = [plain, !material || /\b(pvc|cobre|bronce)\b/i.test(plain) ? '' : material, size && inches(size)].filter(Boolean).join(' ');
    // Los códigos armados con el número de fila cambian al ordenar la hoja: no identifican al producto.
    const code = /^\d{5,}$/.test(text(row, c.code)) ? text(row, c.code) : temporaryCode(description);
    const twin = items.get(code);
    if (twin) {
      notices.add(normalize(twin.description) === normalize(description) ? 'repetidos, se conservó el primero' : 'con un código que ya usa otro producto, no se cargaron', description);
      continue;
    }
    const sale = amount(row, c.sale);
    const meter = amount(row, c.meter);
    // Una base de 1 es un relleno de la hoja, no un precio.
    const price = amount(row, c.base) > 1 && sale > 0 ? Math.round(meter || sale) : null;
    if (price === null) notices.add('sin precio', description);
    else if (!follows(row, c.sale, c.margin)) notices.add('con un precio de venta que no sale de la fórmula del listado, revísalos', description);
    if (names.has(normalize(description))) notices.add('con el mismo nombre que otro de distinto código, habrá que elegirlo a mano', description);
    names.add(normalize(description));
    const maker = text(row, c.maker);
    items.set(code, {
      code, description, price, unit: meter || /^(mt|mts|metros?)\b/i.test(plain) ? 'm' : 'und',
      ...(price !== null && priceDate ? { priceDate } : {}), ...(text(row, c.brand) ? { brand: text(row, c.brand) } : {}),
      synonyms: maker && normalize(maker) !== normalize(description) && Number.isNaN(parseNumber(maker)) ? [maker] : [],
    });
    loaded++;
  }
  warnings.push(`${name}: ${loaded} productos. Precio de venta tomado de la columna del incremento${priceDate ? `, con fecha ${priceDate}` : ''}`);
  if (!priceDate) warnings.push(`${name}: sin fecha de precios, se tratarán como vencidos. Escríbela y vuelve a cargar`);
  else if (!listDate) warnings.push(`${name}: la fecha ${priceDate} salió del título de la hoja. Si los precios son más recientes, escríbela y vuelve a cargar`);
  warnings.push(...notices.list(name));
}

/** Listado sencillo, con un precio de venta por fila. */
function readSimpleSheet({ name, rows }: Sheet, listDate: string | undefined, items: Map<string, CatalogItem>, warnings: string[]): boolean {
  const header = findHeader(rows, COLUMNS, ['description', 'price']);
  if (!header) return false;
  const titles = rows[header.row]!.map((c) => normalize(str(c)));
  if (titles.some((t) => /^(descuento|dcto|precio base|costo)\b/.test(t))) warnings.push(`${name}: la columna de precio se toma como precio de venta. No se aplican descuentos ni incrementos`);
  const at = (row: Cell[], k: keyof typeof COLUMNS) => (header.index[k] === undefined ? null : row[header.index[k]!]);
  rows.slice(header.row + 1).forEach((row, i) => {
    const where = `${name}, fila ${header.row + i + 2}`;
    let code = str(at(row, 'code'));
    const description = str(at(row, 'description'));
    if (!code && !description) return;
    if (!description) { warnings.push(`${where}: el código ${code} no tiene descripción; no se cargó`); return; }
    const twin = code ? items.get(code) : undefined;
    if (twin && normalize(twin.description) === normalize(description)) { warnings.push(`${where}: ${code} está repetido; se conservó el primero`); return; }
    if (!code || twin) {
      const own = temporaryCode(description);
      if (items.has(own)) { warnings.push(`${where}: "${description}" está repetido; se conservó el primero`); return; }
      warnings.push(`${where}: ${code ? `el código ${code} ya lo usa otro producto` : 'sin código'}; quedó como ${own} (${description})`);
      code = own;
    }
    const unit = str(at(row, 'unit'));
    if (!canonicalUnit(unit)) warnings.push(`${where}: unidad ${unit ? `"${unit}" no reconocida` : 'vacía'} (${code})`);
    const rawPrice = str(at(row, 'price'));
    const n = parseNumber(at(row, 'price'));
    const price = n > 0 ? n : null;
    if (price === null) warnings.push(`${where}: ${rawPrice ? `precio "${rawPrice}" no válido` : 'sin precio'} (${code})`);
    const rawDate = str(at(row, 'priceDate'));
    const priceDate = rawDate ? isoDate(rawDate) : listDate;
    if (price !== null && !priceDate) warnings.push(`${where}: ${rawDate ? `fecha "${rawDate}" no válida` : 'precio sin fecha'}; se tratará como vencido (${code})`);
    items.set(code, {
      code, description, unit, price,
      ...(priceDate ? { priceDate } : {}),
      ...(str(at(row, 'brand')) ? { brand: str(at(row, 'brand')) } : {}),
      ...(str(at(row, 'supplier')) ? { supplier: str(at(row, 'supplier')) } : {}),
      synonyms: str(at(row, 'synonyms')).split(/[;|]/).map((s) => s.trim()).filter(Boolean),
    });
  });
  return true;
}
