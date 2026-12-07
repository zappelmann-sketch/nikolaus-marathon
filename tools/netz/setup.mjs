// Gemeinsame Vorbereitung für die Netz-Tests in Node: Die Spielmodule importieren 'three' (über build.js → PAL).
// Im Browser löst das die Importmap auf, hier biegen wir es auf die mitgelieferte Datei in docs/vendor um.
// Danach lassen sich docs/js/net/*.js und docs/js/game/session.js unverändert in Node laden.
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
export const DOCS = path.join(ROOT, 'docs');
const THREE_URL = pathToFileURL(path.join(DOCS, 'vendor', 'three.module.min.js')).href;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three') return { url: THREE_URL, shortCircuit: true, format: 'module' };
    return next(specifier, context);
  },
});

/** Modul aus docs/js laden, z. B. await load('net/index.js'). */
export const load = (rel) => import(pathToFileURL(path.join(DOCS, 'js', rel)).href);

export const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
export const rand = (n = 6) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
