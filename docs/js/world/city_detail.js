// Kleinteile an den Füllhäusern rund um Dom und Altstadt: Schornsteine, Gauben mit Licht, Ladenfronten mit Markise,
// Lichterketten an Traufen, Giebeln und Balkonen. Nur im Umkreis der Innenstadt (Leistung), alles aus festem Zufall.
// Lokale Hauskoordinaten wie in addHouse (city.js): Ursprung Mitte am Boden, x entlang der Straße, +z zur Straße hin.
import { UNIT } from './city_kit.js';
import { hash2 } from './city_fill.js';

/** Mitte und Radius des Detailbereichs (Startseite kreist um (−30, 40) mit 185 m, dazu Altstadt und Rheinufer). */
export const DETAIL = { x: 20, z: 140, r: 580 };

const AWNING = [0xb3222b, 0x1f6b45, 0x7d1620, 0x24406e, 0xc98a2a, 0x6b2f6e, 0x2a6f78];
const WIN = [0xffc25a, 0xffb042, 0xffd486, 0xff9a3c, 0xffe2a8, 0xffc870];
const SHOP = [0xffc070, 0xffd08a, 0xffb050, 0xffdca0, 0xffa860];
const CHAINS = [
  [0xfff1cc, 0xffe2a8],                       // warmweiß
  [0xffc65a, 0xffd88a],                       // golden
  [0xff4a3a, 0x5dff7a, 0xffcf5a, 0x6aa8ff],   // bunt
  [0xffb347, 0xff8a3c],                       // bernstein
];
const CHIMNEY = [0x6e3b2c, 0x4a3a36, 0x5d5148, 0x3d3a3e];

/** Lokaler Punkt des Hauses → Weltpunkt für Lichtpunkte. */
function toWorld(H, lx, y, lz) {
  const c = Math.cos(H.rot), s = Math.sin(H.rot);
  return { x: H.x + lx * c + lz * s, y, z: H.z - lx * s + lz * c };
}
function chain(H, out, a, b, n, sag, colors, size) {
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const p = toWorld(H, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t);
    p.color = colors[i % colors.length]; p.size = size; p.twinkle = 0.3; p.speed = 2.6;
    out.push(p);
  }
}
/** Viereck, das nach +z schaut (Fenster, Schaufenster). */
function quadZ(b, x0, x1, y0, y1, z, color, opts) {
  b.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], color, opts);
}

/**
 * Hängt die Kleinteile eines Hauses in den Builder (Kachel) und die Lichterketten in lights.
 * k: 0..1 Dichte (1 = Innenstadt). Liefert die Zahl der Dreiecke (grob) zurück.
 */
export function addHouseDetail(b, H, lights, k) {
  const r = (n) => hash2(H.x * 1.37 + n * 17.1, H.z * 0.91 - n * 5.3);
  let tris = 0;
  b.push(); b.move(H.x, 0, H.z); b.rotY(H.rot);
  const pitched = H.roof === 'street' || H.roof === 'front' || H.roof === 'hip';
  const hs = (H.d + 0.9) / 2, hx = (H.w + 0.25) / 2;
  const roofY = H.roof === 'street' ? (z) => H.h + H.rh * (1 - Math.abs(z) / hs) : (x) => H.h + H.rh * (1 - Math.abs(x) / hx);

  // ── Schornstein ──
  if (pitched && r(1) < 0.5 * k) {
    let x, z, base, top;
    if (H.roof === 'street') { x = (r(2) < 0.5 ? -1 : 1) * H.w * (0.18 + 0.15 * r(3)); z = -H.d * 0.16; base = roofY(z) - 0.4; top = H.h + H.rh + 0.6 + r(4) * 0.6; }
    else if (H.roof === 'front') { x = (r(2) < 0.5 ? -1 : 1) * H.w * 0.24; z = -H.d * 0.22; base = roofY(x) - 0.4; top = roofY(x) + 1.3 + r(4) * 0.5; }
    else { x = H.w * 0.12; z = -H.d * 0.1; base = H.h + H.rh * 0.4; top = H.h + H.rh * 0.85 + 0.6; }
    const cw = 0.65 + r(5) * 0.3, cc = CHIMNEY[(r(6) * CHIMNEY.length) | 0];
    b.geo(UNIT.walls4, cc, { at: [x, base, z], scale: [cw, top - base, cw * 1.2] });
    b.geo(UNIT.top, 0xcfd8ea, { at: [x, base, z], scale: [cw + 0.12, top - base + 0.05, cw * 1.2 + 0.12] });
    tris += 10;
  }

  // ── Gauben auf der Straßenseite (nur Satteldach zur Straße) ──
  if (H.roof === 'street' && H.w >= 7 && H.rh >= 3.5 && r(7) < 0.55 * k) {
    const n = H.w >= 12 ? 2 : 1;
    const dw = 1.5, dh = 1.25, dd = 2.8, zf = hs * 0.5;
    const yf = roofY(zf) - 0.05;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * (H.w / n);
      b.geo(UNIT.walls4, H.wall, { at: [x, yf, zf - dd / 2], scale: [dw, dh, dd] });
      b.geo(UNIT.roofX, H.roofCol, { at: [x, yf + dh, zf - dd / 2 + 0.15], rot: [0, Math.PI / 2, 0], scale: [dd + 0.3, 0.6, dw + 0.3] });
      b.geo(UNIT.gableXp, H.wall, { at: [x, yf + dh, zf - dd / 2], rot: [0, -Math.PI / 2, 0], scale: [dd, 0.6, dw] });
      const lit = r(10 + i) < 0.68;
      quadZ(b, x - 0.42, x + 0.42, yf + 0.25, yf + 1.05, zf + 0.04, lit ? WIN[(r(20 + i) * WIN.length) | 0] : 0x161a26, lit ? { glow: 0.75 + r(30 + i) * 0.4 } : { emit: 0 });
      tris += 15;
    }
  }

  // ── Ladenfront mit Markise im Erdgeschoss ──
  const shopDistrict = H.district === 'alt' || H.district === 'front' || H.district === 'innen' || H.district === 'nord' || H.district === 'deutz';
  if (shopDistrict && H.w >= 6 && r(40) < 0.45 * k) {
    const sw = Math.min(H.w * 0.72, 8), zf = H.d / 2 + 0.06, x0 = -sw / 2 + (r(41) - 0.5) * (H.w - sw) * 0.6, x1 = x0 + sw;
    quadZ(b, x0, x1, 0.45, 2.75, zf, SHOP[(r(42) * SHOP.length) | 0], { glow: 0.8 + r(43) * 0.25 });
    const ac = AWNING[(r(44) * AWNING.length) | 0], out = 1.3;
    b.quad([x0 - 0.15, 2.85, zf + out], [x1 + 0.15, 2.85, zf + out], [x1 + 0.15, 3.35, zf], [x0 - 0.15, 3.35, zf], ac, { emit: 0.35 });
    quadZ(b, x0 - 0.15, x1 + 0.15, 2.55, 2.85, zf + out, ac, { emit: 0.45 });
    // Ladenschild über der Markise (angestrahlt)
    quadZ(b, x0 + sw * 0.2, x1 - sw * 0.2, 3.5, 4.1, zf, r(45) < 0.5 ? 0xf3e9d2 : 0xd9a441, { glow: 0.7 });
    tris += 8;
  }
  b.pop();

  // ── Lichterketten ──
  if (r(50) < 0.3 * k) {
    const cols = CHAINS[(r(51) * CHAINS.length) | 0];
    if (H.roof === 'street') {
      chain(H, lights, [-H.w / 2, H.h - 0.12, hs], [H.w / 2, H.h - 0.12, hs], Math.max(5, Math.round(H.w / 0.85)), 0.18, cols, 0.32);
    } else if (H.roof === 'front') {
      const z = H.d / 2 + 0.35, n = Math.max(4, Math.round(Math.hypot(H.w / 2, H.rh) / 0.75));
      chain(H, lights, [-H.w / 2 - 0.1, H.h, z], [0, H.h + H.rh, z], n, 0, cols, 0.3);
      chain(H, lights, [0, H.h + H.rh, z], [H.w / 2 + 0.1, H.h, z], n, 0, cols, 0.3);
    } else {
      const fl = Math.max(1, Math.floor((H.h - 1) / 3.2));
      const y = 0.6 + 3.2 * Math.min(fl - 1, 1 + ((r(52) * fl) | 0)) + 2.3;
      chain(H, lights, [-H.w * 0.36, y, H.d / 2 + 0.25], [H.w * 0.36, y, H.d / 2 + 0.25], Math.max(5, Math.round(H.w * 0.72 / 0.7)), 0.3, cols, 0.3);
    }
  }
  return tris;
}
