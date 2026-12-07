// Lobby: Liste der laufenden und offenen Spiele. Jeder Gastgeber hängt einen kleinen, behaltenen Aushang aus
// (<P>/l/<spiel>/<gastgeber>) und frischt ihn alle 8 s auf; beim Gehen löscht er ihn, bei Verbindungsabbruch der Last Will.
//
// Frische ohne fremde Uhren: Behaltene Aushänge können uralt sein (Broker-Neustart, verlorener Will). Gezeigt wird ein Spiel erst,
// wenn sein Aushang FRISCH ankommt (nicht als behaltene Kopie beim Abonnieren) – deshalb fragt die Lobby nach dem Abonnieren
// „Wer ist da?“, und lebende Gastgeber antworten sofort mit einem neuen Aushang. Kommt 22 s lang keine Auffrischung, verschwindet
// das Spiel aus der Liste. Aushänge, die nie oder seit 45 s nicht mehr aufgefrischt wurden, löscht die Lobby auf dem Broker
// (Karteileichen-Räumung). Zeitstempel fremder Geräte werden nirgends verwendet.
import { Emitter } from '../core/util.js';
import { Relay } from './relay.js';
import { MultiSession } from './multi.js';
import * as P from './proto.js';

export const LOBBY_TIMING = { visible: 22000, stale: 45000, ghost: 25000, sweep: 2000 };

const TEXTS = { offline: 'Keine Verbindung zum Nikolaus-Funk', connecting: 'Verbinde mit dem Nikolaus-Funk …', online: 'Mit dem Nikolaus-Funk verbunden' };

export class Lobby extends Emitter {
  /** o: { name, color, prefix, brokers, reserve, clock, base } */
  constructor(o = {}) {
    super();
    this.o = { ...o };
    this.name = P.cleanName(o.name, 'Klaus');
    this.color = o.color;
    this.status = 'offline';
    this.games = [];
    this.T = P.topics(o.prefix);
    this._prefix = o.prefix || P.PREFIX;
    this._now = o.clock || (() => performance.now());
    this._ads = new Map();       // 'spiel/gastgeber' → { gid, pid, ad, live, first, killed }
    this._lim = new Map();
    this.relay = null;
    this._connecting = null;
    this._subAt = 0;
    this._key = '';
    this.stats = { killed: 0 };
  }

  setProfile({ name, color } = {}) {
    if (name != null) this.name = P.cleanName(name, this.name);
    if (color != null) this.color = color;
  }

  /** Verbindet mit dem Relay und abonniert die Aushänge. Mehrfacher Aufruf ist harmlos. */
  connect() {
    if (this.relay && this.status === 'online') return Promise.resolve(this);
    if (this._connecting) return this._connecting;
    if (!this.relay) {
      this.relay = new Relay({ brokers: this.o.brokers, reserve: this.o.reserve });
      this.relay.on('message', (m) => { try { this._onMessage(m); } catch (e) { console.error('[Lobby]', e); } });
      this.relay.on('status', ({ status }) => this._onStatus(status));
      // jede neu verbundene Leitung fragt noch einmal – die erste Antwort kann über eine Leitung gekommen sein, die wir da noch nicht hatten
      this.relay.on('link', ({ up }) => { if (up) this._ask(300); });
      this.relay.subscribe(this.T.adsAll);
      this._timer = setInterval(() => { try { this._sweep(); } catch (e) { console.error('[Lobby]', e); } }, LOBBY_TIMING.sweep);
    }
    this._setStatus(this.relay.status === 'online' ? 'online' : 'connecting');
    this._connecting = this.relay.start().then(() => { this._connecting = null; return this; }, (e) => { this._connecting = null; this._setStatus(this.relay ? this.relay.status : 'offline'); throw e; });
    return this._connecting;
  }

  disconnect() {
    clearInterval(this._timer);
    if (this.relay) this.relay.close();
    this.relay = null;
    this._connecting = null;
    this._ads.clear();
    this._setStatus('offline');
    this._publishList(true);
  }

  /** Eröffnet ein Spiel; man selbst ist Gastgeber. */
  createGame({ bots = true } = {}) {
    return MultiSession.host({ ...this._sessionOpts(), bots });
  }

  /** Tritt einem Spiel bei. Lehnt ab, wenn es das Spiel nicht gibt oder der Gastgeber nicht antwortet. */
  joinGame(id) {
    const gid = String(id ?? '').trim().toLowerCase();
    if (!P.isId(gid)) return Promise.reject(new Error('Unbekanntes Spiel'));
    // bekannter Gastgeber laut Aushang (frischester), damit ein Fremder dem Beitretenden keinen falschen Stand unterschiebt
    let hint = null, best = -1;
    for (const a of this._ads.values()) if (a.gid === gid && a.live > best) { best = a.live; hint = a.pid; }
    return MultiSession.join({ ...this._sessionOpts(), gid, hostHint: hint });
  }

  _sessionOpts() {
    const o = this.o;
    return { name: this.name, color: this.color, prefix: o.prefix, brokers: o.brokers, reserve: o.reserve, clock: o.clock, base: o.base };
  }

  _setStatus(s) {
    if (s === this.status) return;
    this.status = s;
    this.emit('status', { status: s, text: TEXTS[s] || '' });
  }

  _onStatus(status) {
    this._setStatus(status);
    if (status === 'online') {
      this._subAt = this._now();
      // „Wer ist da?“ – lebende Gastgeber antworten mit einem frischen Aushang
      this._ask(0);
    }
  }

  /** Fragt „Wer ist da?“, höchstens einmal je gap Millisekunden. */
  _ask(gap) {
    const t = this._now();
    if (!this.relay || !this.relay.online || t - (this._askAt ?? -1e12) < gap) return;
    this._askAt = t;
    this.relay.publish(this.T.query, { t: 'q' });
  }

  _onMessage({ topic, data, retained }) {
    const tp = P.parseTopic(topic, this._prefix);
    if (!tp || tp.kind !== 'ad') return;
    const key = tp.gid + '/' + tp.pid;
    const t = this._now();
    if (data === null) {
      if (this._ads.delete(key)) this._publishList();
      return;
    }
    if (data.t !== 'a') return;
    // je Aushang höchstens 4 Nachrichten pro Sekunde
    let l = this._lim.get(key);
    if (!l) { if (this._lim.size > 2000) this._lim.clear(); l = { n: 0, t }; this._lim.set(key, l); }
    if (t - l.t > 1000) { l.n = 0; l.t = t; }
    if (++l.n > 4) return;
    const ad = {
      on: P.cleanName(data.on),
      n: P.int(data.n, 0, 100000, 0),
      st: data.st === 'r' ? 'r' : 'o',
      r: P.int(data.r, 0, P.ROUNDS_MAX, 0),
      tt: P.int(data.tt, 1, P.ROUNDS_MAX, P.ROUNDS_MAX),
    };
    let e = this._ads.get(key);
    if (!e) {
      if (this._ads.size > 500) return; // Flutschutz
      e = { gid: tp.gid, pid: tp.pid, ad, live: 0, first: t, killed: false };
      this._ads.set(key, e);
    }
    e.ad = ad;
    if (!retained) e.live = t;
    // nur behalten gesehen: nachfragen, ob der Gastgeber noch lebt (gedrosselt, damit alte Leichen keine Flut auslösen)
    else if (!e.live) this._ask(3000);
    this._publishList();
  }

  /** Regelmäßig: Veraltetes ausblenden, Karteileichen auf dem Broker löschen. */
  _sweep() {
    const t = this._now();
    const online = this.relay && this.relay.online;
    for (const [key, e] of this._ads) {
      const ghost = !e.live && t - e.first > LOBBY_TIMING.ghost && online && t - this._subAt > LOBBY_TIMING.ghost;
      const stale = e.live && t - e.live > LOBBY_TIMING.stale && online;
      if ((ghost || stale) && !e.killed) {
        e.killed = true;
        this.stats.killed++;
        this.relay.publish(this.T.ad(e.gid, e.pid), null, { retain: true });
        this._ads.delete(key);
      }
    }
    this._publishList();
  }

  _publishList(force = false) {
    const t = this._now();
    const byGame = new Map();
    for (const e of this._ads.values()) {
      if (!e.live || t - e.live > LOBBY_TIMING.visible || e.ad.n < 1) continue;
      const cur = byGame.get(e.gid);
      if (!cur || e.live > cur.live) byGame.set(e.gid, e);
    }
    const games = [...byGame.values()].map((e) => ({
      id: e.gid, title: 'Spiel von ' + e.ad.on, players: e.ad.n, state: e.ad.st === 'r' ? 'running' : 'open',
      round: e.ad.r, total: e.ad.tt, joinable: true,
    }));
    games.sort((a, b) => (a.state === b.state ? b.players - a.players || (a.id < b.id ? -1 : 1) : a.state === 'open' ? -1 : 1));
    const key = JSON.stringify(games);
    if (!force && key === this._key) return;
    this._key = key;
    this.games = games;
    this.emit('games', { games });
  }
}
