/** Lo mínimo que el módulo usa de Realtime Database, para poder probarlo sin Firebase. */
export interface Db {
  get(path: string): Promise<unknown>;
  /** Escribe varias rutas a la vez, todas o ninguna. */
  update(values: Record<string, unknown>): Promise<void>;
  /** `fn` recibe el valor actual (o null) y devuelve el nuevo, o undefined para no cambiar nada. */
  transaction(path: string, fn: (current: unknown) => unknown): Promise<unknown>;
  newKey(path: string): string;
}
