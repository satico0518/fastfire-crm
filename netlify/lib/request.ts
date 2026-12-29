import { canonicalUnit } from '../../src/utils/quotes/pricing';
import type { ReadRequest } from '../../src/interfaces/Quote';
import { findHeader, parseNumber, readTables, str } from './table';

const empty = (): ReadRequest => ({ customer: '', contact: null, email: null, phone: null, lines: [], doubts: [] });

/** Cuadro de cantidades en Excel o CSV: se lee por columnas, sin IA. */
export async function readSheet(data: Buffer, filename: string): Promise<ReadRequest> {
  const out = empty();
  for (const { name, rows } of await readTables(data, filename)) {
    const header = findHeader(rows, {
      description: /^(descripcion|producto|detalle|actividad|articulo|material|item)\b/,
      quantity: /^(cant|cantidad|cantidades|qty)\b/,
      unit: /^(und|un|unid|unidad|um|u\.m|medida)\b/,
    }, ['description', 'quantity']);
    if (!header) continue;
    // "Ítem" suele ser el número de fila: si hay otra columna de descripción, manda esa.
    const titles = rows[header.row]!.map((c) => str(c).toLowerCase());
    const better = titles.findIndex((t) => /^(descripci|producto|detalle|actividad|art|material)/.test(t));
    const di = better >= 0 ? better : header.index.description!;
    let chapter = '';
    rows.slice(header.row + 1).forEach((row, i) => {
      const description = str(row[di]);
      const raw = str(row[header.index.quantity!]);
      if (!description || /^(sub)?total\b/i.test(description)) return;
      const unit = str(header.index.unit === undefined ? null : row[header.index.unit]);
      if (!raw && !unit) chapter = description;
      if (!raw) { out.doubts.push(`${name}, fila ${header.row + i + 2}: "${description}" no tiene cantidad y ${unit ? 'no se incluyó' : 'se tomó como título de capítulo'}`); return; }
      const n = parseNumber(row[header.index.quantity!]);
      if (!(n > 0)) out.doubts.push(`No pude leer la cantidad "${raw}" de "${description}"`);
      out.lines.push({ description, quantity: n > 0 ? n : 0, unit, ...(chapter ? { chapter } : {}) });
    });
  }
  if (!out.lines.length) throw new Error('No encontré ítems: el archivo necesita una columna de descripción y otra de cantidad');
  return out;
}

/**
 * Lectura básica de texto, para cuando la IA no está conectada. Entiende
 * "120 und sprinkler colgante" y "sprinkler colgante - 120 und", una línea por ítem.
 * Lo que no entiende queda con cantidad 0, que siempre genera una alerta.
 */
export function readText(text: string): ReadRequest {
  const out = empty();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/^\s*(?:[-*•]+|\d+[.)]\s)\s*/, '').trim();
    if (!line) continue;
    // Un número seguido de comillas, fracción o "x" es una medida, no una cantidad.
    const first = /^(\d[\d.,]*)\s+(?!["”“″]|''|\d|x\b|pulg)(.+)$/i.exec(line);
    if (first) {
      const [word = '', ...rest] = first[2]!.split(/\s+/);
      const hasUnit = canonicalUnit(word) !== null && rest.length > 0;
      const description = (hasUnit ? rest.join(' ') : first[2]!).replace(/^de\s+/i, '');
      const quantity = parseNumber(first[1]);
      out.lines.push({ description, quantity: quantity > 0 ? quantity : 0, unit: hasUnit ? word : '' });
      continue;
    }
    const last = /^(.+?)\s*[-:,;–]\s*(\d[\d.,]*)\s*([a-zA-Z/]+\d?)\.?$/.exec(line);
    if (last && canonicalUnit(last[3]!)) {
      const quantity = parseNumber(last[2]);
      out.lines.push({ description: last[1]!, quantity: quantity > 0 ? quantity : 0, unit: last[3]! });
      continue;
    }
    out.lines.push({ description: line, quantity: 0, unit: '' });
    out.doubts.push(`No identifiqué la cantidad en: "${line}"`);
  }
  if (!out.lines.length) throw new Error('El texto está vacío');
  return out;
}
