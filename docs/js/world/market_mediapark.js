// Markt im MediaPark: Weiher mit goldenen Riesenkugeln und violett-blauen Fontänen, Buden am Ufer, die Schänke,
// und der Startplatz des Schlittens unter dem Kranhaken (Bodenmarkierung, roter Teppich, Treppe, Gitter, Scheinwerfer).
// Frei bleiben: Stellfläche des Krans (14 × 6 m), die Luft über dem Haken bis 70 m, die Abflugschneise
// (launchDir, 60 m breit, auf den ersten 200 m nichts über 6 m).
import * as THREE from 'three';
import { UNI } from '../core/build.js';
import { MarketKit, C, scatter } from './market_kit.js';

const NAMES = ['Kranführer-Kaffee', 'Kugelblitz-Punsch', 'Fontänen-Fritten', 'Weiher-Waffeln', 'Goldkugel-Glühwein', 'Mediapark-Maronen',
  'Rentier-Rast', 'Schlittenbau-Bedarf', 'Himmelsleiter-Honig', 'Schneeflocken-Crêpes', 'Kerzen am Weiher', 'Startbahn-Stollen'];

// ───────────────────────────── Fontänen (Tropfen fliegen im Vertex-Shader) ─────────────────────────────
const FOUNT_VS = /* glsl */ `
attribute vec3 vel; attribute vec2 ph;
uniform float uTime, uPx, uFogDensity, uLevel;
varying vec3 vCol;
void main() {
  float T = ph.y;
  float t = fract(uTime / T + ph.x) * T;
  vec3 p = position + vel * t + vec3(0.0, -4.9, 0.0) * t * t;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = -mv.z;
  float px = 0.55 * uPx / max(d, 0.1);
  gl_PointSize = clamp(px, 1.4, 48.0);
  float fog = exp(-uFogDensity * uFogDensity * d * d);
  float hue = 0.5 + 0.5 * sin(uTime * 0.45 + ph.x * 2.0 + position.x * 0.08);
  vec3 c = mix(vec3(0.62, 0.22, 1.0), vec3(0.18, 0.5, 1.0), hue);
  float life = 1.0 - t / T;
  vCol = c * fog * (0.35 + 0.65 * uLevel) * (0.45 + 0.75 * life) * step(0.15, p.y) * clamp(px / 1.6, 0.3, 1.0);
  gl_Position = projectionMatrix * mv;
}`;
const FOUNT_FS = /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0) discard;
  gl_FragColor = vec4(vCol * exp(-r * 2.6) * 1.4, 1.0);
}`;

function fountains(lake, level, rng) {
  const pos = [], vel = [], ph = [];
  const jet = (x, z, vx, vy, vz, n, T, spread) => {
    for (let i = 0; i < n; i++) {
      pos.push(x, 0.3, z);
      vel.push(vx + (rng.next() - 0.5) * spread, vy + (rng.next() - 0.5) * spread, vz + (rng.next() - 0.5) * spread);
      ph.push(i / n + rng.next() * 0.02, T);
    }
  };
  // Kranz um die große Kugel: Bögen nach innen
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, r = 10.5;
    jet(lake.x + Math.cos(a) * r, lake.z + Math.sin(a) * r, -Math.cos(a) * 2.6, 9.5, -Math.sin(a) * 2.6, 70, 1.9, 0.5);
  }
  // äußere hohe Strahlen
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3, r = 24;
    jet(lake.x + Math.cos(a) * r, lake.z + Math.sin(a) * r, 0, 13.5, 0, 80, 2.7, 0.7);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('vel', new THREE.Float32BufferAttribute(vel, 3));
  g.setAttribute('ph', new THREE.Float32BufferAttribute(ph, 2));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(lake.x, 8, lake.z), 40);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: UNI.uTime, uPx: UNI.uPx, uFogDensity: UNI.uFogDensity, uLevel: level },
    vertexShader: FOUNT_VS, fragmentShader: FOUNT_FS,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const pts = new THREE.Points(g, mat);
  pts.name = 'fontaenen';
  return pts;
}

// ───────────────────────────── Goldene Kugeln (eigener Glanz: Himmel, violetter Weiher, Lichter am Horizont) ─────────────────────────────
const GOLD_VS = /* glsl */ `
varying vec3 vN; varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const GOLD_FS = /* glsl */ `
uniform float uFogDensity, uLevel, uTime; uniform vec3 uFogColor;
varying vec3 vN; varying vec3 vW;
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
  vec3 R = reflect(-V, N);
  float hue = 0.5 + 0.5 * sin(uTime * 0.45);
  vec3 water = mix(vec3(0.5, 0.2, 0.95), vec3(0.15, 0.4, 0.95), hue) * (0.25 + 0.75 * uLevel);
  vec3 env = mix(water * 0.9, vec3(0.05, 0.07, 0.16), smoothstep(-0.25, 0.35, R.y));
  env += vec3(1.0, 0.72, 0.38) * exp(-pow((R.y - 0.05) * 7.0, 2.0)) * (0.35 + 0.65 * uLevel);
  env += vec3(1.0, 0.95, 0.85) * pow(max(dot(R, normalize(vec3(0.45, 0.55, 0.7))), 0.0), 40.0) * 2.5 * uLevel;
  float f = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 gold = vec3(1.0, 0.7, 0.26);
  vec3 col = gold * (0.06 + env * 1.25) + f * env * 0.4;
  float d = length(cameraPosition - vW);
  col = mix(col, uFogColor, 1.0 - exp(-uFogDensity * uFogDensity * d * d));
  gl_FragColor = vec4(col, 1.0);
}`;

function goldBalls(list, level) {
  const geos = list.map(([x, y, z, r]) => new THREE.SphereGeometry(r, 40, 28).translate(x, y, z));
  const pos = [], nrm = [], idx = [];
  let base = 0;
  for (const g of geos) {
    pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array);
    for (const i of g.index.array) idx.push(i + base);
    base += g.attributes.position.count;
    g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uFogDensity: UNI.uFogDensity, uFogColor: UNI.uFogColor, uTime: UNI.uTime, uLevel: level },
    vertexShader: GOLD_VS, fragmentShader: GOLD_FS,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'goldkugeln';
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Lichtkegel der Scheinwerfer: additive Kegel, oben hell, unten fast durchsichtig (ein Mesh). */
function lightCones(list) {
  const pos = [], col = [], idx = [];
  const N = 18;
  for (const { a, b, r } of list) {
    const base = pos.length / 3;
    pos.push(a[0], a[1], a[2]); col.push(0.16, 0.15, 0.13);
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2;
      pos.push(b[0] + Math.cos(t) * r, b[1], b[2] + Math.sin(t) * r);
      col.push(0.012, 0.012, 0.012);
    }
    for (let i = 0; i < N; i++) idx.push(base, base + 1 + i, base + 1 + ((i + 1) % N));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true, toneMapped: false });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'lichtkegel';
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 3;
  return mesh;
}

export function buildMediaparkMarket(ctx, opts) {
  const k = new MarketKit('mediapark', ctx, opts);
  const m = k.m, b = k.b, rng = k.rng;
  const H = m.hook, L = m.lake, cr = m.crane;
  const dl = new THREE.Vector3(...m.launchDir).normalize();
  const ang = Math.atan2(dl.z, dl.x);
  const rel = (x, z) => { const rx = x - H.x, rz = z - H.z; return [rx * dl.x + rz * dl.z, -rx * dl.z + rz * dl.x]; };
  const inCorridor = (x, z, pad = 0) => { const [t, s] = rel(x, z); return t > -pad && t < 200 && Math.abs(s) < 30 + pad; };
  const nearCrane = (x, z, pad = 0) => Math.abs(x - cr.x) < 3 + pad && z > cr.z - 7 - pad && z < H.z - 6 + pad;
  const inLake = (x, z, pad = 0) => Math.hypot(x - L.x, z - L.z) < L.r + pad;
  const atPad = (x, z, pad = 0) => Math.hypot(x - H.x, z - H.z) < 18 + pad;
  const yawTo = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);

  k.floor(m.clear, 0x646c82);

  // ── Weiher: dunkles Wasser, Steinrand, violette und blaue Spiegelungen ──
  b.cyl(L.r + 1.4, L.r + 1.4, 0.5, 48, C.stone, { at: [L.x, 0, L.z], emit: 0.12 });
  b.cyl(L.r, L.r, 0.12, 48, 0x0a1226, { at: [L.x, 0.42, L.z], emit: 0.3 });
  k.pools.add(L.x, 0.62, L.z, 30, 0x7a3cff, 0.6);
  k.pools.add(L.x, 0.62, L.z, 14, 0xffb050, 0.45);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.3; k.pools.add(L.x + Math.cos(a) * 24, 0.62, L.z + Math.sin(a) * 24, 7, 0x3a6aff, 0.55); }
  const level = k.level;
  k.group.add(fountains(L, level, rng.fork('fontaenen')));
  k.group.add(goldBalls([[L.x, 3.6, L.z, 5], [L.x + 17, 1.4, L.z + 11, 2.2], [L.x - 13, 1.0, L.z + 19, 1.6], [L.x + 6, 0.9, L.z - 22, 1.3]], level));
  // Uferlampen rund um den Weiher
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, x = L.x + Math.cos(a) * (L.r + 3.2), z = L.z + Math.sin(a) * (L.r + 3.2);
    if (nearCrane(x, z, 3) || atPad(x, z, 2)) continue;
    k.lantern(x, z, 3.8, 0xd8c8ff);
  }

  // ── Startplatz unter dem Haken ──
  const ring = 9;
  for (let i = 0; i < 40; i++) {
    const a0 = (i / 40) * Math.PI * 2, a1 = ((i + 0.7) / 40) * Math.PI * 2;
    const p = (a, r) => [H.x + Math.cos(a) * r, 0.2, H.z + Math.sin(a) * r];
    b.quad(p(a0, ring - 0.5), p(a1, ring - 0.5), p(a1, ring + 0.3), p(a0, ring + 0.3), i % 2 ? 0xffd36a : 0xfff2d0, { glow: 1.05 });
  }
  // Stern auf dem Boden
  const star = [];
  for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 + ang, r = i % 2 ? 2.6 : 6.2; star.push([H.x + Math.cos(a) * r, -(H.z + Math.sin(a) * r)]); }
  b.extrude(star, 0.06, 0xb8902e, { at: [0, 0.22, 0], rot: [-Math.PI / 2, 0, 0], emit: 0.55 });
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    k.light(H.x + Math.cos(a) * (ring + 0.9), 0.35, H.z + Math.sin(a) * (ring + 0.9), i % 2 ? 0xffd36a : 0xffffff, 0.45, 0.5);
  }
  // roter Teppich zur Schänke und Treppe am Ende des Teppichs
  const cdx = m.schaenke.x - H.x, cdz = m.schaenke.z - H.z, cl = Math.hypot(cdx, cdz);
  const cux = cdx / cl, cuz = cdz / cl, cyaw = Math.atan2(cux, cuz);
  const carpet0 = ring + 1.5, carpet1 = cl - 7;
  b.box(3.2, 0.05, carpet1 - carpet0, 0xb01c22, { at: [H.x + cux * (carpet0 + carpet1) / 2, 0.17, H.z + cuz * (carpet0 + carpet1) / 2], rot: [0, cyaw, 0], emit: 0.25 });
  for (const s of [-1, 1]) {
    b.box(0.18, 0.06, carpet1 - carpet0, 0xd9a441, { at: [H.x + cux * (carpet0 + carpet1) / 2 - cuz * s * 1.65, 0.18, H.z + cuz * (carpet0 + carpet1) / 2 + cux * s * 1.65], rot: [0, cyaw, 0], emit: 0.6 });
  }
  // Treppchen: vier Stufen hinauf auf ein kleines Podest am Rand der Markierung
  b.push(); b.move(H.x + cux * (ring + 3.2), 0, H.z + cuz * (ring + 3.2)); b.rotY(cyaw);
  b.box(3.4, 1.6, 2.8, 0x7a1a1e, { at: [0, 0, -0.1], emit: 0.2 });
  for (let i = 0; i < 4; i++) b.box(3.2, 0.4 * (i + 1), 0.45, 0x8a2226, { at: [0, 0, 2.6 - i * 0.45], emit: 0.2 });
  for (const s of [-1, 1]) {
    b.beam([s * 1.7, 0.4, 2.8], [s * 1.7, 2.6, 0.6], 0.1, 0xd9a441, { emit: 0.6 });
    b.beam([s * 1.7, 2.6, 0.6], [s * 1.7, 2.6, -1.4], 0.1, 0xd9a441, { emit: 0.6 });
    b.box(0.1, 1.0, 0.1, 0xd9a441, { at: [s * 1.7, 1.6, -1.4], emit: 0.6 });
  }
  b.pop();
  // Absperrgitter rund um den Startplatz (offen zum Teppich)
  const RB = 17;
  const segs = 44;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2, am = ((i + 0.5) / segs) * Math.PI * 2;
    const ca = Math.cos(am) * cux + Math.sin(am) * cuz;
    if (ca > 0.985) continue; // Durchgang für den Teppich
    const x0 = H.x + Math.cos(a) * RB, z0 = H.z + Math.sin(a) * RB;
    const a1 = ((i + 1) / segs) * Math.PI * 2, x1 = H.x + Math.cos(a1) * RB, z1 = H.z + Math.sin(a1) * RB;
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, len = Math.hypot(x1 - x0, z1 - z0) - 0.15, yaw = Math.atan2(x1 - x0, z1 - z0);
    b.box(0.06, 1.0, len, 0x9aa3ad, { at: [mx, 0.1, mz], rot: [0, yaw, 0], emit: 0.25 });
    b.box(0.1, 0.08, len, 0xc8ced6, { at: [mx, 1.08, mz], rot: [0, yaw, 0], emit: 0.3 });
    b.box(0.5, 0.06, 0.12, 0x5a6068, { at: [x0, 0, z0], rot: [0, yaw, 0] });
  }
  // Scheinwerfermasten hinter dem Startplatz (außerhalb der Abflugschneise und weg vom Kran)
  const cones = [];
  const mastAt = [];
  for (const dA of [105, 150, 205, 250]) {
    const a = ang + (dA * Math.PI) / 180, r = 23;
    const x = H.x + Math.cos(a) * r, z = H.z + Math.sin(a) * r;
    if (nearCrane(x, z, 4) || inCorridor(x, z, 2)) continue;
    mastAt.push([x, z]);
  }
  for (const [x, z] of mastAt) {
    const top = 13;
    b.box(0.9, 0.4, 0.9, C.iron, { at: [x, 0, z] });
    b.beam([x, 0.4, z], [x, top, z], 0.35, 0x3a3f48, { emit: 0.1 });
    for (let i = 0; i < 4; i++) b.beam([x - 0.6, 1 + i * 3, z], [x + 0.6, 2.5 + i * 3, z], 0.08, 0x3a3f48);
    b.box(2.2, 0.15, 0.5, C.iron, { at: [x, top, z] });
    const tx = H.x + (x - H.x) * -0.15, tz = H.z + (z - H.z) * -0.15;
    for (const s of [-0.7, 0.7]) {
      const hx = x + s * Math.cos(yawTo(x, z, tx, tz)), hz = z - s * Math.sin(yawTo(x, z, tx, tz));
      b.box(0.55, 0.55, 0.55, 0xfaf4e8, { at: [hx, top + 0.1, hz], glow: 1.6 });
      k.light(hx, top + 0.4, hz, 0xfff4e0, 1.8, 0.02);
      cones.push({ a: [hx, top + 0.35, hz], b: [tx + s * 2, 0.3, tz], r: 4.2 });
    }
  }
  const coneMesh = lightCones(cones);
  k.group.add(coneMesh);
  k.lightHooks.push((v) => coneMesh.material.color.setScalar(Math.min(1, v)));
  k.pool(H.x, H.z, 13, 0xfff0d8, 0.7);

  // ── Schänke ──
  const sx = m.schaenke.x, sz = m.schaenke.z;
  const syaw = yawTo(sx, sz, m.x, m.z);
  k.stall(sx, sz, syaw, { w: 9, d: 4.2, h: 2.9, rh: 1.8, roof: C.roofGreen, name: 'Schänke Zum Kranhaken', signStyle: 2, wood: 0x5a3a26 });
  for (let i = 0; i < 4; i++) {
    const a = syaw + (i - 1.5) * 0.45, r = 8.5;
    k.table(sx + Math.sin(a) * r, sz + Math.cos(a) * r);
  }
  k.barrel(sx + Math.sin(syaw + 1.1) * 7, sz + Math.cos(syaw + 1.1) * 7);

  // ── Buden: am Weiherufer (Rücken zum Wasser) und im Bogen am Südostrand ──
  let ni = 0;
  const stall = (x, z, yaw, roof) => {
    if (nearCrane(x, z, 5) || atPad(x, z, 4)) return false;
    k.stall(x, z, yaw, { w: 4.2, d: 2.6, roof, name: NAMES[ni++ % NAMES.length], signStyle: ni % 3 });
    return true;
  };
  for (const aDeg of [-35, -15, 5, 25, 45]) {
    const a = (aDeg * Math.PI) / 180, r = L.r + 6.5;
    const x = L.x + Math.cos(a) * r, z = L.z + Math.sin(a) * r;
    stall(x, z, yawTo(L.x, L.z, x, z), ni % 2 ? C.roofRed : C.roofGreen);
  }
  for (const aDeg of [-5, 12, 29, 46, 63, 80, 97, 128, 146]) {
    const a = (aDeg * Math.PI) / 180, r = 66;
    const x = m.x + Math.cos(a) * r, z = m.z + Math.sin(a) * r;
    stall(x, z, yawTo(x, z, m.x, m.z), ni % 2 ? C.roofRed : C.roofGreen);
  }

  // ── Tannen am Rand und Laternen an den Wegen ──
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + 0.05, r = 84 + (i % 3) * 3;
    const x = m.x + Math.cos(a) * r, z = m.z + Math.sin(a) * r;
    if (inLake(x, z, 3)) continue;
    k.fir(x, z, inCorridor(x, z, 4) ? 0.82 : 1.0 + rng.next() * 0.3, i % 3 ? 0 : 10);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2, r = 44;
    const x = m.x + Math.cos(a) * r, z = m.z + Math.sin(a) * r;
    if (inLake(x, z, 4) || atPad(x, z, 5) || nearCrane(x, z, 4)) continue;
    k.lantern(x, z, 4.4);
  }
  // Kette von Laterne zu Laterne über dem Weg zur Schänke
  k.chain([H.x + cux * 24 - cuz * 4, 4.8, H.z + cuz * 24 + cux * 4], [H.x + cux * 24 + cuz * 4, 4.8, H.z + cuz * 24 - cux * 4], 16, 0.5);

  // ── Zuschauer hinter den Gittern (seitlich und hinten), dazu Leute an Buden und Schänke ──
  const spots = scatter(rng, 40, () => {
    const a = ang + (Math.PI / 180) * (65 + rng.next() * 230), r = RB + 1.4 + rng.next() * 6.5;
    return [H.x + Math.cos(a) * r, H.z + Math.sin(a) * r];
  }, (x, z) => {
    if (nearCrane(x, z, 1.5)) return false;
    const along = (x - H.x) * cux + (z - H.z) * cuz, lat = Math.abs(-(x - H.x) * cuz + (z - H.z) * cux);
    if (along > 0 && lat < 3.2) return false; // Teppich frei
    return !mastAt.some(([mx, mz]) => Math.hypot(x - mx, z - mz) < 2.5);
  }, 1.15).map(([x, z]) => [x, z, yawTo(x, z, H.x, H.z) + (rng.next() - 0.5) * 0.6]);
  const extraSpots = scatter(rng, 14, () => {
    const a = rng.next() * Math.PI * 2, r = 30 + rng.next() * 30;
    return [m.x + Math.cos(a) * r, m.z + Math.sin(a) * r];
  }, (x, z) => !inLake(x, z, 3) && !atPad(x, z, 3) && !nearCrane(x, z, 3) && Math.hypot(x - sx, z - sz) > 6, 1.5)
    .map(([x, z]) => [x, z, rng.next() * Math.PI * 2]);

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const anchors = {
    hook: V(H.x, H.y, H.z), ground: V(H.x, 0, H.z), launchDir: dl.clone(), crane: { ...cr },
    camWide: V(m.x + 46, 14, m.z + 40), camLow: V(H.x + 20, 3, H.z + 26),
  };
  return k.finish({ anchors, crowdSpots: [...spots, ...extraSpots] });
}
