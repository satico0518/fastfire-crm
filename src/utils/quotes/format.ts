export const money = (n: number | null | undefined): string =>
  n === null || n === undefined ? "sin precio" : `$ ${Math.round(n).toLocaleString("es-CO")}`;

export const shortDate = (at: number): string =>
  new Date(at).toLocaleDateString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric" });

/** Lee 1.250.000 y 28.000,50 como se escriben en Colombia. NaN si no se entiende. */
export const parseAmount = (text: string): number => {
  let s = text.replace(/[$%\s]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return s === "" ? NaN : Number(s);
};

export const amountText = (n: number): string => (n ? String(n).replace(".", ",") : "");
export const percentText = (rate: number): string => String(Math.round(rate * 1e4) / 100).replace(".", ",");
/** "12,5" -> 0.125 */
export const parsePercent = (text: string): number => Math.round(parseAmount(text) * 100) / 1e4;
