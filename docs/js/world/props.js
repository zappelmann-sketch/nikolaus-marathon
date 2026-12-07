// Requisiten und gemeinsame Bauteile für alles, was sich bewegt.
//
// 1) Rig: bewegliche Modelle (Rentiere, Hans Muff, Sittich, Schlitten) als EIN SkinnedMesh je Material. Jeder Körperteil hängt starr
//    an einem Knochen (Gewicht 1). So kosten ein ganzer Schlitten samt Gespann nur zwei Zeichenaufrufe (beleuchtet + leuchtend).
//      const rig = new Rig();  const k = rig.bone([x, y, z], eltern, drehY);  rig.part(k, (b) => { b.box(...) });  const r = makeRig(rig.bake());
//      poseBone(r.bones[k], rx, ry, rz, dx, dy, dz)   relativ zur Ruhelage drehen/verschieben
// 2) Bauroutinen, die Schlitten und Requisiten teilen: buildDeer/animDeer (Rentier, auch Geißbock), buildMuff/animMuff, heinzelParts.
// 3) props: Fabriken wie in world/greybox.js. Stehendes steht mit der Unterseite auf y = 0, Fliegendes ist um den Ursprung zentriert.
import * as THREE from 'three';
import { Builder, PAL, MAT, lightPoints } from '../core/build.js';

const PI = Math.PI;
const _m = new THREE.Matrix4(), _bq = new THREE.Quaternion(), _be = new THREE.Euler(), _c = new THREE.Color();

/**
 * Beleuchtetes Kantenmaterial mit etwas Eigenleuchten (k = Anteil der eigenen Farbe), damit Held und Gespann
 * auch im kalten Nachtlicht lesbar bleiben – als würde die eigene Lichterkette sie anstrahlen. Gemeinsam genutzt je k.
 */
const _selfMats = new Map();
/** smooth = true: weiche Schattierung nach den Normalen der Grundkörper (Kugeln, Zylinder, Rohre wirken rund, Quader bleiben kantig). */
export function selfLitMaterial(k = 0.15, smooth = false) {
  const key = k + (smooth ? ':s' : ':f');
  let m = _selfMats.get(key);
  if (m) return m;
  m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: !smooth });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * ' + k.toFixed(3) + ';');
  };
  m.customProgramCacheKey = () => 'nm-self-' + k.toFixed(3) + (smooth ? '-s' : '');
  m.userData.shared = true;
  _selfMats.set(key, m);
  return m;
}

// ───────────────────────────── Rundungs-Helfer (für weiche Modelle) ─────────────────────────────
const _ta = new THREE.Vector3(), _tq = new THREE.Quaternion(), _tY = new THREE.Vector3(0, 1, 0), _tm = new THREE.Matrix4(), _tp = new THREE.Vector3(), _ts = new THREE.Vector3(1, 1, 1);
/** Sich verjüngender runder Stab von a (Radius r0) nach c (Radius r1), ohne Deckel (Enden stecken in Gelenken). */
const _open = { open: true };
export function taper(b, a, c, r0, r1, seg, color, opts = _open) {
  _ta.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  const len = _ta.length();
  if (len < 1e-5) return b;
  _tq.setFromUnitVectors(_tY, _ta.divideScalar(len));
  b.push();
  b.top.multiply(_tm.compose(_tp.set(a[0], a[1], a[2]), _tq, _ts.set(1, 1, 1)));
  b.cyl(r1, r0, len, seg, color, opts);
  return b.pop();
}

/**
 * Weiche Normalen mit Knickwinkel (wie toCreasedNormals): Flächen, deren Normalen weniger als deg Grad auseinanderliegen,
 * werden rund schattiert, schärfere Kanten bleiben scharf. Rückgabe: neue, nicht indizierte Geometrie.
 */
export function creased(geo, deg = 40) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const P = g.attributes.position, n = P.count, dotMin = Math.cos((deg * PI) / 180);
  const fn = new Float32Array((n / 3) * 3), map = new Map();
  const key = (i) => Math.round(P.getX(i) * 1e4) + ',' + Math.round(P.getY(i) * 1e4) + ',' + Math.round(P.getZ(i) * 1e4);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let f = 0; f < n / 3; f++) {
    a.fromBufferAttribute(P, f * 3); b.fromBufferAttribute(P, f * 3 + 1); c.fromBufferAttribute(P, f * 3 + 2);
    c.sub(b); a.sub(b); c.cross(a);
    const l = c.length() || 1;
    fn[f * 3] = c.x / l; fn[f * 3 + 1] = c.y / l; fn[f * 3 + 2] = c.z / l;
    for (let k = 0; k < 3; k++) { const h = key(f * 3 + k); let L = map.get(h); if (!L) map.set(h, (L = [])); L.push(f); }
  }
  const N = new Float32Array(n * 3);
  for (let f = 0; f < n / 3; f++) {
    for (let k = 0; k < 3; k++) {
      let x = 0, y = 0, z = 0;
      for (const o of map.get(key(f * 3 + k))) {
        const d = fn[f * 3] * fn[o * 3] + fn[f * 3 + 1] * fn[o * 3 + 1] + fn[f * 3 + 2] * fn[o * 3 + 2];
        if (d > dotMin) { x += fn[o * 3]; y += fn[o * 3 + 1]; z += fn[o * 3 + 2]; }
      }
      const l = Math.hypot(x, y, z) || 1;
      N[(f * 3 + k) * 3] = x / l; N[(f * 3 + k) * 3 + 1] = y / l; N[(f * 3 + k) * 3 + 2] = z / l;
    }
  }
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.computeBoundingBox();
  return g;
}

/** Polygonzug glätten (Chaikin, iter Durchgänge). closed = geschlossener Umriss. Punkte als Arrays beliebiger Länge. */
export function chaikin(pts, iter = 2, closed = true) {
  let p = pts;
  for (let it = 0; it < iter; it++) {
    const out = [], n = p.length, m = closed ? n : n - 1;
    if (!closed) out.push(p[0]);
    for (let i = 0; i < m; i++) {
      const A = p[i], B = p[(i + 1) % n];
      out.push(A.map((v, k) => v * 0.75 + B[k] * 0.25), A.map((v, k) => v * 0.25 + B[k] * 0.75));
    }
    if (!closed) out.push(p[n - 1]);
    p = out;
  }
  return p;
}

const _rbCache = new Map();
/**
 * Abgerundeter Quader (Superellipsoid) wie b.box: Boden auf y = 0, Maße w × h × d.
 * e1 = Rundung im Höhenschnitt (0,2 kantig … 1 kugelig), e2 = Rundung im Grundriss.
 */
export function rbox(b, w, h, d, color, opts, e1 = 0.3, e2 = 0.3, seg = 12) {
  const key = `${e1}:${e2}:${seg}`;
  let g = _rbCache.get(key);
  if (!g) {
    g = new THREE.SphereGeometry(1, seg, Math.max(4, Math.round(seg * 0.6)));
    const P = g.attributes.position;
    const sp = (v, e) => Math.sign(v) * Math.abs(v) ** e;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const r = Math.hypot(x, z), cy = sp(y, e1), cr = sp(r, e1);
      const th = Math.atan2(x, z), sx = sp(Math.sin(th), e2), sz = sp(Math.cos(th), e2);
      P.setXYZ(i, cr * (r > 1e-6 ? sx : 0) * 0.5, cy * 0.5 + 0.5, cr * (r > 1e-6 ? sz : 0) * 0.5);
    }
    g = creased(g, 70);
    _rbCache.set(key, g);
  }
  return b._add(g, color, opts, w, h, d);
}

/** Glattes Rohr entlang einer Kurve durch pts ([x,y,z]); closed = Ring. */
export function tubeAlong(b, pts, r, color, { seg = 40, radial = 6, closed = false, opts } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed, 'centripetal');
  const g = new THREE.TubeGeometry(curve, seg, r, radial, closed);
  b.geo(g, color, opts);
  g.dispose();
  return curve;
}

/**
 * Seitlicher Umriss (z, y) mit abgerundeten Kanten, Breite w entlang x (mittig bei x).
 * Der Umriss bleibt die äußere Silhouette, die Stirnflächen sind um bevel eingerückt.
 */
export function roundSide(b, zy, w, color, { bevel = 0.06, segs = 2, x = 0, opts } = {}) {
  const shape = new THREE.Shape(zy.map(([z, y]) => new THREE.Vector2(-z, y)));
  const depth = Math.max(0.01, w - 2 * bevel);
  const g0 = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: segs, curveSegments: 4 });
  g0.translate(0, 0, -depth / 2);
  const g = creased(g0, 38);
  g0.dispose();
  b.push(); b.move(x, 0, 0); b.rotY(PI / 2); b.geo(g, color, opts); b.pop();
  g.dispose();
  return b;
}

/** Eigenes (dimmbares) Leuchtmaterial für die glow-Kinder einer Builder-Gruppe. Wird mit disposeTree freigegeben. */
export function ownGlow(group) {
  const mesh = group.getObjectByName('glow');
  if (!mesh) return null;
  const mat = MAT.glow.clone();
  mat.userData = {};
  mesh.material = mat;
  return mat;
}

// ───────────────────────────── Rig ─────────────────────────────
function newBuf() { return { pos: [], nrm: [], col: [], idx: [], si: [], n: 0 }; }

export class Rig {
  constructor() { this.defs = []; this.lit = newBuf(); this.glow = newBuf(); }
  /** Knochen in Ruhelage (Rig-Koordinaten). parent = Index oder -1. rotY = Drehung der Ruhelage um y. Rückgabe: Index. */
  bone(p, parent = -1, rotY = 0, name = '') {
    const m = new THREE.Matrix4().makeRotationY(rotY);
    m.setPosition(p[0], p[1], p[2]);
    this.defs.push({ parent, m, name });
    return this.defs.length - 1;
  }
  /** Teile für Knochen k bauen (fn bekommt einen Builder, Koordinaten = Rig-Koordinaten). split(x, y, z) → Knochen je Ecke (für Dehnteile). */
  part(k, fn, split = null) {
    const b = new Builder();
    fn(b);
    const g = b.build();
    for (const mesh of g.children) {
      const buf = mesh.name === 'glow' ? this.glow : this.lit;
      const geo = mesh.geometry;
      const P = geo.attributes.position.array, N = geo.attributes.normal.array, C = geo.attributes.color.array, I = geo.index.array;
      const base = buf.n, cnt = P.length / 3;
      for (let i = 0; i < cnt; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
        buf.pos.push(x, y, z); buf.nrm.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); buf.col.push(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]);
        buf.si.push(split ? split(x, y, z) : k);
      }
      for (let j = 0; j < I.length; j++) buf.idx.push(base + I[j]);
      buf.n += cnt;
      geo.dispose();
    }
    return this;
  }
  get tris() { return (this.lit.idx.length + this.glow.idx.length) / 3; }
  /** Rohdaten einfrieren (lassen sich für beliebig viele Exemplare wiederverwenden). */
  bake() {
    const pack = (b) => {
      if (!b.n) return null;
      const si = new Uint16Array(b.n * 4), sw = new Float32Array(b.n * 4);
      for (let i = 0; i < b.n; i++) { si[i * 4] = b.si[i]; sw[i * 4] = 1; }
      return { pos: new Float32Array(b.pos), nrm: new Float32Array(b.nrm), col: new Float32Array(b.col), idx: b.n > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx), si, sw };
    };
    return { defs: this.defs.map((d) => ({ parent: d.parent, m: d.m.clone(), name: d.name })), lit: pack(this.lit), glow: pack(this.glow), tris: this.tris };
  }
}

/** Exemplar aus gebackenen Rig-Daten: { group, bones, skeleton, lit, glow, tris }. */
export function makeRig(baked, { litMat = MAT.lit, glowMat = MAT.glow, name = 'rig' } = {}) {
  const group = new THREE.Group();
  group.name = name;
  const bones = [], inv = [];
  for (const d of baked.defs) {
    const bone = new THREE.Bone();
    bone.name = d.name;
    if (d.parent >= 0) _m.copy(baked.defs[d.parent].m).invert().multiply(d.m); else _m.copy(d.m);
    _m.decompose(bone.position, bone.quaternion, bone.scale);
    bone.userData.p = bone.position.clone();
    bone.userData.q = bone.quaternion.clone();
    (d.parent >= 0 ? bones[d.parent] : group).add(bone);
    bones.push(bone);
    inv.push(d.m.clone().invert());
  }
  const skeleton = new THREE.Skeleton(bones, inv);
  const mk = (data, mat, nm) => {
    if (!data) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(data.nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(data.col, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(data.si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(data.sw, 4));
    g.setIndex(new THREE.BufferAttribute(data.idx, 1));
    g.computeBoundingSphere();
    const m = new THREE.SkinnedMesh(g, mat);
    m.name = nm;
    m.frustumCulled = false;
    group.add(m);
    m.bind(skeleton, new THREE.Matrix4());
    return m;
  };
  const lit = mk(baked.lit, litMat, 'lit'), glow = mk(baked.glow, glowMat, 'glow');
  const any = lit || glow;
  if (any) any.geometry.addEventListener('dispose', () => skeleton.dispose());
  return { group, bones, skeleton, lit, glow, tris: baked.tris };
}

/** Knochen relativ zur Ruhelage drehen (Bogenmaß) und verschieben (m, im Elternsystem). */
export function poseBone(b, rx = 0, ry = 0, rz = 0, dx = 0, dy = 0, dz = 0, order = 'XYZ') {
  if (typeof dx === 'string') { order = dx; dx = 0; } // Kurzform poseBone(b, rx, ry, rz, 'YXZ')
  const r = b.userData;
  b.quaternion.copy(r.q).multiply(_bq.setFromEuler(_be.set(rx, ry, rz, order)));
  b.position.set(r.p.x + dx, r.p.y + dy, r.p.z + dz);
}
/** Knochen (samt Kindern) ein- und ausblenden über die Größe. */
export function scaleBone(b, s) { b.scale.setScalar(Math.max(1e-4, s)); }

/** Gebackene Rig-Daten je Sorte zwischenspeichern (bauen kostet ein paar Millisekunden, Exemplare fast nichts). */
const _bakes = new Map();
function baked(key, make) {
  let b = _bakes.get(key);
  if (!b) { b = make(); _bakes.set(key, b); }
  return b;
}

// ───────────────────────────── Rentier (und Geißbock) ─────────────────────────────
const DEER = { fur: 0x7a4a2a, furD: 0x4e2f1c, furL: 0x9c6a3e, pale: 0xefe2c8, snout: 0x8c6a50, horn: 0xeadbb5, hornD: 0x8a6a48, sock: 0xe9dcc4, belly: 0xcdb393 };
const GOAT = { fur: 0xe8e2d6, furD: 0xc9c0b0, furL: 0xf4efe6, pale: 0xfbf8f1, snout: 0xf0e2d0, horn: 0xc9a974, hornD: 0x9a7a4a, sock: 0xd8cfc0, belly: 0xf4efe6 };
const HOOF = 0x2a201a, NOSE = 0x2b1f1a, EYE = 0x120d0b, HARN = 0xc81e2a, HARND = 0x8e1420;
// Körper als Drehkörper entlang z (hinten → vorn): [Radius, Lage] – tonnenförmig, Brust tiefer als die Hüfte
const DEER_BODY = [[0, -0.99], [0.2, -0.95], [0.33, -0.82], [0.4, -0.58], [0.39, -0.25], [0.4, 0.1], [0.44, 0.42], [0.42, 0.68], [0.32, 0.9], [0.14, 1.0], [0, 1.02]];
const _hc = new THREE.Color(), _hc2 = new THREE.Color();
const mixHex = (a, b, t) => _hc.setHex(a).lerp(_hc2.setHex(b), t).getHex();

/**
 * Rentier in ein Rig bauen. Ursprung (x, y, z) = Hufe mittig, Blick nach +z, Größe s (Geweihspitzen bei 3,35 m · s).
 * o: { parent, lo (einfach), goat (Geißbock), lantern (Laterne am linken Geweih), harness: 'full' (Standard) | 'collar' | false }
 * Rückgabe: Knochenindizes { body, neck, head, tail, legs: [[oben, unten] × VL, VR, HL, HR] } und Punkte { bell, chest } (Rig-Koordinaten).
 */
export function buildDeer(rig, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0, s = o.s || 1, par = o.parent ?? -1, lo = !!o.lo, goat = !!o.goat;
  const harness = o.harness === undefined || o.harness === true ? 'full' : o.harness;
  const C = goat ? GOAT : DEER;
  const P = (a, b, c) => [x + a * s, y + b * s, z + c * s];
  const loc = (fn) => (b) => { b.push(); b.move(x, y, z); b.scale(s); fn(b); b.pop(); };
  const body = rig.bone(P(0, 1.2, 0), par, 0, 'deer');
  const neck = rig.bone(P(0, 1.45, 0.78), body, 0, 'neck');
  const head = rig.bone(P(0, 2.0, 1.2), neck, 0, 'head');
  const tail = rig.bone(P(0, 1.42, -1.02), body, 0, 'tail');
  // [x, z, Hüfthöhe, Kniehöhe, vorn]
  const LEGS = [[0.21, 0.6, 1.08, 0.56, true], [-0.21, 0.6, 1.08, 0.56, true], [0.22, -0.62, 1.12, 0.6, false], [-0.22, -0.62, 1.12, 0.6, false]];
  const legs = LEGS.map(([lx, lz, hy, ky]) => { const u = rig.bone(P(lx, hy, lz), body); return [u, rig.bone(P(lx, ky, lz), u)]; });

  const q = (hi, low) => (lo ? low : hi);
  const GOLD = PAL.goldBright;
  rig.part(body, loc((b) => {
    // Rumpf: Tonne, dazu Widerrist, Schultern, kräftige Keulen und ein heller Bauch
    b.lathe(DEER_BODY, q(10, 6), C.fur, { at: [0, 1.2, -0.05], rot: [PI / 2, 0, 0], scale: [0.86, 1, 1.05] });
    b.sphere(1, C.fur, { at: [0, 1.46, 0.42], scale: [0.29, 0.22, 0.44], seg: q(6, 5), segH: q(4, 3) });
    for (const sx of [-1, 1]) {
      b.sphere(1, C.fur, { at: [0.17 * sx, 1.2, -0.6], scale: [0.2, 0.32, 0.34], seg: q(6, 5), segH: q(4, 3) });
      if (!lo) b.sphere(1, C.furL, { at: [0.19 * sx, 1.13, 0.55], scale: [0.17, 0.3, 0.25], seg: 5, segH: 3 });
    }
    if (!lo) {
      b.sphere(1, C.belly, { at: [0, 0.9, 0.05], scale: [0.27, 0.12, 0.56], seg: 6, segH: 4 });
      b.sphere(1, C.pale, { at: [0, 1.3, -0.96], scale: [0.25, 0.27, 0.09], seg: 6, segH: 3 }); // heller Spiegel hinten
    }
    if (harness === 'full') {
      // Bauchgurt mit Goldschnalle, Rückenpolster mit Goldkante, Ringe für die Strangen
      b.torus(0.455, q(0.045, 0.05), HARN, { at: [0, 1.2, 0.3], rot: [PI / 2, 0, 0], scale: [0.9, 1, 1.08], seg: q(12, 7), segT: 3 });
      if (!lo) {
        rbox(b, 0.64, 0.1, 0.52, HARN, { at: [0, 1.58, 0.3] }, 0.5, 0.3, 6);
        b.box(0.7, 0.04, 0.58, GOLD, { at: [0, 1.56, 0.3] });
        
        for (const sx of [-1, 1]) {
          b.box(0.03, 0.12, 0.1, GOLD, { at: [0.39 * sx, 1.18, 0.3] });
          
        }
      }
    }
  }));
  rig.part(neck, loc((b) => {
    taper(b, [0, 1.24, 0.6], [0, 1.98, 1.13], 0.3, 0.19, q(9, 6), C.fur);
    // heller, zotteliger Brustbehang
    const ruff = mixHex(C.pale, C.furL, 0.3);
    b.sphere(1, ruff, { at: [0, 1.45, 0.94], scale: [0.2, 0.32, 0.2], seg: q(7, 5), segH: q(5, 3) });
    const n = lo ? 1 : 3;
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? 0 : i / (n - 1) - 0.5;
      b.cone(lo ? 0.08 : 0.06, lo ? 0.24 : 0.28, lo ? 4 : 5, ruff, { at: [u * 0.24, 1.25 - Math.abs(u) * 0.08, 0.98 + 0.04 * (0.5 - Math.abs(u))], rot: [PI + 0.3, 0, u * 0.5] });
    }
    if (harness) {
      // Halsband mit Glöckchen, vorn die große Schelle
      b.torus(0.27, q(0.045, 0.055), HARN, { at: [0, 1.6, 0.93], rot: [0.6, 0, 0], seg: q(10, 6), segT: 3 });
      const bells = lo ? [] : [-1.2, -0.6, 0.6, 1.2];
      for (const a0 of bells) {
        const a = PI / 2 + a0, rx = 0.3 * Math.cos(a), rz = 0.3 * Math.sin(a);
        b.sphere(0.045, GOLD, { at: [rx, 1.6 - rz * Math.sin(0.6) - 0.05, 0.93 + rz * Math.cos(0.6)], seg: 5, segH: 3 });
      }
      b.sphere(0.105, GOLD, { at: [0, 1.34, 1.16], seg: q(7, 5), segH: q(5, 3) });
      
    }
  }));
  rig.part(head, loc((b) => {
    // Schädel, langes Maul mit dunkler Nase, Kinn, Augen mit Glanzpunkt, Ohren
    b.sphere(1, C.fur, { at: [0, 2.1, 1.27], scale: [0.215, 0.21, 0.26], seg: q(8, 6), segH: q(5, 4) });
    taper(b, [0, 2.07, 1.38], [0, 1.96, 1.73], 0.15, 0.105, q(8, 5), C.snout);
    b.sphere(1, C.snout, { at: [0, 1.955, 1.74], scale: [0.11, 0.1, 0.1], seg: q(6, 5), segH: q(4, 3) });
    b.sphere(1, NOSE, { at: [0, 1.985, 1.82], scale: [0.075, 0.05, 0.05], seg: q(6, 4), segH: 3 });
    if (!lo) {
      b.sphere(1, C.pale, { at: [0, 1.9, 1.6], scale: [0.085, 0.055, 0.11], seg: 5, segH: 3 });
      b.box(0.13, 0.012, 0.03, EYE, { at: [0, 1.905, 1.765] });
    }
    for (const sx of [-1, 1]) {
      b.sphere(0.056, EYE, { at: [0.155 * sx, 2.15, 1.42], seg: q(5, 4), segH: 3 });
      if (!lo) {
        b.sphere(0.018, PAL.white, { at: [0.17 * sx, 2.17, 1.465], seg: 3, segH: 2, glow: 1.5 });
        b.sphere(1, C.furD, { at: [0.15 * sx, 2.2, 1.4], scale: [0.07, 0.025, 0.06], rot: [0, 0, -0.25 * sx], seg: 5, segH: 3 });
      }
      b.sphere(1, C.fur, { at: [0.22 * sx, 2.2, 1.14], scale: [0.05, 0.14, 0.085], rot: [0.35, 0, -1.15 * sx], seg: q(5, 4), segH: 3 });
      if (goat) {
        const H = [[0.08, 2.22, 1.2], [0.18, 2.46, 1.06], [0.33, 2.5, 0.86], [0.4, 2.28, 0.8]];
        for (let i = 0; i < 3; i++) taper(b, [H[i][0] * sx, H[i][1], H[i][2]], [H[i + 1][0] * sx, H[i + 1][1], H[i + 1][2]], 0.07 - i * 0.015, 0.055 - i * 0.017, 6, C.horn);
      } else {
        // verzweigtes Geweih: Hauptstange nach hinten oben, Augsprosse nach vorn, Sprossen nach vorn oben
        const dark = C.hornD, pale = C.horn, col = (t) => mixHex(dark, pale, t);
        const X = (p) => [p[0] * sx, p[1], p[2]];
        const seg = (a, c, r0, r1, t0, t1) => taper(b, X(a), X(c), r0, r1, q(5, 4), [col(t0), col(t1)]);
        const A = [0.09, 2.27, 1.2], B = [0.27, 2.62, 1.05], Cc = [0.44, 2.96, 0.86], D = [0.5, 3.33, 0.7];
        seg(A, B, 0.055, 0.045, 0, 0.35); seg(B, Cc, 0.045, 0.037, 0.35, 0.7); seg(Cc, D, 0.037, 0.016, 0.7, 1);
        seg(B, [0.33, 2.95, 1.36], 0.032, 0.013, 0.4, 1);
        seg(Cc, [0.62, 3.26, 1.05], 0.028, 0.011, 0.75, 1);
        if (!lo) {
          seg([0.12, 2.36, 1.18], [0.17, 2.52, 1.42], 0.03, 0.02, 0.2, 0.7);
          seg([0.17, 2.52, 1.42], [0.13, 2.5, 1.56], 0.02, 0.009, 0.7, 1);
          seg(Cc, [0.77, 3.06, 0.78], 0.026, 0.01, 0.75, 1);
          seg([0.49, 3.18, 0.76], [0.38, 3.38, 0.6], 0.02, 0.008, 0.85, 1);
          b.sphere(0.046, col(0.35), { at: X(B), seg: 5, segH: 3 });
          b.sphere(0.038, col(0.7), { at: X(Cc), seg: 5, segH: 3 });
        }
      }
    }
    if (goat) b.cone(0.08, 0.32, 5, C.pale, { at: [0, 1.95, 1.58], rot: [PI, 0, 0] }); // Ziegenbart
    if (harness === 'full' && !lo) {
      // Zaumzeug: Nasenriemen, goldene Rosetten, roter Bommel zwischen dem Geweih
      b.torus(0.135, 0.02, HARN, { at: [0, 2.02, 1.53], rot: [1.865, 0, 0], seg: 9, segT: 3 });
      for (const sx of [-1, 1]) b.sphere(0.035, GOLD, { at: [0.175 * sx, 2.04, 1.44], seg: 5, segH: 3 });
      b.sphere(0.075, PAL.redBright, { at: [0, 2.33, 1.13], seg: 5, segH: 3 });
    }
    if (o.lantern) {
      // kleine Laterne am linken Geweih (statt einer Leuchtnase)
      b.rod([0.44, 2.96, 0.86], [0.52, 2.66, 0.92], 0.012, 4, PAL.steelDark);
      b.cone(0.11, 0.11, 6, GOLD, { at: [0.52, 2.56, 0.92] });
      b.cyl(0.065, 0.065, 0.2, 6, PAL.warm, { at: [0.52, 2.36, 0.92], glow: 2.0 });
      b.cyl(0.09, 0.09, 0.04, 6, PAL.goldDark, { at: [0.52, 2.32, 0.92] });
    }
  }));
  rig.part(tail, loc((b) => {
    if (lo) b.cone(0.09, 0.26, 4, C.pale, { at: [0, 1.4, -1.0], rot: [-0.9, 0, 0] });
    else b.sphere(1, C.pale, { at: [0, 1.36, -1.05], scale: [0.085, 0.13, 0.07], rot: [-0.5, 0, 0], seg: 6, segH: 4 });
  }));
  LEGS.forEach(([lx, lz, hy, ky, front], k) => {
    const sg = lo ? 5 : 6, kz = front ? lz + 0.02 : lz - 0.07;
    rig.part(legs[k][0], loc((b) => {
      // Oberschenkel (hinten kräftiger), Knie bzw. Sprunggelenk
      taper(b, [lx, hy + 0.08, lz + (front ? 0 : -0.02)], [lx, ky, kz], front ? 0.12 : 0.16, front ? 0.07 : 0.075, sg, C.fur);
      b.sphere(front ? 0.07 : 0.075, C.furD, { at: [lx, ky, kz], seg: lo ? 4 : 5, segH: 3 });
    }));
    rig.part(legs[k][1], loc((b) => {
      // Röhrbein mit hellen Socken, Fesselgelenk, gespaltener Huf
      taper(b, [lx, ky, kz], [lx, 0.16, lz + 0.02], 0.062, 0.05, sg, [C.furD, C.sock]);
      if (lo) b.cyl(0.07, 0.085, 0.16, 5, HOOF, { at: [lx, 0, lz + 0.03] });
      else {
        b.sphere(0.058, C.sock, { at: [lx, 0.16, lz + 0.02], seg: 5, segH: 3 });
        taper(b, [lx, 0.16, lz + 0.02], [lx, 0.07, lz + 0.06], 0.05, 0.056, 5, C.sock);
        for (const hx of [-1, 1]) b.sphere(1, HOOF, { at: [lx + hx * 0.034, 0.045, lz + 0.08], scale: [0.04, 0.055, 0.085], seg: 5, segH: 3 });
      }
    }));
  });
  return { body, neck, head, tail, legs, bell: P(0, 1.34, 1.16), chest: P(0, 1.3, 1.02) };
}

/** Bone-Objekte zu den Indizes aus buildDeer. */
export function deerBones(bones, d) {
  return { body: bones[d.body], neck: bones[d.neck], head: bones[d.head], tail: bones[d.tail], legs: d.legs.map(([u, l]) => [bones[u], bones[l]]), ph: 0, cyc: 0, scrape: 0, toss: 0, nod: 0 };
}

const LEG_OFF = [0, 0.11, 0.53, 0.63];
/**
 * Rentier animieren. D = deerBones(...), gallop 0..1, speed in m/s (nur Tempo).
 * D.ph = eigene Phase, D.nod 0..1 (nicken), D.toss 0..1 (Kopf schütteln), lift = Anheben des ganzen Tiers in m.
 */
export function animDeer(D, dt, t, gallop, speed, lift = 0) {
  const g = Math.max(0, Math.min(1, gallop));
  D.cyc += dt * (1.35 + Math.min(speed, 60) * 0.034) * (0.25 + 0.75 * Math.min(1, g * 3));
  const c0 = (D.cyc + D.ph) * PI * 2;
  // ab und zu scharren, wenn das Tier steht
  const sc = (t * 0.21 + D.ph * 3.7) % 1, scrape = g < 0.25 && sc < 0.16 ? Math.sin((sc / 0.16) * PI) * (1 - g * 4) : 0;
  // Knie: Halbwelle im Quadrat – das Beugen setzt weich ein und läuft weich aus (die reine Halbwelle schnappte in jedem Schritt)
  for (let k = 0; k < 4; k++) {
    const ph = c0 + LEG_OFF[k] * PI * 2, sw = Math.sin(ph), cw = Math.cos(ph);
    const [u, l] = D.legs[k];
    if (k < 2) {
      let up = (-0.4 - 0.6 * sw) * g, lo = (0.12 + Math.max(0, cw) ** 2 * 1.55) * g;
      if (k === 0 && scrape > 0) { up += -0.45 * scrape + 0.25 * Math.sin(sc * 40) * scrape; lo += 1.3 * scrape; }
      poseBone(u, up, 0, 0); poseBone(l, lo, 0, 0);
    } else {
      poseBone(u, (0.42 + 0.58 * sw) * g, 0, 0); poseBone(l, -(0.1 + Math.max(0, -cw) ** 2 * 1.15) * g, 0, 0);
    }
  }
  const breathe = 0.012 * Math.sin(t * 2.1 + D.ph * 5);
  poseBone(D.body, 0.05 * g * Math.sin(c0 + 0.6), 0, 0, 0, lift + 0.08 * g * Math.sin(c0 * 2) + breathe, 0);
  const look = (1 - g) * 0.35 * Math.sin(t * 0.37 + D.ph * 9) * Math.sin(t * 0.21 + D.ph);
  const tossW = D.toss > 0 ? Math.sin(t * 26) * D.toss : 0;
  poseBone(D.neck, -0.12 * g * Math.sin(c0 + 1.3) + D.nod * 0.5 - D.toss * 0.3 + (1 - g) * 0.06 * Math.sin(t * 0.9 + D.ph), look * 0.5, 0);
  poseBone(D.head, 0.12 * g * Math.sin(c0 + 2.2) - D.nod * 0.15 + 0.05 * Math.sin(t * 1.3 + D.ph), look * 0.6, tossW * 0.35, 'YXZ');
  poseBone(D.tail, 0.25 * Math.sin(t * (3 + g * 6) + D.ph * 4), 0.35 * Math.sin(t * 2.3 + D.ph) * (1 - g), 0);
}

// ───────────────────────────── Hans Muff ─────────────────────────────
const MUFF = { coat: 0x6e4b2f, coatD: 0x47301c, coatL: 0xa27d55, face: 0xd09470, nose: 0xd95b45, beard: 0x4a3d33, rope: 0xb58e52, boot: 0x241a12, mitt: 0x2e2117 };

/**
 * Hans Muff in ein Rig bauen. Ursprung (x, y, z) = Füße, Blick nach +z (rotY dreht die Ruhelage), Größe s (Standard 0,85 → 2,2 m bis zur Kapuzenspitze).
 * Rückgabe: Knochen { root, body, head, hood, armL, armR, legL, legR, gift, stars }.
 */
export function buildMuff(rig, o = {}) {
  const x = o.x || 0, y = o.y || 0, z = o.z || 0, s = o.s || 0.85, par = o.parent ?? -1, ry = o.rotY || 0;
  const cs = Math.cos(ry), sn = Math.sin(ry);
  const P = (a, b, c) => [x + (a * cs + c * sn) * s, y + b * s, z + (-a * sn + c * cs) * s];
  const loc = (fn) => (b) => { b.push(); b.move(x, y, z); b.rotY(ry); b.scale(s); fn(b); b.pop(); };
  const root = rig.bone(P(0, 0, 0), par, ry, 'muff');
  const body = rig.bone(P(0, 0.95, 0), root, ry);
  const head = rig.bone(P(0, 1.66, 0.02), body, ry);
  const hood = rig.bone(P(0, 2.1, -0.2), head, ry);
  const armL = rig.bone(P(0.44, 1.52, 0), body, ry);
  const armR = rig.bone(P(-0.44, 1.52, 0), body, ry);
  const legL = rig.bone(P(0.17, 0.42, 0), root, ry);
  const legR = rig.bone(P(-0.17, 0.42, 0), root, ry);
  const gift = rig.bone(P(0.46, 0.95, 0.4), root, ry);
  const stars = rig.bone(P(0, 2.5, 0), head, ry);

  rig.part(body, loc((b) => {
    b.cyl(0.38, 0.62, 1.12, 8, [MUFF.coatD, MUFF.coat], { at: [0, 0.34, 0] });
    // zotteliger Saum, Schultern und Brustfell
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * PI * 2 + 0.2;
      b.cone(0.14, 0.3, 4, i % 2 ? MUFF.coatD : MUFF.coatL, { at: [Math.sin(a) * 0.57, 0.44, Math.cos(a) * 0.57], rot: [PI, a, 0] });
    }
    b.sphere(1, MUFF.coat, { at: [0, 1.42, 0], scale: [0.47, 0.3, 0.39], seg: 8, segH: 5 });
    for (const sx of [-1, 1]) {
      b.cone(0.13, 0.28, 4, MUFF.coatL, { at: [0.38 * sx, 1.55, -0.04], rot: [0, 0, -1.0 * sx] });
      b.cone(0.11, 0.3, 4, MUFF.coatL, { at: [0.2 * sx, 1.28, 0.36], rot: [PI - 0.5, 0, 0.3 * sx] });
    }
    b.torus(0.49, 0.05, MUFF.rope, { at: [0, 0.95, 0], seg: 8, segT: 3 });
    b.box(0.12, 0.3, 0.06, MUFF.rope, { at: [0.16, 0.64, 0.48], rot: [0.1, 0, 0.15] });
  }));
  rig.part(head, loc((b) => {
    b.sphere(0.24, MUFF.face, { at: [0, 1.87, 0.1], seg: 8, segH: 6 });
    b.sphere(1, MUFF.nose, { at: [0, 1.84, 0.37], scale: [0.12, 0.105, 0.15], seg: 6, segH: 4 }); // große Knollennase
    b.cyl(0.24, 0, 0.5, 7, MUFF.beard, { at: [0, 1.3, 0.2] });
    for (const sx of [-1, 1]) {
      b.sphere(0.045, EYE, { at: [0.1 * sx, 1.96, 0.3], seg: 5, segH: 3 });
      b.sphere(0.015, PAL.white, { at: [0.112 * sx, 1.975, 0.34], seg: 3, segH: 2, glow: 1.4 });
      b.box(0.15, 0.05, 0.05, MUFF.coatD, { at: [0.1 * sx, 2.02, 0.3], rot: [0, 0, 0.4 * sx] }); // grimmige Brauen
    }
    // Kapuze: Rand um das Gesicht und hinterer Teil
    b.torus(0.28, 0.075, MUFF.coatL, { at: [0, 1.88, 0.16], rot: [PI / 2 - 0.12, 0, 0], seg: 8, segT: 3 });
    b.cyl(0.25, 0.4, 0.52, 8, MUFF.coat, { at: [0, 1.6, -0.12], rot: [-0.25, 0, 0] });
  }));
  rig.part(hood, loc((b) => b.cone(0.25, 0.62, 8, MUFF.coat, { at: [0, 2.07, -0.25], rot: [-0.45, 0, 0] })));
  for (const [k, sx] of [[armL, 1], [armR, -1]]) {
    rig.part(k, loc((b) => {
      b.cyl(0.14, 0.12, 0.62, 6, MUFF.coat, { at: [0.47 * sx, 0.9, 0], rot: [0, 0, 0.1 * sx] });
      b.cyl(0.13, 0.13, 0.1, 6, MUFF.coatL, { at: [0.5 * sx, 0.9, 0] });
      b.sphere(0.12, MUFF.mitt, { at: [0.51 * sx, 0.84, 0.02], seg: 5, segH: 4 });
    }));
  }
  for (const [k, sx] of [[legL, 1], [legR, -1]]) {
    rig.part(k, loc((b) => {
      b.cyl(0.1, 0.11, 0.38, 5, MUFF.coatD, { at: [0.17 * sx, 0.08, 0] });
      b.box(0.24, 0.16, 0.4, MUFF.boot, { at: [0.17 * sx, 0, 0.07] });
    }));
  }
  rig.part(gift, loc((b) => {
    b.box(0.42, 0.42, 0.42, PAL.redBright, { at: [0.46, 0.74, 0.4] });
    b.box(0.44, 0.44, 0.08, PAL.goldBright, { at: [0.46, 0.73, 0.4], glow: 1.15 });
    b.box(0.08, 0.44, 0.44, PAL.goldBright, { at: [0.46, 0.73, 0.4], glow: 1.15 });
    b.pyramid(0.18, 0.14, 0.08, PAL.goldBright, { at: [0.46, 1.16, 0.4], rot: [0, 0, 0.9], glow: 1.15 });
    b.pyramid(0.18, 0.14, 0.08, PAL.goldBright, { at: [0.46, 1.16, 0.4], rot: [0, 0, -0.9], glow: 1.15 });
  }));
  rig.part(stars, loc((b) => {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2;
      const at = [Math.cos(a) * 0.45, 2.5, Math.sin(a) * 0.45];
      b.pyramid(0.16, 0.13, 0.06, PAL.goldBright, { at, glow: 1.6, rot: [0, -a, 0] });
      b.pyramid(0.16, 0.13, 0.06, PAL.goldBright, { at, glow: 1.6, rot: [0, -a, PI] });
    }
  }));
  return { root, body, head, hood, armL, armR, legL, legR, gift, stars };
}

/**
 * Hans Muff animieren. M = Bone-Objekte (siehe buildMuff), st = { hit 0..1, wave 0..1, hang 0..1 }, d = innerer Zustand.
 * hang: hängt an der erhobenen linken Hand (Anhalter am Schlitten).
 */
export function animMuff(M, d, dt, t, st) {
  const hit = st.hit || 0, hang = st.hang || 0;
  // Geschenk: fällt beim Treffer, ist wieder da, wenn der Treffer abgeklungen ist
  if (hit > 0.6 && d.giftT < 0) d.giftT = 0;
  if (d.giftT >= 0) { d.giftT += dt; if (hit < 0.02 && d.giftT > 0.8) d.giftT = -1; }
  const gt = d.giftT, fall = gt >= 0 ? Math.min(0.81, 4.5 * gt * gt) : 0;
  poseBone(M.gift, gt >= 0 ? Math.min(gt, 0.4) * 5 : 0, 0, gt >= 0 ? -Math.min(gt, 0.4) * 3 : 0, gt >= 0 ? 0.1 * Math.min(gt * 3, 1) : 0, -fall, 0);
  const ph = d.ph || 0;
  const zap = (1 - hit) * (1 - hang);
  const bob = 0.05 * Math.abs(Math.sin(t * 6.5 + ph)) * zap;
  const tork = hit * 0.32 * Math.sin(t * 7 + ph);
  poseBone(M.body, 0.06 * Math.sin(t * 3 + ph) * zap + hit * 0.12, 0.12 * Math.sin(t * 1.7 + ph) * zap, tork + 0.07 * Math.sin(t * 3.3 + ph) * zap, 0, bob - 0.05 * hit, 0);
  poseBone(M.head, -0.1 * hang + 0.15 * Math.sin(t * 2.2 + ph) * zap + hit * 0.25 * Math.sin(t * 9), 0.3 * Math.sin(t * 1.1 + ph) * zap, hit * 0.3 * Math.sin(t * 6 + 1), 'YXZ');
  poseBone(M.hood, 0.12 * Math.sin(t * 5 + ph) + hit * 0.3 * Math.sin(t * 11), 0, 0.15 * Math.sin(t * 4.2 + ph));
  // rechter Arm: fuchtelt mit der Faust; linker Arm: hält das Geschenk (oder hält sich fest)
  poseBone(M.armR, -(1.9 + 0.5 * Math.sin(t * 9 + ph)) * zap * (st.wave ?? 1) - hit * 2.2 - hang * (1.2 + 0.4 * Math.sin(t * 6)), 0, -0.2 - hit * 0.5);
  poseBone(M.armL, -hang * PI + (1 - hang) * (-0.4 * (1 - hit) - hit * 1.6 * (0.6 + 0.4 * Math.sin(t * 8)) + 0.08 * Math.sin(t * 3 + ph)), 0, hang * 0.15 + hit * 0.4);
  const kick = hang + hit;
  poseBone(M.legL, (0.5 * Math.sin(t * 11 + ph)) * kick, 0, 0.1 * kick);
  poseBone(M.legR, (0.5 * Math.sin(t * 11 + ph + PI)) * kick, 0, -0.1 * kick);
  scaleBone(M.stars, hit > 0.05 ? Math.min(1, hit * 2.5) : 0);
  if (hit > 0.05) poseBone(M.stars, 0, t * 5, 0);
}

// ───────────────────────────── Heinzelmännchen ─────────────────────────────
/** Heinzelmännchen (0,7 m) in einen Builder zeichnen: Ursprung an den Füßen, Blick nach +z. */
export function heinzelParts(b) {
  b.push().scale(0.85);
  b.box(0.11, 0.08, 0.16, PAL.woodDark, { at: [0.06, 0, 0.03] }).box(0.11, 0.08, 0.16, PAL.woodDark, { at: [-0.06, 0, 0.03] });
  b.cyl(0.11, 0.16, 0.26, 6, 0x2f6a4a, { at: [0, 0.06, 0] });
  b.cyl(0.165, 0.165, 0.04, 6, PAL.woodDark, { at: [0, 0.12, 0] });
  b.sphere(0.11, PAL.skin[1], { at: [0, 0.4, 0.01], seg: 6, segH: 5 });
  b.sphere(0.042, 0xd9826a, { at: [0, 0.39, 0.11], seg: 5, segH: 3 });
  b.cyl(0.1, 0, 0.2, 5, PAL.white, { at: [0, 0.2, 0.06] });
  for (const sx of [-1, 1]) b.sphere(0.018, EYE, { at: [0.045 * sx, 0.43, 0.095], seg: 4, segH: 2 });
  b.cone(0.13, 0.36, 6, PAL.redBright, { at: [0, 0.46, -0.01], rot: [-0.25, 0, 0] });
  b.sphere(0.035, PAL.white, { at: [0, 0.79, -0.1], seg: 4, segH: 3 });
  b.pop();
}

// ───────────────────────────── Requisiten ─────────────────────────────
const GIFT_COLORS = [PAL.redBright, 0x2f7de0, 0x34c26b, 0xb26bff, 0xf06ab0, 0x23c5c5, 0xff7a45];
const simple = (name, fn) => (...args) => { const b = new Builder(); fn(b, ...args); return b.build(name); };

function makeRing() {
  const b = new Builder();
  b.torus(7, 0.4, PAL.goldBright, { glow: 1.7, rot: [PI / 2, 0, 0], seg: 28, segT: 5 });
  // kleine Sterne als Zacken auf dem Ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2 + PI / 8;
    b.pyramid(0.5, 0.7, 0.18, PAL.warmWhite, { at: [Math.cos(a) * 7.35, Math.sin(a) * 7.35, 0], rot: [0, 0, a - PI / 2], glow: 2.0 });
  }
  const group = b.build('ring');
  const mesh = group.getObjectByName('glow');
  const mat = ownGlow(group);
  const pts = [];
  for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2 + PI / 8; pts.push({ x: Math.cos(a) * 7.7, y: Math.sin(a) * 7.7, z: 0, size: 1.2, twinkle: 0.8, speed: 5 }); }
  const sparks = lightPoints(pts, { color: PAL.warmWhite, dimmable: true });
  group.add(sparks);
  let state = 'idle', t0 = performance.now();
  // Helligkeit nach Zustand, ohne eigenes update(): wird beim Zeichnen nachgeführt
  mesh.onBeforeRender = () => {
    const k = (performance.now() - t0) / 1000;
    if (state === 'idle') { mat.color.setScalar(0.9 + 0.12 * Math.sin(k * 5)); sparks.userData.level.value = 1; }
    else if (state === 'hit') {
      const f = Math.exp(-k * 4);
      mat.color.setRGB(0.7 + 2.6 * f, 0.7 + 2.4 * f, 0.6 + 2.6 * f);
      sparks.userData.level.value = 0.4 + 2 * f;
    } else { mat.color.setRGB(0.6, 0.12, 0.1); sparks.userData.level.value = 0.15; }
  };
  return {
    group, r: 7,
    setState(s) { if (s !== state) { state = s; t0 = performance.now(); } },
  };
}

function makeHerrnhuter() {
  const b = new Builder();
  const PAPER = 0xfff1c4, TIP = 0xffd36b;
  b.sphere(0.42, PAPER, { seg: 8, segH: 6, glow: 1.3 });
  const dirs = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) dirs.push(new THREE.Vector3(x, y, z).normalize());
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const d of dirs) {
    if (d.y > 0.99) continue; // oben hängt der Stern: 25 Zacken
    const len = d.x && d.y && d.z ? 0.62 : d.x * d.y || d.y * d.z || d.x * d.z ? 0.72 : 0.8;
    q.setFromUnitVectors(up, d);
    e.setFromQuaternion(q);
    b.pyramid(0.3, len, 0.3, [PAPER, TIP], { at: [d.x * 0.3, d.y * 0.3, d.z * 0.3], rot: [e.x, e.y, e.z], glow: 1.35 });
  }
  b.cyl(0.04, 0.04, 0.45, 5, PAL.goldDark, { at: [0, 0.35, 0] });
  const group = b.build('herrnhuter');
  const mat = ownGlow(group);
  const halo = lightPoints([{ x: 0, y: 0, z: 0, size: 2.8, twinkle: 0.1 }], { color: PAL.warm, dimmable: true, intensity: 0.6 });
  group.add(halo);
  const api = {
    group,
    setLit(k) {
      k = Math.max(0, Math.min(1.5, k));
      mat.color.setRGB(0.16 + 0.84 * k, 0.15 + 0.85 * k, 0.13 + 0.87 * k);
      halo.userData.level.value = k * k;
    },
  };
  api.setLit(1);
  return api;
}

function makeParakeet() {
  const bk = baked('sittich', () => {
    const rig = new Rig();
    const body = rig.bone([0, 0, 0], -1, 0, 'sittich');
    const head = rig.bone([0, 0.08, 0.26], body);
    const wl = rig.bone([0.08, 0.06, 0.05], body);
    const wr = rig.bone([-0.08, 0.06, 0.05], body);
    const tail = rig.bone([0, 0, -0.2], body);
    const G = 0x3fbf4a, GD = 0x2a8a36, GL = 0x9be07a;
    rig.part(body, (b) => {
      b.sphere(1, [GL, G], { scale: [0.13, 0.13, 0.26], seg: 7, segH: 5 });
    });
    rig.part(head, (b) => {
      b.sphere(0.12, G, { at: [0, 0.1, 0.32], seg: 7, segH: 5 });
      b.cone(0.05, 0.11, 5, 0xd8262e, { at: [0, 0.07, 0.43], rot: [1.9, 0, 0] });
      b.torus(0.1, 0.018, 0x1a1a22, { at: [0, 0.02, 0.29], rot: [0.5, 0, 0], seg: 8, segT: 3 });
      for (const sx of [-1, 1]) { b.sphere(0.025, EYE, { at: [0.08 * sx, 0.13, 0.38], seg: 4, segH: 3 }); b.sphere(0.009, PAL.white, { at: [0.09 * sx, 0.14, 0.4], seg: 3, segH: 2, glow: 1.4 }); }
    });
    for (const [k, sx] of [[wl, 1], [wr, -1]]) {
      rig.part(k, (b) => b.quad([0.08 * sx, 0.06, 0.16], [0.08 * sx, 0.06, -0.1], [0.5 * sx, 0.04, -0.14], [0.42 * sx, 0.06, 0.1], GD).quad([0.08 * sx, 0.06, -0.1], [0.08 * sx, 0.06, 0.16], [0.42 * sx, 0.06, 0.1], [0.5 * sx, 0.04, -0.14], G));
    }
    rig.part(tail, (b) => {
      b.quad([0.05, 0.02, -0.18], [-0.05, 0.02, -0.18], [-0.015, 0.0, -0.75], [0.015, 0.0, -0.75], GD);
      b.quad([-0.05, 0.02, -0.18], [0.05, 0.02, -0.18], [0.015, 0.0, -0.75], [-0.015, 0.0, -0.75], 0x2f78c8);
    });
    return rig.bake();
  });
  const r = makeRig(bk, { name: 'sittich', litMat: MAT.smooth });
  r.group.scale.setScalar(1.25);
  const [body, head, wl, wr, tail] = r.bones;
  const ph = Math.random() * 6;
  return {
    group: r.group,
    update(dt, time) {
      const f = Math.sin(time * 15 + ph);
      poseBone(wl, 0, 0, 0.9 * f); poseBone(wr, 0, 0, -0.9 * f);
      poseBone(body, 0.06 * Math.sin(time * 15 + ph + 1), 0, 0, 0, -0.03 * f, 0);
      poseBone(head, 0.1 * Math.sin(time * 3 + ph), 0.25 * Math.sin(time * 1.3 + ph), 0, 'YXZ');
      poseBone(tail, 0.12 * Math.sin(time * 7.5 + ph), 0, 0);
    },
  };
}

function makeMuff() {
  const bk = baked('muff', () => { const rig = new Rig(); buildMuff(rig); return rig.bake(); });
  const r = makeRig(bk, { name: 'muff', litMat: MAT.smooth });
  const B = r.bones;
  const M = { root: B[0], body: B[1], head: B[2], hood: B[3], armL: B[4], armR: B[5], legL: B[6], legR: B[7], gift: B[8], stars: B[9] };
  const d = { giftT: -1, ph: Math.random() * 6 };
  const state = { pop: 0, hit: 0 };
  const api = { group: r.group, state, tris: r.tris, update(dt, time) { animMuff(M, d, dt, time, state); } };
  api.update(0, 0);
  return api;
}

function makeReindeer() {
  const bk = baked('rentier', () => { const rig = new Rig(); buildDeer(rig, { harness: 'collar' }); return rig.bake(); });
  const r = makeRig(bk, { name: 'rentier', litMat: MAT.smooth });
  const D = deerBones(r.bones, { body: 0, neck: 1, head: 2, tail: 3, legs: [[4, 5], [6, 7], [8, 9], [10, 11]] });
  D.ph = Math.random();
  const state = { nod: 0, gallop: 0, speed: 0, toss: 0 };
  const api = {
    group: r.group, height: 3.35, state, tris: r.tris,
    update(dt, time) {
      D.nod = state.nod || 0;
      D.toss = state.toss || 0;
      animDeer(D, dt, time, state.gallop || 0, state.speed || (state.gallop ? 18 : 0), 0);
    },
  };
  api.update(0, 0);
  return api;
}

export const props = {
  /** Geschenk mit Schleife, 1,2 m, steht auf y = 0. color optional (sonst zufällig bunt). */
  gift: simple('geschenk', (b, color) => {
    const c = color ?? GIFT_COLORS[(Math.random() * GIFT_COLORS.length) | 0];
    _c.setHex(c).multiplyScalar(0.78);
    const dark = _c.getHex();
    b.box(1.1, 0.95, 1.1, [dark, c]);
    b.box(1.2, 0.24, 1.2, c, { at: [0, 0.92, 0] });
    b.box(1.22, 1.18, 0.2, PAL.goldBright, { at: [0, 0, 0], glow: 1.25 });
    b.box(0.2, 1.18, 1.22, PAL.goldBright, { at: [0, 0, 0], glow: 1.25 });
    // Schleife: zwei aufrechte, leicht verdrehte Schlaufen
    b.torus(0.24, 0.07, PAL.goldBright, { at: [0.2, 1.36, 0], rot: [0, PI / 2 + 0.5, PI / 2], scale: [0.75, 1, 1], seg: 8, segT: 3, glow: 1.4 });
    b.torus(0.24, 0.07, PAL.goldBright, { at: [-0.2, 1.36, 0], rot: [0, PI / 2 - 0.5, PI / 2], scale: [0.75, 1, 1], seg: 8, segT: 3, glow: 1.4 });
    b.sphere(0.1, PAL.goldBright, { at: [0, 1.2, 0], seg: 5, segH: 4, glow: 1.4 });
  }),
  /** Roter Nikolausstiefel mit weißem Pelzrand, 2 m, Spitze nach +z, steht auf y = 0. */
  boot: simple('stiefel', (b) => {
    b.cyl(0.46, 0.5, 1.35, 8, [PAL.redDark, PAL.redBright], { at: [0, 0.3, -0.15], open: true });
    b.cyl(0.44, 0.44, 0.02, 8, 0x2a0d10, { at: [0, 1.5, -0.15] });
    b.box(0.92, 0.55, 0.9, [PAL.redDark, PAL.red], { at: [0, 0.06, 0.32] });
    b.sphere(1, PAL.red, { at: [0, 0.32, 0.72], scale: [0.46, 0.28, 0.42], seg: 8, segH: 5 });
    b.cyl(0.52, 0.52, 0.32, 8, [PAL.redDark, PAL.redDark], { at: [0, 0.04, -0.15] });
    b.box(1.0, 0.08, 1.5, PAL.woodDark, { at: [0, 0, 0.18] });
    b.cyl(0.6, 0.62, 0.38, 8, PAL.snow, { at: [0, 1.5, -0.15] });
    b.torus(0.6, 0.15, PAL.white, { at: [0, 1.86, -0.15], seg: 10, segT: 4 });
    // Riemen mit Goldschnalle
    b.cyl(0.505, 0.505, 0.14, 8, 0x2a1a14, { at: [0, 0.7, -0.15], open: true });
    b.box(0.22, 0.2, 0.06, PAL.goldBright, { at: [0, 0.67, 0.34] });
    // eine Zuckerstange guckt heraus
    b.cyl(0.07, 0.07, 1.0, 5, PAL.white, { at: [0.15, 1.3, -0.25], rot: [0, 0, -0.15] });
    b.torus(0.15, 0.07, PAL.redBright, { at: [0.15, 2.29, -0.25], rot: [-PI / 2, 0, 0], seg: 8, segT: 3, arc: PI });
  }),
  /** Zimtstern mit Zuckerguss, golden leuchtend, 1,6 m, zentriert, Fläche zeigt nach ±z (Boost-Splitter). */
  zimtstern() {
    const b = new Builder();
    const star = (R, r) => { const o = []; for (let i = 0; i < 10; i++) { const a = PI / 2 + (i * PI) / 5, rr = i % 2 ? r : R; o.push([Math.cos(a) * rr, Math.sin(a) * rr]); } return o; };
    b.extrude(star(0.8, 0.42), 0.3, 0xc8843c, { glow: 0.85 });
    // Zuckerguss vorn und hinten
    b.extrude(star(0.68, 0.35), 0.06, 0xffeec8, { glow: 1.25, at: [0, 0, 0.16] });
    b.extrude(star(0.68, 0.35), 0.06, 0xffeec8, { glow: 1.25, at: [0, 0, -0.16] });
    const group = b.build('zimtstern');
    group.add(lightPoints([{ x: 0, y: 0, z: 0, size: 2.4, twinkle: 0.3, speed: 4 }], { color: PAL.goldBright, intensity: 0.7 }));
    return group;
  },
  /** Schneeball, zentriert. */
  snowball: simple('schneeball', (b) => {
    b.sphere(0.38, [PAL.snowShade, PAL.snow], { seg: 8, segH: 6 });
    b.sphere(0.16, PAL.white, { at: [0.12, 0.14, 0.18], seg: 5, segH: 4 });
  }),
  /** Bommelmütze (0,55 m), steht auf y = 0. */
  hat: simple('muetze', (b, color = PAL.redBright) => {
    b.lathe([[0.27, 0.1], [0.28, 0.24], [0.24, 0.38], [0.15, 0.48], [0.04, 0.53]], 8, color);
    b.cyl(0.3, 0.3, 0.13, 8, PAL.snow, { at: [0, 0, 0] });
    b.sphere(0.11, PAL.white, { at: [0, 0.56, 0], seg: 6, segH: 5 });
  }),
  /** Praller Geschenkesack (1,8 m), steht auf y = 0. */
  sack: simple('sack', (b) => sackParts(b, 1)),
  /** Goldener Leuchtring für die Flugrunden: { group, r: 7, setState('idle' | 'hit' | 'miss') }, Öffnung zeigt nach ±z. */
  ring: makeRing,
  /** Herrnhuter Stern mit 25 Zacken (Durchmesser ca. 2,3 m), zentriert: { group, setLit(0..1) }. */
  herrnhuter: makeHerrnhuter,
  /** Halsbandsittich, flatternd, zentriert, Blick nach +z (ca. 1,3 m lang): { group, update(dt, time) }. */
  parakeet: makeParakeet,
  /** Hans Muff (2,2 m), Ursprung an den Füßen, Blick nach +z: { group, state: { pop, hit }, update(dt, time) }. */
  muff: makeMuff,
  /** Heinzelmännchen mit roter Zipfelmütze (0,7 m), steht auf y = 0. */
  heinzel: simple('heinzel', (b) => heinzelParts(b)),
  /** Papierschiffchen mit Teelicht (3 m lang), Kiel auf y = 0, Bug nach +z. */
  paperBoat() {
    const b = new Builder();
    const W = 0.62, L = 1.5, H = 0.62, K = 0.85;
    const PAPER = 0xf4f1ea, SHADE = 0xcfd6e4;
    for (const sx of [-1, 1]) {
      b.quad([0, 0, -K], [0, 0, K], [W * sx, H, L], [W * sx, H, -L], sx > 0 ? PAPER : SHADE, { double: true });
      b.tri([0, 0, K], [0, H * 1.25, L + 0.2], [W * sx, H, L], PAPER, { double: true });
      b.tri([0, 0, -K], [W * sx, H, -L], [0, H * 1.25, -L - 0.2], SHADE, { double: true });
      // Segel in der Mitte: schmales Zelt
      b.tri([0.16 * sx, H * 0.75, -0.8], [0.16 * sx, H * 0.75, 0.8], [0, H + 1.0, 0], sx > 0 ? PAPER : SHADE, { double: true });
    }
    b.cyl(0.1, 0.1, 0.08, 6, PAL.white, { at: [0.3, 0.32, 0.5], double: true });
    b.cone(0.04, 0.12, 4, PAL.warm, { at: [0.3, 0.4, 0.5], glow: 3 });
    const group = b.build('papierschiff');
    group.add(lightPoints([{ x: 0.3, y: 0.5, z: 0.5, size: 1.4, twinkle: 0.5, speed: 7 }], { color: PAL.warmDeep }));
    return group;
  },
  /** Einzelnes Rentier wie am Schlitten (ohne Deichsel), Ursprung an den Hufen, Blick nach +z: { group, height, state: { nod, gallop, toss }, update }. */
  reindeer: makeReindeer,
};

/** Geschenkesack in einen Builder zeichnen (Größe s, steht auf y = 0). Teilt sich der Schlitten. */
export function sackParts(b, s = 1, color = 0x8a5b34) {
  _c.setHex(color).multiplyScalar(0.7);
  const dark = _c.getHex();
  b.lathe([[0.0, 0], [0.62 * s, 0.02 * s], [0.88 * s, 0.32 * s], [0.95 * s, 0.75 * s], [0.84 * s, 1.18 * s], [0.5 * s, 1.52 * s], [0.24 * s, 1.66 * s], [0.3 * s, 1.76 * s], [0.5 * s, 1.9 * s], [0.42 * s, 1.97 * s], [0, 1.9 * s]], 9, [dark, color]);
  b.torus(0.26 * s, 0.055 * s, PAL.goldBright, { at: [0, 1.67 * s, 0], seg: 8, segT: 3 });
  b.box(0.34 * s, 0.34 * s, 0.34 * s, PAL.redBright, { at: [-0.12 * s, 1.72 * s, 0.05 * s], rot: [0.2, 0.5, 0.15] });
  b.box(0.28 * s, 0.4 * s, 0.28 * s, 0x2f7de0, { at: [0.16 * s, 1.74 * s, -0.08 * s], rot: [-0.15, 0.2, -0.2] });
  b.box(0.36 * s, 0.06 * s, 0.1 * s, PAL.goldBright, { at: [-0.12 * s, 2.04 * s, 0.07 * s], rot: [0.2, 0.5, 0.15], glow: 1.1 });
}
