// Leben in der Stadt: Zug über die Hohenzollernbrücke, Schiffe auf dem Rhein, Lotsenboot, Papierschiffchen an der Boje,
// Bahnhofsuhr mit echter Zeit, Blinklichter auf den Hochpunkten, Halsbandsittiche.
// Alles wird einmal gebaut; update() verschiebt nur Matrizen und setzt Zahlen (keine neuen Objekte pro Frame).
import * as THREE from 'three';
import { lightPoints, chainPoints, canvasTex } from '../core/build.js';
import { MAP, rheinX } from './map.js';
import { EBuilder, bake } from './city_kit.js';
import { TRAIN_PATH } from './city_fill.js';

const WARM = 0xffcf8f;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

// ───────────────────────────── Halsbandsittich ─────────────────────────────
/** Ein etwa 1 m großer grüner Sittich (mit Schwanz), Füße auf (x, y, z), Blick nach yaw. Leuchtet leicht, damit man ihn nachts findet. */
export function addParakeet(b, x, y, z, yaw = 0) {
  const G = 0x52d64a, G2 = 0x2f9a3c, RED = 0xd8342c;
  b.push(); b.move(x, y, z); b.rotY(yaw);
  b.withEmit(0.55, () => {
    b.sphere(1, G, { at: [0, 0.27, 0], scale: [0.2, 0.24, 0.3], seg: 8, segH: 6 });
    b.sphere(1, G, { at: [0, 0.5, 0.2], scale: [0.15, 0.15, 0.16], seg: 8, segH: 6 });
    b.box(0.07, 0.06, 0.55, G2, { at: [0, 0.2, -0.28], rot: [-0.45, 0, 0] });
    b.box(0.05, 0.04, 0.32, 0x3fb7a0, { at: [0, 0.07, -0.62], rot: [-0.35, 0, 0] });
    for (const s of [-1, 1]) b.box(0.05, 0.22, 0.34, G2, { at: [s * 0.19, 0.18, -0.02], rot: [0.3, 0, s * 0.12] });
    b.cone(0.06, 0.12, 5, RED, { at: [0, 0.48, 0.36], rot: [Math.PI / 2 + 0.4, 0, 0] });
    b.box(0.04, 0.12, 0.04, 0x7a5a3a, { at: [-0.07, 0, 0.02] });
    b.box(0.04, 0.12, 0.04, 0x7a5a3a, { at: [0.07, 0, 0.02] });
  });
  for (const s of [-1, 1]) b.box(0.03, 0.04, 0.03, 0x101010, { at: [s * 0.13, 0.53, 0.28], emit: 0 });
  b.pop();
}

/** Kahler Winterbaum am Ufer mit Lichterkette; gibt die Spitze eines Astes zurück (Sitzplatz). */
export function addBareTree(b, x, z, lamps) {
  const BARK = 0x3a3029, SNOW = 0xdfe6f2;
  b.withEmit(0.18, () => {
    b.beam([x, 0, z], [x, 6.5, z], 0.75, BARK);
    const arms = [[0.0, 4.2, 4.2, 3.4], [1.2, 5.0, 3.9, 3.0], [2.3, 4.6, 4.4, 3.6], [3.4, 5.4, 3.6, 2.6], [4.5, 4.4, 4.0, 3.2], [5.5, 5.8, 3.4, 2.4]];
    for (const [a, y0, len, up] of arms) {
      const ex = x + Math.cos(a) * len, ez = z + Math.sin(a) * len, ey = y0 + up;
      b.beam([x, y0, z], [ex, ey, ez], 0.32, BARK);
      b.beam([ex, ey, ez], [ex + Math.cos(a + 0.6) * 1.6, ey + 1.4, ez + Math.sin(a + 0.6) * 1.6], 0.16, BARK);
      b.beam([ex, ey, ez], [ex + Math.cos(a - 0.5) * 1.4, ey + 1.0, ez + Math.sin(a - 0.5) * 1.4], 0.16, BARK);
      b.box(0.5, 0.1, 0.5, SNOW, { at: [ex, ey + 0.05, ez], rot: [0, a, 0], emit: 0.1 });
      for (let k = 1; k <= 4; k++) {
        const t = k / 4.5;
        lamps.push({ x: x + (ex - x) * t, y: y0 + (ey - y0) * t - 0.25, z: z + (ez - z) * t, color: k % 2 ? 0xffd88a : 0xfff2d0, size: 0.45, twinkle: 0.3 });
      }
    }
    b.beam([x, 6.5, z], [x + 0.4, 10.5, z - 0.3], 0.3, BARK);
  });
  // Sitzplatz: Ende des Astes Richtung Fluss (a = 0, also +x)
  return new THREE.Vector3(x + Math.cos(0) * 4.2, 4.2 + 3.4, z);
}

// ───────────────────────────── Zug ─────────────────────────────
function wagonModel() {
  const b = new EBuilder();
  const L = 25.6;
  b.box(2.2, 0.9, 3.2, 0x1c1d22, { at: [0, 0.1, L / 2 - 4] });
  b.box(2.2, 0.9, 3.2, 0x1c1d22, { at: [0, 0.1, -L / 2 + 4] });
  b.withEmit(0.22, () => {
    b.box(3.0, 3.3, L, 0xdadde2, { at: [0, 0.9, 0] });
    b.box(3.04, 0.45, L - 0.2, 0xc0392b, { at: [0, 1.25, 0] });
    b.box(2.5, 0.35, L - 1, 0x9aa0a8, { at: [0, 4.2, 0] });
  });
  b.box(3.08, 1.05, L - 2.4, 0xffd9a0, { at: [0, 2.35, 0], glow: 1.15 });
  b.box(1.6, 1.0, 3.1, 0xfff4e0, { at: [0, 2.4, 0], glow: 0.5, scale: [1, 1, 1] });
  return bake(b, null, { name: 'zugwagen' });
}

/** Tabelle der Gleislinie nach Bogenlänge: x, y, z, Gierwinkel, Neigung. */
function trackTable(step = 2) {
  const curve = new THREE.CatmullRomCurve3(TRAIN_PATH.map((p) => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal');
  const len = curve.getLength();
  const n = Math.ceil(len / step);
  const T = new Float32Array((n + 1) * 5);
  const p = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    curve.getPointAt(u, p); curve.getTangentAt(u, t);
    T.set([p.x, p.y, p.z, Math.atan2(t.x, t.z), -Math.atan2(t.y, Math.hypot(t.x, t.z))], i * 5);
  }
  return { T, n, len, step: len / n };
}

// ───────────────────────────── Schiffe ─────────────────────────────
/** Umriss eines Rumpfes (Draufsicht), Bug bei +z. */
function hullOutline(L, B, bow = 0.16) {
  const h = L / 2, w = B / 2;
  return [[-w, -h], [w, -h], [w, h - L * bow], [w * 0.55, h - L * bow * 0.3], [0, h], [-w * 0.55, h - L * bow * 0.3], [-w, h - L * bow]];
}
function hull(b, L, B, y0, y1, col, stripe) {
  const pts = hullOutline(L, B).map(([x, z]) => [x, -z]);
  b.extrude(pts, y1 - y0, col, { at: [0, (y0 + y1) / 2, 0], rot: [-Math.PI / 2, 0, 0] });
  if (stripe) b.extrude(hullOutline(L + 0.3, B + 0.3).map(([x, z]) => [x, -z]), 0.45, stripe, { at: [0, y1 - 0.35, 0], rot: [-Math.PI / 2, 0, 0], emit: 0.3 });
}
function navLights(b, L, B, y) {
  b.box(0.3, 0.3, 0.3, 0xff3020, { at: [B / 2 - 0.2, y, L * 0.18], glow: 1.6 });
  b.box(0.3, 0.3, 0.3, 0x30ff60, { at: [-B / 2 + 0.2, y, L * 0.18], glow: 1.6 });
  b.box(0.3, 0.3, 0.3, 0xfff4e0, { at: [0, y, -L / 2 + 0.5], glow: 1.4 });
}
/** Leuchtpunkte eines Schiffs: Positionslichter (Backbord rot = lokal +x, Steuerbord grün), Topplicht, Hecklicht, Bugscheinwerfer. */
function navPoints(L, B, y, mastY, mastZ) {
  return [
    { x: B / 2 - 0.1, y, z: L * 0.18, color: 0xff2a1a, size: 1.5, intensity: 1.7, twinkle: 0 },
    { x: -B / 2 + 0.1, y, z: L * 0.18, color: 0x2aff6a, size: 1.5, intensity: 1.7, twinkle: 0 },
    { x: 0, y: mastY, z: mastZ, color: 0xfff6e8, size: 1.7, intensity: 1.6, twinkle: 0 },
    { x: 0, y: y - 0.6, z: -L / 2 + 0.4, color: 0xfff0d8, size: 1.1, intensity: 1.2, twinkle: 0 },
    { x: 0, y: 3.2, z: L / 2 - 1.2, color: 0xe8f0ff, size: 3.2, intensity: 2.2, twinkle: 0.04 },
  ];
}
/** Kabinenfenster als einzelne Leuchtflächen an beiden Bordwänden (x = ±xs), überwiegend warm, einige dunkel oder bunt. */
const CABIN = [0xffd08a, 0xffc070, 0xffe0aa, 0xffb45c, 0xfff0d0, 0xffd08a, 0xffc070, 0x9ec4ff, 0xff8a6a];
function windowRow(b, xs, y0, y1, z0, z1, step, frac, seed) {
  let i = 0;
  for (let z = z0; z + step * frac <= z1 + 0.01; z += step, i++) {
    const hsh = Math.abs(Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453) % 1;
    const za = z, zb = z + step * frac;
    for (const sx of [-1, 1]) {
      const x = sx * xs;
      const dark = hsh < 0.12;
      const c = dark ? 0x1a2030 : CABIN[((hsh * 977 + sx) | 0) % CABIN.length];
      const o = dark ? { emit: 0 } : { glow: 0.85 + ((hsh * 31) % 1) * 0.5 };
      if (sx > 0) b.quad([x, y0, zb], [x, y0, za], [x, y1, za], [x, y1, zb], c, o);
      else b.quad([x, y0, za], [x, y0, zb], [x, y1, zb], [x, y1, za], c, o);
    }
  }
}

/** Flusskreuzer mit Lichterkette über die ganze Länge */
function cruiseShip() {
  const b = new EBuilder();
  const L = 110, B = 11.4;
  hull(b, L, B, -1.6, 3.0, 0x1d2b45, 0xe8ecf0);
  b.withEmit(0.28, () => {
    b.box(10.2, 2.6, 82, 0xe8ecf0, { at: [0, 3.0, -6] });
    b.box(9.6, 2.4, 70, 0xe3e7ec, { at: [0, 5.6, -8] });
    b.box(10.8, 2.3, 6, 0xf0f2f5, { at: [0, 8.0, 26] });
    b.box(9.8, 0.25, 72, 0x9aa3ad, { at: [0, 8.0, -8] });
  });
  // zwei Fensterreihen (Kabinen), Panoramafenster der Brücke, Restaurant am Heck
  windowRow(b, 5.12, 3.6, 4.9, -46, 34, 2.4, 0.62, 1);
  windowRow(b, 4.82, 6.2, 7.4, -42, 26, 2.2, 0.7, 2);
  b.box(10.9, 1.0, 5.2, 0xd8e8ff, { at: [0, 8.8, 26], glow: 0.9 });
  b.box(9.2, 1.6, 0.2, 0xffd59a, { at: [0, 3.9, -47.1], glow: 1.0 });
  b.beam([0, 10.3, 27], [0, 14.2, 27], 0.25, 0x9aa3ad);
  navLights(b, L, B, 9.4);
  const g = bake(b, null, { name: 'schiff-kreuzer' });
  // Lichterkette: Bug → Mast → Heck, dazu die Relingkanten beider Decks
  const C = [0xffd27a, 0xff5a4a, 0x7cff8a, 0x6aa8ff, 0xfff0c0];
  const pts = [
    ...chainPoints([0, 3.4, 54], [0, 14.2, 27], 22, 0.8),
    ...chainPoints([0, 14.2, 27], [0, 8.6, -48], 44, 1.6),
    ...chainPoints([4.9, 8.4, 24], [4.9, 8.4, -44], 30, 0),
    ...chainPoints([-4.9, 8.4, 24], [-4.9, 8.4, -44], 30, 0),
    ...chainPoints([5.3, 5.75, 34], [5.3, 5.75, -46], 34, 0),
    ...chainPoints([-5.3, 5.75, 34], [-5.3, 5.75, -46], 34, 0),
  ];
  pts.forEach((p, i) => { p.color = C[i % C.length]; p.size = 0.55; });
  const chain = lightPoints([...pts, ...navPoints(L, B, 9.4, 14.4, 27)], { twinkle: 0.35, speed: 2.4 });
  chain.name = 'schiff-lichterkette';
  return { model: g, extra: chain, length: L, height: 14.5, beam: B, glow: 1.2 };
}

/** Lastkahn mit Containern */
function barge() {
  const b = new EBuilder();
  const L = 100, B = 11;
  hull(b, L, B, -1.6, 2.6, 0x1a1c22, 0x8c2a24);
  const CC = [0x7d3b34, 0x2f5f86, 0x9a7a3a, 0x3f6e4e, 0x8a8f96, 0xa35a2a, 0x4b4f7a];
  let k = 0;
  for (let z = -26; z <= 36; z += 6.4) for (const x of [-2.6, 2.6]) for (let lv = 0; lv < (z > 30 ? 1 : 2); lv++) {
    b.box(5.0, 2.55, 6.1, CC[(k++ * 5 + lv * 3) % CC.length], { at: [x, 2.6 + lv * 2.6, z], emit: 0.12 });
  }
  b.withEmit(0.25, () => {
    b.box(8.4, 3.2, 7, 0xe8ecf0, { at: [0, 2.6, -40] });
    b.box(6.2, 2.6, 4.4, 0xe8ecf0, { at: [0, 5.8, -41] });
  });
  windowRow(b, 4.22, 3.6, 4.6, -43.2, -37, 1.6, 0.66, 3);
  b.box(6.3, 1.1, 4.5, 0xd8e8ff, { at: [0, 7.0, -41], glow: 0.9 });
  b.beam([0, 8.4, -42], [0, 11.5, -42], 0.2, 0x9aa3ad);
  b.beam([0, 2.6, 46], [0, 7.5, 46], 0.18, 0x9aa3ad);
  navLights(b, L, B, 8.8);
  // Lichterkette vom Bugmast zum Steuerhaus, Deckslampen über den Containern
  const C = [0xffd27a, 0xfff0c0, 0xffb347];
  const pts = [...chainPoints([0, 7.5, 46], [0, 11.4, -42], 56, 1.4), ...chainPoints([0, 7.5, 46], [0, 2.9, 49], 6, 0)];
  pts.forEach((p, i) => { p.color = C[i % C.length]; p.size = 0.5; });
  for (let z = -24; z <= 36; z += 12) pts.push({ x: 0, y: 8.0, z, color: 0xffe2b0, size: 0.9, intensity: 1.1, twinkle: 0 });
  const lights = lightPoints([...pts, ...navPoints(L, B, 8.8, 11.6, -42)], { twinkle: 0.3, speed: 2.0 });
  lights.name = 'schiff-lichter';
  return { model: bake(b, null, { name: 'schiff-kahn' }), extra: lights, length: L, height: 12, beam: B, glow: 0.8 };
}

/** Kleines Ausflugsschiff mit Panoramafenstern */
function excursionBoat() {
  const b = new EBuilder();
  const L = 56, B = 9.2;
  hull(b, L, B, -1.4, 2.2, 0xf0f2f5, 0x2a4f8a);
  b.withEmit(0.28, () => {
    b.box(8.4, 2.8, 40, 0xf0f2f5, { at: [0, 2.2, -4] });
    b.box(8.0, 0.25, 40, 0x9aa3ad, { at: [0, 5.0, -4] });
    b.box(5.4, 2.2, 5, 0xf0f2f5, { at: [0, 5.0, 12] });
  });
  windowRow(b, 4.27, 2.8, 4.6, -23, 15, 2.0, 0.82, 4);
  b.box(5.5, 0.9, 5.1, 0xd8e8ff, { at: [0, 6.0, 12], glow: 0.9 });
  b.beam([0, 7.2, 13], [0, 10.2, 13], 0.2, 0x9aa3ad);
  navLights(b, L, B, 7.6);
  // bunte Lichterkette Bug → Mast → Heck und an der Reling des Oberdecks
  const C = [0xffd27a, 0xff5a4a, 0x7cff8a, 0x6aa8ff, 0xffc0f0, 0xfff0c0];
  const pts = [
    ...chainPoints([0, 2.6, 27], [0, 10.2, 13], 16, 0.6), ...chainPoints([0, 10.2, 13], [0, 5.4, -26], 30, 1.2),
    ...chainPoints([3.9, 5.6, 15], [3.9, 5.6, -24], 20, 0), ...chainPoints([-3.9, 5.6, 15], [-3.9, 5.6, -24], 20, 0),
  ];
  pts.forEach((p, i) => { p.color = C[i % C.length]; p.size = 0.5; });
  const lights = lightPoints([...pts, ...navPoints(L, B, 7.6, 10.4, 13)], { twinkle: 0.35, speed: 2.6 });
  lights.name = 'schiff-lichter';
  return { model: bake(b, null, { name: 'schiff-ausflug' }), extra: lights, length: L, height: 10.5, beam: B, glow: 1.0 };
}

/** Lotsenboot (vertäut, schaukelt) */
function pilotBoat() {
  const b = new EBuilder();
  const L = 13, B = 4.2;
  hull(b, L, B, -0.8, 1.3, 0x22252c, 0xd8342c);
  b.withEmit(0.3, () => {
    b.box(3.4, 2.0, 4.6, 0xeef0f3, { at: [0, 1.3, 0.6] });
    b.box(3.6, 0.2, 4.8, 0xd8342c, { at: [0, 3.3, 0.6] });
  });
  b.box(3.46, 0.8, 4.0, WARM, { at: [0, 2.2, 0.6], glow: 1.0 });
  b.beam([0, 3.5, 0], [0, 6.0, 0], 0.15, 0xb0b8c0);
  b.box(0.35, 0.35, 0.35, 0xfff4e0, { at: [0, 6.0, 0], glow: 1.6 });
  b.box(0.3, 0.3, 0.3, 0xff3020, { at: [0, 5.3, 0.1], glow: 1.4 });
  return bake(b, null, { name: 'lotsenboot' });
}

/** Boje und Papierschiffchen mit Teelicht (ein Stück, schaukelt gemeinsam). Ursprung = Papierschiffchen. */
function buoyAndBoat() {
  const b = new EBuilder();
  // Papierschiffchen: Rumpf aus zwei schrägen Seiten, Segel in der Mitte, Papierweiß
  const P = 0xf6f2e6, L = 2.4, Lb = 1.2, H = 0.55, W = 0.5;
  b.withEmit(0.45, () => {
    for (const s of [-1, 1]) {
      const a = [-L / 2, H, 0], bb = [L / 2, H, 0], c = [Lb / 2, 0, s * W], d = [-Lb / 2, 0, s * W];
      b.quad(d, c, bb, a, P);
      b.quad(a, bb, c, d, 0xe6e0d0);
    }
    b.tri([-0.55, H, 0], [0.55, H, 0], [0, H + 0.95, 0], P);
    b.tri([0.55, H, 0], [-0.55, H, 0], [0, H + 0.95, 0], 0xe6e0d0);
    b.quad([-Lb / 2, 0.02, -W], [Lb / 2, 0.02, -W], [Lb / 2, 0.02, W], [-Lb / 2, 0.02, W], 0xd8d2c0);
  });
  b.box(0.12, 0.1, 0.12, 0xffd27a, { at: [0.75, 0.05, 0], glow: 2.2 });
  // Fahrwasser-Boje (rot, Kegel) 3,5 m daneben
  b.withEmit(0.35, () => {
    b.cyl(0.9, 1.1, 1.0, 10, 0xc0392b, { at: [0, -0.4, 3.5] });
    b.cone(0.85, 1.9, 10, 0xc0392b, { at: [0, 0.6, 3.5] });
    b.box(0.86, 0.35, 0.86, 0xeef0f3, { at: [0, 1.0, 3.5] });
  });
  return bake(b, null, { name: 'papierschiffchen' });
}

// ───────────────────────────── Bahnhofsuhr ─────────────────────────────
function clockFace() {
  const S = 128;
  let ctx2 = null;
  const tex = canvasTex(S, S, (c) => { ctx2 = c; });
  const draw = (h, m, s) => {
    const c = ctx2, r = S / 2;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#f6f3ea'; c.fillRect(0, 0, S, S);
    c.translate(r, r);
    c.fillStyle = '#16181d';
    for (let i = 0; i < 60; i++) {
      const big = i % 5 === 0;
      c.save(); c.rotate((i / 60) * Math.PI * 2);
      c.fillRect(big ? -3 : -1, -r + 5, big ? 6 : 2, big ? 15 : 5);
      c.restore();
    }
    const hand = (a, w, l, back, col) => { c.save(); c.rotate(a); c.fillStyle = col; c.fillRect(-w / 2, -l, w, l + back); c.restore(); };
    hand(((h % 12) + m / 60) / 12 * Math.PI * 2, 7, r * 0.52, 10, '#16181d');
    hand((m + s / 60) / 60 * Math.PI * 2, 5, r * 0.8, 12, '#16181d');
    hand((s / 60) * Math.PI * 2, 2, r * 0.78, 16, '#c0392b');
    c.fillStyle = '#16181d'; c.beginPath(); c.arc(0, 0, 4, 0, Math.PI * 2); c.fill();
    tex.needsUpdate = true;
  };
  return { tex, draw };
}

// ───────────────────────────── Zusammenbau ─────────────────────────────
/**
 * Baut das Leben in die Gruppe. spots wird ergänzt (ships, paperBoat). blinks: [{x,y,z}] der Wahrzeichen.
 * Rückgabe: { update(dt, time), tris, calls }
 */
export function createLife(group, spots, mat, blinks) {
  const objs = [];
  let tris = 0;
  const add = (o) => { group.add(o); objs.push(o); return o; };

  // ── Zug: 6 Wagen als Instanzen ──
  const wagon = wagonModel();
  const WAGONS = 6, GAP = 26.2;
  const train = new THREE.InstancedMesh(wagon.children[0].geometry, mat, WAGONS);
  train.name = 'zug';
  train.frustumCulled = false;
  train.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  add(train);
  tris += wagon.userData.tris * WAGONS;
  const track = trackTable(2);
  const sMin = GAP * (WAGONS - 1) + 14, sMax = track.len - 14;
  const trip = sMax - sMin, tripT = trip / 15 + 5, wait = 9;
  const cycle = 2 * (tripT + wait);
  const sample = (s, out) => {
    const f = Math.min(track.n - 1e-4, Math.max(0, s / track.step)), i = Math.floor(f), u = f - i, T = track.T;
    for (let k = 0; k < 5; k++) out[k] = T[i * 5 + k] + (T[(i + 1) * 5 + k] - T[i * 5 + k]) * u;
    return out;
  };
  const tmp = new Float32Array(5);
  const smoother = (x) => x * x * x * (x * (x * 6 - 15) + 10);
  const placeTrain = (time) => {
    const c = ((time % cycle) + cycle) % cycle;
    let head;
    if (c < wait) head = sMin;
    else if (c < wait + tripT) head = sMin + trip * smoother((c - wait) / tripT);
    else if (c < 2 * wait + tripT) head = sMax;
    else head = sMax - trip * smoother((c - 2 * wait - tripT) / tripT);
    for (let i = 0; i < WAGONS; i++) {
      sample(head - i * GAP, tmp);
      _p.set(tmp[0], tmp[1], tmp[2]);
      _q.setFromEuler(_e.set(tmp[4], tmp[3], 0));
      train.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    train.instanceMatrix.needsUpdate = true;
  };
  placeTrain(0);

  // ── Schiffe auf einem Rundkurs: nordwärts auf der Ostspur, südwärts auf der Westspur, Wenden an den Enden ──
  const LANE = 28, Z0 = -560, Z1 = 1350, R = LANE;
  const straight = Z1 - Z0, loop = 2 * straight + 2 * Math.PI * R;
  const shipPos = (d, out) => {
    // out = [x, z, yaw]
    d = ((d % loop) + loop) % loop;
    if (d < straight) { const z = Z1 - d; out[0] = rheinX(z) + LANE; out[1] = z; out[2] = Math.PI; return out; }
    d -= straight;
    if (d < Math.PI * R) { const a = d / R; out[0] = rheinX(Z0) + Math.cos(a) * R; out[1] = Z0 - Math.sin(a) * R; out[2] = Math.PI + a; return out; }
    d -= Math.PI * R;
    if (d < straight) { const z = Z0 + d; out[0] = rheinX(z) - LANE; out[1] = z; out[2] = 0; return out; }
    d -= straight;
    const a = d / R; out[0] = rheinX(Z1) - Math.cos(a) * R; out[1] = Z1 + Math.sin(a) * R; out[2] = a;
    return out;
  };
  const SPEED = 4.2;
  const defs = [cruiseShip(), barge(), excursionBoat()];
  // Startabstände: der Kreuzer fährt zu Beginn nordwärts vor der Altstadt, der Kahn südwärts Richtung Hafen, das Ausflugsschiff im Norden
  const start = [Z1 - 260, straight + Math.PI * R + (420 - Z0), Z1 + 350];
  const ships = defs.map((d, i) => {
    const g = new THREE.Group();
    g.name = 'schiff-' + i;
    const mesh = d.model.children[0];
    mesh.material = mat;
    g.add(mesh);
    if (d.extra) g.add(d.extra);
    tris += d.model.userData.tris;
    add(g);
    const spot = { pos: new THREE.Vector3(), length: d.length, height: d.height, yaw: 0, beam: d.beam, glow: d.glow };
    spots.ships.push(spot);
    return { g, d0: start[i], spot, phase: i * 1.7 };
  });
  const sp = [0, 0, 0];
  const placeShips = (time) => {
    for (const s of ships) {
      shipPos(s.d0 + time * SPEED, sp);
      const bob = Math.sin(time * 0.9 + s.phase) * 0.06;
      s.g.position.set(sp[0], MAP.waterY + bob, sp[1]);
      s.g.rotation.set(Math.sin(time * 0.7 + s.phase) * 0.006, sp[2], Math.sin(time * 0.53 + s.phase) * 0.01);
      s.spot.pos.set(sp[0], MAP.waterY, sp[1]);
      s.spot.yaw = sp[2];
    }
  };
  placeShips(0);

  // ── Lotsenboot an der Kaimauer, Papierschiffchen an der Fahrwasserboje (südlich der Deutzer Brücke, Altstadtseite) ──
  const pilot = pilotBoat();
  pilot.children[0].material = mat;
  pilot.position.set(rheinX(560) - MAP.rhein.width / 2 + 3.1, MAP.waterY, 560);
  add(pilot);
  tris += pilot.userData.tris;
  const paper = buoyAndBoat();
  paper.children[0].material = mat;
  paper.position.set(374, MAP.waterY + 0.02, 586);
  paper.rotation.y = 0.5;
  add(paper);
  tris += paper.userData.tris;
  spots.paperBoat = new THREE.Vector3(374, MAP.waterY + 0.6, 586);
  blinks.push({ x: 374 + Math.sin(0.5) * 3.5, y: MAP.waterY + 2.8, z: 586 + Math.cos(0.5) * 3.5 });

  // ── Bahnhofsuhr ──
  const clock = clockFace();
  const tz = new Date().getTimezoneOffset() * 60;
  const face = new THREE.Mesh(new THREE.CircleGeometry(2.55, 28), new THREE.MeshBasicMaterial({ map: clock.tex, color: 0xeeeeee, toneMapped: true, fog: true }));
  face.name = 'bahnhofsuhr';
  face.position.copy(spots.stationClock).add(new THREE.Vector3(0, 0, 0.05));
  face.updateMatrix();
  face.matrixAutoUpdate = false;
  add(face);
  tris += 28;
  let lastSec = -1;
  const tickClock = () => {
    const sec = Math.floor(Date.now() / 1000 - tz);
    if (sec === lastSec) return;
    lastSec = sec;
    const s = sec % 60, m = Math.floor(sec / 60) % 60, h = Math.floor(sec / 3600) % 24;
    clock.draw(h, m, s);
  };
  tickClock();

  // ── Blinklichter (rot, im Takt) ──
  const blink = lightPoints(blinks.map((p) => ({ ...p, color: 0xff2a1a, size: 2.6, twinkle: 0 })), { dimmable: true });
  blink.name = 'blinklichter';
  add(blink);

  return {
    tris,
    calls: 1 + ships.length + defs.filter((d) => d.extra).length + 4,
    update(dt, time) {
      placeTrain(time);
      placeShips(time);
      pilot.position.y = MAP.waterY + Math.sin(time * 1.3) * 0.12;
      pilot.rotation.z = Math.sin(time * 0.9) * 0.05;
      pilot.rotation.x = Math.sin(time * 0.7 + 1) * 0.025;
      paper.position.y = MAP.waterY + 0.02 + Math.sin(time * 1.7 + 2) * 0.07;
      paper.rotation.z = Math.sin(time * 1.1) * 0.06;
      tickClock();
      const ph = time % 1.4;
      blink.userData.level.value = ph < 0.18 ? 1.6 : ph < 0.32 ? 0.5 : 0.04;
    },
  };
}
