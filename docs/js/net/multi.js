// MultiSession: Spiel übers Netz. Für das Spiel (game.js) verhält sie sich genau wie SoloSession (Schnittstelle in game/session.js).
//
// Bauart: Der Gastgeber ist maßgeblich. Er hält den Stand (Besetzung, Seed, Rundenfolge, Punkte) und verschickt ihn bei jeder
// Änderung vollständig, bei vielen Spielern in mehreren Teilen. Alle anderen übernehmen den Stand und leiten daraus die Ereignisse
// ab ('roundStart', 'roundEnd', 'gameEnd', 'roster', 'host'). Geht ein Stand verloren, repariert der nächste alles (Lebenszeichen
// des Gastgebers tragen die Versionsnummer; wer zurückliegt, bittet um den vollen Stand).
//
// Warteraum (Vertrag B): setReady(an) · ready · canStart (nur Gastgeber: mindestens zwei verbundene Menschen und – wenn es
// mehr als zwei sind – alle außer dem Gastgeber bereit) · startHint · players[i].ready. Die Bereitschaft steht im Stand des
// Gastgebers (Spielerzeile, Feld 6), geht also beim Gastgeberwechsel mit; Spieler melden sie mit 'k' und in jedem Lebenszeichen.
// start() tut nichts ohne canStart; mit dem Start werden alle wieder „nicht bereit“.
//
// Zwischenstände: Flugrunden (Lage f) bis 5,5/s, übrige Runden sparsam (siehe liveGap).
//
// Fristen: Spielbeginn 4 s nach dem Auslösen (startAt, umgerechnet auf die eigene Uhr). Rundenende, sobald alle verbundenen
// Teilnehmer gemeldet haben, spätestens maxTime + 14 s nach dem Spielbeginn (wer bis dahin nichts meldet, bekommt 0).
// Ein Spieler gilt nach 10 s ohne Lebenszeichen als getrennt, der Gastgeber nach 8 s als ausgefallen: Dann übernimmt der
// verbundene Mensch mit der kleinsten Spieler-ID (Gastgeber-Epoche he + 1). Geht der Gastgeber selbst, übergibt er an diesen.
import { SessionBase, BOTS, botScoreFor, makePlayer } from '../game/session.js';
import { META } from '../game/rounds/meta.js';
import { PAL } from '../core/build.js';
import { clamp } from '../core/util.js';
import { Relay } from './relay.js';
import * as P from './proto.js';

const F = { CONN: 1, WAIT: 2, LEFT: 4 };
const ALL_ROUNDS = Array.from({ length: P.ROUNDS_MAX }, (_, i) => i + 1);
export const TIMING = {
  startDelay: 4000,      // ms vom Auslösen bis zum gemeinsamen Spielbeginn
  deadlineExtra: 14000,  // Reserve auf maxTime für Auftakt und Abgang
  beat: 3000,            // Lebenszeichen der Spieler
  hostBeat: 2000,        // Lebenszeichen des Gastgebers
  lost: 10000,           // ohne Lebenszeichen gilt ein Spieler als getrennt
  hostLost: 8000,        // … der Gastgeber als ausgefallen
  roomDrop: 30000,       // im Warteraum werden Getrennte nach dieser Zeit entfernt
  ad: 8000,              // Lobby-Aushang auffrischen
  autoNext: 30000,       // Gastgeber schaltet notfalls selbst weiter (z. B. Tab im Hintergrund)
  joinTimeout: 6000,     // so lange wartet ein Beitretender auf die Antwort des Gastgebers
  offlineClose: 45000,   // so lange ohne jede Verbindung, dann gilt die Sitzung als beendet
};
const BOT_CI = BOTS.map((b) => P.colorIndex(b.color));
const FREE_CI = PAL.players.map((_, i) => i).filter((i) => !BOT_CI.includes(i));

/** Rate-Begrenzung je Absender (Token-Eimer). */
class Limiter {
  constructor(rate, burst) { this.rate = rate; this.burst = burst; this.m = new Map(); }
  allow(key, t) {
    let b = this.m.get(key);
    if (!b) {
      if (this.m.size > 2000) this.m.clear();
      b = { k: this.burst, t };
      this.m.set(key, b);
    }
    b.k = Math.min(this.burst, b.k + ((t - b.t) / 1000) * this.rate);
    b.t = t;
    if (b.k < 1) return false;
    b.k -= 1;
    return true;
  }
}

export class MultiSession extends SessionBase {
  /**
   * Nicht direkt aufrufen – über MultiSession.host() bzw. MultiSession.join() (oder lobby.createGame/joinGame).
   * o: { gid, name, color, prefix, brokers, reserve, clock, base }
   */
  constructor(o) {
    super();
    this.mode = 'multi';
    this.id = o.gid;
    this.pid = P.randomId();
    this.T = P.topics(o.prefix);
    this._prefix = o.prefix || P.PREFIX;
    this._now = o.clock || (() => performance.now());
    this.isHost = false;
    this.state = 'room';
    this.title = 'Spiel';
    this.self = makePlayer({ id: this.pid, name: P.cleanName(o.name, 'Klaus'), color: PAL.players.includes(o.color) ? o.color : PAL.players[0], isSelf: true });
    this.self.isHost = false;
    this.players = [this.self];
    this._base = o.base ?? (typeof location !== 'undefined' ? location.origin + location.pathname : '');
    this.st = null;              // maßgeblicher Stand (Kopie beim Nicht-Gastgeber)
    this._view = null;           // was schon als Ereignis gemeldet wurde
    this._pmap = new Map([[this.pid, this.self]]);
    this._bots = new Map();
    this._heard = new Map();     // Spieler-ID → letzte Nachricht (eigene Uhr, ms)
    this._results = new Map();   // Rundenzähler q → Map(Spieler-ID → Punkte)
    this._chunks = new Map();
    this._lim = new Limiter(25, 50);
    this._joinLim = new Limiter(10, 20);
    this._clock = { samples: [], offset: 0, ok: false, rtt: Infinity };
    this._pongs = [];
    this._skip = new Set();
    this._inQ = null; this._inIx = -1; this._endedQ = null; this._played = false;
    this._myResult = null; this._myDetail = {};
    this._live = new Map();
    this._liveAt = -1e9; this._liveKey = ''; this._livePending = null; this._liveTimer = null;
    this._beatAt = -1e9; this._hostBeatAt = -1e9; this._pingAt = -1e9; this._adAt = -1e9; this._adKey = '';
    this._syncReqAt = -1e9; this._syncSentAt = -1e9; this._joinAt = -1e9; this._offlineSince = 0; this._bcAt = -1e9; this._bcTimer = null;
    this._wantReady = false;     // eigene Bereitschaft im Warteraum (Gastgeber gilt immer als bereit)
    this.self.ready = false;
    this._hostHint = P.isId(o.hostHint) ? o.hostHint : null;
    this._joinStart = this._now();
    this._follow = new Map();    // Spieler-ID → { h, he, t }: wem folgt der Spieler laut seinem Lebenszeichen?
    this._hostSeen = new Map();  // Spieler-ID → letzte Gastgeber-Nachricht ('h', 's', 'o') von ihm
    this._epoch = { he: 0, at: -1e12, takeover: false };
    this._lastOffline = -1e12;
    this._goneSince = new Map();
    this.relay = new Relay({ brokers: o.brokers, reserve: o.reserve, will: { topic: this.T.ad(this.id, this.pid), payload: '', retain: true } });
    this.relay.on('message', (m) => { try { this._onMessage(m); } catch (e) { console.error('[Netz] Nachricht nicht verarbeitet:', e); } });
    this.relay.on('status', ({ status }) => this._onRelayStatus(status));
    // kommt eine weitere Leitung hinzu, sofort den Aushang auch dort aushängen (sonst sähen Lobbys an diesem Broker das Spiel
    // erst mit der nächsten Auffrischung)
    this.relay.on('link', ({ up }) => { if (up && this.isHost) { try { this._advertise('now'); } catch (e) { console.error('[Netz]', e); } } });
  }

  // ───────────── Eröffnen und Beitreten ─────────────
  /** Neues Spiel eröffnen; man selbst ist Gastgeber. */
  static async host(o) {
    const s = new MultiSession({ ...o, gid: o.gid || P.randomId() });
    const ci = P.colorIndex(s.self.color);
    s.st = { v: 1, he: 1, h: s.pid, st: 'room', gn: 0, sd: 1, rs: [], ix: -1, q: 0, ph: 'd', at: 0, nb: 0, bo: o.bots === false ? 0 : 1, on: s.self.name,
      ps: [{ id: s.pid, name: s.self.name, ci, flags: F.CONN, sc: [], rd: 0 }] };
    try { await s._open(); } catch (e) { s._shutdown(); throw e; }
    s._sync();
    s._onBecameHost(null);
    s._commit();
    return s;
  }

  /** Einem Spiel beitreten. Lehnt ab, wenn niemand antwortet. */
  static async join(o) {
    if (!P.isId(o.gid)) throw new Error('Unbekanntes Spiel');
    const s = new MultiSession(o);
    try { await s._open(); } catch (e) { s._shutdown(); throw e; }
    s._joinStart = s._now();
    try {
      await new Promise((resolve, reject) => {
        s._joinWait = { resolve, reject };
        const t0 = s._now();
        const tick = () => {
          if (!s._joinWait) return;
          if (s._now() - t0 > (o.timeout || TIMING.joinTimeout)) { s._joinWait = null; reject(new Error('Der Gastgeber antwortet nicht.')); return; }
          s._sendJoin(true);
          s._joinTimer = setTimeout(tick, 1500);
        };
        tick();
      });
    } catch (e) {
      clearTimeout(s._joinTimer);
      s._shutdown();
      throw e;
    }
    clearTimeout(s._joinTimer);
    return s;
  }

  async _open() {
    await this.relay.start();
    this.relay.subscribe(this.T.gameAll(this.id));
    this.relay.subscribe(this.T.adsOf(this.id));
    this._timer = setInterval(() => { try { this._tick(); } catch (e) { console.error('[Netz]', e); } }, 250);
  }

  _sendJoin(force) {
    const t = this._now();
    if (!force && t - this._joinAt < 2000) return;
    this._joinAt = t;
    this._pub({ t: 'j', n: this.self.name, c: P.colorIndex(this.self.color) });
  }

  _pub(data, opts) { return this.relay.publish(this.T.game(this.id, this.pid), data, opts); }

  get inviteUrl() { return `${this._base}?spiel=${encodeURIComponent(this.id)}`; }

  // ───────────── Öffentliche Schnittstelle (wie SoloSession) ─────────────
  setBots(on) {
    if (!this.isHost || !this.st || this.st.st !== 'room') return;
    this.st.bo = on ? 1 : 0;
    this._commit();
  }

  // ───────────── Warteraum: Bereit-Knopf (Vertrag B) ─────────────
  /** Verbundene Menschen im Warteraum (wer getrennt ist, fährt beim Start ohnehin nicht mit). */
  _roomHumans() {
    const s = this.st;
    if (!s) return [];
    return s.ps.filter((e) => !(e.flags & F.LEFT) && (e.id === this.pid || (e.flags & F.CONN)));
  }

  /** Eigene Bereitschaft setzen (nur im Warteraum; der Gastgeber ist immer bereit). */
  setReady(on) {
    if (this.state === 'ended' || !this.st || this.st.st !== 'room') return;
    const v = !!on;
    if (this.isHost) return;
    if (v === this._wantReady) return;
    this._wantReady = v;
    this._pub({ t: 'k', r: v ? 1 : 0 }, { key: 'k' });
    this._applyPlayers();
    if (this._view) this._view.rosterKey = this._rosterKey();
    this.emit('roster', { players: this.players });
  }

  /** Eigene Bereitschaft. */
  get ready() { return this.isHost || this._wantReady; }

  /** Darf jetzt gestartet werden? Nur beim Gastgeber: Warteraum, mindestens zwei Menschen und
   *  (genau zwei ODER alle außer dem Gastgeber bereit). */
  get canStart() {
    const s = this.st;
    if (!this.isHost || this.state === 'ended' || !s || s.st !== 'room') return false;
    const hs = this._roomHumans();
    if (hs.length < 2) return false;
    return hs.length === 2 || hs.every((e) => e.id === s.h || e.rd === 1);
  }

  /** Kurzer Satz für die Anzeige im Warteraum. */
  get startHint() {
    const s = this.st;
    if (this.state === 'ended') return 'Das Spiel ist beendet.';
    if (!s) return 'Verbinde …';
    if (s.st === 'run') return 'Das Spiel läuft.';
    const hs = this._roomHumans();
    const n = hs.length;
    if (n < 2) return 'Warte auf einen zweiten Nikolaus';
    const ready = hs.filter((e) => e.id === s.h || (e.id === this.pid ? this._wantReady : e.rd === 1)).length;
    if (n === 2) {
      if (this.isHost) return 'Zu zweit – du kannst starten!';
      return this._wantReady ? 'Du bist bereit – gleich geht’s los' : 'Drück auf Bereit, dann startet der Gastgeber';
    }
    if (ready >= n) return this.isHost ? 'Alle bereit – los!' : 'Alle bereit – gleich geht’s los';
    return `${ready} von ${n} sind bereit`;
  }

  start(rounds) {
    if (!this.isHost || this.state === 'ended' || !this.st || this.st.st === 'run') return;
    if (!this.canStart) return;
    const s = this.st;
    const rs = P.cleanRounds(rounds) || ALL_ROUNDS.slice();
    s.ps = s.ps.filter((e) => e.id === this.pid || ((e.flags & F.CONN) && !(e.flags & F.LEFT)));
    s.gn++;
    s.sd = (crypto.getRandomValues(new Uint32Array(1))[0] >>> 0) || 1;
    s.rs = rs;
    s.ix = -1;
    s.st = 'run';
    s.nb = s.bo ? clamp(4 - s.ps.length, 0, 3) : 0;
    // nach dem Spiel sind alle wieder „nicht bereit“
    for (const e of s.ps) { e.sc = new Array(rs.length).fill(null); e.flags &= ~F.WAIT; e.rd = 0; }
    this._startRound();
  }

  next() {
    if (!this.isHost || this.state === 'ended' || !this.st) return;
    const s = this.st;
    if (s.st !== 'run' || s.ph !== 'd') return;
    if (s.ix + 1 >= s.rs.length) {
      s.st = 'room';
      s.ix = s.rs.length;
      this._commit();
      return;
    }
    this._startRound();
  }

  _startRound() {
    const s = this.st;
    s.ix++;
    s.q++;
    s.ph = 'p';
    s.at = Math.round(this._now() + TIMING.startDelay);
    for (const e of s.ps) e.flags &= ~F.WAIT;
    const nr = s.rs[s.ix];
    this._deadline = s.at + (META[nr]?.maxTime || 30) * 1000 + TIMING.deadlineExtra;
    this._results.set(s.q, new Map());
    this._pruneResults();
    this._commit();
  }

  submitResult(nr, score, detail = {}) {
    const s = this.st;
    if (!s || this.state === 'ended') return;
    const sc = P.int(score, 0, 100, 0);
    this.self.scores[nr] = sc;
    this._recount();
    if (s.st !== 'run' || s.rs[s.ix] !== nr || this._inQ !== s.q) return;
    this._myResult = [s.q, sc];
    this._myDetail = detail && typeof detail === 'object' ? detail : {};
    this._recordResult(this.pid, s.q, sc);
    this._pub({ t: 'r', q: s.q, s: sc });
    this._waitStatus();
    if (this.isHost) queueMicrotask(() => this._hostCheckRound());
  }

  sendLive(data) {
    if (this.state !== 'running' || this._inQ == null || !this.st || this._inQ !== this.st.q) return;
    const d = P.packLive(data);
    const key = JSON.stringify(d);
    if (key === this._liveKey) return;
    this._liveKey = key;
    this._livePending = d;
    this._flushLive();
  }

  /**
   * Mindestabstand zwischen zwei Zwischenständen (ms). Flugrunden (Lage f = [s, ox, oy, v]) brauchen für die Begegnung im
   * Flug mindestens 4 Meldungen je Sekunde: bis 12 Menschen bis zu 5,5/s, bis 24 Menschen 4/s, darüber 2/s (bei vielen
   * Spielern zählt der Eingang: jeder bekommt n × Takt Nachrichten). Übrige Runden bleiben sparsam: höchstens 2,5/s,
   * ab 10 Menschen 1/s, ab 25 Menschen alle 2 s. Ausgang je Leitung bleibt so unter den 8/s, die EMQX verträgt.
   */
  liveGap(d = this._livePending) {
    const n = this._humans().length;
    if (d && Array.isArray(d.f)) return n > 24 ? 500 : n > 12 ? 250 : 180;
    return n >= 25 ? 2000 : n >= 10 ? 1000 : 400;
  }

  _flushLive() {
    if (!this._livePending || this.state === 'ended') return;
    const gap = this.liveGap();
    const t = this._now();
    if (t - this._liveAt < gap) {
      if (!this._liveTimer) this._liveTimer = setTimeout(() => { this._liveTimer = null; this._flushLive(); }, gap - (t - this._liveAt) + 5);
      return;
    }
    this._liveAt = t;
    this._pub({ t: 'l', q: this.st.q, d: this._livePending }, { key: 'l' });
    this._livePending = null;
  }

  leave() {
    if (this.state === 'ended') return;
    const s = this.st;
    if (this.isHost && s) {
      // Übergabe an den verbundenen Menschen mit der kleinsten ID
      const succ = this._humans().filter((e) => e.id !== this.pid && (e.flags & F.CONN)).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
      if (succ) {
        s.he++;
        s.h = succ.id;
        if (s.st === 'run') { const me = this._entry(this.pid); if (me) me.flags = (me.flags | F.LEFT) & ~F.CONN; }
        else s.ps = s.ps.filter((e) => e.id !== this.pid);
        s.v++;
        this._broadcastState();
      }
      this.relay.publish(this.T.ad(this.id, this.pid), null, { retain: true });
    }
    this._pub({ t: 'x' });
    this._shutdown();
  }

  _shutdown() {
    this.state = 'ended';
    this.ended = true;
    clearInterval(this._timer);
    clearTimeout(this._liveTimer);
    clearTimeout(this._joinTimer);
    clearTimeout(this._bcTimer);
    clearTimeout(this._adTimer);
    if (this.relay) { this.relay.close(); }
  }

  _close(reason) {
    if (this.state === 'ended') return;
    this._shutdown();
    this.emit('closed', { reason });
  }

  // ───────────── Hilfen ─────────────
  _entry(id) { return this.st ? this.st.ps.find((e) => e.id === id) || null : null; }
  _humans() { return this.st ? this.st.ps.filter((e) => !(e.flags & F.LEFT)) : []; }
  _pruneResults() { if (this._results.size > 4) { const keys = [...this._results.keys()].sort((a, b) => a - b); for (const k of keys.slice(0, keys.length - 4)) this._results.delete(k); } }

  /** Ergebnis vormerken (alle Clients tun das, damit ein neuer Gastgeber nichts verliert). Eine Wertung je Spieler und Runde. */
  _recordResult(pid, q, score) {
    const s = this.st;
    if (!s || s.st !== 'run' || s.ph !== 'p' || q !== s.q) return false;
    const e = this._entry(pid);
    if (!e || (e.flags & F.WAIT)) return false;
    let m = this._results.get(q);
    if (!m) { m = new Map(); this._results.set(q, m); this._pruneResults(); }
    if (m.has(pid)) return false;
    m.set(pid, P.int(score, 0, 100, 0));
    return true;
  }

  /** Wie viele Teilnehmer der laufenden Runde fehlen noch (nur verbundene zählen)? */
  _missing() {
    const s = this.st;
    if (!s || s.st !== 'run' || s.ph !== 'p') return [];
    const m = this._results.get(s.q) || new Map();
    return s.ps.filter((e) => !(e.flags & (F.WAIT | F.LEFT)) && ((e.flags & F.CONN) || e.id === this.pid) && !m.has(e.id));
  }

  _waitStatus() {
    if (!this._myResult || !this.st || this.st.ph !== 'p') return;
    const n = this._missing().length;
    if (n > 0) this.emit('status', { text: n === 1 ? 'Warte auf einen Mitspieler …' : `Warte auf ${n} Mitspieler …` });
  }

  _pickColor(want, selfId) {
    const s = this.st;
    const used = new Set(s.ps.filter((e) => e.id !== selfId && !(e.flags & F.LEFT)).map((e) => e.ci));
    const botsOn = s.bo && s.ps.length < 4;
    const free = (i) => !used.has(i) && !(botsOn && BOT_CI.includes(i));
    if (free(want)) return want;
    const alt = FREE_CI.find(free);
    return alt ?? want;
  }

  /** Startzeit des Gastgebers in die eigene Uhr umrechnen; null, wenn die Uhrendifferenz nicht verlässlich bekannt ist. */
  _localStartAt() {
    const s = this.st;
    if (!s || !s.at) return null;
    let at;
    if (this.isHost) at = s.at;
    else if (this._clock.ok) at = s.at - this._clock.offset;
    else return null;
    const t = this._now();
    if (at > t + TIMING.startDelay + 4000 || at < t - 60000) return null;
    return at;
  }

  // ───────────── Ankommende Nachrichten ─────────────
  _onMessage({ topic, data, retained }) {
    if (this.state === 'ended') return;
    const tp = P.parseTopic(topic, this._prefix);
    if (!tp) return;
    if (tp.kind === 'query') { if (this.isHost && data && data.t === 'q') this._advertise(true); return; }
    if (tp.gid !== this.id) return;
    const t = this._now();
    if (tp.kind === 'ad') {
      // leere Nachricht = Last Will oder Abmeldung: Spieler verdächtig, nicht sofort getrennt (vielleicht nur ein Broker weg)
      if (data === null && tp.pid !== this.pid && this._heard.has(tp.pid)) {
        this._heard.set(tp.pid, Math.min(this._heard.get(tp.pid), t - TIMING.lost + 4000));
        if (this._hostSeen.has(tp.pid)) this._hostSeen.set(tp.pid, Math.min(this._hostSeen.get(tp.pid), t - TIMING.hostLost + 4000));
      }
      return;
    }
    if (retained || !data) return; // im Spiel gibt es nichts Behaltenes
    const from = tp.pid;
    if (from === this.pid) return;
    if (!this._lim.allow(from, t)) return;
    const known = !!this._entry(from);
    if (known && data.t !== 'x') {
      this._heard.set(from, t);
      // Gastgeber-Nachrichten getrennt zählen: Ob ein Gastgeber schweigt, zeigen nur Stand, Lebenszeichen und Uhr-Pong
      if (this.st && from === this.st.h && (data.t === 'h' || data.t === 's' || data.t === 'o')) this._hostSeen.set(from, t);
    }
    switch (data.t) {
      case 'j': if (this.isHost) this._hostJoin(from, data); break;
      case 'b': this._onBeat(from, data, known); break;
      case 'r': if (known && this._recordResult(from, P.int(data.q, 0, 1e9, -1), data.s)) this._afterResult(); break;
      case 'l': this._onLive(from, data, known); break;
      case 'p': if (this.isHost && known && this._pongs.length < 200 && typeof data.a === 'number' && Number.isFinite(data.a)) this._pongs.push([from, data.a, t]); break;
      case 'y': if (this.isHost && known && t - this._syncSentAt > 1000) { this._syncSentAt = t; this._broadcastState(); } break;
      case 'x': this._onBye(from, known); break;
      case 'k': if (this.isHost && known) this._setRd(from, data.r); break;
      case 's': this._onChunk(from, data); break;
      case 'h': this._onHostBeat(from, data); break;
      case 'o': this._onPong(from, data); break;
      default: break; // Unbekanntes verwerfen
    }
  }

  _afterResult() {
    if (this.isHost) this._hostCheckRound();
    else { this._applyPlayers(); this.emit('roster', { players: this.players }); }
    this._waitStatus();
  }

  _onBeat(from, m, known) {
    if (!known) return;
    if (P.isId(m.h)) {
      if (this._follow.size > 400) this._follow.clear();
      this._follow.set(from, { h: m.h, he: P.int(m.he, 0, 1e6, 0), t: this._now() });
    }
    if (Array.isArray(m.r) && m.r.length === 2 && this._recordResult(from, P.int(m.r[0], 0, 1e9, -1), m.r[1])) this._afterResult();
    if (this.isHost) {
      const e = this._entry(from);
      if (e && !(e.flags & F.CONN) && !(e.flags & F.LEFT)) { e.flags |= F.CONN; this._goneSince.delete(from); this._commit(); }
      // Bereitschaft steckt auch im Lebenszeichen (repariert eine verlorene k-Nachricht und den Gastgeberwechsel)
      if (m.k === 0 || m.k === 1) this._setRd(from, m.k);
      // liegt der Spieler mit dem Stand zurück, bekommt er ihn neu
      if (typeof m.v === 'number' && m.v < this.st.v && this._now() - this._syncSentAt > 1500) { this._syncSentAt = this._now(); this._broadcastState(); }
    }
  }

  _onLive(from, m, known) {
    if (!known || !this.st || P.int(m.q, 0, 1e9, -1) !== this.st.q) return;
    const d = P.cleanLive(m.d);
    if (!d) return;
    const data = { t: this._now() / 1000, ...d };
    this._live.set(from, data);
    this.emit('live', { id: from, data });
  }

  _onBye(from, known) {
    if (!known) return;
    this._heard.set(from, -1e12); // schweigt ab jetzt (auch ein gehender Gastgeber: Übernahme ohne Wartezeit möglich)
    if (this._hostSeen.has(from)) this._hostSeen.set(from, -1e12);
    if (!this.isHost) return;
    const s = this.st, e = this._entry(from);
    if (!e) return;
    if (s.st === 'run') e.flags = (e.flags | F.LEFT) & ~F.CONN;
    else s.ps = s.ps.filter((x) => x.id !== from);
    this._commit();
    this._hostCheckRound();
  }

  /** Gastgeber: Bereitschaft eines Spielers übernehmen (nur im Warteraum). */
  _setRd(from, r) {
    const s = this.st;
    if (!s || s.st !== 'room') return;
    const e = this._entry(from);
    const v = r === 1 ? 1 : 0;
    if (!e || (e.rd ? 1 : 0) === v) return;
    e.rd = v;
    this._commit();
  }

  _hostJoin(from, m) {
    const s = this.st;
    const name = P.cleanName(m.n, 'Klaus');
    let e = this._entry(from);
    if (e) {
      e.name = name;
      if (!(e.flags & F.CONN) || (e.flags & F.LEFT)) { e.flags = (e.flags | F.CONN) & ~F.LEFT; this._goneSince.delete(from); }
      this._commit();
      return;
    }
    if (s.ps.length >= P.MAX_HUMANS || !this._joinLim.allow('j', this._now())) return;
    e = { id: from, name, ci: 0, flags: F.CONN | (s.st === 'run' ? F.WAIT : 0), sc: new Array(s.rs.length).fill(null), rd: s.st === 'room' && m.k === 1 ? 1 : 0 };
    e.ci = this._pickColor(P.int(m.c, 0, PAL.players.length - 1, 0), from);
    s.ps.push(e);
    this._heard.set(from, this._now());
    this._commit();
  }

  // ───────────── Stand: senden, empfangen, anwenden ─────────────
  _rows() { return this.st.ps.map((e) => [e.id, e.name, e.ci, e.flags, e.sc, e.rd ? 1 : 0]); }

  _broadcastState() {
    const s = this.st;
    const head = { st: s.st, gn: s.gn, sd: s.sd, rs: s.rs, ix: s.ix, q: s.q, ph: s.ph, at: s.at, nb: s.nb, bo: s.bo, on: s.on };
    const parts = P.chunkRows(this._rows(), 120 + JSON.stringify(head).length * 1.2);
    parts.forEach((ps, k) => {
      const msg = { t: 's', v: s.v, he: s.he, h: s.h, k, n: parts.length, ps };
      if (k === 0) Object.assign(msg, head);
      this._pub(msg, { key: 's' + k });
    });
    this._hostBeatAt = this._now();
  }

  /** Gastgeber: Stand geändert → Version hoch, an alle, selbst Ereignisse ableiten, Aushang auffrischen. */
  _commit() {
    const s = this.st;
    if (!s || !this.isHost || this.state === 'ended') return;
    if (s.st === 'room') s.nb = s.bo ? clamp(4 - this._humans().length, 0, 3) : 0;
    s.v++;
    // Senden gebündelt: höchstens alle 200 ms ein voller Stand (viele Beitritte auf einmal fluten sonst den Broker)
    const t = this._now();
    if (t - this._bcAt >= 200) { this._bcAt = t; this._broadcastState(); }
    else if (!this._bcTimer) this._bcTimer = setTimeout(() => { this._bcTimer = null; if (this.isHost && this.state !== 'ended') { this._bcAt = this._now(); this._broadcastState(); } }, 200 - (t - this._bcAt));
    this._sync();
    this._advertise(false);
  }

  /** Darf dieser Absender einen Stand mit Gastgeber h und Epoche he schicken? */
  _acceptHost(from, h, he, v) {
    const cur = this.st;
    if (!cur) return from === h;
    const t = this._now();
    if (he < cur.he) return false;
    if (he === cur.he) {
      if (h === cur.h) return from === h && v > cur.v;
      // zwei gleichzeitige Übernahmen derselben Epoche: kleinere ID gewinnt – aber nur kurz nach einer echten Übernahme,
      // sonst könnte sich jeder mit einer kleinen ID zum Gastgeber erklären
      return from === h && h < cur.h && !!this._entry(h) && this._epoch.takeover && t - this._epoch.at < 20000;
    }
    // höhere Epoche = Gastgeberwechsel
    if (from === cur.h) return true; // Übergabe durch den bisherigen Gastgeber
    if (from !== h || !this._entry(h)) return false; // nur Menschen aus der Besetzung dürfen übernehmen
    if (cur.h === this.pid) {
      // Ich bin Gastgeber und jemand erklärt sich zum Nachfolger. Nur abtreten, wenn ich abgeschnitten war
      // (Verbindung kürzlich weg, oder ich höre niemanden außer ihm) oder ein Dritter ihm schon folgt.
      if (t - this._lastOffline < 30000) return true;
      let heardOther = false, follows = false;
      for (const e of cur.ps) {
        if (e.id === this.pid || e.id === from) continue;
        if (t - (this._heard.get(e.id) ?? -1e12) < TIMING.hostLost) heardOther = true;
        const f = this._follow.get(e.id);
        if (f && f.h === h && f.he >= he && t - f.t < 15000) follows = true;
      }
      return follows || !heardOther;
    }
    // Alle anderen folgen nur, wenn der bisherige Gastgeber auch aus ihrer Sicht schweigt.
    return t - (this._hostSeen.get(cur.h) ?? -1e12) > TIMING.hostLost * 0.75;
  }

  _onChunk(from, m) {
    const h = P.isId(m.h) ? m.h : null;
    const v = P.int(m.v, 0, 1e9, -1), he = P.int(m.he, 0, 1e6, -1), k = P.int(m.k, 0, 63, -1), n = P.int(m.n, 1, 64, 0);
    if (!h || v < 0 || he < 0 || k < 0 || !n || k >= n || !Array.isArray(m.ps)) return;
    if (!this._acceptHost(from, h, he, v)) return;
    const key = `${from}|${he}|${v}`;
    let c = this._chunks.get(key);
    if (!c) {
      if (this._chunks.size > 8) { const old = [...this._chunks.keys()].slice(0, this._chunks.size - 6); for (const x of old) this._chunks.delete(x); }
      c = { n, parts: new Array(n), got: 0 };
      this._chunks.set(key, c);
    }
    if (c.n !== n || c.parts[k]) return;
    c.parts[k] = m;
    c.got++;
    if (c.got < n) return;
    this._chunks.delete(key);
    this._applyState(from, h, he, v, c.parts);
  }

  _applyState(from, h, he, v, parts) {
    const head = P.cleanHead(parts[0]);
    if (!head) return;
    const ps = [], seen = new Set();
    for (const part of parts) {
      for (const row of part.ps.slice(0, P.MAX_HUMANS)) {
        const e = P.cleanPlayerRow(row, head.rs.length);
        if (!e || seen.has(e.id) || ps.length >= P.MAX_HUMANS) continue;
        seen.add(e.id);
        ps.push(e);
      }
    }
    if (!seen.has(h)) return; // der Gastgeber muss selbst in der Besetzung stehen
    if (!this.st && this._hostHint && from !== this._hostHint && this._now() - this._joinStart < 2500) return; // erst dem Aushang glauben
    const prevHost = this.st ? this.st.h : null;
    if (!this.st || he !== this.st.he || h !== this.st.h) this._epoch = { he, at: this._now(), takeover: !!this.st && from === h && from !== prevHost };
    const st = { v, he, h, ...head, ps };
    // Übergabe an mich: Startzeit noch mit der alten Uhrendifferenz in die eigene Uhr umrechnen
    if (h === this.pid && prevHost && prevHost !== this.pid && st.at) st.at = this._clock.ok ? Math.round(st.at - this._clock.offset) : Math.round(this._now());
    this.st = st;
    this._heard.set(h, this._now());
    this._hostSeen.set(h, this._now());
    if (h !== prevHost) this._clockReset();
    this._sync();
    if (this.isHost && prevHost !== this.pid) this._onBecameHost(prevHost);
    // Stehe ich nicht (mehr) in der Besetzung? Dann erneut anklopfen.
    if (!seen.has(this.pid) && !this._joinWait) {
      this._sendJoin(false);
      if (!this._outSince) this._outSince = this._now();
    } else this._outSince = 0;
    if (this._joinWait && seen.has(this.pid)) { const w = this._joinWait; this._joinWait = null; w.resolve(this); }
  }

  _onHostBeat(from, m) {
    const s = this.st;
    if (!s) return;
    const he = P.int(m.he, 0, 1e6, -1), v = P.int(m.v, 0, 1e9, -1);
    if (from !== s.h) { if (he > s.he) this._requestSync(); return; }
    if (v > s.v) this._requestSync();
  }

  _requestSync() {
    const t = this._now();
    if (t - this._syncReqAt < 1500) return;
    this._syncReqAt = t;
    this._pub({ t: 'y' });
  }

  // ───────────── Uhrenabgleich (NTP-artig, über den Gastgeber) ─────────────
  _clockReset() { this._clock = { samples: [], offset: 0, ok: false, rtt: Infinity }; this._pingAt = -1e9; }

  _onPong(from, m) {
    const s = this.st;
    if (!s || from !== s.h || this.isHost || !Array.isArray(m.r) || typeof m.b !== 'number' || !Number.isFinite(m.b)) return;
    const t3 = this._now();
    for (const row of m.r.slice(0, 64)) {
      if (!Array.isArray(row) || row[0] !== this.pid) continue;
      const a = row[1], d = row[2];
      if (typeof a !== 'number' || typeof d !== 'number' || !Number.isFinite(a) || !Number.isFinite(d) || d < 0 || d > 10000) continue;
      const rtt = t3 - a - d;
      if (a > t3 || rtt < 0 || rtt > 5000) continue;
      // Versatz = Uhr des Gastgebers − eigene Uhr
      const offset = ((m.b - d - a) + (m.b - t3)) / 2;
      const c = this._clock;
      c.samples.push({ rtt, offset });
      if (c.samples.length > 8) c.samples.shift();
      const best = c.samples.reduce((x, y) => (y.rtt < x.rtt ? y : x));
      c.offset = best.offset;
      c.rtt = best.rtt;
      c.ok = best.rtt < 1500;
    }
  }

  // ───────────── Ableiten: Stand → Spieler-Objekte und Ereignisse ─────────────
  _applyPlayers() {
    const s = this.st;
    const humans = [];
    const roundDone = (i) => (s.st === 'run' ? i < s.ix || (i === s.ix && s.ph === 'd') : s.gn > 0 && i < s.rs.length);
    const prov = s.st === 'run' && s.ph === 'p' ? this._results.get(s.q) : null;
    const keep = new Set();
    for (const e of s.ps) {
      if (s.st === 'room' && (e.flags & F.LEFT)) continue;
      let p = this._pmap.get(e.id);
      if (!p) { p = makePlayer({ id: e.id, name: e.name, color: P.colorAt(e.ci) }); this._pmap.set(e.id, p); }
      p.name = e.name;
      p.color = P.colorAt(e.ci);
      p.connected = e.id === this.pid ? this.relay.online : !!(e.flags & F.CONN);
      p.isHost = e.id === s.h;
      p.waiting = !!(e.flags & F.WAIT);
      // bereit: Gastgeber immer; man selbst nach eigenem Wunsch (sofort sichtbar), alle anderen laut Stand des Gastgebers
      p.ready = p.isHost || (e.id === this.pid ? (s.st === 'room' && this._wantReady) : e.rd === 1);
      p.scores = [];
      s.rs.forEach((nr, i) => {
        let v = e.sc[i];
        if (v == null && prov && i === s.ix && prov.has(e.id)) v = prov.get(e.id);
        if (v == null && e.id === this.pid && i === s.ix && this._myResult && this._myResult[0] === s.q) v = this._myResult[1];
        if (v != null) p.scores[nr] = v;
      });
      keep.add(e.id);
      humans.push(p);
    }
    for (const id of [...this._pmap.keys()]) if (!keep.has(id) && id !== this.pid) this._pmap.delete(id);
    if (!keep.has(this.pid)) { this.self.isHost = false; }
    const bots = [];
    for (let i = 0; i < s.nb && i < BOTS.length; i++) {
      const b = BOTS[i];
      let p = this._bots.get(b.id);
      if (!p) { p = makePlayer({ id: b.id, name: b.name, color: b.color, isBot: true, bot: b }); p.isHost = false; p.ready = true; this._bots.set(b.id, p); }
      p.scores = [];
      s.rs.forEach((nr, k) => { if (roundDone(k)) p.scores[nr] = botScoreFor(s.sd, b, nr); });
      bots.push(p);
    }
    this.players = [...humans, ...bots];
    this.seed = s.sd;
    this.rounds = s.rs.slice();
    this.isHost = s.h === this.pid;
    this.title = 'Spiel von ' + s.on;
    this._recount();
  }

  _roundResults(ix) {
    const s = this.st;
    const nr = s.rs[ix];
    const out = [];
    for (const p of this.players) {
      const v = p.scores[nr];
      if (v == null) continue;
      if (!p.isBot) { const e = this._entry(p.id); if (e && (e.flags & F.WAIT)) continue; }
      out.push({ id: p.id, score: v, detail: p.isSelf ? this._myDetail : {} });
    }
    return out;
  }

  _emitRoundEnd(ix) {
    const s = this.st;
    this._endedQ = this._inQ;
    this.emit('roundEnd', { nr: s.rs[ix], results: this._roundResults(ix), standings: this.standings() });
  }

  _rosterKey() {
    return this.players.map((p) => `${p.id}:${p.name}:${p.color}:${p.connected ? 1 : 0}:${p.isHost ? 1 : 0}:${p.waiting ? 1 : 0}:${p.ready ? 1 : 0}`).join('|');
  }

  _sync() {
    const s = this.st;
    if (!s) return;
    // ein Spiel beginnt: eigene Bereitschaft zurücksetzen (nach dem Spiel sind alle wieder „nicht bereit“)
    if (s.st === 'run') this._wantReady = false;
    const prev = this._view;
    const wasHost = this.isHost;
    this._applyPlayers();
    const rosterKey = this._rosterKey();
    const view = { h: s.h, gn: s.gn, q: s.q, ph: s.ph, st: s.st, rosterKey };
    this._view = view;
    if (!prev) {
      // erster Stand nach dem Beitritt: keine Spielereignisse, nur die Besetzung
      this.state = s.st === 'run' ? 'running' : 'room';
      this.index = s.st === 'run' ? s.ix : -1;
      this.emit('roster', { players: this.players });
      return;
    }
    if (view.h !== prev.h) {
      this.emit('host', { isHost: this.isHost });
      const hp = this.player(s.h);
      if (prev.h) this.emit('status', { text: this.isHost ? 'Du bist jetzt Gastgeber.' : `${hp ? hp.name : 'Jemand'} ist jetzt Gastgeber.` });
      if (wasHost && !this.isHost) this._onLostHost();
    }
    const me = this._entry(this.pid);
    if (s.st === 'run') {
      if (s.gn !== prev.gn || s.q !== prev.q) {
        if (this._inQ != null && this._endedQ !== this._inQ && prev.gn === s.gn && this._inIx >= 0) this._emitRoundEnd(this._inIx);
        if (s.gn !== prev.gn) { this._played = false; this._inQ = null; this._myResult = null; }
        this.state = 'running';
        this.index = s.ix;
        if (me && !(me.flags & F.WAIT) && !(me.flags & F.LEFT)) {
          this._inQ = s.q;
          this._inIx = s.ix;
          this._played = true;
          this._myResult = null;
          this._myDetail = {};
          this._live.clear();
          this._liveKey = '';
          this._livePending = null;
          const e = { nr: s.rs[s.ix], index: s.ix, total: s.rs.length, seed: this.roundSeed(s.rs[s.ix]) };
          const at = this._localStartAt();
          if (at != null) e.startAt = at;
          this.emit('roundStart', e);
        }
      }
      this.state = 'running';
      if (s.ph === 'd' && this._inQ === s.q && this._endedQ !== s.q) this._emitRoundEnd(s.ix);
    } else {
      if (prev.st === 'run') {
        if (this._inQ != null && this._endedQ !== this._inQ && this._inIx >= 0) this._emitRoundEnd(this._inIx);
        this.state = 'room';
        this.index = -1;
        if (this._played && prev.gn === s.gn) this.emit('gameEnd', { standings: this.standings() });
        this._played = false;
        this._inQ = null;
      }
      this.state = 'room';
    }
    if (view.rosterKey !== prev.rosterKey || view.st !== prev.st || view.q !== prev.q || view.ph !== prev.ph) this.emit('roster', { players: this.players });
  }

  // ───────────── Gastgeber-Pflichten ─────────────
  _onBecameHost(prevHost) {
    const s = this.st;
    this.relay.subscribe(this.T.query);
    // Aushang des bisherigen Gastgebers abräumen (die Lobby-Anzeige zieht um)
    if (prevHost && prevHost !== this.pid) this.relay.publish(this.T.ad(this.id, prevHost), null, { retain: true });
    if (s.st === 'run' && s.ph === 'p') {
      const nr = s.rs[s.ix];
      const base = Math.max(s.at || 0, this._now() - (META[nr]?.maxTime || 30) * 1000);
      this._deadline = base + (META[nr]?.maxTime || 30) * 1000 + TIMING.deadlineExtra;
    }
    this._closedAt = this._now();
    this._adKey = '';
    this._advertise(true);
  }

  _onLostHost() {
    this.relay.unsubscribe(this.T.query);
    this.relay.publish(this.T.ad(this.id, this.pid), null, { retain: true });
  }

  /** Übernahme, wenn der Gastgeber schweigt. Deterministisch: kleinste ID unter den verbundenen Menschen. */
  _becomeHost() {
    const s = this.st;
    const old = s.h;
    const e = this._entry(old);
    if (e) e.flags &= ~F.CONN;
    for (const id of this._heard.keys()) if (id !== this.pid && !this._entry(id)) this._heard.delete(id);
    s.he++;
    s.h = this.pid;
    this._epoch = { he: s.he, at: this._now(), takeover: true };
    // Startzeit in die eigene Uhr umrechnen (Frist der laufenden Runde); mitgehörte Ergebnisse liegen schon in _results
    if (s.at) s.at = this._clock.ok ? Math.round(s.at - this._clock.offset) : Math.round(this._now());
    this._clockReset();
    this.isHost = true;
    this._onBecameHost(old);
    this._commit();
  }

  _hostCheckRound() {
    const s = this.st;
    if (!this.isHost || !s || s.st !== 'run' || s.ph !== 'p') return;
    if (this._missing().length && this._now() < this._deadline) return;
    const m = this._results.get(s.q) || new Map();
    for (const e of s.ps) if (!(e.flags & F.WAIT)) e.sc[s.ix] = m.has(e.id) ? m.get(e.id) : 0;
    s.ph = 'd';
    this._closedAt = this._now();
    this._commit();
  }

  /** force: false = nur bei Änderung oder fälliger Auffrischung, true = Antwort auf „Wer ist da?“ (gedrosselt, aber nie
   *  verschluckt: zu frühe Anfragen werden kurz darauf gesammelt beantwortet), 'now' = sofort (neue Leitung). */
  _advertise(force) {
    const s = this.st;
    if (!this.isHost || !s || this.state === 'ended') return;
    const ad = { t: 'a', on: s.on, n: this._humans().filter((e) => e.flags & F.CONN).length, st: s.st === 'run' ? 'r' : 'o', r: s.st === 'run' ? s.ix + 1 : 0, tt: s.rs.length || P.ROUNDS_MAX };
    const key = JSON.stringify(ad);
    const t = this._now();
    const gap = force === 'now' ? 0 : force ? 400 : TIMING.ad;
    if (key === this._adKey && t - this._adAt < gap) {
      if (force && !this._adTimer) this._adTimer = setTimeout(() => { this._adTimer = null; this._advertise(true); }, gap - (t - this._adAt) + 20);
      return;
    }
    this._adKey = key;
    this._adAt = t;
    this.relay.publish(this.T.ad(this.id, this.pid), ad, { retain: true, key: 'ad' });
  }

  _hostTick(t) {
    const s = this.st;
    if (t - this._hostBeatAt >= TIMING.hostBeat) { this._hostBeatAt = t; this._pub({ t: 'h', v: s.v, he: s.he }, { key: 'h' }); }
    if (this._pongs.length) {
      const list = this._pongs.splice(0, 40);
      this._pub({ t: 'o', b: Math.round(t), r: list.map(([id, a, tr]) => [id, a, Math.round(t - tr)]) });
    }
    let changed = false;
    for (const e of s.ps) {
      if (e.id === this.pid) { if (!(e.flags & F.CONN)) { e.flags |= F.CONN; changed = true; } continue; }
      const heard = this._heard.get(e.id) ?? -1e12;
      if ((e.flags & F.CONN) && t - heard > TIMING.lost) { e.flags &= ~F.CONN; this._goneSince.set(e.id, t); changed = true; }
    }
    if (s.st === 'room') {
      const before = s.ps.length;
      s.ps = s.ps.filter((e) => e.id === this.pid || (!(e.flags & F.LEFT) && ((e.flags & F.CONN) || t - (this._goneSince.get(e.id) ?? t) < TIMING.roomDrop)));
      if (s.ps.length !== before) changed = true;
    }
    if (changed) this._commit();
    this._hostCheckRound();
    if (s.st === 'run' && s.ph === 'd' && t - (this._closedAt || t) > TIMING.autoNext) this.next();
    this._advertise(false);
  }

  // ───────────── Takt ─────────────
  _tick() {
    if (this.state === 'ended') return;
    const t = this._now();
    const s = this.st;
    if (!this.relay.online) {
      if (!this._offlineSince) this._offlineSince = t;
      if (t - this._offlineSince > TIMING.offlineClose) this._close('Die Verbindung zum Nikolaus-Funk ist abgerissen.');
      return;
    }
    this._offlineSince = 0;
    if (!s) return;
    // eigenes Lebenszeichen (trägt das eigene Ergebnis mit, falls die Meldung verloren ging)
    if (t - this._beatAt >= TIMING.beat) {
      this._beatAt = t;
      const b = { t: 'b', v: s.v, h: s.h, he: s.he };
      if (this._myResult && s.st === 'run' && s.ph === 'p' && this._myResult[0] === s.q) b.r = this._myResult;
      if (s.st === 'room' && !this.isHost) b.k = this._wantReady ? 1 : 0;
      this._pub(b, { key: 'b' });
    }
    if (this.isHost) { this._hostTick(t); return; }
    // Uhr-Ping an den Gastgeber: anfangs viermal kurz hintereinander, danach alle 15 s
    if (t - this._pingAt >= (this._clock.samples.length < 4 ? 400 : 15000)) { this._pingAt = t; this._pub({ t: 'p', a: Math.round(t * 10) / 10 }); }
    // Gastgeber ausgefallen?
    const hostHeard = this._hostSeen.get(s.h) ?? t;
    if (!this._hostSeen.has(s.h)) this._hostSeen.set(s.h, t);
    if (t - hostHeard > TIMING.hostLost && this.relay.onlineFor > 5000) this._considerTakeover(t);
    else this._waitFor = null;
    // nicht mehr in der Besetzung und es klappt nicht → Sitzung beenden
    if (this._outSince && t - this._outSince > 12000) this._close('Du bist nicht mehr in diesem Spiel.');
    else if (this._outSince) this._sendJoin(false);
  }

  _considerTakeover(t) {
    const s = this.st;
    const alive = s.ps.filter((e) => e.id === this.pid || (e.id !== s.h && !(e.flags & F.LEFT) && !this._skip.has(e.id) && t - (this._heard.get(e.id) ?? -1e12) < TIMING.lost));
    if (!alive.some((e) => e.id === this.pid)) return; // ich stehe nicht in der Besetzung
    alive.sort((a, b) => (a.id < b.id ? -1 : 1));
    const next = alive[0];
    if (next.id === this.pid) { this._waitFor = null; this._becomeHost(); return; }
    // ein anderer ist dran; übernimmt er nicht binnen 6 s, wird er übersprungen
    if (!this._waitFor || this._waitFor.id !== next.id) this._waitFor = { id: next.id, t };
    else if (t - this._waitFor.t > 6000) { this._skip.add(next.id); this._waitFor = null; }
  }

  _onRelayStatus(status) {
    if (this.state === 'ended') return;
    if (status === 'online') {
      this._everOnline = true;
      if (this._wasOffline) { this._wasOffline = false; this.emit('status', { text: 'Wieder verbunden.' }); this._requestSync(); }
    } else if (this._everOnline && !this._wasOffline && this.st) {
      this._wasOffline = true;
      this._lastOffline = this._now();
      this.emit('status', { text: 'Verbindung wackelt – ich versuche es weiter …' });
    }
    if (this.st) { this._applyPlayers(); this.emit('roster', { players: this.players }); }
  }
}
