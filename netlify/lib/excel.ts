import ExcelJS from 'exceljs';
import { addsIva, CONFIG, ISSUE_TEXT, issues, totals, unitText } from '../../src/utils/quotes/pricing';
import { bogotaDate, byChapter, closingNotes, ownNotes, diameter, IVA_NOTE, ivaIncluded } from '../../src/utils/quotes/quote';
import type { Match, QuoteConfig, QuoteRequest } from '../../src/interfaces/Quote';

export interface QuoteMeta {
  number: string;
  date: Date;
  config?: QuoteConfig;
  /** true solo cuando una persona aprobó la cotización en el CRM. */
  approved?: boolean;
}

const GREY = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } } as const;
const EDGE = { style: 'thin' } as const;
const BOX = { top: EDGE, left: EDGE, bottom: EDGE, right: EDGE };

/** Plantilla GN FO 03 de la empresa. Los totales son fórmulas, nunca valores digitados. */
export function buildQuote(req: QuoteRequest, matches: Match[], meta: QuoteMeta): ExcelJS.Workbook {
  if (!matches.length) throw new Error('La solicitud no tiene ítems');
  const config = meta.config ?? CONFIG;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Cotización', { pageSetup: { paperSize: 1 as never, fitToPage: true, fitToHeight: 0, orientation: 'portrait' } });
  ws.columns = [8, 56, 20, 11, 11, 19, 24].map((width) => ({ width }));

  // Una cotización aprobada ya pasó la revisión: sus precios no vencen después.
  const problems = new Map(matches.map((m) => [m, meta.approved ? [] : issues(m, meta.date, config)]));
  const pending = [...problems.values()].some((p) => p.length > 0);
  /** Fila de lado a lado, con el texto a la izquierda. */
  const wide = (text: string, bold = false) => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, 7);
    row.getCell(1).alignment = { wrapText: true, vertical: 'top' };
    row.height = 15 * Math.max(1, Math.ceil(text.length / 125));
    row.font = { bold };
    return row;
  };
  if (!meta.approved) wide(pending ? 'BORRADOR: HAY ÍTEMS POR REVISAR, NO ENVIAR' : 'BORRADOR: PENDIENTE DE APROBACIÓN', true).font = { bold: true, color: { argb: 'FFB03A2E' } };
  const [company = 'Fast Fire de Colombia', nit = ''] = config.company.header.split('\n');
  ws.addRow([company || 'Fast Fire de Colombia', '', '', '', '', '', 'Código: GN FO 03']).font = { bold: true };
  ws.addRow([nit, '', '', '', '', '', 'Versión: 01']).font = { bold: true };
  wide(`Señores: ${req.customer}${req.contact ? ` · ${req.contact}` : ''}`, true);
  wide(`Proyecto: ${[req.project, req.city].filter(Boolean).join(' · ')}`, true);
  const day = bogotaDate(meta.date.getTime()).split('-').reverse().join('/');
  const head = ws.addRow([`FECHA DE ELABORACIÓN DE LA PROPUESTA: ${day}`, '', '', '', '', `COTIZACIÓN N. ${meta.number}`]);
  ws.mergeCells(head.number, 1, head.number, 5);
  ws.mergeCells(head.number, 6, head.number, 7);
  head.font = { bold: true };
  const table = ws.addRow(['ITEM', 'DESCRIPCIÓN', 'DIAM', 'UNIDAD', 'CANT', 'VR UNITARIO', 'VR TOTAL']);
  table.font = { bold: true };
  table.eachCell((c) => { c.fill = GREY; c.border = BOX; c.alignment = { horizontal: 'center' }; });

  const total = (label: string, formula: string, result: number, rate?: number): string => {
    const row = ws.addRow(['', label, '', '', '', rate ?? '', { formula, result }]);
    row.font = { bold: true };
    for (let i = 1; i <= 7; i++) row.getCell(i).border = BOX;
    row.getCell(2).alignment = { horizontal: 'right' };
    row.getCell(6).numFmt = '0.##%';
    if (rate === undefined) for (let i = 1; i <= 7; i++) row.getCell(i).fill = GREY;
    return `G${row.number}`;
  };

  const chapters = byChapter(matches.map((m) => ({ chapter: m.line.chapter, match: m })));
  const named = chapters.some((c) => c.chapter);
  const sums: string[] = [];
  const included = ivaIncluded(req.type, matches.map((m) => m.item));
  const taxable: string[] = []; // celdas de los ítems a los que se les suma IVA
  chapters.forEach(({ chapter, lines }, i) => {
    if (named) {
      const row = ws.addRow([i + 1, chapter || 'OTROS']);
      row.font = { bold: true };
      row.getCell(1).alignment = { horizontal: 'center' };
      for (let k = 1; k <= 7; k++) { row.getCell(k).border = BOX; row.getCell(k).fill = GREY; }
    }
    const first = ws.rowCount + 1;
    let subtotal = 0;
    lines.forEach(({ match: m }, n) => {
      const r = ws.rowCount + 1;
      const price = m.item?.price ?? null;
      const value = (price ?? 0) * m.line.quantity;
      subtotal += value;
      if (addsIva(m.item)) taxable.push(`G${r}`);
      const description = m.item?.description ?? m.line.description;
      const row = ws.addRow([named ? `${i + 1}.${n + 1}` : n + 1, `${description}${included === 'algunos' && !addsIva(m.item) ? ' (*)' : ''}`, description.length < 80 ? diameter(description) : '', unitText(m.item?.unit ?? m.line.unit).toUpperCase(), m.line.quantity, price, { formula: `E${r}*F${r}`, result: value }]);
      for (let k = 1; k <= 7; k++) {
        row.getCell(k).border = BOX;
        if (problems.get(m)!.length) row.getCell(k).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
      }
      for (const k of [1, 3, 4, 5]) row.getCell(k).alignment = { horizontal: 'center', vertical: 'top' };
      row.getCell(2).alignment = { wrapText: true, vertical: 'top' };
      row.getCell(6).numFmt = '[$$-240A] #,##0';
    });
    const sum = `SUM(G${first}:G${ws.rowCount})`;
    sums.push(named ? total(`VALOR CAPÍTULO ${chapter || 'OTROS'}`, sum, subtotal) : sum);
  });

  const t = totals(req, matches, config);
  const obra = req.type === 'obra';
  let discount = '';
  let base = total(obra ? 'TOTAL COSTOS DIRECTOS' : 'SUBTOTAL', sums.join('+'), t.subtotal);
  if (req.discount) {
    const d = total('DESCUENTO', `${base}*F${ws.rowCount + 1}`, t.discount, req.discount);
    discount = `*(1-F${ws.rowCount})`;
    base = total('SUBTOTAL CON DESCUENTO', `${base}-${d}`, t.subtotal - t.discount);
  }
  const share = (label: string, of: string, rate: number, result: number) => total(label, `${of}*F${ws.rowCount + 1}`, result, rate);
  if (obra) {
    const a = share('ADMINISTRACIÓN', base, config.aiu.administracion, t.administracion);
    const i = share('IMPREVISTOS', base, config.aiu.imprevistos, t.imprevistos);
    const u = share('UTILIDAD', base, config.aiu.utilidad, t.utilidad);
    const iva = share('IVA SOBRE UTILIDAD', u, config.iva, t.iva);
    total('TOTAL PROPUESTA', [base, a, i, u, iva].join('+'), t.total);
  } else if (included === 'todos') {
    total('TOTAL PROPUESTA', base, t.total);
  } else {
    const iva = included === 'ninguno' ? share('IVA', base, config.iva, t.iva) : share('IVA DE LOS ÍTEMS SIN (*)', `(${taxable.join('+')})${discount}`, config.iva, t.iva);
    total('TOTAL PROPUESTA', `${base}+${iva}`, t.total);
  }
  ws.getColumn(7).numFmt = '[$$-240A] #,##0';

  ws.addRow([]);
  const own = ownNotes(req);
  if (own.length) {
    wide('NOTAS:', true);
    own.forEach((text) => wide(text));
    ws.addRow([]);
  }
  for (const note of [...IVA_NOTE[included], ...closingNotes(req, config)]) wide(`* ${note}`);
  if (config.company.signer) {
    ws.addRow([]);
    ws.addRow([]);
    wide(config.company.signer, true);
    if (config.company.signerRole) wide(config.company.signerRole);
  }
  if (pending) {
    const notes = wb.addWorksheet('Pendientes (interno)');
    notes.columns = [6, 50, 50, 60].map((width) => ({ width }));
    notes.addRow(['#', 'Pedido del cliente', 'Producto propuesto', 'Qué falta']).font = { bold: true };
    matches.forEach((m, i) => {
      const p = problems.get(m)!;
      if (p.length) notes.addRow([i + 1, m.line.description, m.item?.description ?? '', p.map((x) => ISSUE_TEXT[x]).join('; ')]);
    });
  }
  return wb;
}
