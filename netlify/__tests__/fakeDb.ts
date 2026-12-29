import type { Db } from '../lib/db';

type Node = Record<string, unknown>;
const copy = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
/** Como Firebase: descarta null y objetos o listas vacías, y rechaza undefined. */
function prune(v: unknown): unknown {
  if (v === undefined) throw new Error('Firebase no acepta undefined');
  if (v === null || typeof v !== 'object') return v;
  const entries = Object.entries(v).map(([k, x]) => {
    if (/[.#$[\]/]/.test(k)) throw new Error(`Clave no válida: ${k}`);
    return [k, prune(x)] as const;
  }).filter(([, x]) => x !== null);
  if (!entries.length) return null;
  return Array.isArray(v) ? entries.map(([, x]) => x) : Object.fromEntries(entries);
}

export class FakeDb implements Db {
  root: Node = {};
  private n = 0;
  constructor(initial: Node = {}) { this.root = copy(initial); }

  private read(path: string): unknown {
    return path.split('/').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Node)[k] : null), this.root) ?? null;
  }
  private write(path: string, value: unknown): void {
    const keys = path.split('/');
    const last = keys.pop()!;
    let node = this.root;
    for (const k of keys) node = (node[k] ??= {}) as Node;
    const v = prune(value);
    if (v === null) delete node[last]; else node[last] = copy(v);
  }
  async get(path: string) { return copy(this.read(path)); }
  async update(values: Record<string, unknown>) { for (const [p, v] of Object.entries(values)) this.write(p, v); }
  async transaction(path: string, fn: (current: unknown) => unknown) {
    fn(null); // Firebase puede llamar primero con null aunque haya un dato
    const v = fn(copy(this.read(path)));
    if (v !== undefined) this.write(path, v);
    return copy(this.read(path));
  }
  newKey() { return `k${String(++this.n).padStart(5, '0')}`; }
}
