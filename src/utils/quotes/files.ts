import { jsPDF } from "jspdf";
import autoTable, { type RowInput } from "jspdf-autotable";
import { QuoteView } from "../../interfaces/Quote";
import { addsIva, unitText } from "./pricing";
import { byChapter, closingNotes, ownNotes, isDraft, IVA_NOTE, ivaIncluded } from "./quote";
import { money, percentText } from "./format";

export const EXCEL_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const download = (name: string, type: string, content: string | { base64: string }): void => {
  const data = typeof content === "string" ? content : Uint8Array.from(atob(content.base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

/** Imagen del CRM como data URL. Si no carga, la cotización sale sin logo. */
export const imageData = async (url: string): Promise<string | undefined> => {
  try {
    const blob = await (await fetch(url)).blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
};

/** Carta de cotización con el orden de la plantilla GN FO 2.1. `logo` es un JPEG como data URL. */
export const buildPdf = (q: QuoteView, logo?: string): string => {
  const doc = new jsPDF({ format: "letter" });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const left = 20;
  const right = width - left;
  const top = 38;
  const bottom = height - 26;
  const { company, aiu, iva } = q.config;
  const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
  let y = top;

  const write = (text: string, { bold = false, gap = 2, size = 10 } = {}) => {
    doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size);
    for (const part of doc.splitTextToSize(text, right - left) as string[]) {
      if (y > bottom) {
        doc.addPage();
        y = top;
      }
      doc.text(part, left, y);
      y += size * 0.45;
    }
    y += gap;
  };
  const aside = (text: string) => doc.text(text, right, y, { align: "right" });

  if (isDraft(q)) {
    doc.setTextColor(176, 58, 46);
    write("BORRADOR: NO ENVIAR", { bold: true });
    doc.setTextColor(0, 0, 0);
  }
  doc.setFont("helvetica", "bold").setFontSize(13).text("COTIZACIÓN", width / 2, y, { align: "center" });
  y += 10;
  doc.setFont("helvetica", "normal").setFontSize(10);
  aside(new Date(q.approvedAt ?? Date.now()).toLocaleDateString("es-CO", { timeZone: "America/Bogota", day: "numeric", month: "long", year: "numeric" }));
  write("Señores:", { bold: true });
  doc.setFont("helvetica", "bold");
  aside(`Cotización N. ${q.number}`);
  write(doc.splitTextToSize(q.customer, 100).join("\n"), { bold: true, gap: 1 });
  if (q.contact) write(`Atención: ${q.contact}`, { gap: 1 });
  if (q.city) write(q.city, { gap: 1 });
  y += 2;
  if (q.project) write(`REFERENCIA: ${q.project}`, { bold: true });
  write("Apreciados señores:");
  for (const text of lines(q.scope || q.config.scope[q.type])) write(text);

  const t = q.totals;
  const included = ivaIncluded(q.type, q.lines.map((l) => l.item));
  const obra = q.type === "obra";
  type Row = RowInput;
  const fill: [number, number, number] = [217, 217, 217];
  const strong = (label: string, value: number): Row => [
    { content: label, colSpan: 5, styles: { fontStyle: "bold", halign: "right", fillColor: fill } }, { content: money(value), styles: { fontStyle: "bold", fillColor: fill } },
  ];
  const rate = (label: string, share: number, value: number): Row => [{ content: label, colSpan: 4, styles: { halign: "right" } }, `${percentText(share)} %`, money(value)];
  const chapters = byChapter(q.lines);
  const named = chapters.some((c) => c.chapter);
  const body: Row[] = [
    ...chapters.flatMap(({ chapter, lines: all }, i): Row[] => [
      ...(named ? [[{ content: String(i + 1), styles: { fillColor: fill } }, { content: chapter || "OTROS", colSpan: 5, styles: { fontStyle: "bold", halign: "left", fillColor: fill } }] as Row] : []),
      ...all.map((l, n): Row => [
        named ? `${i + 1}.${n + 1}` : n + 1, `${l.item?.description ?? l.description}${included === "algunos" && !addsIva(l.item) ? " (*)" : ""}`, unitText(l.item?.unit ?? l.unit).toUpperCase(), l.quantity.toLocaleString("es-CO"),
        l.item ? money(l.item.price) : "", money((l.item?.price ?? 0) * l.quantity),
      ]),
      ...(named ? [strong(`VALOR CAPÍTULO ${chapter || "OTROS"}`, all.reduce((s, l) => s + (l.item?.price ?? 0) * l.quantity, 0))] : []),
    ]),
    strong(obra ? "TOTAL COSTOS DIRECTOS" : "SUBTOTAL", t.subtotal),
    ...(t.discount ? [rate("DESCUENTO", q.discount, -t.discount), strong("SUBTOTAL CON DESCUENTO", t.subtotal - t.discount)] : []),
    ...(obra ? [
      rate("ADMINISTRACIÓN", aiu.administracion, t.administracion), rate("IMPREVISTOS", aiu.imprevistos, t.imprevistos),
      rate("UTILIDAD", aiu.utilidad, t.utilidad), rate("IVA SOBRE UTILIDAD", iva, t.iva),
    ] : included === "todos" ? [] : [rate(included === "algunos" ? "IVA DE LOS ÍTEMS SIN (*)" : "IVA", iva, t.iva)]),
    strong("TOTAL PROPUESTA", t.total),
  ];
  autoTable(doc, {
    startY: y + 1,
    margin: { left, right: left, top, bottom: height - bottom },
    head: [["ÍTEM", "DESCRIPCIÓN", "UND", "CANT.", "UNITARIO", "TOTAL"]],
    body,
    theme: "grid",
    rowPageBreak: "avoid",
    styles: { fontSize: 8, cellPadding: 0.9, lineColor: [90, 90, 90], lineWidth: 0.15, textColor: [0, 0, 0] },
    headStyles: { fillColor: [255, 255, 255], halign: "center" },
    columnStyles: { 0: { cellWidth: 11, halign: "center" }, 2: { cellWidth: 13, halign: "center" }, 3: { cellWidth: 16, halign: "right" }, 4: { cellWidth: 27, halign: "right" }, 5: { cellWidth: 30, halign: "right" } },
  });
  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 7;
  const own = ownNotes(q);
  if (own.length) {
    write("NOTAS:", { bold: true, gap: 1 });
    for (const text of own) write(text, { gap: 1 });
    y += 2;
  }
  for (const note of [...IVA_NOTE[included], ...closingNotes(q, q.config)]) write(`* ${note}`, { size: 9, gap: 1 });
  y += 3;
  // La despedida va con la firma, para que no quede sola en otra página.
  if (company.signer && y + 31 > bottom) {
    doc.addPage();
    y = top;
  }
  write("Quedamos atentos a cualquier inquietud.");
  if (company.signer) {
    y += 14; // espacio para firmar
    write(company.signer, { bold: true, gap: 0 });
    if (company.signerRole) write(company.signerRole);
  }

  // Membrete en todas las páginas, incluidas las que agrega la tabla.
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    if (logo) doc.addImage(logo, "JPEG", left - 4, 8, 58, 19.8);
    doc.setTextColor(0, 0, 0).setFont("helvetica", "bold").setFontSize(8);
    lines(company.header).forEach((l, i) => doc.text(l, right, 11 + i * 4, { align: "right" }));
    doc.rect(right - 32, 19, 32, 10);
    doc.setFont("helvetica", "normal").text("Código: GN FO 2.1", right - 30, 23).text("Versión: 01", right - 30, 27);
    const footer = lines(company.footer);
    if (footer.length) {
      doc.setFillColor(30, 26, 24).rect(0, height - 6 - footer.length * 4, width, 6 + footer.length * 4, "F");
      doc.setTextColor(255, 255, 255);
      footer.forEach((l, i) => doc.text(l, right, height - 1 - (footer.length - i) * 4 + 0.5, { align: "right" }));
    }
    if (pages > 1) doc.setTextColor(footer.length ? 255 : 90).text(`Página ${p} de ${pages}`, left, height - 5);
  }
  return doc.output("datauristring").split(",")[1] ?? "";
};
