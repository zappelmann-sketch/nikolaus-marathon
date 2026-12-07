// Testspieler für den Nikolaus-Funk in Node. Sie benutzen die echten Module aus docs/js/net (dieselbe Lobby, dieselbe
// MultiSession wie im Browser) und spielen automatisch: Runde starten → kurz „spielen“ → Ergebnis melden; der Gastgeber
// schaltet weiter. Jeder Testspieler kann eine eigene, absichtlich falsch gehende Uhr bekommen (skew in ms).
import { load, sleep, rand } from './setup.mjs';

export const net = await load('net/index.js');
export const proto = await load('net/proto.js');
export const { MqttConnection } = await load('net/mqtt.js');
export const { META } = await load('game/rounds/meta.js');
export const { PAL } = await load('core/build.js');
export { sleep, rand };

/** Eigenes Themen-Präfix je Testlauf, damit Tests nie in der echten Lobby auftauchen. */
export const TEST_PREFIX = 'k7qx3v/t' + rand(5);

const errors = [];
const origErr = console.error;
console.error = (...a) => { errors.push(a.map(String).join(' ')); origErr.apply(console, a); };
export const consoleErrors = errors;

let nameN = 0;
const NAMES = ['Test-Klaus', 'Test-Niko', 'Test-Bommel', 'Test-Printe', 'Test-Stiefel', 'Test-Mandel', 'Test-Zimt', 'Test-Rodel'];
export const testName = () => (NAMES[nameN % NAMES.length] + (nameN++ >= NAMES.length ? ' ' + Math.floor(nameN / NAMES.length) : '')).slice(0, 16);

export function mkLobby({ name = testName(), skew = 0, brokers, prefix = TEST_PREFIX } = {}) {
  const color = PAL.players[(nameN * 5) % PAL.players.length];
  return net.createLobby({ name, color, prefix, brokers, clock: () => performance.now() + skew, base: 'http://test.invalid/' });
}

/** Wartet auf ein Ereignis, das pred erfüllt. */
export function waitEvent(em, type, pred = () => true, ms = 15000, label = type) {
  return new Promise((resolve, reject) => {
    const to = setTimeout(() => { off(); reject(new Error(`Zeitüberschreitung: ${label}`)); }, ms);
    const off = em.on(type, (e) => { if (pred(e)) { clearTimeout(to); off(); resolve(e); } });
  });
}
export async function until(fn, ms = 15000, label = 'Bedingung', step = 100) {
  const t0 = Date.now();
  for (;;) {
    let v = false;
    try { v = fn(); } catch { v = false; }
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('Zeitüberschreitung: ' + label);
    await sleep(step);
  }
}

/**
 * Automatischer Mitspieler um eine MultiSession. Zeichnet alle Ereignisse auf.
 *   play: (nr, index) → Punkte; delay: ms Spielzeit nach dem Start; autoNext: Gastgeber schaltet nach so vielen ms weiter
 */
export class Bot {
  /** ready: true = drückt im Warteraum von selbst „Bereit“ (wie ein Mensch, der mitspielen will); false = nie. */
  constructor(session, { skew = 0, play, delay = 600, autoNext = 400, label, ready = true } = {}) {
    this.s = session;
    this.autoReady = ready;
    this.skew = skew;
    this.label = label || session.self.name;
    this.play = play || ((nr) => 40 + ((nr * 7 + this.label.length * 3) % 55));
    this.delay = delay;
    this.autoNext = autoNext;
    this.starts = []; this.ends = []; this.gameEnds = []; this.hosts = []; this.closed = null; this.status = [];
    this.lives = 0;
    this.mute = false; // true = meldet keine Ergebnisse (zum Testen der Frist)
    this._off = [
      session.on('roundStart', (e) => this._onStart(e)),
      session.on('roundEnd', (e) => this._onEnd(e)),
      session.on('gameEnd', (e) => this.gameEnds.push(e)),
      session.on('host', (e) => this.hosts.push(e)),
      session.on('closed', (e) => { this.closed = e; }),
      session.on('status', (e) => this.status.push(e.text)),
      session.on('live', () => this.lives++),
      session.on('roster', () => this._ready()),
    ];
    this._ready();
  }
  _ready() {
    const s = this.s;
    if (this.autoReady && s.setReady && s.state === 'room' && !s.isHost && !s.ready) s.setReady(true);
  }
  now() { return performance.now() + this.skew; }
  _onStart(e) {
    this.starts.push({ ...e, recv: this.now(), realStart: e.startAt != null ? e.startAt - this.skew : null });
    const wait = e.startAt != null ? Math.max(0, e.startAt - this.now()) : 300;
    const nr = e.nr;
    setTimeout(() => {
      if (this.s.state === 'ended') return;
      // Zwischenstände wie eine Runde senden
      let k = 0;
      const iv = setInterval(() => { if (this.s.state === 'ended') { clearInterval(iv); return; } this.s.sendLive({ p: Math.min(1, k / 10), sc: k * 3, f: [k, 0.5, -0.25, 12.345] }); k++; }, 60);
      setTimeout(() => {
        clearInterval(iv);
        if (this.mute || this.s.state === 'ended') return;
        this.s.submitResult(nr, this.play(nr, e.index), { comment: 'Test' });
      }, this.delay);
    }, wait);
  }
  _onEnd(e) {
    this.ends.push(e);
    if (this.s.isHost && this.autoNext != null) setTimeout(() => { if (this.s.isHost && this.s.state !== 'ended') this.s.next(); }, this.autoNext);
  }
  /** Endstand als vergleichbare Zeichenkette (ID:Punkte:Rang, nach ID sortiert). */
  static standKey(standings) {
    return standings.map((x) => `${x.player.id}:${x.total}:${x.rank}`).sort().join(',');
  }
  dispose() { for (const off of this._off) off(); }
}

/** Gastgeber startet, sobald der Warteraum es erlaubt (alle bereit bzw. genau zwei Menschen). */
export async function startWhenReady(host, rounds, ms = 20000) {
  await until(() => host.canStart, ms, 'Start erlaubt (alle bereit)');
  host.start(rounds);
}

/** Hart abstürzen lassen wie bei Netzausfall/Tab-Absturz: keine Abmeldung, der Last Will greift. */
export function crash(session) {
  clearInterval(session._timer);
  clearTimeout(session._liveTimer);
  clearTimeout(session._bcTimer);
  session.state = 'ended';
  session.relay._killHard();
}

/** Netzausfall für ms Millisekunden: Leitungen kappen und Wiederverbinden so lange ins Leere laufen lassen. */
export function outage(session, ms) {
  const links = session.relay.links;
  const urls = links.map((l) => l.url);
  for (const l of links) { l.url = 'wss://127.0.0.1:9/aus'; if (l.conn) l.conn.drop(); }
  setTimeout(() => { links.forEach((l, i) => { l.url = urls[i]; l.tries = 0; if (l.state === 'waiting') { clearTimeout(l.timer); l.start(); } }); }, ms);
}

/** Roh-Client (ohne Prüfungen) für Angriffs- und Aufräumtests. */
export async function raw(url, opts) {
  const c = new MqttConnection(url, { keepalive: 20, ...opts });
  await c.open();
  return c;
}

/** Alle behaltenen Nachrichten unter einem Präfix einsammeln (über alle Haupt-Broker). */
export async function retainedUnder(prefix, ms = 2500) {
  const out = [];
  await Promise.all([...net.BROKERS, ...net.RESERVE].map(async (b) => {
    try {
      const c = await raw(b.url);
      // EMQX liefert Behaltenes seit Dezember 2026 ohne Retain-Flag: alles zählen, was nach dem frischen Abo ankommt
      c.on('message', (m) => { if (m.payload.length && !out.some((x) => x.url === b.url && x.topic === m.topic)) out.push({ url: b.url, topic: m.topic }); });
      await c.subscribe([`${prefix}/#`]);
      await sleep(ms);
      c.close();
    } catch (e) { out.push({ url: b.url, error: e.message }); }
  }));
  return out;
}

/** Behaltene Nachrichten unter dem Präfix löschen. */
export async function wipe(prefix) {
  const found = await retainedUnder(prefix, 2000);
  const byUrl = new Map();
  for (const f of found) if (f.topic) { if (!byUrl.has(f.url)) byUrl.set(f.url, []); byUrl.get(f.url).push(f.topic); }
  for (const [url, list] of byUrl) {
    try { const c = await raw(url); for (const t of list) c.publish(t, '', true); await sleep(500); c.close(); } catch { /* egal */ }
  }
  return found.filter((f) => f.topic).length;
}
