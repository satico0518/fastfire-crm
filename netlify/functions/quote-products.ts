import { firebaseDb } from '../lib/firebase';
import { Store } from '../lib/store';
import { handleSuggest, publicProducts, type Suggestion } from '../lib/suggest';

// Se consulta con cada pausa al escribir: así no se descarga el catálogo de la base cada vez.
const FRESH = 60_000;
let saved: { at: number; products: Promise<Suggestion[]> } | null = null;

const products = (): Promise<Suggestion[]> => {
  if (!saved || Date.now() - saved.at > FRESH) {
    const next = { at: Date.now(), products: publicProducts(new Store(firebaseDb(), Date.now)) };
    next.products.catch(() => { if (saved === next) saved = null; });
    saved = next;
  }
  return saved.products;
};

/** Pública: autocompletado del formulario de solicitud de cotización. */
export default async (req: Request): Promise<Response> => {
  try {
    return await handleSuggest(req, products);
  } catch (e) {
    console.error(e);
    return Response.json({ products: [] }, { status: 500 });
  }
};

export const config = {
  path: '/api/quote-products',
  rateLimit: { windowLimit: 90, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
