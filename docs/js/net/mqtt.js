// Kleiner MQTT-3.1.1-Client über WebSocket – ohne Bibliothek, läuft im Browser und in Node (ab 22: globales WebSocket).
// Kann: CONNECT (Clean Session, Keepalive, Last Will), SUBSCRIBE/UNSUBSCRIBE, PUBLISH QoS 0 mit Retain-Flag,
// PINGREQ und DISCONNECT. Ankommende Pakete werden über Frame-Grenzen hinweg zerlegt (ein WebSocket-Frame darf ein
// halbes, ein ganzes oder mehrere Pakete enthalten). Unterprotokoll 'mqtt', Binärframes.
//
//   const c = new MqttConnection('wss://host/mqtt', { clientId, keepalive: 20, will: { topic, payload: '', retain: true } });
//   await c.open();                       // löst bei CONNACK 0 auf, sonst Fehler
//   await c.subscribe(['a/+/b']);         // SUBACK
//   c.publish('a/x/b', 'text', true);     // QoS 0, retain
//   c.on('message', ({ topic, payload, retain }) => …)   // payload: Uint8Array
//   c.on('close', ({ reason }) => …)      // genau einmal, egal warum
//   c.close();                            // sauber: DISCONNECT (der Last Will wird dann NICHT ausgelöst)
import { Emitter } from '../core/util.js';

const enc = new TextEncoder();
const EMPTY = new Uint8Array(0);
/** Größere ankommende Pakete gelten als Angriff oder Fehler: Verbindung wird getrennt. */
const MAX_PACKET = 256 * 1024;

const T = { CONNECT: 1, CONNACK: 2, PUBLISH: 3, PUBACK: 4, PUBREC: 5, PUBREL: 6, PUBCOMP: 7, SUBSCRIBE: 8, SUBACK: 9, UNSUBSCRIBE: 10, UNSUBACK: 11, PINGREQ: 12, PINGRESP: 13, DISCONNECT: 14 };

/** Restlänge als variable Länge (1–4 Bytes). */
function lenBytes(n) {
  const out = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 128;
    out.push(b);
  } while (n > 0);
  return out;
}

/** Baut ein Paket aus Typ, Flags und Teilen (Uint8Array oder Zahlenlisten). */
function packet(type, flags, parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const head = [(type << 4) | flags, ...lenBytes(len)];
  const out = new Uint8Array(head.length + len);
  out.set(head, 0);
  let o = head.length;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const u16 = (n) => [(n >> 8) & 255, n & 255];
/** Zeichenkette mit vorangestellter 16-Bit-Länge. */
function mstr(s) {
  const b = typeof s === 'string' ? enc.encode(s) : s;
  const out = new Uint8Array(b.length + 2);
  out[0] = (b.length >> 8) & 255; out[1] = b.length & 255;
  out.set(b, 2);
  return out;
}

const dec = new TextDecoder('utf-8');
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class MqttConnection extends Emitter {
  constructor(url, { clientId, keepalive = 20, will = null, connectTimeout = 8000 } = {}) {
    super();
    this.url = url;
    this.clientId = clientId || 'c' + Math.random().toString(36).slice(2, 12);
    this.keepalive = keepalive;
    this.will = will;
    this.connectTimeout = connectTimeout;
    this.ws = null;
    this.connected = false;
    this.closed = false;
    this._buf = EMPTY;
    this._pid = 1;
    this._pending = new Map();
    this._timer = null;
    this._lastRx = 0;
    this._lastPing = 0;
    this.stats = { rx: 0, tx: 0, rxBytes: 0, txBytes: 0 };
  }

  /** Verbindet und meldet sich an. Löst bei angenommener Verbindung auf. */
  open() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(to);
        if (err) { this._shutdown(err.message || 'Fehler'); reject(err); } else resolve(this);
      };
      const to = setTimeout(() => done(new Error('Zeitüberschreitung beim Verbinden')), this.connectTimeout);
      let ws;
      try {
        ws = new WebSocket(this.url, ['mqtt']);
      } catch (e) { done(e); return; }
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        try { this._send(this._connectPacket()); } catch (e) { done(e); }
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') return; // MQTT kommt nur binär
        try { this._onData(new Uint8Array(ev.data)); } catch (e) { this._shutdown('Protokollfehler: ' + e.message); }
      };
      ws.onerror = () => { if (!settled) done(new Error('WebSocket-Fehler')); };
      ws.onclose = (ev) => {
        if (!settled) done(new Error('Verbindung geschlossen (' + (ev && ev.code) + ')'));
        this._shutdown('getrennt');
      };
      this._onConnack = (rc) => {
        if (rc !== 0) { done(new Error('Anmeldung abgelehnt (Code ' + rc + ')')); return; }
        this.connected = true;
        this._lastRx = now();
        this._lastPing = now();
        this._timer = setInterval(() => this._tick(), 1000);
        done(null);
      };
    });
  }

  _connectPacket() {
    let flags = 0x02; // Clean Session
    const payload = [mstr(this.clientId)];
    if (this.will) {
      flags |= 0x04; // Will-Flag, QoS 0
      if (this.will.retain) flags |= 0x20;
      payload.push(mstr(this.will.topic));
      const wp = typeof this.will.payload === 'string' ? enc.encode(this.will.payload) : (this.will.payload || EMPTY);
      payload.push(mstr(wp));
    }
    const vh = new Uint8Array([0, 4, 77, 81, 84, 84, 4, flags, ...u16(this.keepalive)]);
    return packet(T.CONNECT, 0, [vh, ...payload]);
  }

  _nextId() {
    this._pid = (this._pid % 65535) + 1;
    return this._pid;
  }

  _send(bytes) {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return false;
    try {
      ws.send(bytes);
      this.stats.tx++;
      this.stats.txBytes += bytes.length;
      return true;
    } catch { return false; }
  }

  /** Abonniert eine oder mehrere Themenfilter (QoS 0). Löst mit den Rückgabecodes auf. */
  subscribe(filters) {
    const list = Array.isArray(filters) ? filters : [filters];
    if (!this.connected || !list.length) return Promise.resolve([]);
    const id = this._nextId();
    const parts = [new Uint8Array(u16(id))];
    for (const f of list) { parts.push(mstr(f)); parts.push(new Uint8Array([0])); }
    return this._request(id, packet(T.SUBSCRIBE, 2, parts));
  }

  unsubscribe(filters) {
    const list = Array.isArray(filters) ? filters : [filters];
    if (!this.connected || !list.length) return Promise.resolve([]);
    const id = this._nextId();
    const parts = [new Uint8Array(u16(id))];
    for (const f of list) parts.push(mstr(f));
    return this._request(id, packet(T.UNSUBSCRIBE, 2, parts));
  }

  _request(id, bytes) {
    return new Promise((resolve, reject) => {
      const to = setTimeout(() => { this._pending.delete(id); reject(new Error('keine Antwort vom Broker')); }, 8000);
      this._pending.set(id, { resolve: (v) => { clearTimeout(to); resolve(v); }, reject: (e) => { clearTimeout(to); reject(e); } });
      if (!this._send(bytes)) { this._pending.get(id).reject(new Error('nicht verbunden')); this._pending.delete(id); }
    });
  }

  /** QoS 0. payload: Zeichenkette oder Uint8Array; leere Nutzlast + retain löscht eine behaltene Nachricht. */
  publish(topic, payload = EMPTY, retain = false) {
    if (!this.connected) return false;
    const body = typeof payload === 'string' ? enc.encode(payload) : payload;
    return this._send(packet(T.PUBLISH, retain ? 1 : 0, [mstr(topic), body]));
  }

  /** Sauber trennen (DISCONNECT). Der Last Will wird dann vom Broker verworfen. */
  close(reason = 'geschlossen') {
    if (this.closed) return;
    if (this.connected) this._send(new Uint8Array([T.DISCONNECT << 4, 0]));
    this._shutdown(reason);
  }

  /** Hart trennen, ohne DISCONNECT (zum Testen des Last Will). */
  drop() { this._shutdown('abgebrochen'); }

  _shutdown(reason) {
    if (this.closed) return;
    this.closed = true;
    this.connected = false;
    clearInterval(this._timer);
    this._timer = null;
    for (const p of this._pending.values()) p.reject(new Error('Verbindung beendet'));
    this._pending.clear();
    const ws = this.ws;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      try { if (ws.readyState <= 1) ws.close(); } catch { /* egal */ }
    }
    this._buf = EMPTY;
    this.emit('close', { reason });
  }

  /** Lebenszeichen: regelmäßig PINGREQ, und wer zu lange nichts hört, gilt als tot. */
  _tick() {
    if (!this.connected) return;
    const t = now();
    if (t - this._lastPing > this.keepalive * 500) {
      this._lastPing = t;
      this._send(new Uint8Array([T.PINGREQ << 4, 0]));
    }
    if (t - this._lastRx > this.keepalive * 1250) this._shutdown('Zeitüberschreitung (keine Antwort vom Broker)');
  }

  /** Zerlegt den Bytestrom in Pakete. Unvollständige Reste warten auf den nächsten Frame. */
  _onData(chunk) {
    this._lastRx = now();
    this.stats.rxBytes += chunk.length;
    let buf;
    if (this._buf.length) {
      buf = new Uint8Array(this._buf.length + chunk.length);
      buf.set(this._buf, 0);
      buf.set(chunk, this._buf.length);
    } else buf = chunk;
    let off = 0;
    while (buf.length - off >= 2) {
      let len = 0, mult = 1, i = off + 1, b, complete = false;
      for (let k = 0; k < 4; k++) {
        if (i >= buf.length) break;
        b = buf[i++];
        len += (b & 127) * mult;
        mult *= 128;
        if (!(b & 128)) { complete = true; break; }
      }
      if (!complete) {
        if (i - off - 1 >= 4) throw new Error('ungültige Restlänge');
        break; // Längenangabe noch unvollständig
      }
      if (len > MAX_PACKET) throw new Error('Paket zu groß');
      if (buf.length < i + len) break; // Paket noch unvollständig
      const type = buf[off] >> 4, flags = buf[off] & 15;
      const body = buf.subarray(i, i + len);
      off = i + len;
      this.stats.rx++;
      this._packet(type, flags, body);
      if (this.closed) return;
    }
    this._buf = off < buf.length ? buf.slice(off) : EMPTY;
    if (this._buf.length > MAX_PACKET + 8) throw new Error('Puffer übergelaufen');
  }

  _packet(type, flags, body) {
    switch (type) {
      case T.CONNACK:
        if (this._onConnack) { const f = this._onConnack; this._onConnack = null; f(body.length >= 2 ? body[1] : 255); }
        break;
      case T.PUBLISH: {
        if (body.length < 2) return;
        const qos = (flags >> 1) & 3, retain = !!(flags & 1);
        const tl = (body[0] << 8) | body[1];
        if (2 + tl > body.length) return;
        let topic;
        try { topic = dec.decode(body.subarray(2, 2 + tl)); } catch { return; }
        let p = 2 + tl;
        if (qos > 0) {
          if (p + 2 > body.length) return;
          const id = (body[p] << 8) | body[p + 1];
          p += 2;
          if (qos === 1) this._send(packet(T.PUBACK, 0, [new Uint8Array(u16(id))]));
          else if (qos === 2) this._send(packet(T.PUBREC, 0, [new Uint8Array(u16(id))]));
        }
        this.emit('message', { topic, payload: body.subarray(p), retain });
        break;
      }
      case T.PUBREL:
        if (body.length >= 2) this._send(packet(T.PUBCOMP, 0, [body.subarray(0, 2)]));
        break;
      case T.SUBACK:
      case T.UNSUBACK: {
        if (body.length < 2) return;
        const id = (body[0] << 8) | body[1];
        const p = this._pending.get(id);
        if (!p) return;
        this._pending.delete(id);
        const codes = Array.from(body.subarray(2));
        if (codes.some((c) => c === 0x80)) p.reject(new Error('Abonnement abgelehnt'));
        else p.resolve(codes);
        break;
      }
      case T.PINGRESP:
      default:
        break; // _lastRx ist schon aufgefrischt
    }
  }
}
