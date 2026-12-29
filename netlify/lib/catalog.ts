import { createHash } from 'node:crypto';
import { normalize } from '../../src/utils/quotes/normalizer';
import { canonicalUnit } from '../../src/utils/quotes/pricing';
import type { CatalogItem } from '../../src/interfaces/Quote';
import { findHeader, parseNumber, readTables, str } from './table';

export interface CatalogImport { items: CatalogItem[]; warnings: string[] }

const COLUMNS = {
  code: /^(cod|codigo|ref|referencia|sku)\b/,
  description: /^(descripcion|producto|nombre|detalle|articulo)\b/,
  unit: /^(und|un|unid|unidad|um|u\.m|medida)\b/,
  priceDate: /^(fecha|actualizado|vigencia)\b/,
  price: /^(precio|valor|vr|costo|v\. ?unit)\b(?!.*total)/,
  supplier: /^proveedor\b/,
  brand: /^(marca|fabricante)\b/,
  discount: /^(descuento|dcto|desc\.?$)/,
  iva: /^iva\b/,
  total: /^(total|valor total|precio total)\b/,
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

/** Nunca inventa: lo que falta o no se lee queda vacío y aparece en `warnings`. */
export async function importCatalog(data: Buffer, filename: string): Promise<CatalogImport> {
  const items = new Map<string, CatalogItem>();
  const warnings: string[] = [];
  let found = false;
  for (const { name, rows } of await readTables(data, filename)) {
    const header = findHeader(rows, COLUMNS, ['description', 'price']);
    if (!header) continue;
    found = true;
    const { index } = header;
    const at = (row: (typeof rows)[number], k: keyof typeof COLUMNS) => (index[k] === undefined ? null : row[index[k]!]);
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
      const rate = (k: 'discount' | 'iva'): number | null => {
        const raw = str(at(row, k));
        if (!raw) return 0;
        const v = parseNumber(typeof at(row, k) === 'number' ? at(row, k) : raw.replace('%', ''));
        const r = raw.includes('%') || v > 1 ? v / 100 : v;
        return r >= 0 && r < 1 ? r : null;
      };
      const discount = rate('discount');
      // Se cotiza el precio base menos el descuento del listado, antes de IVA.
      const price = n > 0 && discount !== null ? Math.round(n * (1 - discount) * 100) / 100 : null;
      if (discount === null) warnings.push(`${where}: descuento "${str(at(row, 'discount'))}" no válido; quedó sin precio (${code})`);
      const total = parseNumber(at(row, 'total'));
      const iva = rate('iva');
      if (price !== null && total > 0 && iva !== null && Math.abs(price * (1 + iva) - total) > Math.max(2, total * 0.005)) {
        warnings.push(`${where}: el total del listado no cuadra con precio base, descuento e IVA (${code})`);
      }
      if (price === null && discount !== null) warnings.push(`${where}: ${rawPrice ? `precio "${rawPrice}" no válido` : 'sin precio'} (${code})`);
      const rawDate = str(at(row, 'priceDate'));
      const priceDate = isoDate(rawDate);
      if (price !== null && !priceDate) warnings.push(`${where}: ${rawDate ? `fecha "${rawDate}" no válida` : 'precio sin fecha'}; se tratará como vencido (${code})`);
      items.set(code, {
        code, description, unit, price,
        ...(priceDate ? { priceDate } : {}),
        ...(str(at(row, 'brand')) ? { brand: str(at(row, 'brand')) } : {}),
        ...(str(at(row, 'supplier')) ? { supplier: str(at(row, 'supplier')) } : {}),
        synonyms: str(at(row, 'synonyms')).split(/[;|]/).map((s) => s.trim()).filter(Boolean),
      });
    });
  }
  if (!found) throw new Error('No encontré una fila de títulos con descripción y precio');
  return { items: [...items.values()], warnings };
}
