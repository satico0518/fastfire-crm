import type { CatalogItem, Match, RequestLine } from '../../interfaces/Quote';

export const REVIEW_THRESHOLD = 0.45;

const STOPWORDS = new Set(['de', 'del', 'la', 'el', 'en', 'para', 'con', 'tipo', 'y', 'a', 'al', 'x']);

/** Palabras que en este oficio nombran lo mismo. */
const EQUIVALENT: Record<string, string> = {
  sprinkler: 'rociador', splinker: 'rociador',
  colgante: 'pendent', pendiente: 'pendent', montante: 'upright', lateral: 'sidewall',
  tubo: 'tuberia', tub: 'tuberia',
  multiproposito: 'abc', multiusos: 'abc', // extintores
  // Abreviaturas del listado de la empresa.
  valv: 'valvula', val: 'valvula', ranu: 'ranurad', ros: 'roscad', rosc: 'roscad', reducida: 'red', reducido: 'red', bush: 'buje', bushing: 'buje',
};

/** Lo que podría querer decir una palabra a medias: "sprink" va a ser "sprinkler", que es rociador. */
export const equivalentsOf = (start: string): string[] =>
  start.length < 3 ? [] : Object.entries(EQUIVALENT).filter(([k]) => k.startsWith(start)).map(([, v]) => v);

const DN_INCHES: Record<string, number> = {
  15: 0.5, 20: 0.75, 25: 1, 32: 1.25, 40: 1.5, 50: 2, 65: 2.5, 80: 3, 100: 4, 125: 5, 150: 6, 200: 8, 250: 10, 300: 12,
};

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/½/g, ' 1/2').replace(/¼/g, ' 1/4').replace(/¾/g, ' 3/4')
    .replace(/[°º]/g, '°')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[”“″¨]|''|´´|``|\bpulgadas?\b|\bpulg?\b\.?/g, '"')
    .replace(/(\d)\s+"/g, '$1"')
    .replace(/(\d\/\d)\s*(?=k\d)/g, '$1" ')
    // En el listado 2,1/2" y 2.1/2" son 2 1/2".
    .replace(/(\d)\s*[.,]\s*(\d+\/\d)/g, '$1 $2')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\ba[.,]\s?c\b[.,]?/g, ' acero carbon ').replace(/\bh[.,]\s?d\b[.,]?/g, ' hierro ductil ')
    .replace(/\bs\/\s?codo/g, 'semicodo').replace(/\bul\s*\/\s*fm(?=\d)/g, 'ul/fm ')
    .replace(/[^a-z0-9"°\/\-.= ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface Parsed {
  /** Datos técnicos que nunca se pueden intercambiar: diámetro, cédula, K, temperatura... */
  attrs: Map<string, string>;
  words: Set<string>;
}

const inches = (whole: string | undefined, num?: string, den?: string): number =>
  Number(whole ?? 0) + (num ? Number(num) / Number(den) : 0);

/** El listado se compara entero contra cada ítem: sin esto, 100 ítems tardarían varios segundos. */
const parsed = new Map<string, Parsed>();
export function parse(text: string): Parsed {
  const known = parsed.get(text);
  if (known) return known;
  if (parsed.size > 10_000) parsed.clear();
  const p = read(text);
  parsed.set(text, p);
  return p;
}

function read(text: string): Parsed {
  let rest = ` ${normalize(text)} `;
  const found = new Map<string, string[]>();
  const take = (key: string, re: RegExp, value: (m: string[]) => string) => {
    rest = rest.replace(re, (...m) => {
      found.set(key, [...(found.get(key) ?? []), value(m as string[])]);
      return ' ';
    });
  };
  // El orden importa: cédula, K y presión salen antes que el diámetro para que
  // 'K5.6 1/2"' no se lea como 6-1/2" ni 'SCH 40 1/2"' como 40-1/2".
  take('cédula', /\b(?:sch|schedule|cedula|ced)[\s.\-=]*(\d+)\b/g, (m) => m[1]!);
  take('factor K', /\bk[\s\-=]*(\d+(?:\.\d+)?)\b/g, (m) => String(Number(m[1])));
  // 'Codo 90°' es un ángulo, no una temperatura.
  take('ángulo', /\b(90|45|22\.5|22 1\/2|11\.25)\s*(?:°|grados)(?!\s*[cf]\b)/g, (m) => (m[1] === '22 1/2' ? '22.5' : m[1]!));
  take('temperatura', /(\d+(?:\.\d+)?)\s*(?:°\s*|grados\s*)([cf])?\b/g, (m) =>
    `${Math.round(m[2] === 'f' ? ((Number(m[1]) - 32) * 5) / 9 : Number(m[1]))} °C`);
  take('temperatura', /\b(\d{2,3})\s?([cf])\b/g, (m) =>
    `${Math.round(m[2] === 'f' ? ((Number(m[1]) - 32) * 5) / 9 : Number(m[1]))} °C`);
  take('clase', /\bclase\s+(\d+|i{1,3}|iv|v)\b/g, (m) => ({ i: '1', ii: '2', iii: '3', iv: '4', v: '5' })[m[1]!] ?? m[1]!);
  for (const [u, written] of [['gpm'], ['psi'], ['hp'], ['kw'], ['lb', 'lb|libra'], ['kg', 'kg|kilo|kilogramo'], ['mm']] as const) {
    take(u, new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:${written ?? u})s?\\b`, 'g'), (m) => String(Number(m[1])));
  }
  take('diámetro', /\bdn\s*(\d+)\b/g, (m) => String(DN_INCHES[m[1]!] ?? `DN${m[1]}`));
  // Reducciones: 4x2" equivale a 4"x2".
  const size = '(?:\\d+[\\s\\-]+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?)';
  rest = rest.replace(new RegExp(`(${size})\\s*x\\s*(?=${size}")`, 'g'), '$1" x ');
  take('diámetro', /(?<![\d.\/])(?:(\d+)[\s\-]+)?(\d+)\/([1-9]\d*)"/g, (m) => String(inches(m[1], m[2], m[3])));
  take('diámetro', /(?<![\d.\/])(\d+(?:\.\d+)?)"/g, (m) => String(Number(m[1])));

  const attrs = new Map([...found].map(([k, v]) => [k, v.sort().join(' x ')] as const));
  const words = new Set(
    rest
      .replace(/["°=]/g, ' ')
      .split(/[\s\/]+/)
      .map((t) => t.replace(/^[.\-]+|[.\-]+$/g, ''))
      .filter((t) => t && !STOPWORDS.has(t))
      // plurales y género: rociadores -> rociador, ranurado/ranurada -> ranurad
      .map((t) => (t.length > 4 ? t.replace(/(?<=[rldn])es$|s$/, '') : t))
      .map((t) => EQUIVALENT[t] ?? t)
      .map((t) => (t.length > 5 ? t.replace(/[ao]$/, '') : t)),
  );
  return { attrs, words };
}

const tokens = (p: Parsed): Set<string> =>
  new Set([...p.words, ...[...p.attrs].map(([k, v]) => `${k}:${v}`)]);

/** Diferencias técnicas entre lo pedido y el producto, en palabras para quien revisa. */
export function differences(description: string, item: CatalogItem): { conflicts: string[]; notes: string[] } {
  const a = parse(description).attrs;
  const b = parse(item.description).attrs;
  const conflicts: string[] = [];
  const notes: string[] = [];
  for (const [k, v] of b) {
    if (!a.has(k)) notes.push(`El cliente no indicó ${k}; el producto es ${v}`);
    else if (a.get(k) !== v) conflicts.push(`${k}: pidió ${a.get(k)}, el producto es ${v}`);
  }
  for (const [k, v] of a) if (!b.has(k)) notes.push(`Pidió ${k} ${v} y el catálogo no lo indica`);
  return { conflicts, notes };
}

export function score(description: string, item: CatalogItem): { score: number; exact: boolean } {
  const input = normalize(description);
  if (!input) return { score: 0, exact: false };
  if (input === normalize(item.code)) return { score: 1, exact: true };
  const p = parse(description);
  const pt = tokens(p);
  let best = 0;
  for (const name of [item.description, ...item.synonyms]) {
    if (input === normalize(name)) return { score: 1, exact: true };
    const q = parse(name);
    const qt = tokens(q);
    if (!pt.size || !qt.size) continue;
    let common = 0;
    for (const t of pt) if (qt.has(t)) common++;
    const s = (2 * common) / (pt.size + qt.size);
    // Todas las palabras y todos los datos técnicos coinciden, en cualquier orden.
    if (s === 1) return { score: 1, exact: true };
    const conflict = [...p.attrs].some(([k, v]) => q.attrs.has(k) && q.attrs.get(k) !== v);
    best = Math.max(best, conflict ? s * 0.4 : s);
  }
  return { score: best, exact: false };
}

/**
 * Solo aprueba solo ('auto') si no sobra ni falta ninguna palabra ni dato técnico.
 * Un parecido alto no basta: 'SCH 40' y 'SCH 10' difieren en una sola palabra.
 */
export function matchLine(line: RequestLine, catalog: CatalogItem[]): Match {
  const ranked = catalog
    .map((item) => ({ item, ...score(line.description, item) }))
    .sort((a, b) => b.score - a.score || Number(b.exact) - Number(a.exact));
  const candidates = ranked.slice(0, 5).filter((c) => c.score > 0).map(({ item, score }) => ({ item, score }));
  const top = ranked[0];
  if (!top || top.score < REVIEW_THRESHOLD) {
    return { line, status: 'sin_match', item: null, score: top?.score ?? 0, candidates };
  }
  // Dos productos igual de exactos: lo decide una persona.
  const unique = ranked.filter((c) => c.exact).length === 1;
  return { line, status: top.exact && unique ? 'auto' : 'revisar', item: top.item, score: top.score, candidates };
}

/**
 * Guarda la corrección humana como sinónimo. Devuelve false, sin guardar, si los datos
 * técnicos se contradicen: un reemplazo puntual no debe volverse regla.
 */
export function learn(item: CatalogItem, description: string): boolean {
  if (!normalize(description) || differences(description, item).conflicts.length) return false;
  if (!item.synonyms.some((s) => normalize(s) === normalize(description))) item.synonyms.push(description);
  return true;
}
