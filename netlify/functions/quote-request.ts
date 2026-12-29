import { blobFiles } from '../lib/files';
import { firebaseDb } from '../lib/firebase';
import { handleIntake } from '../lib/intake';

/** Pública: la usa el formulario de solicitud de cotización, sin sesión. */
export default async (req: Request, context: { ip: string }): Promise<Response> => {
  try {
    return await handleIntake(req, { db: firebaseDb(), files: blobFiles(), ip: context.ip });
  } catch (e) {
    console.error(e);
    return Response.json({ error: 'El formulario no está disponible en este momento' }, { status: 500 });
  }
};

export const config = {
  path: '/api/quote-request',
  // Netlify corta los abusos antes de ejecutar la función. El tope diario lo lleva el servidor.
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
