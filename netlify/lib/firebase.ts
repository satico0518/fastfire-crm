import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import type { Db } from './db';

function app() {
  const [existing] = getApps();
  if (existing) return existing;
  const databaseURL = process.env.FIREBASE_DATABASE_URL ?? process.env.VITE_FIREBASE_DATABASE_URL;
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID;
  // Con los emuladores de Firebase no hace falta cuenta de servicio.
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST) return initializeApp({ databaseURL, projectId });
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw || !databaseURL) throw new Error('Faltan FIREBASE_SERVICE_ACCOUNT o FIREBASE_DATABASE_URL en Netlify');
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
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
