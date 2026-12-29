import { getStore } from '@netlify/blobs';

/** Archivos que adjuntan los clientes. */
export interface Files {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Buffer | null>;
}

/** Netlify comparte sus almacenes entre producción y pruebas: el proyecto de Firebase en el nombre los separa. */
export function blobFiles(): Files {
  const store = getStore({ name: `solicitudes-${process.env.VITE_FIREBASE_PROJECT_ID}`, consistency: 'strong' });
  return {
    put: async (key, data) => { await store.set(key, new Uint8Array(data).buffer); },
    get: async (key) => {
      const data = await store.get(key, { type: 'arrayBuffer' });
      return data ? Buffer.from(data) : null;
    },
  };
}
