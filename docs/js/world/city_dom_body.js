// Kölner Dom, Baukörper: Langhaus mit Seitenschiffen, doppeltem Strebewerk und Obergaden, Querhaus mit Nord- und Südfassade,
// Vierungsturm mit Stern, Chor mit Umgang und Kapellenkranz. Alle Maße aus MAP.dom.
import { MAP } from './map.js';
import { UNIT, spikeGeo } from './city_kit.js';
import { C, EM, Faces, flyerFaces } from './city_dom_kit.js';

const TAU = Math.PI * 2;
const spike8 = spikeGeo(8);
const ROOF = { emit: EM.roof };

/** Strebewerk eines Jochs (beide Bogenreihen), örtlich: z = Abstand von der Mittelachse, x = quer zum Bogen. */
const _flyers = new Map();
function flyerGeo(zOut) {
  let g = _flyers.get(zOut);
  if (!g) {
    const F = new Faces();
    flyerFaces(F, zOut, 30.8, 20.6, 34.8, 1.0, 1.7, 1.3);
    flyerFaces(F, 18.4, 34.8, 15.1, 40.2, 0.9, 1.3, 1.1, 2);
    flyerFaces(F, zOut, 24.6, 20.6, 27.8, 0.9, 1.4, 1.1);
    flyerFaces(F, 18.4, 27.8, 15.1, 31.8, 0.8, 1.1, 0.9, 2);
    g = F.geo();
    _flyers.set(zOut, g);
  }
  return g;
}

/**
 * Ein Strebesystem im aktuellen Rahmen (örtlich +z = nach außen, z = Abstand von der Achse, x = 0 auf der Pfeilerlinie):
 * äußerer Strebepfeiler mit Fialturm, Zwischenpfeiler über dem Seitenschiffdach, zwei Bogenreihen, Fiale an der Traufe.
 */
function buttress(kit, zIn, zOut) {
  const b = kit.b, zc = (zIn + zOut) / 2, dep = zOut - zIn;
  b.box(2.5, 30, dep, C.stone, { at: [0, 0, zc] });
  b.box(2.9, 1.0, dep + 0.5, C.stoneHi, { at: [0, 12, zc] });
  kit.wall(0, 0, zOut, 0, () => { kit.blind(0, 3.2, 1.5, 8); kit.blind(0, 14.5, 1.5, 13); });
  kit.fiale(0, 30, zc, 2.6, 13.5, true);
  for (const sx of [-1, 1]) kit.fiale(sx * 1.15, 27.5, zOut - 0.3, 0.7, 4.2);
  b.box(1.7, 16.5, 2.1, C.stone, { at: [0, 20, 19.5] });
  kit.fiale(0, 36.5, 19.5, 1.8, 8.5, true);
  b.geo(flyerGeo(zIn), C.stoneHi);
  kit.fiale(0, MAP.dom.eavesY + 0.4, 15.4, 1.2, 6.5);
  kit.gargoyle([0, 26.5, zOut - 0.2], 0, 1, 2.4);
  kit.gargoyle([0, 11.2, zOut], 0, 1, 1.6);
}

export function buildBody(kit) {
  const D = MAP.dom, b = kit.b;
  const x0 = D.naveX0 - 4, cxA = D.choirX, nw = D.naveHalfW, aw = D.aisleHalfW, E = D.eavesY, RG = D.ridgeY;
  const qx = D.transeptX, qh = D.transeptHalfLen, qw = D.transeptHalfW;
  const inTransept = (x, pad = 1) => x > qx - qw - pad && x < qx + qw + pad;

  // ── Hauptbaukörper: Mittelschiff/Chor, Seitenschiffe, Dächer ──
  b.box(cxA - x0, E, nw * 2, C.stone, { at: [(x0 + cxA) / 2, 0, 0] });
  const rx0 = -74.5;
  b.geo(UNIT.roofX, [C.roofLo, C.roof], { at: [(rx0 + cxA) / 2, E, 0], scale: [cxA - rx0, RG - E, nw * 2 + 1.4], ...ROOF });
  // Firstkamm mit kleinen Spitzen
  b.box(cxA - rx0 - 2, 1.1, 0.35, C.roofHi, { at: [(rx0 + cxA) / 2 + 1, RG - 0.2, 0], ...ROOF });
  for (let x = rx0 + 4; x < cxA - 1; x += 4.5) if (!inTransept(x, -1)) kit.needle(x, RG + 0.8, 0, 0.35, 1.5, C.roofHi);
  // Falzrippen auf den Dachflächen (Zeltprofil, steht auf dem Dach, nichts liegt deckungsgleich)
  const ribs = new Faces(), hw = nw + 0.7;
  const rib = (A, B, n, side) => {
    const h = 0.2, w = 0.13;
    const T = (p) => [p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h], S = (p, k) => [p[0] + side[0] * w * k, p[1], p[2] + side[2] * w * k];
    ribs.quad(S(A, -1), S(B, -1), T(B), T(A), [-side[0] + n[0], n[1], -side[2] + n[2]]);
    ribs.quad(T(A), T(B), S(B, 1), S(A, 1), [side[0] + n[0], n[1], side[2] + n[2]]);
  };
  const ln = Math.hypot(RG - E, hw);
  for (const s of [-1, 1]) {
    const n = [0, hw / ln, (s * (RG - E)) / ln];
    for (let x = rx0 + 2.5; x < cxA - 1; x += 3.2) if (!inTransept(x, 0.5)) rib([x, E, s * hw], [x, RG, 0], n, [1, 0, 0]);
    const tw = qw + 0.7;
    for (let z = D.naveHalfW + 2; z < qh; z += 3.2) rib([qx + s * tw, E, z * 1], [qx, RG, z], [s * (RG - E) / Math.hypot(RG - E, tw), tw / Math.hypot(RG - E, tw), 0], [0, 0, 1]);
    for (let z = D.naveHalfW + 2; z < qh; z += 3.2) rib([qx + s * tw, E, -z], [qx, RG, -z], [s * (RG - E) / Math.hypot(RG - E, tw), tw / Math.hypot(RG - E, tw), 0], [0, 0, 1]);
  }
  kit.faces(ribs, C.roofHi, ROOF);
  for (const s of [-1, 1]) {
    b.box(cxA - x0, D.aisleY, aw - nw + 0.2, C.stone, { at: [(x0 + cxA) / 2, 0, s * ((nw + aw) / 2 - 0.1)] });
    const zA = s * nw, zB = s * (aw + 0.7), yA = D.aisleY + 7, yB = D.aisleY;
    b.quad([x0, yB, zB], [cxA, yB, zB], [cxA, yA, zA], [x0, yA, zA], C.roof, { emit: EM.roof });
    if (s < 0) b.quad([cxA, yB, zB], [x0, yB, zB], [x0, yA, zA], [cxA, yA, zA], C.roof, { emit: EM.roof });
    // Traufgesimse mit Brüstungsnadeln
    b.box(cxA - D.naveX0, 1.1, 0.9, C.stoneHi, { at: [(D.naveX0 + cxA) / 2, E - 0.5, s * (nw + 0.2)] });
    b.box(cxA - D.naveX0, 0.9, 0.8, C.stoneHi, { at: [(D.naveX0 + cxA) / 2, D.aisleY - 0.3, s * (aw + 0.3)] });
    kit.needles([D.naveX0 + 2, E + 0.6, s * (nw + 0.3)], [cxA - 1, E + 0.6, s * (nw + 0.3)], 2.6, 0.42, 1.9, (x) => inTransept(x));
    kit.needles([D.naveX0 + 2, D.aisleY + 0.6, s * (aw + 0.35)], [cxA - 1, D.aisleY + 0.6, s * (aw + 0.35)], 2.6, 0.4, 1.6, (x) => inTransept(x, 3));
    // Maßwerkbrüstungen an den Traufen (über dem Querhaus unterbrochen)
    for (const [xa, xb] of [[D.naveX0 + 0.5, qx - qw - 0.3], [qx + qw + 0.3, cxA]]) {
      kit.rail([xa, E + 0.6, s * (nw + 0.3)], [xb, E + 0.6, s * (nw + 0.3)], 1.3, 0);
    }
    for (const [xa, xb] of [[D.naveX0 + 0.5, qx - qw - 3], [qx + qw + 3, cxA]]) kit.rail([xa, D.aisleY + 0.6, s * (aw + 0.35)], [xb, D.aisleY + 0.6, s * (aw + 0.35)], 1.1, 1);
  }
  // Sockel
  for (const s of [-1, 1]) b.box(cxA - D.naveX0, 0.7, 1.4, C.stoneLo, { at: [(D.naveX0 + cxA) / 2, 0, s * (aw + 0.4)] });

  // ── Joche: Fenster und Strebewerk ──
  const bays = [], piers = [];
  const nb = 6, nL = (qx - qw - D.naveX0) / nb;
  for (let i = 0; i < nb; i++) bays.push(D.naveX0 + nL * (i + 0.5));
  for (let i = 1; i < nb; i++) piers.push(D.naveX0 + nL * i);
  const cb = 6, cL = (cxA - (qx + qw)) / cb;
  for (let i = 0; i < cb; i++) bays.push(qx + qw + cL * (i + 0.5));
  for (let i = 1; i < cb; i++) piers.push(qx + qw + cL * i);
  for (const x of bays) for (const s of [-1, 1]) {
    const a = s > 0 ? 0 : Math.PI;
    kit.wall(x, 0, s * nw, a, () => kit.windowWim(0, 28.2, 4.6, 15.4, 2, { D: 0.6, crk: 2 }));
    kit.wall(x, 0, s * aw, a, () => kit.window(0, 3.2, 4.0, 12.6, 2, { bands: 1 }));
  }
  for (const x of piers) for (const s of [-1, 1]) {
    b.push(); b.move(x, 0, 0); if (s < 0) b.rotY(Math.PI);
    buttress(kit, aw, aw + 4.6);
    b.pop();
  }

  buildTransept(kit);
  buildCrossing(kit);
  buildApse(kit);
}

// ───────────────────────────── Querhaus ─────────────────────────────
function buildTransept(kit) {
  const D = MAP.dom, b = kit.b, E = D.eavesY, RG = D.ridgeY;
  const qx = D.transeptX, qh = D.transeptHalfLen, qw = D.transeptHalfW;
  b.box(qw * 2, E, qh * 2, C.stone, { at: [qx, 0, 0] });
  b.geo(UNIT.roofX, [C.roofLo, C.roof], { at: [qx, E, 0], rot: [0, Math.PI / 2, 0], scale: [qh * 2 + 1.0, RG - E, qw * 2 + 1.4], ...ROOF });
  for (const s of [-1, 1]) {
    const fz = s * qh, a = s > 0 ? 0 : Math.PI;
    kit.wall(qx, 0, fz, a, () => {
      // drei Portale, großes Fenster, Giebel
      kit.portal(0, 0.5, 5.4, 13.5, 1.7);
      for (const u of [-1, 1]) kit.portal(u * 7.8, 0.5, 3.0, 9.5, 1.0, true, 0);
      // Nordquerhaus: Figurenfenster; Südquerhaus: Fenster aus vielen kleinen Farbquadraten
      kit.windowWim(0, 19.5, 10, 19, 4, { crk: 4, D: 0.9 }, { bands: 1, design: s < 0 ? 'north' : 'south' });
      for (const u of [-1, 1]) kit.blind(u * 8.6, 20, 1.5, 17);
      b.box(qw * 2, 1.1, 1.4, C.stoneHi, { at: [0, E - 0.6, 0.2] });
      kit.rail([-qw + 0.3, E - 0.05, 0.75], [qw - 0.3, E - 0.05, 0.75], 1.2, 0);
      transeptGable(kit, qw, E, RG);
      b.box(qw * 2 + 2, 0.5, 4, C.stoneLo, { at: [0, 0, 1.2] });
      b.box(qw * 2 + 4, 0.25, 6, C.stoneLo, { at: [0, 0, 1.6] });
    });
    // flankierende Treppentürme mit Helm
    for (const sx of [-1, 1]) {
      const px = qx + sx * (qw - 1.5), pz = s * (qh + 0.6);
      b.box(5.2, 50, 5.2, C.stone, { at: [px, 0, pz] });
      kit.wall(px, 0, pz + s * 2.6, a, () => { kit.blind(0, 4, 2.4, 14); kit.blind(0, 22, 2.4, 14); kit.blind(0, 39, 2.2, 9); });
      kit.wall(px + sx * 2.6, 0, pz, sx > 0 ? Math.PI / 2 : -Math.PI / 2, () => { kit.blind(0, 22, 2.4, 14); kit.blind(0, 39, 2.2, 9); });
      for (const y of [20, 37]) b.box(5.8, 0.9, 5.8, C.stoneHi, { at: [px, y, pz] });
      b.cyl(3.0, 3.0, 4, 8, C.stone, { at: [px, 50, pz], rot: [0, Math.PI / 8, 0] });
      b.geo(spike8, C.spire, { at: [px, 54, pz], rot: [0, Math.PI / 8, 0], scale: [3.0, 14, 3.0] });
      const K = new Faces();
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * TAU + Math.PI / 8, ex = Math.sin(ang), ez = Math.cos(ang);
        for (let i = 1; i <= 4; i++) { const t = i / 5.2, r = 3.0 * (1 - t) + 0.2; K.spike([px + ex * r, 54 + 14 * t, pz + ez * r], [ex, 1.1, ez], 0.4, 0.9); }
      }
      K.spike([px, 67.5, pz], [0, 1, 0], 0.6, 2.2);
      kit.faces(K, C.stoneHi);
      for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) kit.fiale(px + cx * 2.4, 50, pz + cz * 2.4, 0.9, 5.5);
    }
    // Seitenwände der Querhausarme: Fenster unten und im Obergaden
    for (const sx of [-1, 1]) {
      const wx = qx + sx * qw, wa = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      kit.wall(wx, 0, s * 31, wa, () => { kit.window(0, 3.2, 4.0, 12.6, 2, { bands: 1 }); kit.windowWim(0, 28.2, 4.6, 15.4, 2, { D: 0.6, crk: 2 }); });
      kit.wall(wx, 0, s * 19.5, wa, () => kit.windowWim(0, 28.2, 4.6, 15.4, 2, { D: 0.6, crk: 2 }));
      b.box(0.9, 1.1, qh - D.naveHalfW, C.stoneHi, { at: [wx + sx * 0.2, E - 0.5, s * (qh + D.naveHalfW) / 2] });
      kit.needles([wx + sx * 0.3, E + 0.6, s * (D.naveHalfW + 1.5)], [wx + sx * 0.3, E + 0.6, s * (qh - 2.5)], 2.6, 0.42, 1.9);
      kit.rail([wx + sx * 0.3, E + 0.6, s * (D.naveHalfW + 0.5)], [wx + sx * 0.3, E + 0.6, s * (qh - 1.5)], 1.3, 0);
      // Strebepfeiler an der Querhausecke zum Seitenschiff
      kit.fiale(wx, E + 0.4, s * (qh - 0.6), 1.3, 7);
    }
  }
}

/** Querhausgiebel (Dreieck über der Traufe) mit Blendlanzetten, Rose, Krabben und Kreuzblume. */
function transeptGable(kit, qw, E, RG) {
  const b = kit.b, Dp = 1.2, top = RG + 4, hw = qw;
  const F = new Faces();
  F.flat([[-hw, E], [hw, E], [0, top]], Dp);
  const H = top - E, len = Math.hypot(hw, H);
  F.quad([-hw, E, 0], [0, top, 0], [0, top, Dp], [-hw, E, Dp], [-H, hw, 0]);
  F.quad([hw, E, 0], [0, top, 0], [0, top, Dp], [hw, E, Dp], [H, hw, 0]);
  for (const sx of [-1, 1]) {
    const nx = (sx * H) / len, ny = hw / len;
    for (let i = 1; i <= 6; i++) { const t = i / 7; F.spike([sx * hw * (1 - t), E + H * t, Dp * 0.6], [nx * 0.7, ny * 0.7 + 0.6, 0.15], 0.7, 1.5); }
  }
  F.spike([0, top - 0.3, Dp * 0.5], [0, 1, 0], 1.0, 3.2);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) F.spike([0, top + 0.6, Dp * 0.5], [dx, 0.45, dz], 0.7, 1.3);
  kit.faces(F, C.stone);
  b.push(); b.move(0, 0, Dp);
  for (let i = 1; i <= 3; i++) for (const sx of [-1, 1]) {
    const u = sx * (i * 2.8 + 0.2), h = (H - 2) * (1 - (Math.abs(u) + 1.3) / hw);
    if (h > 2.5) kit.blind(u, E + 1, 1.8, h);
  }
  kit.window(0, E + 1.2, 3.4, H * 0.62, 2, { t: 0.4, d: 0.4 });
  b.pop();
}

// ───────────────────────────── Vierungsturm ─────────────────────────────
function buildCrossing(kit) {
  const D = MAP.dom, b = kit.b, x = D.flecheX, RG = D.ridgeY;
  const r = 3.5, y0 = RG - 3, y1 = RG + 12.5, ri = r * Math.cos(Math.PI / 8);
  b.cyl(r, r, y1 - y0, 8, C.stone, { at: [x, y0, 0], rot: [0, Math.PI / 8, 0] });
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    kit.wall(x + Math.sin(a) * ri, RG, Math.cos(a) * ri, a, () => kit.windowWim(0, 1.4, 1.6, 9, 1, { D: 0.4, crk: 1, W: 2.6, H: 2.8 }, { t: 0.22, d: 0.3 }));
    const ae = a + Math.PI / 8;
    kit.fiale(x + Math.sin(ae) * (r + 0.1), y1 - 2.5, Math.cos(ae) * (r + 0.1), 0.8, 6);
  }
  b.cyl(r + 0.4, r + 0.4, 0.8, 8, C.stoneHi, { at: [x, y1 - 0.4, 0], rot: [0, Math.PI / 8, 0] });
  const sTop = D.flecheY - 3.2, sh = sTop - y1;
  b.geo(spike8, C.spire, { at: [x, y1, 0], rot: [0, Math.PI / 8, 0], scale: [r, sh, r] });
  const K = new Faces();
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU + Math.PI / 8, ex = Math.sin(a), ez = Math.cos(a);
    for (let i = 1; i <= 8; i++) { const t = i / 9, rr = r * (1 - t) + 0.15; K.spike([x + ex * rr, y1 + sh * t, ez * rr], [ex, 1.1, ez], 0.36, 0.85); }
  }
  kit.faces(K, C.stoneHi);
  // goldener Stern auf der Spitze
  const S = new Faces(), cy = D.flecheY - 1.2;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU, len = k % 2 ? 1.2 : 2.0;
    S.spike([x, cy, 0], [Math.sin(a), Math.cos(a), 0], 0.55, len);
    S.spike([x, cy, 0], [0, Math.cos(a), Math.sin(a)], 0.55, len);
  }
  kit.faces(S, C.gold, { glow: 1.9 });
  b.sphere(0.25, C.red, { at: [x, cy + 2.3, 0], seg: 6, glow: 2.2 });
}

// ───────────────────────────── Chor mit Umgang und Kapellenkranz ─────────────────────────────
function buildApse(kit) {
  const D = MAP.dom, b = kit.b, cx = D.choirX, nw = D.naveHalfW, aw = D.aisleHalfW, E = D.eavesY, RG = D.ridgeY, AY = D.aisleY;
  const n = 7, ang = (j) => -Math.PI / 2 + (j * Math.PI) / n;
  const P = (j, r, y) => [cx + Math.cos(ang(j)) * r, y, Math.sin(ang(j)) * r];
  const W = new Faces(), R = new Faces();
  for (let j = 0; j < n; j++) {
    const ac = ang(j + 0.5), out = [Math.cos(ac), 0, Math.sin(ac)];
    // Obergaden, Umgang (Wände) und Dächer
    W.quad(P(j, nw, 0), P(j + 1, nw, 0), P(j + 1, nw, E), P(j, nw, E), out);
    W.quad(P(j, aw, 0), P(j + 1, aw, 0), P(j + 1, aw, AY), P(j, aw, AY), out);
    R.tri(P(j, nw + 0.7, E), P(j + 1, nw + 0.7, E), [cx, RG, 0], [out[0], 1, out[2]]);
    R.quad(P(j, aw + 0.7, AY), P(j + 1, aw + 0.7, AY), P(j + 1, nw, AY + 7), P(j, nw, AY + 7), [out[0], 1.4, out[2]]);
  }
  kit.faces(W, C.stone);
  kit.faces(R, [C.roofLo, C.roof], ROOF);
  // Traufgesimse
  for (let j = 0; j < n; j++) {
    const ac = ang(j + 0.5), a = Math.atan2(Math.cos(ac), Math.sin(ac));
    const fw = 2 * nw * Math.sin(Math.PI / (2 * n)), ri = nw * Math.cos(Math.PI / (2 * n));
    kit.wall(cx + Math.cos(ac) * ri, 0, Math.sin(ac) * ri, a, () => {
      kit.windowWim(0, 28.2, 3.8, 15.4, 2, { D: 0.6, crk: 2 });
      b.box(fw + 0.3, 1.1, 0.9, C.stoneHi, { at: [0, E - 0.5, 0.2] });
      kit.needles([-fw / 2 + 0.6, E + 0.6, 0.3], [fw / 2 - 0.6, E + 0.6, 0.3], 2.4, 0.42, 1.9);
      kit.rail([-fw / 2 - 0.1, E + 0.6, 0.3], [fw / 2 + 0.1, E + 0.6, 0.3], 1.3, 0);
    });
  }

  // Kapellenkranz: sieben achteckige Kapellen mit je drei Fenstern
  const rc = aw + 2.5, rk = 4.6, rki = rk * Math.cos(Math.PI / 8);
  for (let j = 0; j < n; j++) {
    const ac = ang(j + 0.5), a = Math.atan2(Math.cos(ac), Math.sin(ac));
    const kx = cx + Math.cos(ac) * rc, kz = Math.sin(ac) * rc, rot = a - Math.PI / 8;
    b.cyl(rk, rk, AY - 3, 8, C.stone, { at: [kx, 0, kz], rot: [0, rot, 0] });
    b.cyl(rk + 0.35, rk + 0.35, 0.8, 8, C.stoneHi, { at: [kx, AY - 3.4, kz], rot: [0, rot, 0] });
    b.geo(spike8, [C.roofLo, C.roof], { at: [kx, AY - 2.6, kz], rot: [0, rot, 0], scale: [rk + 0.3, 6.5, rk + 0.3], ...ROOF });
    for (const d of [-1, 0, 1]) {
      const fa = a + (d * Math.PI) / 4;
      kit.wall(kx + Math.sin(fa) * rki, 0, kz + Math.cos(fa) * rki, fa, () => kit.window(0, 3.4, 2.1, 10.2, 1));
    }
    for (let q = 0; q < 8; q++) {
      const ca = rot + (q / 8) * TAU;
      if (Math.cos(ca - a) < -0.2) continue;
      kit.needle(kx + Math.sin(ca) * (rk + 0.2), AY - 2.6, kz + Math.cos(ca) * (rk + 0.2), 0.45, 2.0);
      const cb = ca + TAU / 8;
      if (Math.cos(cb - a) >= -0.2) kit.rail([kx + Math.sin(ca) * (rk + 0.2), AY - 2.6, kz + Math.cos(ca) * (rk + 0.2)], [kx + Math.sin(cb) * (rk + 0.2), AY - 2.6, kz + Math.cos(cb) * (rk + 0.2)], 0.9, 1);
    }
  }
  // Strebewerk rund um die Apsis (an den Ecken des Polygons)
  for (let j = 0; j <= n; j++) {
    const a = Math.atan2(Math.cos(ang(j)), Math.sin(ang(j)));
    b.push(); b.move(cx, 0, 0); b.rotY(a);
    buttress(kit, aw + 3.6, aw + 8.4);
    b.pop();
  }
}
