import { handle } from '../lib/app';
import { extractRequest } from '../lib/extractor';
import { blobFiles } from '../lib/files';
import { firebaseDb, verifyToken } from '../lib/firebase';

export default async (req: Request): Promise<Response> => {
  try {
    return await handle(req, {
      db: firebaseDb(),
      files: blobFiles(),
      verify: verifyToken,
      extract: process.env.ANTHROPIC_API_KEY ? (input, reserve) => extractRequest(input, reserve) : null,
    });
  } catch (e) {
    console.error(e); // configuración incompleta en Netlify
    return Response.json({ error: 'El módulo de cotizaciones no está configurado en el servidor' }, { status: 500 });
  }
};

export const config = { path: '/api/quotes' };
