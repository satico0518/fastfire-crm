import ExcelJS from 'exceljs';
import { normalize } from '../../src/utils/quotes/normalizer';

export type Cell = string | number | Date | null;
export interface Table { name: string; rows: Cell[][] }

function cell(v: ExcelJS.CellValue): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string' || v instanceof Date) return v;
  if (typeof v === 'boolean') return String(v);
  if ('richText' in v) return v.richText.map((r) => r.text).join('');
  if ('result' in v) return cell(v.result as ExcelJS.CellValue);
  if ('text' in v) return cell(v.text as ExcelJS.CellValue);
  return null; // errores (#N/A) y fórmulas sin resultado guardado
}

function csv(text: string): Cell[][] {
  const head = text.slice(0, text.indexOf('\n') + 1 || undefined);
  const sep = [';', '\t', ','].sort((a, b) => head.split(b).length - head.split(a).length)[0]!;
  const rows: string[][] = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === sep) { rows.at(-1)!.push(field); field = ''; }
    else if (c === '\n') { rows.at(-1)!.push(field); field = ''; rows.push([]); }
    else if (c !== '\r') field += c;
  }
  rows.at(-1)!.push(field);
  return rows;
}

export async function readTables(data: Buffer, filename: string): Promise<Table[]> {
  if (/\.csv$/i.test(filename)) {
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); }
    catch { text = new TextDecoder('windows-1252').decode(data); } // CSV de Excel en Windows
    return [{ name: filename, rows: csv(text) }];
  }
  if (!/\.xlsx$/i.test(filename)) throw new Error('Formato no admitido: usa .xlsx o .csv (un .xls antiguo se guarda primero como .xlsx)');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as unknown as ArrayBuffer);
  return wb.worksheets.map((ws) => {
    const rows: Cell[][] = [];
    ws.eachRow({ includeEmpty: true }, (row) => {
      const out: Cell[] = [];
      for (let i = 1; i <= ws.columnCount; i++) out.push(cell(row.getCell(i).value));
      rows.push(out);
    });
    return { name: ws.name, rows };
  });
}

export const str = (c: Cell | undefined): string =>
  c instanceof Date ? c.toISOString().slice(0, 10) : String(c ?? '').trim();

/** Números como se escriben en Colombia: 1.250.000 · 28.000,50 · $ 45.000. NaN si no se lee. */
export function parseNumber(c: Cell | undefined): number {
  if (typeof c === 'number') return c;
  let s = str(c).replace(/[$\s]|cop/gi, '');
  if (!/^-?[\d.,]+$/.test(s)) return NaN;
  const dot = s.lastIndexOf('.');
  const comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) {
    const [thousands, decimal] = dot > comma ? [',', '.'] : ['.', ','];
    s = s.replaceAll(thousands, '').replace(decimal, '.');
  } else if (dot >= 0 || comma >= 0) {
    // Un solo separador con tres cifras detrás son miles, salvo 0,125.
    if (/^-?[1-9]\d{0,2}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
    else s = s.replace(',', '.');
  }
  return s === '' ? NaN : Number(s);
}

/** Busca la fila de títulos. `columns` asocia cada campo con los nombres que puede llevar. */
export function findHeader<K extends string>(
  rows: Cell[][], columns: Record<K, RegExp>, required: NoInfer<K>[],
): { row: number; index: Partial<Record<K, number>> } | null {
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const titles = rows[r]!.map((c) => normalize(str(c)));
    const index: Partial<Record<K, number>> = {};
    const used = new Set<number>();
    for (const k of Object.keys(columns) as K[]) {
      const i = titles.findIndex((t, j) => t.length < 40 && !used.has(j) && columns[k].test(t));
      if (i >= 0) { index[k] = i; used.add(i); }
    }
    if (required.every((k) => index[k] !== undefined)) return { row: r, index };
  }
  return null;
}
