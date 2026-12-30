import { auth } from "../firebase/firebase.config";
import {
  CatalogItem, FollowupDue, MissingPrice, PublicRequest, QuoteConfig, QuoteRequest, QuoteStatus, QuoteSummary, QuotesState, QuoteView, ReadRequest, RequestLine,
} from "../interfaces/Quote";
import { readSheets } from "../utils/quotes/sheets";

/**
 * A diferencia de los demás servicios, no usa Firebase directamente: todo pasa por la
 * función de Netlify, que valida permisos, consecutivos y aprobaciones.
 * Lanza un Error con un mensaje que se puede mostrar a la persona.
 */
const call = async <T = unknown>(action: string, data: object = {}): Promise<T> => {
  await auth.authStateReady();
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("Tu sesión venció. Vuelve a entrar");

  let response: Response;
  try {
    response = await fetch("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...data, action }),
    });
  } catch {
    throw new Error("No hay conexión. Intenta de nuevo");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) throw new Error(body?.error ?? "El servidor de cotizaciones no respondió");
  return body as T;
};

const MAX_FILE_MB = 4;

const toBase64 = (file: File): Promise<{ name: string; base64: string }> =>
  new Promise((resolve, reject) => {
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      reject(new Error(`El archivo supera ${MAX_FILE_MB} MB`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, base64: String(reader.result).split(",")[1] ?? "" });
    reader.onerror = () => reject(new Error("No pude abrir el archivo"));
    reader.readAsDataURL(file);
  });

export class QuotesService {
  static getState = () => call<QuotesState>("state");
  static saveConfig = (config: QuoteConfig) => call("saveConfig", { config });

  static searchCatalog = (query: string) => call<CatalogItem[]>("searchCatalog", { query });
  static importCatalog = async (file: File, date: string) =>
    call<{ loaded: number; warnings: string[] }>("importCatalog", { sheets: await readSheets(await file.arrayBuffer(), file.name), date });
  static setPrice = (code: string, price: number, ivaIncluded: boolean) => call("setPrice", { code, price, ivaIncluded });

  static readText = (text: string) => call<ReadRequest>("read", { text });
  static readFile = async (file: File) => call<ReadRequest>("read", await toBase64(file));

  static list = () => call<QuoteSummary[]>("list");
  static get = (id: string) => call<QuoteView>("get", { id });
  static create = (request: QuoteRequest, requestedBy: string, doubts: string[], requestId?: string) =>
    call<{ id: string }>("create", { request, requestedBy, doubts, requestId });

  static inbox = () => call<PublicRequest[]>("inbox");
  static getRequest = (id: string) => call<PublicRequest>("request", { id });
  static discardRequest = (id: string) => call("discardRequest", { id });
  static requestFile = (id: string, index: number) => call<{ name: string; base64: string }>("requestFile", { id, index });
  static readRequestFile = (id: string, index: number) => call<ReadRequest>("readRequestFile", { id, index });

  static addLine = (id: string, line: RequestLine) => call("addLine", { id, ...line });
  static removeLine = (id: string, lineId: string) => call("removeLine", { id, lineId });
  static setQuantity = (id: string, lineId: string, quantity: number, unit: string, chapter: string) => call("setQuantity", { id, lineId, quantity, unit, chapter });
  static confirmItem = (id: string, lineId: string, code: string) => call<{ learned: boolean }>("confirmItem", { id, lineId, code });
  static createProduct = (id: string, lineId: string, product: { description: string; unit: string; code?: string; price?: number; ivaIncluded: boolean; supplier?: string }) =>
    call("createProduct", { ...product, id, lineId });
  static setTerms = (id: string, terms: { discount: number; paymentTerms: string; project: string; city: string; scope: string; notes: string; requestedBy: string }) => call("setTerms", { id, ...terms });
  static setStatus = (id: string, status: QuoteStatus, note?: string) => call<{ taskClosed: boolean | null; request: string | null }>("setStatus", { id, status, note });
  static newVersion = (id: string) => call<{ id: string }>("newVersion", { id });

  static missingPrices = () => call<MissingPrice[]>("missingPrices");
  static requestPrices = (supplier: string, lineIds: string[]) => call<{ message: string }>("requestPrices", { supplier, lineIds });
  static followups = () => call<FollowupDue[]>("followups");
  static addFollowup = (id: string, note: string) => call("addFollowup", { id, note });

  static excel = (id: string) => call<{ base64: string }>("excel", { id });
  static control = () => call<{ base64: string; year: number }>("control");
}
