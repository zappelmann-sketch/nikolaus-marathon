// Füllbebauung der Stadt: Bezirke, Straßenraster, Blockränder, freie Zonen, Kappung unter den Flugrouten, Höhenraster.
// Alles aus festem Seed – die Stadt sieht bei jedem gleich aus.
import { MAP, rheinX, routeCurve, starRoute } from './map.js';
import { RNG, clamp, smoothstep } from '../core/util.js';
import { polyDist } from './city_kit.js';

const D2R = Math.PI / 180;
/** Fester Zufallswert 0..1 aus einer Lage (berührt den Haus-Zufall nicht). */
export function hash2(x, z) { const k = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return k - Math.floor(k); }
/** Kölner Ringe: Halbkreis um die Altstadt. Das Hahnentor steht darauf, der MediaPark knapp außerhalb. */
export const RING = { x: 300, z: 250, r: 1120, half: 20 };

/** Gleise: vom Hauptbahnhof über die Hohenzollernbrücke nach Deutz (x, y, z). Der Zug fährt diese Linie ab. */
export const TRAIN_PATH = [[-34, 8, -170], [60, 8, -170], [118, 8, -170], [170, 11.5, -164], [222, 17, -146], [262, 21.5, -126], [295, 24, -116],
  [545, 24, -116], [590, 24, -116], [640, 22, -116], [700, 20, -116]];
/** Gleisfeld nach Westen (nur Boden) */
export const RAIL_WEST = [[-34, -175], [-260, -300], [-420, -520], [-560, -700], [-700, -850], [-900, -1100]];
/** Große Straßen (Lampenreihen, keine Häuser) */
export const AVENUES = [
  { pts: [[296, 480], [100, 477], [-120, 455], [-330, 420], [-520, 400]], half: 13 },          // Ost-West-Achse
  { pts: [[-195, -900], [-172, -400], [-152, 0], [-124, 400], [-92, 800], [-64, 1450]], half: 11 }, // Nord-Süd-Fahrt
  { pts: [[548, 480], [1100, 466]], half: 11 },                                                // Deutzer Freiheit
  { pts: [[542, 900], [1100, 934]], half: 10 },
  { pts: [[288, 900], [-40, 925], [-400, 968]], half: 10 },
  { pts: [[-990, 200], [-1400, 150]], half: 14 },                                              // Aachener Straße
  { pts: [[548, -116], [1100, -150]], half: 14 },                                              // Gleise Deutz → Osten
];
export const PARKS = [
  { kind: 'rect', x0: 568, x1: 700, z0: -900, z1: -470, name: 'Rheinpark' },
  { kind: 'circle', x: -150, z: 1160, r: 120, name: 'Volksgarten' },
  { kind: 'circle', x: -900, z: -90, r: 85, name: 'Stadtgarten' },
];
const LM_BOXES = [
  [160, 252, 278, 332],      // Groß St. Martin
  [66, 128, 276, 324],       // Rathaus
  [-545, -378, 285, 380],    // St. Aposteln mit Neumarkt
  [590, 722, -156, -72],     // Bahnhof Deutz
  [128, 272, -110, -14],     // Museum und Platz zwischen Dom und Rhein
  [728, 1012, -724, -176],   // Messehallen
];
const LM_CIRCLES = [
  [-735, -540, 46], [-1150, -420, 38], [640, -40, 48], [830, 400, 112], [700, -420, 32], [-820, 300, 44],
];

// ───────────────────────────── Raster (8 m) für Höhen und Kappung ─────────────────────────────
export class Grid {
  constructor(cs = 8, fill = 0) {
    const B = MAP.bounds;
    this.cs = cs; this.x0 = B.x0; this.z0 = B.z0;
    this.nx = Math.ceil((B.x1 - B.x0) / cs); this.nz = Math.ceil((B.z1 - B.z0) / cs);
    this.data = new Float32Array(this.nx * this.nz).fill(fill);
  }
  index(x, z) {
    const i = Math.floor((x - this.x0) / this.cs), j = Math.floor((z - this.z0) / this.cs);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
  }
  get(x, z) { const k = this.index(x, z); return k < 0 ? 0 : this.data[k]; }
  /** gedrehtes Rechteck (Mitte x,z; Breite w entlang der lokalen x-Achse; Drehung rot um y) auf Höhe h anheben */
  rect(x, z, w, d, rot, h, pad = 2) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const ex = (Math.abs(c) * w + Math.abs(s) * d) / 2 + pad, ez = (Math.abs(s) * w + Math.abs(c) * d) / 2 + pad;
    const cs = this.cs;
    const i0 = Math.max(0, Math.floor((x - ex - this.x0) / cs)), i1 = Math.min(this.nx - 1, Math.floor((x + ex - this.x0) / cs));
    const j0 = Math.max(0, Math.floor((z - ez - this.z0) / cs)), j1 = Math.min(this.nz - 1, Math.floor((z + ez - this.z0) / cs));
    const hw = w / 2 + pad, hd = d / 2 + pad;
    for (let j = j0; j <= j1; j++) {
      const cz = this.z0 + (j + 0.5) * cs - z;
      for (let i = i0; i <= i1; i++) {
        const cx = this.x0 + (i + 0.5) * cs - x;
        // in lokale Koordinaten drehen (rotation.y = rot: lokal x → Welt (cos, -sin))
        const lx = cx * c - cz * s, lz = cx * s + cz * c;
        if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) { const k = j * this.nx + i; if (this.data[k] < h) this.data[k] = h; }
      }
    }
  }
  circle(x, z, r, h, fn = null) {
    const cs = this.cs;
    const i0 = Math.max(0, Math.floor((x - r - this.x0) / cs)), i1 = Math.min(this.nx - 1, Math.floor((x + r - this.x0) / cs));
    const j0 = Math.max(0, Math.floor((z - r - this.z0) / cs)), j1 = Math.min(this.nz - 1, Math.floor((z + r - this.z0) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = this.x0 + (i + 0.5) * cs - x, dz = this.z0 + (j + 0.5) * cs - z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > r) continue;
      const v = fn ? fn(d) : h;
      const k = j * this.nx + i;
      if (this.data[k] < v) this.data[k] = v;
    }
  }
}

/** Kappungsraster: höchste erlaubte Oberkante je Zelle (Flugrouten: 28 m seitlich nichts über Routenhöhe − 14 m). */
export function buildCaps() {
  const cap = new Grid(8, 9999);
  const routes = [...Object.values(MAP.routes), starRoute()];
  const R = 28 + 6;
  for (const r of routes) {
    const curve = routeCurve(r);
    const n = Math.max(8, Math.ceil(curve.getLength() / 4));
    for (const p of curve.getSpacedPoints(n)) {
      const lim = p.y - 14;
      const cs = cap.cs;
      const i0 = Math.max(0, Math.floor((p.x - R - cap.x0) / cs)), i1 = Math.min(cap.nx - 1, Math.floor((p.x + R - cap.x0) / cs));
      const j0 = Math.max(0, Math.floor((p.z - R - cap.z0) / cs)), j1 = Math.min(cap.nz - 1, Math.floor((p.z + R - cap.z0) / cs));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dx = cap.x0 + (i + 0.5) * cs - p.x, dz = cap.z0 + (j + 0.5) * cs - p.z;
        if (dx * dx + dz * dz > R * R) continue;
        const k = j * cap.nx + i;
        if (cap.data[k] > lim) cap.data[k] = lim;
      }
    }
  }
  // Abflugschneise am MediaPark: 60 m breit, die ersten 200 m nichts über 6 m
  const m = MAP.markets.mediapark, L = m.launchDir;
  for (let t = 0; t <= 230; t += 4) for (let s = -34; s <= 34; s += 4) {
    const x = m.hook.x + L[0] * t - L[2] * s, z = m.hook.z + L[2] * t + L[0] * s;
    const k = cap.index(x, z);
    if (k >= 0 && cap.data[k] > 6) cap.data[k] = 6;
  }
  return cap;
}

// ───────────────────────────── Freie Zonen ─────────────────────────────
const MK = Object.values(MAP.markets);
/** true, wenn an der Stelle kein Füllhaus stehen darf. */
export function blocked(x, z) {
  const rx = rheinX(z);
  if (x > rx - 125 - 34 && x < rx + 125 + 30) return true;               // Rhein, Promenade, Ufer
  for (const m of MK) { const dx = x - m.x, dz = z - m.z; if (dx * dx + dz * dz < (m.clear + 6) ** 2) return true; }
  if (x > -118 && x < 132 && z > -79 && z < 79) return true;             // Dom und Domplatte (40 m)
  if (x > -50 && x < 130 && z > -230 && z < -76) return true;            // Hauptbahnhof und Vorplatz
  if (x > 100 && x < 300 && z > -200 && z < -90 && polyDist(x, z, TRAIN_PATH.map((p) => [p[0], p[2]])) < 22) return true;
  if (x < 0 && z < -100 && polyDist(x, z, RAIL_WEST) < 22) return true;
  for (const c of MAP.clear) if (polyDist(x, z, c.pts) < c.half) return true;
  const dr = Math.hypot(x - RING.x, z - RING.z) - RING.r;
  if (Math.abs(dr) < RING.half) return true;
  for (const a of AVENUES) if (polyDist(x, z, a.pts) < a.half) return true;
  for (const b of LM_BOXES) if (x > b[0] && x < b[1] && z > b[2] && z < b[3]) return true;
  for (const c of LM_CIRCLES) { const dx = x - c[0], dz = z - c[1]; if (dx * dx + dz * dz < c[2] * c[2]) return true; }
  for (const p of PARKS) {
    if (p.kind === 'rect') { if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return true; }
    else { const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz < p.r * p.r) return true; }
  }
  return false;
}

// ───────────────────────────── Bezirke ─────────────────────────────
const PAL_ALT = [0xd98c6a, 0xe2b45a, 0x8fb8a2, 0xcf8a86, 0x86a6c8, 0xeadcb4, 0xc4a0c8, 0xb8603f, 0xf0c890, 0x9fc0b8, 0xd6a070, 0xe6e0d0];
const PAL_INNEN = [0xb9ad98, 0xa89c88, 0xc4b59a, 0x9c8f7d, 0xb7a58c, 0x8f8a84, 0xa3988a, 0xc8bca6, 0x8e7f6e];
const PAL_NEU = [0xa09080, 0x8a7d70, 0xb0a18c, 0x7d6f63, 0x9a8878, 0xb8a890, 0x86786c];
const PAL_DEUTZ = [0x9a9a96, 0xb0a898, 0x8c8478, 0xa8a090, 0xbcb4a6, 0x7e8088];
const ROOF_SNOW = [0xd6deee, 0xc8d2e6, 0xbcc8de, 0xdfe4ef];
const ROOF_DARK = [0x5f6678, 0x6a6470, 0x56606e];

export const DISTRICTS = {
  alt: { ang: -3, cw: 44, cd: 34, street: 8, w: [6, 9.5], d: [9, 12], fl: [3, 5], roof: { front: 0.85, street: 0.15 }, pal: PAL_ALT, mode: 4, lit: [0.35, 0.62], lamp: 0xffdcae },
  nord: { ang: -11, cw: 86, cd: 70, street: 13, w: [13, 24], d: [12, 14], fl: [4, 6], roof: { street: 0.7, flat: 0.3 }, pal: PAL_INNEN, mode: 2, lit: [0.28, 0.5], lamp: 0xffa64c },
  innen: { ang: 13, cw: 96, cd: 78, street: 14, w: [14, 26], d: [12, 15], fl: [4, 6], roof: { street: 0.72, flat: 0.28 }, pal: PAL_INNEN, mode: 2, lit: [0.3, 0.55], lamp: 0xffa64c },
  sued: { ang: 5, cw: 88, cd: 72, street: 13, w: [12, 22], d: [12, 14], fl: [4, 5], roof: { street: 0.85, flat: 0.15 }, pal: PAL_NEU, mode: 2, lit: [0.3, 0.55], lamp: 0xffc070 },
  neu: { ang: 24, cw: 112, cd: 88, street: 16, w: [14, 28], d: [12, 15], fl: [3, 5], roof: { street: 0.8, flat: 0.2 }, pal: PAL_NEU, mode: 2, lit: [0.25, 0.5], lamp: 0xffa64c },
  deutz: { ang: -2, cw: 74, cd: 62, street: 12, w: [12, 22], d: [11, 13], fl: [3, 5], roof: { street: 0.6, flat: 0.4 }, pal: PAL_DEUTZ, mode: 2, lit: [0.25, 0.5], lamp: 0xffdcb0 },
  vorort: { ang: -2, cw: 70, cd: 60, street: 12, loose: true, w: [8, 13], d: [8, 11], fl: [2, 3], pal: PAL_DEUTZ, mode: 2, lit: [0.25, 0.5], lamp: 0xffd09a },
};

export function districtAt(x, z) {
  const rx = rheinX(z);
  if (x > rx + 125) return x > rx + 125 + 330 && (z > 120 || z < -760) ? 'vorort' : 'deutz';
  if (Math.hypot(x - RING.x, z - RING.z) > RING.r) return 'neu';
  if (x > rx - 125 - 250 && z > -70 && z < 760) return 'alt';
  if (z > 640) return 'sued';
  if (z < -70 && x > -420) return 'nord';
  return 'innen';
}

/** Rand der Karte: Bebauung dünnt aus. 0 = am Rand, 1 = mitten in der Stadt. */
function edgeK(x, z) {
  const B = MAP.bounds;
  const d = Math.min(x - B.x0, B.x1 - x, z - B.z0, B.z1 - z);
  return smoothstep(30, 340, d);
}

// ───────────────────────────── Häuser erzeugen ─────────────────────────────
/**
 * Erzeugt alle Füllhäuser und Straßenlampen.
 * Ergebnis: { houses: [{ x, z, rot, w, d, h, rh, roof, wall, roofCol, mode, lit, sL, sR, steps }], lamps: [{x,y,z,color,size}], plates: [...] }
 */
export function generateFill(cap) {
  const rng = new RNG(20261206);
  const houses = [], lamps = [], plates = [], signals = [];
  const pick = (arr) => arr[(rng.next() * arr.length) | 0];
  const rr = (a) => a[0] + rng.next() * (a[1] - a[0]);
  const capAt = (x, z) => { const k = cap.index(x, z); return k < 0 ? 9999 : cap.data[k]; };

  // Rheinfront: Reihe schmaler, bunter Giebelhäuser an der Altstadt-Promenade (Blick vom Fluss)
  const front = [];
  for (let z = 150; z < 650;) {
    const w = 6.2 + rng.next() * 2.6;
    const zc = z + w / 2;
    z += w;
    if (Math.abs(zc - 480) < 18) continue; // Deutzer Brücke
    const bank = rheinX(zc) - 125;
    const d = 12 + rng.next() * 2;
    const xc = bank - 35 - d / 2;
    front.push({ x: xc, z: zc, w, d });
  }
  const frontSet = new Set();
  let prevH = 0;
  front.forEach((f, i) => {
    const fl = 4 + ((rng.next() * 2) | 0);
    const h = 0.6 + fl * 3.0 + 0.4;
    const rh = f.w * (0.75 + rng.next() * 0.35);
    const c = Math.min(capAt(f.x, f.z), capAt(f.x + 6, f.z), capAt(f.x - 6, f.z));
    if (h + rh > c) return;
    const next = front[i + 1];
    // rot = +90°: Die Vorderseite (+z lokal, Treppengiebel, Läden) schaut nach Osten zum Rhein und zur Promenade
    houses.push({ x: f.x, z: f.z, rot: Math.PI / 2, w: f.w, d: f.d, h, rh, roof: 'front', wall: pick(PAL_ALT), roofCol: pick(rng.next() < 0.7 ? ROOF_SNOW : ROOF_DARK),
      mode: 4, lit: 0.4 + rng.next() * 0.3, sL: true, sR: true, gL: true, gR: true, steps: rng.next() < 0.45, district: 'front' });
    frontSet.add(i);
    prevH = h;
  });
  const frontStrip = (x, z) => z > 140 && z < 660 && x > rheinX(z) - 125 - 35 - 15;

  for (const [key, D] of Object.entries(DISTRICTS)) {
    const a = D.ang * D2R, ca = Math.cos(a), sa = Math.sin(a);
    // lokales Raster: u entlang (ca, -sa)… wir nutzen Drehung um y wie three.js (rotation.y = a): lokal x → Welt (cos a, -sin a)
    const toW = (u, v) => [u * ca + v * sa, -u * sa + v * ca];
    const B = MAP.bounds;
    const R = Math.hypot(B.x1 - B.x0, B.z1 - B.z0);
    const ni = Math.ceil(R / D.cw), nj = Math.ceil(R / D.cd);
    const cx0 = (B.x0 + B.x1) / 2, cz0 = (B.z0 + B.z1) / 2;
    for (let i = -ni; i <= ni; i++) for (let j = -nj; j <= nj; j++) {
      const bu = (i + 0.5) * D.cw, bv = (j + 0.5) * D.cd;
      const [wx, wz] = toW(bu, bv);
      const bx = cx0 + wx, bz = cz0 + wz;
      if (bx < B.x0 - 40 || bx > B.x1 + 40 || bz < B.z0 - 40 || bz > B.z1 + 40) continue;
      if (districtAt(bx, bz) !== key) continue;
      const ek = edgeK(bx, bz);
      // Straßenlampen an der Nord- und Westkante des Blocks (jede Straße einmal)
      for (let t = -D.cw / 2; t < D.cw / 2; t += 34) {
        const [lx, lz] = toW(bu + t, bv - D.cd / 2);
        addLamp(cx0 + lx, cz0 + lz, D.lamp);
      }
      for (let t = -D.cd / 2; t < D.cd / 2; t += 34) {
        const [lx, lz] = toW(bu - D.cw / 2, bv + t);
        addLamp(cx0 + lx, cz0 + lz, D.lamp);
      }
      // Ampel an der Nordwest-Kreuzung des Blocks (nur Innenstadt, nicht jede Kreuzung): zwei Masten an
      // gegenüberliegenden Ecken, die Querrichtung schaltet eine halbe Phase versetzt
      if (!D.loose) {
        const [ix, iz] = toW(bu - D.cw / 2, bv - D.cd / 2);
        const X = cx0 + ix, Z = cz0 + iz, hsh = hash2(X * 0.71, Z * 1.13);
        if (hsh < 0.28 && Math.hypot(X - SIG.x, Z - SIG.z) < SIG.r && signalOK(X, Z)) {
          const o = D.street / 2 - 0.9, ph = hash2(Z, X);
          const [ax, az] = toW(-o, -o), [bx2, bz2] = toW(o, o), [ux, uz] = toW(1, 0), [vx, vz] = toW(0, 1);
          signals.push({ x: X + ax, z: Z + az, yaw: Math.atan2(vx, vz), phase: ph });
          signals.push({ x: X + bx2, z: Z + bz2, yaw: Math.atan2(-ux, -uz), phase: ph + 0.5 });
        }
      }
      if (rng.next() > 0.35 + 0.65 * ek) continue;
      const BW = D.cw - D.street, BD = D.cd - D.street;
      // Blockfläche (Hof, Gehweg) als helle Schneefläche – nur, wenn der ganze Block auf freiem Grund liegt
      let plateOK = true;
      for (const [pu, pv] of [[0, 0], [BW / 2, BD / 2], [-BW / 2, BD / 2], [BW / 2, -BD / 2], [-BW / 2, -BD / 2], [0, BD / 2], [0, -BD / 2], [BW / 2, 0], [-BW / 2, 0]]) {
        const [px, pz] = toW(bu + pu, bv + pv);
        if (blocked(cx0 + px, cz0 + pz)) { plateOK = false; break; }
      }
      if (plateOK) plates.push({ x: bx, z: bz, w: BW + 3, d: BD + 3, rot: a, district: key });
      const flBase = ek < 0.5 ? -1 : 0;
      if (D.loose) {
        // lockere Einzelhäuser
        const nu = Math.max(1, Math.round(BW / 19)), nv = Math.max(1, Math.round(BD / 19));
        for (let p = 0; p < nu; p++) for (let q = 0; q < nv; q++) {
          if (rng.next() > 0.62 * (0.5 + 0.5 * ek)) continue;
          const u = bu - BW / 2 + (p + 0.5) * (BW / nu) + (rng.next() - 0.5) * 4, v = bv - BD / 2 + (q + 0.5) * (BD / nv) + (rng.next() - 0.5) * 4;
          const w = rr(D.w), d = rr(D.d);
          const fl = Math.max(1, Math.round(rr(D.fl)) + flBase);
          const rot = a + (rng.next() < 0.5 ? 0 : Math.PI / 2);
          const [hx, hz] = toW(u, v);
          tryHouse(cx0 + hx, cz0 + hz, rot, w, d, fl, rng.next() < 0.5 ? 'hip' : 'street', D, key, 0);
        }
        continue;
      }
      const d = rr(D.d);
      // flip: lokale x-Achse des Hauses läuft gegen die Abschnittsreihenfolge → linke/rechte Nachbarn tauschen
      const sides = [
        { u0: -BW / 2, u1: BW / 2, v: -BD / 2 + d / 2, rot: a + Math.PI, along: 'u', flip: true },
        { u0: -BW / 2, u1: BW / 2, v: BD / 2 - d / 2, rot: a, along: 'u', flip: false },
      ];
      if (BD - 2 * d > 8) {
        sides.push({ u0: -BD / 2 + d, u1: BD / 2 - d, v: -BW / 2 + d / 2, rot: a - Math.PI / 2, along: 'v', flip: false });
        sides.push({ u0: -BD / 2 + d, u1: BD / 2 - d, v: BW / 2 - d / 2, rot: a + Math.PI / 2, along: 'v', flip: true });
      }
      const roofKind = pickRoof(D.roof);
      let fl = Math.round(rr(D.fl)) + flBase;
      // Satteldächer einer Häuserzeile mit gleicher Neigung: Gleich hohe Nachbarn schließen dann lückenlos aneinander an
      const rowRh = d * (0.38 + 0.12 * hash2(bx, bz));
      for (const s of sides) {
        // Seite in Abschnitte teilen
        const segs = [];
        let t = s.u0;
        while (t < s.u1 - 0.5) {
          let w = rr(D.w);
          if (s.u1 - (t + w) < D.w[0] * 0.8) w = s.u1 - t;
          segs.push([t, w]);
          t += w;
        }
        const hs = segs.map(() => { fl = clamp(fl + (rng.next() < 0.5 ? -1 : 1) * (rng.next() < 0.6 ? 1 : 0), D.fl[0] - 1 + flBase, D.fl[1] + flBase); return Math.max(1, fl); });
        const row = segs.map(([t0, w], k) => {
          const mid = t0 + w / 2;
          const [hx, hz] = s.along === 'u' ? toW(bu + mid, bv + s.v) : toW(bu + s.v, bv + mid);
          const roof = key === 'alt' ? (rng.next() < D.roof.front ? 'front' : 'street') : (roofKind === 'flat' && rng.next() < 0.7 ? 'flat' : rng.next() < 0.12 ? 'flat' : 'street');
          return tryHouse(cx0 + hx, cz0 + hz, s.rot, w - 0.05, d, hs[k], roof, D, key, rowRh);
        });
        // Seitenwände und Giebel nach der TATSÄCHLICHEN Nachbarschaft: Ein Nachbar kann fehlen (gesperrte Fläche) oder
        // wegen der Flugschneise niedriger ausfallen als geplant. Früher entschied die geplante Geschosszahl – dann fehlten
        // Wände, und man sah von schräg oben durch die Häuser hindurch.
        row.forEach((H, k) => {
          if (!H) return;
          const prev = k > 0 ? row[k - 1] : null, next = k < row.length - 1 ? row[k + 1] : null;
          const nL = s.flip ? next : prev, nR = s.flip ? prev : next;
          H.sL = sideOpen(H, nL); H.sR = sideOpen(H, nR);
          H.gL = gableOpen(H, nL); H.gR = gableOpen(H, nR);
        });
      }
    }
  }

  function pickRoof(p) { let r = rng.next(); for (const [k, v] of Object.entries(p)) { if ((r -= v) <= 0) return k; } return 'street'; }

  /** Legt ein Haus an (alle Seiten offen) und liefert es zurück – oder null, wenn die Fläche gesperrt ist. rowRh > 0: Dachhöhe der Zeile. */
  function tryHouse(x, z, rot, w, d, fl, roof, D, key, rowRh) {
    const c = Math.cos(rot), s = Math.sin(rot);
    // Ecken und Mitte prüfen (lokal x → Welt (c, -s), lokal z → Welt (s, c))
    const pts = [[0, 0], [w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]];
    let lim = 9999;
    for (const [px, pz] of pts) {
      const X = x + px * c + pz * s, Z = z - px * s + pz * c;
      if (blocked(X, Z) || frontStrip(X, Z)) return null;
      if (districtAt(X, Z) !== key) return null;
      lim = Math.min(lim, capAt(X, Z));
    }
    let rh = roof === 'flat' ? 0 : roof === 'front' ? w * (0.7 + rng.next() * 0.3) : d * (0.36 + rng.next() * 0.16);
    if (roof === 'street' && rowRh > 0) rh = rowRh;
    const floorH = key === 'alt' ? 3.0 : 3.2;
    let h = 1.0 + fl * floorH;
    while (h + rh > lim && fl > 1) { fl--; h = 1.0 + fl * floorH; }
    if (h + rh > lim || h < 5) return null;
    const lit = rr(D.lit);
    const dark = roof !== 'flat' && rng.next() < 0.18;
    const H = { x, z, rot, w, d, h, rh, roof, wall: pick(D.pal), roofCol: pick(dark ? ROOF_DARK : ROOF_SNOW), mode: D.mode, lit, sL: true, sR: true, gL: true, gR: true, steps: false, district: key };
    houses.push(H);
    return H;
  }
  /** Seitenwand nötig, wenn kein Nachbar da ist oder seine Traufe tiefer liegt. */
  function sideOpen(H, n) { return !n || n.h < H.h - 0.01; }
  /** Giebeldreieck nötig, außer der Nachbar hat dasselbe Satteldach auf gleicher Höhe (oder ist höher als der First). */
  function gableOpen(H, n) {
    if (!n) return true;
    if (n.h >= H.h + H.rh - 0.01) return false;
    return !(n.roof === 'street' && H.roof === 'street' && Math.abs(n.h - H.h) < 0.01 && n.rh >= H.rh - 0.01 && n.d >= H.d - 0.01);
  }

  function addLamp(x, z, color) {
    if (x < MAP.bounds.x0 || x > MAP.bounds.x1 || z < MAP.bounds.z0 || z > MAP.bounds.z1) return;
    const rx = rheinX(z);
    if (x > rx - 125 - 6 && x < rx + 125 + 6) return;
    for (const m of MK) { const dx = x - m.x, dz = z - m.z; if (dx * dx + dz * dz < m.clear * m.clear) return; }
    if (x > -110 && x < 125 && z > -75 && z < 75) return;
    if (x > -40 && x < 120 && z > -215 && z < -135) return;
    // eigener Zufall aus der Lage (der Haus-Zufall bleibt unberührt): Lücken, wechselnde Farbe und Größe
    const hsh = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453, f = hsh - Math.floor(hsh);
    if (f < 0.2) return;
    lamps.push({ x, y: 5.5, z, color: f > 0.86 ? 0xfff1dc : f > 0.55 ? color : 0xffc887, size: 0.85 + f * 0.35 });
  }
  return { houses, lamps, plates, signals };
}

/** Bereich mit Ampeln (Innenstadt beiderseits des Rheins). */
const SIG = { x: 40, z: 160, r: 760 };
/** Ampel nur auf echter Straße: nicht im Rhein, auf Märkten, Plätzen, in Parks oder an Wahrzeichen. */
function signalOK(x, z) {
  const rx = rheinX(z);
  if (x > rx - 125 - 12 && x < rx + 125 + 12) return false;
  for (const m of MK) { const dx = x - m.x, dz = z - m.z; if (dx * dx + dz * dz < (m.clear + 4) ** 2) return false; }
  if (x > -125 && x < 140 && z > -240 && z < 85) return false;              // Domplatte, Bahnhof, Vorplatz
  for (const b of LM_BOXES) if (x > b[0] - 4 && x < b[1] + 4 && z > b[2] - 4 && z < b[3] + 4) return false;
  for (const c of LM_CIRCLES) { const dx = x - c[0], dz = z - c[1]; if (dx * dx + dz * dz < (c[2] + 4) ** 2) return false; }
  for (const p of PARKS) {
    if (p.kind === 'rect') { if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return false; }
    else { const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz < p.r * p.r) return false; }
  }
  if (x < 0 && z < -100 && polyDist(x, z, RAIL_WEST) < 24) return false;
  return true;
}
