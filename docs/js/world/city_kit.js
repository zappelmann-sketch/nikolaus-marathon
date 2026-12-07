// Gemeinsamer Bausatz für Stadt und Märkte (Partei „welt“).
//
// Kern ist der EBuilder: ein Builder aus dem Baukasten, der sich je Ecke zusätzlich einen Leuchtwert merkt.
// So landen beleuchtete Flächen und Leuchtteile in EINEM Mesh mit EINEM Zeichenaufruf (cityMaterial):
//   emit 0        normal beleuchtet (Mond, Himmel)
//   emit 0..1     teils selbstleuchtend (angestrahlter Stein: Mischung aus Licht und Eigenfarbe)
//   emit 1        Leuchtteil (wie MAT.glow; Farbe darf > 1 sein, dann Bloom)
//   emit 2.xx     Wand mit Wohnungsfenstern (prozedural im Shader), Nachkommastellen = Anteil erleuchteter Fenster
//   emit 3.xx     Bürofassade (Glas, enges Raster, kühles Licht)
//   emit 4.xx     Altstadtfassade (kleine Fenster, eng)
//   emit 5        Schneefläche mit leisem Glitzern
//   emit 6.xx     angestrahlter Stein (Wahrzeichen): Licht von unten mit Verlauf, Nachkommastellen = Stärke
//   emit 7.xx     Glasdach/Glaswand mit Rippen und Sprossen, von innen erleuchtet (Nachkommastellen = Helligkeit)
// Für Märkte bekommt jedes Material einen eigenen Dimmer (uLevel), der nur den Leuchtanteil regelt.
import * as THREE from 'three';
import { Builder, UNI, lightPool } from '../core/build.js';

// ───────────────────────────── EBuilder ─────────────────────────────
export class EBuilder extends Builder {
  constructor() {
    super();
    this.em = { lit: [], smooth: [], double: [], glow: [] };
    /** Leuchtwert für beleuchtete Teile (ohne opts.emit) */
    this.e = 0;
  }
  /** Führt fn mit einem bestimmten Leuchtwert für beleuchtete Teile aus. */
  withEmit(e, fn) { const old = this.e; this.e = e; fn(this); this.e = old; return this; }
  _add(g, color, opts, sx = 1, sy = 1, sz = 1) {
    const o = opts || {};
    const key = o.glow ? 'glow' : o.smooth ? 'smooth' : o.double ? 'double' : 'lit';
    const part = this.parts[key];
    const before = part.count;
    super._add(g, color, opts, sx, sy, sz);
    const v = o.emit != null ? o.emit : key === 'glow' ? 1 : this.e;
    const arr = this.em[key];
    for (let i = before; i < part.count; i++) arr.push(v);
    return this;
  }
  get vertexCount() { let n = 0; for (const p of Object.values(this.parts)) n += p.count; return n; }
}

// ───────────────────────────── Material ─────────────────────────────
const VERT_PARS = /* glsl */ `
attribute float emit;
varying float vEmit;
varying vec3 vWPos;
varying vec3 vWNrm;
`;
const VERT_MAIN = /* glsl */ `
vEmit = emit;
{
  vec4 cw = vec4(transformed, 1.0);
  vec3 nw = normal;
  #ifdef USE_INSTANCING
    cw = instanceMatrix * cw;
    nw = mat3(instanceMatrix) * nw;
  #endif
  vWPos = (modelMatrix * cw).xyz;
  vWNrm = mat3(modelMatrix) * nw;
}
`;
const FRAG_PARS = /* glsl */ `
uniform float uLevel;
uniform float uTime;
varying float vEmit;
varying vec3 vWPos;
varying vec3 vWNrm;
float cH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 cFacade(vec3 lit, float e) {
  float mode = floor(e);
  float prob = fract(e) * 1.02;
  if (mode > 4.5) {
    // Schnee: winzige Glitzerpunkte, nur in der Nähe
    vec2 q = floor(vWPos.xz * 1.4);
    float s = cH(q);
    float tw = step(0.988, s) * (0.4 + 0.6 * sin(uTime * (1.5 + 3.0 * cH(q + 1.3)) + s * 40.0));
    float near = 1.0 - smoothstep(0.25, 0.7, fwidth(vWPos.x * 1.4));
    return lit + vec3(0.75, 0.85, 1.0) * max(tw, 0.0) * near;
  }
  // Wandnormale aus der Geometrie, nicht aus dFdx/dFdy: Bei Weltkoordinaten um 400 m ist die Bildschirm-Ableitung so
  // ungenau, dass u (= Lage auf der Wand) pixelweise um Dezimeter springt – die Fenster rauschen dann bei bewegter Kamera.
  float nl = length(vWNrm);
  vec3 n = nl > 0.1 ? vWNrm / nl : normalize(cross(dFdx(vWPos), dFdy(vWPos)));
  if (abs(n.y) > 0.6) return lit;
  vec2 t = normalize(vec2(-n.z, n.x));
  float u = dot(vWPos.xz, t);
  // Kennung der Wandebene für den Zufall; Grenzen bewusst auf krummen Werten (4k+2,52 bzw. 4k+1,48),
  // damit keine Wand auf runder Koordinate (z. B. z = 402) genau auf einer Grenze liegt
  float side = floor(dot(vWPos.xz, n.xz) * 0.25 + 0.37);
  bool office = mode > 2.5 && mode < 3.5;
  vec2 cell = vec2(2.9, 3.2), win = vec2(0.42, 0.5);
  if (office) { cell = vec2(1.75, 3.6); win = vec2(0.8, 0.6); }
  else if (mode > 3.5) { cell = vec2(2.1, 3.0); win = vec2(0.42, 0.55); }
  vec2 g = vec2(u / cell.x, (vWPos.y - 0.6) / cell.y);
  vec2 c = floor(g);
  // Büros: Licht brennt in Gruppen (Großraum), nicht Fenster für Fenster
  vec2 cg = office ? vec2(floor(c.x / 4.0), c.y) : c;
  // Erdgeschoss: abschnittsweise Ladenfronten (breite, helle Schaufenster), sonst Wohnungsfenster
  float shopSeg = cH(vec2(floor(c.x / 3.0), side * 3.3 + 1.7));
  bool shop = !office && c.y < 0.5 && c.y > -0.5 && shopSeg < 0.5;
  if (shop) win = vec2(0.86, 0.66);
  vec2 f = fract(g) - 0.5;
  vec2 fw = fwidth(g);
  vec2 hw = win * 0.5;
  vec2 m = smoothstep(hw + fw * 0.6, hw - fw * 0.6, abs(f));
  float shape = m.x * m.y * step(0.0, g.y);
  vec2 q = f / hw; // −1..1 innerhalb des Fensters
  float h = cH(cg + side * 31.7);
  float on = step(h, prob + (shop ? 0.6 : c.y < 0.5 && mode < 2.5 ? 0.2 : 0.0));
  float h2 = cH(c * 1.37 + side * 7.1 + 4.2), h3 = cH(c * 0.71 + side * 2.3 + 8.8), h4 = cH(c + 9.1);
  // Lichtfarbe: überwiegend warmes Gelb in Abstufungen, dazu Kerzen-Orange, warmes und kühles Weiß,
  // flackernde Fernseher und vereinzelt bunte Fenster (rot, grün, violett, rosa)
  vec3 wc;
  if (h2 < 0.52) wc = mix(vec3(1.0, 0.64, 0.22), vec3(1.0, 0.80, 0.38), h3);
  else if (h2 < 0.70) wc = mix(vec3(1.0, 0.46, 0.13), vec3(1.0, 0.58, 0.2), h3);
  else if (h2 < 0.80) wc = mix(vec3(1.0, 0.84, 0.58), vec3(1.0, 0.9, 0.72), h3);
  else if (h2 < 0.85) wc = vec3(0.78, 0.86, 1.0) * 0.9;
  else if (h2 < 0.90) wc = vec3(0.3, 0.5, 1.0) * (0.55 + 0.3 * sin(uTime * (5.0 + 4.0 * h3) + h3 * 40.0) + 0.2 * sin(uTime * 13.0 + h4 * 17.0));
  else if (h2 < 0.93) wc = vec3(1.0, 0.24, 0.16);
  else if (h2 < 0.955) wc = vec3(0.32, 0.95, 0.42);
  else if (h2 < 0.98) wc = vec3(0.7, 0.38, 1.0);
  else wc = vec3(1.0, 0.42, 0.68);
  wc *= 0.5 + 0.75 * h4;                       // hell und gedämpft gemischt (Hinterzimmer, Leselampe)
  if (office) wc = mix(vec3(0.82, 0.9, 1.0), vec3(1.0, 0.86, 0.62), step(0.6, cH(cg * 1.9 + side))) * (0.7 + 0.35 * h4);
  if (shop) wc = mix(vec3(1.0, 0.68, 0.32), wc, 0.4) * 0.95;
  // Nahbereich: Fensterkreuz, Vorhänge an der Seite, Licht unten heller
  float nearK = 1.0 - smoothstep(0.04, 0.1, max(fw.x, fw.y));
  vec2 qw = fwidth(q);
  float bar = shop ? 0.0 : office ? 1.0 - smoothstep(0.05, 0.05 + qw.x, abs(q.x)) : max(1.0 - smoothstep(0.07, 0.07 + qw.x, abs(q.x)), 1.0 - smoothstep(0.06, 0.06 + qw.y, abs(q.y - 0.32)));
  float curtain = office ? 0.0 : step(0.55, h3) * smoothstep(0.55, 0.62, abs(q.x));
  wc *= (0.82 + 0.3 * (0.5 - 0.5 * q.y)) * (1.0 - 0.55 * curtain * nearK);
  vec3 dark = lit * 0.3 + vec3(0.004, 0.006, 0.014) + vec3(0.006, 0.01, 0.022) * (0.5 + 0.5 * q.y) + (office ? vec3(0.012, 0.02, 0.04) : vec3(0.0));
  vec3 lamp = mix(dark, wc, on);
  lamp = mix(lamp, lit * 0.55, bar * nearK);
  vec3 nearC = mix(lit, lamp, shape);
  // Ferne: Mittelwert über die Zelle, warm getönt je Wand (manche Fassaden eher gelb, manche eher orange)
  float area = win.x * win.y;
  float tone = cH(vec2(side, 5.1));
  vec3 avgLit = office ? vec3(0.8, 0.82, 0.85) : mix(vec3(1.0, 0.55, 0.18), vec3(1.0, 0.74, 0.34), tone) * 0.85;
  vec3 farC = lit * (1.0 - area) + area * mix(dark, avgLit, clamp(prob + 0.05, 0.0, 1.0));
  float far = smoothstep(0.28, 0.7, max(fw.x, fw.y));
  return mix(nearC, farC, far);
}
`;
const FRAG_MAIN = /* glsl */ `
if (vEmit > 6.99) {
  // 7.xx: Glasdach oder Glaswand mit Rippen und Sprossen (Bahnhofshalle), warm von innen erleuchtet
  float k = fract(vEmit);
  float nl = length(vWNrm);
  vec3 n = nl > 0.1 ? vWNrm / nl : vec3(0.0, 1.0, 0.0);
  bool roof = abs(n.y) > 0.35;
  vec2 p = roof ? vWPos.xz : vec2(dot(vWPos.xz, normalize(vec2(-n.z, n.x) + 1e-5)), vWPos.y);
  vec2 cellG = roof ? vec2(9.0, 2.6) : vec2(3.0, 3.4);
  vec2 gp = p / cellG, fwg = fwidth(gp);
  vec2 dd = 0.5 - abs(fract(gp) - 0.5);
  float rib = 1.0 - smoothstep(0.04, 0.04 + fwg.x, dd.x);
  float bar = 1.0 - smoothstep(0.05, 0.05 + fwg.y, dd.y);
  float farK = smoothstep(0.15, 0.45, max(fwg.x, fwg.y));
  float cover = mix(max(rib, bar * 0.85), 0.2, farK);
  vec3 glass = vColor.rgb * k * uLevel * (0.8 + 0.3 * cH(floor(gp) + 3.1));
  vec3 frame = outgoingLight * 0.5 + vec3(0.01, 0.012, 0.02);
  outgoingLight = mix(glass, frame, cover);
}
else if (vEmit > 5.5) {
  // 6.xx: angestrahlter Stein – Licht von unten, nach oben abnehmend, warm; aus der Nähe feine Steinlagen
  float k = fract(vEmit);
  float up = mix(1.3, 0.45, smoothstep(2.0, 70.0, vWPos.y));
  float cy = vWPos.y * 1.35, fwc = fwidth(cy);
  float joint = 1.0 - smoothstep(0.03, 0.03 + fwc, 0.5 - abs(fract(cy) - 0.5));
  float nearF = 1.0 - smoothstep(0.12, 0.35, fwc);
  vec3 base = outgoingLight * (1.0 - k) + vColor.rgb * k * up * vec3(1.0, 0.93, 0.8) * uLevel;
  outgoingLight = base * (1.0 - 0.16 * joint * nearF);
}
else if (vEmit > 1.5) outgoingLight = cFacade(outgoingLight, vEmit);
else outgoingLight = outgoingLight * (1.0 - vEmit) + vColor.rgb * vEmit * uLevel;
`;

/**
 * Lambert-Material mit Leuchtwert je Ecke (Attribut „emit“, siehe Kopf). level: eigener Dimmer (Objekt { value }),
 * ohne Angabe ein fester Wert 1. side: THREE.FrontSide oder DoubleSide.
 */
export function cityMaterial({ level = null, side = THREE.FrontSide, name = 'cityMat' } = {}) {
  const uLevel = level || { value: 1 };
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side });
  m.name = name;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLevel = uLevel;
    sh.uniforms.uTime = UNI.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MAIN);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <opaque_fragment>', FRAG_MAIN + '#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'welt-city-v4-' + side;
  m.userData.level = uLevel;
  return m;
}

/** Gemeinsames Material der Stadt (nicht dimmbar, wird nie freigegeben). */
let _cityMat = null;
export function sharedCityMaterial() {
  if (!_cityMat) { _cityMat = cityMaterial(); _cityMat.userData.shared = true; }
  return _cityMat;
}

/**
 * Fasst alle Teile eines EBuilder zu EINEM Mesh zusammen (beidseitige Teile zu einem zweiten Mesh).
 * vertexFn(i, pos, col, em) darf Farben und Leuchtwerte je Ecke nachträglich ändern (z. B. Farbverlauf über die Höhe).
 * Rückgabe: THREE.Group mit 1–2 Meshes, userData.tris.
 */
export function bake(eb, mat, { name = '', vertexFn = null, doubleMat = null, frustum = true } = {}) {
  const group = new THREE.Group();
  group.name = name;
  let tris = 0;
  const sets = [[['lit', 'smooth', 'glow'], mat], [['double'], doubleMat]];
  for (const [keys, material] of sets) {
    let nv = 0, ni = 0;
    for (const k of keys) { nv += eb.parts[k].count; ni += eb.parts[k].idx.length; }
    if (!nv) continue;
    const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3), em = new Float32Array(nv);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const k of keys) {
      const p = eb.parts[k];
      if (!p.count) continue;
      pos.set(p.pos, vo * 3); nrm.set(p.nrm, vo * 3); col.set(p.col, vo * 3); em.set(eb.em[k], vo);
      const pi = p.idx;
      for (let i = 0; i < pi.length; i++) idx[io + i] = pi[i] + vo;
      vo += p.count; io += pi.length;
    }
    if (vertexFn) for (let i = 0; i < nv; i++) vertexFn(i, pos, col, em);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('emit', new THREE.BufferAttribute(em, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    const mesh = new THREE.Mesh(g, material || mat);
    mesh.name = name + (keys[0] === 'double' ? ':double' : '');
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = frustum;
    group.add(mesh);
    tris += ni / 3;
  }
  group.userData.tris = tris;
  return group;
}

// ───────────────────────────── Lichtflecken, zusammengefasst ─────────────────────────────
let _poolTex = null;
function poolTexture() {
  if (!_poolTex) {
    const tmp = lightPool(1);
    _poolTex = tmp.material.map; // gemeinsame Textur des Baukastens (wird von disposeTree verschont)
    tmp.material.dispose();
  }
  return _poolTex;
}

/** Viele Lichtflecken am Boden in EINEM Zeichenaufruf. add(x, y, z, radius, farbe, stärke); build() → Mesh; dim(k). */
export class PoolSet {
  constructor() { this.list = []; }
  add(x, y, z, r, color, k = 0.6, sx = 1) { this.list.push([x, y, z, r, color, k, sx]); return this; }
  build(name = 'pools') {
    const n = this.list.length;
    const pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), col = new Float32Array(n * 12), idx = new Uint32Array(n * 6);
    const c = new THREE.Color();
    this.list.forEach(([x, y, z, r, color, k, sx], i) => {
      const rx = r * sx;
      pos.set([x - rx, y, z - r, x + rx, y, z - r, x + rx, y, z + r, x - rx, y, z + r], i * 12);
      uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
      c.set(color).multiplyScalar(k);
      for (let j = 0; j < 4; j++) col.set([c.r, c.g, c.b], i * 12 + j * 3);
      idx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2], i * 6);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const mat = new THREE.MeshBasicMaterial({ map: poolTexture(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = name;
    mesh.renderOrder = 2;
    mesh.matrixAutoUpdate = false;
    mesh.userData.dim = (k) => mat.color.setScalar(k);
    return mesh;
  }
}

// ───────────────────────────── Einheitskörper für Häuser (ohne verdeckte Böden) ─────────────────────────────
function quadsGeo(quads) {
  // quads: [[a,b,c,d], ...] gegen den Uhrzeigersinn von außen; indiziert, Flächennormalen
  const pos = [], nrm = [], idx = [];
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
  for (const q of quads) {
    const base = pos.length / 3;
    A.fromArray(q[0]); B.fromArray(q[1]); C.fromArray(q[2]);
    N.copy(B).sub(A).cross(C.clone().sub(A)).normalize();
    for (const p of q) { pos.push(...p); nrm.push(N.x, N.y, N.z); }
    if (q.length === 4) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 1, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  g.computeBoundingBox();
  return g;
}
const h = 0.5;
/** Einheitswürfel [-0.5..0.5] × [0..1] × [-0.5..0.5], einzelne Seiten. */
export const UNIT = {
  front: quadsGeo([[[-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h]]]),          // +z
  back: quadsGeo([[[h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h]]]),        // -z
  right: quadsGeo([[[h, 0, h], [h, 0, -h], [h, 1, -h], [h, 1, h]]]),           // +x
  left: quadsGeo([[[-h, 0, -h], [-h, 0, h], [-h, 1, h], [-h, 1, -h]]]),        // -x
  top: quadsGeo([[[-h, 1, h], [h, 1, h], [h, 1, -h], [-h, 1, -h]]]),
  // Satteldach, First entlang x, Höhe 1 über y = 0
  roofX: quadsGeo([[[-h, 0, h], [h, 0, h], [h, 1, 0], [-h, 1, 0]], [[h, 0, -h], [-h, 0, -h], [-h, 1, 0], [h, 1, 0]]]),
  gableXp: quadsGeo([[[h, 0, h], [h, 0, -h], [h, 1, 0]]]),
  gableXm: quadsGeo([[[-h, 0, -h], [-h, 0, h], [-h, 1, 0]]]),
  // Walmdach (Pyramide ohne Boden)
  hip: quadsGeo([[[-h, 0, h], [h, 0, h], [0, 1, 0]], [[h, 0, h], [h, 0, -h], [0, 1, 0]], [[h, 0, -h], [-h, 0, -h], [0, 1, 0]], [[-h, 0, -h], [-h, 0, h], [0, 1, 0]]]),
};
// Wände als ein Stück (vier Seiten ohne Deckel und Boden)
UNIT.walls4 = quadsGeo([
  [[-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h]], [[h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h]],
  [[h, 0, h], [h, 0, -h], [h, 1, -h], [h, 1, h]], [[-h, 0, -h], [-h, 0, h], [-h, 1, h], [-h, 1, -h]],
]);
UNIT.walls2 = quadsGeo([[[-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h]], [[h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h]]]);
/** Pyramide/Kegel ohne Boden mit n Seiten (Baumkrone, Turmhelm). Radius 1, Höhe 1. */
export function spikeGeo(n) {
  const quads = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    quads.push([[Math.sin(a0), 0, Math.cos(a0)], [Math.sin(a1), 0, Math.cos(a1)], [0, 1, 0]]);
  }
  return quadsGeo(quads);
}
UNIT.spike5 = spikeGeo(5);
UNIT.spike8 = spikeGeo(8);
export { quadsGeo };

// ───────────────────────────── Kleinkram ─────────────────────────────
/** Abstand Punkt–Strecke in der Ebene. */
export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const L = dx * dx + dz * dz;
  let t = L > 0 ? ((px - ax) * dx + (pz - az) * dz) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = ax + dx * t - px, z = az + dz * t - pz;
  return Math.sqrt(x * x + z * z);
}
/** Abstand Punkt–Polylinie [[x,z],...] in der Ebene. */
export function polyDist(px, pz, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, segDist(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  return d;
}
