// Wahrzeichen und Brücken (ohne Dom). Erkennbar an der Silhouette, nicht an Details. Maße aus MAP.
// Drei Gruppen: center (Bahnhof, Viadukt, Kirchen, Rathaus, Hahnentor), rhein (Brücken, Landzunge, Schokoladenmuseum,
// Kranhäuser), far (Kölnturm, Colonius, Triangle, Arena, Messe). Jede Gruppe wird zu einem Mesh.
import * as THREE from 'three';
import { MAP } from './map.js';
import { UNIT } from './city_kit.js';
import { TRAIN_PATH, RAIL_WEST } from './city_fill.js';
import { addBareTree } from './city_life.js';

const TAU = Math.PI * 2;
const STONE = 0xb9aa8e, STONE_D = 0x8f826c, SLATE = 0x3b414b, STEEL = 0x56646e, STEEL_L = 0x8e9ea6, CONCRETE = 0x7b7f86;
const BRICK = 0x6e3b2c, TUFF = 0x76665a, GLASS = 0x2b3446, WARM = 0xffcf8f, COOL = 0xd6e4ff;

function pyramidRoof(b, x, y, z, w, h, d, col, rot = 0) { b.geo(UNIT.hip, col, { at: [x, y, z], rot: [0, rot, 0], scale: [w, h, d] }); }

/**
 * g = { center, rhein, far } (EBuilder), heights: Grid, lamps: [], pools: PoolSet, blinks: [], spots: {}.
 */
export function buildLandmarks(g, heights, lamps, pools, blinks, spots) {
  hbf(g.center, heights, lamps, pools, spots);
  viaduct(g.center, heights);
  hohenzollern(g.rhein, heights, lamps, spots);
  deutzer(g.rhein, heights, lamps);
  severins(g.rhein, heights, lamps, blinks);
  grossStMartin(g.center, heights, pools);
  museum(g.center, heights, lamps, pools);
  rathaus(g.center, heights, pools);
  stAposteln(g.center, heights, pools, lamps);
  hahnentor(g.center, heights, lamps, pools);
  schoko(g.rhein, heights, pools);
  kranhaeuser(g.rhein, heights, blinks, spots);
  koelnturm(g.far, heights, blinks);
  colonius(g.far, heights, blinks);
  triangle(g.far, heights, blinks, lamps);
  arena(g.far, heights, lamps, blinks);
  messe(g.far, heights, blinks);
}

// ───────────────────────────── Hauptbahnhof ─────────────────────────────
/** Tonnenprofil quer zu den Gleisen: [[z, y], ...] von za nach zb, Kämpfer auf y0, Scheitel auf y0 + rise. */
function barrel(za, zb, y0, rise, n) {
  // Korbbogen: an den Kämpfern steil, im Scheitel flach (Ellipse, auf Kämpferhöhe abgeschnitten)
  const e = Math.sqrt(0.08);
  const out = [];
  for (let k = 0; k <= n; k++) {
    const t = -1 + (2 * k) / n;
    out.push([(za + zb) / 2 + (t * (zb - za)) / 2, y0 + (rise * (Math.sqrt(Math.max(0, 1 - t * t * 0.92)) - e)) / (1 - e)]);
  }
  return out;
}
function hbf(b, H, lamps, pools, spots) {
  const L = MAP.landmarks.hbf;
  const x0 = L.x - L.w / 2, x1 = L.x + L.w / 2, z0 = L.z - L.d / 2, z1 = L.z + L.d / 2;
  const base = 8, spring = 12;
  // Sockel (Bahndamm) mit Ladenbögen, angestrahlt
  b.withEmit(6.28, () => b.box(L.w, base, L.d, 0x6f665a, { at: [L.x, 0, L.z] }));
  for (let x = x0 + 8; x < x1 - 4; x += 10) {
    b.box(6, 5, 0.3, WARM, { at: [x, 0.6, z1 + 0.1], glow: 1.0 });
    b.box(6, 5, 0.3, WARM, { at: [x, 0.6, z0 - 0.1], glow: 0.75 });
  }
  b.box(L.w + 0.6, 0.7, L.d + 0.6, 0x4a443c, { at: [L.x, base - 0.7, L.z] }); // Gesims
  // Drei gläserne Hallen nebeneinander (hohe Mittelhalle, zwei niedrigere Seitenhallen), Achsen entlang der Gleise
  const zc = L.z, hw = 19;
  const halls = [[zc - hw, zc + hw, L.h - spring, 12], [z0, zc - hw, 7, 6], [zc + hw, z1, 7, 6]];
  for (const [za, zb, rise, n] of halls) {
    const prof = barrel(za, zb, spring, rise, n);
    for (let k = 0; k < n; k++) {
      const [pa, ya] = prof[k], [pb, yb] = prof[k + 1];
      const top = Math.abs(k - (n - 1) / 2) < 1.1; // Oberlichtband im Scheitel heller
      b.quad([x0, ya, pa], [x0, yb, pb], [x1, yb, pb], [x1, ya, pa], 0xffd9a6, { emit: top ? 7.85 : 7.5 });
      // Giebel aus Glas an beiden Enden (Schürzen mit Sprossenraster aus dem Shader)
      b.quad([x0, base, pa], [x0, base, pb], [x0, yb, pb], [x0, ya, pa], 0xffd8a0, { emit: 7.72 });
      b.quad([x1, base, pb], [x1, base, pa], [x1, ya, pa], [x1, yb, pb], 0xffd8a0, { emit: 7.72 });
    }
    // Stirnbögen: kräftige Bogenrippe an den Giebeln, Fußgesims
    for (const x of [x0 - 0.3, x1 + 0.3]) for (let k = 0; k < n; k++) b.beam([x, prof[k][1], prof[k][0]], [x, prof[k + 1][1], prof[k + 1][0]], 0.9, 0x2d333c);
    // Dachrippen (Silhouette): jede zweite Achse als echter Träger über dem Glas
    for (let x = x0 + 9; x < x1 - 4; x += 18) for (let k = 0; k < n; k++) {
      b.beam([x, prof[k][1] + 0.35, prof[k][0]], [x, prof[k + 1][1] + 0.35, prof[k + 1][0]], 0.6, 0x2d333c);
    }
    // Firstlaterne auf der Mittelhalle
    if (rise > 10) {
      const yT = spring + rise;
      b.box(L.w - 6, 1.6, 6, 0x2d333c, { at: [L.x, yT - 0.6, zc] });
      b.box(L.w - 6.4, 1.0, 6.3, 0xffd9a6, { at: [L.x, yT - 0.3, zc], emit: 7.9 });
    }
  }
  // Längswände der Hallen als Glasband
  b.box(L.w, spring - base, 0.4, 0xffd8a0, { at: [L.x, base, z1], emit: 7.62 });
  b.box(L.w, spring - base, 0.4, 0xffd8a0, { at: [L.x, base, z0], emit: 7.55 });
  // Empfangsgebäude zum Dom hin: Steinbau mit großer Glasfront, Vordach mit Lichtkante, Dachgesims
  const ex = 25, ez = z1 + 6;
  b.withEmit(6.3, () => {
    b.box(80, 16, 12, 0x8a8174, { at: [ex, 0, ez] });
    for (const sx of [-1, 1]) b.box(6, 19, 13, 0x8a8174, { at: [ex + sx * 37, 0, ez] }); // Eckrisalite
  });
  b.box(68, 12, 0.3, 0xffd3a0, { at: [ex, 1.0, ez + 6.05], emit: 7.75 });
  b.box(82, 1, 13.4, 0x5e584f, { at: [ex, 16, ez] });
  b.box(70, 0.7, 6.5, 0x3a3d44, { at: [ex, 5.6, ez + 9.2] });
  b.box(70, 0.25, 0.3, 0xfff0d0, { at: [ex, 5.55, ez + 12.4], glow: 1.5 });
  for (let x = ex - 33; x <= ex + 33; x += 11) b.box(0.4, 5.6, 0.4, 0x2a2c33, { at: [x, 0, ez + 12] });
  // Bahnhofsuhr: Pfosten und Ring (Zifferblatt kommt als eigene Fläche aus city_life)
  b.box(0.5, 5, 0.5, 0x2a2c33, { at: [ex, 17, ez + 6.4] });
  b.torus(2.75, 0.22, 0x2a2c33, { at: [ex, 22.5, ez + 6.55], rot: [Math.PI / 2, 0, 0], seg: 20, segT: 4 });
  spots.stationClock = new THREE.Vector3(ex, 22.5, ez + 6.75);
  pools.add(ex, 0.15, ez + 16, 22, WARM, 0.55, 2);
  pools.add(ex - 45, 0.15, ez + 12, 14, WARM, 0.35);
  for (let x = x0; x <= x1; x += 25) lamps.push({ x, y: 6, z: z1 + 30, color: 0xffd394, size: 1.2 });
  // Lichter unter den Hallenenden (Gleisfeld) und rote/grüne Signale an der Ausfahrt
  for (let z = z0 + 6; z < z1; z += 9) lamps.push({ x: x0 - 1.5, y: base + 3.2, z, color: 0xfff1d6, size: 0.9 }, { x: x1 + 1.5, y: base + 3.2, z, color: 0xfff1d6, size: 0.9 });
  // Abgestellte Regionalzüge im Gleisfeld westlich der Halle (beleuchtet)
  parkedTrains(b, lamps);
  H.rect(L.x, L.z, L.w, L.d, 0, L.h + 1.6);
  H.rect(ex, ez, 82, 13, 0, 19);
}

/** Zwei abgestellte, innen beleuchtete Züge auf dem Gleisfeld nach Nordwesten. */
function parkedTrains(b, lamps) {
  const a = RAIL_WEST[0], c = RAIL_WEST[1];
  const dx = c[0] - a[0], dz = c[1] - a[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  const yaw = Math.atan2(ux, uz);
  const trains = [[-6, 30, 5, 0xc23a2e], [5, 52, 4, 0xdadde2]];
  for (const [off, s0, n, col] of trains) {
    for (let i = 0; i < n; i++) {
      const s = s0 + i * 26.4, x = a[0] + ux * s - uz * off, z = a[1] + uz * s + ux * off;
      b.push(); b.move(x, 0.2, z); b.rotY(yaw);
      b.withEmit(0.2, () => {
        b.box(3.0, 3.4, 25.6, col, { at: [0, 0.9, 0] });
        b.box(2.6, 0.4, 25, 0x9aa0a8, { at: [0, 4.3, 0] });
      });
      b.box(3.06, 1.0, 22.5, 0xffdcaa, { at: [0, 2.45, 0], glow: 1.05 });
      if (i === 0) b.box(2.2, 0.5, 0.2, 0xfff6e0, { at: [0, 2.0, 12.85], glow: 2.0 });
      b.pop();
    }
    const sh = s0 - 16, hx = a[0] + ux * sh - uz * off, hz = a[1] + uz * sh + ux * off;
    lamps.push({ x: hx, y: 2.2, z: hz, color: 0xfff6e0, size: 1.4 });
  }
}

/** Bahndamm mit Bögen vom Bahnhof zur Brücke und auf der Deutzer Seite. */
function viaduct(b, H) {
  const pts = TRAIN_PATH.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const len = curve.getLength();
  const n = Math.ceil(len / 9);
  for (let i = 0; i < n; i++) {
    const p = curve.getPointAt((i + 0.5) / n), t = curve.getTangentAt((i + 0.5) / n);
    if (p.x < 118 || (p.x > 290 && p.x < 550)) continue; // im Bahnhof bzw. auf der Brücke
    const rot = Math.atan2(t.x, t.z);
    b.push(); b.move(p.x, 0, p.z); b.rotY(rot);
    const sl = len / n + 0.3;
    b.withEmit(6.24, () => b.box(22, p.y - 0.6, sl, 0x7a5a48));
    b.box(23, 0.6, sl, 0x3a3634, { at: [0, p.y - 0.6, 0] });
    b.box(22.6, 0.5, sl, 0x5a463a, { at: [0, p.y - 2.2, 0] }); // Gesims unter der Brüstung
    // Gleise: je Gleis zwei Schienen als flache Streifen
    for (const tx of [-7.5, -2.5, 2.5, 7.5]) for (const r of [-0.72, 0.72]) {
      const a = tx + r - 0.08, c = tx + r + 0.08, y = p.y + 0.06, h = sl / 2;
      b.quad([a, y, h], [c, y, h], [c, y, -h], [a, y, -h], 0xaab4be, { emit: 0.35 });
    }
    if (p.y > 9) {
      // Bogen: Pfeilervorlage, Öffnung (abwechselnd Laden und dunkle Durchfahrt), Bogenfeld darüber
      const ah = Math.min(8, p.y - 4), lit = i % 3 !== 1;
      for (const sx of [-1, 1]) {
        b.box(0.3, ah, 5.6, lit ? WARM : 0x2a2420, { at: [sx * 11.05, 0.3, 0], glow: lit ? (sx > 0 ? 0.95 : 0.75) : undefined });
        b.box(0.32, 1.6, 4.0, lit ? 0xffe2b8 : 0x2a2420, { at: [sx * 11.05, ah + 0.3, 0], glow: lit ? 0.6 : undefined });
      }
    }
    b.pop();
    H.rect(p.x, p.z, 22, len / n, rot, p.y, 1);
  }
}

// ───────────────────────────── Brücken ─────────────────────────────
/** Strompfeiler mit spitzen Vorköpfen in Fließrichtung (±z). */
function pier(b, x, z, w, len, top, col = 0x857a68) {
  const h = top + 3.5;
  b.withEmit(6.3, () => {
    b.box(w, h, len, col, { at: [x, -3.5, z] });
    for (const s of [-1, 1]) {
      // Dachprisma so gedreht, dass der First senkrecht steht und die Spitze nach ±z zeigt
      const o = { at: [x, -3.5 + h / 2, z + (s * len) / 2], rot: [0, (s * Math.PI) / 2, Math.PI / 2], scale: [h, w * 0.9, w] };
      b.geo(UNIT.roofX, col, o);
      b.geo(UNIT.gableXp, col, o);
    }
  });
  b.box(w + 0.8, 0.8, len + 0.8, 0x5d564e, { at: [x, top - 0.8, z] }); // Auflagerbank
}

function hohenzollern(b, H, lamps, spots) {
  const br = MAP.bridges.hohenzollern;
  const zc = br.z, hw = br.w / 2, xm = (br.x0 + br.x1) / 2, L = br.x1 - br.x0;
  // Fahrbahn (Gleisbett), darunter frei bis deckBottom
  b.box(L, br.deckTop - br.deckBottom, br.w, 0x3c444c, { at: [xm, br.deckBottom, zc] });
  b.box(L, 0.25, br.w + 1, 0x262a30, { at: [xm, br.deckTop - 0.05, zc] });
  for (const tz of [-12.5, -6, 6, 12.5]) for (const r of [-0.75, 0.75]) b.box(L, 0.22, 0.22, 0x9aa3ad, { at: [xm, br.deckTop + 0.2, zc + tz + r], emit: 0.35 });
  for (const px of br.piers) pier(b, px, zc, px === br.x0 || px === br.x1 ? 14 : 9, br.w + 8, br.deckBottom);
  // Portaltürme an den Brückenenden (Turm mit Ecktürmchen, Zinnenkranz, Spitzdach) und Reiterstandbilder davor
  for (const [px, out] of [[br.x0 - 6, -1], [br.x1 + 6, 1]]) for (const s of [-1, 1]) {
    portalTower(b, px, zc + s * (hw + 3), br.deckTop, out, lamps);
    H.rect(px, zc + s * (hw + 3), 10, 9, 0, br.deckTop + 22);
    rider(b, px + out * 4, zc + s * (hw + 12), out > 0 ? Math.PI / 2 : -Math.PI / 2);
  }
  // drei Bogenfachwerke je Feld
  b.withEmit(0.32, () => {
    for (let i = 0; i < br.piers.length - 1; i++) {
      const xa = br.piers[i], xb = br.piers[i + 1];
      const N = 12;
      const node = (k) => { const t = k / N; return [xa + (xb - xa) * t, br.deckTop + br.archH * (1 - (2 * t - 1) ** 2)]; };
      for (const tz of [-hw + 1.2, 0, hw - 1.2]) {
        const z = zc + tz;
        for (let k = 0; k < N; k++) {
          const [x1, y1] = node(k), [x2, y2] = node(k + 1);
          b.beam([x1, y1, z], [x2, y2, z], 1.3, STEEL_L);
          if (k > 0) b.beam([x1, br.deckTop, z], [x1, y1, z], 0.45, STEEL_L);
          if (k < N - 1 && k > 0) b.beam([x1, y1, z], [x2, br.deckTop, z], 0.35, STEEL_L);
          else if (k === 0) b.beam([x1, br.deckTop, z], [x2, y2, z], 0.35, STEEL_L);
        }
      }
      // Untergurt, Endpfosten und Querverbände oben zwischen den Bögen
      for (const tz of [-hw + 1.2, 0, hw - 1.2]) {
        b.beam([xa, br.deckTop + 0.4, zc + tz], [xb, br.deckTop + 0.4, zc + tz], 0.9, STEEL);
        // Lichterband auf dem Obergurt (warm), dazu Fußlichter an den Pfosten
        for (let k = 1; k < N; k++) { const [x, y] = node(k); lamps.push({ x, y: y + 1.0, z: zc + tz, color: 0xffe2b0, size: 0.75, twinkle: 0 }); }
      }
      for (const k of [3, 4, 5, 6, 7, 8, 9]) { const [x, y] = node(k); b.beam([x, y - 0.6, zc - hw + 1.2], [x, y - 0.6, zc + hw - 1.2], 0.5, STEEL); }
      H.rect((xa + xb) / 2, zc, xb - xa, br.w, 0, br.deckTop + br.archH + 1);
    }
  });
  for (let x = br.x0; x <= br.x1; x += 15) for (const s of [-1, 1]) lamps.push({ x, y: br.deckTop + 2.5, z: zc + s * (hw + 0.6), color: 0xfff0d0, size: 0.9 });
  // Halsbandsittich auf dem Scheitel des mittleren Bogens
  spots.bridgeParakeet = new THREE.Vector3((br.piers[1] + br.piers[2]) / 2, br.deckTop + br.archH + 0.65, zc);
}

/** Portalturm der Hohenzollernbrücke (out = Seite, nach der die Schauseite zeigt: −1 Westen, +1 Osten). */
function portalTower(b, x, z, deck, out, lamps) {
  const hT = deck + 14;
  b.withEmit(6.42, () => {
    b.box(11, 3, 10, STONE_D, { at: [x, 0, z] });                 // Sockel
    b.box(9, hT, 8, 0xa89a80, { at: [x, 0, z] });
    b.box(9.8, 1.0, 8.8, STONE_D, { at: [x, deck + 1, z] });       // Gesims auf Deckhöhe
    b.box(9.8, 1.2, 8.8, STONE_D, { at: [x, hT, z] });
    for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) b.box(1.2, 1.4, 1.2, 0xa89a80, { at: [x + sx * 4.3, hT + 1.2, z - 3.3 + i * 2.2] }); // Zinnen
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.cyl(1.25, 1.25, hT + 4, 8, 0xa89a80, { at: [x + sx * 4.5, 0, z + sz * 4] });
      b.cone(1.5, 4.5, 8, SLATE, { at: [x + sx * 4.5, hT + 4, z + sz * 4] });
    }
  });
  pyramidRoof(b, x, hT + 1.2, z, 7.4, 9, 6.4, SLATE);
  b.box(0.3, 2.2, 0.3, 0xd9a441, { at: [x, hT + 10.2, z], glow: 1.3 });
  // Spitzbogenfenster an der Schauseite und zur Brücke (warm erleuchtet)
  for (const k of [0, 1]) {
    const y = deck + 3 + k * 5;
    b.box(0.3, 3.2, 1.3, 0xffcf8f, { at: [x + out * 4.56, y, z - 1.6], glow: 0.9 });
    b.box(0.3, 3.2, 1.3, 0xffcf8f, { at: [x + out * 4.56, y, z + 1.6], glow: 0.9 });
  }
  b.box(0.3, 4.5, 3.2, 0x2b2420, { at: [x - out * 4.56, 3, z] }); // Tor zur Promenade
  lamps.push({ x: x + out * 6, y: 1.2, z, color: 0xffd9a0, size: 1.6, twinkle: 0 });
}
/** Reiterstandbild auf hohem Sockel (Bronze mit Grünspan, von unten angestrahlt). yaw = Blickrichtung. */
function rider(b, x, z, yaw) {
  const BR = 0x5d7d68;
  b.push(); b.move(x, 0, z); b.rotY(yaw);
  b.withEmit(6.45, () => {
    b.box(4.4, 1.0, 6.2, STONE_D, { at: [0, 0, 0] });
    b.box(3.4, 4.6, 5.2, 0xb9aa8e, { at: [0, 1.0, 0] });
    b.box(3.8, 0.6, 5.6, STONE_D, { at: [0, 5.6, 0] });
  });
  b.withEmit(6.5, () => {
    b.box(1.1, 1.3, 3.0, BR, { at: [0, 7.6, 0] });                                    // Pferdeleib
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.28, 1.5, 0.3, BR, { at: [sx * 0.36, 6.2, sz * 1.05], rot: [sz > 0 ? -0.25 : 0.1, 0, 0] });
    b.beam([0, 8.5, 1.2], [0, 9.8, 1.9], 0.55, BR);                                   // Hals
    b.box(0.45, 0.55, 1.1, BR, { at: [0, 9.6, 2.35], rot: [0.55, 0, 0] });            // Kopf
    b.beam([0, 8.3, -1.4], [0, 7.0, -2.0], 0.25, BR);                                 // Schweif
    b.box(0.8, 1.3, 0.55, BR, { at: [0, 8.9, -0.1] });                                // Reiter
    b.box(0.42, 0.5, 0.42, BR, { at: [0, 10.2, -0.1] });
    b.box(1.5, 0.25, 0.6, BR, { at: [0, 8.8, 0.0] });                                 // Beine des Reiters
    b.beam([0.35, 9.9, 0], [0.5, 10.9, 0.6], 0.16, BR);                               // erhobener Arm
  });
  b.pop();
}

function deutzer(b, H, lamps) {
  const br = MAP.bridges.deutzer;
  const xm = (br.x0 + br.x1) / 2, L = br.x1 - br.x0;
  b.box(L, br.deckTop - br.deckBottom, br.w, 0x6c7178, { at: [xm, br.deckBottom, br.z] });
  b.box(L, 0.9, 0.5, 0x3a3e45, { at: [xm, br.deckTop, br.z - br.w / 2 + 0.3] });
  b.box(L, 0.9, 0.5, 0x3a3e45, { at: [xm, br.deckTop, br.z + br.w / 2 - 0.3] });
  b.box(L, 0.6, br.w + 0.4, 0x8d929a, { at: [xm, br.deckBottom + 0.6, br.z], emit: 0.4 });
  for (const px of br.piers) pier(b, px, br.z, 7, br.w + 6, br.deckBottom);
  pier(b, br.x0 - 3, br.z, 12, br.w + 4, br.deckBottom);
  pier(b, br.x1 + 3, br.z, 12, br.w + 4, br.deckBottom);
  // Kastenträger: Fugen der Stahlbleche als helle Linien, Geländer, Laternenmasten
  for (const s of [-1, 1]) {
    b.box(L, 0.25, 0.2, 0xb8c0c8, { at: [xm, br.deckBottom + 1.8, br.z + s * (br.w / 2 + 0.05)], emit: 0.5 });
    b.box(L, 1.1, 0.12, 0x2c3036, { at: [xm, br.deckTop + 0.9, br.z + s * (br.w / 2 - 0.3)] });
  }
  for (let x = br.x0; x <= br.x1; x += 18) for (const s of [-1, 1]) {
    lamps.push({ x, y: br.deckTop + 5, z: br.z + s * (br.w / 2 - 0.5), color: 0xffd9a0, size: 1.0 });
    b.geo(UNIT.walls4, 0x2c3036, { at: [x, br.deckTop, br.z + s * (br.w / 2 - 0.5)], scale: [0.25, 4.8, 0.25] });
  }
  H.rect(xm, br.z, L, br.w, 0, br.deckTop + 1);
}

function severins(b, H, lamps, blinks) {
  const br = MAP.bridges.severins;
  const xm = (br.x0 + br.x1) / 2, L = br.x1 - br.x0, hw = br.w / 2;
  b.box(L, br.deckTop - br.deckBottom, br.w, 0x5f666e, { at: [xm, br.deckBottom, br.z] });
  b.box(L, 0.7, br.w + 0.4, 0x8d929a, { at: [xm, br.deckBottom + 0.4, br.z], emit: 0.35 });
  pier(b, br.x0 - 3, br.z, 12, br.w + 4, br.deckBottom);
  pier(b, br.x1 + 3, br.z, 12, br.w + 4, br.deckBottom);
  const P = br.pylon, GREEN = 0x4f8a64;
  pier(b, P.x, br.z, 12, br.w + 14, br.deckBottom - 2);
  b.withEmit(0.38, () => {
    // A-Pylon: zwei Beine von den Brückenrändern zur Spitze
    for (const s of [-1, 1]) b.beam([P.x, -1, br.z + s * (hw + 4)], [P.x, P.h - 4, br.z + s * 1.4], 3.2, GREEN);
    b.box(3.6, 7, 4.4, GREEN, { at: [P.x, P.h - 6, br.z] });
    b.beam([P.x, br.deckBottom - 2, br.z - hw - 3], [P.x, br.deckBottom - 2, br.z + hw + 3], 2.6, GREEN);
  });
  // Schrägseile in zwei Ebenen (westlich nur bis x = 372, damit die Flugschneise frei bleibt)
  b.withEmit(0.55, () => {
    const west = [372, 386, 400, 414, 428, 442], east = [482, 496, 510, 524, 538];
    for (const s of [-1, 1]) {
      west.forEach((x, k) => b.beam([P.x, P.h - 7 - k * 2.2, br.z + s * 1.9], [x, br.deckTop + 0.2, br.z + s * (hw - 0.8)], 0.32, 0xd8e0e6));
      east.forEach((x, k) => b.beam([P.x, P.h - 7 - k * 2.6, br.z + s * 1.9], [x, br.deckTop + 0.2, br.z + s * (hw - 0.8)], 0.32, 0xd8e0e6));
    }
  });
  blinks.push({ x: P.x, y: P.h + 1.2, z: br.z });
  // Pylon von unten angestrahlt (Lichtpunkte an den Beinen), Laternenmasten
  for (const s of [-1, 1]) for (let k = 1; k <= 6; k++) {
    const t = k / 7;
    lamps.push({ x: P.x + 1.8, y: -1 + (P.h - 5) * t, z: br.z + s * (hw + 4 - (hw + 2.6) * t), color: 0xd8ffe4, size: 0.7, twinkle: 0 });
  }
  for (let x = br.x0; x <= br.x1; x += 18) for (const s of [-1, 1]) {
    lamps.push({ x, y: br.deckTop + 5, z: br.z + s * (hw - 0.5), color: 0xffe2b0, size: 1.0 });
    b.geo(UNIT.walls4, 0x2c3036, { at: [x, br.deckTop, br.z + s * (hw - 0.5)], scale: [0.25, 4.8, 0.25] });
  }
  H.rect(xm, br.z, L, br.w, 0, br.deckTop + 1);
  H.rect(P.x, br.z, 6, br.w + 8, 0, P.h + 1);
  H.rect((P.x + 372) / 2, br.z, P.x - 372, br.w, 0, 50);
}

// ───────────────────────────── Kirchen, Rathaus, Tor ─────────────────────────────
function grossStMartin(b, H, pools) {
  const L = MAP.landmarks.grossStMartin;
  const x = L.x, z = L.z;
  b.withEmit(6.46, () => {
    b.box(38, 22, 20, STONE, { at: [x - 32, 0, z] });
    b.geo(UNIT.roofX, SLATE, { at: [x - 32, 22, z], scale: [38, 10, 21] });
    b.geo(UNIT.gableXm, STONE, { at: [x - 32, 22, z], scale: [38, 10, 20] });
    b.geo(UNIT.gableXp, STONE, { at: [x - 32, 22, z], scale: [38, 10, 20] });
    // Kleeblattchor um den Vierungsturm
    for (const [dx, dz] of [[1, 0], [0, 1], [0, -1]]) {
      b.cyl(9, 9, 21, 12, STONE, { at: [x + dx * 11, 0, z + dz * 11] });
      b.cone(9.6, 6, 12, SLATE, { at: [x + dx * 11, 21, z + dz * 11] });
    }
    // Vierungsturm mit Blendarkaden
    b.box(22, 52, 22, STONE, { at: [x, 0, z] });
    for (const [dx, dz, a] of [[0, 1, 0], [0, -1, Math.PI], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2]]) {
      b.push(); b.move(x + dx * 11.05, 0, z + dz * 11.05); b.rotY(a);
      for (const ox of [-6, -2, 2, 6]) b.box(2.4, 9, 0.3, 0x6a5038, { at: [ox, 34, 0], emit: 0.45 });
      for (const ox of [-6, -2, 2, 6]) b.box(2.4, 6, 0.3, 0x6a5038, { at: [ox, 44, 0], emit: 0.45 });
      for (const ox of [-6, -2, 2, 6]) b.box(2.9, 0.5, 0.5, STONE_D, { at: [ox, 43.1, 0] });
      b.pop();
      b.geo(dx === 0 ? (dz > 0 ? UNIT.gableXp : UNIT.gableXm) : (dx > 0 ? UNIT.gableXp : UNIT.gableXm), STONE, {
        at: [x, 52, z], rot: [0, dx === 0 ? -Math.PI / 2 : 0, 0], scale: [22, 8, 22] });
    }
    pyramidRoof(b, x, 52, z, 30, L.h - 52, 30, SLATE, Math.PI / 4);
    // vier Ecktürmchen
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.cyl(2.6, 2.6, 34, 8, STONE, { at: [x + sx * 10.6, 30, z + sz * 10.6] });
      b.cone(2.9, 9, 8, SLATE, { at: [x + sx * 10.6, 64, z + sz * 10.6] });
    }
  });
  // Fenster: Langhaus in zwei Reihen, Apsiden mit Fensterkranz, Zwerggalerie (dunkle Arkaden) unter dem Dach der Apsiden
  for (let i = 0; i < 6; i++) for (const sz of [-1, 1]) {
    b.box(1.4, 3.2, 0.3, 0xffc77a, { at: [x - 48 + i * 6, 6, z + sz * 10.05], glow: 0.85 });
    b.box(1.1, 2.4, 0.3, 0xffd9a0, { at: [x - 48 + i * 6, 14.5, z + sz * 10.05], glow: 0.7 });
  }
  for (const [dx, dz] of [[1, 0], [0, 1], [0, -1]]) {
    for (let k = -2; k <= 2; k++) {
      const a = Math.atan2(dz, dx) + k * 0.42, cx = x + dx * 11 + Math.cos(a) * 9.05, cz = z + dz * 11 + Math.sin(a) * 9.05;
      b.box(1.2, 3.0, 0.3, 0xffc77a, { at: [cx, 6, cz], rot: [0, Math.PI / 2 - a, 0], glow: 0.85 });
      for (const o of [-0.2, 0.2]) b.box(0.7, 2.0, 0.3, 0x2a2622, { at: [x + dx * 11 + Math.cos(a + o) * 9.1, 17.5, z + dz * 11 + Math.sin(a + o) * 9.1], rot: [0, Math.PI / 2 - a - o, 0] });
    }
  }
  b.box(0.4, 3, 0.4, 0xd9a441, { at: [x, L.h, z], glow: 1.4 });
  pools.add(x, 0.15, z + 20, 20, WARM, 0.45);
  pools.add(x + 22, 0.15, z, 18, WARM, 0.4);
  H.rect(x, z, 22, 22, 0, L.h);
  H.rect(x - 32, z, 38, 20, 0, 32);
  H.circle(x, z, 22, 26);
}

/** Museum zwischen Dom und Rhein: zwei Baukörper mit Sheddächern (Nordlicht-Glas), Fensterbänder, gläsernes Foyer
 *  zum Dom, davor ein Platz (darunter liegt der Konzertsaal). Fläche in city_fill.js (LM_BOXES) freigehalten. */
export const MUSEUM = { x0: 150, x1: 262, z0: -100, z1: -26 };
function museum(b, H, lamps, pools) {
  const M = MUSEUM, ZINC = 0x7d8794, BRK = 0x7a5646;
  const blocks = [[M.x0 + 4, 202, M.z0 + 6, M.z1, 15], [208, M.x1, M.z0, M.z1 - 12, 12.5]];
  for (const [x0, x1, z0, z1, h] of blocks) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    b.withEmit(6.34, () => b.box(w, h, d, BRK, { at: [cx, 0, cz] }));
    b.box(w + 0.6, 0.6, d + 0.6, 0x4a4440, { at: [cx, h, cz] });
    // Fensterbänder an allen vier Seiten
    for (const y of [2.6, h * 0.62]) {
      b.box(w - 4, 1.5, 0.3, 0xffcf8f, { at: [cx, y, z1 + 0.05], glow: 0.8 });
      b.box(w - 4, 1.5, 0.3, 0xffd9a6, { at: [cx, y, z0 - 0.05], glow: 0.6 });
      b.box(0.3, 1.5, d - 4, 0xffd9a6, { at: [x1 + 0.05, y, cz], glow: 0.7 });
    }
    // Sheddächer: Reihen quer, steile Glasflanke nach Norden (−z), flache Zinkflanke nach Süden
    const n = Math.max(2, Math.round(d / 6.5)), step = d / n, rise = 3.4;
    for (let i = 0; i < n; i++) {
      const za = z0 + i * step, zb = za + step, y = h + 0.6;
      b.quad([x0 + 1, y, zb], [x1 - 1, y, zb], [x1 - 1, y + rise, za], [x0 + 1, y + rise, za], ZINC, { emit: 0.12 });
      b.quad([x1 - 1, y, za], [x0 + 1, y, za], [x0 + 1, y + rise, za], [x1 - 1, y + rise, za], 0xffd9a6, { glow: 0.62 + 0.15 * (i % 2) });
      b.tri([x0 + 1, y, za], [x0 + 1, y, zb], [x0 + 1, y + rise, za], ZINC);
      b.tri([x1 - 1, y, zb], [x1 - 1, y, za], [x1 - 1, y + rise, za], ZINC);
      b.box(x1 - x0 - 2, 0.22, 0.3, 0xfff0d8, { at: [(x0 + x1) / 2, y + rise - 0.1, za + 0.1], glow: 1.0 });
    }
    H.rect(cx, cz, w, d, 0, h + 4.2, 1);
  }
  // Gläsernes Foyer zum Dom (Westseite) mit Vordach
  b.box(0.4, 11, 34, 0xffd8a0, { at: [M.x0 + 3.8, 0, -60], emit: 7.72 });
  b.box(6, 0.6, 36, 0x3a3d44, { at: [M.x0 + 1, 11, -60] });
  // Platz über dem Konzertsaal: Pflaster, Lichtflecken, niedrige Leuchten
  b.quad([132, 0.11, -18], [M.x0 + 2, 0.11, -18], [M.x0 + 2, 0.11, -104], [132, 0.11, -104], 0x55586a);
  for (let z = -98; z <= -24; z += 12) lamps.push({ x: 139, y: 3.2, z, color: 0xffe2b0, size: 0.8 });
  pools.add(141, 0.14, -60, 16, WARM, 0.4, 0.6);
  pools.add(200, 0.14, -18, 18, WARM, 0.35, 2.2);
}

function rathaus(b, H, pools) {
  const L = MAP.landmarks.rathaus;
  const x = L.x, z = L.z;
  b.withEmit(4.5, () => b.box(46, 17, 15, 0xa99a80, { at: [x + 18, 0, z - 2.5] }));   // Saalbau (Vorderseite hinter der Turmflucht)
  b.withEmit(6.44, () => {
    b.geo(UNIT.roofX, SLATE, { at: [x + 18, 17, z - 2.5], scale: [46, 9, 16] });
    b.geo(UNIT.gableXp, 0xa99a80, { at: [x + 18, 17, z - 2.5], scale: [46, 9, 15] });
    // Laube mit Arkaden (warm erleuchtet)
    b.box(18, 12, 7, 0xc8b898, { at: [x + 24, 0, z + 8.5] });
    b.box(18.4, 3, 7.4, 0xc8b898, { at: [x + 24, 12, z + 8.5] });
    // Turm: quadratischer Schaft, zwei achteckige Geschosse, Krone
    b.box(12, 32, 12, 0xb0a084, { at: [x, 0, z] });
    b.cyl(7, 7, 11, 8, 0xb0a084, { at: [x, 32, z], rot: [0, Math.PI / 8, 0] });
    b.cyl(5.8, 5.8, 10, 8, 0xb0a084, { at: [x, 43, z], rot: [0, Math.PI / 8, 0] });
    b.cyl(6.6, 6.6, 1, 8, 0x8f826c, { at: [x, 53, z], rot: [0, Math.PI / 8, 0] });
    b.cone(4.6, 8, 8, SLATE, { at: [x, 53.5, z], rot: [0, Math.PI / 8, 0] });
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + Math.PI / 8; b.geo(UNIT.hip, 0xb0a084, { at: [x + Math.sin(a) * 6.6, 53, z + Math.cos(a) * 6.6], scale: [0.9, 3.2, 0.9] }); }
  });
  for (const ox of [-6, -2, 2, 6]) b.box(2.6, 8, 0.3, WARM, { at: [x + 24 + ox, 0.5, z + 12.05], glow: 1.0 });
  // Turm: hohe Maßwerkfenster auf allen Seiten, Fialen an den Ecken des Vierkants, Arkaden der Laube
  for (const [dx, dz, a] of [[0, 1, 0], [0, -1, Math.PI], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2]]) {
    for (let k = 0; k < 3; k++) for (const o of [-2.6, 2.6]) b.box(1.3, 5.2, 0.3, k === 2 ? 0xffd9a0 : 0xffc77a, { at: [x + dx * 6.05 + dz * o, 14 + k * 6.5, z + dz * 6.05 - dx * o], rot: [0, a, 0], glow: 0.8 + k * 0.08 });
    b.box(1.0, 3.6, 0.3, 0xffd9a0, { at: [x + dx * 6.52, 35.5, z + dz * 6.52], rot: [0, a, 0], glow: 0.9 });
    b.box(0.9, 3.2, 0.3, 0xffd9a0, { at: [x + dx * 5.42, 46, z + dz * 5.42], rot: [0, a, 0], glow: 0.9 });
  }
  b.withEmit(6.44, () => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cone(0.9, 5, 6, 0xb0a084, { at: [x + sx * 5.6, 32, z + sz * 5.6] });
    for (let i = 0; i < 6; i++) b.cyl(0.45, 0.45, 8, 6, 0xc8b898, { at: [x + 16 + i * 3.2, 0, z + 12.2] });
  });
  b.box(0.3, 2.5, 0.3, 0xd9a441, { at: [x, L.h - 0.5, z], glow: 1.4 });
  pools.add(x + 12, 0.15, z + 18, 22, WARM, 0.5, 1.5);
  H.rect(x, z, 12, 12, 0, L.h);
  H.rect(x + 18, z - 2.5, 46, 15, 0, 26);
}

function stAposteln(b, H, pools, lamps) {
  const L = MAP.landmarks.stAposteln;
  const x = L.x, z = L.z;
  const wx = x - 48;
  b.withEmit(6.42, () => {
    b.box(15, 50, 15, STONE, { at: [wx, 0, z] });
    pyramidRoof(b, wx, 50, z, 15.6, L.h - 50, 15.6, SLATE);
    for (const [dx, dz, a] of [[-1, 0, -Math.PI / 2], [0, 1, 0], [0, -1, Math.PI]]) {
      b.push(); b.move(wx + dx * 7.55, 0, z + dz * 7.55); b.rotY(a);
      for (const ox of [-3.5, 0, 3.5]) b.box(2.2, 7, 0.3, 0x2a2622, { at: [ox, 38, 0] });
      b.pop();
    }
    b.box(48, 21, 20, STONE, { at: [x - 18, 0, z] });
    b.geo(UNIT.roofX, SLATE, { at: [x - 18, 21, z], scale: [48, 10, 21] });
    b.geo(UNIT.gableXm, STONE, { at: [x - 18, 21, z], scale: [48, 10, 20] });
    b.geo(UNIT.gableXp, STONE, { at: [x - 18, 21, z], scale: [48, 10, 20] });
    // Vierung mit Achteckturm und Zwerggalerie
    const cx = x + 10;
    b.cyl(8, 8, 36, 8, STONE, { at: [cx, 0, z], rot: [0, Math.PI / 8, 0] });
    b.cone(8.6, 9, 8, SLATE, { at: [cx, 36, z], rot: [0, Math.PI / 8, 0] });
    for (const [dx, dz] of [[1, 0], [0, 1], [0, -1]]) {
      b.cyl(8, 8, 18, 12, STONE, { at: [cx + dx * 9.5, 0, z + dz * 9.5] });
      b.cone(8.5, 5, 12, SLATE, { at: [cx + dx * 9.5, 18, z + dz * 9.5] });
    }
    for (const s of [-1, 1]) {
      b.cyl(2.4, 2.4, 40, 8, STONE, { at: [cx + 9, 0, z + s * 13] });
      b.cone(2.7, 9, 8, SLATE, { at: [cx + 9, 40, z + s * 13] });
    }
  });
  b.cyl(8.2, 8.2, 1.6, 8, WARM, { at: [x + 10, 31.5, z], rot: [0, Math.PI / 8, 0], glow: 0.75 });
  pools.add(x - 10, 0.15, z + 22, 26, WARM, 0.4, 1.6);
  H.rect(wx, z, 15, 15, 0, L.h);
  H.rect(x - 18, z, 48, 20, 0, 31);
  H.circle(x + 10, z, 18, 45);
  // Neumarkt: zwei Baumreihen mit Lichterketten
  for (const tz of [z - 37, z + 42]) for (let tx = x + 40; tx <= x + 94; tx += 18) {
    addBareTree(b, tx, tz, lamps);
    H.circle(tx, tz, 5, 11);
  }
}

function hahnentor(b, H, lamps, pools) {
  const L = MAP.landmarks.hahnentor;
  const x = L.x, z = L.z, ow = L.openW, oh = L.openH;
  const depth = 20, side = 12;
  const zL = z - ow / 2 - side / 2, zR = z + ow / 2 + side / 2;
  b.withEmit(6.4, () => {
    b.box(depth, 34, side, TUFF, { at: [x, 0, zL] });
    b.box(depth, 34, side, TUFF, { at: [x, 0, zR] });
    b.box(depth, 34 - oh, ow, TUFF, { at: [x, oh, z] });
    // Zinnen
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) b.box(1.6, 1.8, 1.4, TUFF, { at: [x + s * (depth / 2 - 0.7), 34, z - 15 + i * 5] });
    // halbrunde Türme auf der Feldseite (Westen)
    for (const tz of [z - ow / 2 - 9, z + ow / 2 + 9]) {
      b.cyl(8.5, 8.5, L.h - 4, 14, TUFF, { at: [x - depth / 2, 0, tz] });
      b.cyl(9.2, 9.2, 1.2, 14, 0x655448, { at: [x - depth / 2, L.h - 4, tz] });
      for (let k = 0; k < 7; k++) { const a = Math.PI + (k / 6) * Math.PI - Math.PI / 2; b.box(1.6, 2, 1.6, TUFF, { at: [x - depth / 2 + Math.sin(a) * 8.6, L.h - 2.8, tz + Math.cos(a) * 8.6] }); }
      b.cone(6.5, 7, 14, SLATE, { at: [x - depth / 2, L.h - 2.8, tz] });
    }
  });
  // Spitzbogen über der Durchfahrt (Zierde oberhalb der lichten Höhe) und Licht im Tor
  for (const s of [-1, 1]) {
    b.push(); b.move(x + s * (depth / 2 + 0.05), oh, z); b.rotY(s * Math.PI / 2);
    b.geo(UNIT.gableXm, 0x2b2420, { rot: [0, Math.PI / 2, 0], scale: [0.3, 5, ow] });
    b.pop();
  }
  // Lichtleisten oben in den Ecken der Durchfahrt (über der lichten Höhe)
  b.box(depth - 1, 0.4, 0.6, WARM, { at: [x, oh, z - ow / 2 + 0.3], glow: 1.4 });
  b.box(depth - 1, 0.4, 0.6, WARM, { at: [x, oh, z + ow / 2 - 0.3], glow: 1.4 });
  pools.add(x, 0.15, z, 16, WARM, 0.7);
  pools.add(x - 30, 0.15, z, 22, WARM, 0.4);
  lamps.push({ x: x - 2, y: oh - 2.2, z: z - ow / 2 + 1.2, color: 0xffd090, size: 1.4 }, { x: x + 2, y: oh - 2.2, z: z + ow / 2 - 1.2, color: 0xffd090, size: 1.4 });
  H.rect(x, zL, depth, side, 0, 36);
  H.rect(x, zR, depth, side, 0, 36);
  H.circle(x - depth / 2, z - ow / 2 - 9, 9, L.h + 3);
  H.circle(x - depth / 2, z + ow / 2 + 9, 9, L.h + 3);
}

// ───────────────────────────── Rheinauhafen ─────────────────────────────
function schoko(b, H, pools) {
  const L = MAP.landmarks.schokomuseum;
  const x = L.x, z = L.z;
  b.box(26, 13, 50, 0xb8b4aa, { at: [x, 0, z + 34], emit: 3.45 });
  b.box(27, 1, 51, 0x8a8a90, { at: [x, 13, z + 34] });
  // gläserner Bug nach Norden
  b.extrude([[x - 13, -(z + 9)], [x + 13, -(z + 9)], [x, -(z - 28)]], 15, 0xffd7a0, { at: [0, 7.5, 0], rot: [-Math.PI / 2, 0, 0], glow: 0.85 });
  b.extrude([[x - 13.6, -(z + 9)], [x + 13.6, -(z + 9)], [x, -(z - 29.2)]], 1, 0x8a8a90, { at: [0, 15.5, 0], rot: [-Math.PI / 2, 0, 0] });
  for (let i = 0; i < 6; i++) b.box(0.3, 15, 0.3, 0x2e3036, { at: [x - 12 + i * 4.8, 0, z + 8] });
  // alter Zollturm am Südende: runder Turm mit Zinnenkranz, angestrahlt
  b.withEmit(6.36, () => {
    b.cyl(6, 6.4, 18, 14, 0x9a8c78, { at: [x + 4, 0, z + 64] });
    b.cyl(6.9, 6.9, 2.2, 14, 0x9a8c78, { at: [x + 4, 18, z + 64] });
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * TAU;
      b.box(1.3, 1.4, 0.8, 0x9a8c78, { at: [x + 4 + Math.cos(a) * 6.5, 20.2, z + 64 + Math.sin(a) * 6.5], rot: [0, -a, 0] });
    }
  });
  for (const a of [0.4, 1.6, 2.8, 4.0, 5.2]) b.box(1.2, 2.4, 0.3, WARM, { at: [x + 4 + Math.cos(a) * 6.25, 11, z + 64 + Math.sin(a) * 6.25], rot: [0, Math.PI / 2 - a, 0], glow: 0.9 });
  pools.add(x + 4, 0.25, z + 64, 12, WARM, 0.35);
  pools.add(x, 0.25, z - 14, 22, WARM, 0.55);
  H.circle(x + 4, z + 64, 7, 22);
  H.rect(x, z + 34, 26, 50, 0, 14);
  H.rect(x, z - 8, 26, 36, 0, 16);
}

function kranhaeuser(b, H, blinks, spots) {
  MAP.landmarks.kranhaus.forEach((k, i) => {
    const x = k.x, z = k.z;
    const legX0 = x - 11, legX1 = x + 11, armX1 = x + 62, d = 26;
    b.box(legX1 - legX0, 44, d, GLASS, { at: [x, 0, z], emit: 3.5 });
    b.box(armX1 - legX0, 16, d, GLASS, { at: [(legX0 + armX1) / 2, 44, z], emit: 3.55 });
    b.box(armX1 - legX0 + 0.6, 0.6, d + 0.6, 0x8b939c, { at: [(legX0 + armX1) / 2, 59.4, z] }); // Dachkante auf 60 m
    // Stahlrahmen und Streben unter dem Ausleger
    b.withEmit(0.3, () => {
      for (const s of [-1, 1]) {
        b.beam([legX1, 26, z + s * (d / 2 + 0.3)], [legX1 + 18, 44, z + s * (d / 2 + 0.3)], 1.1, 0xb0b8c0);
        b.beam([legX1 + 18, 44, z + s * (d / 2 + 0.3)], [armX1, 44, z + s * (d / 2 + 0.3)], 0.9, 0xb0b8c0);
        b.beam([legX0, 0, z + s * (d / 2 + 0.3)], [legX0, 60, z + s * (d / 2 + 0.3)], 0.8, 0xb0b8c0);
        b.beam([legX1, 0, z + s * (d / 2 + 0.3)], [legX1, 44, z + s * (d / 2 + 0.3)], 0.8, 0xb0b8c0);
      }
    });
    b.box(20, 5, 0.3, WARM, { at: [x, 0.5, z + d / 2 + 0.1], glow: 0.9 });
    // Lichtkante am Dach, Unterseite des Auslegers angestrahlt, Haustechnik auf dem Dach
    const ax = (legX0 + armX1) / 2, aw = armX1 - legX0;
    b.box(aw + 0.7, 0.22, 0.25, 0xe6f0ff, { at: [ax, 59.9, z + d / 2 + 0.32], glow: 1.3 });
    b.box(aw + 0.7, 0.22, 0.25, 0xe6f0ff, { at: [ax, 59.9, z - d / 2 - 0.32], glow: 1.1 });
    b.box(0.25, 0.22, d + 0.7, 0xe6f0ff, { at: [armX1 + 0.32, 59.9, z], glow: 1.3 });
    b.box(aw - 24, 0.3, d - 4, 0xfff0d8, { at: [ax + 11, 43.75, z], glow: 0.55 });
    b.box(10, 2.4, 8, 0x8b939c, { at: [x + 2, 60, z], emit: 0.1 });
    b.box(6, 1.6, 6, 0x8b939c, { at: [x + 30, 60, z + 4], emit: 0.1 });
    blinks.push({ x: armX1 - 0.8, y: 60.5, z: z - d / 2 + 1 }, { x: armX1 - 0.8, y: 60.5, z: z + d / 2 - 1 });
    H.rect(x, z, 22, d, 0, 44);
    H.rect((legX0 + armX1) / 2, z, armX1 - legX0, d, 0, 60.5);
    if (i === 1) spots.kranParakeet = new THREE.Vector3(armX1 - 4, 60.0, z + d / 2 - 1.2);
  });
}

// ───────────────────────────── Ferne Hochpunkte ─────────────────────────────
function koelnturm(b, H, blinks) {
  const L = MAP.landmarks.koelnturm;
  const rot = 0.35;
  b.box(34, L.h - 10, 24, GLASS, { at: [L.x, 0, L.z], rot: [0, rot, 0], emit: 3.4 });
  b.box(31, 10, 21, COOL, { at: [L.x, L.h - 10, L.z], rot: [0, rot, 0], glow: 0.55 });
  b.box(33, 0.8, 23, 0x8b939c, { at: [L.x, L.h, L.z], rot: [0, rot, 0] });
  b.beam([L.x, L.h, L.z], [L.x, L.mast, L.z], 0.9, 0xc8ccd2);
  // Lichtkanten an den vier Ecken, nach oben heller
  const c = Math.cos(rot), sn = Math.sin(rot);
  for (const [lx, lz] of [[-17.1, -12.1], [17.1, -12.1], [-17.1, 12.1], [17.1, 12.1]]) {
    const wx = L.x + lx * c + lz * sn, wz = L.z - lx * sn + lz * c;
    b.box(0.5, L.h - 12, 0.5, 0xbcd4ff, { at: [wx, 2, wz], rot: [0, rot, 0], glow: 0.55 });
  }
  blinks.push({ x: L.x, y: L.mast + 0.6, z: L.z }, { x: L.x + 12, y: L.h + 1, z: L.z - 4 });
  H.rect(L.x, L.z, 34, 24, rot, L.h);
  H.circle(L.x, L.z, 3, L.mast);
}

function colonius(b, H, blinks) {
  const L = MAP.landmarks.colonius;
  const x = L.x, z = L.z;
  b.withEmit(0.22, () => {
    b.cyl(5.5, 7.5, 166, 12, 0x9a9ca2, { at: [x, 0, z] });
    b.cyl(13, 6, 3, 16, 0x9a9ca2, { at: [x, 163, z] });
    b.cyl(12.5, 12.5, 3, 16, 0x9a9ca2, { at: [x, 175, z] });
    b.cyl(9, 11, 3, 16, 0x9a9ca2, { at: [x, 178, z] });
    b.cyl(5, 5, 8, 12, 0x9a9ca2, { at: [x, 181, z] });
  });
  b.cyl(15.5, 15.5, 6, 16, WARM, { at: [x, 167, z], glow: 0.8 });
  b.cyl(15.8, 15.8, 0.6, 16, 0x5b5f66, { at: [x, 172.8, z] });
  for (let i = 0; i < 8; i++) {
    const y0 = 189 + i * 9.6, r0 = 2.2 - i * 0.2;
    b.cyl(r0 - 0.2, r0, 9.6, 8, i % 2 ? 0xd8d8dc : 0xc0392b, { at: [x, y0, z], emit: 0.45 });
  }
  blinks.push({ x, y: L.h + 0.5, z }, { x: x + 15.8, y: 173.5, z }, { x: x - 15.8, y: 173.5, z }, { x, y: 230, z: z + 1.5 },
    { x: x + 13.2, y: 178.5, z }, { x: x - 13.2, y: 178.5, z }, { x, y: 178.5, z: z + 13.2 }, { x, y: 178.5, z: z - 13.2 }, { x, y: 210, z: z + 1.8 }, { x, y: 120, z: z + 7.2 });
  H.circle(x, z, 16, 189);
  H.circle(x, z, 3, L.h);
}

function triangle(b, H, blinks, blinkLamps) {
  const L = MAP.landmarks.triangle;
  const R = 22, pts = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU + 0.4;
    for (const o of [-0.32, 0.32]) pts.push([L.x + Math.cos(a + o) * R, -(L.z + Math.sin(a + o) * R)]);
  }
  b.extrude(pts, L.h - 6, GLASS, { at: [0, (L.h - 6) / 2, 0], rot: [-Math.PI / 2, 0, 0], emit: 3.42 });
  b.extrude(pts, 6, COOL, { at: [0, L.h - 3, 0], rot: [-Math.PI / 2, 0, 0], glow: 0.65, scale: [1, 1, 1] });
  // Aussichtsdeck: Geländer mit Lichtern rund um die Dachkante, Dachaufbau
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * TAU, r = R * 0.86;
    blinkLamps.push({ x: L.x + Math.cos(a) * r, y: L.h + 1.1, z: L.z + Math.sin(a) * r, color: 0xfff0d0, size: 0.8, twinkle: 0 });
  }
  b.cyl(6, 6, 3.5, 12, 0x8b939c, { at: [L.x, L.h, L.z], emit: 0.15 });
  blinks.push({ x: L.x, y: L.h + 4, z: L.z });
  H.circle(L.x, L.z, R, L.h + 3.5);
}

function arena(b, H, lamps, blinks) {
  const L = MAP.landmarks.lanxess;
  const x = L.x, z = L.z;
  b.cyl(L.r - 4, L.r, 26, 28, 0x50555e, { at: [x, 0, z] });
  b.cyl(L.r - 3.6, L.r - 3.6, 3, 28, 0x9d8cff, { at: [x, 21, z], glow: 0.85 });
  b.cone(L.r - 3, 7, 28, 0x6b7280, { at: [x, 26, z] });
  // großer Bogen über dem Dach
  const a0 = [x - L.r - 18, z - 22], a1 = [x + L.r + 18, z + 22];
  const N = 18;
  b.withEmit(0.55, () => {
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N;
      const p = (t) => [a0[0] + (a1[0] - a0[0]) * t, L.archH * Math.sin(Math.PI * t) ** 0.85, a0[1] + (a1[1] - a0[1]) * t];
      b.beam(p(t0), p(t1), 3.2, 0xdfe3e8);
      if (i % 3 === 1 && i > 1 && i < N - 2) { const q = p(t1); b.beam(q, [q[0], 30, q[2]], 0.3, 0xdfe3e8); }
    }
  });
  for (let k = 0; k < 40; k++) { const a = (k / 40) * TAU; lamps.push({ x: x + Math.cos(a) * (L.r + 16), y: 6, z: z + Math.sin(a) * (L.r + 16), color: 0xe8eeff, size: 1.1 }); }
  blinks.push({ x: x, y: L.archH + 1.5, z });
  H.circle(x, z, L.r, 34);
  H.circle(x, z, 10, L.archH + 2);
}

function messe(b, H, blinks) {
  const L = MAP.landmarks.messeturm;
  b.box(11, 72, 11, BRICK, { at: [L.x, 0, L.z], emit: 0.25 });
  b.box(13, 4, 13, 0xffe3b0, { at: [L.x, 72, L.z], glow: 0.8 });
  b.box(13.6, 0.8, 13.6, 0x4a3a30, { at: [L.x, 76, L.z] });
  b.beam([L.x, 76.8, L.z], [L.x, L.h, L.z], 0.6, 0x9aa3ad);
  b.cyl(2.6, 2.6, 0.3, 16, 0xf2eee4, { at: [L.x, 62, L.z + 5.65], rot: [Math.PI / 2, 0, 0], glow: 0.9 });
  b.cyl(2.6, 2.6, 0.3, 16, 0xf2eee4, { at: [L.x + 5.65, 62, L.z], rot: [0, 0, Math.PI / 2], glow: 0.9 });
  blinks.push({ x: L.x, y: L.h + 0.5, z: L.z });
  H.rect(L.x, L.z, 13, 13, 0, L.h);
  // Messehallen
  const halls = [[800, -640, 110, 90], [930, -640, 110, 90], [800, -520, 110, 100], [930, -510, 110, 110], [810, -300, 130, 160], [950, -300, 100, 160]];
  for (const [hx, hz, w, d] of halls) {
    b.box(w, 20, d, 0x7f858e, { at: [hx, 0, hz] });
    for (let ox = -w / 2 + 12; ox < w / 2 - 6; ox += 16) b.box(2, 0.4, d - 8, COOL, { at: [hx + ox, 20, hz], glow: 0.55 });
    b.box(w * 0.6, 4, 0.3, WARM, { at: [hx, 1, hz + d / 2 + 0.1], glow: 0.8 });
    H.rect(hx, hz, w, d, 0, 21);
  }
  // Bahnhof Deutz
  b.withEmit(6.34, () => b.box(100, 12, 40, 0x8a7f70, { at: [650, 0, -116] }));
  for (let x = 606; x <= 694; x += 8) for (const sz of [-1, 1]) b.box(3.2, 5.5, 0.3, 0xffcf8f, { at: [x, 3, -116 + sz * 20.05], glow: 0.85 });
  b.withEmit(6.34, () => b.box(16, 22, 16, 0x8a7f70, { at: [604, 0, -100] }));   // Uhrturm am Vorplatz
  pyramidRoof(b, 604, 22, -100, 17, 6, 17, SLATE);
  b.cyl(2.2, 2.2, 0.3, 16, 0xf2eee4, { at: [604, 17, -91.9], rot: [Math.PI / 2, 0, 0], glow: 0.9 });
  b.geo(UNIT.roofX, 0x5c6470, { at: [650, 12, -116], scale: [100, 7, 42] });
  b.withEmit(6.34, () => {
    b.geo(UNIT.gableXm, 0x8a7f70, { at: [650, 12, -116], scale: [100, 7, 40] });
    b.geo(UNIT.gableXp, 0x8a7f70, { at: [650, 12, -116], scale: [100, 7, 40] });
  });
  b.box(1, 9, 32, 0xffd8a0, { at: [600, 1.5, -116], glow: 0.8 });
  b.box(1, 9, 32, 0xffd8a0, { at: [700, 1.5, -116], glow: 0.8 });
  H.rect(650, -116, 100, 40, 0, 19);
  H.rect(604, -100, 17, 17, 0, 28);
}
