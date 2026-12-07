// Spielsitzung: wer spielt mit, welche Runde läuft, wer hat wie viele Punkte.
// Zwei Fassungen mit DERSELBEN Schnittstelle: SoloSession (hier, mit Bot-Nikoläusen) und MultiSession (net/, übers Netz).
// Das Spiel (game.js) spricht nur diese Schnittstelle an und weiß nicht, welche Fassung läuft.
//
// ── Schnittstelle ──
//   session.mode            'solo' | 'multi'
//   session.isHost          darf starten und weiterschalten
//   session.seed            Spiel-Seed (bei allen gleich)
//   session.self            eigener Spieler
//   session.players         alle Spieler inkl. Bots: { id, name, color (Hex), isBot, isSelf, connected, total, scores: [] }
//                           scores[nr] = Punkte der Runde nr (1..10), undefined = noch offen
//   session.rounds          Liste der Rundennummern dieses Spiels, z. B. [1..10] oder [4]
//   session.index           Index der laufenden Runde in rounds (-1 vor dem Start)
//   session.roundSeed(nr)   Seed für die Runde (bei allen gleich)
//   session.botScore(id,nr) vorherbestimmte Punkte eines Bots in einer Runde (bei allen gleich)
//   session.start(rounds)   Spiel beginnen (nur Host) → Ereignis 'roundStart'
//   session.sendLive(data)  eigener Zwischenstand während der Runde (wird gedrosselt verschickt)
//   session.live(id)        letzter Zwischenstand eines Mitspielers: { t (Empfangszeit, s), p, sc, f? } oder null
//   session.submitResult(nr, score, detail)   eigenes Ergebnis melden → später Ereignis 'roundEnd'
//   session.next()          nächste Runde (nur Host) → 'roundStart' oder 'gameEnd'
//   session.leave()         Sitzung verlassen
//   session.standings()     Spieler sortiert nach Gesamtpunkten: [{ player, total, rank }]
// Nur MultiSession (Sammelraum): players[i].ready, session.ready, session.setReady(an), session.canStart, session.startHint –
// siehe konzept/handbuch.md, Abschnitt 4.8. SoloSession kennt diese Felder nicht.
//
// ── Ereignisse ──
//   'roster'      { players }                         jemand kam, ging oder änderte sich
//   'roundStart'  { nr, index, total, seed }          Runde laden und spielen
//   'roundEnd'    { nr, results: [{ id, score, detail }], standings }
//   'gameEnd'     { standings }
//   'live'        { id, data }                        Zwischenstand eines Mitspielers
//   'status'      { text }                            z. B. „Warte auf 2 Mitspieler …“
import { Emitter, RNG, hashStr, mixSeed, clamp } from '../core/util.js';
import { PAL } from '../core/build.js';

export const BOTS = [
  { id: 'bot-dom', name: 'Dom-Klaus', color: PAL.players[4], skill: 0.74, home: [2, 3, 4], spruch: 'Ich kenn hier jede Taube beim Vornamen.' },
  { id: 'bot-alt', name: 'Altstadt-Klaus', color: PAL.players[2], skill: 0.62, home: [5, 6, 7], spruch: 'Et hätt noch immer jot jejange.' },
  { id: 'bot-hafen', name: 'Hafen-Klaus', color: PAL.players[1], skill: 0.68, home: [8, 9, 10], spruch: 'Leinen los, ihr Landratten im Bischofsmantel!' },
];

/** Vorherbestimmte Bot-Punkte: hängen nur von Seed, Bot und Runde ab. Im Mehrspieler rechnet jeder Client dasselbe aus. */
export function botScoreFor(seed, bot, nr) {
  const r = new RNG(mixSeed(seed, bot.id + ':' + nr));
  let s = 38 + bot.skill * 42 + r.gauss() * 13;
  if (bot.home && bot.home.includes(nr)) s += 9;
  return Math.round(clamp(s, 8, 98));
}

export function makePlayer(o) {
  return { id: o.id, name: o.name, color: o.color ?? PAL.players[0], isBot: !!o.isBot, isSelf: !!o.isSelf, connected: true, total: 0, scores: [], bot: o.bot || null };
}

/** Gemeinsame Teile beider Fassungen. */
export class SessionBase extends Emitter {
  constructor() {
    super();
    this.mode = 'solo';
    this.isHost = true;
    this.seed = 1;
    this.self = null;
    this.players = [];
    this.rounds = [];
    this.index = -1;
    this.ended = false;
    this._live = new Map();
  }
  roundSeed(nr) { return mixSeed(this.seed, 'runde:' + nr); }
  botScore(id, nr) {
    const p = this.players.find((q) => q.id === id);
    return p && p.bot ? botScoreFor(this.seed, p.bot, nr) : 0;
  }
  player(id) { return this.players.find((p) => p.id === id) || null; }
  live(id) { return this._live.get(id) || null; }
  get currentNr() { return this.rounds[this.index] ?? 0; }
  standings() {
    const list = this.players.map((p) => ({ player: p, total: p.total }));
    list.sort((a, b) => b.total - a.total || (a.player.isSelf ? -1 : 1));
    let rank = 0, last = null;
    list.forEach((e, i) => { if (e.total !== last) { rank = i + 1; last = e.total; } e.rank = rank; });
    return list;
  }
  _recount() { for (const p of this.players) p.total = p.scores.reduce((a, b) => a + (b || 0), 0); }
  sendLive() {}
  leave() { this.ended = true; }
}

export class SoloSession extends SessionBase {
  constructor({ seed = (Math.random() * 2 ** 31) | 0, name = 'Kran-Klaus', color = PAL.players[0], bots = 3 } = {}) {
    super();
    this.seed = seed >>> 0;
    this.self = makePlayer({ id: 'ich', name, color, isSelf: true });
    this.players = [this.self, ...BOTS.slice(0, bots).map((b) => makePlayer({ id: b.id, name: b.name, color: b.color, isBot: true, bot: b }))];
  }
  start(rounds) {
    this.rounds = rounds.slice();
    this.index = -1;
    this.ended = false;
    for (const p of this.players) { p.scores = []; p.total = 0; }
    this.next();
  }
  next() {
    if (this.ended) return;
    this.index++;
    if (this.index >= this.rounds.length) {
      this.ended = true;
      this.emit('gameEnd', { standings: this.standings() });
      return;
    }
    const nr = this.rounds[this.index];
    this._live.clear();
    this.emit('roundStart', { nr, index: this.index, total: this.rounds.length, seed: this.roundSeed(nr) });
  }
  submitResult(nr, score, detail = {}) {
    this.self.scores[nr] = score;
    const results = [{ id: this.self.id, score, detail }];
    for (const p of this.players) {
      if (!p.isBot) continue;
      p.scores[nr] = this.botScore(p.id, nr);
      results.push({ id: p.id, score: p.scores[nr], detail: {} });
    }
    this._recount();
    // im nächsten Takt melden, damit der Aufrufer zuerst fertig wird
    queueMicrotask(() => this.emit('roundEnd', { nr, results, standings: this.standings() }));
  }
}

/** Seed des Tages: alle, die am selben Tag „Tagesstrecke“ spielen, bekommen dieselben Strecken. */
export function dailySeed(date = new Date()) {
  return hashStr(`tag:${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`);
}
