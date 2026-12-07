// Bestenliste (Vertrag C): liegt im Speicher des Browsers UND wird ohne eigenen Server über den Nikolaus-Funk mit allen
// abgeglichen. Funktioniert der Funk nicht, arbeitet sie rein lokal weiter.
//
//   const board = createBoard();                       (aus net/index.js)
//   board.status                                       'offline' | 'connecting' | 'online'
//   await board.connect()                              darf fehlschlagen; die Liste arbeitet dann nur lokal
//   board.list(kind, limit = 20)                       absteigend nach Punkten: [{ id, name, color, total, kind, players, rank, ts, self }]
//   await board.submit({ kind, name, color, total, players, rank })   → { place } (1 = bester, 0 = nicht in der Liste)
//   board.on('change', fn)                             Liste hat sich geändert (eigener Eintrag oder Abgleich)
//   board.on('status', fn)                             { status } – Verbindung zum Funk
//   board.disconnect()
//
// Arten: 'solo' (Marathon allein), 'daily' (Tagesstrecke, nur Einträge von heute), 'multi' (Mehrspieler-Nacht).
// ts ist die Zeit des Eintrags in Millisekunden (Date.now()), self = Eintrag stammt von diesem Gerät.
//
// ── Abgleich ohne Server ──
// Je Liste liegt auf jedem Broker (BOARD_BROKERS: HiveMQ, EMQX, test.mosquitto.org) eine behaltene (retained) Nachricht:
//   <B>/solo · <B>/multi · <B>/d<JJJJMMTT> (Tagesstrecke: je Kalendertag ein eigenes Thema)        B = BOARD_PREFIX
//   Inhalt { t: 'B', e: [[id, name, farbe, punkte, spieler, platz, zeit in s] …] } – höchstens 50 Einträge, unter 6 KB.
// Wer verbindet, bekommt die behaltenen Listen, führt sie mit der eigenen zusammen (Vereinigung nach id, sortiert, beste 50)
// und legt das Ergebnis neu ab, sobald irgendein verbundener Broker etwas anderes oder gar nichts hat. So heilt jeder, der die
// Liste lokal hat, einen Broker, der sie verloren hat. Ein neuer Eintrag wird sofort abgelegt; alle Verbundenen hören mit.
// Weil alle gleich sortieren und kürzen, laufen die Listen zusammen und das Neuablegen hört von selbst auf.
// Nicht fälschungssicher (niemand prüft zentral) – offensichtlicher Unsinn (falsche Typen, Punkte außerhalb 0..1000,
// Zeit in der Zukunft) wird verworfen. Gespeichert wird nur der selbst gewählte Spitzname.
import { Emitter, urlParams } from '../core/util.js';
import { PAL } from '../core/build.js';
import { Relay, BROKERS, RESERVE } from './relay.js';
import * as P from './proto.js';

export const BOARD_KINDS = ['solo', 'daily', 'multi'];
/**
 * Die Liste lebt von behaltenen Nachrichten, deshalb hier gleich drei Broker: Nachgemessen am 07.12.2026 behält HiveMQ
 * zuverlässig, EMQX derzeit nur unzuverlässig (Behaltenes kommt oft gar nicht, sonst ohne Retain-Flag), test.mosquitto.org
 * zuverlässig. Für die Liste zählt Dauerhaftigkeit mehr als Tempo; der Abgleich ist sparsam (nur bei Änderungen).
 */
export const BOARD_BROKERS = [...BROKERS, ...RESERVE];
/** Eigener Themenbaum der Bestenliste (unabhängig von der Spiel-Protokollversion, damit die Liste Updates übersteht). */
export const BOARD_PREFIX = 'k7qx3v/b1';
export const BOARD_KEEP = 50;
export const BOARD_BYTES = 6144;
const TS_MIN = 1735689600;      // 01.01.2025 (s) – ältere Einträge gibt es nicht
const FUTURE_S = 15 * 60;       // fremde Uhren dürfen bis zu 15 min vorgehen
const SETTLE_MS = 4500;         // nach dem Verbinden so lange behaltene Listen sammeln, dann heilen
const STORE_KEY = 'nm.board.v1';

/** Kalendertag (lokal) als JJJJMMTT. */
export function dayKey(d = new Date()) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}
const dayStartS = (k) => new Date(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8)).getTime() / 1000;
const isInt = (v, a, b) => typeof v === 'number' && Number.isInteger(v) && v >= a && v <= b;

/** Eine Zeile [id, name, farbe, punkte, spieler, platz, zeit] prüfen → Eintrag oder null. day: nur für die Tagesliste. */
export function cleanEntry(row, nowS, day = null) {
  if (!Array.isArray(row) || row.length < 7 || row.length > 12) return null;
  const [id, name, ci, total, players, rank, ts] = row;
  if (!P.isId(id) || typeof name !== 'string' || name.length > 48) return null;
  if (!isInt(ci, 0, PAL.players.length - 1) || !isInt(total, 0, 1000) || !isInt(players, 1, P.MAX_HUMANS + 3)) return null;
  if (!isInt(rank, 1, players) || !isInt(ts, TS_MIN, nowS + FUTURE_S)) return null;
  const n = P.cleanName(name, '');
  if (!n) return null;
  if (day) {
    // Zeitzonen: ein Eintrag „von heute“ darf bis zu 14 h vor bzw. nach dem lokalen Tag liegen
    const a = dayStartS(day);
    if (ts < a - 14 * 3600 || ts > a + 38 * 3600) return null;
  }
  return { id, name: n, ci, total, players, rank, ts };
}

const rowOf = (e) => [e.id, e.name, e.ci, e.total, e.players, e.rank, e.ts];
const byScore = (a, b) => b.total - a.total || a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const sortTrim = (list) => list.sort(byScore).slice(0, BOARD_KEEP);
const idsKey = (list) => list.map((e) => e.id).join(',');

/** Speicher mit eigenem Schlüssel; ohne localStorage (privater Modus, Node) nur im Arbeitsspeicher. */
function makeStore(key, storage) {
  let mem = null;
  const ls = storage !== undefined ? storage : (typeof localStorage !== 'undefined' ? localStorage : null);
  return {
    load() { try { const s = ls ? ls.getItem(key) : null; return s ? JSON.parse(s) : mem; } catch { return mem; } },
    save(v) { mem = v; try { if (ls) ls.setItem(key, JSON.stringify(v)); } catch { /* voll oder gesperrt: nur im Arbeitsspeicher */ } },
  };
}

export class Board extends Emitter {
  /**
   * o: { prefix, brokers, reserve, storage (Objekt mit getItem/setItem; null = nur Arbeitsspeicher), storeKey, offline,
   *      now (Uhr in ms, Standard Date.now) }
   */
  constructor(o = {}) {
    super();
    this.o = { ...o };
    this.prefix = o.prefix || BOARD_PREFIX;
    this.offline = !!o.offline;
    this.status = 'offline';
    this._clock = o.now || (() => Date.now());
    this._store = makeStore(o.storeKey || STORE_KEY, o.storage);
    this._lists = new Map();     // 'solo' | 'multi' | 'd20261207' → Einträge, sortiert, höchstens 50
    this._mine = new Set();      // IDs der Einträge von diesem Gerät
    this._net = new Map();       // Listenschlüssel → { got: Map(Broker → idsKey), msg: Map(Nachrichten-ID → idsKey), timer, n, nt }
    this._day = dayKey(new Date(this._clock()));
    this.relay = null;
    this._connecting = null;
    this._settleTimer = null;
    this.stats = { in: 0, bad: 0, out: 0, healed: 0 };
    this._load();
  }

  // ───────────── Öffentliche Schnittstelle ─────────────
  /** Einträge einer Liste, absteigend nach Punkten. */
  list(kind, limit = 20) {
    const key = this._keyOf(kind);
    if (!key) return [];
    const n = Math.max(1, Math.min(BOARD_KEEP, Math.floor(Number(limit)) || 20));
    return (this._lists.get(key) || []).slice(0, n).map((e) => ({
      id: e.id, name: e.name, color: PAL.players[e.ci] || PAL.players[0], total: e.total, kind,
      players: e.players, rank: e.rank, ts: e.ts * 1000, self: this._mine.has(e.id),
    }));
  }

  /** Eigenes Ergebnis eintragen. Gleiches Ergebnis kurz hintereinander zählt nur einmal. */
  submit({ kind, name, color, total, players = 1, rank = 1 } = {}) {
    const key = this._keyOf(kind);
    if (!key) return Promise.resolve({ place: 0 });
    const nowS = Math.floor(this._clock() / 1000);
    const pl = Math.round(Number(players));
    const np = Number.isFinite(pl) ? Math.max(1, Math.min(P.MAX_HUMANS + 3, pl)) : 1;
    const rk = Math.round(Number(rank));
    const e = {
      id: P.randomId(),
      name: P.cleanName(name, 'Klaus'),
      ci: P.colorIndex(color),
      total: Math.max(0, Math.min(1000, Math.round(Number(total)) || 0)),
      players: np,
      rank: Number.isFinite(rk) ? Math.max(1, Math.min(np, rk)) : 1,
      ts: nowS,
    };
    const cur = this._lists.get(key) || [];
    const dup = cur.find((x) => this._mine.has(x.id) && x.name === e.name && x.total === e.total && x.players === e.players && x.rank === e.rank && Math.abs(x.ts - nowS) < 120);
    if (dup) return Promise.resolve({ place: cur.indexOf(dup) + 1 });
    this._mine.add(e.id);
    this._merge(key, [e]);
    this._save();
    const list = this._lists.get(key) || [];
    const place = list.findIndex((x) => x.id === e.id) + 1;
    this.emit('change', { kind, place });
    // sofort ablegen; ohne Verbindung im Hintergrund verbinden (heilt dann von selbst)
    if (place > 0 && this.relay && this.relay.online) this._publish(key);
    else if (!this.offline && !this.relay) this.connect().catch(() => { /* lokal genügt */ });
    return Promise.resolve({ place });
  }

  /** Mit dem Nikolaus-Funk verbinden. Mehrfacher Aufruf ist harmlos. */
  connect() {
    if (this.offline) return Promise.reject(new Error('Ohne Netz (offline)'));
    if (this.relay && this.relay.online) return Promise.resolve(this);
    if (this._connecting) return this._connecting;
    if (!this.relay) {
      this.relay = new Relay({ brokers: this.o.brokers || BOARD_BROKERS, reserve: this.o.reserve || [], maxBytes: BOARD_BYTES });
      this.relay.on('message', (m) => { try { this._onMessage(m); } catch (e) { console.error('[Bestenliste]', e); } });
      this.relay.on('dup', (m) => { try { this._onDup(m); } catch (e) { console.error('[Bestenliste]', e); } });
      this.relay.on('status', ({ status }) => this._setStatus(status));
      // Leitung weg: ihr Wissen verfällt. Leitung (wieder) da: ihre behaltenen Listen kommen beim Abonnieren → sammeln, dann heilen
      this.relay.on('link', ({ url, up }) => {
        if (up) this._scheduleSettle();
        else for (const st of this._net.values()) st.got.delete(url);
      });
      for (const key of this._netKeys()) this._sub(key);
      this._dayTimer = setInterval(() => { try { this._checkDay(); } catch (e) { console.error('[Bestenliste]', e); } }, 30000);
    }
    this._setStatus(this.relay.online ? 'online' : 'connecting');
    this._connecting = this.relay.start().then(
      () => { this._connecting = null; this._scheduleSettle(); return this; },
      (e) => { this._connecting = null; this._setStatus(this.relay ? this.relay.status : 'offline'); throw e; },
    );
    return this._connecting;
  }

  disconnect() {
    clearInterval(this._dayTimer);
    clearTimeout(this._settleTimer);
    for (const st of this._net.values()) clearTimeout(st.timer);
    this._net.clear();
    if (this.relay) this.relay.close();
    this.relay = null;
    this._connecting = null;
    this._setStatus('offline');
  }

  // ───────────── Lokal ─────────────
  _keyOf(kind) {
    if (kind === 'daily') { this._checkDay(); return 'd' + this._day; }
    return kind === 'solo' || kind === 'multi' ? kind : null;
  }

  _netKeys() { return ['solo', 'multi', 'd' + this._day]; }

  _dayOf(key) { return key[0] === 'd' ? key.slice(1) : null; }

  /** Einträge in eine Liste aufnehmen (Vereinigung nach id, sortieren, kürzen). true = Liste hat sich geändert. */
  _merge(key, entries) {
    const cur = this._lists.get(key) || [];
    const map = new Map(cur.map((e) => [e.id, e]));
    let added = false;
    for (const e of entries) if (!map.has(e.id)) { map.set(e.id, e); added = true; }
    if (!added) return false;
    const list = sortTrim([...map.values()]);
    const changed = idsKey(list) !== idsKey(cur);
    this._lists.set(key, list);
    return changed;
  }

  _load() {
    const d = this._store.load();
    if (!d || typeof d !== 'object' || !d.l || typeof d.l !== 'object') return;
    const nowS = Math.floor(this._clock() / 1000);
    const keep = this._keepDays();
    for (const key of Object.keys(d.l).slice(0, 12)) {
      if (!(key === 'solo' || key === 'multi' || (/^d\d{8}$/.test(key) && keep.has(key)))) continue;
      const rows = Array.isArray(d.l[key]) ? d.l[key].slice(0, BOARD_KEEP * 2) : [];
      const list = [];
      for (const r of rows) { const e = cleanEntry(r, nowS, this._dayOf(key)); if (e) list.push(e); }
      this._merge(key, list);
    }
    if (Array.isArray(d.m)) for (const id of d.m.slice(-400)) if (P.isId(id)) this._mine.add(id);
  }

  /** Tageslisten von heute und den beiden Tagen davor bleiben im Speicher (falls die Uhr springt). */
  _keepDays() {
    const t = this._clock();
    return new Set([0, 1, 2].map((k) => 'd' + dayKey(new Date(t - k * 86400000))));
  }

  _save() {
    const keep = this._keepDays();
    const l = {};
    const ids = new Set();
    for (const [key, list] of this._lists) {
      if (key[0] === 'd' && !keep.has(key)) continue;
      l[key] = list.map(rowOf);
      for (const e of list) ids.add(e.id);
    }
    const m = [...this._mine].filter((id) => ids.has(id)).slice(-400);
    this._store.save({ v: 1, l, m });
  }

  _checkDay() {
    const k = dayKey(new Date(this._clock()));
    if (k === this._day) return;
    const old = 'd' + this._day;
    this._day = k;
    if (this.relay) {
      this.relay.unsubscribe(`${this.prefix}/${old}`);
      const st = this._net.get(old);
      if (st) clearTimeout(st.timer);
      this._net.delete(old);
      this._sub('d' + k);
      this._scheduleSettle();
    }
    this._save();
    this.emit('change', { kind: 'daily' });
  }

  _setStatus(s) {
    if (s === this.status) return;
    this.status = s;
    this.emit('status', { status: s });
  }

  // ───────────── Funk ─────────────
  _sub(key) {
    if (!this._net.has(key)) this._net.set(key, { got: new Map(), msg: new Map(), timer: null, n: 0, nt: 0 });
    this.relay.subscribe(`${this.prefix}/${key}`);
  }

  _keyOfTopic(topic) {
    if (typeof topic !== 'string' || !topic.startsWith(this.prefix + '/')) return null;
    const key = topic.slice(this.prefix.length + 1);
    return this._net.has(key) ? key : null;
  }

  _onMessage({ topic, data, url }) {
    const key = this._keyOfTopic(topic);
    if (!key) return;
    const st = this._net.get(key);
    this.stats.in++;
    // Flutschutz: je Liste höchstens 6 Nachrichten in 5 s auswerten
    const t = performance.now();
    if (t - st.nt > 5000) { st.nt = t; st.n = 0; }
    if (++st.n > 6) return;
    if (data === null || data.t !== 'B' || !Array.isArray(data.e)) {
      // gelöscht oder Unsinn: dieser Broker hat keine brauchbare Liste
      if (url) st.got.set(url, '');
      if (data !== null) this.stats.bad++;
      this._schedulePublish(key, 1500);
      return;
    }
    const nowS = Math.floor(this._clock() / 1000);
    const day = this._dayOf(key);
    const entries = [];
    const seen = new Set();
    for (const r of data.e.slice(0, BOARD_KEEP * 2)) {
      const e = cleanEntry(r, nowS, day);
      if (!e || seen.has(e.id)) { if (!e) this.stats.bad++; continue; }
      seen.add(e.id);
      entries.push(e);
    }
    const remote = idsKey(sortTrim(entries.slice()));
    if (url) st.got.set(url, remote);
    if (typeof data.i === 'string') {
      if (st.msg.size > 64) st.msg.clear();
      st.msg.set(data.i, remote);
    }
    if (this._merge(key, entries)) {
      this._save();
      this.emit('change', { kind: key[0] === 'd' ? 'daily' : key });
    }
    if (idsKey(this._lists.get(key) || []) !== remote) this._schedulePublish(key, 800 + Math.random() * 1700);
  }

  /** Dieselbe Nachricht kam über einen weiteren Broker: auch dort liegt diese Liste. */
  _onDup({ topic, data, url }) {
    const key = this._keyOfTopic(topic);
    if (!key || !url || !data || typeof data.i !== 'string') return;
    const st = this._net.get(key);
    if (st.msg.has(data.i)) st.got.set(url, st.msg.get(data.i));
  }

  _scheduleSettle() {
    clearTimeout(this._settleTimer);
    this._settleTimer = setTimeout(() => {
      this._settleTimer = null;
      for (const key of this._net.keys()) this._heal(key);
    }, SETTLE_MS + Math.random() * 1500);
  }

  /** Nach kurzer Wartezeit ablegen – aber nur, wenn dann noch ein Broker etwas anderes hat (sonst hat es schon jemand getan). */
  _schedulePublish(key, delay) {
    const st = this._net.get(key);
    if (!st || st.timer || this._settleTimer) return;
    st.timer = setTimeout(() => { st.timer = null; this._heal(key); }, delay);
  }

  /** Hat ein verbundener Broker nicht genau unsere Liste, legen wir sie neu ab. */
  _heal(key) {
    if (!this.relay || !this.relay.online) return;
    const ours = idsKey(this._lists.get(key) || []);
    if (!ours) return; // nichts zu verteilen
    const st = this._net.get(key);
    if (!st) return;
    const stale = this.relay.links.some((l) => l.state === 'online' && st.got.get(l.url) !== ours);
    if (!stale) return;
    this.stats.healed++;
    this._publish(key);
  }

  _publish(key) {
    if (!this.relay || !this.relay.online) return;
    const list = this._lists.get(key) || [];
    if (!list.length) return;
    const rows = list.map(rowOf);
    // Größe begrenzen: notfalls die schwächsten Einträge weglassen
    const enc = new TextEncoder();
    while (rows.length > 1 && enc.encode(JSON.stringify({ i: 'x'.repeat(14), t: 'B', e: rows })).length > BOARD_BYTES - 64) rows.pop();
    if (this.relay.publish(`${this.prefix}/${key}`, { t: 'B', e: rows }, { retain: true, key: 'b' + key })) {
      this.stats.out++;
      const sent = rows.length === list.length ? idsKey(list) : rows.map((r) => r[0]).join(',');
      const st = this._net.get(key);
      if (st) for (const l of this.relay.links) if (l.state === 'online') st.got.set(l.url, sent);
    }
  }
}

/**
 * Bestenliste anlegen. Ohne Angaben: Speicher des Browsers, öffentliche Broker. Mit ?offline in der Adresse rein lokal;
 * mit ?test eigener Themenbaum und eigener Speicherschlüssel (Tests landen nie in der echten Liste),
 * ?brett=<kennung> wählt darin einen eigenen Unterbaum je Testlauf.
 */
export function createBoard(o = {}) {
  const q = urlParams();
  const opts = { ...o };
  if (opts.offline == null && 'offline' in q) opts.offline = true;
  if (!opts.prefix && 'test' in q) {
    const tag = String(q.brett || 'test').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'test';
    opts.prefix = `${BOARD_PREFIX}/t${tag}`;
    if (!opts.storeKey) opts.storeKey = `${STORE_KEY}.t${tag}`;
  }
  return new Board(opts);
}
