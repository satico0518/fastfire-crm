import assert from 'node:assert/strict';
import { matchLine } from '../../src/utils/quotes/normalizer';
import { CONFIG } from '../../src/utils/quotes/pricing';
import { handleSuggest, publicProducts } from '../lib/suggest';
import { Store } from '../lib/store';
import { FakeDb } from './fakeDb';
import { CATALOG } from './sample';

const setup = (config: object) => {
  const items = CATALOG.map((i) => ({ ...i, supplier: 'PROVEEDOR SECRETO', brand: 'MARCA SECRETA', synonyms: ['nombre de otro cliente'] }));
  const store = new Store(new FakeDb({ quoteConfig: { ...CONFIG, ...config }, quoteCatalog: Object.fromEntries(items.map((i) => [i.code, i])) }), Date.now);
  return async (q: string, method = 'GET') => {
    const r = await handleSuggest(new Request(`http://x/api/quote-products?q=${encodeURIComponent(q)}`, { method }), () => publicProducts(store));
    return { status: r.status, text: await r.text() };
  };
};
const names = (r: { text: string }) => (JSON.parse(r.text).products as { name: string }[]).map((p) => p.name);

test('sugiere mientras se escribe y solo entrega nombre y unidad', async () => {
  const ask = setup({ publicSuggestions: true });
  const r = await ask('tubo sch 10');
  assert.ok(names(r).length >= 2);
  assert.deepEqual(Object.keys(JSON.parse(r.text).products[0]).sort(), ['name', 'unit']);
  assert.equal(JSON.parse(r.text).products[0].unit, 'ml');
  assert.doesNotMatch(r.text, /SECRET|EJ-00|price|cliente/);
  assert.deepEqual(names(await ask('nombre de otro cliente')), []);
  assert.deepEqual(names(await ask('sprink')), names(await ask('sprinkler')));
  assert.ok(names(await ask('sprinkler')).every((n) => /rociador/i.test(n)) && names(await ask('sprinkler')).length > 0);
  assert.ok(names(await ask('tuberia sch 10 4"')).every((n) => n.includes('4"')));
  assert.deepEqual(names(await ask('tu')), [], 'pide al menos 3 letras');
  assert.equal((await ask('tubo', 'POST')).status, 405);
});

test('lo elegido en la lista se reconoce solo al cotizar', async () => {
  for (const name of names(await setup({ publicSuggestions: true })('tuberia'))) {
    assert.equal(matchLine({ description: name, quantity: 1, unit: 'ml' }, CATALOG).status, 'auto', name);
  }
});

test('apagado, o con el formulario cerrado, no entrega nada', async () => {
  assert.deepEqual(names(await setup({ publicSuggestions: false })('tuberia')), []);
  assert.deepEqual(names(await setup({ publicSuggestions: true, publicRequests: false })('tuberia')), []);
});
