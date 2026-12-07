// Texturen und Materialien des Doms (Partei „dom“), alles per Canvas gemalt – keine Bilddateien.
//   glassAtlas()   2048²: Bleiglasfenster – Lanzetten mit Heiligen und Königen unter Baldachinen, Medaillons, Teppichmuster,
//                  Rosetten, große Entwürfe für Westfenster und Querhaus, abstraktes Farbquadrat-Fenster im Südquerhaus.
//   traceryAtlas() 1024 × 2048: Stein mit Maßwerk – durchbrochene Helmfläche (Alpha), Maßwerkbrüstungen (Alpha), Blendmaßwerk,
//                  Tympanon-Relief, Bronzetüren.
//   stoneTex()     512²: Quaderfugen und Verwitterung (wiederholend, im Shader von allen Seiten projiziert).
// Dazu die Sammler für Flächen mit UV (GlassSet, TexSet) und die beiden Materialien.
import * as THREE from 'three';
import { cityMaterial } from './city_kit.js';

const TAU = Math.PI * 2;
let _rng = 1;
const rnd = () => { _rng = (_rng * 16807) % 2147483647; return (_rng - 1) / 2147483646; };
const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];

function makeTex(w, h, draw, { repeat = false } = {}) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ───────────────────────────── Glas ─────────────────────────────
// Mittelalterliche Glasfarben
const G = {
  blue: '#1d3fa0', blueD: '#132a70', blueL: '#4a74d0', ruby: '#a8122c', rubyD: '#6c0a1c', green: '#1f7a3e', greenD: '#12502a',
  gold: '#e3a524', yellow: '#f4d257', violet: '#5c2a8a', white: '#ece4c8', skin: '#f1d3b2', brown: '#7a4a22', lead: '#120d0c',
  purple: '#8a2a6a', amber: '#d77a1c',
};
const ROBES = [G.ruby, G.green, G.blue, G.violet, G.gold, G.white, G.amber, G.purple];
const BGS = [G.blue, G.ruby, G.blue, G.green, G.blueD, G.ruby, G.violet, G.blue];

export const GA = 2048;
/** Zellen im Glasatlas in Pixeln { x, y, w, h } */
export const GCELL = { lancets: [], roses: [], big: {} };
for (let i = 0; i < 14; i++) GCELL.lancets.push({ x: 4 + i * 114, y: 4, w: 112, h: 1000 });
for (let i = 0; i < 2; i++) GCELL.lancets.push({ x: 1742 + i * 114, y: 1028, w: 112, h: 1000 });
for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) GCELL.roses.push({ x: 1608 + c * 220, y: 4 + r * 220, w: 216, h: 216 });
GCELL.big.west = { x: 4, y: 1028, w: 600, h: 1016 };
/** Zellen für offene, von innen beleuchtete Schallfenster (nicht in der Bildfenster-Rotation) */
GCELL.light = { lancet: 15, rose: 7 };
GCELL.big.north = { x: 610, y: 1028, w: 560, h: 1016 };
GCELL.big.south = { x: 1176, y: 1028, w: 560, h: 1016 };
/** Zelle → UV-Rechteck { u0, u1, v0, v1 } (v1 = oben) */
export const cellUV = (c, S = GA, S2 = S) => ({ u0: (c.x + 1) / S, u1: (c.x + c.w - 1) / S, v1: 1 - (c.y + 1) / S2, v0: 1 - (c.y + c.h - 1) / S2 });

function leadStroke(g, w = 2.4) { g.strokeStyle = G.lead; g.lineWidth = w; g.stroke(); }
function shape(g, pts, fill, lw = 2.4) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = fill; g.fill(); leadStroke(g, lw); }
function circ(g, x, y, r, fill, lw = 2.4) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = fill; g.fill(); if (lw) leadStroke(g, lw); }

/** Hintergrund mit Rautengitter aus Bleiruten und kleinen Perlen */
function lattice(g, x, y, w, h, bg, alt) {
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  const s = 15;
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  for (let i = -h; i < w + h; i += s) {
    g.beginPath(); g.moveTo(x + i, y); g.lineTo(x + i + h, y + h); g.moveTo(x + i, y + h); g.lineTo(x + i + h, y); leadStroke(g, 1.4);
  }
  g.fillStyle = alt;
  for (let yy = y + s / 2; yy < y + h; yy += s) for (let xx = x + ((yy - y) / s % 2 ? s / 2 : 0); xx < x + w; xx += s) { g.beginPath(); g.arc(xx, yy, 1.8, 0, TAU); g.fill(); }
  g.restore();
}
/** Farbige Randborte mit Perlen */
function border(g, x, y, w, h, col, bw = 8) {
  g.fillStyle = col;
  g.fillRect(x, y, bw, h); g.fillRect(x + w - bw, y, bw, h);
  g.fillStyle = G.white;
  for (let yy = y + 8; yy < y + h; yy += 18) { g.beginPath(); g.arc(x + bw / 2, yy, 2, 0, TAU); g.arc(x + w - bw / 2, yy, 2, 0, TAU); g.fill(); }
  g.beginPath(); g.moveTo(x + bw, y); g.lineTo(x + bw, y + h); g.moveTo(x + w - bw, y); g.lineTo(x + w - bw, y + h); leadStroke(g, 2);
}
/** Gemalter Baldachin: Spitzbogen mit Dreipass, Ziergiebel mit Krabben, zwei Seitenfialen */
function canopy(g, x, y, w, h, bg) {
  const cx = x + w / 2, gold = G.gold, white = G.white;
  // Seitenfialen
  for (const px of [x + w * 0.14, x + w * 0.86]) {
    shape(g, [[px - 5, y + h], [px - 5, y + h * 0.3], [px, y + h * 0.12], [px + 5, y + h * 0.3], [px + 5, y + h]], white, 1.6);
  }
  // Giebel
  shape(g, [[x + w * 0.2, y + h * 0.62], [cx, y + h * 0.08], [x + w * 0.8, y + h * 0.62]], gold, 2);
  for (let i = 1; i < 4; i++) { const t = i / 4; circ(g, x + w * 0.2 + (cx - x - w * 0.2) * t - 4, y + h * 0.62 - (h * 0.54) * t, 3.2, G.yellow, 1.2); circ(g, x + w * 0.8 - (x + w * 0.8 - cx) * t + 4, y + h * 0.62 - (h * 0.54) * t, 3.2, G.yellow, 1.2); }
  circ(g, cx, y + h * 0.36, w * 0.11, G.ruby, 1.6);
  // Bogen mit Dreipass
  g.beginPath(); g.moveTo(x + w * 0.18, y + h); g.lineTo(x + w * 0.18, y + h * 0.74);
  g.quadraticCurveTo(x + w * 0.2, y + h * 0.52, cx, y + h * 0.48); g.quadraticCurveTo(x + w * 0.8, y + h * 0.52, x + w * 0.82, y + h * 0.74);
  g.lineTo(x + w * 0.82, y + h); g.closePath(); g.fillStyle = white; g.fill(); leadStroke(g, 2);
  g.beginPath(); g.moveTo(x + w * 0.26, y + h); g.lineTo(x + w * 0.26, y + h * 0.78);
  g.quadraticCurveTo(x + w * 0.28, y + h * 0.6, cx, y + h * 0.57); g.quadraticCurveTo(x + w * 0.72, y + h * 0.6, x + w * 0.74, y + h * 0.78);
  g.lineTo(x + w * 0.74, y + h); g.closePath(); g.fillStyle = bg; g.fill(); leadStroke(g, 1.6);
  for (const dx of [-0.13, 0, 0.13]) circ(g, cx + w * dx, y + h * 0.7 - (dx ? 0 : h * 0.05), w * 0.06, G.yellow, 1.2);
}
/** Stehende Gestalt: Nimbus, Kopf, Gewand, Mantel, Hände, Attribut. kind: 0 König, 1 Bischof, 2 Apostel, 3 Heilige, 4 Prophet, 5 Madonna */
function figure(g, cx, top, H, kind, robe, mantle) {
  const W = H * 0.36;
  const hy = top + H * 0.11, hr = H * 0.052;
  circ(g, cx, hy, hr * 1.85, G.gold, 2);
  // Gewand
  shape(g, [[cx - W * 0.34, top + H * 0.2], [cx + W * 0.34, top + H * 0.2], [cx + W * 0.55, top + H * 0.97], [cx - W * 0.55, top + H * 0.97]], robe);
  // Mantel
  shape(g, [[cx - W * 0.36, top + H * 0.21], [cx + W * 0.1, top + H * 0.24], [cx + W * 0.52, top + H * 0.62], [cx + W * 0.42, top + H * 0.86], [cx - W * 0.5, top + H * 0.9]], mantle);
  g.beginPath(); g.moveTo(cx - W * 0.1, top + H * 0.4); g.lineTo(cx - W * 0.2, top + H * 0.86); g.moveTo(cx + W * 0.12, top + H * 0.46); g.lineTo(cx + W * 0.05, top + H * 0.88); leadStroke(g, 1.4);
  // Füße
  circ(g, cx - W * 0.16, top + H * 0.985, H * 0.02, G.brown, 1.2); circ(g, cx + W * 0.16, top + H * 0.985, H * 0.02, G.brown, 1.2);
  // Kopf mit Haar und Bart
  const old = kind === 4 || kind === 2;
  circ(g, cx, hy, hr, G.skin, 1.8);
  g.beginPath(); g.arc(cx, hy - hr * 0.15, hr * 1.02, Math.PI * 1.05, Math.PI * 1.95); g.lineWidth = hr * 0.5; g.strokeStyle = kind === 5 || kind === 3 ? G.amber : old ? '#d9d2c0' : G.brown; g.stroke();
  if (kind === 0 || kind === 2 || kind === 4) shape(g, [[cx - hr * 0.7, hy + hr * 0.35], [cx + hr * 0.7, hy + hr * 0.35], [cx, hy + hr * 1.6]], old ? '#d9d2c0' : G.brown, 1.4);
  g.fillStyle = G.lead; g.fillRect(cx - hr * 0.45, hy - hr * 0.1, 2, 2); g.fillRect(cx + hr * 0.3, hy - hr * 0.1, 2, 2);
  // Kopfschmuck
  if (kind === 0 || kind === 5) shape(g, [[cx - hr, hy - hr * 0.7], [cx - hr, hy - hr * 1.6], [cx - hr * 0.5, hy - hr * 1.15], [cx, hy - hr * 1.75], [cx + hr * 0.5, hy - hr * 1.15], [cx + hr, hy - hr * 1.6], [cx + hr, hy - hr * 0.7]], G.yellow, 1.6);
  if (kind === 1) shape(g, [[cx - hr * 0.9, hy - hr * 0.7], [cx, hy - hr * 2.3], [cx + hr * 0.9, hy - hr * 0.7]], G.white, 1.6);
  // Hände
  circ(g, cx - W * 0.14, top + H * 0.42, H * 0.022, G.skin, 1.2); circ(g, cx + W * 0.2, top + H * 0.38, H * 0.022, G.skin, 1.2);
  // Attribut
  const ax = cx + W * 0.27;
  if (kind === 0) { g.beginPath(); g.moveTo(ax, top + H * 0.2); g.lineTo(ax, top + H * 0.6); g.strokeStyle = G.yellow; g.lineWidth = 4; g.stroke(); circ(g, ax, top + H * 0.19, 5, G.yellow, 1.4); }
  else if (kind === 1) { g.beginPath(); g.moveTo(ax, top + H * 0.92); g.lineTo(ax, top + H * 0.14); g.arc(ax - 7, top + H * 0.14, 7, 0, Math.PI * 1.4, true); g.strokeStyle = G.yellow; g.lineWidth = 3.5; g.stroke(); }
  else if (kind === 2) shape(g, [[cx - W * 0.05, top + H * 0.33], [cx + W * 0.28, top + H * 0.31], [cx + W * 0.3, top + H * 0.45], [cx - W * 0.03, top + H * 0.47]], G.ruby, 1.6);
  else if (kind === 3) { g.beginPath(); g.moveTo(ax - 2, top + H * 0.55); g.quadraticCurveTo(ax + 6, top + H * 0.3, ax - 4, top + H * 0.14); g.strokeStyle = G.green; g.lineWidth = 6; g.stroke(); }
  else if (kind === 4) shape(g, [[cx - W * 0.4, top + H * 0.5], [cx + W * 0.45, top + H * 0.44], [cx + W * 0.47, top + H * 0.5], [cx - W * 0.38, top + H * 0.56]], G.white, 1.4);
  else if (kind === 5) { circ(g, cx + W * 0.12, top + H * 0.3, H * 0.075, G.white, 1.6); circ(g, cx + W * 0.13, top + H * 0.26, H * 0.04, G.gold, 1.2); circ(g, cx + W * 0.13, top + H * 0.265, H * 0.025, G.skin, 1); }
}
/** Medaillon mit Motiv */
function medallion(g, cx, cy, r, bg, k) {
  circ(g, cx, cy, r + 6, G.gold, 2);
  circ(g, cx, cy, r, bg, 2);
  const m = k % 5;
  if (m === 0) { // Stern
    const p = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, rr = i % 2 ? r * 0.35 : r * 0.78; p.push([cx + Math.sin(a) * rr, cy - Math.cos(a) * rr]); }
    shape(g, p, G.yellow, 1.6);
  } else if (m === 1) { shape(g, [[cx - r * 0.15, cy - r * 0.7], [cx + r * 0.15, cy - r * 0.7], [cx + r * 0.15, cy - r * 0.15], [cx + r * 0.6, cy - r * 0.15], [cx + r * 0.6, cy + r * 0.15], [cx + r * 0.15, cy + r * 0.15], [cx + r * 0.15, cy + r * 0.7], [cx - r * 0.15, cy + r * 0.7], [cx - r * 0.15, cy + r * 0.15], [cx - r * 0.6, cy + r * 0.15], [cx - r * 0.6, cy - r * 0.15], [cx - r * 0.15, cy - r * 0.15]], G.white, 1.6); }
  else if (m === 2) { circ(g, cx, cy - r * 0.35, r * 0.25, G.skin, 1.4); circ(g, cx, cy - r * 0.35, r * 0.4, 'rgba(0,0,0,0)', 0); shape(g, [[cx - r * 0.5, cy + r * 0.7], [cx - r * 0.25, cy - r * 0.1], [cx + r * 0.25, cy - r * 0.1], [cx + r * 0.5, cy + r * 0.7]], pick([G.ruby, G.green, G.white]), 1.6); }
  else if (m === 3) { for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; circ(g, cx + Math.sin(a) * r * 0.42, cy - Math.cos(a) * r * 0.42, r * 0.3, i % 2 ? G.ruby : G.white, 1.4); } circ(g, cx, cy, r * 0.25, G.yellow, 1.4); }
  else { shape(g, [[cx, cy - r * 0.75], [cx + r * 0.22, cy - r * 0.1], [cx + r * 0.65, cy + r * 0.1], [cx + r * 0.2, cy + r * 0.25], [cx, cy + r * 0.75], [cx - r * 0.2, cy + r * 0.25], [cx - r * 0.65, cy + r * 0.1], [cx - r * 0.22, cy - r * 0.1]], G.yellow, 1.6); }
}
/** Teppichmuster aus Rauten */
function carpet(g, x, y, w, h, a, b) {
  g.fillStyle = a; g.fillRect(x, y, w, h);
  const s = 18;
  for (let yy = y; yy < y + h; yy += s) for (let xx = x + ((yy - y) / s % 2 ? s / 2 : 0) - s / 2; xx < x + w; xx += s) {
    shape(g, [[xx + s / 2, yy], [xx + s, yy + s / 2], [xx + s / 2, yy + s], [xx, yy + s / 2]], b, 1.2);
    circ(g, xx + s / 2, yy + s / 2, 2.5, G.yellow, 0);
  }
}
const ironBars = (g, x, y, w, h, step) => { g.fillStyle = '#0b0908'; for (let yy = y + step; yy < y + h; yy += step) g.fillRect(x, yy - 2, w, 4); };

/** Eine Lanzetten-Bahn mit Figurenstufen (oben Baldachin + Gestalt), darunter Medaillon und Teppich. */
function lancetColumn(g, x, y, w, h, k, tiers = 1, tierH = null) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  const bg = BGS[k % BGS.length], alt = k % 2 ? G.yellow : G.white;
  lattice(g, x, y, w, h, bg, alt);
  const th = tierH || w * 3.0;
  let yy = y + 4;
  for (let t = 0; t < tiers; t++) {
    canopy(g, x + 4, yy, w - 8, th * 0.34, bg === G.ruby ? G.blue : G.ruby);
    const kind = (k + t * 3) % 6;
    const robe = ROBES[(k * 3 + t) % ROBES.length], mantle = ROBES[(k * 5 + t * 2 + 3) % ROBES.length];
    figure(g, x + w / 2, yy + th * 0.36, th * 0.6, kind, robe, mantle === robe ? G.white : mantle);
    g.fillStyle = G.green; g.fillRect(x + 6, yy + th * 0.965, w - 12, th * 0.035);
    yy += th;
  }
  // Medaillons und Teppich bis unten
  while (yy < y + h - 20) {
    const r = Math.min(w * 0.36, 44);
    carpet(g, x, yy, w, r * 2.8, k % 2 ? G.blueD : G.rubyD, k % 2 ? G.ruby : G.blue);
    medallion(g, x + w / 2, yy + r * 1.4, r, k % 2 ? G.ruby : G.blue, k + Math.round(yy));
    yy += r * 2.8;
  }
  border(g, x, y, w, h, k % 3 === 0 ? G.ruby : k % 3 === 1 ? G.gold : G.green);
  ironBars(g, x, y, w, h, w * 1.05);
  g.restore();
}
/** Rosette: Blätterkranz, Ringe, Mitte mit Madonna oder Stern */
function rosette(g, cx, cy, R, k) {
  circ(g, cx, cy, R, G.blueD, 2);
  const n = [6, 8, 12, 8][k % 4];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    g.save(); g.translate(cx + Math.sin(a) * R * 0.58, cy - Math.cos(a) * R * 0.58); g.rotate(a);
    g.beginPath(); g.ellipse(0, 0, R * (n > 8 ? 0.16 : 0.22), R * 0.36, 0, 0, TAU); g.fillStyle = i % 2 ? G.ruby : (k % 2 ? G.green : G.blue); g.fill(); leadStroke(g, 2);
    circ(g, 0, 0, R * 0.08, G.yellow, 1.4);
    g.restore();
  }
  g.beginPath(); g.arc(cx, cy, R * 0.97, 0, TAU); g.lineWidth = R * 0.06; g.strokeStyle = G.gold; g.stroke();
  circ(g, cx, cy, R * 0.32, G.gold, 2);
  circ(g, cx, cy, R * 0.25, k % 2 ? G.ruby : G.blue, 2);
  if (k % 3 === 0) { circ(g, cx, cy - R * 0.02, R * 0.1, G.skin, 1.4); shape(g, [[cx - R * 0.15, cy + R * 0.22], [cx - R * 0.07, cy + R * 0.07], [cx + R * 0.07, cy + R * 0.07], [cx + R * 0.15, cy + R * 0.22]], G.blueL, 1.4); }
  else medallion(g, cx, cy, R * 0.18, k % 2 ? G.ruby : G.blue, k);
}
/** Feine Unterschiede je Scheibe (Glas ist nie ganz gleichmäßig) */
function paneNoise(g, x, y, w, h, s = 7) {
  for (let yy = y; yy < y + h; yy += s) for (let xx = x; xx < x + w; xx += s) {
    const v = rnd();
    g.fillStyle = v < 0.5 ? `rgba(0,0,0,${(0.5 - v) * 0.28})` : `rgba(255,240,210,${(v - 0.5) * 0.14})`;
    g.fillRect(xx, yy, s, s);
  }
}

/** Großes Fenster nach Lage der Lanzetten und Rose (aus glassLayout). style: 'figures' | 'squares' */
function bigWindow(g, c, L, style) {
  const px = (x) => c.x + (x / L.w + 0.5) * c.w, py = (y) => c.y + (1 - y / L.h) * c.h;
  g.fillStyle = G.lead; g.fillRect(c.x, c.y, c.w, c.h);
  let k = 3;
  for (const ln of L.lancets) {
    const x0 = px(ln.cx - ln.lw / 2), x1 = px(ln.cx + ln.lw / 2), y0 = py(ln.top), y1 = py(ln.y0);
    if (style === 'squares') squares(g, x0, y0, x1 - x0, y1 - y0, 11);
    else lancetColumn(g, x0, y0, x1 - x0, y1 - y0, k++, 3, (y1 - y0) / 3.6);
  }
  if (L.rose) {
    const cx = px(0), cy = py(L.rose.yc), R = (L.rose.rr / L.w) * c.w * 1.08;
    if (style === 'squares') squares(g, cx - R, cy - R, 2 * R, 2 * R, 11); else rosette(g, cx, cy, R, 1);
    for (const t of L.rose.tre || []) {
      const r2 = (t.r / L.w) * c.w * 1.2;
      if (style === 'squares') squares(g, px(t.x) - r2, py(t.y) - r2, 2 * r2, 2 * r2, 9); else rosette(g, px(t.x), py(t.y), r2, 2);
    }
  }
}
/** Abstraktes Fenster aus vielen kleinen Farbquadraten */
const SQ = [];
for (let i = 0; i < 72; i++) { const h = (i * 137.5) % 360, s = 45 + (i * 29) % 45, l = 28 + (i * 17) % 40; SQ.push(`hsl(${h},${s}%,${l}%)`); }
function squares(g, x, y, w, h, s) {
  for (let yy = y; yy < y + h; yy += s) for (let xx = x; xx < x + w; xx += s) { g.fillStyle = SQ[Math.floor(rnd() * 72)]; g.fillRect(xx, yy, s, s); }
  g.strokeStyle = 'rgba(15,10,8,0.85)'; g.lineWidth = 1.5; g.beginPath();
  for (let yy = y; yy <= y + h; yy += s) { g.moveTo(x, yy); g.lineTo(x + w, yy); }
  for (let xx = x; xx <= x + w; xx += s) { g.moveTo(xx, y); g.lineTo(xx, y + h); }
  g.stroke();
}

/** Offenes Schallfenster, von innen beleuchtet: warmes Licht hinter dunklem Steinmaßwerk (Kleeblattkopf, Vierpässe, Schallläden) */
function soundLancet(g, c) {
  const gr = g.createLinearGradient(0, c.y, 0, c.y + c.h);
  gr.addColorStop(0, '#e8c48c'); gr.addColorStop(0.5, '#f4d6a4'); gr.addColorStop(1, '#c88e50');
  g.fillStyle = gr; g.fillRect(c.x, c.y, c.w, c.h);
  const st = '#2e261f', cx = c.x + c.w / 2;
  g.fillStyle = st; g.strokeStyle = st;
  g.fillRect(c.x, c.y, 14, c.h); g.fillRect(c.x + c.w - 14, c.y, 14, c.h);
  // Kleeblattkopf mit Pass darüber
  for (const dx of [-0.25, 0.25]) { g.beginPath(); g.arc(cx + c.w * dx, c.y + 160, c.w * 0.21, Math.PI, 0); g.lineWidth = 13; g.stroke(); }
  g.beginPath(); g.arc(cx, c.y + 92, c.w * 0.19, 0, TAU); g.lineWidth = 13; g.stroke();
  g.fillRect(c.x, c.y + 158, c.w, 13); g.fillRect(cx - 6, c.y + 158, 12, 140);
  // zwei Vierpässe
  for (const y of [c.y + 250, c.y + 360]) {
    for (let q = 0; q < 4; q++) { const a = (q / 4) * TAU + Math.PI / 4; g.beginPath(); g.arc(cx + Math.cos(a) * c.w * 0.14, y + Math.sin(a) * c.w * 0.14, c.w * 0.15, 0, TAU); g.lineWidth = 11; g.stroke(); }
    g.fillRect(c.x, y + 50, c.w, 12);
  }
  // Schallläden: breite dunkle Lamellen, dazwischen schmale Lichtstreifen
  for (let y = c.y + 430; y < c.y + c.h; y += 30) g.fillRect(c.x, y, c.w, 20);
}
function soundRose(g, c) {
  const cx = c.x + c.w / 2, cy = c.y + c.h / 2, R = c.w * 0.48, st = '#3b3129';
  g.fillStyle = st; g.fillRect(c.x, c.y, c.w, c.h);
  g.fillStyle = '#ffe6bc'; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
  g.strokeStyle = st; g.lineWidth = 10;
  for (let q = 0; q < 4; q++) { const a = (q / 4) * TAU + Math.PI / 4; g.beginPath(); g.arc(cx + Math.cos(a) * R * 0.45, cy + Math.sin(a) * R * 0.45, R * 0.42, 0, TAU); g.stroke(); }
  g.beginPath(); g.arc(cx, cy, R * 0.2, 0, TAU); g.fillStyle = st; g.fill();
  g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.lineWidth = 12; g.stroke();
}

let _glass = null;
/** Glasatlas; layouts: { west, north, south } aus glassLayout() der großen Fenster. */
export function glassAtlas(layouts) {
  if (_glass) return _glass;
  _rng = 4711;
  const tex = makeTex(GA, GA, (g) => {
    g.fillStyle = G.lead; g.fillRect(0, 0, GA, GA);
    GCELL.lancets.forEach((c, i) => lancetColumn(g, c.x, c.y, c.w, c.h, i, 1, 330));
    GCELL.roses.forEach((c, i) => { g.fillStyle = G.blueD; g.fillRect(c.x, c.y, c.w, c.h); rosette(g, c.x + c.w / 2, c.y + c.h / 2, c.w * 0.49, i); });
    soundLancet(g, GCELL.lancets[GCELL.light.lancet]); soundRose(g, GCELL.roses[GCELL.light.rose]);
    bigWindow(g, GCELL.big.west, layouts.west, 'figures');
    bigWindow(g, GCELL.big.north, layouts.north, 'figures');
    bigWindow(g, GCELL.big.south, layouts.south, 'squares');
    paneNoise(g, 0, 0, GA, GA);
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, fog: true, side: THREE.FrontSide });
  mat.color.setScalar(1.35);
  mat.name = 'domGlas';
  mat.userData.shared = true;
  _glass = { tex, mat };
  return _glass;
}

// ───────────────────────────── Steinmaßwerk ─────────────────────────────
export const TA = 1024;
/** Höhe des Maßwerkatlas (doppelt so hoch wie breit: die Helmfläche bekommt die volle Höhe) */
export const TA2 = 2048;
export const TCELL = {
  spire: { x: 0, y: 0, w: 256, h: 2048 },
  blind: { x: 258, y: 2, w: 124, h: 508 },
  blind2: { x: 386, y: 2, w: 124, h: 508 },
  rail: { x: 258, y: 514, w: 508, h: 60 },
  rail2: { x: 258, y: 578, w: 508, h: 60 },
  tymp: { x: 514, y: 2, w: 252, h: 252 },
  door: { x: 770, y: 2, w: 252, h: 252 },
  gable: { x: 514, y: 258, w: 252, h: 252 },
};
const S = { base: '#e9e0cf', hi: '#fff8ea', mid: '#b9ab94', low: '#857762', deep: '#5d5244' };

/**
 * Helmfläche: ein Dreieck vom Fuß (Breite 2·hw0) bis zur Spitze, affin abgebildet (x quer zur Fläche, y über dem Helmfuß, Meter).
 * panels: gerahmte Maßwerkfelder je Geschoss (Relief), holes: Öffnungen darin (werden ausgeschnitten, dahinter leuchtet der Kern).
 */
function spireFace(g, c, { sh, hw0, holes, panels = [] }) {
  const px = (x) => c.x + (0.5 + x / (2 * hw0)) * c.w;
  const py = (y) => c.y + (1 - y / sh) * c.h;
  const path = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(px(x), py(y)) : g.moveTo(px(x), py(y)))); g.closePath(); };
  g.fillStyle = S.base; g.fillRect(c.x, c.y, c.w, c.h);
  // Verwitterung: oben dunkler, Flecken
  const gr = g.createLinearGradient(0, c.y + c.h, 0, c.y);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(40,34,26,0.3)');
  g.fillStyle = gr; g.fillRect(c.x, c.y, c.w, c.h);
  for (let i = 0; i < 220; i++) { g.fillStyle = `rgba(50,42,32,${0.04 + rnd() * 0.08})`; g.beginPath(); g.arc(c.x + rnd() * c.w, c.y + rnd() * c.h, 2 + rnd() * 6, 0, TAU); g.fill(); }
  // Quaderlagen
  g.strokeStyle = 'rgba(80,66,52,0.4)'; g.lineWidth = 1;
  for (let y = 0; y < sh; y += 0.6) { g.beginPath(); g.moveTo(c.x, py(y)); g.lineTo(c.x + c.w, py(y)); g.stroke(); }
  // Grate an den Kanten
  for (const sx of [-1, 1]) {
    g.beginPath(); g.moveTo(px(sx * hw0), py(0)); g.lineTo(px(0), py(sh)); g.lineTo(px(sx * (hw0 - 0.5)), py(0)); g.closePath();
    g.fillStyle = S.hi; g.fill();
  }
  g.lineJoin = 'round';
  // Gerahmte Felder: vertiefter Grund, kräftiger Rahmen, Gesims darunter
  for (const p of panels) {
    path(p); g.fillStyle = '#e0d6c2'; g.fill();
    g.lineWidth = 7; g.strokeStyle = S.hi; g.stroke();
    g.lineWidth = 2; g.strokeStyle = 'rgba(133,119,98,0.6)'; path(p.map(([x, y]) => [x * 0.93, y])); g.stroke();
  }
  // Maßwerk um jede Öffnung: heller Stab, dunkle Kehle, dann ausschneiden
  for (const h of holes) { path(h); g.lineWidth = 9; g.strokeStyle = S.hi; g.stroke(); }
  for (const h of holes) { path(h); g.lineWidth = 4; g.strokeStyle = S.deep; g.stroke(); }
  g.globalCompositeOperation = 'destination-out';
  for (const h of holes) { path(h); g.fillStyle = '#000'; g.fill(); }
  g.globalCompositeOperation = 'source-over';
}
/** Brüstung: Reihe von Vierpässen (Alpha) zwischen Deck- und Fußleiste */
function rail(g, c, kind) {
  g.fillStyle = S.base; g.fillRect(c.x, c.y, c.w, c.h);
  g.fillStyle = S.hi; g.fillRect(c.x, c.y, c.w, 8); g.fillStyle = S.mid; g.fillRect(c.x, c.y + c.h - 7, c.w, 7);
  const n = 8, cw = c.w / n, cy = c.y + c.h * 0.52, r = c.h * 0.3;
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
  for (let i = 0; i < n; i++) {
    const cx = c.x + cw * (i + 0.5);
    if (kind === 0) for (let q = 0; q < 4; q++) { const a = (q / 4) * TAU + Math.PI / 4; g.beginPath(); g.arc(cx + Math.cos(a) * r * 0.5, cy + Math.sin(a) * r * 0.5, r * 0.5, 0, TAU); g.fill(); }
    else { g.beginPath(); g.moveTo(cx - cw * 0.32, c.y + c.h - 9); g.lineTo(cx - cw * 0.32, cy); g.quadraticCurveTo(cx - cw * 0.3, c.y + 12, cx, c.y + 11); g.quadraticCurveTo(cx + cw * 0.3, c.y + 12, cx + cw * 0.32, cy); g.lineTo(cx + cw * 0.32, c.y + c.h - 9); g.fill(); }
  }
  g.globalCompositeOperation = 'source-over';
}
/** Blendmaßwerk: Bahnen mit Kleeblattbögen, Vierpass im Bogenfeld, als flaches Relief (Stab hell, Grund etwas dunkler) */
function blind(g, c, twin) {
  g.fillStyle = S.base; g.fillRect(c.x, c.y, c.w, c.h);
  const arch = (x, y, w, h, fill) => {
    g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + w * 0.75); g.quadraticCurveTo(x, y, x + w / 2, y - w * 0.1); g.quadraticCurveTo(x + w, y, x + w, y + w * 0.75); g.lineTo(x + w, y + h); g.closePath();
    g.fillStyle = fill; g.fill();
  };
  const lane = (x, y, w, h) => {
    arch(x - 3, y - 3, w + 6, h + 3, S.hi);         // Stab
    arch(x, y, w, h, S.mid);                       // Grund
    g.fillStyle = 'rgba(70,58,44,0.35)'; g.fillRect(x, y + w * 0.6, 4, h - w * 0.6); // Schatten am Rand
    // Kleeblatt im Bogen
    g.fillStyle = S.hi; for (const dx of [0.22, 0.78]) { g.beginPath(); g.arc(x + w * dx, y + w * 0.62, w * 0.15, 0, TAU); g.fill(); }
    g.beginPath(); g.arc(x + w / 2, y + w * 0.34, w * 0.15, 0, TAU); g.fill();
    g.fillStyle = S.mid; for (const dx of [0.22, 0.78]) { g.beginPath(); g.arc(x + w * dx, y + w * 0.62, w * 0.09, 0, TAU); g.fill(); }
    g.beginPath(); g.arc(x + w / 2, y + w * 0.34, w * 0.09, 0, TAU); g.fill();
    // Querstäbe
    g.fillStyle = S.hi; for (let yy = y + h * 0.45; yy < y + h - 10; yy += h * 0.28) g.fillRect(x, yy, w, 4);
  };
  const m = 10, w = c.w - 2 * m;
  if (twin) {
    const lw = (w - 10) / 2, top = c.y + c.w * 0.8;
    lane(c.x + m, top, lw, c.h - (top - c.y) - 10); lane(c.x + m + lw + 10, top, lw, c.h - (top - c.y) - 10);
    const cx = c.x + c.w / 2, cy = c.y + c.w * 0.45, r = c.w * 0.17;
    g.fillStyle = S.hi; g.beginPath(); g.arc(cx, cy, r + 4, 0, TAU); g.fill();
    g.fillStyle = S.mid; for (let q = 0; q < 4; q++) { const a = (q / 4) * TAU + Math.PI / 4; g.beginPath(); g.arc(cx + Math.cos(a) * r * 0.45, cy + Math.sin(a) * r * 0.45, r * 0.42, 0, TAU); g.fill(); }
  } else lane(c.x + m + 4, c.y + c.w * 0.35, w - 8, c.h - c.w * 0.35 - 10);
}
/** Tympanon: Thronender in der Mandorla, Engel und Heilige zu beiden Seiten, Figurenfries unten (Relief in Steintönen) */
function tympanum(g, c) {
  g.fillStyle = S.mid; g.fillRect(c.x, c.y, c.w, c.h);
  const fig = (x, y, h, col) => {
    g.fillStyle = S.deep; g.beginPath(); g.ellipse(x + 2, y + h * 0.12 + 2, h * 0.1, h * 0.1, 0, 0, TAU); g.fill();
    g.fillStyle = col; g.beginPath(); g.ellipse(x, y + h * 0.12, h * 0.1, h * 0.1, 0, 0, TAU); g.fill();
    g.fillStyle = S.deep; g.beginPath(); g.moveTo(x - h * 0.16 + 2, y + h * 0.25 + 2); g.lineTo(x + h * 0.16 + 2, y + h * 0.25 + 2); g.lineTo(x + h * 0.24 + 2, y + h + 2); g.lineTo(x - h * 0.24 + 2, y + h + 2); g.fill();
    g.fillStyle = col; g.beginPath(); g.moveTo(x - h * 0.16, y + h * 0.25); g.lineTo(x + h * 0.16, y + h * 0.25); g.lineTo(x + h * 0.24, y + h); g.lineTo(x - h * 0.24, y + h); g.fill();
    g.strokeStyle = S.low; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y + h * 0.35); g.lineTo(x - h * 0.06, y + h * 0.95); g.stroke();
  };
  const cx = c.x + c.w / 2;
  // Fries unten
  g.fillStyle = S.low; g.fillRect(c.x, c.y + c.h * 0.78, c.w, 4);
  for (let i = 0; i < 9; i++) fig(c.x + c.w * (0.06 + i * 0.11), c.y + c.h * 0.8, c.h * 0.19, S.base);
  // Mandorla
  g.fillStyle = S.deep; g.beginPath(); g.ellipse(cx, c.y + c.h * 0.46, c.w * 0.14, c.h * 0.3, 0, 0, TAU); g.fill();
  g.fillStyle = S.hi; g.beginPath(); g.ellipse(cx, c.y + c.h * 0.46, c.w * 0.125, c.h * 0.28, 0, 0, TAU); g.fill();
  fig(cx, c.y + c.h * 0.22, c.h * 0.46, S.base);
  for (const s of [-1, 1]) {
    fig(cx + s * c.w * 0.25, c.y + c.h * 0.35, c.h * 0.4, S.hi);
    fig(cx + s * c.w * 0.4, c.y + c.h * 0.42, c.h * 0.33, S.base);
    g.fillStyle = S.hi; g.beginPath(); g.ellipse(cx + s * c.w * 0.25 - s * 14, c.y + c.h * 0.42, 8, 22, s * 0.5, 0, TAU); g.fill();
  }
}
/** Bronzetür: zwei Flügel, Felder mit Reliefs, Beschläge */
function door(g, c) {
  g.fillStyle = '#4a3220'; g.fillRect(c.x, c.y, c.w, c.h);
  const pw = (c.w - 30) / 4, ph = (c.h - 36) / 5;
  for (let r = 0; r < 5; r++) for (let q = 0; q < 4; q++) {
    const x = c.x + 8 + q * (pw + 4) + (q > 1 ? 6 : 0), y = c.y + 8 + r * (ph + 5);
    g.fillStyle = '#8a6236'; g.fillRect(x, y, pw, ph);
    g.fillStyle = '#2e1f14'; g.fillRect(x + 3, y + 3, pw - 6, ph - 6);
    // Vierpass mit kleiner Figur (Relief)
    const cx = x + pw / 2, cy = y + ph / 2, q4 = Math.min(pw, ph) * 0.2;
    g.fillStyle = '#7a5530'; for (let q = 0; q < 4; q++) { const a = (q / 4) * TAU; g.beginPath(); g.arc(cx + Math.cos(a) * q4, cy + Math.sin(a) * q4, q4 * 1.05, 0, TAU); g.fill(); }
    g.fillStyle = '#c09858'; g.beginPath(); g.arc(cx, cy - q4 * 0.9, q4 * 0.38, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(cx - q4 * 0.35, cy - q4 * 0.45); g.lineTo(cx + q4 * 0.35, cy - q4 * 0.45); g.lineTo(cx + q4 * 0.7, cy + q4 * 1.3); g.lineTo(cx - q4 * 0.7, cy + q4 * 1.3); g.fill();
  }
  g.fillStyle = '#1a120c'; g.fillRect(c.x + c.w / 2 - 2, c.y, 4, c.h);
  g.fillStyle = '#d0a860'; for (const s of [-1, 1]) { g.beginPath(); g.arc(c.x + c.w / 2 + s * 14, c.y + c.h * 0.55, 6, 0, TAU); g.fill(); }
}
/** Maßwerk für Wimpergfelder: Dreipässe im Dreieck (Alpha) */
function gable(g, c) {
  g.fillStyle = S.base; g.fillRect(c.x, c.y, c.w, c.h);
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
  const tre = (x, y, r) => { for (let q = 0; q < 3; q++) { const a = (q / 3) * TAU - Math.PI / 2; g.beginPath(); g.arc(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, r * 0.48, 0, TAU); g.fill(); } };
  tre(c.x + c.w / 2, c.y + c.h * 0.55, c.w * 0.17);
  for (const s of [-1, 1]) tre(c.x + c.w / 2 + s * c.w * 0.22, c.y + c.h * 0.85, c.w * 0.09);
  g.globalCompositeOperation = 'source-over';
}

let _tracery = null;
/** Maßwerkatlas; spec: { sh, hw0, holes, tiers } der Turmhelme (siehe spireSpec in city_dom_west.js). */
export function traceryAtlas(spec) {
  if (_tracery) return _tracery;
  _rng = 99;
  // Auf einer Leinwand malen, dann als Datentextur hochladen: ausgeschnittene Stellen bekommen eine Steinfarbe
  // (Alpha 0), sonst färben die schwarzen Löcher beim Verkleinern (Mipmaps) die Flächen dunkel.
  const cv = document.createElement('canvas');
  cv.width = TA; cv.height = TA2;
  const g = cv.getContext('2d', { willReadFrequently: true });
  spireFace(g, TCELL.spire, spec);
  blind(g, TCELL.blind, false); blind(g, TCELL.blind2, true);
  rail(g, TCELL.rail, 0); rail(g, TCELL.rail2, 1);
  tympanum(g, TCELL.tymp); door(g, TCELL.door); gable(g, TCELL.gable);
  const src = g.getImageData(0, 0, TA, TA2).data, data = new Uint8Array(TA * TA2 * 4), row = TA * 4;
  for (let y = 0; y < TA2; y++) {
    const si = y * row, di = (TA2 - 1 - y) * row; // Zeilen umdrehen (v = 1 oben, wie bei den Leinwandtexturen)
    for (let x = 0; x < row; x += 4) {
      const a = src[si + x + 3];
      if (a < 16) { data[di + x] = 196; data[di + x + 1] = 184; data[di + x + 2] = 164; }
      else { data[di + x] = src[si + x]; data[di + x + 1] = src[si + x + 1]; data[di + x + 2] = src[si + x + 2]; }
      data[di + x + 3] = a;
    }
  }
  const tex = new THREE.DataTexture(data, TA, TA2, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const mat = domMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, key: 'tracery' });
  _tracery = { tex, mat };
  return _tracery;
}

// ───────────────────────────── Stein ─────────────────────────────
let _stone = null;
export function stoneTex() {
  if (_stone) return _stone;
  _rng = 7;
  _stone = makeTex(512, 512, (g, w, h) => {
    g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, w, h);
    const rh = 32; // 512 px = 4,8 m → Lage 0,3 m
    for (let r = 0; r < h / rh; r++) {
      let x = (r % 2) * -40 - rnd() * 30;
      while (x < w) {
        const bw = 70 + rnd() * 60, v = 200 + Math.floor(rnd() * 40);
        g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, r * rh, bw, rh);
        if (x + bw > w) { g.fillRect(x - w, r * rh, bw, rh); }
        g.fillStyle = 'rgba(60,60,60,0.55)'; g.fillRect(x, r * rh, 2, rh); if (x < 0) g.fillRect(x + w, r * rh, 2, rh);
        x += bw;
      }
      g.fillStyle = 'rgba(60,60,60,0.55)'; g.fillRect(0, r * rh, w, 2);
    }
    // Verwitterung: dunkle Flecken und Laufspuren
    for (let i = 0; i < 200; i++) {
      const x = rnd() * w, y = rnd() * h, r = 3 + rnd() * 16;
      g.fillStyle = `rgba(40,36,30,${0.03 + rnd() * 0.07})`;
      for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { g.beginPath(); g.arc(x + dx, y + dy, r, 0, TAU); g.fill(); }
    }
    for (let i = 0; i < 40; i++) { const x = rnd() * w, y = rnd() * h; g.fillStyle = 'rgba(30,28,24,0.12)'; g.fillRect(x, y, 2 + rnd() * 3, 20 + rnd() * 60); }
  }, { repeat: true });
  _stone.colorSpace = THREE.NoColorSpace; // dient im Shader als Helligkeitsfaktor, nicht als Farbe
  return _stone;
}

/**
 * Material des Doms: Stadtmaterial (Leuchtwert je Ecke) plus Steinstruktur, von allen Seiten projiziert.
 * Stein wird nur dort aufgelegt, wo der Leuchtwert zwischen 0,095 und 0,95 liegt (Dach und Platz liegen darunter).
 * Mit map (Maßwerkatlas): Textur wirkt auch auf den selbstleuchtenden Anteil (der Lichtanteil hat sie schon über diffuseColor).
 */
export function domMaterial({ map = null, alphaTest = 0, side = THREE.FrontSide, key = 'stein' } = {}) {
  const m = cityMaterial({ side, name: 'dom-' + key });
  const base = m.onBeforeCompile;
  const st = stoneTex();
  if (map) { m.map = map; m.alphaTest = alphaTest; }
  m.onBeforeCompile = (sh, r) => {
    base(sh, r);
    sh.uniforms.uStone = { value: st };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uStone;')
      .replace('#include <opaque_fragment>', /* glsl */ `
      {
        ${map ? 'if (vEmit < 1.5) outgoingLight += vColor.rgb * vEmit * uLevel * (sampledDiffuseColor.rgb - 1.0);' : ''}
        float mask = step(0.095, vEmit) * step(vEmit, 0.95);
        vec3 an = abs(normalize(vWNrm));
        an /= (an.x + an.y + an.z);
        vec3 p = vWPos / 4.8;
        float s = texture2D(uStone, p.zy).r * an.x + texture2D(uStone, p.xy).r * an.z + texture2D(uStone, p.xz).r * an.y;
        // nach oben dunkler und fleckiger
        float up = smoothstep(10.0, 120.0, vWPos.y);
        float k = mix(1.0, s * mix(1.12, 1.22, up) - up * 0.1, 0.85);
        outgoingLight *= mix(1.0, k, mask);
      }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'dom-v2-' + key + '-' + side;
  m.userData.shared = true;
  return m;
}

// ───────────────────────────── Sammler mit UV ─────────────────────────────
const _v = new THREE.Vector3();
/** Leuchtende Glasflächen: Vielecke mit UV und Tönung, EIN Mesh. */
export class GlassSet {
  constructor() { this.pos = []; this.uv = []; this.col = []; this.idx = []; this.n = 0; }
  /** pts: [[x,y,z],...] örtlich (konvex, gegen den Uhrzeigersinn von vorn), M: Matrix4, uvOf(x,y) → [u,v] */
  poly(M, pts, uvOf, tint = 1) {
    const base = this.n;
    for (const p of pts) {
      _v.set(p[0], p[1], p[2]).applyMatrix4(M);
      this.pos.push(_v.x, _v.y, _v.z);
      const [u, v] = uvOf(p[0], p[1]); this.uv.push(u, v);
      this.col.push(tint, tint * 0.97, tint * 0.92);
    }
    for (let i = 1; i < pts.length - 1; i++) this.idx.push(base, base + i, base + i + 1);
    this.n += pts.length;
  }
  build(mat, name) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = name; mesh.matrixAutoUpdate = false;
    return mesh;
  }
  get tris() { return this.idx.length / 3; }
}
/** Steinflächen mit Textur (Maßwerkatlas): wie GlassSet, aber mit Normalen, Farbe und Leuchtwert (für das Stadtmaterial). */
export class TexSet extends GlassSet {
  constructor() { super(); this.nrm = []; this.em = []; }
  polyC(M, pts, uvOf, color, emit = 0) {
    const c = new THREE.Color(color), base = this.n;
    const W = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(M));
    const n = new THREE.Vector3();
    for (let i = 0; i < W.length; i++) { const a = W[i], b = W[(i + 1) % W.length]; n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y); }
    n.normalize();
    W.forEach((w, i) => {
      this.pos.push(w.x, w.y, w.z); this.nrm.push(n.x, n.y, n.z);
      const [u, v] = uvOf(pts[i][0], pts[i][1], pts[i][2]); this.uv.push(u, v);
      this.col.push(c.r, c.g, c.b); this.em.push(emit);
    });
    for (let i = 1; i < pts.length - 1; i++) this.idx.push(base, base + i, base + i + 1);
    this.n += pts.length;
  }
  build(mat, name, vertexFn) {
    const pos = new Float32Array(this.pos), col = new Float32Array(this.col), em = new Float32Array(this.em);
    if (vertexFn) for (let i = 0; i < this.n; i++) vertexFn(i, pos, col, em);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('emit', new THREE.BufferAttribute(em, 1));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = name; mesh.matrixAutoUpdate = false;
    return mesh;
  }
}
