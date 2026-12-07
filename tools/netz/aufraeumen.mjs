#!/usr/bin/env node
// Räumt behaltene Testnachrichten auf den öffentlichen Brokern ab: alles unter k7qx3v/t…/… (Tests des Nikolaus-Funks) und
// unter k7qx3v/b1/t…/… (Test-Bestenlisten). Echte Aushänge (k7qx3v/1/…) und die echte Bestenliste (k7qx3v/b1/solo …)
// werden nie angefasst. Hintergrund: EMQX liefert Behaltenes seit Dezember 2026 ohne Retain-Flag, ältere Testläufe haben
// dort deshalb Reste hinterlassen.
//   node tools/netz/aufraeumen.mjs [--dry]
import { load, sleep } from './setup.mjs';

const { MqttConnection } = await load('net/mqtt.js');
const { BROKERS: MAIN, RESERVE } = await load('net/relay.js');
const BROKERS = [...MAIN, ...RESERVE];
const dry = process.argv.includes('--dry');
const isTest = (t) => /^k7qx3v\/t[a-z0-9]+\//.test(t) || /^k7qx3v\/b1\/t[a-z0-9]+\//.test(t) || /^k7qx3v\/probe\//.test(t);
let total = 0;
for (const b of BROKERS) {
  try {
    const c = new MqttConnection(b.url, { keepalive: 20, connectTimeout: 9000 });
    await c.open();
    const found = new Set();
    c.on('message', (m) => { if (m.payload.length && isTest(m.topic)) found.add(m.topic); });
    await c.subscribe(['k7qx3v/#']);
    await sleep(4000);
    // höchstens etwa 8 Nachrichten je Sekunde (EMQX verwirft mehr); nicht während eines laufenden Tests starten
    if (!dry) for (const t of found) { c.publish(t, '', true); await sleep(130); }
    await sleep(800);
    c.close();
    console.log(`${b.url}: ${found.size} Testreste ${dry ? 'gefunden' : 'gelöscht'}`);
    total += found.size;
  } catch (e) { console.log(`${b.url}: ${e.message}`); }
}
console.log(`Zusammen: ${total}`);
process.exit(0);
