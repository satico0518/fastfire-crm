import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/** Recorre todo lo que carga una página, siguiendo sus import. */
function graph(entry: string): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (files.has(file)) return;
    files.add(file);
    if (!/\.tsx?$/.test(file)) return;
    const source = readFileSync(file, 'utf8').replace(/import type [^;]+;/g, '');
    for (const m of source.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
      const name = m[1]!;
      if (!name.startsWith('.')) { packages.add(name); continue; }
      const base = resolve(dirname(file), name);
      const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((p) => /\.\w+$/.test(p) && existsSync(p));
      assert.ok(found, `no encontré ${name} desde ${file}`);
      visit(found);
    }
  };
  visit(resolve(entry));
  return { files, packages };
}

test('la página pública no carga Firebase, sesión, datos ni rutas del CRM', () => {
  const { files, packages } = graph('src/publico/solicitud.tsx');
  assert.ok(files.size > 3);
  assert.deepEqual([...files].filter((f) => /src\/(firebase|stores|services|router|pages|components)\//.test(f)), []);
  assert.deepEqual([...packages].filter((p) => /firebase|router|zustand/.test(p)), []);
  // El mismo recorrido sí los encuentra en el CRM: la prueba sabe detectarlos.
  assert.ok([...graph('src/main.tsx').packages].some((p) => p.startsWith('firebase/')));
});
