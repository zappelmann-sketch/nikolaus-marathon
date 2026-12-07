// Kölner Dom, Westteil: zwei Türme (drei Geschosse mit gestuften Strebepfeilern, Figuren unter Baldachinen, Ziergiebeln,
// Fialen, Wasserspeiern und Maßwerkbrüstungen; Achteck; durchbrochener Helm mit Krabben und Kreuzblume) und der Mittelteil
// der Westfassade mit Hauptportal, großem Westfenster und Schaugiebel.
import * as THREE from 'three';
import { MAP } from './map.js';
import { spikeGeo } from './city_kit.js';
import { C, EM, Faces, archLine } from './city_dom_kit.js';
import { TCELL, TA, TA2, cellUV } from './city_dom_tex.js';

const TAU = Math.PI * 2;
const spike8 = spikeGeo(8);

/** Baut beide Türme und die Westfassade. Rückgabe: { perch } (Sitzplatz des Halsbandsittichs). */
export function buildWest(kit) {
  const D = MAP.dom, b = kit.b;
  let perch = null;
  for (const s of [-1, 1]) {
    const p = buildTower(kit, D.towerX, s * D.towerZ, s);
    if (s > 0) perch = p;
  }
  buildCenter(kit);
  return { perch };
}

// Seitenflächen eines Turms: Winkel der Wandnormale, Richtung, Art
function towerFaces(s) {
  return [
    { a: -Math.PI / 2, dx: -1, dz: 0, kind: 'west' },
    { a: s > 0 ? 0 : Math.PI, dx: 0, dz: s, kind: 'outer' },
    { a: s > 0 ? Math.PI : 0, dx: 0, dz: -s, kind: 'inner' },
    { a: Math.PI / 2, dx: 1, dz: 0, kind: 'east' },
  ];
}

function buildTower(kit, tx, tz, s) {
  const D = MAP.dom, b = kit.b;
  const CORE = 11, IN = 8, OUT = [14, 13.4, 12.8], LV = [0, 26, 52, D.octY];
  let perch = null;
  b.push(); b.move(tx, 0, tz);

  // ── Kern und Eckpfeiler ──
  b.box(CORE * 2, D.octY, CORE * 2, C.stone);
  for (const cx of [-1, 1]) for (const cz of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const o = OUT[i], w = o - IN, pc = (o + IN) / 2, y0 = LV[i], y1 = LV[i + 1];
      b.box(w, y1 - y0, w, C.stone, { at: [cx * pc, y0, cz * pc] });
      // Blendbögen auf den beiden Außenseiten des Pfeilers
      // Blendmaßwerk, Ziergiebel und (auf den Schauseiten) Figuren unter Baldachinen auf den beiden Außenseiten des Pfeilers
      const show = (west) => (west ? cx < 0 : cz === s) && i < 2;
      kit.wall(cx * o, y0, cz * pc, cx > 0 ? Math.PI / 2 : -Math.PI / 2, () => pierFace(kit, w, y1 - y0, show(true)));
      kit.wall(cx * pc, y0, cz * o, cz > 0 ? 0 : Math.PI, () => pierFace(kit, w, y1 - y0, show(false)));
      if (i < 2) kit.gargoyle([cx * (o - 0.2), y1 - 1.6, cz * (o - 0.2)], cx * 0.707, cz * 0.707, 2.6);
      if (i < 2) {
        // Absatz mit Fiale an der Außenecke und kleinen Nadeln an den Kanten
        const fx = cx * (o - 0.9), fz = cz * (o - 0.9);
        kit.fiale(fx, y1, fz, 1.5, 7.5, true);
        kit.needle(cx * (IN + 0.6), y1, cz * (o - 0.5), 0.5, 2.4);
        kit.needle(cx * (o - 0.5), y1, cz * (IN + 0.6), 0.5, 2.4);
        if (i === 1 && cx < 0 && cz > 0 && s > 0) perch = new THREE.Vector3(tx + fx, y1 + 7.5 - 0.25, tz + fz);
      }
    }
    // Eckfialtürme rund um das Achteck
    const pc = (OUT[2] + IN) / 2;
    b.box(3.6, 15, 3.6, C.stone, { at: [cx * pc, D.octY, cz * pc] });
    kit.wall(cx * (pc + 1.8), D.octY, cz * pc, cx > 0 ? Math.PI / 2 : -Math.PI / 2, () => kit.blind(0, 1.5, 1.6, 11));
    kit.wall(cx * pc, D.octY, cz * (pc + 1.8), cz > 0 ? 0 : Math.PI, () => kit.blind(0, 1.5, 1.6, 11));
    b.box(4.2, 0.6, 4.2, C.stoneHi, { at: [cx * pc, D.octY + 14.6, cz * pc] });
    kit.fiale(cx * pc, D.octY + 15, cz * pc, 4.0, 16, true);
    for (const [ex, ez] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) kit.fiale(cx * pc + ex * 1.7, D.octY + 12.5, cz * pc + ez * 1.7, 0.9, 5.5, true);
  }
  // Gesimse mit Brüstung (Nadelreihen) über jedem Geschoss
  for (const y of [26, 52, D.octY]) {
    for (const f of towerFaces(s)) {
      const fx = f.dx * CORE, fz = f.dz * CORE;
      kit.wall(fx, y, fz, f.a, () => {
        b.box(IN * 2, 1.1, 1.5, C.stoneHi, { at: [0, -0.9, 0] });
        kit.rail([-IN + 0.2, 0.2, 0.62], [IN - 0.2, 0.2, 0.62], 1.25, 0);
        kit.needles([-IN + 0.8, 0.2, 0.62], [IN - 0.8, 0.2, 0.62], 2.6, 0.42, 2.2);
      });
    }
  }

  // ── Geschosse: Portal bzw. Fenster mit Wimpergen auf allen Seiten ──
  for (const f of towerFaces(s)) {
    kit.wall(f.dx * CORE, 0, f.dz * CORE, f.a, () => {
      if (f.kind === 'west') {
        kit.portal(0, 0, 6.4, 15, 2.0);
      } else if (f.kind === 'outer') {
        kit.windowWim(0, 4, 6, 16, 2, {}, { bands: 1 });
        for (const u of [-1, 1]) kit.blind(u * 5.9, 3, 1.6, 15);
      }
      if (f.kind !== 'inner') {
        kit.windowWim(0, 28, 7, 20, 3, { crk: 4 }, { bands: 1 });
        for (const u of [-1, 1]) kit.blind(u * 5.9, 29, 1.7, 16);
      }
      kit.windowWim(0, 54, 7, 20.5, 3, { crk: 4 }, { bands: 1, light: 0.45 }); // Glockengeschoss: offene Schallfenster
      for (const u of [-1, 1]) kit.blind(u * 5.9, 55, 1.7, 16.5);
    });
  }

  // ── Achteck mit hohen Fenstern, Wimpergen und Fialen ──
  const oy = D.octY, oh = D.spireBaseY - D.octY, orad = 11.4, ri = orad * Math.cos(Math.PI / 8);
  b.cyl(orad, orad, oh, 8, C.stone, { at: [0, oy, 0], rot: [0, Math.PI / 8, 0] });
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    kit.wall(Math.sin(a) * ri, oy, Math.cos(a) * ri, a, () => {
      // hohe zweibahnige Schallöffnung, von innen schwach beleuchtet, Wimperg bis über die Galerie
      kit.windowWim(0, 1.2, 4.6, 15.6, 2, { D: 0.75, crk: 4, W: 6.6, H: 8.6 }, { bands: 1, light: 0.42 });
      for (const u of [-1, 1]) kit.blind(u * 3.6, 1.6, 0.7, 9.5);
    });
    const ae = a + Math.PI / 8;
    kit.fiale(Math.sin(ae) * (orad + 0.25), oy + oh - 4, Math.cos(ae) * (orad + 0.25), 1.3, 9, true);
  }
  b.cyl(orad + 0.5, orad + 0.5, 0.9, 8, C.stoneHi, { at: [0, D.spireBaseY - 0.5, 0], rot: [0, Math.PI / 8, 0] });
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * TAU + Math.PI / 8, a1 = a0 + TAU / 8, r = orad + 0.2;
    kit.rail([Math.sin(a0) * r, D.spireBaseY + 0.4, Math.cos(a0) * r], [Math.sin(a1) * r, D.spireBaseY + 0.4, Math.cos(a1) * r], 1.2, 1);
    kit.needles([Math.sin(a0) * r, D.spireBaseY + 0.4, Math.cos(a0) * r], [Math.sin(a1) * r, D.spireBaseY + 0.4, Math.cos(a1) * r], 2.9, 0.4, 2.0);
  }

  // ── Durchbrochener Turmhelm ──
  buildSpire(kit);
  b.pop();
  return perch;
}

/** Pfeilerseite (örtlich, Fuß y = 0, Breite w, Geschosshöhe h): Blendmaßwerk, Ziergiebel, auf Schauseiten eine Figur. */
function pierFace(kit, w, h, statue) {
  kit.blind(0, 2.2, w * 0.56, h * 0.74);
  kit.wimperg(0, 2.2 + h * 0.74 + 0.5, 0, 0, 0, w * 0.8, 2.8, 0.45, 2);
  if (statue) kit.statue(0, 3.4, 0.45, 3.3);
}

/**
 * Maße und Maßwerk der Helmflächen (x quer zur Fläche, y über dem Helmfuß, Meter); dieselben Daten malen die Textur.
 * Acht Geschosse, nach oben niedriger: je ein gerahmtes Feld mit zwei (oben einer) Lanzetten, Vierpass und Dreipässen.
 * Die Öffnungen sind klein – der Helm bleibt eine Steinpyramide, durch die das Licht im Inneren fällt.
 */
export function spireSpec() {
  const D = MAP.dom, sh = D.spireTopY - D.spireBaseY, hw0 = D.spireBaseR * Math.sin(Math.PI / 8);
  const hw = (y) => hw0 * (1 - y / sh), m = 0.8;
  const levels = [0, 9.5, 18, 25.5, 32, 37.5, 42, 45.8, 49];
  const holes = [], panels = [];
  const circle = (x, y, r, n = 14) => { const p = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU; p.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); } return p; };
  const quatre = (x, y, r) => { for (let q = 0; q < 4; q++) { const a = (q / 4) * TAU + Math.PI / 4; holes.push(circle(x + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42, r * 0.45)); } };
  const tre = (x, y, r) => { for (let q = 0; q < 3; q++) { const a = (q / 3) * TAU + Math.PI / 2; holes.push(circle(x + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42, r * 0.45, 10)); } };
  const lancet = (x, y0, w, h) => holes.push(archLine(w, h - w * 0.85, w * 0.85, 3).map(([u, v]) => [u + x, v + y0]));
  for (let i = 0; i < levels.length - 1; i++) {
    const y0 = levels[i] + 0.45, y1 = levels[i + 1] - 0.45, ph = y1 - y0;
    const b0 = hw(y0) - m, b1 = hw(y1) - m;
    if (b1 < 0.25) break;
    panels.push([[-b0, y0], [b0, y0], [b1, y1], [-b1, y1]]);
    const pw = b1 - 0.15;
    if (pw > 1.3) {
      for (const sx of [-1, 1]) lancet(sx * pw * 0.4, y0 + ph * 0.1, pw * 0.3, ph * 0.52);
      quatre(0, y0 + ph * 0.79, Math.min(pw * 0.38, ph * 0.19));
      const tr = Math.min(pw * 0.17, ph * 0.1);
      if (tr > 0.18) for (const sx of [-1, 1]) tre(sx * pw * 0.72, y0 + ph * 0.72, tr);
    } else if (pw > 0.5) {
      lancet(0, y0 + ph * 0.12, pw * 0.55, ph * 0.5);
      quatre(0, y0 + ph * 0.8, Math.min(pw * 0.55, ph * 0.16));
    } else {
      const r = Math.min(pw * 0.6, ph * 0.2);
      holes.push([[0, y0 + ph * 0.5 - r], [r, y0 + ph * 0.5], [0, y0 + ph * 0.5 + r], [-r, y0 + ph * 0.5]]);
    }
  }
  return { sh, hw0, holes, panels, tiers: [levels[2], levels[4], levels[6]] };
}

/**
 * Turmhelm im Turmrahmen (Mitte 0,0): acht Maßwerkflächen (Textur mit Alpha) vor einem von innen beleuchteten Kern,
 * acht Grate dicht mit Krabben, wenige Gurtringe, große Kreuzblume mit zwei Blattkränzen.
 */
function buildSpire(kit) {
  const D = MAP.dom, b = kit.b;
  const sb = D.spireBaseY, st = D.spireTopY, sh = st - sb, R = D.spireBaseR;
  const ci = Math.cos(Math.PI / 8);
  const rAt = (y) => (R * (st - y)) / sh;
  const { hw0, tiers } = spireSpec();
  // Kern knapp hinter den Flächen: unten warmes Licht, nach oben dunkel (so wirken die Öffnungen wie erleuchtete Fenster)
  const rc = R - 0.75 / ci;
  b.geo(spike8, [0xffd49a, 0x3a2a1a], { at: [0, sb, 0], rot: [0, Math.PI / 8, 0], scale: [rc, sh - 1.5, rc], glow: 1.1 });
  // Maßwerkflächen in Streifen (für den Lichtverlauf je Ecke), Textur affin über die ganze Fläche
  const c = cellUV(TCELL.spire, TA, TA2), M = kit.mat();
  const ys = [];
  for (let y = 0; y < sh - 0.5; y += 3) ys.push(y);
  ys.push(sh);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU, nx = Math.sin(a), nz = Math.cos(a), tx = Math.cos(a), tz = -Math.sin(a);
    const P = (u, y) => { const d = rAt(sb + y) * ci; return [nx * d + tx * u, sb + y, nz * d + tz * u]; };
    const UV = (u, y) => [c.u0 + (0.5 + u / (2 * hw0)) * (c.u1 - c.u0), c.v0 + (y / sh) * (c.v1 - c.v0)];
    for (let j = 0; j < ys.length - 1; j++) {
      const y0 = ys[j], y1 = ys[j + 1], h0 = hw0 * (1 - y0 / sh), h1 = hw0 * (1 - y1 / sh);
      const q = h1 > 1e-3 ? [[-h0, y0], [h0, y0], [h1, y1], [-h1, y1]] : [[-h0, y0], [h0, y0], [0, y1]];
      let n = 0;
      kit.tx.polyC(M, q.map(([u, y]) => P(u, y)), () => UV(...q[n++]), C.stoneHi, 0);
    }
  }
  // Grate und Krabben an den acht Kanten (dicht besetzt)
  const K = new Faces();
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU + Math.PI / 8, ex = Math.sin(a), ez = Math.cos(a);
    b.beam([ex * R, sb, ez * R], [0, st - 0.5, 0], 0.9, C.stoneHi);
    const n = 32;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.6) / (n + 0.4), y = sb + sh * t, r = rAt(y) + 0.32;
      K.spike([ex * r, y, ez * r], [ex, 1.0, ez], 0.66 * (1 - 0.4 * t), 1.7 * (1 - 0.45 * t));
      if (i % 2 === 0) K.spike([ex * r, y + 0.3, ez * r], [ex * 0.3 + Math.cos(a) * 0.8, 0.9, ez * 0.3 - Math.sin(a) * 0.8], 0.4 * (1 - 0.45 * t), 0.9 * (1 - 0.5 * t));
    }
  }
  kit.faces(K, C.stoneHi);
  // wenige, schmale Gurtringe
  for (const t of tiers) {
    const y = sb + t, r = rAt(y) + 0.3;
    b.cyl(r, r, 0.55, 8, C.stoneHi, { at: [0, y - 0.3, 0], rot: [0, Math.PI / 8, 0], open: true });
  }

  // Kreuzblume: Schaft, zwei Blattkränze (je vier Blätter über Kreuz), Knospe; darüber das Flugwarnlicht
  const F = new Faces();
  F.box(0, st - 2.0, 0, 1.0, 4.2, 1.0, false);
  for (let q = 0; q < 4; q++) {
    const ang = (q / 4) * TAU, dx = Math.sin(ang), dz = Math.cos(ang);
    F.spike([dx * 0.45, st + 0.4, dz * 0.45], [dx, 0.3, dz], 1.0, 3.0);
    F.spike([dx * 0.45, st + 0.9, dz * 0.45], [dx, 1.2, dz], 0.6, 1.4);
    F.spike([dx * 0.35, st + 3.2, dz * 0.35], [dx, 0.45, dz], 0.75, 1.9);
  }
  F.box(0, st + 2.0, 0, 0.75, 1.6, 0.75, false);
  F.spike([0, st + 3.4, 0], [0, 1, 0], 0.9, 2.6);
  kit.faces(F, C.stoneHi, { emit: EM.bright });
  b.sphere(0.32, C.red, { at: [0, st + 6.4, 0], seg: 6, glow: 2.4 });
}

/** Mittelteil der Westfassade zwischen den Türmen. */
function buildCenter(kit) {
  const D = MAP.dom, b = kit.b;
  const x0 = -74.5, x1 = D.naveX0, hz = 8.6;
  b.box(x1 - x0, D.eavesY, 22, C.stone, { at: [(x0 + x1) / 2, 0, 0] }); // bis in die Turmkerne, keine Fuge
  kit.wall(x0, 0, 0, -Math.PI / 2, () => {
    kit.portal(0, 0, 8.4, 17, 2.6);
    kit.window(0, 28.5, 9, 15.4, 4, { design: 'west' });
    for (const u of [-1, 1]) kit.blind(u * 6.9, 27, 1.6, 15);
    b.box(hz * 2, 1.1, 1.4, C.stoneHi, { at: [0, D.eavesY - 0.6, 0.2] });
    kit.rail([-hz + 0.3, D.eavesY - 0.05, 0.75], [hz - 0.3, D.eavesY - 0.05, 0.75], 1.25, 0);
    kit.needles([-hz + 0.8, D.eavesY - 0.05, 0.75], [hz - 0.8, D.eavesY - 0.05, 0.75], 2.8, 0.42, 2.2);
    westGable(kit, hz);
  });
}

/** Schaugiebel über dem Westfenster (fünfeckige Giebelwand vor dem Dach), mit Blendmaßwerk, Rose, Krabben und Kreuzblume. */
function westGable(kit, hz) {
  const D = MAP.dom, b = kit.b;
  const y0 = D.eavesY, yk = y0 + 8.2, ya = D.ridgeY + 3.4, Dp = 1.4;
  const F = new Faces();
  const pts = [[-hz, y0], [hz, y0], [hz, yk], [0, ya], [-hz, yk]];
  F.flat(pts, Dp);
  // Schrägen und Seiten
  F.quad([-hz, yk, 0], [0, ya, 0], [0, ya, Dp], [-hz, yk, Dp], [-(ya - yk), hz, 0]);
  F.quad([hz, yk, 0], [0, ya, 0], [0, ya, Dp], [hz, yk, Dp], [ya - yk, hz, 0]);
  const len = Math.hypot(hz, ya - yk);
  for (const sx of [-1, 1]) {
    const nx = (sx * (ya - yk)) / len, ny = hz / len;
    for (let i = 1; i <= 5; i++) {
      const t = i / 6;
      F.spike([sx * hz * (1 - t), yk + (ya - yk) * t, Dp * 0.6], [nx * 0.7, ny * 0.7 + 0.6, 0.15], 0.7, 1.5);
    }
  }
  F.spike([0, ya - 0.3, Dp * 0.5], [0, 1, 0], 1.0, 3.4);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) F.spike([0, ya + 0.6, Dp * 0.5], [dx, 0.45, dz], 0.7, 1.3);
  kit.faces(F, C.stone);
  // Blendlanzetten, nach außen kürzer, und eine Rose in der Mitte
  b.push(); b.move(0, 0, Dp);
  const hs = [9.5, 12.5, 14.5];
  for (let i = 0; i < 3; i++) for (const sx of i ? [-1, 1] : [0]) {
    if (i === 0) continue;
    kit.blind(sx * (i * 2.6 + 0.6), y0 + 1.2, 1.7, hs[2 - i] - i * 1.5);
  }
  kit.window(0, y0 + 1.0, 3.2, 9.6, 2, { t: 0.4, d: 0.4 });
  b.pop();
  for (const sx of [-1, 1]) kit.fiale(sx * (hz - 0.6), yk - 0.5, Dp * 0.5, 1.4, 7.5, true);
}
