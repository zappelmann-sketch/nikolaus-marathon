// Runde 2 – Wettflug zum Dom: vom MediaPark durch neun goldene Ringe und zwischen den Domspitzen hindurch.
// Steuerung: Finger ziehen (oder Pfeile/WASD) = lenken. Jeder Ring gibt Schub, jeder verfehlte bremst kurz.
// Punkte: Kennlinie aus der Flugzeit bis zum Domtor (Ringe und Boost machen schneller) + Bonus für den sauberen Tor-Durchflug.
// Bot-Nikoläuse kommen zur Zeit an, die ihre feststehenden Punkte über dieselbe Kennlinie ergeben.
import * as THREE from 'three';
import { Round } from '../round.js';
import { META } from './meta.js';
import { MAP } from '../../world/map.js';
import { Flight, ItemSet, orient, propGroup, hintText, boostOnce } from '../flight.js';
import { PAL, lightPoints, chainPoints, sign } from '../../core/build.js';
import { clamp, lerp, smoothstep, RNG } from '../../core/util.js';

const RINGS = 9;
const NOTES = [72, 74, 76, 77, 79, 81, 83, 84, 86]; // C-Dur aufwärts
const T_FAST = 14.6, T_SLOW = 22.4, K_MAX = 92, GATE_CLEAN = 8, GATE_OK = 3, CURVE = 0.7;
const V_BASE = 35;

/** Kennlinie: Flugzeit (s) → Punkte ohne Torbonus. */
const pointsFor = (T) => K_MAX * clamp((T_SLOW - T) / (T_SLOW - T_FAST)) ** CURVE;
/** Umkehrung: Punkte ohne Torbonus → Flugzeit. */
const timeFor = (p) => T_SLOW - clamp(p / K_MAX) ** (1 / CURVE) * (T_SLOW - T_FAST);

const _a = new THREE.Vector3(), _b = new THREE.Vector3();

export default class Wettflug extends Round {
  static meta = META[2];

  constructor(ctx) {
    super(ctx);
    // eigene Stammdaten (Zeit, Hinweise für Finger und PC), bis meta.js sie übernimmt; rounds/index.js setzt static meta zurück
    this.meta = { ...this.meta, hint: 'Finger ziehen = lenken', hintPc: 'W A S D = lenken · Leertaste = Booster' };
  }

  async build() {
    const { ctx } = this;
    const W = ctx.world;
    W.city.focus();
    this.market = this.useMarket('dom');
    const G = MAP.dom.gate;
    const fl = (this.fl = new Flight(this, MAP.routes.r02, {
      mode: 'free', speed: V_BASE, maxX: 13, maxY: 9, minY: -8.5,
      cam: { back: 21, up: 8.5, ahead: 36, lookUp: 4.6, backP: 30, upP: 17, aheadP: 52, lookUpP: 1, aimX: 0.55, followX: 0.5, hook: (cp, ct, f) => this._gateCam(cp, ct, f) },
    }));
    this.gateS = fl.track.closest(G.x, G.z, 500, 900).s;
    fl.sEnd = this.gateS;
    fl.enableHats(this.group);

    // ── Ringe: im Kreis um die Bahnmitte verteilt (wer nichts tut, trifft nur den ersten), abwechselnd die Seite,
    //    Sprung zum nächsten Ring höchstens gut 13 m (bei rund 2 s Abstand bequem erreichbar) ──
    const rr = this.rng;
    this.rings = [];
    const s0 = 125, s1 = this.gateS - 100;
    let a = rr.range(0, Math.PI * 2);
    for (let k = 0; k < RINGS; k++) {
      const s = s0 + ((s1 - s0) * k) / (RINGS - 1);
      let ox, oy;
      if (k === 0) { ox = rr.range(-2.5, 2.5); oy = rr.range(-1, 1.5); } else {
        a += rr.range(1.9, 3.4) * (rr.chance(0.5) ? 1 : -1);
        ox = Math.cos(a) * rr.range(7.6, 10);
        oy = Math.sin(a) * rr.range(7.4, 7.9);
        if (Math.hypot(ox, oy) < 7.4) ox = Math.sign(ox || 1) * Math.sqrt(7.4 * 7.4 - oy * oy);
      }
      const prop = W.props.ring();
      const g = propGroup(prop);
      const r = prop.r || 7;
      this.group.add(g);
      fl.track.frame(s, fl._AF);
      g.position.copy(fl._AF.pos).addScaledVector(fl._AF.right, ox).addScaledVector(fl._AF.up, oy + fl.cy);
      orient(g, fl._AF.fwd);
      this.rings.push({ s, ox, oy, r, prop, g, state: 'idle', k: 0, pos: g.position.clone() });
    }
    this.next = 0; this.hits = 0;

    // ── Zimtstern-Splitter: in einigen Ringen und auf der Linie dazwischen ──
    this.frags = new ItemSet(fl, () => W.props.zimtstern(), 14, { scale: 1.5, r: 1.0, spin: 2.4 });
    for (let k = 0; k < RINGS; k++) {
      const a = this.rings[k];
      if (k % 3 === 1) this.frags.add(a.s, a.ox, a.oy);
      const b = this.rings[k + 1];
      if (b && k % 2 === 0) for (const t of [0.42, 0.58]) this.frags.add(lerp(a.s, b.s, t), lerp(a.ox, b.ox, t), lerp(a.oy, b.oy, t));
    }

    // ── Domtor: Lichter an den Innenkanten der Turmhelme und ein Zielband ──
    this._buildGate();

    // ── Mitflieger: Ankunftszeit aus den Bot-Punkten (Bots fliegen sauber durchs Tor) ──
    fl.addOthers({ mode: 'race', finishS: this.gateS, arrival: (sc) => timeFor(Math.max(0, sc - GATE_CLEAN)), adjust: (e) => this._clampGate(e) });

    // ── Ausgangslage: Schlitten am Kran, Kamera hoch dahinter mit Blick auf die Strecke ──
    fl.frame(0, 0);
    fl.track.point(-60, 0, 42, _a);
    fl.track.point(260, 0, 30, _b);
    ctx.cam.snap(_a, _b, 50);
    this._passed = false;
    this.gate = 0;
    this._shot = false;
    this._auto = { rng: new RNG(4711), err: [0, 0], ring: -1, tBoost: 3 };
  }

  _buildGate() {
    const D = MAP.dom, G = D.gate;
    const r = (y) => D.spireBaseR * clamp((D.spireTopY - y) / (D.spireTopY - D.spireBaseY));
    const pts = [];
    for (const sz of [-1, 1]) {
      for (let y = G.y - 14; y <= G.y + 18; y += 2.2) pts.push({ x: G.x, y, z: sz * (D.towerZ - r(y) - 0.4), size: 0.9 });
    }
    const top = G.y + G.clearH / 2 + 8;
    const zA = D.towerZ - r(top) - 0.3;
    pts.push(...chainPoints([G.x, top, -zA], [G.x, top, zA], 22, 2.2, { size: 1.0, color: PAL.goldBright }));
    this.group.add(lightPoints(pts, { color: PAL.warm, size: 0.9, twinkle: 0.4, intensity: 1.6 }));
    const banner = sign('ZIEL', 11, 2.6, { bg: '#b3222b', fg: '#ffe6b8', glow: 1.3 });
    banner.position.set(G.x - 0.3, top - 3.6, 0);
    banner.rotation.y = -Math.PI / 2;
    this.group.add(banner);
  }

  /** Bots am Domtor sanft in die Lücke führen. */
  _clampGate(e) {
    const k = smoothstep(this.gateS - 170, this.gateS - 30, e.s) * (1 - smoothstep(this.gateS + 20, this.gateS + 90, e.s));
    e.tox = lerp(e.tox, clamp(e.tox, -6, 6), k);
    e.toy = lerp(e.toy, clamp(e.toy, -3, 4), k);
  }

  /** Kamera vor dem Tor: tiefer und näher, Blick hinauf zu den Turmhelmen, die das Bild rahmen. */
  _gateCam(cp, ct, fl) {
    const k = smoothstep(this.gateS - 150, this.gateS - 50, fl.s) * (1 - smoothstep(this.gateS - 5, this.gateS + 30, fl.s));
    if (k <= 0) return;
    cp.y -= 3.5 * k;
    ct.y += 10 * k;
  }

  intro() {
    const { ctx } = this;
    this.fl.chasePose(_a, _b);
    ctx.cam.move({ pos: _a.clone(), target: _b.clone(), fov: this.fl.cam.fov, dur: 2.3 });
    return 2.4;
  }

  start() {
    const { ctx } = this;
    this.fl.go(V_BASE * 0.6);
    this.fl.snow(1, 10);
    ctx.ui.boost.show(true);
    ctx.ui.hud.objective(`Ringe 0/${RINGS}`);
    ctx.ui.hint(hintText(this) + (this.meta.hintPc && hintText(this) === this.meta.hintPc ? '' : ' · Boost-Knopf = Extraschub'));
    this._hintT = 4.5;
    this.rings[0].prop.setState?.('next');
  }

  /** Leertaste = Booster (auch wenn der Kern sie noch als Finger meldet; doppelte Meldungen zählen einmal). */
  onKey(code, down) { if (down && code === 'Space') this.onBoost(); }

  onBoost() {
    if (!this.fl.running || this.finished || !boostOnce(this)) return;
    if (this.ctx.boost.use()) { this.fl.boost(2, 15); this.ctx.ui.popup('BOOST!', this.fl.center, 'bonus'); }
  }

  update(dt) {
    const { ctx } = this;
    const fl = this.fl;
    if (this._hintT > 0) { this._hintT -= dt; if (this._hintT <= 0) ctx.ui.hint(null); }
    // Torgrenzen: kurz vor dem Domtor wird der Spielraum enger (sanft hineingeführt, kein Zerschellen)
    const kG = smoothstep(this.gateS - 180, this.gateS - 25, fl.s);
    fl.limX = lerp(fl.maxX, 5.5, kG);
    fl.limY0 = lerp(fl.minY, -4, kG);
    fl.limY1 = lerp(fl.maxY, 4.5, kG);

    // Ringe
    while (this.next < this.rings.length && fl.s >= this.rings[this.next].s) {
      const ring = this.rings[this.next];
      const d = Math.hypot(fl.ox - ring.ox, fl.oy - ring.oy);
      if (d <= ring.r - 0.9) this._ringHit(ring, d);
      else this._ringMiss(ring);
      this.next++;
      if (this.next < this.rings.length) this.rings[this.next].prop.setState?.('next');
    }
    // Splitter
    this.frags.touch((i) => {
      this.frags.take(i);
      const got = ctx.boost.addFrag();
      ctx.audio.play('star', { pitch: 1.1 + Math.random() * 0.2 });
      ctx.ui.popup(got ? 'Boost +1' : '+Splitter', fl.center, got ? 'bonus' : 'good');
      ctx.fx.stars(fl.center, 10);
    }, 0.5, 0.5);

    // Domtor
    if (!this._passed && fl.s >= this.gateS) this._gatePass();
    // laufende Hochrechnung (für die Anzeige der anderen)
    if (!this._passed) {
      const rest = Math.max(0, this.gateS - fl.s) / Math.max(fl.v, V_BASE * 0.8);
      this.score = Math.round(pointsFor(this.t + rest) + GATE_CLEAN * 0.5);
    }
  }

  _ringHit(ring, d) {
    const { ctx } = this;
    const fl = this.fl;
    const perfect = d <= 2.3;
    this.hits++;
    fl.kick(perfect ? 9 : 7, 1.4);
    fl.cheer(1);
    ctx.audio.note(NOTES[Math.min(this.hits - 1, NOTES.length - 1)], { dur: 0.5, vol: 1.1, type: 'triangle' });
    ctx.audio.play('ring', { pitch: 1 + this.hits * 0.04 });
    ctx.fx.burst(ring.pos, { count: 34, colors: [PAL.goldBright, PAL.warmWhite], speed: 11, up: 0, life: 0.7, size: 0.6, gravity: 0, drag: 2.4 });
    ctx.fx.stars(fl.center, 12);
    ctx.ui.popup(perfect ? 'Perfekt!' : 'Schub!', ring.pos, perfect ? 'bonus' : 'good');
    ctx.ui.hud.objective(`Ringe ${this.hits}/${RINGS}`);
    ring.state = 'hit'; ring.k = 0;
    ring.prop.setState?.('hit');
  }

  _ringMiss(ring) {
    const { ctx } = this;
    this.fl.brake(6, 0.9);
    ctx.audio.play('ringMiss');
    ctx.cam.shake(0.3, 0.25);
    ctx.ui.popup('Daneben', ring.pos, 'bad');
    ring.state = 'miss'; ring.k = 0;
    ring.prop.setState?.('miss');
  }

  _gatePass() {
    const { ctx } = this;
    const fl = this.fl;
    this._passed = true;
    // Zeitpunkt genau auf der Linie (zwischen zwei Frames gemittelt)
    const over = (fl.s - this.gateS) / Math.max(fl.v, 1);
    const T = this.t - over;
    const clean = Math.abs(fl.ox) <= 3.8 && Math.abs(fl.oy) <= 3.8;
    this.gate = clean ? GATE_CLEAN : GATE_OK;
    const pts = pointsFor(T) + this.gate;
    if (fl.others) fl.others.selfFinishT = T;
    ctx.audio.play(clean ? 'bellBig' : 'bell');
    if (clean) ctx.audio.play('perfect');
    ctx.cam.shake(0.6, 0.6);
    ctx.ui.flash('rgba(255,220,150,0.8)', 260);
    ctx.ui.cue(clean ? 'SAUBER DURCH!' : 'DURCH!', clean ? 'gold' : 'good', 1400);
    ctx.fx.confetti(fl.center, 60);
    fl.cheer(3);
    const place = fl.others ? fl.others.rank() : 1;
    this.finish(pts, {
      comment: clean ? `${T.toFixed(1).replace('.', ',')} s und mitten durchs Domtor. ${place === 1 ? 'Erster am Dom!' : 'Die Glocken läuten für dich.'}`
        : `${T.toFixed(1).replace('.', ',')} s bis zum Dom. Die Turmspitzen haben gewackelt.`,
      time: Math.round(T * 10) / 10, rings: this.hits, gate: clean ? 'sauber' : 'durch',
    });
  }

  timeUp() {
    // nicht angekommen: Teilpunkte nach Strecke
    const k = clamp(this.fl.s / this.gateS);
    this.finish(Math.min(12, k * 12), { comment: 'Die Domglocken haben schon Feierabend.' });
  }

  frame(dt, time) {
    const { ctx } = this;
    const fl = this.fl;
    // Ringe: der nächste pulsiert, getroffene platzen auf, verfehlte sinken ab; nur nahe Ringe zeichnen
    for (let k = 0; k < this.rings.length; k++) {
      const r = this.rings[k];
      const g = r.g;
      // vorbeigeflogene Ringe verschwinden, bevor die Kamera sie erreicht
      g.visible = r.s > fl.s - 12 && r.s < fl.s + 460 && r.k < 1;
      if (!g.visible) continue;
      if (r.state === 'hit') { r.k += dt / 0.12; g.scale.setScalar(1 + r.k * 0.15); }
      else if (r.state === 'miss') { r.k += dt / 0.5; g.position.y = r.pos.y - r.k * r.k * 4; g.scale.setScalar(1 - r.k * 0.5); }
      else g.scale.setScalar(k === this.next ? 1 + Math.sin(time * 7) * 0.05 : 1);
    }
    this.frags.update(dt, time);
    fl.frame(dt, time);
    if (this.phase === 'outro') this._outroFrame(dt);
  }

  outro(score) {
    const fl = this.fl;
    fl.steer = false;
    fl.tx = 0; fl.ty = 0;
    fl.vBase = 42;
    if (!fl.running) fl.go(30);
    if (fl.s < this.gateS) { fl.s = Math.max(fl.s, this.gateS - 40); } // Zeitablauf: kurz vors Tor setzen
    this._out = 0;
    return 5;
  }

  _outroFrame(dt) {
    const { ctx } = this;
    const fl = this.fl;
    this._out += dt;
    // nach dem Tor: Kamera steigt hinter dem Schlitten auf und blickt mit ihm hinunter auf den Markt am Dom
    const k = smoothstep(0.6, 2.6, this._out);
    const c = fl.cam;
    c.back = lerp(21, 28, k); c.up = lerp(8.5, 14, k); c.ahead = lerp(36, 70, k); c.lookUp = lerp(4.6, -22, k);
    c.backP = lerp(30, 34, k); c.upP = lerp(17, 19, k); c.aheadP = lerp(52, 64, k); c.lookUpP = lerp(1, -12, k);
    c.lambda = 4;
    if (!this._shot && this._out > 1.2) { this._shot = true; ctx.audio.play('hoho'); }
    fl.vBase = Math.max(30, fl.vBase - dt * 4);
  }

  autoplay(dt) {
    const fl = this.fl, A = this._auto;
    fl.auto = true;
    if (this.next < this.rings.length) {
      if (A.ring !== this.next) {
        A.ring = this.next;
        // meist sauber, manchmal knapp daneben
        const miss = this.next === 3 || this.next === 6; // zwei Ringe verfehlt er absichtlich
        const a = A.rng.next() * Math.PI * 2, m = miss ? 7.5 + A.rng.next() * 2 : 1.2 + A.rng.next() * 3.4;
        A.err[0] = Math.cos(a) * m; A.err[1] = Math.sin(a) * m;
      }
      const r = this.rings[this.next];
      fl.steerTo(r.ox + A.err[0], r.oy + A.err[1]);
    } else fl.steerTo(A.err[0] * 0.3, 0.5);
    A.tBoost -= dt;
    if (A.tBoost <= 0 && fl.s > 150 && !fl.boosting && this.ctx.boost.charges > 0) { A.tBoost = 4.5; this.onBoost(); }
  }

  cleanup() {
    this.fl.stop();
    if (this.fl.others) this.fl.others.dispose();
  }
}
