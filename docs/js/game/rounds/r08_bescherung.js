// Runde 8 – Bescherung im Vorbeiflug: über die Dächer der Südstadt bis zu den Kranhäusern, dann zum Hafen.
// Der Schlitten fliegt von selbst (Schienenflug, leichter Slalom zu den Stiefeln). Tippen = Geschenk abwerfen.
// Die Zielmarke zeigt, wo ein Geschenk landen würde, das man JETZT abwirft (Vorhalt eingerechnet).
// Zehn leuchtende Stiefel auf Schornsteinen, die letzten drei auf den Auslegern der Kranhäuser. 14 Geschenke.
// Punkte: Summe der Treffer – Volltreffer (bis 2,2 m) 10, Treffer (bis 5 m) 6, daneben 0.
import * as THREE from 'three';
import { Round } from '../round.js';
import { META } from './meta.js';
import { MAP, inRhein } from '../../world/map.js';
import { Flight, Tosser, instanced, propGroup, hintText } from '../flight.js';
import { Builder, PAL, lightPoints } from '../../core/build.js';
import { clamp, lerp, smoothstep, RNG } from '../../core/util.js';

const V = 32, G = 28, VY0 = -6; // Fluggeschwindigkeit, Schwerkraft der Geschenke, Abwurf nach unten
const S_START = 520;
const GIFTS = 14, BULL = 2.2, HIT = 5;
const BOOT_SCALE = 2.4, BOOT_H = 1.95 * BOOT_SCALE;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const LAND = { x: 0, y: 0, z: 0, t: 0, vl: 0, rx: 0, rz: 0 };
const AIM = 17; // größte seitliche Wurfweite (m)

export default class Bescherung extends Round {
  static meta = META[8];

  constructor(ctx) {
    super(ctx);
    // eigene Stammdaten (Zeit, Hinweise für Finger und PC), bis meta.js sie übernimmt; rounds/index.js setzt static meta zurück
    this.meta = { ...this.meta, hintPc: 'Linksklick oder Leertaste = Geschenk abwerfen' };
  }

  async build() {
    const { ctx } = this;
    const W = ctx.world;
    W.city.focus();
    this.market = this.useMarket('hafen');
    const fl = (this.fl = new Flight(this, MAP.routes.r08, {
      mode: 'hold', speed: V, vMin: V, s0: S_START, y0: 60, track: { bankScale: 0.5, maxBank: 0.22 },
      cam: { back: 20, up: 15, ahead: 30, lookUp: -13, backP: 26, upP: 24, aheadP: 32, lookUpP: -19, followY: 1, level: 1, levelT: 1, lambda: 6 },
    }));
    this.city = W.city;
    const tr = fl.track;

    // ── Stiefel: sieben auf Schornsteinen der Südstadt, drei auf den Kranhaus-Auslegern ──
    const rr = this.rng;
    const b = new Builder();
    const glow = [];
    this.boots = [];
    const spots = [];
    for (let k = 0; k < 7; k++) {
      const s = 600 + k * 62 + rr.range(-6, 6);
      const ox = (k % 2 ? 1 : -1) * rr.range(9, 13);
      tr.point(s, ox, 0, _a);
      spots.push({ x: _a.x, z: _a.z, kran: false });
    }
    const KH = MAP.landmarks.kranhaus;
    // Kranhäuser: Stiefel 14 m neben der Flugbahn auf dem Dach (abwechselnd rechts/links), damit der Schlitten sie nicht verdeckt
    [2, 1, 0].forEach((k, j) => {
      const c = tr.closest(KH[k].x + 20, KH[k].z, 990, tr.length);
      tr.point(c.s, 0, 0, _a);
      spots.push({ x: clamp(_a.x + (j % 2 ? -14 : 14), KH[k].x - 7, KH[k].x + 52), z: KH[k].z + (j === 1 ? 3 : -3), kran: true });
    });
    for (const sp of spots) {
      let top;
      if (sp.kran) top = 60 + 0.2;
      else {
        const h = this._h(sp.x, sp.z);
        if (h > 3) top = h;
        else { top = this._house(b, sp.x, sp.z, rr); }
      }
      // Schornstein und Lichtring
      b.box(1.8, 2.4, 1.8, PAL.brickDark, { at: [sp.x, top - 0.4, sp.z] });
      b.box(2.1, 0.35, 2.1, PAL.stoneDark, { at: [sp.x, top + 1.95, sp.z] });
      b.torus(2.2, 0.18, PAL.goldBright, { at: [sp.x, top + 2.4, sp.z], glow: 1.8, seg: 16 });
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; glow.push({ x: sp.x + Math.cos(a) * 3.2, y: top + 2.5, z: sp.z + Math.sin(a) * 3.2, color: i % 2 ? PAL.warm : PAL.redBright, size: 0.7 }); }
      const base = top + 2.3;
      const c = tr.closest(sp.x, sp.z, 300, tr.length);
      this.boots.push({ x: sp.x, z: sp.z, base, top: base + BOOT_H * 0.85, s: c.s, ox: c.ox, done: false, k: 0, anim: 0, yaw: rr.range(0, 6.28) });
    }
    this.boots.sort((p, q) => p.s - q.s);
    this.group.add(b.build('r08-dächer'));
    this.group.add(lightPoints(glow, { twinkle: 0.3 }));
    // Stiefel als Instanzen (wippen einzeln)
    this.bootInst = instanced(propGroup(W.props.boot()), this.boots.length);
    if (this.bootInst) { this.group.add(this.bootInst.group); this.boots.forEach((bt, i) => this._placeBoot(i, 0)); this.bootInst.commit(); }

    // ── Flughöhe: 14 m über den Dächern (und über den Stiefeln) statt hoch über der Stadt ──
    this._buildAltitude();
    // ── Slalom: zum Abwurfzeitpunkt genau über der Linie zum Stiefel ──
    this._planDrops();

    // ── Zielmarke, Wurfgeschenke, ein aufgescheuchter Sittich ──
    const mb = new Builder();
    mb.torus(2.4, 0.22, PAL.white, { glow: 2.0, seg: 20 });
    mb.torus(0.9, 0.16, PAL.white, { glow: 2.0, seg: 12 });
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.785; mb.box(0.25, 0.12, 1.1, PAL.white, { at: [Math.cos(a) * 3.1, 0, Math.sin(a) * 3.1], rot: [0, -a + Math.PI / 2, 0], glow: 2.0 }); }
    this.marker = mb.build('zielmarke');
    this.marker.visible = false;
    this.markerMesh = this.marker.getObjectByName('glow');
    if (this.markerMesh) { this.markerMesh.material = this.markerMesh.material.clone(); this.markerCol = this.markerMesh.material.color; }
    this.group.add(this.marker);
    this.toss = new Tosser(this.group, () => W.props.gift(), 6);
    try { this.bird = W.props.parakeet(); this.birdG = propGroup(this.bird); this.birdG.visible = false; this.birdG.scale.multiplyScalar(1.4); this.group.add(this.birdG); } catch { this.bird = null; }
    this._birdT = 0;
    this._groundFn = (x, z) => (inRhein(x, z, -4) ? MAP.waterY : this._h(x, z));

    // im Bild nur echte Mitspieler (eigene Spur neben dem Helden), die Bots stehen in der Anzeige
    fl.addOthers({ mode: 'escort', bots: false, live: true });
    this.left = GIFTS; this._cd = 0; this.next = 0; this.pts = 0; this.bulls = 0; this.hits = 0;

    // ── Ausgangslage: Blick über die Dächer nach Süden zu den Kranhäusern ──
    fl.y = fl.yTarget = this._altAt(S_START); fl.yLambda = 2;
    fl.frame(0, 0);
    tr.point(S_START - 120, 0, 70, _a);
    ctx.cam.snap(_a, _b.set(KH[1].x, 40, KH[1].z), 55);
    this._auto = { rng: new RNG(8080), err: 0, boot: -1, prevD: 99, thrown: false };
  }

  _h(x, z) { try { return this.city.heightAt(x, z) || 0; } catch { return 0; } }

  /** Eigenes Haus mit Satteldach, wenn an der Stelle keines steht. Rückgabe: Oberkante für den Schornstein. */
  _house(b, x, z, rr) {
    const h = rr.range(11, 15), w = 11, d = 9, yaw = rr.range(0, Math.PI);
    b.push(); b.move(x, 0, z); b.rotY(yaw);
    b.box(w, h, d, [PAL.plaster, PAL.cream][(x | 0) & 1], { at: [0, 0, 0] });
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) b.box(1.3, 1.6, 0.1, PAL.window, { at: [-3.4 + i * 3.4, 2.5 + j * 4, d / 2 + 0.02], glow: 1.1 });
    b.prism(w + 0.6, 4, d + 0.6, PAL.snowShade, { at: [0, h, 0], rot: [0, Math.PI / 2, 0] });
    b.pop();
    this._own = this._own || [];
    this._own.push({ x, z, top: h + 4 });
    return h + 2.2;
  }

  _placeBoot(i, bounce) {
    const bt = this.boots[i];
    const sq = 1 + bounce * 0.25;
    _s.set(BOOT_SCALE / Math.sqrt(sq), BOOT_SCALE * sq, BOOT_SCALE / Math.sqrt(sq));
    _q.setFromEuler(_e.set(0, bt.yaw + bounce * 0.4, 0));
    _a.set(bt.x, bt.base + Math.max(0, bounce) * 2.2, bt.z);
    this.bootInst.set(i, _m.compose(_a, _q, _s));
  }

  /** Höhenprofil: höchstes Dach im Streifen ±14 m um die Bahn, + 14 m, geglättet und nie darunter. */
  _buildAltitude() {
    const tr = this.fl.track, n = Math.ceil(tr.length / 4) + 1;
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = i * 4;
      let hm = 0;
      for (const ox of [-14, -7, 0, 7, 14]) { tr.point(s, ox, 0, _a); hm = Math.max(hm, this._h(_a.x, _a.z)); }
      for (const o of this._own || []) if (Math.hypot(tr.point(s, 0, 0, _a).x - o.x, _a.z - o.z) < 18) hm = Math.max(hm, o.top);
      for (const bt of this.boots) if (Math.abs(bt.s - s) < 30) hm = Math.max(hm, bt.top);
      raw[i] = Math.max(hm + 14, 30);
    }
    // gleitendes Maximum, dann glätten
    const mx = new Float32Array(n), alt = (this.alt = new Float32Array(n));
    for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.max(0, i - 8); j <= Math.min(n - 1, i + 8); j++) m = Math.max(m, raw[j]); mx[i] = m; }
    for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let j = Math.max(0, i - 8); j <= Math.min(n - 1, i + 8); j++) { a += mx[j]; c++; } alt[i] = Math.max(a / c, raw[i]); }
  }
  _altAt(s) {
    const f = clamp(s / 4, 0, this.alt.length - 1.001), i = f | 0;
    return lerp(this.alt[i], this.alt[i + 1], f - i);
  }

  /** Für jeden Stiefel die Abwurfstelle (s, ox) suchen, an der ein Geschenk genau hineinfällt. */
  _planDrops() {
    const fl = this.fl, tr = fl.track, F = fl._AF;
    for (const bt of this.boots) {
      let s = bt.s - 30, ox = bt.ox;
      for (let it = 0; it < 4; it++) {
        tr.frame(s, F);
        const y = this._altAt(s) + fl.cy - 1.2;
        const H = y - bt.top, t = (VY0 + Math.sqrt(VY0 * VY0 + 2 * G * H)) / G;
        const lx = F.pos.x + F.right.x * ox + F.fwd.x * V * t, lz = F.pos.z + F.right.z * ox + F.fwd.z * V * t;
        const ex = bt.x - lx, ez = bt.z - lz;
        s += ex * F.fwd.x + ez * F.fwd.z;
        ox += ex * F.right.x + ez * F.right.z;
      }
      bt.dropS = s; bt.dropOx = clamp(ox, -16, 16);
    }
  }
  /** Seitlicher Slalom: hält die Linie des nächsten Stiefels rund um dessen Abwurfstelle. */
  _oxAt(s) {
    const B = this.boots;
    if (!B.length) return 0;
    if (s <= B[0].dropS - 40) return 0;
    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      if (s <= a.dropS + 8) {
        if (i === 0) return a.dropOx * smoothstep(a.dropS - 40, a.dropS - 10, s);
        const p = B[i - 1];
        return lerp(p.dropOx, a.dropOx, smoothstep(p.dropS + 8, a.dropS - 10, s));
      }
    }
    return lerp(B[B.length - 1].dropOx, 0, smoothstep(B[B.length - 1].dropS + 8, B[B.length - 1].dropS + 60, s));
  }

  /**
   * Landepunkt eines jetzt abgeworfenen Geschenks. Schreibt in LAND (x, y, z, t, vl = seitliche Wurfgeschwindigkeit).
   * Mit Stiefel bt: der Nikolaus wirft seitlich genau auf dessen Linie (höchstens AIM m) – der Spieler wählt nur den Zeitpunkt.
   * Ohne bt: Landung auf Dach oder Boden (heightAt).
   */
  _predict(bt) {
    const fl = this.fl;
    const p = _c.copy(fl.center).addScaledVector(fl.F.up, -1.2);
    const vx = fl.dir.x * fl.v, vz = fl.dir.z * fl.v, vy = fl.dir.y * fl.v + VY0;
    const rl = Math.hypot(fl.dir.x, fl.dir.z) || 1, rx = -fl.dir.z / rl, rz = fl.dir.x / rl; // rechts, waagrecht
    let h = bt ? bt.top : 0;
    for (let it = 0; it < 2; it++) {
      const H = p.y - h;
      const t = H > 0 ? (vy + Math.sqrt(vy * vy + 2 * G * H)) / G : 0.05;
      LAND.x = p.x + vx * t; LAND.z = p.z + vz * t; LAND.t = t; LAND.vl = 0;
      if (bt) {
        const lat = clamp((bt.x - LAND.x) * rx + (bt.z - LAND.z) * rz, -AIM, AIM);
        LAND.x += rx * lat; LAND.z += rz * lat; LAND.vl = lat / t;
        break;
      }
      if (it === 0) h = this._h(LAND.x, LAND.z);
    }
    LAND.y = h; LAND.rx = rx; LAND.rz = rz;
    return LAND;
  }

  /** Bahnabstand Stiefel – Landestelle (positiv: Stiefel liegt noch vorn). Bahnmaß statt Weltrichtung, weil r08 eine Kehre fliegt. */
  _along(bt) {
    const fl = this.fl, H = fl.center.y - 1.2 - bt.top, vy = fl.dir.y * fl.v + VY0;
    const t = H > 0 ? (vy + Math.sqrt(vy * vy + 2 * G * H)) / G : 0;
    return bt.s - (fl.s + fl.v * t * Math.hypot(fl.dir.x, fl.dir.z));
  }

  /** Ziel des nächsten Wurfs: offener Stiefel mit dem kleinsten Bahnabstand; verpasste Stiefel werden abgehakt. */
  _target() {
    const B = this.boots;
    while (this.next < B.length && B[this.next].done) this.next++;
    let best = null, bestA = 1e9;
    for (let i = this.next; i < B.length; i++) {
      const b = B[i];
      if (b.done) continue;
      const a = this._along(b);
      if (a < -(HIT + 3)) { b.done = true; continue; } // vorbei, ohne Geschenk
      if (Math.abs(a) < bestA) { bestA = Math.abs(a); best = b; }
      if (a > 80) break;
    }
    this._tA = bestA;
    return best;
  }

  intro() {
    const { ctx } = this;
    this.fl.chasePose(_a, _b);
    ctx.cam.move({ pos: _a.clone(), target: _b.clone(), fov: this.fl.cam.fov, dur: 2.6 });
    return 2.7;
  }

  start() {
    const { ctx } = this;
    this.fl.go(V);
    this.fl.snow(1, 7);
    ctx.ui.hud.objective(`Geschenke ${this.left}`);
    ctx.ui.hint(hintText(this));
    this._hintT = 4.5;
  }

  onDown() { this._drop(); }

  _drop() {
    const { ctx } = this;
    const fl = this.fl;
    if (this.left <= 0 || this.finished || !fl.running || this._cd > 0) return;
    this._cd = 0.3; // gegen versehentliche Doppeltipps
    this.left--;
    ctx.ui.hud.objective(`Geschenke ${this.left}`);
    const bt = this._target();
    // Wertung sofort aus dem vorhergesagten Landepunkt (die Kugel fliegt danach nur noch hinterher)
    let grade = 'miss', vl = 0;
    LAND.rx = LAND.rz = 0;
    if (bt && this._tA < 30) {
      const L = this._predict(bt);
      const d = Math.hypot(L.x - bt.x, L.z - bt.z);
      vl = L.vl;
      if (d <= BULL) grade = 'bull'; else if (d <= HIT) grade = 'hit';
    }
    if (grade !== 'miss') bt.done = true;
    _a.copy(fl.center).addScaledVector(fl.F.up, -1.2);
    _b.copy(fl.dir).multiplyScalar(fl.v); _b.y += VY0; _b.x += LAND.rx * vl; _b.z += LAND.rz * vl;
    this.toss.toss(_a, _b, {
      gravity: -G, drag: 0, spin: 6, life: 3, scale: 1.6,
      ground: grade !== 'miss' ? bt.top : this._groundFn,
      data: { grade, bt },
      onLand: (pos, data) => this._land(pos, data),
    });
    ctx.audio.play('drop', { vol: 0.8 });
    if (grade === 'bull') { this.pts += 10; this.bulls++; } else if (grade === 'hit') { this.pts += 6; this.hits++; }
    this.score = this.pts;
  }

  _land(pos, data) {
    const { ctx } = this;
    const { grade, bt } = data;
    if (grade === 'bull') {
      bt.anim = 1;
      ctx.audio.play('bellBig'); ctx.audio.play('perfect');
      ctx.fx.burst(pos, { count: 50, colors: [PAL.goldBright, PAL.warmWhite, PAL.gold], speed: 7, up: 10, life: 1.4, size: 0.6, gravity: -9, drag: 0.8 });
      ctx.fx.stars(pos, 18);
      ctx.ui.popup('Volltreffer! +10', pos, 'bonus');
      this.fl.cheer(1.5);
    } else if (grade === 'hit') {
      bt.anim = 0.6;
      ctx.audio.play('bell'); ctx.audio.play('coin');
      ctx.fx.stars(pos, 12);
      ctx.ui.popup('Treffer! +6', pos, 'good');
    } else if (inRhein(pos.x, pos.z, -4)) {
      ctx.audio.play('splash');
      ctx.fx.splash(pos, 30);
      ctx.ui.popup('Platsch!', pos, 'bad');
    } else {
      ctx.audio.play('snow');
      ctx.fx.snowPuff(pos, 26, 0.6);
      ctx.ui.popup('Daneben', pos, 'bad');
      if (this.birdG && this._birdT <= 0) {
        this.birdG.position.copy(pos); this.birdG.visible = true; this._birdT = 1.6;
        ctx.audio.play('squawk', { vol: 0.8 });
      }
    }
  }

  update(dt) {
    const { ctx } = this;
    const fl = this.fl;
    if (this._cd > 0) this._cd -= dt;
    if (this._hintT > 0) { this._hintT -= dt; if (this._hintT <= 0) ctx.ui.hint(null); }
    // vorbeigeflogene Stiefel ohne Treffer abhaken
    // Ende, wenn alle Stiefel erledigt oder alle Geschenke weg sind – und nichts mehr in der Luft ist
    if (!this._target() || this.left <= 0) {
      let flying = false;
      for (const it of this.toss.items) if (it.obj.visible && !it.landed) flying = true;
      if (!flying) this._end();
    }
  }

  _end() {
    if (this.finished) return;
    const sc = this.pts;
    const comment = GIFTS - this.left === 0 ? 'Kein einziges Geschenk abgeworfen – die Stiefel bleiben leer.'
      : this.bulls >= 7 ? `${this.bulls} Volltreffer! Die Kranhäuser haben jetzt Stiefel voller Geschenke.`
      : this.bulls + this.hits >= 7 ? `${this.bulls + this.hits} von 10 Stiefeln gefüllt. Bescherung gelungen.`
        : `${this.bulls + this.hits} von 10 Stiefeln gefüllt. Der Rest landete im Schnee.`;
    this.ctx.audio.play(sc >= 60 ? 'perfect' : 'good');
    this.finish(sc, { comment, bulls: this.bulls, hits: this.hits, gifts: GIFTS - this.left });
  }

  timeUp() { this._end(); }

  frame(dt, time) {
    const fl = this.fl;
    // Flughöhe und Slalom vorausschauend führen
    const ahead = fl.s + fl.v * 0.3;
    fl.yTarget = this._altAt(ahead);
    if (this.phase === 'play' || this.phase === 'intro') fl.tx = 0.4 * this._oxAt(ahead); // leichter Schwenk zur Stiefelseite, den Rest wirft der Nikolaus seitlich
    fl.frame(dt, time);
    this.toss.update(dt);
    // Zielmarke
    const bt = this.phase === 'play' && !this.finished && this.left > 0 ? this._target() : null;
    this.marker.visible = !!bt;
    if (bt) {
      const L = this._predict(this._tA < 45 ? bt : null);
      this.marker.position.set(L.x, L.y + 0.25, L.z);
      const d = Math.hypot(L.x - bt.x, L.z - bt.z);
      const k = d <= BULL ? 1 : d <= HIT ? 0.5 : 0;
      this.marker.scale.setScalar(1 + Math.sin(time * 9) * 0.06 + k * 0.15);
      if (this.markerCol) this.markerCol.setRGB(1, lerp(1, 0.78, k), lerp(1, 0.25, k));
    }
    // Stiefel wippen nach Treffern
    if (this.bootInst) {
      let dirty = false;
      for (let i = 0; i < this.boots.length; i++) {
        const b = this.boots[i];
        if (b.anim <= 0) continue;
        b.k += dt;
        const bounce = Math.sin(b.k * 14) * Math.exp(-b.k * 3.2) * b.anim;
        this._placeBoot(i, bounce);
        if (b.k > 2) b.anim = 0;
        dirty = true;
      }
      if (dirty) this.bootInst.commit();
    }
    // aufgescheuchter Sittich
    if (this.birdG && this._birdT > 0) {
      this._birdT -= dt;
      this.birdG.position.y += dt * 9; this.birdG.position.x += dt * 6;
      this.birdG.rotation.set(-0.3, 1.2, 0);
      try { this.bird.update?.(dt, time); } catch { /* egal */ }
      if (this._birdT <= 0) this.birdG.visible = false;
    }
    if (this.phase === 'outro') this._outroFrame(dt);
  }

  outro(score) {
    const fl = this.fl;
    this.marker.visible = false;
    fl.vMin = 0;
    fl.vBase = 58;
    if (!fl.running) fl.go(30);
    this._cam0 = { ...fl.cam };
    const H = MAP.markets.hafen;
    this._mkS = fl.track.closest(H.x, H.z, 1200).s;
    this._out = 0;
    return 5.5;
  }

  _outroFrame(dt) {
    const fl = this.fl;
    this._out += dt;
    fl.tx = 0;
    // Weiter zum Hafen: Kamera hebt sich und schaut auf den Markt am Wasser
    const k = smoothstep(0.3, 2.4, this._out), near = smoothstep(this._mkS - 200, this._mkS - 60, fl.s);
    const c = fl.cam, c0 = this._cam0;
    c.back = lerp(c0.back, 30, k); c.up = lerp(c0.up, 20, k); c.ahead = lerp(c0.ahead, 70, k); c.lookUp = lerp(c0.lookUp, -26, k) - near * 6;
    c.backP = lerp(c0.backP, 34, k); c.upP = lerp(c0.upP, 26, k); c.aheadP = lerp(c0.aheadP, 62, k); c.lookUpP = lerp(c0.lookUpP, -26, k) - near * 6;
    c.lambda = 5;
    if (near > 0) fl.vBase = lerp(58, 18, near);
    if (this._out > 1 && !this._ho) { this._ho = true; this.ctx.audio.play('hoho'); }
  }

  autoplay(dt) {
    const A = this._auto, fl = this.fl;
    fl.auto = true;
    const bt = this._target();
    if (!bt || this.left <= 0) return;
    const i = this.boots.indexOf(bt);
    if (A.boot !== i) {
      A.boot = i; A.thrown = false;
      // Zeitfehler: meist knapp, manchmal deutlich daneben
      const r = A.rng.next();
      A.err = (r < 0.5 ? A.rng.range(-1.6, 1.6) : r < 0.92 ? A.rng.range(2.4, 4.4) : A.rng.range(6, 8)) * (A.rng.chance(0.5) ? 1 : -1);
    }
    const L = this._predict(bt);
    const d = this._tA < 30 ? Math.hypot(L.x - bt.x, L.z - bt.z) : 99;
    const ae = Math.abs(A.err);
    if (!A.thrown && this._cd <= 0 && (d <= ae || (d > A.prevD && A.prevD < 2.5 && ae < 2.5))) { A.thrown = true; this._drop(); }
    A.prevD = d;
  }

  cleanup() {
    this.fl.stop();
    if (this.fl.others) this.fl.others.dispose();
  }
}
