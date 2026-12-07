// Runde 5 – Brücken-Hüpfen: vom Dom hinunter auf den Rhein, unter Hohenzollern- und Deutzer Brücke hindurch, über Schiffe hinweg.
// Steuerung: Finger (oder Maus mit gedrückter Taste) hoch und runter ziehen bzw. W/S verschiebt die Zielhöhe; der Schlitten folgt ihr
// weich (kritisch gedämpft, ohne Überschwingen). Auf dem Wasser gleitet der Schlitten wie auf Wasserski.
// Kamera: flach und etwas seitlich versetzt hinter dem Schlitten (Blick an ihm vorbei auf die nächsten Hindernisse); unter Brücken und
// Lichterkette bleibt sie unter der Fahrbahn, über Schiffen darüber. Der Boden der Kamera ist hier das Wasser, nicht city.heightAt
// (das kennt auch die Brücken und hob die Kamera früher über die Fahrbahn).
// Zehn Hindernisse auf der Ideallinie: DRÜBER (Schiffe, Sittich-Schwärme, Fontäne), DRUNTER (Brücken, Lichterkette),
// MITTENDURCH (Kahn unter der Deutzer Brücke).
// Punkte: sauber = 1, gestreift (bis 1,6 m zu tief bzw. zu hoch) = ½, Rempler = 0; Summe / 10 · 100, je Rempler 2 Punkte Abzug.
// Wer nichts tut, bleibt auf seiner Höhe und rumpelt durch fast alles (deutlich unter 15 Punkten).
import * as THREE from 'three';
import { Round } from '../round.js';
import { META } from './meta.js';
import { MAP, inRhein } from '../../world/map.js';
import { Flight, ItemSet, instanced, propGroup, hintText } from '../flight.js';
import { Builder, PAL, lightPoints, chainPoints } from '../../core/build.js';
import { clamp, lerp, smoothstep, RNG } from '../../core/util.js';

const WY = MAP.waterY;
const V_BASE = 38;
const S_START = 622; // hier beginnt das Spiel (über dem Fluss, kurz vor der Fähre)
const GRAZE = 1.6; // bis zu dieser Eindringtiefe gilt ein Hindernis als gestreift
const MID = 7; // mittlere Flughöhe, um die die Kamera ruhiger schwebt
const Y_MAX = 17;
const CRUISE = 5.5; // Höhe zu Spielbeginn (wer nichts tut, bleibt hier und rumpelt über die Schiffe)

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _e = new THREE.Euler();

/** Text der Ansage je Art. */
const CUE = { over: 'DRÜBER!', under: 'DRUNTER!', slot: 'MITTENDURCH!' };
const OK_TXT = { over: 'Drüber weg!', under: 'Drunter durch!', slot: 'Mittendurch!' };

export default class Bruecken extends Round {
  static meta = META[5];

  constructor(ctx) {
    super(ctx);
    // eigene Stammdaten (Zeit, Hinweise für Finger und PC), bis meta.js sie übernimmt; rounds/index.js setzt static meta zurück
    this.meta = { ...this.meta, hint: 'Finger hoch- und runterziehen = Höhe', hintPc: 'W = steigen · S = sinken' };
  }

  async build() {
    const { ctx } = this;
    const W = ctx.world;
    W.city.focus();
    this.market = this.useMarket('altstadt');
    const city = W.city;
    const fl = (this.fl = new Flight(this, MAP.routes.r05, {
      mode: 'height', speed: V_BASE, vMin: 22, s0: S_START,
      yMin: WY + 0.35 - (this.sleigh.dims?.bottom ?? 0), yMax: Y_MAX, y0: 11, aimRate: 12, aimOmega: 3.8, dragRange: 0.42,
      ground: (x, z) => (inRhein(x, z, -6) ? WY : (city.heightAt(x, z) || 0)),
      cam: {
        back: 24, up: 6.5, ahead: 44, lookUp: 1.2, backP: 25, upP: 8, aheadP: 46, lookUpP: -2.5,
        level: 1, levelT: 1, lambda: 5.5, roll: 0.15, hook: (cp, ct, f) => this._camHook(cp, ct, f),
      },
    }));
    this.h = fl.dims.height; this.bot = fl.dims.bottom ?? 0; // Kufen-Unterkante relativ zum Ursprung
    fl.yTarget = 11; // bis zum Start schwebt er
    fl.enableHats(this.group);
    fl.guard = (f, dt) => this._guard(f, dt);

    // ── Hindernisse ──
    this.obs = [];
    this._statics = new Builder();
    this._lights = [];
    this._buildCourse();
    const course = this._statics.build('r05-hindernisse');
    this.group.add(course);
    const lights = lightPoints(this._lights, { size: 0.55, twinkle: 0.25 });
    lights.name = 'r05-lichter';
    this.group.add(lights);
    this._statics = null; this._lights = null;
    this.N = this.obs.length;
    this.lastS = this.obs[this.N - 1].sb;

    // Ideallinie (Autopilot, Bots, Splitter)
    this._buildIdeal();

    // ── Leitpfeile: je Hindernis zwei Säulen aus wandernden Winkeln links und rechts der Ideallinie ──
    this._buildArrows();

    // ── Splitter auf der Ideallinie, mitten im jeweiligen Durchflug ──
    this.frags = new ItemSet(fl, () => W.props.zimtstern(), 12, { scale: 1.5, r: 1.0, spin: 2.4 });
    for (const o of this.obs) {
      if (o.flavor === 'swarm') continue; // im Schwarm keine Splitter (Federn genügen)
      this.frags.add(o.s, 0, o.ideal - fl.track.y(o.s));
    }

    // ── Mitflieger: begleiten in Formation, fliegen die Ideallinie ──
    fl.addOthers({
      mode: 'escort',
      lanes: [[-20, 0], [21, 0], [26, 0], [-25, 0], [-18, 0], [19, 0], [-29, 0], [29, 0]],
      escortS: [34, 60, -28, -58, 88, 112, -90, 140],
      adjust: (e) => {
        if (!e.isBot) return; // echte Mitspieler fliegen ihre wirkliche Höhe
        e.toy = this._idealY(e.s) + Math.sin(fl.time * e.f2 + e.p2) * 0.8 - fl.track.y(e.s);
      },
    });

    // ── Ausgangslage: Kamera hoch über dem Bahnhof mit Blick den Rhein hinab ──
    fl.frame(0, 0);
    fl.track.point(430, 0, 62, _a);
    fl.track.point(905, 0, -22, _b);
    ctx.cam.snap(_a, _b, 52);
    this.pts = 0; this.clean = 0; this.grazes = 0; this.bumps = 0;
    this._skimT = 0; this._splT = 0; this._skimSaid = false;
    this._hintT = 0;
    this._outK = 0;
    this._auto = { rng: new RNG(5150), ob: null, err: 0 };
  }

  // ───────────────────────────── Strecke bauen ─────────────────────────────
  /** Lokales Bezugssystem eines Hindernisses (Ursprung auf dem Wasser an der Bahnstelle s, +z = Flugrichtung, +x = links). */
  _frameAt(s) {
    const F = this.fl.track.frame(s, this.fl._AF);
    const yaw = Math.atan2(F.fwd.x, F.fwd.z);
    return { x: F.pos.x, z: F.pos.z, yaw, c: Math.cos(yaw), sn: Math.sin(yaw) };
  }
  /** Weltpunkt zu lokalen Koordinaten (lx links, ly über Wasser, lz voraus). */
  _w(f, lx, ly, lz) {
    return [f.x + lx * f.c + lz * f.sn, WY + ly, f.z - lx * f.sn + lz * f.c];
  }
  _light(f, lx, ly, lz, color, size, twinkle) {
    const p = this._w(f, lx, ly, lz);
    this._lights.push({ x: p[0], y: p[1], z: p[2], color, size, twinkle });
  }
  /** Hindernis eintragen. blocks: [{ a, b (Bahnbereich), y0, y1 (gesperrte Höhe, absolut), dir: 'over' | 'under', guard }] */
  _add(name, kind, flavor, s, blocks) {
    let sa = Infinity, sb = -Infinity, lo = this.fl.yMin, hi = Y_MAX;
    const top = this.h * 0.92;
    for (const k of blocks) {
      sa = Math.min(sa, k.a); sb = Math.max(sb, k.b);
      if (k.dir === 'over') lo = Math.max(lo, k.y1 + 0.8 - this.bot);
      else hi = Math.min(hi, k.y0 - top - 0.8 - this.bot);
    }
    let ideal;
    if (kind === 'over') ideal = Math.min(lo + 1.7, Y_MAX - 0.6);
    else if (kind === 'under') ideal = Math.max(Math.min(hi - 1.6, 9.6), this.fl.yMin + 0.6);
    else ideal = (lo + hi) / 2;
    const o = { name, kind, flavor, s, sa, sb, blocks, ideal, lo, hi, done: false, cued: false, maxD: 0, bumped: false, grade: null, i: this.obs.length };
    this.obs.push(o);
    return o;
  }

  _buildCourse() {
    const fl = this.fl, tr = fl.track, b = this._statics, rr = this.rng;
    const B = MAP.bridges;
    const WHITE = 0xe8ecf2, DECK = 0x4f555e, RED = PAL.red;

    // 1) Autofähre quer im Strom, Steuerhaus auf einer Brücke über dem Deck
    {
      const s = 720 + rr.range(-3, 3), f = this._frameAt(s);
      b.push(); b.move(f.x, WY, f.z); b.rotY(f.yaw);
      b.box(26, 3.4, 10, [0x162133, 0x2e4466], { at: [0, -1.2, 0] });
      b.box(26.4, 0.35, 10.4, RED, { at: [0, 1.9, 0] });
      for (const sx of [-1, 1]) b.box(3, 0.4, 9, DECK, { at: [sx * 14.2, 1.2, 0], rot: [0, 0, -sx * 0.22] });
      b.box(4, 1.5, 2, 0x2f5fa8, { at: [7, 2.2, -2.3] }).box(4.2, 1.5, 2, 0xb3222b, { at: [-7, 2.2, 2.3] }).box(3.6, 1.4, 1.9, 0xe0a030, { at: [10, 2.2, 2.4] });
      for (const sz of [-1, 1]) b.box(1.2, 4.6, 1.2, WHITE, { at: [0, 2.2, sz * 4.2] });
      b.box(4.2, 2.2, 10, WHITE, { at: [0, 6.8, 0] });
      b.box(4.3, 0.9, 10.1, PAL.window, { at: [0, 7.5, 0], glow: 1.3 });
      b.box(4.6, 0.3, 10.4, RED, { at: [0, 9.0, 0] });
      b.pop();
      for (let x = -12; x <= 12; x += 2) for (const z of [-5.1, 5.1]) this._light(f, x, 2.6, z, PAL.warm, 0.45, 0.2);
      this._light(f, 0, 10, 0, PAL.white, 0.9, 0);
      this._add('Fähre', 'over', 'ship', s, [{ a: s - 5, b: s + 5, y0: WY - 3, y1: WY + 9.3, dir: 'over', guard: true }]);
    }
    // 2) Hohenzollernbrücke (steht in der Stadt): drunter durch
    {
      const br = B.hohenzollern;
      const a = tr.sAtZ(br.z - br.w / 2, 600), c = tr.sAtZ(br.z + br.w / 2, 600);
      this._add('Hohenzollernbrücke', 'under', 'bridge', (a + c) / 2, [{ a, b: c, y0: br.deckBottom, y1: 90, dir: 'under', guard: true }]);
    }
    // 3) Sittich-Schwarm tief über dem Wasser
    this._swarmDefs = [];
    {
      const s = 846, y0 = WY + 2.5 + rr.range(0, 0.4), y1 = WY + 12.4;
      this._swarmDefs.push({ s, y0, y1 });
      this._add('Sittich-Schwarm', 'over', 'swarm', s, [{ a: s - 6, b: s + 6, y0, y1, dir: 'over' }]);
    }
    // 4) Lichterkette zwischen zwei Booten mit hohen Masten: drunter durch
    {
      const s = 936, f = this._frameAt(s);
      const low = 12; // tiefster Punkt der unteren Kette (absolut)
      const mastTop = 27.5; // lokal
      b.push(); b.move(f.x, WY, f.z); b.rotY(f.yaw);
      for (const sx of [-1, 1]) {
        b.box(4, 2.6, 10, [0x1b2432, 0x30405a], { at: [sx * 17, -1.1, 0] });
        b.box(3, 1.6, 3.4, WHITE, { at: [sx * 17, 1.5, -2] });
        b.rod([sx * 17, 1.5, 1.2], [sx * 17, mastTop, 1.2], 0.22, 6, PAL.steelDark);
      }
      b.pop();
      const A = this._w(f, 17, mastTop, 1.2), C = this._w(f, -17, mastTop, 1.2);
      const cols = [PAL.redBright, PAL.goldBright, PAL.lampGreen, PAL.lampBlue, PAL.warmWhite];
      const strands = [[mastTop - (low - WY), 30], [7.5, 26], [0.8, 22]];
      for (let k = 0; k < strands.length; k++) {
        const pts = chainPoints(A, C, strands[k][1], strands[k][0]);
        pts.forEach((p, i) => { p.color = cols[(i + k) % cols.length]; p.size = 1.25; p.twinkle = 0.45; p.intensity = 1.6; });
        this._lights.push(...pts);
      }
      for (const sx of [-1, 1]) this._light(f, sx * 17, mastTop + 0.5, 1.2, PAL.lampRed, 1.1, 0);
      this._add('Lichterkette', 'under', 'chain', s, [{ a: s - 1.5, b: s + 1.5, y0: low, y1: 90, dir: 'under' }]);
    }
    // 5) Fontäne mitten im Strom
    {
      const s = 1011, f = this._frameAt(s);
      const top = 14.6; // lokal (mit Krone)
      b.push(); b.move(f.x, WY, f.z); b.rotY(f.yaw);
      b.cyl(3.4, 3.8, 1.2, 12, 0x2c343c, { at: [0, -0.7, 0] });
      b.cyl(0.5, 1.25, 13.2, 10, 0xcfe8ff, { at: [0, 0.5, 0], glow: 1.15 });
      b.sphere(1.25, 0xe6f2ff, { at: [0, 13.6, 0], glow: 1.0, seg: 10 });
      b.torus(2.6, 0.35, 0xdfeeff, { at: [0, 0.7, 0], glow: 0.9 });
      b.pop();
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; this._light(f, Math.cos(a) * 3, 0.8, Math.sin(a) * 3, k % 2 ? PAL.lampBlue : PAL.cool, 1.2, 0.1); }
      this.fountainTop = new THREE.Vector3(...this._w(f, 0, 14.2, 0));
      this._add('Fontäne', 'over', 'fountain', s, [{ a: s - 2.5, b: s + 2.5, y0: WY - 3, y1: WY + top, dir: 'over' }]);
    }
    // 6) Flusskreuzfahrer längs auf der Bahn
    {
      const s = 1098, f = this._frameAt(s), L = 64;
      b.push(); b.move(f.x, WY, f.z); b.rotY(f.yaw);
      b.box(11, 4.4, 58, [0x141c33, 0x293a63], { at: [0, -1.9, -2] });
      b.box(8, 4.4, 4, [0x141c33, 0x293a63], { at: [0, -1.9, 29] });
      b.box(4.4, 4.4, 2.4, [0x141c33, 0x293a63], { at: [0, -1.9, 32] });
      b.box(11.2, 0.3, 60, RED, { at: [0, 1.6, -1] });
      b.box(10, 2.6, 52, WHITE, { at: [0, 2.5, -3] });
      b.box(10.1, 0.9, 50, PAL.window, { at: [0, 3.3, -3], glow: 1.2 });
      b.box(9, 2.4, 40, WHITE, { at: [0, 5.1, -5] });
      b.box(9.1, 0.8, 38, PAL.window, { at: [0, 5.9, -5], glow: 1.1 });
      b.box(8, 1.9, 6, WHITE, { at: [0, 7.5, 13] });
      b.box(8.1, 0.7, 6.1, PAL.windowCool, { at: [0, 8.2, 13], glow: 1.3 });
      b.box(2.2, 1.9, 3, 0x293a63, { at: [0, 7.5, -16] });
      b.pop();
      for (let z = -26; z <= 18; z += 2.2) for (const x of [-4.6, 4.6]) this._light(f, x, 7.8, z, PAL.warmWhite, 0.5, 0.15);
      this._light(f, 0, 9.8, 13, PAL.white, 0.9, 0);
      this._add('Flusskreuzfahrer', 'over', 'ship', s, [{ a: s - L / 2, b: s + L / 2 - 2, y0: WY - 3, y1: WY + 9.5, dir: 'over', guard: true }]);
    }
    // 7) zweiter Schwarm, etwas höher
    {
      const s = 1200, y0 = WY + 4 + rr.range(0, 0.4), y1 = WY + 14.2;
      this._swarmDefs.push({ s, y0, y1 });
      this._add('Sittich-Schwarm', 'over', 'swarm', s, [{ a: s - 6, b: s + 6, y0, y1, dir: 'over' }]);
    }
    // 8) Ausflugsboot quer
    {
      const s = 1276, f = this._frameAt(s);
      b.push(); b.move(f.x, WY, f.z); b.rotY(f.yaw);
      b.box(30, 3.8, 8, [0x14261d, 0x2b4d3c], { at: [0, -1.6, 0] });
      b.box(30.3, 0.3, 8.3, PAL.goldDark, { at: [0, 1.9, 0] });
      b.box(24, 2.6, 7, WHITE, { at: [0, 2.2, 0] });
      b.box(24.1, 0.9, 7.1, PAL.window, { at: [0, 3.0, 0], glow: 1.2 });
      b.box(5, 2.4, 6, WHITE, { at: [5, 4.8, 0] });
      b.box(5.1, 0.8, 6.1, PAL.window, { at: [5, 5.7, 0], glow: 1.3 });
      b.box(16, 0.3, 7.4, PAL.green, { at: [-4, 7.2, 0] });
      for (const sx of [-11, 3]) for (const sz of [-3.4, 3.4]) b.box(0.25, 2.4, 0.25, WHITE, { at: [sx, 4.8, sz] });
      b.rod([-12, 7.5, 0], [-12, 9.4, 0], 0.08, 4, WHITE);
      b.box(1.4, 0.9, 0.05, RED, { at: [-11.3, 8.4, 0] });
      b.pop();
      for (let x = -14; x <= 14; x += 2) for (const z of [-4.1, 4.1]) this._light(f, x, 2.4, z, PAL.warm, 0.45, 0.2);
      for (let x = -11; x <= 3; x += 1.75) this._light(f, x, 7.6, 0, k(x), 0.55, 0.4);
      this._add('Ausflugsboot', 'over', 'ship', s, [{ a: s - 4, b: s + 4, y0: WY - 3, y1: WY + 9.5, dir: 'over', guard: true }]);
    }
    // 9) Deutzer Brücke mit Schleppkahn darunter: mittendurch
    {
      const br = B.deutzer;
      const a = tr.sAtZ(br.z - br.w / 2, 1200), c = tr.sAtZ(br.z + br.w / 2, 1200), s = (a + c) / 2;
      const f = this._frameAt(s), L = 70;
      b.push(); b.move(f.x, WY, f.z); b.rotY(f.yaw);
      b.box(10, 4, L, [0x121519, 0x2a2e35], { at: [0, -1.5, 0] });
      b.box(10.2, 0.3, L, PAL.goldDark, { at: [0, 2.3, 0] });
      for (let k = 0; k < 4; k++) b.pyramid(8.4, 5, 13, k % 2 ? 0x6b5f52 : 0x5a4f45, { at: [0, 2.5, -27 + k * 14.5] });
      b.box(7, 3.8, 6, WHITE, { at: [0, 2.5, 31] });
      b.box(5, 2.6, 4, WHITE, { at: [0, 6.3, 31] });
      b.box(5.1, 0.9, 4.1, PAL.window, { at: [0, 7.2, 31], glow: 1.3 });
      b.pop();
      for (let z = -33; z <= 33; z += 3) for (const x of [-5.1, 5.1]) this._light(f, x, 2.8, z, PAL.warm, 0.4, 0.15);
      this._light(f, 0, 9.4, 31, PAL.lampGreen, 0.9, 0);
      this._add('Deutzer Brücke', 'slot', 'bridge', s, [
        { a: s - L / 2, b: s + L / 2, y0: WY - 3, y1: WY + 7.5, dir: 'over', guard: true },
        { a: s + 28, b: s + 34, y0: WY - 3, y1: WY + 9.0, dir: 'over', guard: true },
        { a, b: c, y0: br.deckBottom, y1: 90, dir: 'under', guard: true },
      ]);
    }
    // 10) Partyschiff zum Schluss: Zeltdach mit bunten Lichtern und Spiegelkugel
    {
      const s = 1433, f = this._frameAt(s), L = 34;
      b.push(); b.move(f.x, WY, f.z); b.rotY(f.yaw);
      b.box(9, 4, 32, [0x251232, 0x55287a], { at: [0, -1.6, 0] });
      b.box(6, 4, 3, [0x251232, 0x55287a], { at: [0, -1.6, 17] });
      b.box(8.6, 0.3, 31, DECK, { at: [0, 2.4, 0] });
      for (const sx of [-4, 4]) for (let z = -14; z <= 14; z += 7) b.box(0.3, 6.6, 0.3, WHITE, { at: [sx, 2.7, z] });
      b.prism(9.4, 2.2, 31, [PAL.redDark, PAL.red], { at: [0, 9.1, 0] });
      b.box(3, 1.4, 2, 0x22262e, { at: [0, 2.7, -10] });
      b.sphere(0.8, 0xdfe6ff, { at: [0, 8.0, 0], glow: 1.6, seg: 8 });
      b.pop();
      const cols = PAL.players;
      for (let z = -15; z <= 15; z += 1.5) for (const sx of [-4.7, 4.7]) this._light(f, sx, 9.1, z, cols[((z + 15) / 1.5 + (sx > 0 ? 3 : 0)) % cols.length | 0], 0.7, 0.8);
      for (let z = -15; z <= 15; z += 2.5) this._light(f, 0, 11.3, z, cols[(z * 3 + 45) % cols.length | 0], 0.8, 0.9);
      this.partyPos = new THREE.Vector3(...this._w(f, 0, 6, 0));
      this._add('Partyschiff', 'over', 'ship', s, [{ a: s - L / 2, b: s + L / 2 + 2, y0: WY - 3, y1: WY + 11.3, dir: 'over', guard: true }]);
    }

    function k(x) { return [PAL.redBright, PAL.goldBright, PAL.lampGreen, PAL.lampBlue][Math.abs(Math.round(x * 4)) % 4]; }

    // Sittich-Schwärme: Instanzen eines Sittichs (eine Handvoll Zeichenaufrufe für alle Vögel)
    this._buildSwarms();
  }

  _buildSwarms() {
    const W = this.ctx.world, fl = this.fl;
    const PER = 22, n = PER * this._swarmDefs.length;
    let proto = null;
    try { proto = propGroup(W.props.parakeet()); } catch { proto = null; }
    this.birds = proto ? instanced(proto, n) : null;
    if (this.birds) this.group.add(this.birds.group);
    const rr = this.rng;
    this.sw = this._swarmDefs.map((d, k) => {
      const F = fl.track.frame(d.s, fl._AF);
      const sw = {
        ...d, k, base: F.pos.clone().setY(0), fwd: F.fwd.clone().setY(0).normalize(), left: F.right.clone().multiplyScalar(-1).setY(0).normalize(),
        scatter: -1, from: new THREE.Vector3(), vis: true, lead: null,
        b: [],
      };
      for (let i = 0; i < PER; i++) {
        sw.b.push({
          ds: rr.range(-4.5, 4.5), ox: rr.range(-9, 9), y: rr.range(d.y0 + 1.2, d.y1 - 1.2),
          r: rr.range(1.2, 3.2), w: rr.range(0.9, 1.6) * (rr.chance(0.5) ? 1 : -1), ph: rr.range(0, 6.28),
          vx: 0, vy: 0, vz: 0, x: 0, yy: 0, z: 0,
        });
      }
      // ein echter Sittich (flatternd) vorne an der Spitze
      try {
        const p = W.props.parakeet();
        const g = propGroup(p);
        g.scale.multiplyScalar(2.4);
        this.group.add(g);
        sw.lead = { p, g };
      } catch { sw.lead = null; }
      return sw;
    });
  }

  _buildArrows() {
    const b = new Builder();
    b.beam([-1.6, 0, 0], [0, 1.35, 0], 0.5, PAL.goldBright, { glow: 2.2 });
    b.beam([0, 1.35, 0], [1.6, 0, 0], 0.5, PAL.goldBright, { glow: 2.2 });
    this.arrows = instanced(b.build('pfeil'), this.obs.length * 6);
    if (!this.arrows) return;
    this.group.add(this.arrows.group);
    for (const o of this.obs) {
      const f = this._frameAt(o.sa - 14);
      o.arrowS = o.sa - 14;
      o.arrowPos = new THREE.Vector3(f.x, 0, f.z);
      o.arrowLeft = new THREE.Vector3(f.c, 0, -f.sn);
      o.qUp = new THREE.Quaternion().setFromEuler(_e.set(0, f.yaw, 0, 'YXZ'));
      o.qDown = new THREE.Quaternion().setFromEuler(_e.set(0, f.yaw, Math.PI, 'YXZ'));
      o.arrowVis = true;
    }
  }

  /** Ideallinie: Höhe je Hindernis über den ganzen Durchflug (samt Schlittenlänge), dazwischen weich überblendet. */
  _buildIdeal() {
    const d = this.fl.dims;
    const pts = (this._ideal = []);
    pts.push([S_START - 200, 11], [S_START, 11]);
    for (const o of this.obs) pts.push([o.sa - d.front * 0.85 - 1, o.ideal], [o.sb - d.back + 1, o.ideal]);
    pts.push([this.fl.track.length + 400, this.obs[this.N - 1].ideal]);
  }
  _idealY(s) {
    const P = this._ideal;
    if (s <= P[0][0]) return P[0][1];
    for (let i = 1; i < P.length; i++) {
      if (s <= P[i][0]) {
        const a = P[i - 1], b = P[i];
        return lerp(a[1], b[1], smoothstep(a[0], b[0], s));
      }
    }
    return P[P.length - 1][1];
  }

  // ───────────────────────────── Ablauf ─────────────────────────────
  intro() {
    const { ctx } = this;
    this.fl.chasePose(_a, _b);
    ctx.cam.move({ pos: _a.clone(), target: _b.clone(), fov: this.fl.cam.fov, dur: 2.6 });
    // im Auftakt auf Reiseflughöhe hinuntergleiten: dort passt der Schlitten unter Brücken, aber über kein Schiff
    this.fl.yTarget = CRUISE; this.fl.yLambda = 1.4;
    return 2.7;
  }

  start() {
    const { ctx } = this;
    const fl = this.fl;
    fl.yTarget = null;
    fl.vy = 0;
    fl.yAim = fl.y;
    fl.go(V_BASE * 0.8);
    fl.snow(1, 8);
    ctx.ui.hud.objective(`Sauber 0/${this.N}`);
    ctx.ui.hint(hintText(this));
    this._hintT = 5;
  }

  update(dt) {
    const { ctx } = this;
    const fl = this.fl;
    if (this._hintT > 0) { this._hintT -= dt; if (this._hintT <= 0) ctx.ui.hint(null); }
    const d = fl.dims;
    const front = fl.s + d.front * 0.8, back = fl.s + d.back;
    // Ansage für das nächste Hindernis (erst wenn der Schlitten das vorige erreicht hat)
    for (const o of this.obs) {
      if (o.cued) continue;
      const prev = this.obs[o.i - 1];
      if (o.sa - front < fl.v * 1.45 && (!prev || front > prev.sa)) {
        o.cued = true;
        ctx.ui.cue(CUE[o.kind], o.kind === 'slot' ? 'gold' : 'info', 950);
        ctx.audio.play('tick', { vol: 0.6, pitch: o.kind === 'under' ? 0.8 : o.kind === 'over' ? 1.25 : 1 });
      }
      break;
    }
    // Wertung: ein Hindernis ist erledigt, wenn der Schlitten ganz hindurch ist
    for (const o of this.obs) {
      if (o.done || back <= o.sb) continue;
      o.done = true;
      this._grade(o);
    }
    // Splitter
    this.frags.touch((i) => {
      this.frags.take(i);
      const got = ctx.boost.addFrag();
      ctx.audio.play('star', { pitch: 1.1 + Math.random() * 0.2 });
      ctx.ui.popup(got ? 'Boost +1' : '+Splitter', fl.center, got ? 'bonus' : 'good');
      ctx.fx.stars(fl.center, 10);
    }, 0.4, 0.2);
    // Ziel: hinter dem Partyschiff
    if (this.obs[this.N - 1].done && !this.finished) this._end();
  }

  /** Eindringtiefe in die Sperrbereiche messen und feste Hindernisse durchsetzen (läuft in fl.frame nach der Höhenrechnung). */
  _guard(fl, dt) {
    if (this.phase !== 'play' || this.finished) return;
    const d = fl.dims, h = this.h * 0.92;
    const front = fl.s + d.front * 0.8, back = fl.s + d.back;
    for (const o of this.obs) {
      if (o.done || o.sa > front + 8) continue;
      if (o.sb < back) continue;
      for (const k of o.blocks) {
        // feste Teile schon kurz vorher abfangen (sonst sticht das Gespann hinein)
        const inS = k.a <= front && k.b >= back;
        const near = k.guard && k.a <= front + 6 && k.b >= back;
        if (!inS && !near) continue;
        const y0 = fl.y + this.bot + 0.2, y1 = fl.y + this.bot + h;
        if (y1 <= k.y0 || y0 >= k.y1) continue;
        const depth = k.dir === 'over' ? k.y1 - y0 : y1 - k.y0;
        if (depth > o.maxD) o.maxD = depth;
        if (depth > GRAZE && !o.bumped) this._bump(o);
        if (k.guard && depth > 0.9) {
          if (k.dir === 'over') { fl.y = Math.max(fl.y, lerp(fl.y, k.y1 - 0.7 - this.bot, 1 - Math.exp(-24 * dt))); if (fl.vy < 7) fl.vy = 7; }
          else { fl.y = Math.min(fl.y, lerp(fl.y, k.y0 - h + 0.7 - this.bot, 1 - Math.exp(-24 * dt))); if (fl.vy > 0) fl.vy = 0; }
        }
      }
    }
  }

  _bump(o) {
    const { ctx } = this;
    const fl = this.fl;
    o.bumped = true;
    const at = _p.copy(fl.center);
    if (o.flavor === 'swarm') {
      fl.bump(0.55, at);
      ctx.audio.play('squawk', { vol: 1 });
      ctx.fx.burst(at, { count: 30, colors: [0x52d64a, 0x2f9a3c, 0x9be07a], speed: 8, up: 3, life: 1.1, size: 0.5, gravity: -5, drag: 1.4, solid: true });
      ctx.ui.popup('Federn!', at, 'bad');
      this._scatter(this.sw.find((w) => Math.abs(w.s - o.s) < 1), 1);
    } else if (o.flavor === 'fountain') {
      fl.bump(0.5, at);
      ctx.audio.play('splash', { vol: 1 });
      ctx.fx.splash(at, 40);
      ctx.ui.popup('Nass!', at, 'bad');
    } else if (o.flavor === 'chain') {
      fl.bump(0.6, at);
      ctx.fx.burst(at, { count: 36, colors: [PAL.redBright, PAL.goldBright, PAL.lampGreen, PAL.lampBlue], speed: 9, up: 2, life: 0.9, size: 0.55, gravity: -9, drag: 1 });
      ctx.audio.play('pop');
      ctx.ui.popup('Verheddert!', at, 'bad');
    } else if (o.flavor === 'bridge' && fl.y + this.h * 0.6 > (o.blocks[o.blocks.length - 1].y0)) {
      fl.bump(1, at);
      ctx.audio.play('thud');
      ctx.ui.popup('Autsch!', at, 'bad');
    } else {
      fl.bump(1, at);
      ctx.audio.play('splash', { vol: 0.7 });
      ctx.fx.splash(at, 24);
      ctx.ui.popup('Rumms!', at, 'bad');
    }
  }

  _grade(o) {
    const { ctx } = this;
    const fl = this.fl;
    let grade = 'clean';
    if (o.maxD > GRAZE || o.bumped) grade = 'bump';
    else if (o.maxD > 0.05) grade = 'graze';
    o.grade = grade;
    if (grade === 'clean') {
      this.pts += 1; this.clean++;
      ctx.audio.play('good', { vol: 0.8, pitch: 1 + this.clean * 0.03 });
      ctx.ui.popup(OK_TXT[o.kind], fl.center, 'good');
      fl.cheer(1);
      if (o.flavor === 'bridge') { ctx.audio.play('whoosh', { vol: 0.9, pitch: 0.7 }); ctx.cam.punch(4); }
      if (o.name === 'Partyschiff') { ctx.fx.confetti(this.partyPos, 70); ctx.audio.play('cheer'); }
    } else if (grade === 'graze') {
      this.pts += 0.5; this.grazes++;
      ctx.audio.play('creak', { vol: 0.8 });
      ctx.fx.burst(fl.center, { count: 14, colors: [PAL.goldBright, PAL.warmDeep], speed: 7, up: 2, life: 0.5, size: 0.45, gravity: -10 });
      ctx.ui.popup('Knapp!', fl.center, 'info');
      fl.scare(0.8);
    } else this.bumps++;
    // Schwarm fliegt auf, sobald der Schlitten durch ist
    if (o.flavor === 'swarm') this._scatter(this.sw.find((w) => Math.abs(w.s - o.s) < 1), grade === 'bump' ? 1 : 0.6);
    this.score = this._points();
    ctx.ui.hud.objective(`Sauber ${this.clean}/${this.N}`);
  }

  _points() { return clamp(Math.round((100 * this.pts) / this.N - 2 * this.bumps), 0, 100); }

  _end() {
    const { ctx } = this;
    const sc = this._points();
    const c = this.clean;
    let comment;
    if (c === this.N) comment = 'Alles sauber! Kapitäne und Brückenwärter applaudieren.';
    else if (c >= 7) comment = `${c} von ${this.N} sauber. Der Rhein ist beeindruckt.`;
    else if (c >= 4) comment = `${c} von ${this.N} sauber. Ein paar Schiffe tragen jetzt Kufenspuren.`;
    else comment = `${c} von ${this.N} sauber. Die Wasserschutzpolizei hätte da ein paar Fragen.`;
    ctx.audio.play('perfect', { vol: c >= 7 ? 1 : 0.5 });
    this.finish(sc, { comment, clean: c, grazes: this.grazes, bumps: this.bumps });
  }

  timeUp() {
    // nicht durchgekommen: nur was geschafft ist, zählt
    this.finish(this._points(), { comment: 'Die Altstadt wartet noch. Der Rhein war heute länger als sonst.', clean: this.clean, grazes: this.grazes, bumps: this.bumps });
  }

  // ───────────────────────────── jede Frame ─────────────────────────────
  frame(dt, time) {
    const { ctx } = this;
    const fl = this.fl;
    fl.frame(dt, time);
    this.frags.update(dt, time);
    this._arrowFrame(time);
    this._swarmFrame(dt, time);
    // Wasserski: Gischt an den Kufen, wenn er auf dem Wasser gleitet
    if (fl.running && fl.y <= fl.yMin + 0.25 && fl.yTarget == null) {
      this._splT -= dt;
      if (this._splT <= 0) {
        this._splT = 0.05;
        const F = fl.F;
        for (const sx of [-1, 1]) {
          _a.copy(fl.pos).addScaledVector(F.right, sx * fl.dims.width * 0.4).addScaledVector(fl.dir, fl.dims.back + 1.5);
          ctx.fx.burst(_a, { count: 3, colors: [0xdfeaff, 0x9fc0ff, 0xffffff], speed: 3, up: 4, life: 0.6, size: 0.45, gravity: -14, drag: 0.5, solid: true });
        }
      }
      this._skimT -= dt;
      if (this._skimT <= 0) { this._skimT = 0.9; ctx.audio.play('splash', { vol: 0.35, pitch: 1.2 }); }
      if (!this._skimSaid && this.phase === 'play') { this._skimSaid = true; ctx.ui.popup('Wasserski!', fl.center, 'info'); }
    }
    // Fontäne sprüht
    if (this.fountainTop && Math.abs(this.fountainTop.z - fl.pos.z) < 320) {
      this._fT = (this._fT || 0) - dt;
      if (this._fT <= 0) {
        this._fT = 0.07;
        ctx.fx.burst(this.fountainTop, { count: 3, colors: [0xe6f2ff, 0x9fc0ff], speed: 3.5, up: 2.5, life: 1.1, size: 0.7, gravity: -9, drag: 0.3, solid: true });
      }
    }
    if (this.phase === 'outro') this._outroFrame(dt);
  }

  _arrowFrame(time) {
    const A = this.arrows;
    if (!A) return;
    const fl = this.fl;
    let idx = 0;
    for (const o of this.obs) {
      const d = o.arrowS - fl.s;
      const on = !o.done && d > 4 && d < 300 && this.phase !== 'outro';
      if (!on) {
        if (o.arrowVis) { _m.makeScale(0, 0, 0); for (let j = 0; j < 6; j++) A.set(idx + j, _m); o.arrowVis = false; }
        idx += 6;
        continue;
      }
      o.arrowVis = true;
      const fade = smoothstep(300, 230, d) * smoothstep(4, 16, d);
      const y = o.ideal + fl.cy;
      for (let side = 0; side < 2; side++) {
        const sx = side ? -6.5 : 6.5;
        for (let j = 0; j < 3; j++) {
          const u = (time * 1.3 + j / 3) % 1;
          let dirUp = o.kind === 'over';
          let yy;
          if (o.kind === 'slot') { dirUp = j !== 1; yy = y + (dirUp ? -2.6 + u * 1.6 : 2.6 - u * 1.6); } else yy = y + (dirUp ? -1.8 + u * 2.6 : 1.8 - u * 2.6);
          _p.copy(o.arrowPos).addScaledVector(o.arrowLeft, sx);
          _p.y = yy;
          const sc = Math.sin(u * Math.PI) * fade * 1.15;
          _s.set(sc, sc, sc);
          _m.compose(_p, dirUp ? o.qUp : o.qDown, _s);
          A.set(idx + side * 3 + j, _m);
        }
      }
      idx += 6;
    }
    A.commit();
  }

  /** Schwarm aufscheuchen (k = Heftigkeit 0..1). */
  _scatter(sw, k) {
    if (!sw || sw.scatter >= 0) return;
    sw.scatter = 0;
    sw.from.copy(this.fl.center);
    this.ctx.audio.play('squawk', { vol: 0.5 + k * 0.5, pitch: 1.1 });
    const R = Math.random;
    for (const b of sw.b) {
      // Fluchtrichtung: weg vom Schlitten, nach oben und zur Seite
      const sp = (7 + R() * 8) * (0.6 + k * 0.6);
      _a.set(b.x - sw.from.x, b.yy - sw.from.y + 3, b.z - sw.from.z).normalize();
      b.vx = _a.x * sp; b.vy = Math.abs(_a.y) * sp + 4 + R() * 3; b.vz = _a.z * sp;
    }
  }

  _swarmFrame(dt, time) {
    const fl = this.fl, A = this.birds, cam = this.ctx.camera.position;
    let idx = 0;
    for (const sw of this.sw) {
      const d = sw.s - fl.s;
      const on = d > -60 && d < 330;
      if (sw.lead) {
        sw.lead.g.visible = on && sw.scatter < 2.5;
        if (sw.lead.g.visible) {
          const g = sw.lead.g;
          if (sw.scatter < 0) {
            g.position.copy(sw.base).addScaledVector(sw.fwd, -6 + Math.sin(time * 0.8) * 1.5).addScaledVector(sw.left, Math.sin(time * 1.1) * 3);
            g.position.y = sw.y1 - 0.8 + Math.sin(time * 2.2) * 0.4;
            g.rotation.set(0, Math.atan2(-sw.fwd.x, -sw.fwd.z) + Math.sin(time * 1.1) * 0.4, 0);
          } else {
            g.position.y += dt * 9; g.position.addScaledVector(sw.fwd, dt * 10);
            g.rotation.set(-0.4, Math.atan2(sw.fwd.x, sw.fwd.z), 0);
          }
          try { sw.lead.p.update?.(dt, time); } catch { /* egal */ }
        }
      }
      if (!A) continue;
      if (!on || sw.scatter > 3) {
        if (sw.vis) { _m.makeScale(0, 0, 0); for (let i = 0; i < sw.b.length; i++) A.set(idx + i, _m); sw.vis = false; }
        idx += sw.b.length;
        continue;
      }
      sw.vis = true;
      if (sw.scatter >= 0) sw.scatter += dt;
      for (let i = 0; i < sw.b.length; i++) {
        const b = sw.b[i];
        let yaw, pitch = 0;
        if (sw.scatter < 0) {
          const a = b.ph + time * b.w;
          const ca = Math.cos(a), sa = Math.sin(a);
          _p.copy(sw.base).addScaledVector(sw.fwd, b.ds + ca * b.r).addScaledVector(sw.left, b.ox + sa * b.r);
          _p.y = b.y + Math.sin(time * 2.3 + b.ph) * 0.5;
          // Flugrichtung = Tangente der Kreisbahn
          _a.copy(sw.fwd).multiplyScalar(-sa * b.w).addScaledVector(sw.left, ca * b.w);
          yaw = Math.atan2(_a.x, _a.z);
          b.x = _p.x; b.yy = _p.y; b.z = _p.z;
        } else {
          b.vy += dt * 3;
          b.x += b.vx * dt; b.yy += b.vy * dt; b.z += b.vz * dt;
          _p.set(b.x, b.yy, b.z);
          yaw = Math.atan2(b.vx, b.vz);
          pitch = -0.5;
        }
        const flap = Math.sin(time * 17 + b.ph * 3) * 0.45;
        _q.setFromEuler(_e.set(pitch, yaw, flap, 'YXZ'));
        // dicht vor der Linse schrumpfen (sonst füllt ein Sittich das halbe Bild)
        const dc = _p.distanceTo(cam);
        const sc = 2.3 * (sw.scatter > 2 ? clamp(3 - sw.scatter) : 1) * smoothstep(5, 16, dc);
        _s.set(sc, sc, sc);
        _m.compose(_p, _q, _s);
        A.set(idx + i, _m);
      }
      idx += sw.b.length;
    }
    if (A) A.commit();
  }

  /**
   * Kamera: flach hinter dem Schlitten, senkrecht etwas ruhiger als er, seitlich versetzt (Blick an ihm vorbei auf die Strecke),
   * Blickpunkt leicht zur Ideallinie voraus geneigt. Unter Fahrbahn und Lichterkette bleibt sie darunter, solange sie selbst oder
   * der Schlitten dort ist (schon 30 m vorher, weich eingeblendet); über Schiffen bleibt sie darüber.
   */
  _camHook(cp, ct, fl) {
    const sy = fl.pos.y;
    const k = 1 - this._outK;
    const portrait = this.ctx.engine.size.portrait;
    cp.y += (MID - sy) * 0.25 * k;
    ct.y = lerp(ct.y, this._idealY(fl.s + 44) + fl.cy, 0.3 * k);
    // seitlicher Versatz: Kamera links, Blick geradeaus auf die Bahn
    const side = (portrait ? 4 : 5) * k, F = fl.F;
    cp.x -= F.right.x * side; cp.z -= F.right.z * side;
    ct.x += F.right.x * side * 0.15; ct.z += F.right.z * side * 0.15;
    if (k <= 0) return;
    const cs = fl.camS;
    for (const o of this.obs) {
      if (o.sb < cs - 60 || o.sa > cs + 60) continue;
      for (const b of o.blocks) {
        if (b.dir === 'under') {
          const d = Math.max(b.a - 30 - cs, cs - b.b - 4, 0);
          const w = (1 - clamp(d / 25)) * k;
          const c = b.y0 - 1.6;
          if (w > 0 && cp.y > c) cp.y = lerp(cp.y, c, w);
          if (w > 0 && ct.y > c - 1) ct.y = lerp(ct.y, c - 1, w);
        } else if (b.guard) {
          const d = Math.max(b.a - 3 - cs, cs - b.b - 3, 0);
          const w = (1 - clamp(d / 12)) * k;
          const f = b.y1 + 2.2;
          if (w > 0 && cp.y < f) cp.y = lerp(cp.y, f, w);
        }
      }
    }
  }

  outro(score) {
    const fl = this.fl;
    // Endspurt zur Altstadt: die Rentiere legen los, über den Uferhäusern wird abgebremst
    fl.yTarget = 36; fl.yLambda = 0.9;
    fl.vBase = 84;
    if (!fl.running) fl.go(30);
    fl.boost(2.2, 20);
    this._cam0 = { ...fl.cam };
    if (fl.others) fl.others.camNear = 45; // Begleiter hinter dem Schlitten nicht vor die Linse
    this._mkS = fl.track.closest(this.market.center?.x ?? MAP.markets.altstadt.x, this.market.center?.z ?? MAP.markets.altstadt.z, 1500).s;
    this._out = 0;
    this._shot = false;
    return 5.5;
  }

  _outroFrame(dt) {
    const { ctx } = this;
    const fl = this.fl;
    this._out += dt;
    // Kamera steigt hinter dem Schlitten auf und blickt mit ihm hinunter auf den Markt in der Altstadt
    const k = smoothstep(0.3, 2.4, this._out);
    this._outK = k;
    const near = smoothstep(this._mkS - 190, this._mkS - 70, fl.s);
    const c = fl.cam, c0 = this._cam0;
    c.back = lerp(c0.back, 26, k); c.up = lerp(c0.up, 16, k) + near * 8; c.ahead = lerp(c0.ahead, 80, k); c.lookUp = lerp(c0.lookUp, -20, k) - near * 8;
    c.backP = lerp(c0.backP, 34, k); c.upP = lerp(c0.upP, 20, k) + near * 8; c.aheadP = lerp(c0.aheadP, 74, k); c.lookUpP = lerp(c0.lookUpP, -16, k) - near * 8;
    c.lambda = 6;
    if (near > 0) { fl.vBase = lerp(84, 16, near); fl.yTarget = lerp(36, 30, near); }
    if (!this._shot && this._out > 1.0) { this._shot = true; ctx.audio.play('hoho'); }
  }

  autoplay(dt) {
    const fl = this.fl, A = this._auto;
    fl.auto = true;
    let ob = null;
    for (const o of this.obs) if (!o.done) { ob = o; break; }
    if (ob && A.ob !== ob) {
      A.ob = ob;
      // meist sauber, gelegentlich knapp, selten daneben
      const r = A.rng.next();
      const bad = ob.kind === 'over' ? -1 : ob.kind === 'under' ? 1 : A.rng.chance(0.5) ? 1 : -1;
      A.err = r < 0.62 ? A.rng.range(-0.5, 0.5) : r < 0.9 ? bad * A.rng.range(2.6, 3.4) : bad * A.rng.range(4.5, 5.5);
    }
    // Zielhöhe etwas voraus setzen (die Höhe folgt mit gut einer halben Sekunde Verzug)
    fl.yAim = clamp(this._idealY(fl.s + fl.v * 0.55) + (ob ? A.err : 0), fl.yMin, fl.yMax);
  }

  cleanup() {
    this.fl.stop();
    if (this.fl.others) this.fl.others.dispose();
  }
}
