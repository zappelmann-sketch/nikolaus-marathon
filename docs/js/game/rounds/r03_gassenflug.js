// Runde 3 – Gassenflug im Sternmarkt: Tiefflug (Kufen gut 3 m über dem Pflaster) durch die Budengassen am Dom.
// Steuerung: Wischen (oder A/D bzw. Pfeile links/rechts) wechselt zwischen drei Spuren.
// Fangen: Geschenke und Zimtsterne (Splitter), dreimal Hans Muff auf seinem Geschenkestapel (großer Bonus, danach fährt er hinten mit).
// Ausweichen: Girlanden mit Schildern hängen in einer Spur (Rempler: Bremse, Abzug, erschrockene Fahrgäste).
// Die Gäste werfen sich zur Seite; zwei schaffen es absichtlich nicht und fahren ab dann auf dem Dach mit.
// Ruhiges Grundtempo, klarer Takt: etwa jede Sekunde eine Reihe, alle knapp drei Sekunden ein Spurwechsel.
// Kamera hoch hinter dem Schlitten, ausgerichtet an der Sehne der Bahn (mittelt die Kehren), Blick auf den Schlitten:
// er bleibt in jeder Lage ganz im Bild, die Gasse davor liegt in der oberen Bildhälfte.
// Punkte: 100 · gefangen / möglich − 5 je Rempler + 2 je Dachgast. Die Mittelspur trägt höchstens zwei Teile der Beute.
import * as THREE from 'three';
import { Round } from '../round.js';
import { META } from './meta.js';
import { MAP, starPoint } from '../../world/map.js';
import { Flight, ItemSet, propGroup, hintText } from '../flight.js';
import { Builder, PAL } from '../../core/build.js';
import { clamp, lerp, smoothstep, RNG } from '../../core/util.js';

const V_BASE = 17;
const LANE = 3.4;
const CATCH = 2.9; // seitlicher Fangradius (Spurabstand 3,4 m: die Nachbarspur fängt man nicht mit)
const HIT = 2.2; // seitlicher Abstand, ab dem eine Girlande trifft
const VAL = { gift: 10, star: 10, muff: 25 };
const BUMP_PEN = 5, GUEST_BONUS = 2;
const STEP = 16; // Abstand der Reihen (m) – bei 17 m/s knapp eine Sekunde

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const SIDE = (ox) => (ox < -0.5 ? 'LINKS' : ox > 0.5 ? 'RECHTS' : 'MITTE');

export default class Gassenflug extends Round {
  static meta = META[3];

  constructor(ctx) {
    super(ctx);
    // eigene Stammdaten (Zeit, Hinweise für Finger und PC), bis meta.js sie übernimmt; rounds/index.js setzt static meta zurück
    this.meta = { ...this.meta, maxTime: 25, hint: 'Wischen = Spur wechseln', hintPc: 'A / D = Spur wechseln' };
  }

  async build() {
    const { ctx } = this;
    const W = ctx.world;
    W.city.focus();
    this.market = this.useMarket('dom');
    const bot = this.sleigh.dims?.bottom ?? 0;
    // Kufen-Unterkante 3,5 m über dem Boden
    const fl = (this.fl = new Flight(this, route(3.5 - bot), {
      mode: 'lanes', speed: V_BASE, vMin: 11, lanes: [-LANE, 0, LANE], laneOmega: 11, s0: 30, track: { bankScale: 0.45, maxBank: 0.25, speedRef: 22 },
      cam: { fov: 54, fovSpeed: 6, lambda: 4.5, floor: 4.5, roll: 0.15, hook: (cp, ct, f) => this._cam(cp, ct, f) },
    }));
    const tr = fl.track;
    this.sIn = tr.closest(...xz(starPoint(90, MAP.markets.dom.star.outerR)), 0, 200).s;
    this.sOut = tr.closest(...xz(starPoint(45, MAP.markets.dom.star.r1 + 6)), tr.length - 160).s;
    fl.sEnd = this.sOut;
    fl.enableHats(this.group);

    // ── Beute und Hindernisse entlang eines Pfades, der die Spur höchstens um eins je Reihe wechselt ──
    this.gifts = new ItemSet(fl, () => W.props.gift(PAL.redBright), 30, { scale: 2.0, r: 1.0, spin: 1.5, behind: 3, bob: 0.35 });
    this.stars = new ItemSet(fl, () => W.props.zimtstern(), 12, { scale: 2.0, r: 1.0, spin: 2.6, behind: 3, bob: 0.35 });
    this.obs = [];
    this.muffs = [];
    this.maxRaw = 0; this.raw = 0; this.bumps = 0; this.guests = 0; this.muffN = 0;
    const b = new Builder();
    const rr = this.rng;
    const s0 = this.sIn + 18, s1 = this.sOut - 14, step = STEP;
    const rows = Math.floor((s1 - s0) / step);
    const path = [];
    let p = 0;
    for (let r = 0; r < rows; r++) {
      if (r % 3 === 1) p = p === 0 ? (rr.chance(0.5) ? -1 : 1) : rr.chance(0.6) ? -p : 0;
      path.push(p);
    }
    const muffRows = [Math.round(rows * 0.25), Math.round(rows * 0.55), Math.round(rows * 0.85)];
    let centerLoot = 0;
    for (let r = 0; r < rows; r++) {
      const s = s0 + r * step + rr.range(-2, 2), lp = path[r];
      if (muffRows.includes(r) && lp !== 0) { this._addMuff(b, s, lp * LANE); continue; }
      if (muffRows.includes(r)) { this._addMuff(b, s, (rr.chance(0.5) ? -1 : 1) * LANE); continue; }
      // Beute auf dem Pfad (Mitte nur selten)
      if (lp !== 0 || (centerLoot < 2 && rr.chance(0.3))) {
        const star = r % 4 === 2;
        const set = star ? this.stars : this.gifts;
        const v = star ? VAL.star : VAL.gift;
        if (set.add(s, lp * LANE, 0.2, { v }) >= 0) { this.maxRaw += v; if (lp === 0) centerLoot++; }
        if (!star && lp !== 0 && rr.chance(0.45) && this.gifts.add(s + 5, lp * LANE, 0.2, { v: VAL.gift }) >= 0) this.maxRaw += VAL.gift;
      }
      // Hindernis nur, wo der Pfad ruhig liegt, und nie auf dem Pfad
      const calm = path[r - 1] === lp && path[r + 1] === lp;
      if (calm && r > 1 && rr.chance(0.55)) {
        const lanes = [-1, 0, 1].filter((l) => l !== lp);
        const lo = lanes.includes(0) && rr.chance(0.65) ? 0 : lanes[(rr.next() * lanes.length) | 0];
        this._addObstacle(b, s + 7, lo * LANE);
      }
    }
    this.group.add(b.build('r03-hindernisse'));

    // ── eigene Gäste in den Gassen (stehen am Rand, werfen sich weg; zwei landen auf dem Dach) ──
    this.guestCrowd = null;
    try {
      const n = 14;
      const cr = new W.Crowd(n, { rng: new RNG(303) });
      this.group.add(cr.group);
      this.guestCrowd = cr;
      this.guestInfo = [];
      for (let i = 0; i < n; i++) {
        const s = s0 + 12 + (i * (s1 - s0 - 30)) / n + rr.range(-3, 3);
        const side = i % 2 ? 1 : -1;
        const F = tr.frame(s, fl._AF);
        _a.copy(F.pos).addScaledVector(F.right, side * 5.2);
        cr.place(i, _a.x, 0, _a.z, Math.atan2(-F.right.x * side, -F.right.z * side));
        cr.pose(i, rr.chance(0.5) ? 'wave' : 'stand');
        this.guestInfo.push({ s, side, roof: i === 4 || i === 10 });
      }
    } catch (err) { console.warn('[r03] Gäste fehlen', err); this.guestCrowd = null; }
    this._dived = new Map();

    // ── Zwischenstände der anderen; im Bild nur echte Mitspieler (an ihrer wirklichen Stelle – man kann sich rempeln) ──
    fl.addOthers({ mode: 'escort', bots: false, live: true, gap: 5, camNear: 8, personal: 30 });

    // ── Ausgangslage: Blick von oben über den Sternmarkt, der Schlitten schwebt am Rand ──
    fl.frame(0, 0);
    const m = MAP.markets.dom;
    ctx.cam.snap(_a.set(m.x + 10, 95, m.z + 150), _b.set(m.x, 0, m.z + 10), 50);
    this._hintT = 0;
    this._auto = { rng: new RNG(3333), lane: 0, err: 0, tNext: 0 };
  }

  _local(s) {
    const F = this.fl.track.frame(s, this.fl._AF);
    const yaw = Math.atan2(F.fwd.x, F.fwd.z);
    return { F, yaw, x: F.pos.x, z: F.pos.z, y: F.pos.y };
  }

  /**
   * Kamera: hoch hinter dem Schlitten. Richtung = Sehne der Bahn von 14 m zurück bis 9 m voraus (glättet die engen Kehren um den Baum),
   * Blickpunkt = Mitte des Gespanns. So bleibt der ganze Schlitten samt Rentieren im Bild, die Gasse davor in der oberen Bildhälfte.
   */
  _cam(cp, ct, fl) {
    const portrait = this.ctx.engine.size.portrait;
    // Hochformat: großer senkrechter Bildwinkel – Blick weiter voraus, der Schlitten sitzt im unteren Mittelfeld
    const back = portrait ? 23 : 22, up = portrait ? 13.5 : 12.5, look = portrait ? 13 : 3;
    const tr = fl.track;
    tr.point(fl.s - 14, 0, 0, _a);
    tr.point(fl.s + 9, 0, 0, _b);
    let hx = _b.x - _a.x, hz = _b.z - _a.z;
    const hl = Math.hypot(hx, hz) || 1;
    hx /= hl; hz /= hl;
    const F = fl.F, d = fl.dims;
    // Seitenversatz nur zum Teil mitnehmen: beim Spurwechsel wandert der Schlitten sichtbar im Bild
    const ox = fl.ox * 0.55;
    const mid = (d.front + d.back) * 0.5; // Mitte des Gespanns (Rentiere vorn eingerechnet)
    cp.set(F.pos.x + F.right.x * ox - hx * back, F.pos.y + up, F.pos.z + F.right.z * ox - hz * back);
    ct.set(F.pos.x + F.right.x * fl.ox * 0.8 + hx * (mid + look), F.pos.y + 1.2, F.pos.z + F.right.z * fl.ox * 0.8 + hz * (mid + look));
  }

  /** Girlande mit Schild, hängt an einem Seil in einer Spur. */
  _addObstacle(b, s, ox) {
    const f = this._local(s);
    const yc = f.y + this.fl.cy; // Höhe der Schlittenmitte
    b.push(); b.move(f.x, 0, f.z); b.rotY(f.yaw); b.move(-ox, 0, 0);
    b.box(0.08, 30 - yc - 1.4, 0.08, 0x2a2623, { at: [0, yc + 1.4, 0] });
    b.box(3.0, 1.5, 0.22, PAL.woodDark, { at: [0, yc - 0.2, 0] });
    b.box(2.6, 1.1, 0.26, PAL.cream, { at: [0, yc, 0], glow: 0.7 });
    b.torus(1.25, 0.32, PAL.fir, { at: [0, yc + 0.55, 0], rot: [Math.PI / 2, 0, 0], seg: 14 });
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; b.sphere(0.22, k % 2 ? PAL.redBright : PAL.goldBright, { at: [Math.cos(a) * 1.25, yc + 0.55 + Math.sin(a) * 1.25, 0], glow: 1.6, seg: 6 }); }
    b.pop();
    this.obs.push({ s, ox, hit: false, pos: new THREE.Vector3(f.x, yc, f.z).addScaledVector(f.F.right, ox) });
  }

  /** Hans Muff auf einem Geschenkestapel, Kopf auf Schlittenhöhe. */
  _addMuff(b, s, ox) {
    const W = this.ctx.world;
    const f = this._local(s);
    const base = f.y + (this.sleigh.dims?.bottom ?? 0) - 0.6; // Stapel endet knapp unter den Kufen
    b.push(); b.move(f.x, 0, f.z); b.rotY(f.yaw); b.move(-ox, 0, 0);
    const cols = [PAL.red, PAL.green, PAL.gold, PAL.lampBlue];
    let y = 0, w = 2.6;
    for (let k = 0; y < base - 0.2; k++) { const h = Math.min(1.1, base - y); b.box(w, h, w, cols[k % 4], { at: [0, y, 0] }); b.box(w + 0.05, h, 0.25, PAL.goldBright, { at: [0, y, 0], glow: 0.6 }); y += h; w = Math.max(1.6, w - 0.25); }
    b.pop();
    let m = null;
    try {
      const p = W.props.muff();
      const g = propGroup(p);
      g.position.set(f.x, base, f.z).addScaledVector(f.F.right, ox);
      g.rotation.y = f.yaw + Math.PI; // schaut dem Schlitten entgegen
      g.scale.setScalar(1.25);
      this.group.add(g);
      m = { p, g };
    } catch { m = null; }
    this.muffs.push({ s, ox, got: false, m, cued: false, k: this.muffs.length, pos: new THREE.Vector3(f.x, base + 3.4, f.z).addScaledVector(f.F.right, ox) });
    this.maxRaw += VAL.muff;
  }

  intro() {
    const { ctx } = this;
    const fl = this.fl;
    fl.chasePose(_a, _b);
    ctx.cam.move({ pos: _a.clone(), target: _b.clone(), fov: fl.cam.fov, dur: 2.5 });
    return 2.6;
  }

  start() {
    const { ctx } = this;
    this.fl.go(V_BASE * 0.8);
    this.fl.snow(0.8, 6);
    ctx.ui.hud.objective('Beute 0');
    ctx.ui.hint(hintText(this) + ' · Muff schnappen, Girlanden ausweichen');
    this._hintT = 4.5;
  }

  onSwipe(dir) {
    if (dir !== 'left' && dir !== 'right') return;
    // Bildschirm-links = Flugrichtung links = negative Spur
    this.fl.swipe(dir);
  }

  update(dt) {
    const { ctx } = this;
    const fl = this.fl, d = fl.dims;
    if (this._hintT > 0) { this._hintT -= dt; if (this._hintT <= 0) ctx.ui.hint(null); }
    // Beute (großzügig: wer in der Spur ist, fängt)
    this.gifts.touch((i) => this._loot(this.gifts, i, false), CATCH - d.width * 0.5 - this.gifts.r, 0.6);
    this.stars.touch((i) => this._loot(this.stars, i, true), CATCH - d.width * 0.5 - this.stars.r, 0.6);
    // Hans Muff: früh angekündigt (Ansage mit Seite, Namensschild über ihm)
    const s0 = fl.s + d.back, s1 = fl.s + d.front * 0.8;
    let labeled = false;
    for (const m of this.muffs) {
      if (m.got) continue;
      const ahead = m.s - (fl.s + d.front);
      if (!m.cued && ahead < fl.v * 2.6) {
        m.cued = true;
        ctx.ui.cue(`HANS MUFF – ${SIDE(m.ox)}!`, 'gold', 1300);
        ctx.audio.play('muff', { vol: 0.6 });
      }
      // Namensschild nur über dem nächsten Hans Muff
      if (!labeled && ahead < 130 && ahead > -4) { labeled = true; ctx.ui.label('muff' + m.k, 'Hans Muff', m.pos, 'next'); }
      else ctx.ui.unlabel('muff' + m.k);
      if (m.s < s0 || m.s > s1) continue;
      if (Math.abs(m.ox - fl.ox) < CATCH) this._catchMuff(m);
    }
    // Girlanden: Warnung, wenn eine in der eigenen Spur hängt
    for (const o of this.obs) {
      if (o.hit) continue;
      const ahead = o.s - (fl.s + d.front);
      if (!o.warned && ahead < fl.v * 1.6 && ahead > 0 && Math.abs(o.ox - fl.lanes[fl.lane]) < 1) {
        o.warned = true;
        ctx.ui.popup('Girlande!', o.pos, 'bad');
        ctx.audio.play('tick', { vol: 0.5, pitch: 0.8 });
      }
      if (o.s < s0 || o.s > s1) continue;
      if (Math.abs(o.ox - fl.ox) < HIT) {
        o.hit = true;
        this.bumps++;
        fl.bump(0.8, o.pos);
        ctx.fx.burst(o.pos, { count: 24, colors: [PAL.fir, PAL.firLight, PAL.redBright, PAL.goldBright], speed: 8, up: 2, life: 0.9, size: 0.45, gravity: -10, drag: 1, solid: true });
        ctx.ui.popup(`Girlande! −${BUMP_PEN}`, o.pos, 'bad');
        this._score();
      }
    }
    this._crowd(dt);
    if (fl.s >= this.sOut && !this.finished) this._end();
  }

  _loot(set, i, star) {
    const { ctx } = this;
    const fl = this.fl;
    set.take(i);
    this.raw += set.data[i].v;
    if (star) {
      const got = ctx.boost.addFrag();
      ctx.audio.play('star', { pitch: 1.1 + Math.random() * 0.2 });
      ctx.ui.popup(got ? 'Boost +1' : '+Splitter', fl.center, 'bonus');
      ctx.fx.stars(fl.center, 10);
    } else {
      ctx.audio.play('coin', { pitch: 0.95 + Math.random() * 0.2 });
      ctx.ui.popup('+' + set.data[i].v, fl.center, 'good');
    }
    this._score();
  }

  _catchMuff(m) {
    const { ctx } = this;
    const fl = this.fl;
    m.got = true;
    this.muffN++;
    this.raw += VAL.muff;
    ctx.ui.unlabel('muff' + m.k);
    if (m.m) { m.m.g.visible = false; }
    if (this.muffN === 1) { try { this.sleigh.addHitchhiker('muff'); } catch { /* egal */ } }
    ctx.audio.play('muff');
    ctx.audio.play('catch');
    ctx.cam.punch(6);
    ctx.ui.cue(this.muffN === 1 ? 'HANS MUFF GESCHNAPPT!' : `MUFF ${this.muffN}/3!`, 'gold', 1100);
    ctx.ui.popup('+' + VAL.muff, fl.center, 'bonus');
    ctx.fx.confetti(fl.center, 40);
    fl.cheer(1.5);
    this._score();
  }

  /** Gäste werfen sich vor dem Schlitten zur Seite und stehen danach wieder auf. Zwei landen auf dem Dach. */
  _crowd(dt) {
    const { ctx } = this;
    const fl = this.fl, F = fl.F;
    for (const [key, t] of this._dived) {
      const left = t - dt;
      if (left <= 0) { this._dived.delete(key); const [c, i] = key; try { (c === 0 ? this.guestCrowd : this.market.crowd).getUp(i); } catch { /* egal */ } } else this._dived.set(key, left);
    }
    this._tc = (this._tc || 0) - dt;
    if (this._tc > 0) return;
    this._tc = 0.08;
    const lists = [this.guestCrowd, this.market && this.market.crowd];
    for (let c = 0; c < 2; c++) {
      const cr = lists[c];
      if (!cr || !cr.f) continue;
      for (let i = 0; i < cr.f.length; i++) {
        const f = cr.f[i];
        if (!f.visible || f.pose === 'lie' || f.seat) continue;
        cr.worldPos(i, _c);
        _c.sub(fl.pos);
        const along = _c.x * F.fwd.x + _c.z * F.fwd.z;
        if (along < 0 || along > 24) continue;
        const lat = _c.x * F.right.x + _c.z * F.right.z;
        if (Math.abs(lat - fl.ox) > 6.5) continue;
        if (c === 0 && this.guestInfo[i].roof && along < 8) {
          // dieser schafft es nicht: hüpft aufs Dach
          cr.hide(i);
          const k = this.sleigh.addHitchhiker ? this.sleigh.addHitchhiker('gast') : -1;
          this.guests++;
          ctx.audio.play('scream', { vol: 0.6, pitch: 1.3 });
          ctx.ui.popup(`Gast eingesammelt! +${GUEST_BONUS}`, fl.center, 'bonus');
          fl.scare(0.6);
          this._score();
          continue;
        }
        if (c === 0 && this.guestInfo[i].roof) continue;
        const side = Math.sign(lat - fl.ox) || (Math.random() < 0.5 ? -1 : 1);
        cr.dive(i, F.right.x * side, F.right.z * side);
        this._dived.set(this._key(c, i), 2.6 + Math.random() * 0.8);
        if (Math.random() < 0.35) ctx.audio.play('scream', { vol: 0.35, pitch: 1 + Math.random() * 0.5 });
      }
    }
  }

  _key(c, i) {
    // feste Schlüssel je Figur (kein neues Array pro Aufruf)
    const k = this._keys || (this._keys = [[], []]);
    return k[c][i] || (k[c][i] = [c, i]);
  }

  _score() {
    const q = clamp(this.raw / Math.max(1, this.maxRaw));
    this.score = clamp(100 * q - BUMP_PEN * this.bumps + GUEST_BONUS * this.guests, 0, 100);
    this.ctx.ui.hud.objective(`Beute ${Math.round(this.score)}`);
  }

  _end() {
    this._score();
    const sc = Math.round(this.score);
    const pct = Math.round((100 * this.raw) / Math.max(1, this.maxRaw));
    const comment = this.muffN === 3 ? `Dreimal Hans Muff und ${pct} % der Beute. Die Budengasse ist sprachlos.`
      : this.bumps === 0 ? `${pct} % der Beute und keine einzige Girlande zerzaust.`
        : `${pct} % der Beute, ${this.bumps} Girlande${this.bumps > 1 ? 'n' : ''} mitgenommen.`;
    this.ctx.audio.play(sc >= 70 ? 'perfect' : 'good');
    this.finish(sc, { comment, muff: this.muffN, guests: this.guests, bumps: this.bumps, loot: pct });
  }

  timeUp() { this._end(); }

  frame(dt, time) {
    const fl = this.fl;
    this.gifts.update(dt, time);
    this.stars.update(dt, time);
    for (const m of this.muffs) if (m.m && !m.got) { m.m.g.visible = Math.abs(m.s - fl.s) < 260; if (m.m.g.visible) { try { m.m.p.update?.(dt, time); } catch { /* egal */ } } }
    if (this.guestCrowd) this.guestCrowd.update(dt, time);
    fl.frame(dt, time);
    if (this.phase === 'outro') this._outroFrame(dt);
  }

  outro(score) {
    const { ctx } = this;
    const fl = this.fl;
    for (const m of this.muffs) ctx.ui.unlabel('muff' + m.k);
    if (!fl.running) fl.go(20);
    fl.vBase = 26;
    // weite Einstellung über dem Sternmarkt: der Schlitten steigt aus der Gasse Richtung Dom
    fl.camOn = false;
    const m = MAP.markets.dom;
    const pA = starPoint(78, 150, 50), pB = starPoint(30, 22, 10);
    ctx.cam.move({ pos: _a.set(pA[0], pA[1], pA[2]).clone(), target: _b.set(pB[0], pB[1], pB[2]).clone(), fov: 52, roll: 0, dur: 2.4 });
    this._out = 0;
    return 5;
  }

  _outroFrame(dt) {
    this._out += dt;
    if (this._out > 1 && !this._ho) { this._ho = true; this.ctx.audio.play('hoho'); }
  }

  autoplay(dt) {
    const fl = this.fl, A = this._auto;
    fl.auto = true;
    A.tNext -= dt;
    if (A.tNext > 0) return;
    A.tNext = 0.12;
    // nächstes Ziel: Beute oder Muff in den nächsten 40 m, sonst Mitte meiden, wenn dort eine Girlande hängt
    let want = null, best = 1e9;
    const look = fl.s + fl.dims.front * 0.5;
    const consider = (s, ox) => { const d = s - look; if (d > -2 && d < 42 && d < best) { best = d; want = ox; } };
    for (let i = 0; i < this.gifts.n; i++) if (this.gifts.state[i] === 0) consider(this.gifts.S[i], this.gifts.X[i]);
    for (let i = 0; i < this.stars.n; i++) if (this.stars.state[i] === 0) consider(this.stars.S[i], this.stars.X[i]);
    for (const m of this.muffs) if (!m.got) consider(m.s, m.ox);
    let lane = want == null ? fl.lanes[fl.lane] : want;
    // ab und zu verschläft der Autopilot einen Wechsel
    if (want != null && A.target !== want) { A.target = want; A.k = (A.k || 0) + 1; A.lazy = A.k % 7 === 1 || A.k % 7 === 4; } // zwei von sieben Zielen verschläft er
    if (A.lazy) lane = fl.lanes[fl.lane];
    // Girlande voraus in der Zielspur? Dann ausweichen
    for (const o of this.obs) { const d = o.s - look; if (!o.hit && d > 0 && d < 22 && Math.abs(o.ox - lane) < 1) lane = lane === 0 ? (A.rng.chance(0.5) ? -LANE : LANE) : 0; }
    const cur = fl.lanes[fl.lane];
    if (lane > cur + 0.5) fl.swipe('right'); else if (lane < cur - 0.5) fl.swipe('left');
  }

  cleanup() {
    this.fl.stop();
    if (this.fl.others) this.fl.others.dispose();
  }
}

function xz(p) { return [p[0], p[2]]; }

/**
 * Tiefflug-Route (nach dem Vorschlag starRoute in map.js, aber mit zwei statt drei Runden um den Baum, damit die Runde beim ruhigeren
 * Tempo kurz bleibt): Anflug von Süden, um den Baum über Westen, hinaus nach Südwesten, außen wenden, durch die Nordgasse wieder hinein,
 * um den Baum über Osten, durch die Südost-Gasse hinaus und aufsteigen.
 */
function route(y) {
  const s = MAP.markets.dom.star;
  const pts = [];
  const arc = (a0, a1, r, step = 22.5) => {
    const n = Math.max(1, Math.round(Math.abs(a1 - a0) / step));
    for (let i = 1; i <= n; i++) pts.push(starPoint(a0 + ((a1 - a0) * i) / n, r, y));
  };
  pts.push(starPoint(90, 120, 34), starPoint(90, 92, 14), starPoint(90, s.outerR, y), starPoint(90, s.r0 + 8, y));
  arc(90, 225, s.ringR);
  pts.push(starPoint(225, s.r0 + 10, y), starPoint(225, s.r1 + 4, y));
  arc(225, 270, s.outerR, 15);
  pts.push(starPoint(270, s.r1 - 2, y), starPoint(270, s.r0 + 6, y));
  arc(270, 405, s.ringR);
  pts.push(starPoint(45, s.r0 + 10, y), starPoint(45, s.r1 + 6, y), starPoint(45, 84, 16), starPoint(52, 112, 40), starPoint(58, 150, 52));
  return pts;
}
