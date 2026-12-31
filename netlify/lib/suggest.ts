import { equivalentsOf, normalize, parse } from '../../src/utils/quotes/normalizer';
import { unitText } from '../../src/utils/quotes/pricing';
import type { Store } from './store';

export interface Suggestion { name: string; unit: string }

const MAX = 20;
const json = (status: number, data: unknown): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

/** Lo único del catálogo que puede salir a la página pública: nombre y unidad. Sin precios, códigos, marcas, proveedores ni sinónimos. */
export async function publicProducts(store: Store): Promise<Suggestion[]> {
  const { publicRequests, publicSuggestions } = await store.config();
  if (!publicRequests || !publicSuggestions) return [];
  const names = new Map((await store.catalog()).map((i) => [normalize(i.description), { name: i.description, unit: unitText(i.unit) }]));
  return [...names.values()].sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
}

/** Productos que tienen todas las palabras escritas, aunque la última esté a medias. "sprinkler" encuentra "rociador". */
export function suggest(query: string, products: Suggestion[]): Suggestion[] {
  const q = query.slice(0, 80);
  if (normalize(q).length < 3) return [];
  const known = parse(q).words;
  const words = normalize(q).split(' ').filter((w) => !['de', 'del', 'la', 'el', 'en', 'para', 'con', 'y', 'a', 'x'].includes(w))
    .map((w) => [w, ...equivalentsOf(w), ...[...parse(w).words].filter((k) => known.has(k))]);
  const has = (text: string[], forms: string[]) => forms.some((f) => text.some((t) => t.startsWith(f)));
  const found = products.flatMap((p) => {
    const text = [...normalize(p.name).split(' '), ...parse(p.name).words];
    return words.length && words.every((w) => has(text, w)) ? [{ p, first: has(text.slice(0, 1), words[0]!) }] : [];
  });
  return [...found.filter((f) => f.first), ...found.filter((f) => !f.first)].slice(0, MAX).map((f) => f.p);
}

/** Pública, sin sesión y de solo lectura. */
export async function handleSuggest(req: Request, products: () => Promise<Suggestion[]>): Promise<Response> {
  if (req.method !== 'GET') return json(405, { error: 'Solicitud no válida' });
  return json(200, { products: suggest(new URL(req.url).searchParams.get('q') ?? '', await products()) });
}
