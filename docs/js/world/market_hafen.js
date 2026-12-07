// Markt am Hafen: Kai mit Pollern, maritime Buden, ein großer Anker und die offene Podest-Bühne für das Rentier-Glockenspiel
// (Runde 9). Die Bühne hat kein Dach: Segeltuch-Rückwand zwischen zwei Masten, seitlich zwei Lichttürme.
// Blick von viewPos über die Bühne nach Süden auf die Kranhäuser.
import * as THREE from 'three';
import { MAP, rheinX } from './map.js';
import { MarketKit, C, toW, scatter } from './market_kit.js';

const NAMES = ['Fischbrötchen Fiete', 'Kombüse', 'Smutjes Suppen', 'Leuchtturm-Punsch', 'Seemannsgarn', 'Kapitänsgrog', 'Ankerplatz-Waffeln', 'Matrosen-Maronen'];
const STAGE = { w: 16, d: 7, h: 1 };

export function buildHafenMarket(ctx, opts) {
  const k = new MarketKit('hafen', ctx, opts);
  const m = k.m, b = k.b, rng = k.rng;
  const bank = (z) => rheinX(z) - MAP.rhein.width / 2;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // Bühne: Rückseite nach Süden zu den Kranhäusern, Front nach Nordnordwest
  const S = { x: 258, z: 790 };
  const kh = MAP.landmarks.kranhaus[1];
  const fdx = S.x - (kh.x + 20), fdz = S.z - kh.z, fl = Math.hypot(fdx, fdz);
  const f = { x: fdx / fl, z: fdz / fl };
  const yaw = Math.atan2(f.x, f.z);
  const L = (lx, ly, lz) => toW(S.x, S.z, yaw, lx, ly, lz);
  const lateral = (x, z) => (x - S.x) * f.z - (z - S.z) * f.x;
  const along = (x, z) => (x - S.x) * f.x + (z - S.z) * f.z;

  // ── Boden bis zur Kaikante ──
  const ring = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const z = m.z + Math.sin(a) * m.clear;
    ring.push([Math.min(m.x + Math.cos(a) * m.clear, bank(z) - 0.3), -z]);
  }
  b.extrude(ring, 0.16, 0x666b7c, { at: [0, 0.08, 0], rot: [-Math.PI / 2, 0, 0], emit: 5 });

  // ── Bühne ──
  b.push(); b.move(S.x, 0, S.z); b.rotY(yaw);
  b.box(STAGE.w, STAGE.h, STAGE.d, 0x5e4432, { emit: 0.3 });
  for (let i = -3; i <= 3; i++) b.box(STAGE.w, 0.02, 0.05, 0x3a2a1e, { at: [0, STAGE.h, i * 0.95] });
  b.box(STAGE.w + 0.1, STAGE.h - 0.05, 0.06, 0x7a1a1e, { at: [0, 0.02, STAGE.d / 2 + 0.03], emit: 0.35 });
  for (let i = 0; i < 4; i++) b.box(2.4, 0.25 * (i + 1), 0.4, 0x5e4432, { at: [-STAGE.w / 2 - 0.2 - (3 - i) * 0.4, 0, 2.2], rot: [0, Math.PI / 2, 0], emit: 0.25 });
  // Rückwand: Segeltuch zwischen zwei Masten, mit Steuerrad und Rettungsringen
  const zb = -STAGE.d / 2 - 0.7;
  for (const s of [-1, 1]) {
    b.beam([s * 7.8, 0, zb], [s * 7.8, 12.5, zb], 0.4, 0x4a3a2c, { emit: 0.2 });
    b.beam([s * 7.8, 12.5, zb], [s * 7.8, 13.6, zb], 0.15, 0xd9a441, { emit: 0.5 });
  }
  b.beam([-7.8, 9.2, zb], [7.8, 9.2, zb], 0.22, 0x4a3a2c, { emit: 0.2 });
  // dunkelblaues Tuch: der Hintergrund bleibt dunkler als der beleuchtete Bühnenboden
  b.quad([-7.4, 1.4, zb], [7.4, 1.4, zb], [7.2, 9.0, zb], [-7.2, 9.0, zb], 0x22304e, { emit: 0.25 });
  b.quad([7.4, 1.4, zb - 0.02], [-7.4, 1.4, zb - 0.02], [-7.2, 9.0, zb - 0.02], [7.2, 9.0, zb - 0.02], 0x1a2238, { emit: 0.1 });
  b.withEmit(0.35, () => {
    b.torus(1.7, 0.13, 0xc8963c, { at: [0, 5.4, zb + 0.2], rot: [Math.PI / 2, 0, 0], seg: 20, segT: 5 });
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.beam([0, 5.4, zb + 0.2], [Math.cos(a) * 2.2, 5.4 + Math.sin(a) * 2.2, zb + 0.2], 0.12, 0xc8963c); }
    for (const s of [-1, 1]) b.torus(0.75, 0.2, s < 0 ? 0xd8342c : 0xf0ece4, { at: [s * 4.8, 4.0, zb + 0.25], rot: [Math.PI / 2, 0, 0], seg: 14, segT: 5 });
  });
  // seitliche Lichttürme (Fachwerk) vorn neben der Bühne
  const towers = [];
  for (const s of [-1, 1]) {
    const tx = s * (STAGE.w / 2 + 1.6), tz = 2.4, TH = 13.5, h = 0.45;
    for (const [cx, cz] of [[-h, -h], [h, -h], [h, h], [-h, h]]) b.beam([tx + cx, 0, tz + cz], [tx + cx, TH, tz + cz], 0.12, 0x9aa3ad, { emit: 0.25 });
    for (let y = 0; y < TH - 1; y += 1.5) {
      b.beam([tx - h, y, tz - h], [tx + h, y + 1.5, tz - h], 0.06, 0x9aa3ad, { emit: 0.2 });
      b.beam([tx + h, y, tz + h], [tx - h, y + 1.5, tz + h], 0.06, 0x9aa3ad, { emit: 0.2 });
      b.beam([tx - h, y, tz + h], [tx - h, y + 1.5, tz - h], 0.06, 0x9aa3ad, { emit: 0.2 });
      b.beam([tx + h, y, tz - h], [tx + h, y + 1.5, tz + h], 0.06, 0x9aa3ad, { emit: 0.2 });
    }
    b.box(1.6, 0.2, 1.6, C.iron, { at: [tx, TH, tz] });
    for (const dy of [0.3, 1.1]) b.box(0.6, 0.55, 0.6, 0xfff4e0, { at: [tx - s * 0.3, TH + dy, tz], glow: 1.6 });
    towers.push(L(tx, TH + 0.8, tz));
  }
  b.pop();
  for (const p of towers) k.light(p[0], p[1], p[2], 0xfff4e0, 2.2, 0.02);
  // Lichter: Kante der Bühne, Oberkante des Segels; helle Flecken auf dem Bühnenboden
  for (let i = 0; i < 40; i++) { const p = L(-STAGE.w / 2 + (STAGE.w * i) / 39, STAGE.h + 0.05, STAGE.d / 2 + 0.08); k.light(p[0], p[1], p[2], i % 2 ? 0xffd27a : 0xfff2d8, 0.4, 0.3); }
  for (let i = 0; i < 30; i++) { const t = i / 29; const p = L(-7.2 + 14.4 * t, 9.0 + 0.35 * Math.sin(t * Math.PI) - 0.2, zb + 0.1); k.light(p[0], p[1], p[2], [0xffd27a, 0x7ab0ff, 0xff6a4a][i % 3], 0.4, 0.3); }
  for (const lx of [-4.5, 0, 4.5]) { const p = L(lx, 0, 0.4); k.pools.add(p[0], STAGE.h + 0.04, p[2], 5.2, 0xfff0d8, 0.62); }
  const fp = L(0, 0, STAGE.d / 2 + 4);
  k.pool(fp[0], fp[2], 9, C.warm, 0.4);

  // ── Kai: Poller, Lichterkette auf Pfosten, Anker ──
  for (let z = m.z - 42; z <= m.z + 42; z += 7) {
    const x = bank(z) - 0.9;
    if (Math.hypot(x - m.x, z - m.z) > m.clear) continue;
    b.cyl(0.3, 0.36, 0.75, 8, 0x2a2c33, { at: [x, 0, z], emit: 0.1 });
    b.cyl(0.42, 0.42, 0.14, 8, 0x2a2c33, { at: [x, 0.75, z], emit: 0.1 });
    b.box(0.1, 1.2, 0.1, C.iron, { at: [x + 0.4, 0, z + 3.5] });
    k.chain([x + 0.4, 1.2, z + 3.5], [x + 0.4, 1.2, z + 10.5], 10, 0.25, [0xfff0d0, 0x9fd0ff]);
  }
  const ax = bank(752) - 7, az = 752;
  b.withEmit(0.25, () => {
    b.box(1.4, 0.4, 1.4, C.stone, { at: [ax, 0, az] });
    b.beam([ax, 0.4, az], [ax, 5.2, az], 0.4, 0x2e3138);
    b.beam([ax - 1.8, 4.6, az], [ax + 1.8, 4.6, az], 0.3, 0x2e3138);
    b.torus(0.5, 0.1, 0x2e3138, { at: [ax, 5.6, az], rot: [Math.PI / 2, 0, 0], seg: 12, segT: 4 });
    for (const s of [-1, 1]) {
      b.beam([ax, 0.8, az], [ax + s * 1.6, 1.4, az], 0.32, 0x2e3138);
      b.beam([ax + s * 1.6, 1.4, az], [ax + s * 2.1, 2.4, az], 0.28, 0x2e3138);
      b.box(0.7, 0.6, 0.3, 0x2e3138, { at: [ax + s * 2.1, 2.3, az], rot: [0, 0, s * 0.5] });
    }
  });
  k.pool(ax, az, 5, C.warm, 0.4);
  // Kisten, Taurollen, Rettungsringe
  for (const [x, z, n] of [[bank(735) - 3, 735, 3], [bank(800) - 4, 800, 2], [228, 806, 2]]) {
    for (let i = 0; i < n; i++) b.box(1.2, 1.0, 1.2, i % 2 ? 0x7a5a3a : 0x6a4a2e, { at: [x + (i % 2) * 1.3, Math.floor(i / 2) * 1.0, z + (i > 1 ? 0.6 : 0)], rot: [0, i * 0.3, 0], emit: 0.12 });
    b.torus(0.55, 0.16, 0xb8a888, { at: [x - 1.6, 0.16, z], seg: 12, segT: 4, emit: 0.15 });
  }

  // ── Buden (seitlich, außerhalb der Blickachse) ──
  const stallSpots = [
    [226, 758, Math.PI / 2], [226, 768, Math.PI / 2], [226, 778, Math.PI / 2], [229, 788, Math.PI / 2 + 0.35],
    [284, 742, -Math.PI / 2], [284, 751.5, -Math.PI / 2], [283, 761, -Math.PI / 2 - 0.25],
  ];
  stallSpots.forEach(([x, z, yw], i) => {
    k.stall(x, z, yw, { w: 4.2, d: 2.6, roof: i % 3 === 1 ? C.roofRed : C.roofBlue, name: NAMES[i % NAMES.length], signStyle: 3,
      lightCols: [0xfff0d0, 0x9fd0ff, 0xfff0d0, 0xff6a4a] });
  });
  // Laternen am Rand, Tannen hinter der Bühne (dunkler als die Bühne)
  for (const [x, z] of [[236, 746], [272, 732], [242, 812], [282, 812], [218, 790], [250, 734]]) k.lantern(x, z, 4.6, 0xffe2b8);
  for (const [x, z, s] of [[240, 808, 1.1], [276, 812, 1.0], [262, 816, 1.3], [222, 800, 0.9]]) k.fir(x, z, s, 8);

  // ── Besucher: seitlich und hinter der Kamera (die Sicht auf die Bühne bleibt frei) ──
  const crowd = scatter(rng, 30, () => {
    const a = rng.next() * Math.PI * 2, r = 6 + rng.next() * (m.clear - 8);
    return [m.x + Math.cos(a) * r, m.z + Math.sin(a) * r];
  }, (x, z) => {
    if (x > bank(z) - 2) return false;
    const al = along(x, z), la = Math.abs(lateral(x, z));
    if (al > -5 && al < 21 && la < 12) return false;
    if (al > 0 && la < 10.5) return false;
    if (al < -5) return false;
    return !stallSpots.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 4.2) && Math.hypot(x - ax, z - az) > 3;
  }, 1.2).map(([x, z]) => [x, z, Math.atan2(S.x - x, S.z - z) + (rng.next() - 0.5) * 0.7]);

  const stage = V(S.x, STAGE.h, S.z);
  const anchors = {
    stage, stageYaw: yaw, stageSize: { w: STAGE.w, d: STAGE.d, clear: 40 },
    viewPos: V(S.x + f.x * 17, STAGE.h + 4.5, S.z + f.z * 17), viewTarget: V(S.x, STAGE.h + 1.8, S.z),
    hover: V(S.x + f.x * 4, 28, S.z + f.z * 4),
  };
  return k.finish({ anchors, crowdSpots: crowd });
}
