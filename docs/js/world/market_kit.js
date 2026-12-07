// Gemeinsamer Bausatz der vier Märkte (Partei „welt“): Buden, Schilder, Tannen, Laternen, Feuertonnen, Stehtische,
// Lichterketten, Lichtflecken, Besucher und ein Dimmer, der alles Leuchtende stufenlos regelt.
//
// Aufbau eines Marktes mit diesem Bausatz:
//   const k = new MarketKit('dom', ctx, opts);
//   k.stall(x, z, yaw, {...}); k.fir(...); k.lantern(...); ...   alles Feste landet in EINEM Mesh (k.b)
//   return k.finish({ anchors, crowdSpots, extra });               → Markt-Objekt mit setLights, update, dispose
// Zeichenaufrufe je Markt: Grundmesh 1, Schilder 1, Lichtpunkte 1, Lichtflecken 1, Feuer 1, dazu was der Markt selbst anlegt.
import * as THREE from 'three';
import { lightPoints, canvasTex, disposeTree } from '../core/build.js';
import { RNG, hashStr, clamp } from '../core/util.js';
import { MAP } from './map.js';
import { EBuilder, bake, cityMaterial, PoolSet, UNIT } from './city_kit.js';

export const C = {
  roofRed: 0xa8261f, roofGreen: 0x2c6a3f, roofBlue: 0x2b4f86, snow: 0xeef3fa,
  wood: 0x6b4a32, woodLight: 0x8a6440, woodDark: 0x3e2a1d, fir: 0x173f2c, firLight: 0x2a6a46,
  warm: 0xffc678, warmWhite: 0xffe4b0, gold: 0xffcf6a, iron: 0x24272e, stone: 0x8d877c,
};
const LIGHT_COLS = [0xffe0a0, 0xffd27a, 0xff6a4a, 0xffe0a0, 0x8fd06a, 0xffe0a0, 0x7ab0ff];
const GOODS = [0xd8463a, 0xe2b04a, 0x4f9a5a, 0xc8803a, 0xe9e2d0, 0x9a4a8a, 0x5a8ac8, 0xb8603f];

/** Weltpunkt aus lokalen Koordinaten (lx, ly, lz) eines Objekts bei (x, z) mit Drehung yaw (rotation.y). */
export function toW(x, z, yaw, lx, ly, lz, out = []) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out[0] = x + lx * c + lz * s; out[1] = ly; out[2] = z - lx * s + lz * c;
  return out;
}

export class MarketKit {
  constructor(id, ctx, opts = {}) {
    this.id = id;
    this.ctx = ctx;
    this.opts = opts;
    this.m = MAP.markets[id];
    this.t0 = performance.now();
    this.group = new THREE.Group();
    this.group.name = 'market:' + id;
    this.center = new THREE.Vector3(this.m.x, 0, this.m.z);
    this.b = new EBuilder();
    this.rng = new RNG(hashStr('markt:' + id));
    this.level = { value: 1 };
    this.lights = [];     // dimmbar
    this.fire = [];       // Feuer bleibt an, auch wenn der Strom ausfällt
    this.pools = new PoolSet();
    this.signs = [];
    this.updaters = [];
    this.lightHooks = [];
  }

  // ───────── Kleinteile ─────────
  light(x, y, z, color = C.warmWhite, size = 0.42, twinkle = 0.25) { this.lights.push({ x, y, z, color, size, twinkle }); }
  /** Lichterkette als Punkte von a nach b (Welt), sag = Durchhang. */
  chain(a, b, n, sag = 0.3, colors = LIGHT_COLS, size = 0.4) {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      this.light(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t, colors[i % colors.length], size, 0.3);
    }
  }
  pool(x, z, r, color = C.warm, k = 0.55, sx = 1) { this.pools.add(x, 0.25, z, r, color, k, sx); }
  /** Schild (Text aus dem Schilder-Atlas) mit Mitte p (Welt), Blickrichtung yaw, Breite w, Höhe h. */
  sign(text, p, yaw, w, h, style = 0) { this.signs.push({ text, p: [p[0], p[1], p[2]], yaw, w, h, style }); }

  /** Boden des Platzes: helle, verschneite Pflasterfläche (Kreis). */
  floor(r, color = 0x6a7086, x = this.m.x, z = this.m.z) {
    this.b.cyl(r, r, 0.16, 48, color, { at: [x, 0, z], emit: 5 });
  }

  /**
   * Bude. Ursprung Mitte am Boden, Theke zeigt nach lokal +z (bei double auch nach −z).
   * o: { w, d, roof (Farbe), name, name2, double, open (echte Öffnung mit Innenraum, für Auftauchstellen), lights, goods }
   * Rückgabe: Infos zu den Theken (Weltpunkte) für Besucher und Auftauchstellen.
   */
  stall(x, z, yaw, o = {}) {
    const b = this.b, rng = this.rng;
    const w = o.w ?? 4, d = o.d ?? 2.6, H = o.h ?? 2.5, rh = o.rh ?? 1.35;
    const D = o.double ? 2 * d : d;
    const wood = o.wood ?? rng.pick([C.wood, 0x5e3f2a, 0x74503a, 0x664632]);
    const roof = o.roof ?? C.roofRed;
    b.push(); b.move(x, 0, z); b.rotY(yaw);
    b.withEmit(0.1, () => {
      if (o.open) {
        // offene Bude: Wände einzeln, vorn nur Brüstung und Sturz – innen ein warm erleuchteter Raum
        b.box(w, H, 0.2, wood, { at: [0, 0, -D / 2 + 0.1] });
        b.box(0.2, H, D, wood, { at: [-w / 2 + 0.1, 0, 0] });
        b.box(0.2, H, D, wood, { at: [w / 2 - 0.1, 0, 0] });
        b.box(w, 1.12, 0.2, wood, { at: [0, 0, D / 2 - 0.1] });
        b.box(w, H - 2.95, 0.2, wood, { at: [0, 2.95, D / 2 - 0.1] });
        b.box(w - 0.4, 0.08, D - 0.4, C.woodDark, { at: [0, 0.6, 0] });
      } else b.box(w, H, D, wood);
    });
    // Dach bleibt in seiner Farbe; nur oben leicht verschneit, dazu ein schmaler Schneefirst.
    // o.roofEmit: Eigenleuchten des Dachs (Standard 0.06; der Sternmarkt leuchtet aus der Luft kräftig rot), o.roofTop: Farbe oben.
    const roofTop = o.roofTop ?? new THREE.Color(roof).lerp(new THREE.Color(C.snow), 0.3).getHex();
    b.geo(UNIT.roofX, [roof, roofTop], { at: [0, H, 0], scale: [w + 0.4, rh, D + 1.3], emit: o.roofEmit ?? 0.06 });
    // o.roofLine: Lichterkette an beiden Traufkanten des Dachs (Farbe oder Farbliste) – von oben zeichnet sie die Dachform nach
    if (o.roofLine) {
      const cols = Array.isArray(o.roofLine) ? o.roofLine : [o.roofLine];
      const n = Math.max(5, Math.round((w + 0.4) / 0.45)), ze = (D + 1.3) / 2 + 0.04;
      for (const s of [1, -1]) {
        for (let i = 0; i < n; i++) {
          const p = toW(x, z, yaw, -(w + 0.4) / 2 + ((w + 0.4) * i) / (n - 1), H + 0.04, s * ze);
          this.light(p[0], p[1], p[2], cols[i % cols.length], o.roofLineSize ?? 0.4, 0.15);
        }
      }
    }
    b.box(w + 0.44, 0.14, 0.5, C.snow, { at: [0, H + rh - 0.1, 0], emit: 0.1 });
    b.geo(UNIT.gableXp, wood, { at: [0, H, 0], scale: [w, rh, D], emit: 0.1 });
    b.geo(UNIT.gableXm, wood, { at: [0, H, 0], scale: [w, rh, D], emit: 0.1 });
    if (o.open) b.box(w - 0.5, H - 0.3, 0.06, 0xffc070, { at: [0, 0.2, -D / 2 + 0.24], glow: 0.75 });
    const fronts = [];
    for (const s of o.double ? [1, -1] : [1]) {
      const zf = (s * D) / 2;
      b.push(); if (s < 0) b.rotY(Math.PI);
      const f = D / 2;
      if (!o.open) b.box(w - 0.5, 1.15, 0.06, o.glowCol ?? 0xffc070, { at: [0, 1.12, f + 0.02], glow: 1.05 });
      b.box(w - 0.2, 1.05, 0.5, C.woodLight, { at: [0, 0, f + 0.25], emit: 0.2 });
      b.box(w, 0.09, 0.7, C.woodDark, { at: [0, 1.05, f + 0.3], emit: 0.15 });
      if (o.goods !== false) {
        for (let i = 0; i < 3; i++) {
          const gx = -w / 2 + 0.7 + ((w - 1.4) * (i + 0.5)) / 3 + (rng.next() - 0.5) * 0.3;
          b.box(0.5 + rng.next() * 0.3, 0.18 + rng.next() * 0.3, 0.42, rng.pick(GOODS), { at: [gx, 1.14, f + 0.3], emit: 0.55 });
        }
      }
      // Girlande unter der Traufe
      b.box(w + 0.3, 0.24, 0.24, C.fir, { at: [0, H - 0.12, f + 0.66], emit: 0.15 });
      b.pop();
      const sp = toW(x, z, yaw, 0, H + 0.26, zf + s * 0.72);
      const name = (s > 0 ? o.name : o.name2 ?? o.name) || null;
      if (name) this.sign(name, sp, yaw + (s < 0 ? Math.PI : 0), Math.min(w * 0.82, 3.4), 0.52, o.signStyle ?? 0);
      if (o.lights !== false) {
        const n = Math.max(6, Math.round(w / 0.34));
        for (let i = 0; i < n; i++) {
          const p = toW(x, z, yaw, -w / 2 - 0.1 + ((w + 0.2) * i) / (n - 1), H - 0.25 - 0.08 * Math.sin((i / (n - 1)) * Math.PI * 3) ** 2, zf + s * 0.82);
          this.light(p[0], p[1], p[2], o.lightCols ? o.lightCols[i % o.lightCols.length] : LIGHT_COLS[i % LIGHT_COLS.length], 0.36, 0.3);
        }
      }
      const pp = toW(x, z, yaw, 0, 0, zf + s * 2.2);
      this.pool(pp[0], pp[2], 3.2, C.warm, 0.5, w / 5.2);
      fronts.push({ s, front: toW(x, z, yaw, 0, 0, zf + s * 0.55), inside: toW(x, z, yaw, 0, 0, zf - s * 0.9) });
    }
    b.pop();
    return { w, D, H, rh, fronts, ridge: H + rh };
  }

  /** Tanne mit Schneespitzen; lit = Anzahl Lichter. */
  fir(x, z, s = 1, lit = 0) {
    const b = this.b;
    b.withEmit(0.08, () => {
      b.box(0.4 * s, 1.0 * s, 0.4 * s, C.woodDark, { at: [x, 0, z] });
      b.geo(UNIT.spike8, [C.fir, 0x3a6a58], { at: [x, 0.8 * s, z], scale: [2.2 * s, 3.6 * s, 2.2 * s] });
      b.geo(UNIT.spike8, [C.fir, 0x6f8f8a], { at: [x, 2.4 * s, z], rot: [0, 0.4, 0], scale: [1.7 * s, 3.2 * s, 1.7 * s] });
      b.geo(UNIT.spike8, [C.firLight, 0xc8d6e2], { at: [x, 3.9 * s, z], rot: [0, 0.8, 0], scale: [1.15 * s, 2.6 * s, 1.15 * s] });
    });
    for (let i = 0; i < lit; i++) {
      const t = (i + 0.5) / lit, y = (1.1 + t * 4.8) * s, r = (2.0 * (1 - t) + 0.3) * s, a = i * 2.39996;
      this.light(x + Math.cos(a) * r, y, z + Math.sin(a) * r, i % 4 ? C.warmWhite : 0xff6a4a, 0.34, 0.35);
    }
  }

  /** Laterne (Mast mit Glaskopf), Höhe h. */
  lantern(x, z, h = 4.2, color = C.warmWhite) {
    const b = this.b;
    b.box(0.5, 0.4, 0.5, C.iron, { at: [x, 0, z] });
    b.box(0.16, h - 0.5, 0.16, C.iron, { at: [x, 0.4, z] });
    b.box(0.42, 0.6, 0.42, color, { at: [x, h - 0.2, z], glow: 1.15 });
    b.geo(UNIT.hip, C.iron, { at: [x, h + 0.4, z], scale: [0.62, 0.32, 0.62] });
    this.light(x, h + 0.1, z, color, 1.2, 0.04);
    this.pool(x, z, 5.5, C.warm, 0.42);
  }

  /** Feuertonne mit flackernden Flammen (bleibt bei Stromausfall an). */
  barrel(x, z) {
    const b = this.b;
    b.cyl(0.42, 0.45, 0.95, 10, 0x4a3328, { at: [x, 0, z], emit: 0.1 });
    b.cyl(0.47, 0.47, 0.08, 10, 0x2a1d17, { at: [x, 0.3, z] });
    b.cyl(0.47, 0.47, 0.08, 10, 0x2a1d17, { at: [x, 0.7, z] });
    b.cyl(0.38, 0.38, 0.04, 10, 0xff8a2a, { at: [x, 0.93, z], glow: 1.5 });
    for (let i = 0; i < 4; i++) this.fire.push({ x: x + Math.cos(i * 1.9) * 0.16, y: 1.15 + i * 0.16, z: z + Math.sin(i * 1.9) * 0.16, color: i % 2 ? 0xff7a1a : 0xffb040, size: 0.9 - i * 0.12, twinkle: 0.7, speed: 9 + i * 2 });
    this.pools.add(x, 0.25, z, 4.2, 0xff8a3a, 0.55);
  }

  /** Stehtisch mit Kerze. */
  table(x, z) {
    const b = this.b;
    b.cyl(0.08, 0.08, 1.05, 6, C.iron, { at: [x, 0, z] });
    b.cyl(0.42, 0.42, 0.06, 10, 0x6b4a32, { at: [x, 1.05, z], emit: 0.15 });
    b.cyl(0.42, 0.42, 0.02, 10, C.snow, { at: [x, 1.11, z], emit: 0.1 });
    b.box(0.08, 0.14, 0.08, 0xfff2d8, { at: [x + 0.1, 1.12, z], glow: 1.3 });
    this.fire.push({ x: x + 0.1, y: 1.33, z, color: 0xffc060, size: 0.3, twinkle: 0.4, speed: 7 });
  }

  /** Schneehaufen (Hügel aus zwei Halbkugeln). */
  snowHeap(x, z, r = 2.2, h = 1.2) {
    this.b.dome(1, C.snow, { at: [x, 0, z], scale: [r, h, r * 0.85], seg: 10, emit: 0.18 });
    this.b.dome(1, 0xe2e9f4, { at: [x + r * 0.55, 0, z + r * 0.3], scale: [r * 0.6, h * 0.7, r * 0.5], seg: 8, emit: 0.18 });
  }

  // ───────── Abschluss ─────────
  /** Schilder-Atlas: ein Canvas, ein Mesh. Stil 0 = dunkles Holz/Gold, 1 = Rot/Creme, 2 = Grün/Creme, 3 = Blau/Weiß (Hafen). */
  _buildSigns() {
    if (!this.signs.length) return null;
    const keys = [...new Set(this.signs.map((s) => s.style + '|' + s.text))];
    const COLS = 3, SW = 341, SH = 64, rows = Math.ceil(keys.length / COLS);
    const H = 2 ** Math.ceil(Math.log2(Math.max(64, rows * SH)));
    const STY = [['#2a1d14', '#e8c068', '#ffe9b8'], ['#7a1d18', '#f2d9a0', '#fff1d0'], ['#1d4a2e', '#e8d29a', '#fff4d8'], ['#1d3a6a', '#e8eef8', '#ffffff']];
    const tex = canvasTex(1024, H, (c) => {
      c.clearRect(0, 0, 1024, H);
      keys.forEach((key, i) => {
        const [st, text] = [Number(key.split('|')[0]), key.slice(key.indexOf('|') + 1)];
        const [bg, border, fg] = STY[st] || STY[0];
        const x = (i % COLS) * SW, y = Math.floor(i / COLS) * SH;
        c.fillStyle = border; c.fillRect(x + 2, y + 2, SW - 4, SH - 4);
        c.fillStyle = bg; c.fillRect(x + 6, y + 6, SW - 12, SH - 12);
        c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
        let size = 34;
        c.font = `700 ${size}px Fredoka, "Trebuchet MS", sans-serif`;
        const mw = c.measureText(text).width;
        if (mw > SW - 30) { size = Math.floor((size * (SW - 30)) / mw); c.font = `700 ${size}px Fredoka, "Trebuchet MS", sans-serif`; }
        c.fillText(text, x + SW / 2, y + SH / 2 + 2);
      });
    });
    const n = this.signs.length;
    const pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), idx = new Uint16Array(n * 6);
    this.signs.forEach((s, i) => {
      const k = keys.indexOf(s.style + '|' + s.text);
      const u0 = ((k % COLS) * SW + 3) / 1024, u1 = ((k % COLS) * SW + SW - 3) / 1024;
      const v1 = 1 - (Math.floor(k / COLS) * SH + 3) / H, v0 = 1 - (Math.floor(k / COLS) * SH + SH - 3) / H;
      const c = Math.cos(s.yaw), sn = Math.sin(s.yaw), hw = s.w / 2, hh = s.h / 2;
      const rx = c * hw, rz = -sn * hw;
      const [x, y, z] = s.p;
      pos.set([x - rx, y - hh, z - rz, x + rx, y - hh, z + rz, x + rx, y + hh, z + rz, x - rx, y + hh, z - rz], i * 12);
      uv.set([u0, v0, u1, v0, u1, v1, u0, v1], i * 8);
      idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mat = new THREE.MeshBasicMaterial({ map: tex, fog: true });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'schilder';
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  /**
   * Fügt alles zusammen. anchors: Ankerpunkte. crowdSpots: [[x, z, yaw], ...]. extraLights(k): eigene Dimm-Haken.
   * Rückgabe: das Markt-Objekt (Schnittstelle siehe market.js).
   */
  finish({ anchors = {}, crowdSpots = [], extra = {} } = {}) {
    const group = this.group;
    const mat = cityMaterial({ level: this.level, name: 'markt-' + this.id });
    const main = bake(this.b, mat, { name: 'markt-' + this.id });
    this.b = null;
    group.add(main);
    const signs = this._buildSigns();
    if (signs) group.add(signs);
    const pts = this.lights.length ? lightPoints(this.lights, { dimmable: true }) : null;
    if (pts) { pts.name = 'lichter'; group.add(pts); }
    const fire = this.fire.length ? lightPoints(this.fire, {}) : null;
    if (fire) { fire.name = 'feuer'; group.add(fire); }
    const pools = this.pools.list.length ? this.pools.build('lichtflecken') : null;
    if (pools) group.add(pools);

    // Besucher
    let crowd = null;
    const W = this.ctx && this.ctx.world;
    const want = this.opts.crowd === false ? 0 : typeof this.opts.crowd === 'number' ? this.opts.crowd : crowdSpots.length;
    const n = Math.min(want, crowdSpots.length);
    if (n > 0 && W && W.Crowd) {
      crowd = new W.Crowd(n, { rng: this.rng.fork('besucher') });
      for (let i = 0; i < n; i++) crowd.place(i, crowdSpots[i][0], 0, crowdSpots[i][1], crowdSpots[i][2]);
      crowd.group.name = 'besucher';
      group.add(crowd.group);
    }

    const level = this.level, hooks = this.lightHooks, updaters = this.updaters;
    const setLights = (k) => {
      k = clamp(Number(k) || 0, 0, 1.5);
      level.value = k;
      if (pts) pts.userData.level.value = k;
      if (pools) pools.userData.dim(k);
      if (signs) signs.material.color.setScalar(0.14 + 0.82 * Math.min(1, k));
      for (const h of hooks) h(k);
    };
    let disposed = false;
    const market = {
      id: this.id, group, center: this.center, anchors, crowd,
      setLights,
      update(dt, time) {
        for (const u of updaters) u(dt, time);
        if (crowd) crowd.update(dt, time);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        if (crowd) crowd.dispose();
        disposeTree(group);
      },
      ...extra,
    };
    setLights(this.opts.lights ?? 1);
    group.updateMatrixWorld(true);
    const ms = Math.round(performance.now() - this.t0);
    market.info = { ms, tris: main.userData.tris + (signs ? this.signs.length * 2 : 0), lights: this.lights.length, signs: this.signs.length, crowd: n };
    console.info('[welt] Markt gebaut', this.id, JSON.stringify(market.info));
    return market;
  }
}

/** Freie Stelle für Besucher suchen: ok(x, z) entscheidet, min = Mindestabstand untereinander. */
export function scatter(rng, n, sample, ok, min = 1.1, tries = 4000) {
  const out = [];
  for (let t = 0; t < tries && out.length < n; t++) {
    const p = sample();
    if (!ok(p[0], p[1])) continue;
    if (out.some((q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 < min * min)) continue;
    out.push(p);
  }
  return out;
}
