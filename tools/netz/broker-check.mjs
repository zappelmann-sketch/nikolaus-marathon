#!/usr/bin/env node
// Erkundung der öffentlichen MQTT-Broker: erreichbar? Wie schnell? Liefern sie behaltene Nachrichten (Retain) über
// Wildcard-Abos mit gesetztem Retain-Flag aus? Löscht eine leere behaltene Nachricht? Kommt der Last Will an?
// Räumt alle eigenen behaltenen Nachrichten wieder ab.
//   node tools/netz/broker-check.mjs [--runs 3] [url …]
import { load, sleep, rand } from './setup.mjs';

const { MqttConnection } = await load('net/mqtt.js');
const args = process.argv.slice(2);
const runs = Number(args[args.indexOf('--runs') + 1]) || 1;
const CANDIDATES = args.filter((a) => a.startsWith('wss://'));
if (!CANDIDATES.length) CANDIDATES.push('wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081', 'wss://mqtt.eclipseprojects.io/mqtt');

const t0 = () => performance.now();
const td = new TextDecoder();

function waitFor(conn, pred, ms) {
  return new Promise((resolve) => {
    const to = setTimeout(() => { off(); resolve(null); }, ms);
    const off = conn.on('message', (m) => { if (pred(m)) { clearTimeout(to); off(); resolve(m); } });
  });
}

async function check(url) {
  const base = `k7qx3v/probe/${rand(8)}`;
  const r = { url, ok: false, connectMs: null, liveMs: null, retainWildcard: false, retainFlag: false, deleteWorks: false, willMs: null, rttMs: null, burst: null, big: false, error: null };
  const conns = [];
  const mk = async (opts = {}) => { const c = new MqttConnection(url, { keepalive: 20, connectTimeout: 9000, ...opts }); conns.push(c); await c.open(); return c; };
  try {
    let s = t0();
    const a = await mk();
    r.connectMs = Math.round(t0() - s);
    const b = await mk();
    await a.subscribe([`${base}/#`]);

    // Live-Zustellung und Laufzeit
    s = t0();
    const pLive = waitFor(a, (m) => m.topic === `${base}/x/1`, 6000);
    b.publish(`${base}/x/1`, 'r1', true);
    const live = await pLive;
    if (live) { r.liveMs = Math.round(t0() - s); r.liveRetainFlag = live.retain; }

    // Retain über Wildcard-Abo, Flag muss gesetzt sein
    const c = await mk();
    const pRet = waitFor(c, (m) => m.topic === `${base}/x/1`, 5000);
    await c.subscribe([`${base}/+/+`]);
    const ret = await pRet;
    r.retainWildcard = !!ret && td.decode(ret.payload) === 'r1';
    r.retainFlag = !!ret && ret.retain === true;

    // Rundlauf-Zeit: 10 Nachrichten an sich selbst
    const times = [];
    for (let i = 0; i < 10; i++) {
      s = t0();
      const p = waitFor(a, (m) => m.topic === `${base}/rtt` && td.decode(m.payload) === String(i), 4000);
      a.publish(`${base}/rtt`, String(i));
      if (await p) times.push(t0() - s);
    }
    if (times.length) r.rttMs = Math.round(times.sort((x, y) => x - y)[Math.floor(times.length / 2)]);

    // 60 Nachrichten am Stück (prüft auch das Zerlegen über Frame-Grenzen), eine davon 2 kB groß
    let got = 0, big = false;
    const offB = a.on('message', (m) => { if (m.topic === `${base}/burst`) { got++; if (m.payload.length === 2000) big = true; } });
    for (let i = 0; i < 60; i++) b.publish(`${base}/burst`, i === 30 ? 'x'.repeat(2000) : 'n' + i);
    await sleep(2500);
    offB();
    r.burst = got;
    r.big = big;

    // Leere behaltene Nachricht löscht
    b.publish(`${base}/x/1`, '', true);
    await sleep(800);
    const d = await mk();
    const pDel = waitFor(d, (m) => m.topic === `${base}/x/1` && m.payload.length > 0, 2500);
    await d.subscribe([`${base}/+/+`]);
    r.deleteWorks = !(await pDel);

    // Last Will: Verbindung hart abbrechen, Will muss bei a ankommen
    const w = await mk({ will: { topic: `${base}/w/1`, payload: '', retain: true }, keepalive: 10 });
    // vorher etwas Behaltenes setzen, das der Will löschen soll
    w.publish(`${base}/w/1`, 'da', true);
    await sleep(500);
    s = t0();
    const pWill = waitFor(a, (m) => m.topic === `${base}/w/1` && m.payload.length === 0, 25000);
    w.drop();
    if (await pWill) r.willMs = Math.round(t0() - s);
    r.ok = true;
  } catch (e) {
    r.error = e.message;
  }
  // aufräumen: alle behaltenen Testnachrichten löschen
  try {
    const live = conns.find((c) => c.connected);
    if (live) { live.publish(`${base}/x/1`, '', true); live.publish(`${base}/w/1`, '', true); await sleep(400); }
  } catch { /* egal */ }
  for (const c of conns) c.close();
  return r;
}

const all = [];
for (let k = 0; k < runs; k++) {
  const res = await Promise.all(CANDIDATES.map((u) => check(u)));
  for (const r of res) { all.push(r); console.log(JSON.stringify(r)); }
}
setTimeout(() => process.exit(0), 300);
