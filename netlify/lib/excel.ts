import ExcelJS from 'exceljs';
import { CONFIG, ISSUE_TEXT, issues, totals } from '../../src/utils/quotes/pricing';
import type { Match, QuoteConfig, QuoteRequest } from '../../src/interfaces/Quote';

export interface QuoteMeta {
  number: string;
  version: number;
  date: Date;
  config?: QuoteConfig;
  /** true solo cuando una persona aprobó la cotización en el CRM. */
  approved?: boolean;
}

const pct = (x: number): number => Math.round(x * 10_000) / 100;

/**
 * Plantilla provisional: reemplazar por las dos plantillas reales de Fast Fire.
 * Los totales son fórmulas, nunca valores digitados.
 */
export function buildQuote(req: QuoteRequest, matches: Match[], meta: QuoteMeta): ExcelJS.Workbook {
  if (!matches.length) throw new Error('La solicitud no tiene ítems');
  const config = meta.config ?? CONFIG;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Cotización', { pageSetup: { fitToPage: true, fitToHeight: 0, orientation: 'landscape' } });
  ws.columns = [6, 14, 58, 8, 10, 26, 18].map((width) => ({ width }));

  // Una cotización aprobada ya pasó la revisión: sus precios no vencen después.
  const problems = matches.map((m) => (meta.approved ? [] : issues(m, meta.date, config)));
  const pending = problems.some((p) => p.length > 0);
  if (!meta.approved) ws.addRow([pending ? 'BORRADOR: HAY ÍTEMS POR REVISAR, NO ENVIAR' : 'BORRADOR: PENDIENTE DE APROBACIÓN']).font = { bold: true, color: { argb: 'FFB03A2E' } };
  ws.addRow([`Cotización ${meta.number} v${meta.version}`]).font = { bold: true, size: 14 };
  ws.addRow([`Cliente: ${req.customer}`]);
  const contact = [req.contact, req.email, req.phone].filter(Boolean).join(' · ');
  if (contact) ws.addRow([`Contacto: ${contact}`]);
  ws.addRow([`Fecha: ${meta.date.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })}`]);
  ws.addRow([]);
  ws.addRow(['#', 'Código', 'Descripción', 'Und', 'Cant.', 'Vr. unitario', 'Vr. total']).font = { bold: true };

  const first = ws.rowCount + 1;
  matches.forEach((m, i) => {
    const r = ws.rowCount + 1;
    const price = m.item?.price ?? null;
    const total = price === null ? 0 : price * m.line.quantity;
    const row = ws.addRow([
      i + 1, m.item?.code ?? '', m.item?.description ?? m.line.description, m.item?.unit ?? m.line.unit,
      m.line.quantity, price, { formula: `E${r}*F${r}`, result: total },
    ]);
    if (problems[i]!.length) {
      row.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } }; });
    }
  });
  const last = ws.rowCount;

  const summary = (label: string, formula: string, result: number): string => {
    const row = ws.addRow(['', '', '', '', '', label, { formula, result }]);
    row.font = { bold: true };
    return `G${row.number}`;
  };

  const t = totals(req, matches, config);
  let base = summary('Subtotal', `SUM(G${first}:G${last})`, t.subtotal);
  if (req.discount) {
    const d = summary(`Descuento ${pct(req.discount)}%`, `${base}*${req.discount}`, t.discount);
    base = summary('Subtotal con descuento', `${base}-${d}`, t.subtotal - t.discount);
  }
  if (req.type === 'obra') {
    const { administracion: a, imprevistos: im, utilidad: u } = config.aiu;
    const ca = summary(`Administración ${pct(a)}%`, `${base}*${a}`, t.administracion);
    const ci = summary(`Imprevistos ${pct(im)}%`, `${base}*${im}`, t.imprevistos);
    const cu = summary(`Utilidad ${pct(u)}%`, `${base}*${u}`, t.utilidad);
    const iva = summary(`IVA ${pct(config.iva)}% sobre utilidad`, `${cu}*${config.iva}`, t.iva);
    summary('TOTAL', `${base}+${ca}+${ci}+${cu}+${iva}`, t.total);
  } else {
    const iva = summary(`IVA ${pct(config.iva)}%`, `${base}*${config.iva}`, t.iva);
    summary('TOTAL', `${base}+${iva}`, t.total);
  }
  ws.getColumn(6).numFmt = ws.getColumn(7).numFmt = '[$$-240A] #,##0';
  ws.getColumn(3).alignment = { wrapText: true, vertical: 'top' };

  ws.addRow([]);
  ws.addRow([`Validez: ${config.validityDays} días. Forma de pago: ${req.paymentTerms || config.paymentTerms}.`]);
  if (req.route === 'B') {
    ws.addRow(['Cotizado sobre el cuadro de cantidades del cliente, sin validación de diseño por parte de Fast Fire.']);
  }
  if (pending) {
    const notes = wb.addWorksheet('Pendientes (interno)');
    notes.columns = [6, 50, 50, 60].map((width) => ({ width }));
    notes.addRow(['#', 'Pedido del cliente', 'Producto propuesto', 'Qué falta']).font = { bold: true };
    problems.forEach((p, i) => {
      if (p.length) notes.addRow([i + 1, matches[i]!.line.description, matches[i]!.item?.description ?? '', p.map((x) => ISSUE_TEXT[x]).join('; ')]);
    });
  }
  return wb;
}
