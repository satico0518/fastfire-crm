import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { QuoteView } from "../../interfaces/Quote";
import { bogotaDate } from "./quote";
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

/** Plantilla provisional: ajustar a las dos plantillas reales de Fast Fire. */
export const buildPdf = (q: QuoteView): string => {
  const doc = new jsPDF({ orientation: "landscape", format: "letter" });
  const approved = q.status !== "borrador" && q.status !== "por_aprobar";
  let y = 14;
  const line = (text: string, size = 10) => {
    doc.setFontSize(size);
    doc.text(text, 14, y);
    y += size * 0.55;
  };
  if (!approved) {
    doc.setTextColor(176, 58, 46);
    line("BORRADOR: NO ENVIAR");
    doc.setTextColor(0, 0, 0);
  }
  line(`Cotización ${q.number} v${q.version}`, 15);
  line(`Cliente: ${q.customer}`);
  const contact = [q.contact, q.email, q.phone].filter(Boolean).join(" · ");
  if (contact) line(`Contacto: ${contact}`);
  line(`Fecha: ${bogotaDate(q.approvedAt ?? Date.now())}`);

  const t = q.totals;
  const { aiu, iva } = q.config;
  const totals: [string, number][] = [
    ["Subtotal", t.subtotal],
    ...(t.discount ? [[`Descuento ${percentText(q.discount)}%`, -t.discount] as [string, number]] : []),
    ...(q.type === "obra"
      ? ([
          [`Administración ${percentText(aiu.administracion)}%`, t.administracion],
          [`Imprevistos ${percentText(aiu.imprevistos)}%`, t.imprevistos],
          [`Utilidad ${percentText(aiu.utilidad)}%`, t.utilidad],
          [`IVA ${percentText(iva)}% sobre utilidad`, t.iva],
        ] as [string, number][])
      : [[`IVA ${percentText(iva)}%`, t.iva] as [string, number]]),
    ["TOTAL", t.total],
  ];
  autoTable(doc, {
    startY: y + 2,
    head: [["#", "Código", "Descripción", "Und", "Cant.", "Vr. unitario", "Vr. total"]],
    body: q.lines.map((l, i) => [
      i + 1, l.item?.code ?? "", l.item?.description ?? l.description, l.item?.unit ?? l.unit, l.quantity.toLocaleString("es-CO"),
      l.item ? money(l.item.price) : "", money((l.item?.price ?? 0) * l.quantity),
    ]),
    foot: totals.map(([label, value]) => [{ content: label, colSpan: 6, styles: { halign: "right" as const } }, money(value)]),
    showFoot: "lastPage",
    styles: { fontSize: 9 },
    headStyles: { fillColor: [169, 50, 38] },
    footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], halign: "right" },
    columnStyles: { 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } },
  });
  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 8;
  if (y > 195) {
    doc.addPage();
    y = 14;
  }
  line(`Validez: ${q.config.validityDays} días. Forma de pago: ${q.paymentTerms || q.config.paymentTerms}.`, 9);
  if (q.route === "B") {
    line("Cotizado sobre el cuadro de cantidades del cliente, sin validación de diseño por parte de Fast Fire.", 9);
  }
  return doc.output("datauristring").split(",")[1] ?? "";
};
