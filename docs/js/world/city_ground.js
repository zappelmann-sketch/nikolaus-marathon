// Boden, Rhein, Ufermauern, Promenade, Landzunge am Rheinauhafen, Gleisfelder, Parks.
import * as THREE from 'three';
import { PAL, UNI } from '../core/build.js';
import { MAP, rheinX } from './map.js';
import { TRAIN_PATH, RAIL_WEST, AVENUES, PARKS, RING } from './city_fill.js';

const W = MAP.rhein.width / 2;
/** Uferlinie links (Altstadtseite) und rechts (Deutz) bei z */
export const bankL = (z) => rheinX(z) - W;
export const bankR = (z) => rheinX(z) + W;

/** Stützpunkte des Rheins, an beiden Enden weit verlängert (der Fluss verschwindet im Nebel). */
function riverPoints() {
  const c = MAP.rhein.center;
  const a = c[0], b = c[1], y = c[c.length - 2], z = c[c.length - 1];
  const ext0 = [a[0] - (b[0] - a[0]) * 4, a[1] - (b[1] - a[1]) * 4];
  const ext1 = [z[0] + (z[0] - y[0]) * 6, z[1] + (z[1] - y[1]) * 6];
  return [ext0, ...c, ext1];
}

/** Landzunge des Rheinauhafens: Umriss (x, z) im Uhrzeigersinn von oben gesehen. Nordspitze am Schokoladenmuseum. */
export function landzunge() {
  const L = (z, dx) => [bankL(z) + dx, z];
  return [L(686, 40), L(700, 56), L(730, 64), L(800, 62), L(900, 56), L(1000, 50), L(1120, 48), L(1240, 46), L(1300, 38), L(1335, 0),
    L(1335, -2), L(930, -2), L(905, 13), L(880, 13), L(760, 13), L(712, 15), L(694, 26)];
}
/** Liegt der Punkt auf der Landzunge? (für Ausschluss und Schiffe) */
export function onLandzunge(x, z) {
  if (z < 686 || z > 1336) return false;
  const pts = landzunge();
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// ───────────────────────────── Wasser ─────────────────────────────
const WATER_VS = /* glsl */ `
attribute float lat;
varying vec3 vW; varying float vLat;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vLat = lat;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const WATER_FS = /* glsl */ `
uniform float uTime, uFogDensity; uniform vec3 uFogColor, uMoon;
uniform vec4 uShipA[3]; // Schiffe: (x, z, sin Gier, cos Gier)
uniform vec4 uShipB[3]; // (Länge, Breite, Helligkeit, –)
varying vec3 vW; varying float vLat;
float hh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  vec3 toCam = cameraPosition - vW;
  float d = length(toCam);
  vec3 V = toCam / d;
  float fine = 1.0 - smoothstep(250.0, 900.0, d);
  // Wellen: der Rhein fließt nach Norden (−z)
  vec2 p = vW.xz * vec2(0.055, 0.022) + vec2(0.0, uTime * 0.045);
  float w1 = n2(p * 3.0), w2 = n2(p * 8.0 + vec2(uTime * 0.04, uTime * 0.11));
  vec3 N = normalize(vec3((w1 - 0.5) * 0.30 + (w2 - 0.5) * 0.22 * fine, 1.0, (w2 - 0.5) * 0.30 * fine + (w1 - 0.5) * 0.15));
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  // Grundton: tiefes Nachtblau, zum flachen Blickwinkel hin spiegelt sich der hellere Himmel
  vec3 col = mix(vec3(0.016, 0.03, 0.062), vec3(0.075, 0.105, 0.20), fres);
  col += vec3(0.008, 0.013, 0.026) * w1;
  // Mondglitzern
  vec3 R = reflect(-V, N);
  col += vec3(0.7, 0.8, 1.0) * pow(max(dot(R, uMoon), 0.0), 220.0) * 0.75;
  // Lichtstreifen: Spiegelungen der Uferlichter als senkrechte, unterbrochene Bahnen (Spalten nach Blickwinkel,
  // dadurch im Bild immer gleich schmal und immer zur Kamera hin gerichtet)
  vec2 rel = vW.xz - cameraPosition.xz;
  float cu = atan(rel.x, rel.y) * 150.0;
  float ci = floor(cu), fu = fract(cu) - 0.5;
  float on = step(0.8, hh(vec2(ci, 3.7)));
  float line = exp(-fu * fu * 11.0);
  float seg = smoothstep(0.42, 0.82, n2(vec2(ci * 0.37, d * 0.06 - uTime * 0.5))) * (0.6 + 0.4 * n2(vec2(ci, d * 0.4)));
  // nur bei flachem Blick übers Wasser: von steil oben gesehen gibt es keine langen Spiegelbahnen (sie sähen aus wie Regen)
  // und erst in einigem Abstand: direkt vor der Kamera wären es harte Striche statt Spiegelungen
  float st = on * line * seg * (1.0 - smoothstep(0.2, 0.46, V.y)) * smoothstep(35.0, 150.0, d) * 0.6;
  float bank = smoothstep(60.0, 122.0, abs(vLat));
  float bridges = max(max(exp(-pow((vW.z + 110.0) / 30.0, 2.0)), exp(-pow((vW.z - 480.0) / 26.0, 2.0))), exp(-pow((vW.z - 900.0) / 26.0, 2.0)));
  float k = 0.05 + bank * 0.75 + bridges * 0.55;
  vec3 warm = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.85, 0.6), hh(vec2(ci, 9.1)));
  col += warm * st * k * (0.4 + 0.6 * fine) * 1.3;
  // Schiffe: matter Lichtschein der Kabinenfenster rund um den Rumpf, von den Wellen zerrissen, dazu rote und grüne
  // Positionslichter an den Bordwänden und der helle Fleck des Bugscheinwerfers voraus
  for (int i = 0; i < 3; i++) {
    vec4 A = uShipA[i], B = uShipB[i];
    vec2 rel = vW.xz - A.xy;
    float al = dot(rel, A.zw);                   // entlang, Bug positiv
    float sd = dot(rel, vec2(A.w, -A.z));        // quer, lokal +x = Backbord
    float hl = B.x * 0.5, hb = B.y * 0.5;
    if (abs(al) > hl + 60.0 || abs(sd) > hb + 40.0) continue;
    float rip = 0.45 + 0.55 * smoothstep(0.25, 0.75, n2(vec2(al * 0.35 + uTime * 0.3, sd * 1.3 - uTime * 0.8)));
    float ov = max(abs(sd) - hb, 0.0);
    float along = smoothstep(hl + 8.0, hl - 10.0, abs(al + 2.0));
    vec3 g = vec3(1.0, 0.66, 0.3) * along * exp(-ov * ov / 60.0) * 0.32 * rip;
    float bow = exp(-pow((al - hl * 0.6) / 9.0, 2.0)) * exp(-ov * ov / 30.0);
    g += (sd > 0.0 ? vec3(1.0, 0.12, 0.08) : vec3(0.1, 1.0, 0.3)) * bow * 0.22 * rip;
    vec2 pb = vec2(sd / 7.0, (al - hl - 16.0) / 15.0);
    g += vec3(0.85, 0.92, 1.0) * exp(-dot(pb, pb)) * 0.42 * (0.6 + 0.4 * w2);
    col += g * B.z * (0.55 + 0.45 * fine);
  }
  // Nebel
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
  col = mix(col, uFogColor, fog);
  gl_FragColor = vec4(col, 1.0);
}`;

export function createWater() {
  const pts = riverPoints();
  const pos = [], lat = [], idx = [];
  const half = W + 8;
  let row = 0;
  for (let i = 0; i < pts.length; i++) {
    // dichter unterteilen (Nebel und Streifen rechnen pro Pixel, das Netz bleibt grob)
    const steps = i < pts.length - 1 ? Math.max(1, Math.round(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) / 120)) : 1;
    for (let s = 0; s < steps; s++) {
      if (i === pts.length - 1 && s > 0) break;
      const t = s / steps;
      const a = pts[i], b = pts[Math.min(i + 1, pts.length - 1)];
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      for (let k = 0; k <= 4; k++) {
        const l = -half + (2 * half * k) / 4;
        pos.push(x + l, MAP.waterY, z); lat.push(l);
      }
      if (row > 0) for (let k = 0; k < 4; k++) {
        const p0 = (row - 1) * 5 + k, p1 = row * 5 + k;
        idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1);
      }
      row++;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('lat', new THREE.Float32BufferAttribute(lat, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: UNI.uTime, uFogDensity: UNI.uFogDensity, uFogColor: UNI.uFogColor, uMoon: { value: new THREE.Vector3(0.62, 0.42, 0.66).normalize() },
      uShipA: { value: [0, 1, 2].map(() => new THREE.Vector4(0, -99999, 0, 1)) }, uShipB: { value: [0, 1, 2].map(() => new THREE.Vector4(1, 1, 0, 0)) } },
    vertexShader: WATER_VS, fragmentShader: WATER_FS,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'rhein';
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// ───────────────────────────── Boden ─────────────────────────────
const GROUND = 0x1b2030, PROM = 0x6c6a72, QUAY = 0x3a3835, RAIL = 0x111317, PLATE = 0x5b6479, PARK = 0x6b7690;

/**
 * Boden beiderseits des Rheins, Ufermauern, Promenaden, Landzunge, Gleisfelder, große Straßen, Parks.
 * b: EBuilder. lamps: Liste für Lichtpunkte (wird ergänzt). pools: PoolSet.
 */
export function buildGround(b, lamps, pools, trees) {
  const pts = riverPoints();
  const FAR = 2600;
  // Boden links und rechts des Flusses (Trapeze je Flussabschnitt)
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const l0 = x0 - W, l1 = x1 - W, r0 = x0 + W, r1 = x1 + W;
    b.quad([l0 - FAR * 2, 0, z0], [l0 - FAR * 2, 0, z1], [l1, 0, z1], [l0, 0, z0], GROUND);
    b.quad([r0, 0, z0], [r1, 0, z1], [r1 + FAR * 2, 0, z1], [r0 + FAR * 2, 0, z0], GROUND);
    // Ufermauern (zum Wasser hin)
    b.quad([l1, -3.5, z1], [l0, -3.5, z0], [l0, 0, z0], [l1, 0, z1], QUAY);
    b.quad([r0, -3.5, z0], [r1, -3.5, z1], [r1, 0, z1], [r0, 0, z0], QUAY);
  }
  // Promenaden: heller Streifen am Ufer, Geländer, Lampen
  const B = MAP.bounds;
  for (let z = B.z0 - 300; z < B.z1 + 300; z += 50) {
    const za = z, zb = z + 50;
    for (const side of [-1, 1]) {
      const xa = side < 0 ? bankL(za) : bankR(za), xb = side < 0 ? bankL(zb) : bankR(zb);
      const wP = side < 0 ? 16 : 12;
      if (side < 0) b.quad([xa - wP, 0.12, za], [xb - wP, 0.12, zb], [xb, 0.12, zb], [xa, 0.12, za], PROM);
      else b.quad([xa, 0.12, za], [xb, 0.12, zb], [xb + wP, 0.12, zb], [xa + wP, 0.12, za], PROM);
      // Geländer
      const len = Math.hypot(xb - xa, zb - za);
      b.box(0.25, 1.1, len, 0x2a2c33, { at: [(xa + xb) / 2 - side * 0.4, 0, (za + zb) / 2], rot: [0, Math.atan2(xb - xa, zb - za), 0] });
    }
  }
  // Laternenreihe an der Altstadt-Promenade (Masten als Geometrie, Köpfe als Lichtpunkte) und lockere Lichter am Deutzer Ufer
  for (let z = -380; z < 760; z += 22) {
    if (Math.abs(z + 110) < 22 || Math.abs(z - 480) < 18) continue;
    const x = bankL(z) - 2.2;
    if (z > 686 && z < 940) continue;
    b.box(0.22, 4.6, 0.22, 0x23262d, { at: [x, 0, z] });
    b.box(0.9, 0.18, 0.18, 0x23262d, { at: [x + 0.3, 4.5, z] });
    lamps.push({ x: x + 0.7, y: 4.4, z, color: 0xffd9a0, size: 1.15 });
    pools.add(x + 0.7, 0.2, z, 5.5, 0xffc27a, 0.45);
  }
  for (let z = -850; z < 1400; z += 30) {
    if (Math.abs(z + 110) < 25 || Math.abs(z - 480) < 20 || Math.abs(z - 900) < 20) continue;
    lamps.push({ x: bankR(z) + 3, y: 4.6, z, color: 0xfff0d8, size: 1.0 });
    // Deutzer Promenade gegenüber der Altstadt: Masten und Lichtflecken wie am linken Ufer
    if (z > -420 && z < 820) {
      b.box(0.22, 4.6, 0.22, 0x23262d, { at: [bankR(z) + 3, 0, z] });
      pools.add(bankR(z) + 3, 0.2, z, 5, 0xfff0d8, 0.3);
    }
  }
  for (let z = -850; z < 1400; z += 34) {
    if (z > -380 && z < 760) continue;
    if (z > 680 && z < 1340) continue;
    lamps.push({ x: bankL(z) - 3, y: 4.6, z, color: 0xffd9a0, size: 1.0 });
  }

  // Landzunge (Rheinauhafen): flache Platte über dem Wasser mit Kaimauern
  const lz = landzunge();
  b.extrude(lz.map(([x, z]) => [x, -z]), 3.6, QUAY, { at: [0, -1.8 + 0.0, 0], rot: [-Math.PI / 2, 0, 0] });
  b.extrude(lz.map(([x, z]) => [x, -z]), 0.2, PROM, { at: [0, 0.1, 0], rot: [-Math.PI / 2, 0, 0] });
  for (let z = 760; z < 1320; z += 26) {
    if (Math.abs(z - 900) < 20) continue;
    const x = bankL(z) + 30;
    lamps.push({ x, y: 4.5, z, color: 0xffe2b0, size: 1.0 });
  }

  // Gleisfelder (dunkle Schotterbänder)
  const railBand = (path, half, y = 0.14) => {
    for (let i = 0; i < path.length - 1; i++) {
      const [ax, az] = path[i], [bx, bz] = path[i + 1];
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
      const nx = -dz / L * half, nz = dx / L * half;
      b.quad([ax + nx, y, az + nz], [bx + nx, y, bz + nz], [bx - nx, y, bz - nz], [ax - nx, y, az - nz], RAIL);
    }
  };
  railBand(RAIL_WEST, 16);
  for (let i = 1; i < RAIL_WEST.length - 1; i++) {
    const [x, z] = RAIL_WEST[i];
    lamps.push({ x: x + 8, y: 3, z, color: 0x55ff88, size: 0.7 }, { x: x - 8, y: 3, z, color: 0xff4433, size: 0.7 });
  }
  // große Straßen: dunkle Bänder mit dichten Lampenreihen
  for (const a of AVENUES) {
    for (let i = 0; i < a.pts.length - 1; i++) {
      const [ax, az] = a.pts[i], [bx, bz] = a.pts[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      for (let t = 0; t < L; t += 24) {
        for (const s of [-1, 1]) {
          const x = ax + ((bx - ax) * t) / L + nx * s * (a.half - 2), z = az + ((bz - az) * t) / L + nz * s * (a.half - 2);
          if (Math.abs(x - rheinX(z)) < W + 4) continue;
          lamps.push({ x, y: 6.5, z, color: 0xffcf8a, size: 1.25 });
        }
      }
    }
  }
  // Ring: Doppelreihe Lampen und Bäume im Mittelstreifen
  for (let a = 0; a < Math.PI * 2; a += 22 / RING.r) {
    const x = RING.x + Math.cos(a) * RING.r, z = RING.z + Math.sin(a) * RING.r;
    if (x > rheinX(z) - W - 10) continue;
    if (x < B.x0 || z < B.z0 || z > B.z1) continue;
    for (const s of [-1, 1]) {
      const rr = RING.r + s * 15;
      lamps.push({ x: RING.x + Math.cos(a) * rr, y: 7, z: RING.z + Math.sin(a) * rr, color: 0xffd394, size: 1.3 });
    }
    if (((a * 1000) | 0) % 2 === 0) trees.push({ x, z, s: 0.9 });
  }
  // Parks: Schneeflächen mit Bäumen und Wegelampen
  for (const p of PARKS) {
    if (p.kind === 'rect') {
      b.quad([p.x0, 0.18, p.z1], [p.x1, 0.18, p.z1], [p.x1, 0.18, p.z0], [p.x0, 0.18, p.z0], PARK, { emit: 5 });
      for (let x = p.x0 + 15; x < p.x1; x += 26) for (let z = p.z0 + 15; z < p.z1; z += 26) {
        const k = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; const f = k - Math.floor(k);
        if (f < 0.45) trees.push({ x: x + f * 10, z: z - f * 8, s: 0.8 + f });
        else if (f > 0.9) lamps.push({ x, y: 3.5, z, color: 0xffe6b8, size: 0.8 });
      }
    } else {
      b.cyl(p.r, p.r, 0.18, 16, PARK, { emit: 5, at: [p.x, 0, p.z] });
      for (let i = 0; i < 26; i++) {
        const a = i * 2.399, r = Math.sqrt((i + 0.5) / 26) * (p.r - 12);
        trees.push({ x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r, s: 0.8 + (i % 5) * 0.12 });
      }
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; lamps.push({ x: p.x + Math.cos(a) * (p.r - 6), y: 3.5, z: p.z + Math.sin(a) * (p.r - 6), color: 0xffe6b8, size: 0.8 }); }
    }
  }
}

/** Plätze: helle Pflasterflächen an Dom, Bahnhof und den Wahrzeichen (Teil der Bodenschicht). */
export function buildPlazas(b) {
  const P = 0x4f525d;
  b.quad([-118, 0.1, 79], [132, 0.1, 79], [132, 0.1, -79], [-118, 0.1, -79], P);          // Domplatte
  b.quad([-50, 0.1, -76], [130, 0.1, -76], [130, 0.1, -137], [-50, 0.1, -137], 0x474a55); // Bahnhofsvorplatz
  b.quad([66, 0.1, 324], [128, 0.1, 324], [128, 0.1, 276], [66, 0.1, 276], P);            // Rathausplatz
  b.quad([-470, 0.1, 380], [-378, 0.1, 380], [-378, 0.1, 285], [-470, 0.1, 285], 0x58637a, { emit: 5 }); // Neumarkt
}

export { PAL };
