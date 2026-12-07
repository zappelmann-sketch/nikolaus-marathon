// Spielablauf: lädt Runden und führt durch Auftakt → Spiel → Abgang → Ergebnis.
// Spricht nur die Sitzungs-Schnittstelle an (session.js) und weiß nicht, ob allein oder übers Netz gespielt wird.
//
// Der Kontext ctx, den jede Runde bekommt:
//   ctx.engine, ctx.scene, ctx.camera, ctx.cam (Kamera-Rig)      siehe core/engine.js
//   ctx.input (Rohzugriff, z. B. input.holding, input.pointer)   siehe core/input.js
//   ctx.ui, ctx.audio, ctx.fx                                    siehe core/ui.js, audio.js, fx.js
//   ctx.world        sky, city, sleigh, buildMarket, createSleigh, createCrane, Crowd, props   siehe world/greybox.js
//   ctx.session      Mitspieler, Bots, Zwischenstände            siehe game/session.js
//   ctx.roundRng     Zufall der laufenden Runde (bei allen Mitspielern gleich)
//   ctx.boost        { charges, frags, max, perCharge, addFrag(n) → true bei neuer Ladung, use() → true wenn gezündet }
//   ctx.flags        Schalter der Ostereier, z. B. flags.jeck
//   ctx.params       URL-Parameter
import * as THREE from 'three';
import { Emitter, RNG, Tweens, clamp, starsFor, mixSeed } from '../core/util.js';
import { META } from './rounds/meta.js';
import { loadRoundClass, placeholderFor } from './rounds/index.js';
import { MAP } from '../world/map.js';

const COMMENTS = [
  ['Das bleibt unter uns und den sechzehn Fahrgästen.', 'Et hätt noch immer jot jejange. Heute ausnahmsweise nicht.', 'Die Rentiere schauen betreten zur Seite.', 'Dafür gibt es dieses Jahr eine Kartoffel.'],
  ['Für den guten Willen gibt es eine Mandarine.', 'Knapp an der Rute vorbei.', 'Die Fahrgäste klatschen höflich.', 'Luft nach oben, und zwar reichlich.'],
  ['Ordentlich! Die Rentiere nicken anerkennend.', 'Solide Bescherung.', 'Dafür gibt es einen Extra-Lebkuchen.', 'Da kann der Dom-Klaus sich warm anziehen.'],
  ['Der Nikolaus zieht die Mitra.', 'Besser geht es nur mit Flügeln.', 'Heiliger Bimbam, was für eine Runde!', 'Dafür gibt es den ganz großen Teller.'],
];

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const TEAM = { length: 18.9, width: 4.6, height: 6.6, front: 12.8, back: -6.1 }; // Maße des Gespanns, falls der Schlitten keine eigenen meldet

export class Game extends Emitter {
  constructor(ctx) {
    super();
    this.ctx = ctx;
    ctx.game = this;
    /** 'menu' | 'loading' | 'intro' | 'play' | 'outro' | 'result' | 'end' */
    this.state = 'menu';
    this.round = null;
    this.session = null;
    this.paused = false;
    this.tweens = new Tweens();
    this.auto = 'auto' in ctx.params;
    this.speed = clamp(Number(ctx.params.speed) || 1, 0.1, 8);
    this._token = 0;
    this._off = [];
    this._errors = 0;
    this._idleSnap = true;
    this._idleA = 2.0; // Start kurz vor dem Blick von Süden: Sternmarkt vorn, Dom dahinter (π/2 = Gespann genau im Süden)
    ctx.boost = this._makeBoost();
    this._wire();
  }

  // ───────────── Sitzung ─────────────
  /** Sitzung übernehmen und auf ihre Ereignisse hören. Danach startet session.start(rounds) das Spiel. */
  attach(session) {
    this.detach();
    this.session = session;
    this.ctx.session = session;
    this._off = [
      session.on('roundStart', (e) => this._onRoundStart(e)),
      session.on('roundEnd', (e) => this._onRoundEnd(e)),
      session.on('gameEnd', (e) => this._onGameEnd(e)),
      session.on('status', (e) => { if (this.state === 'result' && e && e.text && !this._end) this.ctx.ui.resultStatus(e.text, false); }),
      session.on('host', () => { if (this.state === 'result') this._renderResult(); }),
    ];
  }
  detach() {
    for (const off of this._off) off();
    this._off = [];
  }
  /** Laufendes Spiel verlassen und zum Start zurück. */
  async quit() {
    const s = this.session;
    this.detach();
    this.session = null;
    if (s) { try { s.leave(); } catch (e) { console.error(e); } }
    await this.toMenu();
    this.emit('quit', {});
  }
  /** Runde abräumen, Welt in den Ruhezustand, Startszene zeigen. */
  async toMenu({ fade = true } = {}) {
    const { ctx } = this;
    this._token++;
    if (fade) await ctx.ui.fade(true);
    this._disposeRound();
    ctx.ui.resetRound(); ctx.ui.resultHide(); ctx.ui.bannerHide(); ctx.ui.hud.show(false);
    if (ctx.ui.screen === 'pause' || (ctx.ui.screen === 'controls' && ctx.ui._ctlFrom === 'pause')) ctx.ui.show(null);
    this.paused = false;
    this._resetWorld();
    this.state = 'menu';
    this._idleSnap = true;
    ctx.audio.music('title');
    if (fade) ctx.ui.fade(false);
  }

  // ───────────── Rundenablauf ─────────────
  async _onRoundStart(e) {
    const { ctx } = this;
    const ui = ctx.ui;
    const token = ++this._token;
    this.state = 'loading';
    this._end = null;
    this._nexted = false;
    this._autoNext = null;
    if (e.index === 0) ctx.boost.reset();
    ui.resultHide(); ui.bannerHide();
    await ui.fade(true);
    if (token !== this._token) return;
    ui.show(null);
    this._disposeRound();
    ui.resetRound();
    this._resetWorld();
    this._titleMarketShow(false);
    this.paused = false;

    const meta = META[e.nr];
    ctx.roundRng = new RNG(e.seed);
    let round = null;
    try {
      const Cls = await loadRoundClass(e.nr);
      round = new Cls(ctx);
      ctx.scene.add(round.group);
      await round.build();
    } catch (err) {
      console.error(`[Runde ${e.nr}] Aufbau fehlgeschlagen, Platzhalter springt ein:`, err);
      if (round) { try { round.dispose(); } catch { /* egal */ } }
      this._resetWorld();
      ctx.roundRng = new RNG(e.seed);
      round = new (placeholderFor(meta))(ctx);
      ctx.scene.add(round.group);
      await round.build();
    }
    if (token !== this._token) { round.dispose(); return; }

    this.round = round;
    this._info = e;
    this._errors = 0;
    this._lastLeft = -1;
    ui.hud.show(true);
    ui.hud.round(e.index, e.total, meta.title);
    ui.hud.score(this.session.self.total);
    ui.hud.timer(1);
    ui.banner(meta, e.index, e.total, e.total > 1 ? MAP.markets[meta.market]?.name : 'Einzelrunde');
    round.phase = 'intro';
    let dur = 2.4;
    try { dur = round.intro() ?? 2.4; } catch (err) { console.error(err); }
    this._wait = this.auto ? Math.min(dur, 0.6) : Math.max(dur, 2.4);
    this._startAt = e.startAt || 0;
    ctx.audio.music(e.total > 1 && e.index === e.total - 1 ? 'finale' : 'game', { intensity: e.total > 1 ? e.index / (e.total - 1) : 0.5 });
    this.state = 'intro';
    this.emit('round', { nr: e.nr, index: e.index, total: e.total });
    ui.fade(false);
  }

  _beginPlay() {
    const { ctx } = this;
    const r = this.round;
    ctx.ui.bannerHide();
    ctx.ui.cue(r.meta.command, 'gold', 1000);
    ctx.audio.play('go');
    ctx.cam.release();
    r.phase = 'play';
    r.t = 0;
    this.state = 'play';
    // Der erste Hinweis, den die Runde jetzt setzt, erscheint am PC als META[nr].hintPc (siehe ui.hint)
    ctx.ui.roundMeta = r.meta;
    ctx.ui._startHint = true;
    this._safe(() => r.start());
    ctx.ui._startHint = false;
  }

  _endPlay() {
    const { ctx } = this;
    const r = this.round;
    this.state = 'outro';
    r.phase = 'outro';
    const score = r.score;
    const stars = starsFor(score);
    ctx.ui.hud.timer(null);
    ctx.ui.hint(null);
    ctx.ui.boost.show(false);
    ctx.audio.play(stars >= 2 ? 'win' : stars === 1 ? 'good' : 'lose');
    if (stars === 3) ctx.audio.play('cheer');
    let dur = 1.6;
    try { dur = r.outro(score) ?? 1.6; } catch (err) { console.error(err); }
    this._wait = this.auto ? 0.3 : clamp(dur, 0.8, 6);
    this.emit('roundDone', { nr: r.meta.nr, score, detail: r.detail });
    this.session.submitResult(r.meta.nr, score, r.detail);
    ctx.ui.hud.score(this.session.self.total);
  }

  _onRoundEnd(e) {
    if (!this._info || e.nr !== this._info.nr) return;
    this._end = e;
    this.ctx.ui.hud.score(this.session.self.total);
    if (this.state === 'result') this._renderResult();
  }

  _showResult() {
    this.state = 'result';
    this.ctx.ui.cue(null);
    this._renderResult();
  }

  _renderResult() {
    const s = this.session, e = this._end, info = this._info, r = this.round;
    if (!s || !r) return;
    const last = info.index >= info.total - 1;
    const stars = starsFor(r.score);
    const list = COMMENTS[stars];
    const comment = r.detail.comment || list[mixSeed(s.seed, 'k' + info.nr + ':' + r.score) % list.length];
    let status = '';
    if (!e) status = 'Warte auf die anderen Nikoläuse …';
    else if (!s.isHost) status = last ? 'Gleich kommt der Endstand …' : 'Der Gastgeber schaltet weiter …';
    this._nextLabel = last ? (info.total > 1 ? 'Zum Endstand' : 'Fertig') : 'Nächste Runde';
    this.ctx.ui.result({
      meta: r.meta, index: info.index, total: info.total, score: r.score, comment,
      standings: e ? e.standings : s.standings(), results: e ? e.results : [{ id: s.self.id, score: r.score }],
      canNext: !!e && s.isHost, nextLabel: this._nextLabel, status,
    });
    if (e && s.isHost && !this._nexted) {
      if (this.auto) this._autoNext = 0.4;
      else if (s.mode === 'multi') this._autoNext = 12; // Gastgeber im Mehrspieler: nach 12 s geht es von selbst weiter
    }
  }

  /** Nächste Runde (nur Gastgeber bzw. allein). */
  next() {
    const s = this.session;
    if (this.state !== 'result' || !this._end || !s || !s.isHost || this._nexted) return;
    this._nexted = true;
    this._autoNext = null;
    this.ctx.audio.play('click');
    s.next();
  }

  async _onGameEnd(e) {
    const { ctx } = this;
    const s = this.session;
    const token = ++this._token;
    this.state = 'end';
    const scores = {};
    for (const nr of s.rounds) scores[nr] = s.self.scores[nr] ?? 0;
    const me = e.standings.find((x) => x.player.isSelf);
    const summary = { mode: s.mode, daily: !!s.daily, practice: s.rounds.length === 1, seed: s.seed, rounds: s.rounds.slice(), scores, total: s.self.total,
      standings: e.standings, rank: me ? me.rank : 0, players: e.standings.length };
    await ctx.ui.fade(true);
    if (token !== this._token) return;
    this._disposeRound();
    ctx.ui.resetRound(); ctx.ui.resultHide(); ctx.ui.hud.show(false);
    this._resetWorld();
    this._idleSnap = true;
    ctx.audio.music('title');
    ctx.ui.fade(false);
    this.emit('end', summary);
  }

  _disposeRound() {
    const r = this.round;
    this.round = null;
    if (r) { try { r.dispose(); } catch (e) { console.error(e); } }
    this.ctx.fx.clear();
    for (const name of ['wind', 'winch', 'gallop', 'boost']) this.ctx.audio.loop(name, false);
  }

  _resetWorld() {
    const { ctx } = this;
    ctx.engine.moodReset();
    ctx.cam.release();
    ctx.cam.roll = 0;
    ctx.cam.hMin = 46;
    ctx.world.city.focus();
    ctx.world.sky.setSnow(1, _a.set(1.2, -5.5, 0.6));
    ctx.world.sleigh.reset();
    this.emit('reset', {});
  }

  // ───────────── Jede Frame ─────────────
  frame(rawDt) {
    const { ctx } = this;
    const dt = Math.min(rawDt, 0.05) * this.speed;
    const frozen = this.paused && !(this.session && this.session.mode === 'multi');
    const time = ctx.engine.time;
    if (!frozen) {
      this.tweens.update(dt);
      if (this.round) this._roundFrame(this.round, dt, time);
      else this._idleFrame(dt, time);
      this._safe(() => ctx.world.sleigh.update(dt, time));
      this._safe(() => ctx.world.city.update(dt, time));
      ctx.fx.update(dt);
      this.emit('frame', dt);
    }
    ctx.world.sky.update(dt, time, ctx.camera);
    ctx.ui.update();
    ctx.audio.update(dt);
    ctx.engine.render(frozen ? 0 : dt);
    ctx.input.endFrame();
  }

  _roundFrame(r, dt, time) {
    const { ctx } = this;
    if (this.state === 'intro') {
      this._wait -= dt;
      if (this._wait <= 0 && performance.now() >= this._startAt) this._beginPlay();
    }
    if (this.state === 'play' && this.auto && !r.finished) this._safe(() => r.autoplay(dt));
    this._safe(() => r.tick(dt, time));
    if (this.state === 'play') {
      ctx.ui.hud.timer(1 - r.timeFrac);
      const left = Math.ceil(r.timeLeft);
      if (left !== this._lastLeft) { this._lastLeft = left; if (left <= 3 && left > 0 && !r.finished) ctx.audio.play('tick'); }
      if (!r.finished && r.t >= r.meta.maxTime) { this._safe(() => r.timeUp()); if (!r.finished) r.finish(); }
      if (r.finished) this._endPlay();
    } else if (this.state === 'outro') {
      this._wait -= dt;
      if (this._wait <= 0) this._showResult();
    } else if (this.state === 'result' && this._autoNext != null) {
      const before = Math.ceil(this._autoNext);
      this._autoNext -= dt / this.speed;
      if (this._autoNext <= 0) this.next();
      else if (Math.ceil(this._autoNext) !== before && !this.auto) ctx.ui.resultStatus(`Weiter in ${Math.ceil(this._autoNext)} s`, true, this._nextLabel);
    }
  }

  /** Startszene: Der Schlitten zieht eine weite Runde um die Domtürme, die Kamera fliegt mit. */
  /** Freie Fläche des Startbildschirms (neben oder über der Menükarte), in der das Gespann stehen soll: Mitte in Bildkoordinaten −1..1, Größe in Pixeln. */
  _titleSpot() {
    const { w, h } = this.ctx.engine.size;
    const spot = this._spot || (this._spot = { x: 0, y: 0.3, w, h: h * 0.3, side: false });
    const logo = document.querySelector('#screen-start .logo'), menu = document.querySelector('#screen-start .menu');
    if (!logo || !menu || !menu.offsetWidth) return spot; // Startbildschirm gerade nicht sichtbar: letzte Einstellung behalten
    const l = logo.getBoundingClientRect(), m = menu.getBoundingClientRect();
    let x0 = 0, x1 = w, y0 = l.bottom, y1 = m.top;
    spot.side = m.left > w * 0.4;
    if (spot.side) { // Karte rechts: Fläche links daneben, über der Fußzeile
      x1 = m.left; y0 = l.left < m.left - 40 ? Math.min(l.bottom, h * 0.5) : h * 0.12; y1 = h * 0.94;
      const foot = document.querySelector('#screen-start .start-foot');
      const f = foot && foot.offsetWidth ? foot.getBoundingClientRect() : null;
      if (f && f.left < x1 && f.top > h * 0.6) y1 = Math.min(y1, f.top - 6);
    }
    spot.x = (x0 + x1) / w - 1; spot.y = 1 - (y0 + y1) / h;
    spot.w = Math.max(80, x1 - x0); spot.h = Math.max(60, y1 - y0);
    return spot;
  }

  /**
   * Kulisse der Startszene: Der Sternmarkt am Dom steht auch ohne Runde, damit man ihn vom Startbildschirm aus von oben sieht.
   * Während einer Runde ist er ausgeblendet – jede Runde baut ihren eigenen Markt (round.useMarket).
   */
  _titleMarketShow(on) {
    const { ctx } = this;
    if (!on) { if (this._titleMarket) this._titleMarket.group.visible = false; return; }
    if (this._titleMarket) { this._titleMarket.group.visible = true; return; }
    if (this._titleMarketFailed) return;
    try {
      const m = ctx.world.buildMarket('dom', ctx, { far: true, crowd: ctx.engine.quality === 'low' ? false : 48 });
      m.group.name = 'startkulisse-sternmarkt';
      ctx.scene.add(m.group);
      this._titleMarket = m;
    } catch (e) {
      this._titleMarketFailed = true;
      console.warn('[Start] Sternmarkt für die Startszene fehlt:', e);
    }
  }

  _idleFrame(dt, time) {
    const { ctx } = this;
    const s = ctx.world.sleigh;
    // Nicht während eine Runde lädt: Dann läuft diese Funktion zwar weiter, die Kulisse muss aber aus bleiben.
    if (this.state !== 'loading' && (!this._titleMarket || !this._titleMarket.group.visible)) this._titleMarketShow(true);
    if (this._titleMarket && this._titleMarket.group.visible) this._safe(() => this._titleMarket.update(dt, time));
    this._spotT = (this._spotT || 0) - dt;
    if (this._spotT <= 0 || !this._spot) { this._spotT = 0.5; this._titleSpot(); }
    const spot = this._spot, d = s.dims || TEAM;
    // Kreis um Dom und Sternmarkt, Mitte etwas zum Markt hin: Von Süden gesehen liegt der ganze Stern vor dem Dom, wie auf dem Luftbild.
    // Querformat etwas näher und höher (Markt links neben der Karte), Hochformat weiter draußen und tiefer (Markt zwischen Gespann und Karte).
    const cx = -10, cz = 100, R = spot.side ? 176 : 180;
    this._idleA -= dt * 0.11; // gegen den Uhrzeigersinn: Von außen gesehen fliegt das Gespann nach rechts, also ins Bild hinein
    const a = this._idleA;
    const rx = Math.cos(a), rz = Math.sin(a); // vom Kreismittelpunkt nach außen
    const fx = Math.sin(a), fz = -Math.cos(a); // Flugrichtung (Tangente)
    // Im Süden tiefer (Blick über den Sternmarkt auf den Dom), im Norden höher (über Bahnhof und Türmen)
    const x = cx + rx * R, z = cz + rz * R, y = (spot.side ? 74 : 87) - 15 * rz + Math.sin(time * 0.5) * 2;
    s.group.position.set(x, y, z);
    s.group.rotation.set(Math.sin(time * 0.9) * 0.03, Math.atan2(fx, fz), 0.12, 'YXZ'); // leicht zur Kamera geneigt, damit man die Fahrgäste sieht
    s.state.speed = 20; s.state.gallop = 0.7; s.state.lean = 0.3;

    // Kamera außen schräg vor dem Gespann, Blick zur Stadtmitte. Abstand und Blickpunkt richten sich nach der freien Fläche
    // des Startbildschirms: Das Gespann steht im oberen Teil der Fläche neben (quer) oder über (hoch) der Menükarte, darunter der Markt.
    // Winkel zwischen Blick und Flugrichtung: fast von der Seite. Der Blick geht damit zur Kreismitte – der Dom steht hinter dem Gespann,
    // auch im schmalen Hochformat (dort etwas steiler, sonst läge er außerhalb des Bildes).
    const ang = spot.side ? 1.4 : 1.48;
    const sinA = Math.sin(ang), cosA = Math.cos(ang);
    const mid = (d.front + d.back) / 2 + 4.5; // etwas vor der Mitte zielen: Das vordere Ende ist der Kamera näher und wirkt größer
    const mx = x + fx * mid, my = y + d.height * 0.45, mz = z + fz * mid; // Mitte des Gespanns
    const tanV = Math.tan((ctx.camera.fov * Math.PI) / 360), tanH = tanV * ctx.camera.aspect;
    const { h } = ctx.engine.size;
    const len = d.length * sinA + d.width * cosA, tall = d.height + 1.4;
    const dist = clamp(Math.max((len * h) / (2 * tanV * (spot.side ? 0.62 : 0.54) * spot.w), (tall * h) / (2 * tanV * 0.5 * spot.h)), 15, 70);
    // Gespann im oberen Teil der freien Fläche (Bildhöhe sy0, −1 unten … 1 oben), der Markt liegt darunter frei.
    // Die Neigung folgt daraus, wo der Horizont liegen soll (yH): Der Himmel behält etwa das obere Drittel.
    const sy0 = spot.y + (spot.side ? 0.5 : 0.3) * (spot.h / h), yH = spot.side ? 0.36 : 0.6;
    const tilt = Math.max(0.03, Math.atan(yH * tanV) - Math.atan(sy0 * tanV));
    const lift = dist * Math.sin(tilt);
    const hd = Math.sqrt(Math.max(1, dist * dist - lift * lift));
    _a.set(mx + (rx * sinA + fx * cosA) * hd, my + lift, mz + (rz * sinA + fz * cosA) * hd);
    let wx = mx - _a.x, wy = my - _a.y, wz = mz - _a.z;
    wx /= dist; wy /= dist; wz /= dist;
    const hl = Math.hypot(wx, wz) || 1, qx = -wz / hl, qz = wx / hl; // Bild-rechts
    const ux = -qz * wy, uy = qz * wx - qx * wz, uz = qx * wy; // Bild-oben
    const sx = spot.x * tanH * dist, sy = sy0 * tanV * dist;
    _b.set(mx - qx * sx - ux * sy, my - uy * sy, mz - qz * sx - uz * sy);
    if (this._idleSnap) { ctx.cam.snap(_a, _b, 46); this._idleSnap = false; }
    else ctx.cam.follow(_a, _b, dt, 3, 46);
  }

  _safe(fn) {
    try { fn(); } catch (e) {
      this._errors++;
      if (this._errors <= 3) console.error('[Spiel] Fehler in der Runde:', e);
      if (this._errors > 30 && this.round && this.state === 'play' && !this.round.finished) this.round.finish();
    }
  }

  // ───────────── Pause ─────────────
  setPaused(on) {
    if (on && !['intro', 'play', 'outro'].includes(this.state)) return;
    if (this.paused === on) return;
    this.paused = on;
    const multi = this.session && this.session.mode === 'multi';
    document.getElementById('pause-note').textContent = multi ? 'Im Mehrspieler läuft die Zeit weiter. Die anderen warten nicht.' : 'Die Heinzelmännchen halten solange den Schlitten fest.';
    this.ctx.ui.show(on ? 'pause' : null);
    this.ctx.audio.pause(on && !multi);
  }

  // ───────────── Boost-Vorrat ─────────────
  _makeBoost() {
    const { ui, audio } = this.ctx;
    const b = {
      charges: 1, frags: 0, max: 3, perCharge: 3,
      reset() { b.charges = 1; b.frags = 0; b.sync(); },
      /** Zimtstern-Splitter einsammeln. Drei Splitter ergeben eine Ladung. Rückgabe: true, wenn eine neue Ladung entstand. */
      addFrag(n = 1) {
        if (b.charges >= b.max) return false;
        let got = false;
        b.frags += n;
        while (b.frags >= b.perCharge && b.charges < b.max) { b.frags -= b.perCharge; b.charges++; got = true; }
        if (b.charges >= b.max) b.frags = 0;
        b.sync();
        if (got) audio.play('unlock');
        return got;
      },
      /** Eine Ladung zünden. Rückgabe: false, wenn keine da ist. */
      use() {
        if (b.charges <= 0) { audio.play('miss'); return false; }
        b.charges--;
        b.sync();
        ui.boost.fire();
        audio.play('boost');
        return true;
      },
      sync() { ui.boost.set(b.charges, b.frags, b.max, b.perCharge); },
    };
    b.sync();
    return b;
  }

  // ───────────── Eingaben ─────────────
  _wire() {
    const { input, ui } = this.ctx;
    const playing = () => this.state === 'play' && !this.paused && this.round && !this.round.finished;
    // Leertaste = Booster, solange die Runde den Boost-Knopf zeigt (Vertrag A); sonst wirkt sie wie ein Finger in der Bildmitte
    input.spaceBoost = () => playing() && ui.boost.visible;
    input.on('down', (p) => { if (playing()) this._safe(() => this.round.onDown(p)); });
    input.on('up', (p) => { if (playing()) this._safe(() => this.round.onUp(p)); });
    input.on('move', (p) => { if (playing()) this._safe(() => this.round.onMove(p)); });
    input.on('tap', (p) => { if (playing()) this._safe(() => this.round.onTap(p)); });
    input.on('swipe', (p) => { if (playing()) this._safe(() => this.round.onSwipe(p.dir, p)); });
    input.on('key', ({ code, down, boost }) => {
      if (down && code === 'Escape' && ui.closeOverlay()) return; // Steuerungskarte oder Bestenliste schließen
      if (down && (code === 'Escape' || code === 'KeyP')) { this.setPaused(!this.paused); return; }
      if (down && this.state === 'result' && (code === 'Enter' || code === 'Space')) { this.next(); return; }
      if (!playing()) return;
      if (down && (boost || code === 'KeyB' || code === 'ShiftLeft' || code === 'ShiftRight')) this._safe(() => this.round.onBoost());
      this._safe(() => this.round.onKey(code, down));
    });
    ui.on('boost', () => { if (playing()) this._safe(() => this.round.onBoost()); });
    ui.on('next', () => this.next());
    ui.on('pause', () => this.setPaused(true));
    ui.on('resume', () => this.setPaused(false));
    ui.on('quit', () => this.quit());
    document.addEventListener('visibilitychange', () => { if (document.hidden && !this.auto) this.setPaused(true); });
  }
}
