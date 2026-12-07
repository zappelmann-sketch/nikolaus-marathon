// Schlitten: der große Helden-Schlitten (schwebende Plattform mit 16 Sitzen, die am Kran hängt) und die Einsitzer der Bot-Nikoläuse.
//
// Schnittstelle wie world/greybox.js (createSleigh). Ursprung: Mitte der Plattform-Unterseite, vorn +Z, oben +Y, +X ist LINKS.
// Alles, was sich bewegt (Rentiere, Nikolaus, Leinen, Heinzelmännchen, Hans Muff), steckt in EINEM Skelett-Modell
// (props.js → Rig): zwei Zeichenaufrufe für Schlitten und Gespann. Dazu Lichterkette, Banner, Funkenschweif und die Fahrgäste (5).
// Gestalt: gewölbter Rumpf mit Goldband, abgerundete Sitze, Kutschbock mit geschwungenem Bug, geschwungene Kufen –
// alles weich schattiert. LED-Reihen oben am Baldachin und unten rund um Rumpf, Sitzreihen und Kufen (sanftes Lauflicht).
//
// Zusätzlich zur Grundschnittstelle:
//   sleigh.heinzel        Object3D am Kopf des Heinzelmännchens im Geschenkesack (Osterei, lugt etwa alle 20 s heraus)
//   sleigh.heinzelPeek()  Osterei sofort auslösen
//   sleigh.jingle(i)      Rentier i (oder alle bei -1) schüttelt den Kopf, die Glöckchen klingen (Ton macht der Aufrufer)
//   sleigh.dims.bottom    Unterkante der Kufen (lokal)
//   sleigh.nikolaus       Becken des Nikolaus (Object3D), sleigh.reindeer[i] Körper der Rentiere (Object3D)
import * as THREE from 'three';
import { PAL, MAT, lightPoints, chainPoints, sign } from '../core/build.js';
import { Crowd } from './people.js';
import { Rig, makeRig, poseBone, scaleBone, buildDeer, deerBones, animDeer, buildMuff, animMuff, heinzelParts, sackParts, selfLitMaterial, taper, creased, chaikin, rbox, tubeAlong, roundSide } from './props.js';

const PI = Math.PI;
const RED = 0xb51f2a, REDD = 0x7a1620, GOLD = PAL.goldBright, SEAT = 0x8e1a26, WOOD = PAL.woodDark, STEEL = PAL.steelDark, YEL = PAL.craneYellow;
const SKIN = 0xf0c4a0, WHITE = 0xf8f6f0, BOOT = 0x1c1614, MITRE = 0xf6eedc, REIN = 0x5e1a14, EYE = 0x120d0b;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const damp = (a, b, lam, dt) => a + (b - a) * (1 - Math.exp(-lam * dt));
const hash = (i, k = 1) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

/** Balken von a (an Knochen ka) nach b (an Knochen kb): dehnt sich mit, wenn sich die Knochen bewegen (Leinen, Deichsel). */
function link(rig, a, ka, b, kb, w, color) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l2 = dx * dx + dy * dy + dz * dz || 1;
  rig.part(ka, (bd) => bd.beam(a, b, w, color), (x, y, z) => (((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / l2 < 0.5 ? ka : kb));
}
function starOutline(R, r, n = 5) { const o = []; for (let i = 0; i < n * 2; i++) { const a = PI / 2 + (i * PI) / n, rr = i % 2 ? r : R; o.push([Math.cos(a) * rr, Math.sin(a) * rr]); } return o; }

// ───────────────────────────── Nikolaus ─────────────────────────────
/**
 * Sitzender Nikolaus mit Mitra, rotem Mantel mit Goldborte, Bart und Stab. Ursprung (x, y, z) = Sitzfläche, Blick nach +z.
 * Knochen: body (Becken), head, armL (+x, hält den Stab), armR (−x, hält die Zügel), staff (am linken Handgelenk).
 */
function buildNikolaus(rig, o) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0, s = o.s || 1, par = o.parent ?? -1, lo = !!o.lo, robe = o.robe ?? RED;
  const P = (a, b, c) => [x + a * s, y + b * s, z + c * s];
  const loc = (fn) => (b) => { b.push(); b.move(x, y, z); b.scale(s); fn(b); b.pop(); };
  const _c = new THREE.Color(robe).multiplyScalar(0.66), robeD = _c.getHex();
  const body = rig.bone(P(0, 0, 0), par, 0, 'nikolaus');
  const head = rig.bone(P(0, 0.95, 0.03), body);
  const armL = rig.bone(P(0.36, 0.7, 0), body);
  const armR = rig.bone(P(-0.36, 0.7, 0), body);
  const staff = rig.bone(P(0.43, 0.4, 0.42), armL);
  const sg = lo ? 5 : 7, sh = lo ? 3 : 5;
  rig.part(body, loc((b) => {
    for (const sx of [-1, 1]) {
      // runde Beine: Oberschenkel, Knie, Schienbein, Stiefel mit Pelzrand
      taper(b, [0.16 * sx, 0.04, -0.02], [0.17 * sx, 0.06, 0.46], 0.14, 0.12, sg, robe);
      b.sphere(0.12, robe, { at: [0.17 * sx, 0.06, 0.47], seg: sg, segH: sh });
      taper(b, [0.17 * sx, 0.06, 0.48], [0.17 * sx, -0.54, 0.52], 0.105, 0.088, sg, robeD);
      b.cyl(0.09, 0.1, 0.2, sg, BOOT, { at: [0.17 * sx, -0.72, 0.52] });
      b.sphere(1, BOOT, { at: [0.17 * sx, -0.7, 0.6], scale: [0.1, 0.08, 0.17], seg: sg, segH: sh });
      if (!lo) b.torus(0.098, 0.03, WHITE, { at: [0.17 * sx, -0.52, 0.52], seg: 8, segT: 3 });
    }
    // Mantel: glockenförmig, Goldborte unten und vorn, runder Umhang über den Schultern, Pelzkragen
    b.lathe([[0, -0.06], [0.4, -0.06], [0.46, 0.05], [0.44, 0.3], [0.38, 0.55], [0.3, 0.71], [0.16, 0.84], [0.06, 0.88]], lo ? 6 : 11, [robeD, robe], { at: [0, 0, -0.02], scale: [1, 1, 0.86] });
    if (!lo) b.torus(0.46, 0.035, GOLD, { at: [0, 0.0, -0.02], scale: [1, 1, 0.86], seg: 14, segT: 3 });
    b.beam([0, -0.02, 0.39], [0, 0.7, 0.24], 0.11, GOLD, { depth: 0.03 });
    b.sphere(1, robe, { at: [0, 0.7, -0.02], scale: [0.44, 0.2, 0.34], seg: sg, segH: sh });
    b.torus(0.2, 0.065, WHITE, { at: [0, 0.85, 0.01], seg: lo ? 6 : 10, segT: lo ? 3 : 4 });
    if (!lo) b.sphere(0.04, GOLD, { at: [0, 0.8, 0.24], seg: 5, segH: 3 });
  }));
  rig.part(head, loc((b) => {
    b.sphere(0.19, SKIN, { at: [0, 1.02, 0.05], seg: lo ? 7 : 12, segH: lo ? 5 : 8 });
    b.sphere(0.055, 0xe89a7c, { at: [0, 1.0, 0.235], seg: lo ? 4 : 6, segH: lo ? 3 : 4 });
    // runder Rauschebart, Haare hinten, Schnurrbart, buschige Brauen, rote Wangen
    if (!lo) b.sphere(1, WHITE, { at: [0, 0.99, -0.03], scale: [0.21, 0.17, 0.17], seg: sg, segH: sh });
    b.sphere(1, WHITE, { at: [0, 0.93, 0.08], scale: [0.215, 0.15, 0.17], seg: sg, segH: sh });
    b.sphere(1, WHITE, { at: [0, 0.78, 0.12], scale: [0.19, 0.24, 0.14], seg: sg, segH: sh });
    b.sphere(1, WHITE, { at: [0, 0.6, 0.15], scale: [0.1, 0.12, 0.085], seg: lo ? 4 : 6, segH: lo ? 3 : 4 });
    for (const sx of [-1, 1]) {
      b.sphere(1, WHITE, { at: [0.07 * sx, 0.955, 0.215], scale: [0.1, 0.045, 0.055], rot: [0, 0, -0.3 * sx], seg: lo ? 4 : 6, segH: 3 });
      b.sphere(0.032, EYE, { at: [0.07 * sx, 1.07, 0.2], seg: lo ? 4 : 5, segH: 3 });
      if (!lo) {
        b.sphere(0.011, PAL.white, { at: [0.078 * sx, 1.08, 0.228], seg: 3, segH: 2, glow: 1.4 });
        b.sphere(1, 0xf2a08c, { at: [0.105 * sx, 0.995, 0.198], scale: [0.045, 0.03, 0.02], seg: 5, segH: 3 });
      }
      b.sphere(1, WHITE, { at: [0.075 * sx, 1.118, 0.19], scale: [0.055, 0.022, 0.03], rot: [0, 0, 0.18 * sx], seg: lo ? 4 : 5, segH: 3 });
    }
    // Mitra mit gerundeten Flanken, Goldborten und einem roten Stein
    b.push(); b.move(0, 1.12, 0.03);
    const mo = [[-0.19, 0], [0.19, 0], [0.215, 0.2], [0.205, 0.33], [0.165, 0.45], [0.095, 0.55], [0, 0.625], [-0.095, 0.55], [-0.165, 0.45], [-0.205, 0.33], [-0.215, 0.2]];
    if (lo) b.extrude(mo, 0.34, MITRE);
    else {
      const g0 = new THREE.ExtrudeGeometry(new THREE.Shape(mo.map((p) => new THREE.Vector2(p[0], p[1]))), { depth: 0.26, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.035, bevelOffset: -0.035, bevelSegments: 2, curveSegments: 4 });
      g0.translate(0, 0, -0.13);
      const g = creased(g0, 40); g0.dispose();
      b.geo(g, MITRE); g.dispose();
    }
    rbox(b, 0.43, 0.1, 0.36, GOLD, { at: [0, -0.02, 0] }, 0.5, 0.35, lo ? 6 : 10);
    b.box(0.075, 0.5, 0.35, GOLD, { at: [0, 0.06, 0] });
    b.sphere(0.045, GOLD, { at: [0, 0.635, 0], seg: 5, segH: 3 });
    b.sphere(0.042, 0xff3a3a, { at: [0, 0.24, 0.18], seg: 5, segH: 3, glow: 1.3 });
    b.pop();
  }));
  for (const [k, sx] of [[armL, 1], [armR, -1]]) {
    rig.part(k, loc((b) => {
      b.sphere(0.12, robe, { at: [0.35 * sx, 0.7, 0], seg: sg, segH: sh });
      taper(b, [0.36 * sx, 0.7, 0], [0.42 * sx, 0.43, 0.36], 0.11, 0.09, sg, robe);
      b.torus(0.085, 0.04, WHITE, { at: [0.42 * sx, 0.425, 0.37], rot: [0.9, 0, 0], seg: lo ? 6 : 8, segT: 3 });
      b.sphere(0.075, WHITE, { at: [0.43 * sx, 0.4, 0.43], seg: sg, segH: sh });
    }));
  }
  rig.part(staff, loc((b) => {
    b.rod([0.45, -0.62, 0.44], [0.45, 1.3, 0.44], 0.035, lo ? 4 : 6, GOLD, { open: true });
    b.torus(0.14, 0.035, GOLD, { at: [0.31, 1.3, 0.44], rot: [-PI / 2, 0, 0], seg: lo ? 6 : 11, segT: lo ? 3 : 4, arc: PI * 1.35 });
    b.sphere(0.05, PAL.warm, { at: [0.31, 1.3, 0.44], glow: 1.8, seg: 5, segH: 4 });
  }));
  return { body, head, armL, armR, staff, hand: P(-0.43, 0.4, 0.48) };
}

/** Nikolaus animieren: hüpft im Galopp, reißt beim Jubeln den Stab hoch, klammert sich bei Angst fest. */
function animNikolaus(N, dt, t, st, cyc) {
  const g = clamp01(st.gallop), cheer = clamp01(st.cheer), fear = clamp01(st.fear), lean = st.lean || 0;
  const ph = cyc * PI * 2;
  const hop = 0.08 * g * Math.sin(ph) ** 2 * (1 - 0.6 * fear); // weich aufsetzen statt hart abprallen
  const shake = fear * 0.05 * Math.sin(t * 43);
  const raise = cheer * (1 - fear);
  poseBone(N.body, -0.22 * fear + 0.05 * raise + 0.04 * g * Math.sin(ph), 0.15 * raise * Math.sin(t * 3), -lean * 0.15 + shake, 0, hop - 0.05 * fear, -0.05 * fear);
  const look = 0.35 * Math.sin(t * 0.41) * Math.sin(t * 0.23 + 1) * (1 - raise) * (1 - fear);
  poseBone(N.head, 0.15 * fear - 0.18 * raise + 0.04 * Math.sin(t * 1.3), look, shake * 2, 'YXZ');
  // Stab-Arm: hoch beim Jubeln, angezogen bei Angst; der Stab bleibt dabei senkrecht
  const ax = -1.9 * raise - 0.35 * fear + 0.12 * raise * Math.sin(t * 9), az = 0.25 * raise - 0.45 * fear;
  poseBone(N.armL, ax, 0, az);
  poseBone(N.staff, -ax, 0, -az, 0, 0, 0, 'ZYX');
  poseBone(N.armR, -0.22 * g * Math.sin(ph + 0.5) + 0.45 * fear - 0.2 * raise, 0, 0.2 * fear + 0.12 * raise * Math.sin(t * 11));
}

// ───────────────────────────── Funkenschweif (Boost) ─────────────────────────────
class Sparks {
  constructor(n, emit) {
    this.n = n; this.emit = emit;
    const list = [];
    for (let i = 0; i < n; i++) list.push({ x: 0, y: -999, z: 0, size: 0.01, twinkle: 0.6, speed: 9, color: i % 3 ? PAL.goldBright : PAL.warmWhite });
    this.pts = lightPoints(list, { intensity: 1.4 });
    this.pts.name = 'funken';
    this.pts.frustumCulled = false;
    this.pts.visible = false;
    this.P = this.pts.geometry.attributes.position;
    this.S = this.pts.geometry.attributes.lp;
    this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.max = new Float32Array(n);
    this.size = new Float32Array(n);
    this.acc = 0; this.alive = 0; this.next = 0;
  }
  update(dt, boost) {
    if (boost < 0.01 && this.alive === 0) { this.pts.visible = false; return; }
    this.pts.visible = true;
    const P = this.P.array, S = this.S.array, v = this.v;
    this.acc += dt * boost * 150;
    while (this.acc >= 1) {
      this.acc -= 1;
      const i = this.next; this.next = (this.next + 1) % this.n;
      const e = this.emit[(Math.random() * this.emit.length) | 0];
      P[i * 3] = e[0] + (Math.random() - 0.5) * e[3]; P[i * 3 + 1] = e[1] + (Math.random() - 0.5) * e[3] * 0.5; P[i * 3 + 2] = e[2];
      v[i * 3] = (Math.random() - 0.5) * 2.2; v[i * 3 + 1] = 0.6 + Math.random() * 2.2; v[i * 3 + 2] = -(7 + Math.random() * 7);
      this.max[i] = this.life[i] = 0.55 + Math.random() * 0.5;
      this.size[i] = 0.45 + Math.random() * 0.6;
    }
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { S[i * 4] = 0.001; continue; }
      this.life[i] -= dt;
      alive++;
      v[i * 3 + 1] -= 3 * dt;
      P[i * 3] += v[i * 3] * dt; P[i * 3 + 1] += v[i * 3 + 1] * dt; P[i * 3 + 2] += v[i * 3 + 2] * dt;
      S[i * 4] = this.size[i] * Math.max(0, this.life[i] / this.max[i]);
    }
    this.alive = alive;
    this.P.needsUpdate = true; this.S.needsUpdate = true;
  }
  clear() { this.life.fill(0); this.alive = 0; this.acc = 0; this.pts.visible = false; }
}

// ───────────────────────────── Helden-Schlitten ─────────────────────────────
const DECK_W = 3.2, DECK_L = 9.4, SEAT_X = 1.78, SEAT_Y = 0.95, BAR_X = 2.2, BAR_Y = 1.17;
const ROOF_Y = 3.25, RIDGE = 0.62, ROOF_W = 3.1, ROOF_L = 8.76;
const NIKO = [0, 1.7, 5.12];
const DEER_POS = [[0.7, 8.0], [-0.7, 8.0], [0.7, 10.9], [-0.7, 10.9]]; // hinten links, hinten rechts, vorn links (Laterne), vorn rechts
const RUN_Y = -0.78;
const KUTSCHBOCK = [[4.45, 0], [6.05, 0], [6.4, 0.4], [6.58, 0.85], [6.56, 1.22], [6.4, 1.5], [6.15, 1.62], [5.92, 1.56], [5.92, 1.42], [6.08, 1.38], [6.2, 1.24], [6.12, 1.08], [5.85, 1.0], [5.55, 1.0], [5.5, 1.6], [4.75, 1.6], [4.62, 2.32], [4.45, 2.4]];
const RUNNER = [[-4.35, 0.1], [-4.72, -0.12], [-4.85, -0.48], [-4.62, -0.74], [-4.2, RUN_Y], [5.0, RUN_Y], [5.75, -0.7], [6.35, -0.35], [6.8, 0.2], [7.0, 0.85], [6.9, 1.45], [6.6, 1.78], [6.22, 1.74], [6.06, 1.48], [6.16, 1.28], [6.38, 1.32]];
const MUFF_AT = [-0.25, 0.05, -6.35];
const ROOF_GUESTS = [[0, -2.6, PI / 2], [0, 0.4, -PI / 2], [0, 2.9, PI / 2]];
const STRUTS = [-3.2, 0, 3.2, 5.6];
// Rumpf als Superellipsoid: Breite, Höhe, Unterkante, Rundung im Höhenschnitt (e1) und im Grundriss (e2)
const HULL = { w: DECK_W + 0.08, h: 0.46, y0: -0.04, e1: 0.45, e2: 0.3 };
/** Umriss des Rumpfs auf Höhe k (−1 unten … 0 Mitte … 1 oben) mit n Punkten [x, y, z], out m nach außen versetzt. */
function hullRing(n, k, out = 0) {
  const a = HULL.w / 2, c = DECK_L / 2;
  const sp = Math.abs(k) ** (1 / HULL.e1), rf = Math.sqrt(Math.max(0, 1 - sp * sp)) ** HULL.e1;
  const y = HULL.y0 + HULL.h * (0.5 + 0.5 * k), pts = [];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * PI * 2, s = Math.sin(th), co = Math.cos(th);
    pts.push([Math.sign(s) * Math.abs(s) ** HULL.e2 * (a * rf + out), y, Math.sign(co) * Math.abs(co) ** HULL.e2 * (c * rf + out)]);
  }
  return pts;
}
/** Gewölbtes Dachsegment (Kreisbogen quer, Länge entlang z) mit Stirnflächen. */
function barrel(b, w, rise, base, z0, z1, color, n = 12) {
  const R = (rise * rise + (w / 2) ** 2) / (2 * rise), cy = base + rise - R, al = Math.asin(w / 2 / R);
  const pos = [], nrm = [];
  const P = (i) => { const a = -al + (2 * al * i) / n; return [Math.sin(a) * R, cy + Math.cos(a) * R, Math.sin(a), Math.cos(a)]; };
  for (let i = 0; i < n; i++) {
    const A = P(i), B = P(i + 1);
    const v = [[A, z0], [A, z1], [B, z1], [A, z0], [B, z1], [B, z0]];
    for (const [p, z] of v) { pos.push(p[0], p[1], z); nrm.push(p[2], p[3], 0); }
    // Stirnflächen (Fächer von der Mitte der Grundlinie)
    pos.push(0, base, z1, B[0], B[1], z1, A[0], A[1], z1); nrm.push(0, 0, 1, 0, 0, 1, 0, 0, 1);
    pos.push(0, base, z0, A[0], A[1], z0, B[0], B[1], z0); nrm.push(0, 0, -1, 0, 0, -1, 0, 0, -1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  b.geo(g, color);
  g.dispose();
}

function bakeHero() {
  const rig = new Rig();
  const root = rig.bone([0, 0, 0], -1, 0, 'schlitten');
  const team = rig.bone([0, RUN_Y, 9.4], root, 0, 'gespann');
  const heinzel = rig.bone([0, 1.04, -5.1], root, 0, 'heinzel');

  rig.part(root, (b) => {
    // Rumpf: gewölbte Plattform mit runden Enden, Goldband rundum, Holzdeck obenauf
    rbox(b, HULL.w, HULL.h, DECK_L, [REDD, RED], { at: [0, HULL.y0, 0] }, HULL.e1, HULL.e2, 18);
    tubeAlong(b, hullRing(40, 0, 0.012), 0.05, GOLD, { seg: 56, radial: 4, closed: true });
    tubeAlong(b, hullRing(40, 0.78, 0.0), 0.03, GOLD, { seg: 48, radial: 3, closed: true });
    rbox(b, DECK_W - 0.3, 0.07, DECK_L - 0.5, WOOD, { at: [0, 0.37, 0] }, 0.4, 0.3, 12);
    // Mittelaufbau: gerundete Theke mit Tannenbaum und Geschenken
    rbox(b, 2.7, 1.0, 8.4, [REDD, RED], { at: [0, 0.36, 0] }, 0.38, 0.28, 16);
    rbox(b, 2.96, 0.11, 8.62, WOOD, { at: [0, 1.33, 0] }, 0.45, 0.25, 14);
    b.cone(0.62, 0.75, 9, [PAL.fir, PAL.firLight], { at: [0, 1.43, 0] });
    b.cone(0.47, 0.65, 9, [PAL.fir, PAL.firLight], { at: [0, 1.88, 0] });
    b.cone(0.3, 0.55, 9, [PAL.fir, PAL.firLight], { at: [0, 2.3, 0] });
    b.pyramid(0.16, 0.16, 0.05, GOLD, { at: [0, 2.84, 0], glow: 1.6 });
    b.pyramid(0.16, 0.16, 0.05, GOLD, { at: [0, 2.84, 0], rot: [0, 0, PI], glow: 1.6 });
    const GC = [0x2f7de0, PAL.redBright, 0x34c26b, 0xb26bff, 0xf06ab0, 0x23c5c5];
    [[-0.6, -1.5, 0.42], [0.55, -2.4, 0.36], [-0.5, -3.6, 0.38], [0.5, 1.5, 0.4], [-0.55, 2.6, 0.36], [0.45, 3.7, 0.42]].forEach(([gx, gz, gs], i) => {
      b.box(gs, gs, gs, GC[i], { at: [gx, 1.43, gz], rot: [0, i * 0.7, 0] });
      b.box(gs + 0.03, gs + 0.03, 0.07, GOLD, { at: [gx, 1.42, gz], rot: [0, i * 0.7, 0] });
    });
    // Baldachin: Pfosten, Dachplatte, gewölbtes Streifendach, Stirnblenden, Stern
    for (const sx of [-1, 1]) for (const pz of [-4.0, 0, 4.0]) {
      b.cyl(0.065, 0.065, ROOF_Y - 1.43, 8, GOLD, { at: [sx * 1.25, 1.43, pz], open: true });
    }
    rbox(b, ROOF_W, 0.16, ROOF_L, PAL.cream, { at: [0, ROOF_Y - 0.01, 0] }, 0.45, 0.2, 14);
    for (let i = 0; i < 6; i++) {
      const z0 = -ROOF_L / 2 + (i * ROOF_L) / 6;
      barrel(b, ROOF_W - 0.02, RIDGE, ROOF_Y + 0.13, z0, z0 + ROOF_L / 6, i % 2 ? PAL.cream : RED, 12);
    }
    for (const sz of [-1, 1]) {
      rbox(b, ROOF_W, 0.47, 0.08, RED, { at: [0, ROOF_Y - 0.46, sz * (ROOF_L / 2 + 0.02)] }, 0.35, 0.4, 8);
      b.rod([-ROOF_W / 2 - 0.03, ROOF_Y - 0.45, sz * (ROOF_L / 2 + 0.03)], [ROOF_W / 2 + 0.03, ROOF_Y - 0.45, sz * (ROOF_L / 2 + 0.03)], 0.04, 6, GOLD);
    }
    for (const sx of [-1, 1]) b.rod([sx * (ROOF_W / 2 + 0.02), ROOF_Y + 0.13, -ROOF_L / 2 - 0.02], [sx * (ROOF_W / 2 + 0.02), ROOF_Y + 0.13, ROOF_L / 2 + 0.02], 0.045, 6, GOLD);
    b.push(); b.move(0, ROOF_Y + 0.14 + RIDGE + 0.3, ROOF_L / 2 + 0.06);
    b.extrude(starOutline(0.42, 0.19), 0.1, GOLD, { glow: 1.7 });
    b.pop();
    b.sphere(0.07, GOLD, { at: [0, ROOF_Y + 0.13 + RIDGE, ROOF_L / 2 + 0.02], seg: 6, segH: 4 });
    // 16 Sitze nach außen: gepolsterte Sitzschale mit Lehne, runder Sicherheitsbügel
    for (const sx of [1, -1]) {
      for (let k = 0; k < 8; k++) {
        const z = -3.5 + k;
        b.cyl(0.08, 0.1, SEAT_Y - 0.12 - 0.2, 6, STEEL, { at: [sx * 1.58, 0.2, z], open: true });
        rbox(b, 0.6, 0.15, 0.72, SEAT, { at: [sx * SEAT_X, SEAT_Y - 0.14, z] }, 0.5, 0.32, 8);
        rbox(b, 0.14, 0.84, 0.68, SEAT, { at: [sx * 1.47, SEAT_Y - 0.04, z] }, 0.42, 0.32, 6);
        b.rod([sx * 1.47, SEAT_Y + 0.8, z - 0.33], [sx * 1.47, SEAT_Y + 0.8, z + 0.33], 0.045, 5, GOLD, { open: true });
        b.rod([sx * BAR_X, BAR_Y, z - 0.33], [sx * BAR_X, BAR_Y, z + 0.33], 0.04, 5, GOLD, { open: true });
        for (const dz of [-0.31, 0.31]) b.rod([sx * 1.6, SEAT_Y - 0.06, z + dz], [sx * BAR_X, BAR_Y, z + dz], 0.032, 4, GOLD, { open: true });
      }
    }
    // Kutschbock mit geschwungenem Bug, Goldkante, Kissen, zwei Laternen
    const KB = chaikin(KUTSCHBOCK, 2, true);
    roundSide(b, KB, 2.3, [REDD, RED], { bevel: 0.07, segs: 2 });
    for (const sx of [-1, 1]) {
      tubeAlong(b, KUTSCHBOCK.slice(1, 12).map(([z, y]) => [sx * 1.12, y, z]), 0.04, GOLD, { seg: 26, radial: 4 });
      b.rod([sx * 1.12, 2.32, 4.62], [sx * 1.12, 2.4, 4.45], 0.04, 5, GOLD);
      b.rod([sx * 1.22, 1.3, 5.95], [sx * 1.22, 1.58, 5.95], 0.03, 6, GOLD);
      b.cyl(0.085, 0.085, 0.24, 8, PAL.warm, { at: [sx * 1.22, 1.58, 5.95], glow: 2.0 });
      b.cyl(0.11, 0.11, 0.04, 8, GOLD, { at: [sx * 1.22, 1.56, 5.95] });
      b.cone(0.14, 0.16, 8, GOLD, { at: [sx * 1.22, 1.82, 5.95] });
      b.sphere(0.035, GOLD, { at: [sx * 1.22, 1.99, 5.95], seg: 5, segH: 3 });
    }
    b.rod([-1.16, 1.6, 6.2], [1.16, 1.6, 6.2], 0.04, 6, GOLD);
    rbox(b, 2.1, 0.14, 0.8, SEAT, { at: [0, 1.56, 5.12] }, 0.5, 0.3, 10);
    rbox(b, 2.1, 0.66, 0.14, SEAT, { at: [0, 1.62, 4.72], rot: [-0.18, 0, 0] }, 0.4, 0.3, 10);
    // geschwungene goldene Kufen mit gebogenen Streben
    for (const sx of [-1, 1]) {
      tubeAlong(b, RUNNER.map(([z, y]) => [sx * 1.3, y, z]), 0.075, GOLD, { seg: 60, radial: 5 });
      for (const sz of STRUTS) tubeAlong(b, [[sx * 1.3, RUN_Y + 0.04, sz], [sx * 1.36, RUN_Y * 0.45, sz + 0.12], [sx * 1.3, 0.06, sz]], 0.045, GOLD, { seg: 4, radial: 4 });
    }
    // hinten: Ablage mit Geschenkesack und Haltegriff
    rbox(b, 2.6, 0.3, 1.25, WOOD, { at: [0, 0.08, -5.3] }, 0.45, 0.3, 10);
    b.rod([-1.32, 0.38, -5.93], [1.32, 0.38, -5.93], 0.04, 6, GOLD);
    b.push(); b.move(0, 0.38, -5.1); sackParts(b, 0.75, 0xa8743f); b.pop();
    tubeAlong(b, [[-0.55, 0.4, -5.95], [-0.55, 1.45, -5.95], [-0.55, 1.62, -6.1], [-0.55, 1.6, -6.32]], 0.035, GOLD, { seg: 10, radial: 5 });
    // Krangeschirr: vier Seile zur gelben Traverse, Öse obendrauf
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.rod([sx * 1.45, ROOF_Y + 0.16, sz * 4.2], [0, 5.3, sz * 1.45], 0.028, 4, STEEL);
    rbox(b, 0.26, 0.3, 3.1, YEL, { at: [0, 5.15, 0] }, 0.5, 0.3, 10);
    b.box(0.1, 0.32, 0.36, STEEL, { at: [0, 5.42, 0] });
    b.torus(0.3, 0.075, PAL.steel, { at: [0, 5.95, 0], rot: [0, 0, PI / 2], seg: 14, segT: 5 });
  });

  // Heinzelmännchen im Sack (schaut nach hinten)
  rig.part(heinzel, (b) => { b.push(); b.move(0, 0.7, -5.1); b.rotY(PI); heinzelParts(b); b.pop(); });

  // Nikolaus auf dem Kutschbock
  const nik = buildNikolaus(rig, { x: NIKO[0], y: NIKO[1], z: NIKO[2], parent: root });

  // Vier Rentiere, Deichsel, Strangen, Zügel
  const deer = DEER_POS.map(([dx, dz], i) => buildDeer(rig, { x: dx, y: RUN_Y, z: dz, parent: team, lantern: i === 2 }));
  link(rig, [0, 0.32, 6.3], root, [0, 0.5, 10.3], team, 0.1, WOOD);
  for (let i = 0; i < 4; i++) {
    const [dx, dz] = DEER_POS[i];
    for (const sx of [-1, 1]) {
      const a = [dx + sx * 0.4, RUN_Y + 1.18, dz + 0.32];
      if (i < 2) link(rig, a, deer[i].body, [dx * 0.85 + sx * 0.32, 0.42, 6.32], root, 0.045, REIN);
      else link(rig, a, deer[i].body, [dx + sx * 0.4, RUN_Y + 1.18, DEER_POS[i - 2][1] + 0.5], deer[i - 2].body, 0.045, REIN);
    }
  }
  for (let i = 0; i < 2; i++) {
    const [dx, dz] = DEER_POS[i], [lx, lz] = DEER_POS[i + 2];
    link(rig, nik.hand, nik.armR, [dx, RUN_Y + 1.62, dz + 0.95], deer[i].neck, 0.035, REIN);
    link(rig, [dx, RUN_Y + 1.62, dz + 0.95], deer[i].neck, [lx, RUN_Y + 1.62, lz + 0.95], deer[i + 2].neck, 0.035, REIN);
  }
  // Hans Muff als blinder Passagier (versteckt, bis addHitchhiker('muff'))
  const muff = buildMuff(rig, { x: MUFF_AT[0], y: MUFF_AT[1], z: MUFF_AT[2], s: 0.68, rotY: PI, parent: root });
  return { data: rig.bake(), idx: { root, team, heinzel, nik, deer, muff } };
}

function heroBanner() {
  const W = ROOF_L - 0.12, H = 0.74;
  const mesh = sign('', W, H, {
    bg: null, glow: 0.9, res: 118,
    draw: (c, w, h) => {
      const sc = h * 0.2, n = 26, sw = w / n;
      c.fillStyle = '#a3141f';
      c.fillRect(0, 0, w, h - sc);
      for (let i = 0; i < n; i++) { c.beginPath(); c.arc((i + 0.5) * sw, h - sc - 1, sw / 2, 0, PI); c.fill(); }
      c.fillStyle = '#e9b64e';
      c.fillRect(0, h * 0.05, w, h * 0.05);
      c.fillRect(0, h - sc - h * 0.1, w, h * 0.045);
      const fs = Math.round(h * 0.46);
      c.font = `700 ${fs}px Fredoka, "Trebuchet MS", sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const txt = 'SHIP IT CLUB', cy = (h - sc) * 0.54;
      c.lineWidth = fs * 0.12; c.strokeStyle = '#5a0a10'; c.strokeText(txt, w / 2, cy);
      c.fillStyle = '#ffe3a0'; c.fillText(txt, w / 2, cy);
      // kleine Sterne links und rechts
      const tw = c.measureText(txt).width;
      for (const sx of [-1, 1]) for (const k of [1, 2]) {
        const cx = w / 2 + sx * (tw / 2 + fs * 0.9 * k), r = fs * (0.32 - 0.07 * k);
        c.beginPath();
        for (let i = 0; i < 10; i++) { const a = -PI / 2 + (i * PI) / 5, rr = i % 2 ? r * 0.45 : r; c.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
        c.closePath(); c.fill();
      }
    },
  });
  mesh.material.transparent = false;
  mesh.material.alphaTest = 0.5;
  // zwei Flächen (links und rechts) in einer Geometrie: ein Zeichenaufruf
  const L = mesh.geometry.clone().rotateY(PI / 2).translate(ROOF_W / 2 + 0.03, ROOF_Y - H / 2 + 0.01, 0);
  const R = mesh.geometry.clone().rotateY(-PI / 2).translate(-ROOF_W / 2 - 0.03, ROOF_Y - H / 2 + 0.01, 0);
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = L.attributes[name], r = R.attributes[name];
    const arr = new Float32Array(a.array.length + r.array.length);
    arr.set(a.array); arr.set(r.array, a.array.length);
    g.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  const n = L.attributes.position.count, ia = L.index.array, ib = R.index.array;
  const idx = new Uint16Array(ia.length + ib.length);
  idx.set(ia); for (let i = 0; i < ib.length; i++) idx[ia.length + i] = ib[i] + n;
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  mesh.geometry.dispose(); L.dispose(); R.dispose();
  mesh.geometry = g;
  mesh.name = 'banner';
  return mesh;
}

function heroLights() {
  const pts = [];
  const y = ROOF_Y - 0.74;
  for (const sx of [-1, 1]) {
    pts.push(...chainPoints([sx * (ROOF_W / 2 + 0.07), y, -4.3], [sx * (ROOF_W / 2 + 0.07), y, 0], 13, 0.16));
    pts.push(...chainPoints([sx * (ROOF_W / 2 + 0.07), y, 0.33], [sx * (ROOF_W / 2 + 0.07), y, 4.3], 12, 0.16));
  }
  pts.push(...chainPoints([-1.45, ROOF_Y - 0.48, -4.45], [1.45, ROOF_Y - 0.48, -4.45], 8, 0.08)); // nur hinten: vorn säße die Kette hinter dem Kopf des Nikolaus
  for (let i = 0; i < 16; i++) { const t = i / 15, a = t * PI * 5.2, r = 0.6 * (1 - t) + 0.1; pts.push({ x: Math.cos(a) * r, y: 1.5 + t * 1.25, z: Math.sin(a) * r, size: 0.22, color: [PAL.warm, PAL.lampRed, PAL.goldBright, PAL.lampBlue][i % 4] }); }
  for (const sx of [-1, 1]) pts.push({ x: sx * 1.22, y: 1.7, z: 5.95, size: 0.75, twinkle: 0.05, color: PAL.warmDeep });
  pts.forEach((p, i) => { if (p.color == null) p.color = i % 5 === 2 ? PAL.goldBright : PAL.warmWhite; });
  const top = pts.length;
  // ── untere LED-Reihen mit Lauflicht: run = Lage entlang der Kette in Wellenlängen ──
  const chain = (list, wave, color, size, alt) => {
    let s = 0;
    list.forEach((p, i) => {
      if (i > 0) s += Math.hypot(p[0] - list[i - 1][0], p[1] - list[i - 1][1], p[2] - list[i - 1][2]);
      pts.push({ x: p[0], y: p[1], z: p[2], size, color: alt && i % 3 === 1 ? alt : color, run: s / wave });
    });
  };
  const front = (p) => !(p[2] > 4.3 && Math.abs(p[0]) < 1.25); // im Kutschbock versteckt
  // Goldband rund um den Rumpf und Unterkante des Rumpfs
  chain(hullRing(84, 0, 0.07).filter(front), 2.6, PAL.warmWhite, 0.22, PAL.goldBright);
  chain(hullRing(52, -0.86, 0.05).filter(front), 3.2, PAL.warm, 0.24);
  // unter den Sitzreihen entlang der Sitzkante
  for (const sx of [1, -1]) {
    const row = [];
    for (let i = 0; i <= 24; i++) row.push([sx * (SEAT_X + 0.33), SEAT_Y - 0.16, -3.92 + (7.84 * i) / 24]);
    chain(row, 2.2, PAL.warmWhite, 0.2, PAL.goldBright);
  }
  // an den Kufen entlang (leicht nach außen)
  for (const sx of [1, -1]) {
    const c = new THREE.CatmullRomCurve3(RUNNER.map(([z, y]) => new THREE.Vector3(sx * 1.4, y, z)), false, 'centripetal');
    chain(c.getSpacedPoints(34).map((v) => [v.x, v.y, v.z]), 2.8, PAL.goldBright, 0.22, PAL.warmWhite);
  }
  const lp = lightPoints(pts, { size: 0.27, twinkle: 0.3, intensity: 0.9, dimmable: true });
  // Lauflicht: Phase folgt der Lage in der Kette, gleiches Tempo für alle
  const L = lp.geometry.attributes.lp;
  for (let i = top; i < pts.length; i++) { L.setY(i, pts[i].run % 1); L.setZ(i, 0.62); L.setW(i, 2.6); }
  L.needsUpdate = true;
  return lp;
}

let _hero = null;
function createHero() {
  if (!_hero) _hero = bakeHero();
  const { data, idx } = _hero;
  const group = new THREE.Group();
  group.name = 'sleigh:hero';
  const glowMat = MAT.glow.clone();
  glowMat.userData = {};
  const r = makeRig(data, { litMat: selfLitMaterial(0.16, true), glowMat, name: 'schlitten' });
  group.add(r.group);
  const B = r.bones;
  const N = { body: B[idx.nik.body], head: B[idx.nik.head], armL: B[idx.nik.armL], armR: B[idx.nik.armR], staff: B[idx.nik.staff] };
  const D = idx.deer.map((d, i) => { const o = deerBones(B, d); o.ph = [0, 0.09, 0.47, 0.55][i]; return o; });
  const mi = idx.muff;
  const M = { root: B[mi.root], body: B[mi.body], head: B[mi.head], hood: B[mi.hood], armL: B[mi.armL], armR: B[mi.armR], legL: B[mi.legL], legR: B[mi.legR], gift: B[mi.gift], stars: B[mi.stars] };
  const muffState = { hit: 0, hang: 1, wave: 1 }, muffD = { giftT: -1, ph: 1.3 };
  const team = B[idx.team], heinzel = B[idx.heinzel];

  const banner = heroBanner();
  group.add(banner);
  const lights = heroLights();
  group.add(lights);
  const sparks = new Sparks(110, [[1.3, RUN_Y + 0.1, -4.7, 0.3], [-1.3, RUN_Y + 0.1, -4.7, 0.3], [0, 1.1, -5.9, 1.2], [0, 2.9, -4.4, 3.5]]);
  group.add(sparks.pts);

  // Fahrgäste: 16 Sitze + 3 Plätze auf dem Dachfirst
  const seats = [];
  for (const side of [1, -1]) for (let k = 0; k < 8; k++) seats.push({ x: side * SEAT_X, y: SEAT_Y, z: -3.5 + k, side });
  const crowd = new Crowd(16 + ROOF_GUESTS.length, { self: 0.16, detail: 'hi' });
  group.add(crowd.group);
  const thrC = [], thrF = [];
  for (let i = 0; i < crowd.count; i++) { thrC.push(0.12 + 0.55 * hash(i, 1)); thrF.push(0.18 + 0.5 * hash(i, 2)); }
  const ring = new THREE.Object3D();
  ring.name = 'kranoese';
  ring.position.set(0, 6.2, 0);
  group.add(ring);

  const state = { speed: 0, gallop: 0, cheer: 0, fear: 0, lean: 0, boost: 0, lights: 1 };
  const inner = { cyc: 0, lift: 0, tilt: 0, guests: 0, muff: false, peekT: 14, peek: -1, lit: -1 };
  const seated = (i) => { const f = crowd.f[i]; return f.visible && !f.free && (f.pose === 'sit' || f.pose === 'cheer' || f.pose === 'duck' || f.pose === 'wave'); };

  function seatAll() {
    for (let i = 0; i < 16; i++) {
      const s = seats[i], f = crowd.f[i];
      crowd.show(i);
      crowd.place(i, s.x, s.y, s.z, s.side > 0 ? PI / 2 : -PI / 2).pose(i, 'sit');
      f.seat = true; f.free = false; f.shake = 0; f.tiltX = 0; f.tiltZ = 0; crowd.setHat(i, true);
    }
    for (let i = 16; i < crowd.count; i++) { crowd.hide(i); crowd.f[i].free = false; }
    inner.guests = 0;
  }
  seatAll();

  function setMuff(on) { inner.muff = on; scaleBone(M.root, on ? 1 : 0); }
  setMuff(false);

  const api = {
    group, ring, seats, crowd, state,
    nikolaus: N.body,
    reindeer: D.map((d) => d.body),
    heinzel,
    dims: { length: 18.9, width: 4.6, height: 6.6, front: 12.8, back: -6.1, ringY: 6.2, bottom: RUN_Y },
    update(dt, time) {
      const st = state, g = clamp01(st.gallop);
      // Gespann: in der Luft etwas höher, damit es hinter dem Kutschbock sichtbar bleibt
      inner.lift = damp(inner.lift, g > 0.02 || st.speed > 0.5 ? 0.7 : 0, 3, dt);
      inner.tilt = damp(inner.tilt, st.lean || 0, 6, dt);
      poseBone(team, 0, 0, -inner.tilt * 0.06, 0, inner.lift, 0);
      for (const d of D) { d.toss = Math.max(0, d.toss - dt * 1.6); animDeer(d, dt, time, g, st.speed, 0); }
      inner.cyc += dt * (1.35 + Math.min(st.speed, 60) * 0.034) * (0.25 + 0.75 * Math.min(1, g * 3));
      animNikolaus(N, dt, time, st, inner.cyc);
      // Fahrgäste nach Stimmung (Figuren, die eine Runde selbst steuert, bleiben unberührt)
      const cheer = clamp01(st.cheer), fear = clamp01(st.fear), tz = -inner.tilt * 0.3;
      for (let i = 0; i < crowd.count; i++) {
        const f = crowd.f[i];
        if (!f.visible || f.free) continue;
        f.tiltZ = tz;
        f.shake = fear;
        if (!seated(i)) continue;
        let p = 'sit';
        if (fear > thrF[i]) p = 'duck';
        else if (cheer > thrC[i]) p = 'cheer';
        else if (cheer < 0.1 && fear < 0.05 && Math.sin(time * 0.23 + i * 1.7) > 0.94) p = 'wave';
        crowd.pose(i, p);
      }
      crowd.update(dt, time);
      // Heinzelmännchen lugt kurz aus dem Sack
      inner.peekT -= dt;
      if (inner.peekT <= 0 && inner.peek < 0) { inner.peek = 0; inner.peekT = 18 + Math.random() * 5; }
      let up = 0;
      if (inner.peek >= 0) {
        inner.peek += dt;
        const k = inner.peek;
        up = k < 0.2 ? k / 0.2 : k < 1.0 ? 1 : k < 1.25 ? 1 - (k - 1.0) / 0.25 : 0;
        if (k >= 1.25) inner.peek = -1;
      }
      poseBone(heinzel, 0, 0.4 * Math.sin(time * 3) * up, 0.08 * Math.sin(time * 7) * up, 0, 1.0 * up * (2 - up), 0);
      if (inner.muff) animMuff(M, muffD, dt, time, muffState);
      // Licht und Funken
      const lt = clamp01(st.lights ?? 1);
      if (lt !== inner.lit) { inner.lit = lt; lights.userData.level.value = lt; glowMat.color.setScalar(0.22 + 0.78 * lt); banner.material.color.setScalar(0.35 + 0.55 * lt); }
      sparks.update(dt, clamp01(st.boost));
    },
    seatWorld(i, out = new THREE.Vector3()) { const s = seats[i]; group.updateWorldMatrix(true, false); return group.localToWorld(out.set(s.x, s.y, s.z)); },
    /** 'gast' setzt einen Gast auf den Dachfirst (Rückgabe: Index in crowd oder -1), 'muff' hängt Hans Muff hinten an (true/false). */
    addHitchhiker(kind = 'gast') {
      if (kind === 'muff') { if (inner.muff) return false; setMuff(true); return true; }
      if (inner.guests >= ROOF_GUESTS.length) return -1;
      const i = 16 + inner.guests, [gx, gz, yaw] = ROOF_GUESTS[inner.guests];
      inner.guests++;
      const f = crowd.f[i];
      crowd.show(i);
      crowd.place(i, gx, ROOF_Y + 0.14 + RIDGE - 0.04, gz, yaw).pose(i, 'wave');
      f.seat = true; f.free = false; crowd.setHat(i, true);
      return i;
    },
    clearHitchhikers() {
      for (let i = 16; i < crowd.count; i++) crowd.hide(i);
      inner.guests = 0;
      setMuff(false);
    },
    /** Rentier i (−1 = alle) schüttelt den Kopf. */
    jingle(i = -1) { D.forEach((d, k) => { if (i < 0 || i === k) d.toss = 1; }); },
    /** Osterei sofort auslösen: das Heinzelmännchen lugt aus dem Sack. */
    heinzelPeek() { if (inner.peek < 0) inner.peek = 0; },
    reset() {
      Object.assign(state, { speed: 0, gallop: 0, cheer: 0, fear: 0, lean: 0, boost: 0, lights: 1 });
      group.visible = true; group.position.set(0, 0, 0); group.rotation.set(0, 0, 0); group.scale.setScalar(1);
      seatAll();
      setMuff(false);
      sparks.clear();
      inner.lift = 0; inner.tilt = 0; inner.peek = -1; inner.peekT = 14 + Math.random() * 6;
      for (const d of D) d.toss = 0;
      api.update(0, 0);
    },
  };
  api.update(0, 0);
  return api;
}

// ───────────────────────────── Bot-Schlitten (Einsitzer) ─────────────────────────────
const BOT_BODY = [[-1.25, 0], [1.15, 0], [1.55, 0.3], [1.75, 0.85], [1.65, 1.3], [1.42, 1.45], [1.22, 1.35], [1.28, 1.15], [1.42, 1.1], [1.45, 0.85], [1.3, 0.5], [1.0, 0.1], [0.25, 0.1], [0.2, 0.72], [-0.7, 0.72], [-0.85, 1.45], [-1.0, 1.62], [-1.22, 1.55], [-1.3, 1.2]];
const BOT_RUN_Y = -0.55;
const BOT_RUNNER = [[-1.2, 0.05], [-1.45, -0.2], [-1.4, -0.48], [-1.15, BOT_RUN_Y], [1.4, BOT_RUN_Y], [1.95, -0.4], [2.3, 0.0], [2.42, 0.55], [2.25, 1.0], [1.95, 1.12], [1.8, 0.92], [1.92, 0.78]];
const BOT_DEER = [[0.62, 3.85], [-0.62, 3.85]];
const _botBakes = new Map();

function bakeBot(color, goat) {
  const rig = new Rig();
  const root = rig.bone([0, 0, 0], -1, 0, 'bot');
  const team = rig.bone([0, BOT_RUN_Y, 3.85], root, 0, 'gespann');
  _c.setHex(color).multiplyScalar(0.62);
  const dark = _c.getHex();
  rig.part(root, (b) => {
    // Kasten mit geschwungenem Bug und Lehne, Goldkante, Zierleiste mit kleinen LEDs, geschwungene Kufen
    roundSide(b, chaikin(BOT_BODY, 1, true), 1.5, [dark, color], { bevel: 0.06, segs: 1 });
    for (const sx of [-1, 1]) {
      tubeAlong(b, BOT_BODY.slice(2, 10).map(([z, y]) => [sx * 0.73, y, z]), 0.035, GOLD, { seg: 12, radial: 3 });
      tubeAlong(b, [[sx * 0.73, 1.45, -0.85], [sx * 0.73, 1.62, -1.0], [sx * 0.73, 1.55, -1.22]], 0.035, GOLD, { seg: 4, radial: 4 });
      b.box(0.04, 0.08, 2.4, dark, { at: [sx * 0.76, 0.36, 0.0] });
      for (let i = 0; i < 6; i++) b.sphere(0.04, i % 2 ? PAL.warmWhite : PAL.goldBright, { at: [sx * 0.785, 0.4, -1.0 + i * 0.44], seg: 4, segH: 2, glow: 2.2 });
      tubeAlong(b, BOT_RUNNER.map(([z, y]) => [sx * 0.62, y, z]), 0.055, GOLD, { seg: 28, radial: 4 });
      for (const sz of [-0.6, 0.9]) b.rod([sx * 0.62, BOT_RUN_Y + 0.03, sz], [sx * 0.62, 0.04, sz], 0.035, 5, GOLD);
    }
    rbox(b, 1.36, 0.12, 0.9, SEAT, { at: [0, 0.7, -0.25] }, 0.5, 0.3, 6);
    rbox(b, 1.36, 0.6, 0.1, SEAT, { at: [0, 0.8, -0.72], rot: [-0.2, 0, 0] }, 0.4, 0.3, 6);
    // ein Geschenk auf dem Sitz
    b.box(0.34, 0.32, 0.34, PAL.redBright, { at: [0.46, 0.82, -0.42], rot: [0, 0.4, 0] });
    b.box(0.37, 0.34, 0.07, GOLD, { at: [0.46, 0.81, -0.42], rot: [0, 0.4, 0], glow: 1.2 });
  });
  const nik = buildNikolaus(rig, { x: 0, y: 0.82, z: -0.25, parent: root, lo: true });
  const deer = BOT_DEER.map(([dx, dz], i) => buildDeer(rig, { x: dx, y: BOT_RUN_Y, z: dz, parent: team, lo: true, lantern: i === 0, goat: goat && i === 1 }));
  link(rig, [0, 0.12, 1.75], root, [0, 0.45, 4.6], team, 0.08, WOOD);
  for (let i = 0; i < 2; i++) {
    const [dx, dz] = BOT_DEER[i];
    for (const sx of [-1, 1]) link(rig, [dx + sx * 0.4, BOT_RUN_Y + 1.15, dz + 0.32], deer[i].body, [dx * 0.6 + sx * 0.25, 0.25, 1.62], root, 0.04, REIN);
    link(rig, nik.hand, nik.armR, [dx, BOT_RUN_Y + 1.62, dz + 0.95], deer[i].neck, 0.03, REIN);
  }
  return { data: rig.bake(), idx: { root, team, nik, deer } };
}
const _c = new THREE.Color();

function createBot(color, name) {
  const goat = name === 'Altstadt-Klaus';
  const key = color + (goat ? ':g' : '');
  let bk = _botBakes.get(key);
  if (!bk) { bk = bakeBot(color, goat); _botBakes.set(key, bk); }
  const { data, idx } = bk;
  const group = new THREE.Group();
  group.name = 'sleigh:' + name;
  const r = makeRig(data, { litMat: selfLitMaterial(0.12, true), name: 'bot' });
  group.add(r.group);
  const B = r.bones;
  const N = { body: B[idx.nik.body], head: B[idx.nik.head], armL: B[idx.nik.armL], armR: B[idx.nik.armR], staff: B[idx.nik.staff] };
  const D = idx.deer.map((d, i) => { const o = deerBones(B, d); o.ph = i * 0.1 + hash(color, 3) * 0.5; return o; });
  const team = B[idx.team];
  const sparks = new Sparks(40, [[0.62, BOT_RUN_Y + 0.1, -1.4, 0.2], [-0.62, BOT_RUN_Y + 0.1, -1.4, 0.2], [0, 1.4, -1.3, 1.0]]);
  group.add(sparks.pts);
  const ring = new THREE.Object3D();
  ring.position.set(0, 4.2, 0);
  group.add(ring);
  const crowd = new Crowd(0);
  group.add(crowd.group);
  const state = { speed: 0, gallop: 0, cheer: 0, fear: 0, lean: 0, boost: 0, lights: 1 };
  const inner = { cyc: hash(color, 5), lift: 0, tilt: 0 };
  const api = {
    group, ring, seats: [], crowd, state,
    nikolaus: N.body,
    reindeer: D.map((d) => d.body),
    heinzel: null,
    dims: { length: 7.4, width: 2.0, height: 3.6, front: 5.7, back: -1.6, ringY: 4.2, bottom: BOT_RUN_Y },
    update(dt, time) {
      const st = state, g = clamp01(st.gallop);
      inner.lift = damp(inner.lift, g > 0.02 || st.speed > 0.5 ? 0.45 : 0, 3, dt);
      inner.tilt = damp(inner.tilt, st.lean || 0, 6, dt);
      poseBone(team, 0, 0, -inner.tilt * 0.06, 0, inner.lift, 0);
      for (const d of D) { d.toss = Math.max(0, d.toss - dt * 1.6); animDeer(d, dt, time, g, st.speed, 0); }
      inner.cyc += dt * (1.35 + Math.min(st.speed, 60) * 0.034) * (0.25 + 0.75 * Math.min(1, g * 3));
      animNikolaus(N, dt, time, st, inner.cyc);
      sparks.update(dt, clamp01(st.boost));
    },
    seatWorld(i, out = new THREE.Vector3()) { group.updateWorldMatrix(true, false); return group.localToWorld(out.set(0, 0.82, -0.25)); },
    addHitchhiker() { return -1; },
    clearHitchhikers() {},
    jingle(i = -1) { D.forEach((d, k) => { if (i < 0 || i === k) d.toss = 1; }); },
    reset() {
      Object.assign(state, { speed: 0, gallop: 0, cheer: 0, fear: 0, lean: 0, boost: 0, lights: 1 });
      group.visible = true; group.position.set(0, 0, 0); group.rotation.set(0, 0, 0); group.scale.setScalar(1);
      sparks.clear(); inner.lift = 0; inner.tilt = 0;
      api.update(0, 0);
    },
  };
  api.update(0, 0);
  return api;
}

/**
 * Schlitten bauen. hero = true: der große Plattform-Schlitten; sonst ein Einsitzer in color mit Namen name (für die Bot-Nikoläuse).
 * Rückgabe siehe Kopf dieser Datei und world/greybox.js.
 */
export function createSleigh({ hero = true, color = PAL.red, name = '' } = {}) {
  return hero ? createHero() : createBot(color, name);
}
