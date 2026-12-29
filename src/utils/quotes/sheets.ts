import type { Sheet } from "../../interfaces/Quote";

/** Lee el listado en el navegador: el archivo de la empresa pesa más de lo que recibe Netlify. */
export const readSheets = async (data: ArrayBuffer, name: string): Promise<Sheet[]> => {
  const XLSX = await import("xlsx");
  const csv = /\.csv$/i.test(name);
  let source: string | undefined;
  if (csv) {
    try { source = new TextDecoder("utf-8", { fatal: true }).decode(data); }
    catch { source = new TextDecoder("windows-1252").decode(data); } // CSV de Excel en Windows
  }
  // raw: en un CSV los números quedan como texto, para leerlos como se escriben en Colombia.
  const book = source !== undefined
    ? XLSX.read(source, { type: "string", raw: true })
    : XLSX.read(data, { type: "array", cellFormula: false, cellHTML: false, cellText: false, cellDates: true });
  return book.SheetNames.map((sheet, i) => {
    const hidden = Boolean(book.Workbook?.Sheets?.[i]?.Hidden);
    const rows = hidden ? [] : XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[sheet]!, { header: 1, range: 0, defval: null, blankrows: true }).map((row) => {
      const out = Array.from(row, (c) => (c instanceof Date ? c.toISOString().slice(0, 10) : typeof c === "number" || typeof c === "string" ? c : null));
      while (out.length && out.at(-1) === null) out.pop();
      return out;
    });
    while (rows.length && !rows.at(-1)!.length) rows.pop();
    return { name: csv ? name : sheet, hidden, rows };
  });
};
