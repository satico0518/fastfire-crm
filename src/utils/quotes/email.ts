import type { QuoteView } from '../../interfaces/Quote';

const base64 = (text: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const wrap = (b64: string): string => b64.replace(/.{76}/g, '$&\r\n');
const address = (s: string): string => (/^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/.test(s) ? s : '');

export const quoteFileName = (q: Pick<QuoteView, 'number' | 'version' | 'customer' | 'status'>): string => {
  const customer = q.customer.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().slice(0, 50).trim();
  return `${q.number} v${q.version} ${customer}${q.status === 'borrador' || q.status === 'por_aprobar' ? ' BORRADOR' : ''}`;
};

/** Correo listo para revisar y enviar desde el programa de correo. El CRM no lo envía. */
export function buildEmail(q: QuoteView, files: { name: string; type: string; base64: string }[]): string {
  const text = [
    'Buen día.', '', `Adjuntamos la cotización ${q.number}, versión ${q.version}, para ${q.customer}.`,
    ...(q.route === 'B' ? ['', 'Se elaboró con base en el cuadro de cantidades remitido por ustedes, sin validación de diseño por parte de Fast Fire.'] : []),
    '', `Validez de la oferta: ${q.config.validityDays} días.`, '', 'Quedamos atentos a sus comentarios.', '', 'Fast Fire de Colombia',
  ].join('\r\n');
  const edge = `=_cotizacion_${q.number}_${q.version}`;
  const to = address(q.email ?? '');
  const cc = address(q.config.directorEmail);
  return [
    'X-Unsent: 1', ...(to ? [`To: ${to}`] : []), ...(cc ? [`Cc: ${cc}`] : []), `Subject: =?UTF-8?B?${base64(`Cotización ${q.number} - Fast Fire`)}?=`,
    'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${edge}"`, '',
    `--${edge}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', wrap(base64(text)),
    ...files.flatMap((f) => [
      `--${edge}`, `Content-Type: ${f.type}; name="${f.name}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${f.name}"`, '', wrap(f.base64),
    ]),
    `--${edge}--`, '',
  ].join('\r\n');
}
