// Relay: dieselben Nachrichten über mehrere öffentliche MQTT-Broker gleichzeitig. Fällt einer aus, läuft alles über den
// anderen weiter. Doppelt Ankommendes wird anhand der Nachrichten-ID (Feld i) verworfen, eigene Echos ebenso.
//
//   const r = new Relay({ will: { topic, payload: '', retain: true } });
//   await r.start();                       // löst auf, sobald mindestens ein Broker verbunden ist (sonst Fehler nach ~9 s)
//   r.subscribe(filter); r.publish(topic, { t: 'b' }, { retain, key });   // key: gleichartige Nachrichten in der Warteschlange ersetzen
//   r.on('message', ({ topic, data, retained }) => …)   // data: geprüftes Objekt oder null (leere Nutzlast = gelöscht)
//   r.on('status', ({ status }) => …)                   // 'offline' | 'connecting' | 'online'
//   r.close()                                           // sauber trennen (Last Will wird nicht ausgelöst)
//
// Gemessen am 06.12.2026 von hier aus (tools/netz/broker-check.mjs): HiveMQ und EMQX liefern Retain über Wildcards mit
// Retain-Flag, löschen per leerer Nachricht und lösen den Last Will sofort aus (10–490 ms). EMQX nimmt je Verbindung nur
// etwa 10 Nachrichten pro Sekunde an – daher die Sendetaktung je Broker. test.mosquitto.org dient als Reserve
// (zuverlässig, aber der Will kommt erst nach 1,5 × Keepalive). mqtt.eclipseprojects.io war nicht erreichbar.
import { Emitter } from '../core/util.js';
import { MqttConnection } from './mqtt.js';
import { MAX_BYTES, randomId } from './proto.js';

// Nachgemessen am 07.12.2026: EMQX liefert behaltene Nachrichten beim Abonnieren jetzt OHNE Retain-Flag aus (gegen MQTT 3.1.1).
// retainFlag: false → was auf dieser Leitung kurz nach dem Abonnieren ankommt, gilt als behalten (sonst hielte die Lobby
// uralte Aushänge für frisch, und ein Duplikat über diese Leitung machte eine behaltene Nachricht scheinbar „frisch“).
export const BROKERS = [
  { url: 'wss://broker.hivemq.com:8884/mqtt', rate: 25 },
  { url: 'wss://broker.emqx.io:8084/mqtt', rate: 8, retainFlag: false },
];
/** So lange nach der Abo-Bestätigung gilt auf Leitungen ohne verlässliches Retain-Flag alles als behalten (ms). */
const RETAIN_WINDOW = 1200;
export const RESERVE = [
  { url: 'wss://test.mosquitto.org:8081', rate: 20 },
];

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8');
const now = () => performance.now();
const SEEN_MS = 120000;

/** Eine Leitung zu einem Broker: verbindet, hält, verbindet neu (wachsende Wartezeit), taktet das Senden. */
class Link {
  constructor(relay, cfg) {
    this.relay = relay;
    this.url = cfg.url;
    this.rate = cfg.rate || 10;
    this.noRetainFlag = cfg.retainFlag === false;
    this.subWin = 0;             // bis wann Ankommendes als behalten gilt (nur bei noRetainFlag)
    this.tokens = this.rate;
    this.lastFill = now();
    this.queue = [];
    this.conn = null;
    this.state = 'idle'; // idle | connecting | online | waiting | closed
    this.tries = 0;
    this.timer = null;
    this.onlineSince = 0;
  }
  start() {
    if (this.state === 'closed' || this.state === 'connecting' || this.state === 'online') return;
    clearTimeout(this.timer);
    this.state = 'connecting';
    this.relay._status();
    const conn = new MqttConnection(this.url, { clientId: 'c' + randomId(12), keepalive: this.relay.keepalive, will: this.relay.will, connectTimeout: 9000 });
    this.conn = conn;
    conn.on('message', (m) => this.relay._incoming(m, this));
    conn.on('close', () => {
      if (this.conn !== conn) return;
      this.conn = null;
      if (this.state === 'closed') return;
      this._retry();
    });
    conn.open().then(async () => {
      if (this.conn !== conn || this.state === 'closed') { conn.close(); return; }
      this.state = 'online';
      this.onlineSince = now();
      this.tries = 0;
      const subs = [...this.relay.subs];
      this.subWin = now() + 10000;
      try { if (subs.length) await conn.subscribe(subs); } catch { /* wird beim nächsten Verbindungsaufbau erneut versucht */ }
      this.subWin = now() + RETAIN_WINDOW;
      this.relay._status();
      this.relay.emit('link', { url: this.url, up: true });
      this.flush();
    }, () => { /* close-Ereignis kümmert sich ums Wiederverbinden */ });
  }
  _retry() {
    const was = this.state;
    this.state = 'waiting';
    this.tries++;
    // 1 s, 2 s, 4 s … höchstens 30 s, mit etwas Streuung, damit nicht alle gleichzeitig anklopfen
    const wait = Math.min(30000, 1000 * 2 ** Math.min(this.tries - 1, 5)) * (0.8 + Math.random() * 0.4);
    this.timer = setTimeout(() => this.start(), wait);
    this.relay._status();
    if (was === 'online') this.relay.emit('link', { url: this.url, up: false });
  }
  /** Taktung: Token-Eimer mit rate Nachrichten pro Sekunde. */
  send(topic, bytes, retain, key) {
    if (this.state !== 'online') return;
    if (!this.queue.length && this._take()) { this.conn.publish(topic, bytes, retain); return; }
    if (key) {
      const i = this.queue.findIndex((q) => q.key === key);
      if (i >= 0) { this.queue[i] = { topic, bytes, retain, key }; this._arm(); return; }
    }
    if (this.queue.length >= 120) {
      const j = this.queue.findIndex((q) => q.key);
      this.queue.splice(j >= 0 ? j : 0, 1);
    }
    this.queue.push({ topic, bytes, retain, key });
    this._arm();
  }
  _take() {
    const t = now();
    this.tokens = Math.min(this.rate, this.tokens + ((t - this.lastFill) / 1000) * this.rate);
    this.lastFill = t;
    if (this.tokens >= 1) { this.tokens -= 1; return true; }
    return false;
  }
  _arm() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => { this.flushTimer = null; this.flush(); }, Math.ceil(1000 / this.rate));
  }
  flush() {
    while (this.queue.length && this.state === 'online' && this._take()) {
      const q = this.queue.shift();
      this.conn.publish(q.topic, q.bytes, q.retain);
    }
    if (this.queue.length && this.state === 'online') this._arm();
  }
  async subscribe(filter) {
    if (this.state !== 'online') return;
    this.subWin = now() + 10000;
    try { await this.conn.subscribe([filter]); } catch { /* egal */ }
    this.subWin = now() + RETAIN_WINDOW;
  }
  async unsubscribe(filter) { if (this.state === 'online') { try { await this.conn.unsubscribe([filter]); } catch { /* egal */ } } }
  /** Sofort alles Wartende senden (vor dem Schließen), ohne Taktung. */
  drain() { while (this.queue.length && this.state === 'online') { const q = this.queue.shift(); this.conn.publish(q.topic, q.bytes, q.retain); } }
  close(hard = false) {
    clearTimeout(this.timer);
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const c = this.conn;
    this.state = 'closed';
    this.conn = null;
    this.queue.length = 0;
    if (c) { if (hard) c.drop(); else c.close(); }
  }
}

export class Relay extends Emitter {
  /**
   * brokers/reserve: Listen von { url, rate }. will: Last Will (gilt für jede Leitung). keepalive in Sekunden.
   */
  constructor({ brokers = BROKERS, reserve = RESERVE, will = null, keepalive = 20, maxBytes = MAX_BYTES } = {}) {
    super();
    this.will = will;
    this.maxBytes = maxBytes;
    this.keepalive = keepalive;
    this.subs = new Set();
    this.links = brokers.map((b) => new Link(this, b));
    this.reserveCfg = reserve.slice();
    this.status = 'offline';
    this._prefix = randomId(6);
    this._n = 0;
    this._seen = new Map();
    this._sweep = null;
    this._closed = false;
    this.stats = { in: 0, dup: 0, bad: 0, out: 0 };
  }

  /** Verbindet alle Leitungen. Löst auf, sobald eine steht; lehnt ab, wenn nach timeout ms keine steht. */
  start(timeout = 9000) {
    if (this._closed) return Promise.reject(new Error('Relay ist geschlossen'));
    for (const l of this.links) l.start();
    if (!this._sweep) this._sweep = setInterval(() => this._housekeeping(), 2000);
    if (this.status === 'online') return Promise.resolve(this);
    return new Promise((resolve, reject) => {
      const to = setTimeout(() => { off(); if (this.status === 'online') resolve(this); else reject(new Error('Kein Broker erreichbar')); }, timeout);
      const off = this.on('status', ({ status }) => { if (status === 'online') { clearTimeout(to); off(); resolve(this); } });
    });
  }

  get online() { return this.status === 'online'; }
  /** Anzahl verbundener Leitungen. */
  get up() { return this.links.filter((l) => l.state === 'online').length; }

  _status() {
    const s = this.links.some((l) => l.state === 'online') ? 'online' : this.links.some((l) => l.state === 'connecting') ? 'connecting' : 'offline';
    if (s === 'online' && this.status !== 'online') this._onlineAt = now();
    if (s !== this.status) {
      this.status = s;
      this.emit('status', { status: s });
    }
  }

  /** Seit wann ununterbrochen online (ms), 0 wenn nicht online. */
  get onlineFor() { return this.status === 'online' ? now() - (this._onlineAt || now()) : 0; }

  _housekeeping() {
    const t = now();
    for (const [k, v] of this._seen) if (t - v.t > SEEN_MS) this._seen.delete(k);
    // Reserve zuschalten, wenn länger als 12 s weniger als zwei Hauptleitungen stehen
    const primary = this.links.filter((l) => !l.reserve);
    const upCount = primary.filter((l) => l.state === 'online').length;
    if (upCount < Math.min(2, primary.length)) { if (!this._weakSince) this._weakSince = t; } else this._weakSince = 0;
    if (this._weakSince && t - this._weakSince > 12000 && this.reserveCfg.length) {
      const cfg = this.reserveCfg.shift();
      const l = new Link(this, cfg);
      l.reserve = true;
      this.links.push(l);
      l.start();
      this._weakSince = 0;
    }
  }

  subscribe(filter) {
    if (this.subs.has(filter)) return;
    this.subs.add(filter);
    for (const l of this.links) l.subscribe(filter);
  }
  unsubscribe(filter) {
    if (!this.subs.delete(filter)) return;
    for (const l of this.links) l.unsubscribe(filter);
  }

  /** Veröffentlichen über alle verbundenen Leitungen. data = null → leere Nutzlast (löscht eine behaltene Nachricht). */
  publish(topic, data, { retain = false, key = null } = {}) {
    if (this._closed) return false;
    let bytes;
    if (data == null) bytes = new Uint8Array(0);
    else {
      const msg = { i: this._prefix + (this._n++).toString(36), ...data };
      bytes = enc.encode(JSON.stringify(msg));
      if (bytes.length > this.maxBytes) { console.warn('[Netz] Nachricht zu groß, nicht gesendet:', data.t, bytes.length); return false; }
    }
    let sent = false;
    for (const l of this.links) if (l.state === 'online') { l.send(topic, bytes, retain, key); sent = true; }
    if (sent) this.stats.out++;
    return sent;
  }

  _incoming({ topic, payload, retain }, link) {
    this.stats.in++;
    if (!retain && link.noRetainFlag && now() < link.subWin) retain = true;
    if (payload.length === 0) { this.emit('message', { topic, data: null, retained: retain, url: link.url }); return; }
    if (payload.length > this.maxBytes) { this.stats.bad++; return; }
    let data;
    try { data = JSON.parse(dec.decode(payload)); } catch { this.stats.bad++; return; }
    if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.i !== 'string' || data.i.length > 20 || typeof data.t !== 'string') { this.stats.bad++; return; }
    if (data.i.startsWith(this._prefix)) return; // eigenes Echo
    const key = topic + '|' + data.i;
    const seen = this._seen.get(key);
    if (seen) {
      // behalten zugestellt und jetzt frisch: einmal durchlassen, damit der Empfänger die Frische sieht
      if (seen.r && !retain) { seen.r = false; this.emit('message', { topic, data, retained: false, url: link.url }); return; }
      this.stats.dup++;
      // Wer wissen muss, welcher Broker eine behaltene Nachricht AUCH hat (Bestenliste heilt je Broker), hört hier mit
      this.emit('dup', { topic, data, retained: retain, url: link.url });
      return;
    }
    if (this._seen.size > 20000) this._seen.clear();
    this._seen.set(key, { t: now(), r: retain });
    this.emit('message', { topic, data, retained: retain, url: link.url });
  }

  /** Sauber trennen. Vorher Wartendes noch hinausschicken. */
  close() {
    if (this._closed) return;
    this._closed = true;
    clearInterval(this._sweep);
    for (const l of this.links) { l.drain(); l.close(false); }
    this._status();
  }

  /** Nur für Tests: Verbindungen hart kappen wie bei einem Netzausfall (Last Will greift), ohne neu zu verbinden. */
  _killHard() {
    this._closed = true;
    clearInterval(this._sweep);
    for (const l of this.links) l.close(true);
    this._status();
  }
  /** Nur für Tests: eine Leitung kappen (sie verbindet sich danach selbst neu). */
  _dropLink(i = 0) { const l = this.links[i]; if (l && l.conn) l.conn.drop(); }
}
