/**
 * Crea usuarios y datos ficticios en un proyecto de Firebase de PRUEBAS.
 *
 *   node pruebas/sembrar.mjs <clave-de-servicio.json> <url-de-la-base> <id-del-proyecto>
 *
 * Se detiene si la base ya tiene datos o si la clave es de otro proyecto, para no tocar producción.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';

const stop = (message) => {
  console.error(message);
  process.exit(1);
};

const [keyFile, databaseURL, projectId] = process.argv.slice(2);
if (!keyFile || !databaseURL || !projectId) stop('Uso: node pruebas/sembrar.mjs <clave-de-servicio.json> <url-de-la-base> <id-del-proyecto>');

const key = JSON.parse(readFileSync(keyFile, 'utf8'));
if (key.project_id !== projectId) stop(`La clave es del proyecto "${key.project_id}", no de "${projectId}". No se hizo nada.`);
const host = new URL(databaseURL).hostname;
if (!host.startsWith(`${projectId}-default-rtdb.`) && host !== `${projectId}.firebaseio.com`) stop('La URL de la base no corresponde a ese proyecto. No se hizo nada.');

const emulated = Boolean(process.env.FIREBASE_DATABASE_EMULATOR_HOST);
const app = initializeApp(emulated ? { projectId, databaseURL } : { credential: cert(key), databaseURL });
const db = getDatabase(app);
if ((await db.ref().limitToFirst(1).get()).exists()) stop('La base ya tiene datos. Usa una base vacía. No se hizo nada.');

const people = [
  ['gerencia', 'Gerencia', ['ADMIN']],
  ['auxiliar1', 'Auxiliar Uno', ['QUOTES', 'TYG']],
  ['comercial', 'Comercial', ['QUOTES', 'TYG']],
];
const values = {};
const access = [];
const group = 'grupo-cotizaciones';
for (const [name, firstName, permissions] of people) {
  const email = `${name}@prueba.example.com`;
  const password = randomBytes(9).toString('base64url');
  const { uid } = await getAuth(app).createUser({ email, password });
  values[`users/${uid}`] = { id: uid, key: uid, firstName, lastName: 'Prueba', email, isActive: true, permissions, workgroupKeys: [group] };
  access.push({ correo: email, clave: password, uid });
}
values[`workgroups/${group}`] = {
  id: group, key: group, name: 'Cotizaciones (prueba)', color: '#0a84ff', isActive: true, isPrivate: false, memberKeys: access.map((a) => a.uid),
};
values['projects/proyecto-prueba'] = { id: 'proyecto-prueba', key: 'proyecto-prueba', name: 'Proyecto de prueba', location: 'Bogotá', status: 'TODO', createdDate: Date.now(), createdByUserId: access[0].uid };
await db.ref().update(values);

console.log('Listo. Guarda estas claves, no se vuelven a mostrar:');
console.table(access.map(({ correo, clave }) => ({ correo, clave })));
process.exit(0);
