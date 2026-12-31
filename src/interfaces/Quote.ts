export interface CatalogItem {
  code: string;
  description: string;
  unit: string;
  /** COP, precio de venta unitario. null = hay que pedirlo al proveedor. */
  price: number | null;
  /** El precio ya trae el IVA, como en el listado de la empresa: no se le suma otra vez. */
  ivaIncluded?: boolean;
  supplier?: string;
  brand?: string;
  priceDate?: string; // YYYY-MM-DD
  synonyms: string[];
}

export interface RequestLine {
  description: string;
  quantity: number;
  unit: string;
  /** Capítulo en el que se agrupa, por ejemplo una red. Vacío = sin capítulo. */
  chapter?: string;
}

/** Obra lleva AIU; las demás, solo IVA. */
export type QuoteType = 'obra' | 'diseno' | 'mantenimiento' | 'suministro';
/** A: cantidades validadas por Diseño. B: cuadro de cantidades del cliente. */
export type QuoteRoute = 'A' | 'B';

export interface QuoteRequest {
  customer: string;
  contact?: string;
  email?: string;
  phone?: string;
  city?: string;
  /** Proyecto o referencia que encabeza la cotización. */
  project?: string;
  /** Reemplaza el texto de su tipo que va antes de la tabla. */
  scope?: string;
  type: QuoteType;
  route: QuoteRoute;
  businessLine?: string;
  /** Descuento sobre el subtotal, de 0 a 1. */
  discount?: number;
  /** Reemplaza la forma de pago de su tipo cuando se negocia otra. */
  paymentTerms?: string;
  /** Acuerdos o compromisos solo de esta cotización. Van después de los totales. */
  notes?: string;
  lines: RequestLine[];
}

/** 'confirmado' = una persona eligió o validó el producto. */
export type MatchStatus = 'auto' | 'revisar' | 'sin_match' | 'confirmado';

export interface Match {
  line: RequestLine;
  status: MatchStatus;
  item: CatalogItem | null;
  score: number;
  candidates: { item: CatalogItem; score: number }[];
}

export interface QuoteConfig {
  iva: number;
  aiu: { administracion: number; imprevistos: number; utilidad: number };
  maxPriceAgeDays: number;
  validityDays: number;
  paymentTerms: Record<QuoteType, string>;
  /** Texto que va antes de la tabla: presentación, alcance, documentos a entregar. */
  scope: Record<QuoteType, string>;
  /** Notas que cierran cada tipo de cotización. */
  notes: Record<QuoteType, string>;
  /** Textos de la empresa. No van en el código porque el repositorio es público. */
  company: { header: string; footer: string; bank: string; signer: string; signerRole: string };
  /** Incremento del último listado cargado, de 0 a 1. Sirve para pasar un costo de proveedor a precio de venta. */
  margin: number;
  /** false mientras nadie de la empresa haya validado los porcentajes. Bloquea la aprobación. */
  confirmed: boolean;
  /** Va en copia del correo al cliente (PROC-COM-001, 5.6). */
  directorEmail: string;
  /** Último consecutivo usado fuera del CRM. No se reinicia cada año. */
  lastConsecutive: number;
  /** Grupo y responsable de la tarea que se crea con cada cotización. */
  taskWorkgroupKey: string;
  taskOwnerKey: string;
  /** Tope de lecturas con IA por mes. 0 la apaga. */
  aiMonthlyLimit: number;
  /** Si el formulario público recibe solicitudes. */
  publicRequests: boolean;
  /** Si ese formulario sugiere nombres del catálogo, sin precios, mientras el cliente escribe. */
  publicSuggestions: boolean;
}

/** 'descartada' es un borrador eliminado: sale de las listas y queda en el control de consecutivos. */
export type QuoteStatus = 'borrador' | 'por_aprobar' | 'aprobada' | 'enviada' | 'negociacion' | 'ganada' | 'perdida' | 'descartada';

export interface QuoteLine extends RequestLine {
  id: string;
  status: MatchStatus;
  score: number;
  itemCode: string | null;
  /** Producto y precio congelados al pedir la aprobación. */
  item: CatalogItem | null;
  priceRequest: { supplier: string; at: number } | null;
}

export interface QuoteUser { key: string; name: string; isAdmin: boolean }
export interface QuotePerson { key: string; name: string }
export interface QuoteFollowup { note: string; by: string; at: number }

export interface Quote extends Omit<QuoteRequest, 'lines'> {
  id: string;
  /** Aumenta con cada cambio. */
  rev: number;
  /** Consecutivo, versión y fecha: 1234-1/31-12-2026. */
  number: string;
  consecutive: number;
  version: number;
  status: QuoteStatus;
  businessLine: string;
  discount: number;
  /** Quien solicitó la cotización: es quien la aprueba (PROC-COM-001, 5.5). */
  requestedBy: QuotePerson;
  createdBy: QuotePerson;
  createdAt: number;
  /** Quien pidió la aprobación: no puede aprobarla, salvo que sea administrador. */
  submittedBy: QuotePerson | null;
  approvedBy: string | null;
  approvedAt: number | null;
  sentAt: number | null;
  reviewNote: string | null;
  lostReason: string | null;
  taskKey: string | null;
  /** Solicitud del formulario público de la que salió. */
  source: { id: string; number: string } | null;
  doubts: string[];
  lines: QuoteLine[];
  /** Parámetros congelados al pedir la aprobación. */
  config: QuoteConfig | null;
  followups: QuoteFollowup[];
  history: { status: QuoteStatus; by: string; at: number; note?: string }[];
}

/** Resumen para las listas: evita descargar todas las cotizaciones. */
export type QuoteSummary = Pick<Quote,
  'id' | 'rev' | 'number' | 'version' | 'status' | 'customer' | 'type' | 'route' | 'businessLine' | 'requestedBy' | 'submittedBy' | 'discount' | 'createdAt' | 'sentAt' | 'approvedBy' | 'lostReason'
> & { contact: string | null; email: string | null; phone: string | null; total: number; lastFollowup: QuoteFollowup | null; discarded: { by: string; at: number } | null };

export interface QuoteTotals { subtotal: number; discount: number; administracion: number; imprevistos: number; utilidad: number; iva: number; total: number }

export interface QuoteLineView extends RequestLine {
  id: string;
  status: MatchStatus;
  item: CatalogItem | null;
  candidates: CatalogItem[];
  issues: { code: string; text: string }[];
  differences: string[];
}

export interface QuoteView extends Omit<Quote, 'lines' | 'config'> {
  config: QuoteConfig;
  totals: QuoteTotals;
  lines: QuoteLineView[];
}

export interface ReadRequest {
  customer: string;
  contact: string | null;
  email: string | null;
  phone: string | null;
  lines: RequestLine[];
  doubts: string[];
}

/** Una hoja de cálculo ya leída en el navegador. */
export interface Sheet { name: string; hidden?: boolean; rows: (string | number | null)[][] }

export interface IntakeFileInfo { name: string; type: string; size: number }

/** Solicitud recibida por el formulario público. */
export interface PublicRequest {
  id: string;
  number: string;
  status: 'nueva' | 'cotizada' | 'descartada';
  createdAt: number;
  customer: string;
  taxId: string;
  contact: string;
  email: string;
  phone: string;
  city: string;
  type: QuoteType;
  neededBy: string;
  notes: string;
  lines: RequestLine[];
  files: IntakeFileInfo[];
  taskKey: string | null;
  closedBy: string | null;
  /** Fecha en que el cliente autorizó el uso de sus datos. */
  consentAt: number;
}

export interface MissingPrice extends RequestLine {
  quoteId: string; number: string; customer: string; lineId: string; item: CatalogItem | null; supplier: string; requestedAt: number | null;
}

export interface FollowupDue extends QuoteSummary { due: number; overdue: boolean }

export interface QuotesState { user: QuoteUser; users: QuotePerson[]; config: QuoteConfig; ai: boolean; aiUsed: number; products: number }
