// Markt in der Altstadt: Platz vor einer Zeile bunter Giebelhäuser, davor sechs Buden, ein Brunnen und Schneehaufen.
// Bühne der Schneeballschlacht (Runde 6): Hans Muff taucht in Fenstern, hinter Giebeln, in Buden und hinter Fässern auf.
// Jede Auftauchstelle (anchors.spots) ist die Brusthöhe einer 2,2 m großen Figur; senkt sie sich um 2,4 m ab, verschwindet
// sie vollständig hinter echter Deckung (Brüstung, Mauer, Giebel, Fass oder Boden).
import * as THREE from 'three';
import { UNIT } from './city_kit.js';
import { MarketKit, C, scatter } from './market_kit.js';

const NAMES = ['Altstadt-Glühwein', 'Heimelige Hütte', 'Rievkooche-Stand', 'Kölsch & Kakao', 'Bratapfel-Bude', 'Zum Ofenhaus'];
const COLS = [0xd98c6a, 0xe2b45a, 0x8fb8a2, 0xcf8a86, 0x86a6c8, 0xeadcb4, 0xc4a0c8, 0xb8603f, 0xf0c890, 0x9fc0b8, 0xd6a070, 0xe6e0d0];
const ROOFS = [0x4a4f5c, 0x5a4a48, 0x3f4756, 0x4d4a52];

export function buildAltstadtMarket(ctx, opts) {
  const k = new MarketKit('altstadt', ctx, opts);
  const m = k.m, b = k.b, rng = k.rng;
  const F = m.z - 8;                 // Hausfront (Blick nach Süden zum Platz)
  const view = new THREE.Vector3(m.x, 9, m.z + 34);
  const target = new THREE.Vector3(m.x, 6.8, m.z - 5);
  const spots = [];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  k.floor(m.clear, 0x6b6f82);

  // ── Giebelhäuser an der Nordseite ──
  const widths = [7.6, 7.0, 8.2, 7.2, 7.8, 7.0, 7.6, 7.4, 8.0, 7.0, 7.8, 7.4];
  // pro Haus: Traufhöhe, Dachhöhe, Fensterloch (Brusthöhe der Figur) und ob hinter dem Giebel eine Stelle ist
  const plan = {
    4: { eave: 11.2, rh: 3.9, win: 8.5, roofSpot: true },
    5: { eave: 12.0, rh: 3.6, win: 5.6 },
    6: { eave: 11.6, rh: 3.8, win: 9.4 },
    7: { eave: 10.8, rh: 4.0, win: 5.8, roofSpot: true },
  };
  let x0 = m.x - 44;
  const houses = [];
  widths.forEach((w, i) => {
    const x = x0 + w / 2;
    x0 += w;
    const p = plan[i] || { eave: 10.5 + rng.next() * 3.5, rh: 3.6 + rng.next() * 1.4, steps: rng.next() < 0.35 };
    houses.push({ i, x, w, ...p, col: COLS[(i * 5 + 3) % COLS.length], roofCol: rng.pick(ROOFS), d: 11 });
  });
  for (const h of houses) {
    const xa = h.x - h.w / 2, xb = h.x + h.w / 2, zb = F - h.d;
    // nur wenige Fassadenfenster hell, damit die vier Spielfenster hervorstechen
    const lit = 4 + 0.12 + rng.next() * 0.14;
    // Wände: Rückseite und Front (die Front mit echtem Loch, falls hier eine Auftauchstelle ist)
    b.withEmit(lit, () => {
      b.quad([xb, 0, zb], [xa, 0, zb], [xa, h.eave, zb], [xb, h.eave, zb], h.col);
      if (h.i === 0) b.quad([xa, 0, zb], [xa, 0, F], [xa, h.eave, F], [xa, h.eave, zb], h.col);
      if (h.i === houses.length - 1) b.quad([xb, 0, F], [xb, 0, zb], [xb, h.eave, zb], [xb, h.eave, F], h.col);
      if (h.win) {
        const hw = 1.0, y0 = h.win - 1.2, y1 = h.win + 1.2, wx0 = h.x - hw, wx1 = h.x + hw;
        b.quad([xa, 0, F], [wx0, 0, F], [wx0, h.eave, F], [xa, h.eave, F], h.col);
        b.quad([wx1, 0, F], [xb, 0, F], [xb, h.eave, F], [wx1, h.eave, F], h.col);
        b.quad([wx0, 0, F], [wx1, 0, F], [wx1, y0, F], [wx0, y0, F], h.col);
        b.quad([wx0, y1, F], [wx1, y1, F], [wx1, h.eave, F], [wx0, h.eave, F], h.col);
      } else b.quad([xa, 0, F], [xb, 0, F], [xb, h.eave, F], [xa, h.eave, F], h.col);
    });
    if (h.win) {
      // dunkler Raum hinter dem Fenster (1,5 m tief), Rahmen und offene Läden
      const hw = 1.0, y0 = h.win - 1.2, y1 = h.win + 1.2, wx0 = h.x - hw, wx1 = h.x + hw, zi = F - 1.5;
      const D = 0x0b0a0e;
      // Flächen zeigen nach innen (Reihenfolge so, dass die Vorderseite zum Platz bzw. in den Raum weist)
      b.quad([wx0, y0, zi], [wx1, y0, zi], [wx1, y1, zi], [wx0, y1, zi], D, { emit: 0 });
      b.quad([wx0, y1, zi], [wx0, y1, F], [wx0, y0, F], [wx0, y0, zi], D, { emit: 0 });
      b.quad([wx1, y1, F], [wx1, y1, zi], [wx1, y0, zi], [wx1, y0, F], D, { emit: 0 });
      b.quad([wx1, y0, F], [wx1, y0, zi], [wx0, y0, zi], [wx0, y0, F], 0x15120f, { emit: 0 });
      b.quad([wx1, y1, zi], [wx1, y1, F], [wx0, y1, F], [wx0, y1, zi], D, { emit: 0 });
      b.withEmit(0.3, () => {
        b.box(2 * hw + 0.5, 0.22, 0.3, 0xeee8dc, { at: [h.x, y0 - 0.22, F + 0.05] });
        b.box(2 * hw + 0.4, 0.22, 0.25, 0xeee8dc, { at: [h.x, y1, F + 0.05] });
        b.box(0.2, y1 - y0, 0.25, 0xeee8dc, { at: [wx0 - 0.1, y0, F + 0.05] });
        b.box(0.2, y1 - y0, 0.25, 0xeee8dc, { at: [wx1 + 0.1, y0, F + 0.05] });
        b.box(1.0, y1 - y0 - 0.2, 0.08, 0x2f6a4a, { at: [wx0 - 0.75, y0 + 0.1, F + 0.08] });
        b.box(1.0, y1 - y0 - 0.2, 0.08, 0x2f6a4a, { at: [wx1 + 0.75, y0 + 0.1, F + 0.08] });
      });
      b.box(2 * hw + 0.6, 0.35, 0.5, 0xc0392b, { at: [h.x, y0 - 0.55, F + 0.2], emit: 0.3 });
      spots.push({ pos: V(h.x, h.win, F - 0.8), kind: 'fenster' });
    }
    // Dach: First quer zur Straße, Giebel zum Platz
    b.geo(UNIT.roofX, [h.roofCol, C.snow], { at: [h.x, h.eave, F - h.d / 2], rot: [0, Math.PI / 2, 0], scale: [h.d + 0.5, h.rh, h.w + 0.2], emit: 0.04 });
    b.geo(UNIT.gableXp, h.col, { at: [h.x, h.eave, F - h.d / 2], rot: [0, Math.PI / 2, 0], scale: [h.d, h.rh, h.w], emit: 0.15 });
    if (h.steps) {
      for (let s = 0; s < 4; s++) {
        const ww = h.w * (1 - s / 4), hh = h.rh / 4;
        b.box(ww, hh + 0.35, 0.45, h.col, { at: [h.x, h.eave + s * hh, F + 0.02], emit: 0.15 });
      }
    } else b.geo(UNIT.gableXm, h.col, { at: [h.x, h.eave, F - h.d / 2], rot: [0, Math.PI / 2, 0], scale: [h.d, h.rh, h.w], emit: 0.15 });
    // Gesims, Giebelfenster, Erdgeschoss mit Schaufenster und Tür
    b.box(h.w + 0.1, 0.3, 0.35, 0xeee8dc, { at: [h.x, h.eave - 0.3, F + 0.1], emit: 0.25 });
    b.box(0.8, 1.0, 0.06, 0xffc070, { at: [h.x, h.eave + h.rh * 0.3, F + 0.04], glow: rng.next() < 0.6 ? 0.9 : 0.15 });
    if (!h.win || h.win > 6) b.box(h.w - 2.8, 2.0, 0.06, 0xffc888, { at: [h.x - 0.6, 0.6, F + 0.04], glow: 0.85 });
    b.box(1.1, 2.3, 0.06, 0x3a2a20, { at: [h.x + h.w / 2 - 1.0, 0, F + 0.04] });
    if (h.roofSpot) {
      // Hinter der Giebelspitze: unten deckt der Giebel ab
      spots.push({ pos: V(h.x, h.eave + h.rh + 0.55, F - 0.7), kind: 'dach' });
    }
    // Wandlaterne
    b.box(0.3, 0.5, 0.3, C.warmWhite, { at: [h.x + h.w / 2 - 0.4, 4.0, F + 0.35], glow: 1.1 });
    k.light(h.x + h.w / 2 - 0.4, 4.3, F + 0.4, C.warmWhite, 0.8, 0.05);
  }
  // Häuser dahinter und an den Seiten (Fenster aus dem Shader), damit der Platz von oben geschlossen wirkt
  for (let x = m.x - 44; x < m.x + 44;) {
    const w = 9 + rng.next() * 6;
    const eave = 9 + rng.next() * 5;
    b.withEmit(4.4 + rng.next() * 0.3, () => b.geo(UNIT.walls4, rng.pick(COLS), { at: [x + w / 2, 0, F - 11 - 8], scale: [w, eave, 15] }));
    b.geo(UNIT.roofX, [rng.pick(ROOFS), C.snow], { at: [x + w / 2, eave, F - 19], scale: [w + 0.2, 3.5, 15.6], emit: 0.04 });
    x += w;
  }
  for (const side of [-1, 1]) {
    for (let z = F + 2; z < m.z + 44;) {
      const w = 7 + rng.next() * 3, eave = 9 + rng.next() * 3, x = m.x + side * 52;
      b.withEmit(4.45 + rng.next() * 0.3, () => b.geo(UNIT.walls4, rng.pick(COLS), { at: [x, 0, z + w / 2], scale: [12, eave, w] }));
      b.geo(UNIT.roofX, [rng.pick(ROOFS), C.snow], { at: [x, eave, z + w / 2], rot: [0, Math.PI / 2, 0], scale: [w + 0.2, 3.4, 12.4], emit: 0.04 });
      z += w;
    }
  }

  // ── Buden vor den Häusern: drei offene (Auftauchstellen) und drei geschlossene ──
  const zs = m.z;
  const stallX = [m.x - 29.5, m.x - 20.5, m.x - 11, m.x, m.x + 11, m.x + 20.5];
  stallX.forEach((x, i) => {
    const open = i >= 2 && i <= 4;
    k.stall(x, zs, 0, { w: open ? 4.4 : 4.2, d: 2.6, h: open ? 3.3 : 2.5, rh: 1.3, open, roof: i % 2 ? C.roofGreen : C.roofRed, name: NAMES[i], signStyle: i % 2 ? 2 : 1 });
    if (open) spots.push({ pos: V(x, 1.9, zs - 0.4), kind: 'bude' });
  });
  // Weinfässer zwischen den offenen Buden: dahinter duckt man sich bis unter den Boden weg
  for (const x of [m.x - 5.5, m.x + 5.5]) {
    b.cyl(0.72, 0.62, 1.5, 12, 0x6b4428, { at: [x, 0, zs + 0.6], emit: 0.12 });
    for (const y of [0.25, 0.75, 1.25]) b.cyl(0.75, 0.75, 0.1, 12, 0x2a2622, { at: [x, y, zs + 0.6], emit: 0.1 });
    b.cyl(0.62, 0.62, 0.04, 12, C.snow, { at: [x, 1.5, zs + 0.6], emit: 0.2 });
    spots.push({ pos: V(x, 1.55, zs - 0.3), kind: 'tonne' });
  }

  // ── Brunnen, Tannenbaum, Schneehaufen, Laternen, Ketten an den Seiten ──
  const fx = m.x - 26, fz = m.z + 24;
  b.cyl(5.2, 5.4, 0.9, 8, C.stone, { at: [fx, 0, fz], rot: [0, Math.PI / 8, 0], emit: 0.15 });
  b.cyl(4.7, 4.7, 0.06, 8, 0xcfe0f0, { at: [fx, 0.88, fz], rot: [0, Math.PI / 8, 0], emit: 0.35 });
  b.cyl(0.7, 0.9, 3.6, 8, C.stone, { at: [fx, 0.9, fz], emit: 0.18 });
  b.cyl(1.8, 1.2, 0.5, 8, C.stone, { at: [fx, 4.5, fz], emit: 0.18 });
  b.cone(0.5, 1.6, 8, 0xd9a441, { at: [fx, 5.0, fz], emit: 0.7 });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.cone(0.12, 0.7, 4, 0xdfefff, { at: [fx + Math.cos(a) * 1.6, 3.8, fz + Math.sin(a) * 1.6], rot: [Math.PI, 0, 0], emit: 0.5 }); }
  k.chain([fx - 5, 1.0, fz], [fx + 5, 1.0, fz], 2, 0);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; k.light(fx + Math.cos(a) * 5.3, 1.0, fz + Math.sin(a) * 5.3, i % 2 ? C.warmWhite : 0x9fc8ff, 0.4, 0.3); }
  k.pool(fx, fz, 9, C.warm, 0.45);
  k.fir(m.x + 30, m.z + 22, 1.5, 34);
  k.snowHeap(m.x, m.z + 16, 2.6, 1.3);
  k.snowHeap(m.x - 38, m.z + 6, 1.8, 1.0);
  k.snowHeap(m.x + 40, m.z + 30, 2.0, 1.1);
  for (const [x, z] of [[m.x - 38, m.z + 14], [m.x + 38, m.z + 14], [m.x - 30, m.z + 40], [m.x + 30, m.z + 42], [m.x - 44, m.z - 2], [m.x + 44, m.z - 2]]) k.lantern(x, z, 4.4);
  // Lichterketten nur außerhalb der Blickachse auf die Auftauchstellen
  for (const s of [-1, 1]) {
    const xa = m.x + s * 46, xb = m.x + s * 24;
    k.chain([xa, 8.5, F + 1], [xb, 6.5, m.z + 30], 34, 0.9);
    k.chain([xa, 8.5, m.z + 20], [xb, 6.5, F + 1], 30, 0.9);
  }

  // ── Besucher: vor den geschlossenen Buden, am Brunnen, an den Rändern – nicht in der Blickachse ──
  const inView = (x, z) => x > m.x - 17 && x < m.x + 17 && z > zs - 2 && z < view.z + 2;
  const crowd = scatter(rng, 25, () => [m.x + (rng.next() - 0.5) * 92, zs + 3 + rng.next() * 40], (x, z) => {
    if (inView(x, z)) return false;
    if (Math.hypot(x - fx, z - fz) < 6.5) return false;
    if (Math.hypot(x - m.x - 30, z - m.z - 22) < 3.5) return false;
    if (Math.abs(x - m.x) > 45) return false;
    return true;
  }, 1.3).map(([x, z]) => [x, z, Math.atan2(0, -1) + (rng.next() - 0.5) * 1.6]);

  const anchors = {
    viewPos: view.clone(), viewTarget: target.clone(), spots,
    hover: V(424, 52, 250), snowHeap: V(m.x, 0, m.z + 16),
  };
  return k.finish({ anchors, crowdSpots: crowd });
}
