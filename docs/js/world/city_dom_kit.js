// Bausatz für den Kölner Dom (Partei „dom“): wiederkehrende gotische Bauteile als fertige Geometrien.
// Jedes Teil wird einmal je Größe gebaut (Cache) und dann über den EBuilder an viele Stellen gesetzt:
// Maßwerkfenster, Portale, Wimperge (Ziergiebel mit Krabben und Kreuzblume), Fialen, Strebebögen, Blendbögen.
//
// Örtliches Wandsystem aller Teile: Wand liegt in der Ebene z = 0 und schaut nach +z, y nach oben,
// Ursprung unten in der Mitte. Gesetzt werden die Teile mit kit.wall(x, y, z, winkel, fn) (Winkel 0 = Wand schaut nach Süden).
import * as THREE from 'three';
import { polyGeo } from '../core/build.js';
import { spikeGeo } from './city_kit.js';
import { GCELL, TCELL, TA, TA2, cellUV } from './city_dom_tex.js';

// ───────────────────────────── Farben und Kennwerte ─────────────────────────────
export const C = {
  stone: 0xa39782, stoneHi: 0xcdbfa0, stoneLo: 0x7a705f, stoneDeep: 0x4a4239, door: 0x2b1e16,
  spire: 0x8f8472,
  roof: 0x55665d, roofHi: 0x71837a, roofLo: 0x3c4843,
  glassWarm: 0xc98a45, glassGold: 0xd9b066, glassBlue: 0x4864a8, glassRed: 0x9a3a44, glassViolet: 0x6a5094,
  light: 0xffe0a6, red: 0xff2a1a, gold: 0xffc65a,
  plaza: 0x6d6b70, plazaHi: 0x6c6c74, iron: 0x24262c, bark: 0x3b3029,
};
/** Merkwerte im Leuchtkanal (emit): vertexFn erkennt daran Dach und Platz und setzt erst dort den echten Leuchtwert. */
export const EM = { roof: 0.0101, plaza: 0.0202, bright: 0.0303 };

const TAU = Math.PI * 2;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _Y = new THREE.Vector3(0, 1, 0);

// ───────────────────────────── Flächenliste ─────────────────────────────
/** Sammelt Vielecke; jede Fläche wird nach einer Richtungsangabe (hint) ausgerichtet, damit sie nach außen zeigt. */
export class Faces {
  constructor() { this.f = []; }
  poly(pts, hint) {
    // Newell-Normale (robust auch bei kollinearen Anfangspunkten)
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) pts = pts.slice().reverse();
    this.f.push(pts);
    return this;
  }
  quad(a, b, c, d, hint) { return this.poly([a, b, c, d], hint); }
  tri(a, b, c, hint) { return this.poly([a, b, c], hint); }
  /** Vierseitige Spitze (Krabbe, Nadel, Ast): Fuß bei p, Achse dir (normiert), Fußbreite w, Länge len. */
  spike(p, dir, w, len, twist = 0) {
    _a.fromArray(dir).normalize();
    _b.set(0, 1, 0); if (Math.abs(_a.y) > 0.9) _b.set(1, 0, 0);
    _c.crossVectors(_a, _b).normalize(); _b.crossVectors(_c, _a).normalize();
    if (twist) { _n.copy(_b).multiplyScalar(Math.cos(twist)).addScaledVector(_c, Math.sin(twist)); _c.crossVectors(_a, _n).normalize(); _b.copy(_n); }
    const h = w / 2, tip = [p[0] + _a.x * len, p[1] + _a.y * len, p[2] + _a.z * len];
    const cs = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([u, v]) => [p[0] + (_b.x * u + _c.x * v) * h, p[1] + (_b.y * u + _c.y * v) * h, p[2] + (_b.z * u + _c.z * v) * h]);
    for (let i = 0; i < 4; i++) {
      const a = cs[i], b = cs[(i + 1) % 4];
      const mx = (a[0] + b[0]) / 2 - p[0], my = (a[1] + b[1]) / 2 - p[1], mz = (a[2] + b[2]) / 2 - p[2];
      this.tri(a, b, tip, [mx, my, mz]);
    }
    return this;
  }
  /** Ebenes Vieleck aus 2D-Punkten [x, y] in der Ebene z (Blick von +z). */
  flat(pts2, z = 0, hint = [0, 0, 1]) { return this.poly(pts2.map((p) => [p[0], p[1], z]), hint); }
  /** Senkrechter Quader ohne Boden (für Pfosten, Stäbe). */
  box(cx, y0, cz, w, h, d, top = true) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1]);
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
    if (top) this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0]);
    return this;
  }
  geo() { const g = polyGeo(this.f); g.computeBoundingBox(); return g; }
  get count() { let n = 0; for (const f of this.f) n += f.length - 2; return n; }
}

const cache = new Map();
const cached = (key, make) => { let g = cache.get(key); if (!g) { g = make(); cache.set(key, g); } return g; };

// ───────────────────────────── Spitzbogen ─────────────────────────────
/**
 * Umriss eines Spitzbogens: Breite w, Kämpferhöhe hs, Stich ah, k Teilstücke je Bogenseite.
 * Reihenfolge: unten links → Kämpfer links → Scheitel → Kämpfer rechts → unten rechts (2k + 3 Punkte).
 */
export function archLine(w, hs, ah, k = 3, y0 = 0) {
  const hw = w / 2, cx = (ah * ah - hw * hw) / w, R = cx + hw;
  const a0 = Math.PI, a1 = Math.atan2(ah, -cx);
  const arc = [];
  for (let i = 1; i <= k; i++) { const a = a0 + ((a1 - a0) * i) / k; arc.push([cx + R * Math.cos(a), hs + R * Math.sin(a)]); }
  arc[k - 1] = [0, hs + ah];
  const pts = [[-hw, y0], [-hw, hs], ...arc];
  for (let i = k - 2; i >= 0; i--) pts.push([-arc[i][0], arc[i][1]]);
  pts.push([hw, hs], [hw, y0]);
  return pts;
}
/** Nur der Bogenkopf (Kämpfer links → Scheitel → Kämpfer rechts) */
const headOf = (line) => line.slice(1, line.length - 1);
/** Höhe des Bogenumrisses über x (für Füllungen) */
function archTopAt(w, hs, ah, x) {
  const hw = w / 2, cx = (ah * ah - hw * hw) / w, R = cx + hw;
  const dx = Math.abs(x) + cx; // Abstand zum Mittelpunkt der Gegenseite
  return hs + Math.sqrt(Math.max(0, R * R - dx * dx));
}
const ngon = (cx, cy, r, n, rot = 0) => { const p = []; for (let i = 0; i < n; i++) { const a = rot + (i / n) * TAU; p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } return p; };

// ───────────────────────────── Fenster ─────────────────────────────
/** Maße eines Fensters: Stich und Kämpfer aus Breite und Höhe. */
export function winDims(w, h) { const ah = Math.min(w * 0.87, h * 0.42); return { ah, hs: h - ah }; }

/**
 * Gewände eines Fensters: schräg nach außen vorspringender Rahmen (Breite t, Tiefe d) mit Laibung bis zur Glasebene und Sohlbank.
 * Das Glas liegt bei z = 0.12, der Rahmen reicht von der Wand (z = 0) bis z = d.
 */
export function frameGeo(w, h, t = 0.55, d = 0.6) {
  return cached(`frame:${w}:${h}:${t}:${d}`, () => {
    const { ah, hs } = winDims(w, h);
    const inner = archLine(w, hs, ah), outer = archLine(w + 2 * t, hs, ah + t * 1.2);
    const F = new Faces(), g = 0.1;
    for (let j = 0; j < inner.length - 1; j++) {
      const o0 = [outer[j][0], outer[j][1], 0], o1 = [outer[j + 1][0], outer[j + 1][1], 0];
      const i0 = [inner[j][0], inner[j][1], d], i1 = [inner[j + 1][0], inner[j + 1][1], d];
      F.quad(o0, o1, i1, i0, [0, 0.2, 1]);
      const mx = (inner[j][0] + inner[j + 1][0]) / 2, my = (inner[j][1] + inner[j + 1][1]) / 2;
      F.quad([inner[j][0], inner[j][1], g], [inner[j + 1][0], inner[j + 1][1], g], i1, i0, [-mx, my > hs ? hs - my : 0, 0]);
    }
    // Sohlbank
    const sw = w / 2 + t + 0.2;
    F.quad([-sw, 0, 0], [sw, 0, 0], [sw, 0, d + 0.3], [-sw, 0, d + 0.3], [0, 1, 0]);
    F.quad([-sw, -0.45, d + 0.3], [sw, -0.45, d + 0.3], [sw, 0, d + 0.3], [-sw, 0, d + 0.3], [0, 0, 1]);
    return F.geo();
  });
}

/**
 * Lage der Glasflächen eines Maßwerkfensters (örtlich, Unterkante y = 0): n Lanzetten (Stege dazwischen sind Stein)
 * und darüber eine Rose (Vierpass ab drei Bahnen, sonst Achteck) samt kleinen Dreipässen in breiten Fenstern.
 * Dieselbe Lage benutzen Geometrie (Kit.window) und Malerei der großen Fenster (city_dom_tex.js).
 */
export function glassLayout(w, h, n = 2, bands = 0) {
  const { ah, hs } = winDims(w, h);
  const m = Math.max(0.2, Math.min(0.42, w * 0.07));
  const lw = (w - m * (n - 1) - m) / n;
  const single = n === 1;
  const lah = single ? ah - m * 0.6 : lw * 0.87;
  const ls = single ? hs : hs - lw * 0.5;
  const y0 = 0.35;
  const lancets = [];
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + m / 2 + lw / 2 + i * (lw + m);
    const cuts = [y0], pieces = [];
    for (let k = 1; k <= bands; k++) cuts.push(y0 + ((ls - y0) * k) / (bands + 1));
    for (let k = 0; k < cuts.length - 1; k++) {
      const a = cuts[k] + (k ? m * 0.5 : 0), bb = cuts[k + 1] - m * 0.5;
      pieces.push([[cx - lw / 2, a], [cx + lw / 2, a], [cx + lw / 2, bb], [cx - lw / 2, bb]]);
    }
    const yb = cuts[cuts.length - 1] + (bands ? m * 0.5 : 0);
    pieces.push(archLine(lw, ls - yb, lah, 3, 0).map(([x, y]) => [x + cx, y + yb]));
    lancets.push({ cx, lw, y0, top: ls + lah, pieces, cuts: cuts.slice(1) });
  }
  let rose = null;
  if (!single) {
    const lt = ls + lah, top = hs + ah;
    const rr = Math.min(w * 0.24, (top - lt) * 0.36);
    const yc = lt + m + rr + (top - lt - 2 * rr - 2 * m) * 0.35;
    const petals = [];
    if (n >= 3) for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + Math.PI / 4; petals.push(ngon(Math.cos(a) * rr * 0.5, yc + Math.sin(a) * rr * 0.5, rr * 0.47, 8, a)); }
    else petals.push(ngon(0, yc, rr, 10, Math.PI / 10));
    const tre = [];
    if (n >= 4) for (const sx of [-1, 1]) {
      const x = sx * w * 0.3, y = lt + m * 1.2 + w * 0.06, r = w * 0.065;
      if (archTopAt(w, hs, ah, x + sx * w * 0.07) > y + w * 0.08) tre.push({ x, y, r, pts: ngon(x, y, r, 6) });
    }
    rose = { yc, rr, petals, tre };
  }
  return { w, h, m, hs, ah, ls, lah, lancets, rose };
}

// ───────────────────────────── Wimperg ─────────────────────────────
/**
 * Ziergiebel über einem Bogen. wo/hs/aho: Außenmaß des Bogens, den der Giebel umfasst (wo = 0: voller Giebel ohne Bogen);
 * W, H: Breite und Höhe des Giebels (Fuß bei y = hs); D: Tiefe (Giebel reicht von der Wand z = 0 bis z = D).
 * crk = Krabben je Seite. Rückgabe: { stone, glow } (glow = kleine Rose im Giebelfeld oder null).
 */
export function wimpergGeo(wo, hs, aho, W, H, D = 0.8, crk = 3) {
  return cached(`wim:${wo}:${hs}:${aho}:${W}:${H}:${D}:${crk}`, () => {
    const F = new Faces();
    const L = [-W / 2, hs], A = [0, hs + H], Rr = [W / 2, hs];
    const onTri = (t) => t <= 0.5 ? [L[0] + (A[0] - L[0]) * t * 2, L[1] + (A[1] - L[1]) * t * 2] : [A[0] + (Rr[0] - A[0]) * (t - 0.5) * 2, A[1] + (Rr[1] - A[1]) * (t - 0.5) * 2];
    if (wo > 0) {
      const head = headOf(archLine(wo, hs, aho));
      const n = head.length - 1;
      for (let i = 0; i < n; i++) {
        const p0 = head[i], p1 = head[i + 1], q0 = onTri(i / n), q1 = onTri((i + 1) / n);
        F.quad([p0[0], p0[1], D], [p1[0], p1[1], D], [q1[0], q1[1], D], [q0[0], q0[1], D], [0, 0, 1]);
        // Laibung des Bogens im Giebel (von unten sichtbar)
        const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
        F.quad([p0[0], p0[1], 0], [p1[0], p1[1], 0], [p1[0], p1[1], D], [p0[0], p0[1], D], [-mx, hs - my, 0]);
      }
      // Unterseite der Giebelfüße
      F.quad([-W / 2, hs, 0], [-wo / 2, hs, 0], [-wo / 2, hs, D], [-W / 2, hs, D], [0, -1, 0]);
      F.quad([wo / 2, hs, 0], [W / 2, hs, 0], [W / 2, hs, D], [wo / 2, hs, D], [0, -1, 0]);
    } else {
      F.tri([L[0], L[1], D], [Rr[0], Rr[1], D], [A[0], A[1], D], [0, 0, 1]);
      F.quad([-W / 2, hs, 0], [W / 2, hs, 0], [W / 2, hs, D], [-W / 2, hs, D], [0, -1, 0]);
    }
    // Schrägen
    F.quad([L[0], L[1], 0], [A[0], A[1], 0], [A[0], A[1], D], [L[0], L[1], D], [-H, W / 2, 0]);
    F.quad([Rr[0], Rr[1], 0], [A[0], A[1], 0], [A[0], A[1], D], [Rr[0], Rr[1], D], [H, W / 2, 0]);
    // Krabben entlang der Schrägen, schräg nach außen und oben
    const len = Math.hypot(W / 2, H);
    const cw = Math.min(0.7, len * 0.09), cl = Math.min(1.5, len * 0.17);
    for (const sx of [-1, 1]) {
      const ex = (sx * W) / 2, nx = sx * H / len, ny = (W / 2) / len; // Normale der Schräge in der Wandebene
      for (let i = 1; i <= crk; i++) {
        const t = i / (crk + 1);
        const px = ex * (1 - t), py = hs + H * t;
        F.spike([px, py, D * 0.55], [nx * 0.75, ny * 0.75 + 0.6, 0.15], cw, cl);
      }
    }
    // Kreuzblume
    const fy = hs + H - 0.2, fs = Math.min(1.2, W * 0.12);
    F.spike([0, fy, D * 0.5], [0, 1, 0], fs * 0.7, fs * 2.2);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) F.spike([0, fy + fs * 0.4, D * 0.5], [dx, 0.45, dz], fs * 0.45, fs * 0.9);
    let G = null;
    // Rose im Giebelfeld, wenn Platz ist
    const yTop = wo > 0 ? hs + aho : hs;
    const room = hs + H - yTop;
    const r = Math.min(room * 0.2, W * 0.14);
    const yc = yTop + room * 0.36;
    const halfAt = (W / 2) * (1 - (yc - hs) / H);
    if (r > 0.3 && halfAt > r * 1.6) {
      const g = new Faces();
      g.flat(ngon(0, yc, r, 8, Math.PI / 8), D + 0.1);
      G = g.geo();
    }
    return { stone: F.geo(), glow: G };
  });
}

// ───────────────────────────── Portal ─────────────────────────────
/**
 * Portal mit gestuftem Gewände (drei Archivolten), Tympanon und zweiflügeliger Tür. Gewände springt bis z = D vor.
 * Rückgabe: { hi, lo, dark }: helle Archivolten, dunkleres Tympanon, Türfläche.
 */
export function portalGeo(w, h, D = 2.2) {
  return cached(`portal:${w}:${h}:${D}`, () => {
    const { ah, hs } = winDims(w, h);
    const rings = 3, t = D * 0.45;
    const hi = new Faces(), lo = new Faces();
    let prev = archLine(w, hs, ah), prevZ = 0.3;
    for (let r = 1; r <= rings; r++) {
      const cur = archLine(w + 2 * t * r, hs, ah + t * r * 1.15);
      const z = 0.3 + ((D - 0.3) * r) / rings;
      const F = r % 2 ? hi : lo;
      for (let j = 0; j < cur.length - 1; j++) {
        F.quad([cur[j][0], cur[j][1], z], [cur[j + 1][0], cur[j + 1][1], z], [prev[j + 1][0], prev[j + 1][1], prevZ], [prev[j][0], prev[j][1], prevZ], [0, 0.1, 1]);
      }
      prev = cur; prevZ = z;
    }
    // Außenseite des Gewändes
    for (let j = 0; j < prev.length - 1; j++) {
      const mx = (prev[j][0] + prev[j + 1][0]) / 2, my = (prev[j][1] + prev[j + 1][1]) / 2;
      hi.quad([prev[j][0], prev[j][1], 0], [prev[j + 1][0], prev[j + 1][1], 0], [prev[j + 1][0], prev[j + 1][1], D], [prev[j][0], prev[j][1], D], [mx, my > hs ? my - hs : 0, 0]);
    }
    // Tympanon über dem Sturz, Tür darunter mit Mittelpfeiler
    const lint = hs - 0.4;
    const head = headOf(archLine(w, hs, ah));
    const tymp = [[-w / 2, lint, 0.32], ...head.map(([x, y]) => [x, y, 0.32]), [w / 2, lint, 0.32]];
    hi.box(0, lint - 0.5, 0.5, w, 0.6, 0.4);
    const door = [[-w / 2, 0, 0.32], [w / 2, 0, 0.32], [w / 2, lint - 0.5, 0.32], [-w / 2, lint - 0.5, 0.32]];
    hi.box(0, 0, 0.55, Math.max(0.5, w * 0.08), lint - 0.5, 0.5, false);
    return { hi: hi.geo(), lo: lo.geo(), tymp, door, lint, w, t, D, outerW: w + 2 * t * rings, outerA: ah + t * rings * 1.15, hs };
  });
}

// ───────────────────────────── Fialen, Nadeln, Blendbögen ─────────────────────────────
/** Fiale mit quadratischem Schaft, vier Giebelchen und Helm, optional mit Krabben. Einheitsmaß 1 × 1 (Breite) × 1 (Höhe). */
export function fialeGeo(crockets = false) {
  return cached(`fiale:${crockets}`, () => {
    const F = new Faces(), h = 0.5, sh = 0.42, gy = 0.62;
    F.box(0, 0, 0, 1, sh, 1, false);
    // Giebelchen an allen vier Seiten
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU, s = Math.sin(a), c = Math.cos(a);
      const P = (u, y) => [c * u + s * (h + 0.02), y, -s * u + c * (h + 0.02)];
      F.tri(P(-h, sh), P(h, sh), P(0, gy), [s, 0, c]);
    }
    // Helm
    const Q = [[-h, sh, -h], [h, sh, -h], [h, sh, h], [-h, sh, h]], top = [0, 1, 0];
    for (let i = 0; i < 4; i++) { const a = Q[i], b = Q[(i + 1) % 4]; F.tri(a, b, top, [(a[0] + b[0]) / 2, 0.3, (a[2] + b[2]) / 2]); }
    if (crockets) {
      for (let i = 0; i < 4; i++) {
        const q = Q[i];
        for (const t of [0.3, 0.62]) {
          const p = [q[0] * (1 - t), sh + (1 - sh) * t, q[2] * (1 - t)];
          F.spike(p, [q[0] * 1.6, 0.9, q[2] * 1.6], 0.16, 0.2);
        }
      }
    }
    return F.geo();
  });
}
/** Schlanke vierseitige Nadel (Mini-Fiale für Brüstungen), Fuß 1 × 1, Höhe 1. */
export const needleGeo = spikeGeo(4);

/** Blendbogen: flache, dunklere Spitzbogenfläche knapp vor der Wand. */
export function blindGeo(w, h) {
  return cached(`blind:${w}:${h}`, () => {
    const { ah, hs } = winDims(w, h);
    const F = new Faces();
    F.flat(archLine(w, hs, ah, 2), 0.07);
    return F.geo();
  });
}

// ───────────────────────────── Strebebogen ─────────────────────────────
/**
 * Ein Bogenstück eines Strebebogens in der Ebene (z, y), Dicke th entlang x.
 * Oben gerade von (zA, yA) nach (zB, yB), unten ein Bogen, der an beiden Enden um dA bzw. dB tiefer ansetzt.
 */
export function flyerFaces(F, zA, yA, zB, yB, th, dA = 1.6, dB = 1.2, seg = 3) {
  const top = [], bot = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const z = zA + (zB - zA) * t, y = yA + (yB - yA) * t;
    const thick = dA + (dB - dA) * t;
    const arch = Math.sin(t * Math.PI) * Math.min(dA, dB) * 0.62; // Bogen hebt die Unterseite in der Mitte an
    top.push([z, y]); bot.push([z, y - thick + arch]);
  }
  const x0 = -th / 2, x1 = th / 2, dirZ = Math.sign(zB - zA) || 1;
  for (let i = 0; i < seg; i++) {
    const a = top[i], b = top[i + 1], c = bot[i + 1], d = bot[i];
    for (const x of [x0, x1]) F.quad([x, a[1], a[0]], [x, b[1], b[0]], [x, c[1], c[0]], [x, d[1], d[0]], [x, 0, 0]);
    F.quad([x0, d[1], d[0]], [x1, d[1], d[0]], [x1, c[1], c[0]], [x0, c[1], c[0]], [0, -1, 0]);
  }
  const a = top[0], b = top[seg];
  F.quad([x0, a[1], a[0]], [x1, a[1], a[0]], [x1, b[1], b[0]], [x0, b[1], b[0]], [0, 1, (a[1] - b[1]) * 0 + -dirZ * 0.0 + 0.0001]);
  // kleine Krabben auf dem Rücken
  for (const t of [0.33, 0.66]) {
    const z = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
    F.spike([0, y, z], [0, 1, -dirZ * 0.5], 0.4, 0.8);
  }
  return F;
}

// ───────────────────────────── Werkzeugkasten am Builder ─────────────────────────────
const frac = (v) => v - Math.floor(v);
const _M = new THREE.Matrix4();
/** Kreisring als Maßwerkrahmen um eine Rose (Vorderseite und innere Laibung). */
function ringGeo(r0, r1, dep, n = 10) {
  return cached(`ring:${r0.toFixed(2)}:${r1.toFixed(2)}:${dep}`, () => {
    const F = new Faces();
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU;
      const P = (r, a, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
      F.quad(P(r0, a0, dep), P(r1, a0, dep * 0.6), P(r1, a1, dep * 0.6), P(r0, a1, dep), [0, 0, 1]);
      F.quad(P(r0, a0, 0.12), P(r0, a1, 0.12), P(r0, a1, dep), P(r0, a0, dep), [-Math.cos((a0 + a1) / 2), -Math.sin((a0 + a1) / 2), 0]);
    }
    return F.geo();
  });
}

/**
 * Bündelt den EBuilder (Stein) mit den Sammlern für Glas (gl) und texturierten Stein (tx).
 * Alle Methoden arbeiten im aktuellen Transformationsrahmen des Builders.
 */
export class Kit {
  constructor(b, gl, tx) { this.b = b; this.gl = gl; this.tx = tx; this.winIdx = 0; }
  /** Wandrahmen: Ursprung (x, y, z), Wand schaut nach Winkel a (0 = +z/Süden, π/2 = +x/Osten). */
  wall(x, y, z, a, fn) { const b = this.b; b.push(); b.move(x, y, z); b.rotY(a); fn(); b.pop(); return this; }
  /** Aktuelle Builder-Matrix samt Versatz (neues Objekt). */
  mat(x = 0, y = 0, z = 0) { return new THREE.Matrix4().copy(this.b.top).multiply(_M.makeTranslation(x, y, z)); }
  /** Glasfläche (örtliche 2D-Punkte in der Wandebene, z fest) in den Glas-Sammler. */
  pane(M, pts2, z, uv, tint) {
    let a = 0;
    for (let i = 0; i < pts2.length; i++) { const p = pts2[i], q = pts2[(i + 1) % pts2.length]; a += p[0] * q[1] - q[0] * p[1]; }
    const pts = a < 0 ? pts2.slice().reverse() : pts2; // gegen den Uhrzeigersinn von vorn, sonst fällt die Scheibe dem Culling zum Opfer
    this.gl.poly(M, pts.map(([x, y]) => [x, y, z]), uv, tint);
  }
  /**
   * Maßwerkfenster mit Bleiglas im aktuellen Wandrahmen, Unterkante bei y.
   * opts: { bands, t, d, design: 'west' | 'north' | 'south' (großer Entwurf über das ganze Fenster),
   *         light: Helligkeit (offenes Schallfenster, von innen beleuchtet, statt Bildfenster) }
   */
  window(x, y, w, h, n = 2, opts = {}) {
    const b = this.b, k = this.winIdx++;
    const t = opts.t ?? Math.max(0.35, w * 0.09), d = opts.d ?? Math.max(0.6, w * 0.12);
    b.geo(frameGeo(w, h, t, d), C.stoneHi, { at: [x, y, 0] });
    const L = glassLayout(w, h, n, opts.bands || 0);
    const M = this.mat(x, y, 0), z = 0.12, tint = opts.light || 0.88 + 0.22 * frac(k * 0.618034);
    const big = opts.design && GCELL.big[opts.design];
    if (big) {
      const c = cellUV(big);
      const uv = (px, py) => [c.u0 + (px / w + 0.5) * (c.u1 - c.u0), c.v0 + (py / h) * (c.v1 - c.v0)];
      for (const ln of L.lancets) for (const p of ln.pieces) this.pane(M, p, z, uv, tint);
      if (L.rose) { for (const p of L.rose.petals) this.pane(M, p, z, uv, tint); for (const t2 of L.rose.tre) this.pane(M, t2.pts, z, uv, tint); }
    } else {
      L.lancets.forEach((ln, i) => {
        const cell = GCELL.lancets[opts.light ? GCELL.light.lancet : (k * 5 + i * 3) % 15], c = cellUV(cell);
        const f = Math.min(1, (ln.top - ln.y0) / ln.lw / (cell.h / cell.w));
        const uv = (px, py) => [c.u0 + ((px - ln.cx + ln.lw / 2) / ln.lw) * (c.u1 - c.u0), c.v1 - ((ln.top - py) / (ln.top - ln.y0)) * f * (c.v1 - c.v0)];
        for (const p of ln.pieces) this.pane(M, p, z, uv, tint);
      });
      if (L.rose) {
        const rose = (cx, cy, R, ci, pts) => {
          const c = cellUV(GCELL.roses[opts.light ? GCELL.light.rose : ci % 7]);
          this.pane(M, pts, z, (px, py) => [c.u0 + ((px - cx + R) / (2 * R)) * (c.u1 - c.u0), c.v0 + ((py - cy + R) / (2 * R)) * (c.v1 - c.v0)], tint);
        };
        for (const p of L.rose.petals) rose(0, L.rose.yc, L.rose.rr, k, p);
        for (const t2 of L.rose.tre) rose(t2.x, t2.y, t2.r, k + 3, t2.pts);
      }
    }
    // Pfosten, Querriegel und Rosenring als Stein (tief eingeschnitten)
    const dep = d * 0.8;
    for (let i = 0; i < L.lancets.length - 1; i++) {
      const xg = (L.lancets[i].cx + L.lancets[i + 1].cx) / 2;
      b.box(L.m * 1.1, L.ls + L.lah * 0.45, dep, C.stoneHi, { at: [x + xg, y, dep / 2] });
    }
    for (const cy of L.lancets[0].cuts) b.box(w, L.m * 0.55, dep * 0.7, C.stoneHi, { at: [x, y + cy - L.m * 0.28, dep * 0.35] });
    if (L.rose) b.geo(ringGeo(L.rose.rr * 1.0, L.rose.rr + L.m * 0.9, +dep.toFixed(2)), C.stoneHi, { at: [x, y + L.rose.yc, 0] });
    return this;
  }
  /** Fenster mit Wimperg darüber. wim: { W, H, D, crk } */
  windowWim(x, y, w, h, n, wim = {}, opts = {}) {
    this.window(x, y, w, h, n, opts);
    const t = opts.t ?? Math.max(0.35, w * 0.09);
    const { ah, hs } = winDims(w, h);
    const wo = w + 2 * t, aho = ah + t * 1.2;
    const W = wim.W || wo + 1.2, H = wim.H || W * 1.05;
    this.wimperg(x, y, wo, hs, aho, W, H, wim.D ?? Math.max(0.75, (opts.d ?? w * 0.12) + 0.15), wim.crk ?? 3);
    return this;
  }
  wimperg(x, y, wo, hs, aho, W, H, D = 0.8, crk = 3) {
    const g = wimpergGeo(+wo.toFixed(2), +hs.toFixed(2), +aho.toFixed(2), +W.toFixed(2), +H.toFixed(2), +D.toFixed(2), crk);
    this.b.geo(g.stone, C.stoneHi, { at: [x, y, 0] });
    if (g.glow) this.b.geo(g.glow, C.stoneLo, { at: [x, y, 0] }); // Rosette im Giebelfeld (Relief)
    return this;
  }
  /** Portal mit Archivolten, Gewändefiguren, Tympanon-Relief und Bronzetür. */
  portal(x, y, w, h, D = 2.2, wim = true, statues = 3) {
    const b = this.b, g = portalGeo(w, h, D);
    b.geo(g.hi, C.stoneHi, { at: [x, y, 0] });
    b.geo(g.lo, C.stoneLo, { at: [x, y, 0] });
    const M = this.mat(x, y, 0);
    const box = (pts, cell, col, emit) => {
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), c = cellUV(cell, TA, TA2);
      this.tx.polyC(M, pts, (px, py) => [c.u0 + ((px - x0) / (x1 - x0)) * (c.u1 - c.u0), c.v0 + ((py - y0) / (y1 - y0)) * (c.v1 - c.v0)], col, emit);
    };
    box(g.tymp, TCELL.tymp, C.stoneHi, 0);
    box(g.door, TCELL.door, 0xffffff, EM.plaza);
    // warmer Lichtschein unter der Tür (Kerzenlicht von innen)
    b.box(w * 0.8, 0.18, 0.05, C.gold, { at: [x, y + 0.05, 0.36], glow: 1.4 });
    // Gewändefiguren auf den Stufen der Archivolten
    const fh = Math.min(3.4, g.hs * 0.42);
    for (let i = 0; i < statues; i++) for (const s of [-1, 1]) {
      const zz = 0.3 + ((g.D - 0.3) * (i + 0.5)) / 3, xx = s * (g.w / 2 + g.t * (i + 0.5));
      this.statue(x + xx, y + 1.2, zz + 0.25, fh, 0);
    }
    if (wim) {
      const W = g.outerW + 1.4, H = W * 1.15;
      this.wimperg(x, y, g.outerW, g.hs, g.outerA, W, H, D + 0.2, 4);
    }
    return g;
  }
  /** Blendmaßwerk (Relief-Textur) als Spitzbogenfeld knapp vor der Wand. */
  blind(x, y, w, h, col = C.stone) {
    const { ah, hs } = winDims(w, h), c = cellUV(w > 2.2 ? TCELL.blind2 : TCELL.blind, TA, TA2);
    const pts = archLine(w, hs, ah, 3).map(([px, py]) => [px, py, 0.1]);
    this.tx.polyC(this.mat(x, y, 0), pts, (px, py) => [c.u0 + (px / w + 0.5) * (c.u1 - c.u0), c.v0 + (py / h) * (c.v1 - c.v0)], col, 0);
    return this;
  }
  /** Maßwerkbrüstung (durchbrochen) von a nach c (örtlich, y = Fuß), Höhe h. */
  rail(a, c, h = 1.3, kind = 0) {
    const L = Math.hypot(c[0] - a[0], c[2] - a[2]), n = Math.max(1, Math.round(L / (h * 7.5)));
    const uv = cellUV(kind ? TCELL.rail2 : TCELL.rail, TA, TA2), M = this.mat();
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const P = (t, dy) => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t + dy, a[2] + (c[2] - a[2]) * t];
      const pts = [P(t0, 0), P(t1, 0), P(t1, h), P(t0, h)], us = [uv.u0, uv.u1, uv.u1, uv.u0], vs = [uv.v0, uv.v0, uv.v1, uv.v1];
      let j = 0;
      this.tx.polyC(M, pts, () => [us[j], vs[j++]], C.stoneHi, 0);
    }
    return this;
  }
  /** Steinfigur unter Baldachin: Sockel, schlankes Gewand, Schultern, Kopf, darüber sechseckiger Baldachin (Fuß bei x, y, z). */
  statue(x, y, z, h, rot = 0) {
    const b = this.b;
    b.push(); b.move(x, y, z); b.rotY(rot);
    b.box(h * 0.32, h * 0.07, h * 0.28, C.stoneHi);
    b.cyl(h * 0.075, h * 0.13, h * 0.58, 6, C.stone, { at: [0, h * 0.07, 0], open: true });
    b.cyl(h * 0.095, h * 0.075, h * 0.12, 6, C.stone, { at: [0, h * 0.6, 0] });
    b.sphere(h * 0.072, C.stoneHi, { at: [0, h * 0.8, 0.01], seg: 6, segH: 4 });
    b.cyl(h * 0.17, h * 0.17, h * 0.05, 6, C.stoneHi, { at: [0, h * 0.94, -h * 0.02] });
    b.cone(h * 0.155, h * 0.34, 6, C.stoneHi, { at: [0, h * 0.99, -h * 0.02] });
    b.pop();
    return this;
  }
  /** Wasserspeier: waagerecht vorstehende Spitze mit Kopf. p Fuß, (dx, dz) Richtung. */
  gargoyle(p, dx, dz, len = 2.2) {
    const F = new Faces();
    F.spike(p, [dx, -0.15, dz], 0.55, len);
    F.spike([p[0] + dx * len * 0.8, p[1] - 0.1, p[2] + dz * len * 0.8], [dx, 0.5, dz], 0.5, 0.6);
    return this.faces(F, C.stoneHi);
  }
  /** Fiale: Fuß (x, y, z), Breite s, Höhe h. */
  fiale(x, y, z, s, h, crockets = false, col = C.stoneHi) { this.b.geo(fialeGeo(crockets), col, { at: [x, y, z], scale: [s, h, s] }); return this; }
  needle(x, y, z, s, h, col = C.stoneHi, rot = Math.PI / 4) { this.b.geo(needleGeo, col, { at: [x, y, z], rot: [0, rot, 0], scale: [s * 0.7, h, s * 0.7] }); return this; }
  /** Reihe von Nadeln entlang einer Strecke (Brüstung). */
  needles(a, c, step, s, h, skip = null) {
    const L = Math.hypot(c[0] - a[0], c[2] - a[2]);
    const n = Math.max(1, Math.round(L / step));
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = a[0] + (c[0] - a[0]) * t, y = a[1] + (c[1] - a[1]) * t, z = a[2] + (c[2] - a[2]) * t;
      if (skip && skip(x, z)) continue;
      this.needle(x, y, z, s, h);
    }
    return this;
  }
  /** Fertige Flächenliste (Faces) einfügen. */
  faces(F, color, opts) { if (F.f.length) this.b.geo(F.geo(), color, opts); return this; }
}
