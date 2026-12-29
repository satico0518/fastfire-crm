import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import type { Db } from './db';

/** Compara el nombre completo: "crm" no debe aceptar la base de "crm-test". */
export function isDatabaseOf(projectId: string, databaseURL: string): boolean {
  const host = new URL(databaseURL).hostname;
  return host.startsWith(`${projectId}-default-rtdb.`) || host === `${projectId}.firebaseio.com`;
}

function app() {
  const [existing] = getApps();
  if (existing) return existing;
  const databaseURL = process.env.FIREBASE_DATABASE_URL ?? process.env.VITE_FIREBASE_DATABASE_URL;
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID;
  // Con los emuladores de Firebase no hace falta cuenta de servicio.
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST) return initializeApp({ databaseURL, projectId });
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw || !databaseURL) throw new Error('Faltan FIREBASE_SERVICE_ACCOUNT o FIREBASE_DATABASE_URL en Netlify');
  const account = JSON.parse(raw) as { project_id?: string };
  // Evita que el sitio de pruebas use la base de producción, o al revés, por una variable mal puesta.
  if (!projectId || account.project_id !== projectId || !isDatabaseOf(projectId, databaseURL)) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT, la base de datos y VITE_FIREBASE_PROJECT_ID deben ser del mismo proyecto');
  }
  return initializeApp({ credential: cert(account as ServiceAccount), databaseURL });
}

export async function verifyToken(token: string): Promise<string | null> {
  try {
    const decoded = await getAuth(app()).verifyIdToken(token);
    // Los formatos públicos usan sesiones anónimas: aquí no sirven.
    return decoded.firebase?.sign_in_provider === 'anonymous' ? null : decoded.uid;
  } catch (e) {
    if (String((e as { code?: string }).code).startsWith('auth/')) return null;
    throw e;
  }
}

export function firebaseDb(): Db {
  const db = getDatabase(app());
  return {
    get: async (path) => (await db.ref(path).get()).val(),
    update: (values) => db.ref().update(values),
    newKey: (path) => db.ref(path).push().key!,
    transaction: async (path, fn) => {
      const r = await db.ref(path).transaction(fn, undefined, false);
      return r.snapshot.val();
    },
  };
}
