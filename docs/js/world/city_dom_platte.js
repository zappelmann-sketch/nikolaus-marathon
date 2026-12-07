// Domplatte: Plattenbänder im Belag, Stufen vor den Portalen, Laternen, Nachbildung der Kreuzblume, niedrige Mauern, Poller,
// Bänke und kahle Winterbäume mit Lichterketten. Die Bodenfläche selbst zeichnet city_ground.js (y = 0.1); hier liegt nur,
// was darauf steht. Außerhalb des Doms bleibt alles unter 12 m, der Sternmarkt (MAP.markets.dom) bleibt ganz frei.
import { MAP } from './map.js';
import { C, EM, Faces, needleGeo } from './city_dom_kit.js';

const PZ = { emit: EM.plaza };
const PLATE = { x0: -118, x1: 132, z0: -79, z1: 79 };

/** Fußabdruck des Doms (für Bänder und Aufstellorte): grob als Rechtecke und Kreis um die Apsis. */
function inDom(x, z, pad = 0) {
  const D = MAP.dom;
  if (x > -78 - pad && x < D.choirX && Math.abs(z) < 37 + pad && x < -46 + pad) return true; // Türme und Westbau
  if (x > -50 - pad && x < D.choirX + 1 && Math.abs(z) < D.aisleHalfW + 5 + pad) return true; // Lang- und Chorhaus mit Strebepfeilern
  if (Math.abs(x - D.transeptX) < D.transeptHalfW + 1 + pad && Math.abs(z) < D.transeptHalfLen + 4 + pad) return true;
  const dx = x - D.choirX;
  return dx > -2 && Math.hypot(dx, z) < D.aisleHalfW + 9 + pad;
}
/** Sternmarkt am Dom: dort steht nichts von uns. */
function inMarket(x, z, pad = 0) { const m = MAP.markets.dom; return Math.hypot(x - m.x, z - m.z) < m.clear + 3 + pad; }
const free = (x, z, pad = 0) => !inDom(x, z, pad) && !inMarket(x, z, pad) && x > PLATE.x0 + pad && x < PLATE.x1 - pad && z > PLATE.z0 + pad && z < PLATE.z1 - pad;

export function buildPlatte(kit, lamps, pools, heights) {
  const b = kit.b, D = MAP.dom;
  b.withEmit(EM.plaza, () => {
    bands(b);
    // Podest vor der Westfassade mit zwei Stufen
    const px = D.towerX - D.towerW / 2;
    b.box(16, 0.62, 78, C.stoneLo, { at: [px - 4, 0, 0] });
    b.box(20, 0.32, 82, C.stoneLo, { at: [px - 6, 0, 0] });
  });

  // ── Laternen ──
  const spots = [];
  for (let z = -66; z <= 66; z += 22) spots.push([-112, z]);
  for (const z of [-46, 46]) spots.push([-92, z]);
  for (let x = -60; x <= 110; x += 28) spots.push([x, -70]);
  for (const z of [-44, -10, 24]) spots.push([124, z]);
  spots.push([-62, 66], [-90, 66]);
  for (const [x, z] of spots) if (free(x, z, 1)) lantern(kit, x, z, lamps, pools);

  // ── Nachbildung der Kreuzblume (9,5 m) vor dem Südturm ──
  kreuzblume(kit, -100, 30);
  pools.push([-100, 30, 9, 0.75]);
  heights.circle(-100, 30, 3, 11);

  // ── Poller entlang der Westkante und an der Nordseite ──
  b.withEmit(EM.plaza, () => {
    for (let z = -74; z <= 74; z += 4.5) if (free(-116, z)) bollard(b, -116, z);
    for (let x = -100; x <= 128; x += 5) if (free(x, -76.5) && (x < -30 || x > 30)) bollard(b, x, -76.5);
    // niedrige Mauer an der Nordkante (Absturzkante zur Treppe am Bahnhof), Lücke für die Treppe
    for (const [xa, xb] of [[-110, -30], [30, 128]]) b.box(xb - xa, 0.85, 0.9, C.stoneLo, { at: [(xa + xb) / 2, 0, -78.2] });
    for (let i = 0; i < 4; i++) b.box(60, 0.22 * (4 - i), 1.1, C.stoneLo, { at: [0, 0, -78.6 + i * 0.55] });
    // Bänke
    for (const x of [-44, -14, 46, 76]) if (free(x, -60)) bench(b, x, -60, 0);
    for (const z of [-24, 14]) if (free(-106, z)) bench(b, -106, z, Math.PI / 2);
  });

  // ── Kahle Winterbäume mit Lichterketten ──
  const trees = [[-70, -58], [-28, -62], [32, -62], [92, -58], [120, -30], [120, 32], [-108, -58], [-108, 52]];
  for (const [x, z] of trees) if (free(x, z, 3)) { tree(kit, x, z, lamps); heights.circle(x, z, 3.5, 9.5); }
}

/** Helle Plattenbänder im Belag: Raster alle 9 m, je Linie zu langen Streifen zusammengefasst. */
function bands(b) {
  const y = 0.24, w = 0.6, step = 12, seg = 3;
  const emitStrip = (axis, c, from, to) => {
    if (to - from < 2) return;
    if (axis === 'x') b.quad([from, y, c + w / 2], [to, y, c + w / 2], [to, y, c - w / 2], [from, y, c - w / 2], C.plazaHi, { emit: EM.plaza });
    else b.quad([c - w / 2, y, to], [c + w / 2, y, to], [c + w / 2, y, from], [c - w / 2, y, from], C.plazaHi, { emit: EM.plaza });
  };
  const run = (axis, c, lo, hi) => {
    let start = null;
    for (let t = lo; t <= hi; t += seg) {
      const ok = axis === 'x' ? free(t, c, 1.5) : free(c, t, 1.5);
      if (ok && start === null) start = t;
      if ((!ok || t + seg > hi) && start !== null) { emitStrip(axis, c, start, ok ? t : t - seg * 0.5); start = null; }
    }
  };
  for (let z = PLATE.z0 + 4; z < PLATE.z1; z += step) run('x', z, PLATE.x0 + 2, PLATE.x1 - 2);
  for (let x = PLATE.x0 + 4; x < PLATE.x1; x += step) run('z', x, PLATE.z0 + 2, PLATE.z1 - 2);
}

function lantern(kit, x, z, lamps, pools) {
  const b = kit.b;
  b.withEmit(EM.plaza, () => {
    b.box(0.7, 0.7, 0.7, C.iron, { at: [x, 0, z] });
    b.cyl(0.11, 0.16, 4.9, 5, C.iron, { at: [x, 0.7, z] });
    b.box(0.95, 0.12, 0.95, C.iron, { at: [x, 5.5, z] });
    b.geo(needleGeo, C.iron, { at: [x, 6.55, z], rot: [0, Math.PI / 4, 0], scale: [0.8, 0.6, 0.8] });
  });
  b.box(0.62, 0.95, 0.62, 0xffd9a0, { at: [x, 5.6, z], glow: 2.0 });
  lamps.push({ x, y: 6.1, z, color: 0xffd9a0, size: 1.5 });
  pools.push([x, z, 8, 0.42]);
}

function bollard(b, x, z) {
  b.box(0.34, 0.85, 0.34, C.iron, { at: [x, 0, z] });
  b.box(0.42, 0.12, 0.42, C.stoneHi, { at: [x, 0.85, z] });
}

function bench(b, x, z, rot) {
  b.push(); b.move(x, 0, z); b.rotY(rot);
  for (const sx of [-1, 1]) b.box(0.18, 0.46, 0.6, C.iron, { at: [sx * 0.9, 0, 0] });
  b.box(2.2, 0.1, 0.62, 0x6b4a2e, { at: [0, 0.46, 0] });
  b.box(2.2, 0.5, 0.08, 0x6b4a2e, { at: [0, 0.62, -0.32], rot: [-0.15, 0, 0] });
  b.box(2.2, 0.05, 0.62, C.plazaHi, { at: [0, 0.56, 0] });
  b.pop();
}

/** Kreuzblume als Nachbildung in Originalgröße: Sockel, Stängel, zwei Blattkränze, Knospe. */
function kreuzblume(kit, x, z) {
  const b = kit.b, F = new Faces();
  b.box(3.2, 0.9, 3.2, C.stoneLo, { at: [x, 0, z], emit: 0.0303 });
  F.box(x, 0.9, z, 1.2, 3.6, 1.2, false);
  for (let q = 0; q < 4; q++) {
    const a = (q / 4) * Math.PI * 2 + Math.PI / 4, dx = Math.sin(a), dz = Math.cos(a);
    F.spike([x + dx * 0.5, 3.6, z + dz * 0.5], [dx, 0.42, dz], 1.4, 3.1);
    F.spike([x + dx * 2.4, 4.5, z + dz * 2.4], [dx * 0.4, -1, dz * 0.4], 0.9, 1.3);
    const a2 = a + Math.PI / 4, ex = Math.sin(a2), ez = Math.cos(a2);
    F.spike([x + ex * 0.4, 5.6, z + ez * 0.4], [ex, 0.62, ez], 1.0, 2.2);
  }
  F.box(x, 4.4, z, 0.9, 2.4, 0.9, false);
  F.spike([x, 6.6, z], [0, 1, 0], 1.3, 3.0);
  kit.faces(F, C.stoneHi, { emit: 0.0303 });
}

/** Kahler Winterbaum: Stamm, fünf Hauptäste mit Zweigen, Lichterkette spiralförmig in der Krone. */
function tree(kit, x, z, lamps) {
  const b = kit.b, F = new Faces();
  b.withEmit(EM.plaza, () => {
    b.box(3.4, 0.45, 3.4, C.stoneLo, { at: [x, 0, z] });
    b.box(3.0, 0.02, 3.0, 0x2a2420, { at: [x, 0.45, z] });
  });
  F.spike([x, 0, z], [0, 1, 0], 0.7, 5.2);
  let h = (x * 13.7 + z * 7.3) % 1;
  for (let i = 0; i < 5; i++) {
    const a = i * 1.257 + h * 6, y = 2.4 + i * 0.45, dx = Math.cos(a), dz = Math.sin(a);
    const len = 4.2 - i * 0.3, up = 1.1 + i * 0.12;
    F.spike([x + dx * 0.15, y, z + dz * 0.15], [dx, up, dz], 0.32, len);
    const n = Math.hypot(dx, up, dz), ex = x + (dx / n) * len * 0.6, ey = y + (up / n) * len * 0.6, ez = z + (dz / n) * len * 0.6;
    F.spike([ex, ey, ez], [dx + dz * 0.8, up * 1.2, dz - dx * 0.8], 0.16, 2.0);
    F.spike([ex, ey, ez], [dx - dz * 0.8, up * 1.2, dz + dx * 0.8], 0.16, 1.8);
  }
  kit.faces(F, C.bark, PZ);
  // Lichterkette: Spirale um die Krone
  for (let i = 0; i < 34; i++) {
    const t = i / 34, a = t * Math.PI * 7 + h * 6, r = 0.6 + 2.6 * Math.sin(t * Math.PI * 0.9), y = 3.0 + t * 5.6;
    lamps.push({ x: x + Math.cos(a) * r, y, z: z + Math.sin(a) * r, color: i % 9 === 4 ? 0xffb050 : 0xffe6b8, size: 0.32, twinkle: 0.35 });
  }
}
