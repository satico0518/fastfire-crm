import type { QuoteType, RequestLine } from '../../interfaces/Quote';
import { QuoteError } from './error';

/** Reglas del formulario público. Las usan la página y el servidor, que siempre vuelve a validar. */
export const INTAKE = { maxFiles: 3, maxBytes: 4 * 1024 * 1024, maxLines: 100, perIpPerDay: 20, perDay: 150 };
export const INTAKE_FILES = '.xlsx,.csv,.pdf,.png,.jpg,.jpeg,.webp';

export interface IntakeFile { name: string; type: string; data: Buffer | Uint8Array }
export interface IntakeData {
  id: string; customer: string; taxId: string; contact: string; email: string; phone: string; city: string;
  type: QuoteType; neededBy: string; notes: string; lines: RequestLine[];
}

const TYPES: Record<string, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', pdf: 'application/pdf',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
};

const startsWith = (d: Uint8Array, bytes: number[], at = 0): boolean => bytes.every((b, i) => d[at + i] === b);
const SIGNATURE: Record<string, (d: Uint8Array) => boolean> = {
  xlsx: (d) => startsWith(d, [0x50, 0x4b, 0x03, 0x04]),
  csv: (d) => !d.includes(0),
  pdf: (d) => startsWith(d, [0x25, 0x50, 0x44, 0x46, 0x2d]),
  png: (d) => startsWith(d, [0x89, 0x50, 0x4e, 0x47]),
  jpg: (d) => startsWith(d, [0xff, 0xd8, 0xff]),
  jpeg: (d) => startsWith(d, [0xff, 0xd8, 0xff]),
  webp: (d) => startsWith(d, [0x52, 0x49, 0x46, 0x46]) && startsWith(d, [0x57, 0x45, 0x42, 0x50], 8),
};

/** Acepta el archivo solo si su contenido corresponde a la extensión. No lo abre ni lo interpreta. */
export function checkFile(rawName: string, data: Uint8Array): IntakeFile {
  // eslint-disable-next-line no-control-regex
  const name = rawName.replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>:"|?*]/g, '').trim().slice(-120);
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  const type = TYPES[extension];
  if (!type) throw new QuoteError('Formato no admitido: usa Excel (.xlsx), CSV, PDF o una imagen');
  if (!data.length || !SIGNATURE[extension]!(data)) throw new QuoteError(`El archivo "${name}" está vacío, dañado o no es del tipo que indica su nombre`);
  return { name, type, data };
}

/** Deja una sola línea, sin caracteres de control y con largo máximo. */
const text = (v: unknown, max: number): string =>
  // eslint-disable-next-line no-control-regex
  (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, max);

export function readIntake(body: Record<string, unknown>, today: string): IntakeData {
  const need = (value: string, message: string): string => { if (!value) throw new QuoteError(message); return value; };
  const id = typeof body.id === 'string' && /^[0-9a-f-]{36}$/.test(body.id) ? body.id : need('', 'Solicitud no válida. Recarga la página');
  const email = text(body.email, 120);
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) throw new QuoteError('Escribe un correo válido');
  if (body.type !== 'obra' && body.type !== 'diseno' && body.type !== 'mantenimiento' && body.type !== 'suministro') throw new QuoteError('Elige el tipo de trabajo');
  if (body.consent !== true) throw new QuoteError('Falta autorizar el uso de tus datos');
  const neededBy = text(body.neededBy, 10);
  if (neededBy && (!/^\d{4}-\d\d-\d\d$/.test(neededBy) || neededBy < today)) throw new QuoteError('La fecha en que lo necesitas debe ser de hoy en adelante');
  const rows = Array.isArray(body.lines) ? body.lines : [];
  if (rows.length > INTAKE.maxLines) throw new QuoteError(`Escribe máximo ${INTAKE.maxLines} productos. Si son más, adjunta un Excel`);
  const lines = rows.flatMap((r: unknown) => {
    const row = (r ?? {}) as Record<string, unknown>;
    const description = text(row.description, 300);
    const quantity = Number(row.quantity);
    return description ? [{ description, quantity: quantity > 0 && quantity < 1e9 ? quantity : 0, unit: text(row.unit, 20) }] : [];
  });
  return {
    id, customer: need(text(body.customer, 150), 'Escribe el nombre de la empresa o cliente'), taxId: text(body.taxId, 30),
    contact: need(text(body.contact, 100), 'Escribe el nombre de contacto'), email, phone: need(text(body.phone, 40), 'Escribe un teléfono'),
    city: need(text(body.city, 80), 'Escribe la ciudad'), type: body.type, neededBy, notes: text(body.notes, 2000), lines,
  };
}
