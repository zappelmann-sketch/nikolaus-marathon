// Baukasten für alle 3D-Modelle: Farbpalette, Builder (viele Grundkörper → wenige Meshes), Lichterketten, Lichtkegel am Boden.
// Regel: Modelle entstehen NUR über diesen Baukasten. Dann passen Stil, Licht und Leistung überall zusammen.
import * as THREE from 'three';

// ───────────────────────────── Palette ─────────────────────────────
export const PAL = {
  // Nacht und Himmel
  night: 0x0a1024, nightHi: 0x16224a, horizon: 0x2a3566, fog: 0x0d1530,
  // Schnee und Eis
  snow: 0xe8eefc, snowShade: 0xb4c2e4, ice: 0xcfe2ff,
  // Stein und Holz
  stone: 0x4a4540, stoneDark: 0x2a2623, stoneWarm: 0x6b5f52, stoneLit: 0xf0dcae,
  wood: 0x6b4a2e, woodDark: 0x3f2a1a, woodLight: 0x9a7248,
  brick: 0x7a3b2e, brickDark: 0x532820, plaster: 0xcfc4b0, slate: 0x2b3038,
  // Weihnachtsfarben
  red: 0xb3222b, redDark: 0x7d1620, redBright: 0xe23a3a,
  green: 0x14503a, greenDark: 0x0c3325, greenBright: 0x2f8f57, fir: 0x12402c, firLight: 0x1c5a3c,
  gold: 0xd9a441, goldBright: 0xffcf6b, goldDark: 0x9a6f22, cream: 0xf3e9d2, white: 0xffffff, black: 0x111318,
  // Lichtfarben (für glow-Teile und Lichterketten)
  warm: 0xffc66b, warmDeep: 0xff9d3c, warmWhite: 0xffe6b8, cool: 0x9fc0ff, moon: 0xcdd9ff,
  window: 0xffd79a, windowCool: 0xbfd6ff, purple: 0x8a5cff, lampRed: 0xff3b30, lampGreen: 0x3dff8a, lampBlue: 0x4aa3ff,
  // Technik
  steel: 0x4a5560, steelDark: 0x2c343c, steelGreen: 0x3d5a52, glass: 0x1c2a44, water: 0x0a1830, asphalt: 0x1a1d24, craneYellow: 0xf2b81e,
  // Figuren
  skin: [0xf1c9a5, 0xe0ac86, 0xc68a5f, 0x9c6a43, 0x6f4a2f],
  jackets: [0xb3222b, 0x1f5fa8, 0x2f8f57, 0xe0a030, 0x7a3fa0, 0x2aa7a0, 0xd8d8e0, 0x2b2f3a, 0xd9662b, 0xc2417a, 0x556b2f, 0x8a5a3c],
  // Spielerfarben (Mehrspieler, Bots, HUD)
  players: [0xe23a3a, 0x3b82f6, 0x34c26b, 0xf5b83d, 0xb26bff, 0x23c5c5, 0xff7a45, 0xf06ab0, 0x9bd13a, 0x7d8cff, 0xffe04a, 0xc9d2e3],
};

const _colCache = new Map();
/** THREE.Color zu einem Hex-Wert (gecacht, nicht verändern!). */
export function col(hex) {
  let c = _colCache.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    _colCache.set(hex, c);
  }
  return c;
}
export const hexCss = (hex) => '#' + hex.toString(16).padStart(6, '0');

// ───────────────────────────── Gemeinsame Uniforms und Materialien ─────────────────────────────
/** Von der Engine pro Frame gesetzt. Eigene Shader hängen sich hier ein. */
export const UNI = {
  uTime: { value: 0 },
  uPx: { value: 1 }, // Pixel je Welteinheit in 1 m Abstand (für Punktgrößen)
  uFogDensity: { value: 0.0016 },
  uFogColor: { value: new THREE.Color(PAL.fog) },
  uGlow: { value: 1 }, // globale Helligkeit der Leuchtteile (Qualitätsstufe)
};

export const MAT = {
  /** beleuchtet, kantig (Standard) */
  lit: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
  /** beleuchtet, weich (Kugeln, Köpfe) */
  smooth: new THREE.MeshLambertMaterial({ vertexColors: true }),
  /** beleuchtet, beidseitig (Planen, Fahnen, dünne Flächen) */
  double: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }),
  /** selbstleuchtend: Fenster, Lampen, angestrahlte Fassaden. Werte > 1 lösen den Bloom-Schein aus. */
  glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }),
};
for (const m of Object.values(MAT)) m.userData.shared = true;

// ───────────────────────────── Builder ─────────────────────────────
const _geoCache = new Map();
function cached(key, make) {
  let g = _geoCache.get(key);
  if (!g) {
    g = make();
    g.computeBoundingBox();
    _geoCache.set(key, g);
  }
  return g;
}
function unitPrism() {
  const A = [-0.5, 0, -0.5], B = [0.5, 0, -0.5], C = [0.5, 0, 0.5], D = [-0.5, 0, 0.5], E = [0, 1, -0.5], F = [0, 1, 0.5];
  return polyGeo([[A, D, F, E], [B, E, F, C], [D, C, F], [B, A, E], [A, B, C, D]]);
}
function unitPyramid() {
  const A = [-0.5, 0, -0.5], B = [0.5, 0, -0.5], C = [0.5, 0, 0.5], D = [-0.5, 0, 0.5], P = [0, 1, 0];
  return polyGeo([[D, C, P], [C, B, P], [B, A, P], [A, D, P], [A, B, C, D]]);
}
/** Flächenliste (Drei- oder Vierecke, gegen den Uhrzeigersinn von außen) → BufferGeometry mit Flächennormalen. */
export function polyGeo(faces) {
  const pos = [], nrm = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const tri = (p, q, r) => {
    a.fromArray(p); b.fromArray(q); c.fromArray(r);
    n.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
    pos.push(...p, ...q, ...r);
    for (let i = 0; i < 3; i++) nrm.push(n.x, n.y, n.z);
  };
  for (const f of faces) {
    for (let i = 1; i < f.length - 1; i++) tri(f[0], f[i], f[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}

class Part {
  constructor() {
    this.pos = []; this.nrm = []; this.col = []; this.idx = []; this.count = 0;
  }
}

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _n3 = new THREE.Matrix3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
const _Y = new THREE.Vector3(0, 1, 0);

/**
 * Sammelt Grundkörper mit Farbe und fasst sie zu höchstens vier Meshes zusammen.
 *
 * Gemeinsame Regeln:
 *  - Einheit Meter, y nach oben. Quader, Zylinder, Kegel, Prisma, Pyramide stehen mit dem BODEN auf y = 0 (Ursprung unten mittig).
 *    Kugel und Torus sind zentriert.
 *  - color: Hex-Zahl ODER [unten, oben] für einen senkrechten Verlauf.
 *  - opts: { at:[x,y,z], rot:[rx,ry,rz] (Bogenmaß, Reihenfolge XYZ), scale: n | [sx,sy,sz],
 *            glow: Stärke (selbstleuchtend; 0.4–0.9 = angestrahlt, 1.5–4 = Lampe mit Schein),
 *            smooth: true (weiche Schattierung), double: true (beidseitig sichtbar) }
 *  - Zusätzlich gilt der Transformations-Stapel: b.push(); b.move(..); b.rotY(..); ...; b.pop();
 */
export class Builder {
  constructor() {
    this.parts = { lit: new Part(), smooth: new Part(), double: new Part(), glow: new Part() };
    this.stack = [new THREE.Matrix4()];
  }
  // ── Transformations-Stapel ──
  get top() { return this.stack[this.stack.length - 1]; }
  push() { this.stack.push(this.top.clone()); return this; }
  pop() { if (this.stack.length > 1) this.stack.pop(); return this; }
  reset() { this.stack = [new THREE.Matrix4()]; return this; }
  move(x = 0, y = 0, z = 0) { this.top.multiply(_m.makeTranslation(x, y, z)); return this; }
  rotX(a) { this.top.multiply(_m.makeRotationX(a)); return this; }
  rotY(a) { this.top.multiply(_m.makeRotationY(a)); return this; }
  rotZ(a) { this.top.multiply(_m.makeRotationZ(a)); return this; }
  scale(x, y = x, z = x) { this.top.multiply(_m.makeScale(x, y, z)); return this; }
  /** Führt fn im eigenen Transformationsrahmen aus: b.at(x,y,z, () => {...}) */
  at(x, y, z, fn) { this.push().move(x, y, z); fn(this); return this.pop(); }

  // ── Grundkörper ──
  box(w, h, d, color, opts) {
    return this._add(cached('box', () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), color, opts, w, h, d);
  }
  cyl(rTop, rBot, h, seg, color, opts) {
    const inv = rBot === 0; // unten spitz
    const k = inv ? 0 : Math.round((rTop / rBot) * 1000) / 1000;
    const open = !!(opts && opts.open);
    const g = cached(`cyl:${inv ? 'inv' : k}:${seg}:${open}`, () => new THREE.CylinderGeometry(inv ? 1 : k, inv ? 0 : 1, 1, seg, 1, open).translate(0, 0.5, 0));
    const r = inv ? rTop : rBot;
    return this._add(g, color, opts, r, h, r);
  }
  cone(r, h, seg, color, opts) {
    return this._add(cached(`cone:${seg}`, () => new THREE.ConeGeometry(1, 1, seg).translate(0, 0.5, 0)), color, opts, r, h, r);
  }
  sphere(r, color, opts) {
    const ws = (opts && opts.seg) || 10, hs = (opts && opts.segH) || Math.max(4, Math.round(ws * 0.7));
    return this._add(cached(`sph:${ws}:${hs}`, () => new THREE.SphereGeometry(1, ws, hs)), color, opts, r, r, r);
  }
  /** Halbkugel (Kuppel), Boden auf y = 0. */
  dome(r, color, opts) {
    const ws = (opts && opts.seg) || 12;
    return this._add(cached(`dome:${ws}`, () => new THREE.SphereGeometry(1, ws, Math.max(3, ws >> 1), 0, Math.PI * 2, 0, Math.PI / 2)), color, opts, r, r, r);
  }
  /** Satteldach: Dreiecksprisma, First läuft entlang z. */
  prism(w, h, d, color, opts) { return this._add(cached('prism', unitPrism), color, opts, w, h, d); }
  pyramid(w, h, d, color, opts) { return this._add(cached('pyr', unitPyramid), color, opts, w, h, d); }
  /** Ring (zentriert, liegt in der XZ-Ebene). arc < TAU ergibt einen Bogen. */
  torus(R, r, color, opts) {
    const sr = (opts && opts.seg) || 16, st = (opts && opts.segT) || 6, arc = (opts && opts.arc) || Math.PI * 2;
    const g = cached(`tor:${Math.round((r / R) * 1000)}:${sr}:${st}:${Math.round(arc * 100)}`, () => new THREE.TorusGeometry(1, r / R, st, sr, arc).rotateX(Math.PI / 2));
    return this._add(g, color, opts, R, R, R);
  }
  /** Balken mit quadratischem Querschnitt von Punkt a nach Punkt b ([x,y,z]). */
  beam(a, b, w, color, opts) {
    _v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _v.length();
    if (len < 1e-5) return this;
    _q.setFromUnitVectors(_Y, _v.divideScalar(len));
    this.push();
    this.top.multiply(_m.compose(_p.set(a[0], a[1], a[2]), _q, _s.set(1, 1, 1)));
    this.box(w, len, (opts && opts.depth) || w, color, opts ? { ...opts, at: undefined, rot: undefined } : undefined);
    return this.pop();
  }
  /** Runder Stab von a nach b. */
  rod(a, b, r, seg, color, opts) {
    _v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _v.length();
    if (len < 1e-5) return this;
    _q.setFromUnitVectors(_Y, _v.divideScalar(len));
    this.push();
    this.top.multiply(_m.compose(_p.set(a[0], a[1], a[2]), _q, _s.set(1, 1, 1)));
    this.cyl(r, r, len, seg, color, opts ? { ...opts, at: undefined, rot: undefined } : undefined);
    return this.pop();
  }
  /** Freies Viereck aus vier Punkten (gegen den Uhrzeigersinn von vorn). */
  quad(a, b, c, d, color, opts) { return this._add(polyGeo([[a, b, c, d]]), color, opts); }
  tri(a, b, c, color, opts) { return this._add(polyGeo([[a, b, c]]), color, opts); }
  /** Rotationskörper: profile = [[radius, y], ...] von unten nach oben. */
  lathe(profile, seg, color, opts) {
    const g = new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(p[0], p[1])), seg);
    g.computeBoundingBox();
    return this._add(g, color, opts);
  }
  /** Umriss in der XY-Ebene ([[x,y],...], gegen den Uhrzeigersinn) mit Tiefe entlang z, mittig. holes = Liste weiterer Umrisse. */
  extrude(outline, depth, color, opts, holes) {
    const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p[0], p[1])));
    if (holes) for (const h of holes) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p[0], p[1]))));
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -depth / 2);
    g.computeBoundingBox();
    return this._add(g, color, opts);
  }
  /** Beliebige BufferGeometry (braucht position, am besten auch normal). */
  geo(geometry, color, opts) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    return this._add(geometry, color, opts);
  }

  _add(g, color, opts, sx = 1, sy = 1, sz = 1) {
    const o = opts || {};
    const part = o.glow ? this.parts.glow : o.smooth ? this.parts.smooth : o.double ? this.parts.double : this.parts.lit;
    // lokale Matrix: Stapel * T * R * S(optional) * S(Grundmaß)
    _m2.copy(this.top);
    if (o.at || o.rot || o.scale != null) {
      const at = o.at || [0, 0, 0], rot = o.rot || [0, 0, 0];
      const sc = o.scale == null ? [1, 1, 1] : typeof o.scale === 'number' ? [o.scale, o.scale, o.scale] : o.scale;
      _q.setFromEuler(_e.set(rot[0], rot[1], rot[2], 'XYZ'));
      _m2.multiply(_m.compose(_p.set(at[0], at[1], at[2]), _q, _s.set(sc[0], sc[1], sc[2])));
    }
    _m2.multiply(_m.makeScale(sx, sy, sz));
    _n3.getNormalMatrix(_m2);
    const flip = _m2.determinant() < 0;
    const P = g.attributes.position, N = g.attributes.normal, I = g.index;
    const grad = Array.isArray(color);
    const c0 = col(grad ? color[0] : color), c1 = grad ? col(color[1]) : null;
    const k = o.glow ? (o.glow === true ? 1 : o.glow) : 1;
    let y0 = 0, yr = 1;
    if (grad) {
      const bb = g.boundingBox || (g.computeBoundingBox(), g.boundingBox);
      y0 = bb.min.y; yr = Math.max(1e-6, bb.max.y - bb.min.y);
    }
    const base = part.count;
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i);
      const t = grad ? (_v.y - y0) / yr : 0;
      _v.applyMatrix4(_m2);
      part.pos.push(_v.x, _v.y, _v.z);
      if (N) _n.fromBufferAttribute(N, i).applyMatrix3(_n3).normalize(); else _n.set(0, 1, 0);
      if (flip) _n.negate();
      part.nrm.push(_n.x, _n.y, _n.z);
      if (grad) part.col.push((c0.r + (c1.r - c0.r) * t) * k, (c0.g + (c1.g - c0.g) * t) * k, (c0.b + (c1.b - c0.b) * t) * k);
      else part.col.push(c0.r * k, c0.g * k, c0.b * k);
    }
    const n = I ? I.count : P.count;
    for (let i = 0; i < n; i += 3) {
      const a = I ? I.getX(i) : i, b = I ? I.getX(i + 1) : i + 1, c = I ? I.getX(i + 2) : i + 2;
      if (flip) part.idx.push(base + a, base + c, base + b); else part.idx.push(base + a, base + b, base + c);
    }
    part.count += P.count;
    return this;
  }

  /** Anzahl Dreiecke bisher. */
  get tris() {
    let n = 0;
    for (const p of Object.values(this.parts)) n += p.idx.length / 3;
    return n;
  }

  /**
   * Erzeugt die Meshes. Ergebnis: THREE.Group mit bis zu vier Kindern (name: lit | smooth | double | glow).
   * Geometrien gehören dem Aufrufer (disposeTree räumt sie ab), Materialien sind gemeinsam und bleiben.
   */
  build(name = '') {
    const group = new THREE.Group();
    group.name = name;
    let tris = 0;
    for (const [key, part] of Object.entries(this.parts)) {
      if (!part.count) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(part.nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(part.col, 3));
      g.setIndex(part.count > 65535 ? new THREE.Uint32BufferAttribute(part.idx, 1) : new THREE.Uint16BufferAttribute(part.idx, 1));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, MAT[key]);
      mesh.name = key;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      tris += part.idx.length / 3;
    }
    group.userData.tris = tris;
    return group;
  }
}

// ───────────────────────────── Instanzen ─────────────────────────────
/**
 * Viele Kopien eines Builder-Modells mit je einem Zeichenaufruf pro Teil.
 *   const inst = new Instances(proto, 500);  inst.set(i, matrix, farbe?);  inst.commit();  scene.add(inst.group);
 * Die Instanzfarbe multipliziert sich mit den Vertexfarben (weiß = unverändert).
 */
export class Instances {
  constructor(proto, count, { dynamic = false } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'inst:' + (proto.name || '');
    this.meshes = [];
    this.count = count;
    for (const m of proto.children) {
      const im = new THREE.InstancedMesh(m.geometry, m.material, count);
      im.name = m.name;
      if (dynamic) im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.meshes.push(im);
      this.group.add(im);
    }
  }
  set(i, matrix, color) {
    for (const m of this.meshes) {
      m.setMatrixAt(i, matrix);
      if (color) m.setColorAt(i, color);
    }
  }
  setCount(n) { for (const m of this.meshes) m.count = n; }
  commit() {
    for (const m of this.meshes) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }
}

// ───────────────────────────── Lichterketten (Punkte mit Schein) ─────────────────────────────
let _lightMat = null;
function lightMaterial(own = false) {
  if (_lightMat && !own) return _lightMat;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: UNI.uTime, uPx: UNI.uPx, uFogDensity: UNI.uFogDensity, uGlow: UNI.uGlow, uLevel: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 color; attribute vec4 lp; // lp = (Größe in m, Phase, Funkelstärke, Tempo)
      uniform float uTime, uPx, uFogDensity, uGlow, uLevel;
      varying vec3 vCol;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = -mv.z;
        float tw = 1.0 - lp.z * (0.5 + 0.5 * sin(uTime * lp.w + lp.y * 6.2831));
        float fog = exp(-uFogDensity * uFogDensity * d * d);
        float px = lp.x * uPx / max(d, 0.1);
        // sehr kleine Punkte nicht verschwinden lassen, sondern abdunkeln
        float fade = clamp(px / 1.6, 0.25, 1.0);
        gl_PointSize = clamp(px, 1.6, 96.0);
        vCol = color * tw * fog * fade * uGlow * uLevel;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = dot(p, p);
        if (r > 1.0) discard;
        float a = exp(-r * 3.2);
        gl_FragColor = vec4(vCol * a * 1.6, 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  if (!own) { mat.userData.shared = true; _lightMat = mat; }
  return mat;
}

/**
 * Leuchtpunkte für Lichterketten, Sterne, Stadtlichter. EIN Zeichenaufruf für beliebig viele Punkte.
 * list: Array aus { x, y, z, color?: Hex, size?: m, twinkle?: 0..1, speed?: number }
 * defaults: { color, size (Durchmesser in m, Standard 0.35), twinkle (0 = ruhig), speed, intensity,
 *             dimmable (true = eigene Helligkeit: danach pts.userData.level.value = 0..1 setzen, z. B. für Stromausfall) }
 * Leuchtflächen aus dem Builder dimmt man so: mesh.material = MAT.glow.clone(); mesh.material.color.setScalar(k);
 */
export function lightPoints(list, defaults = {}) {
  const n = list.length;
  const pos = new Float32Array(n * 3), colr = new Float32Array(n * 3), lp = new Float32Array(n * 4);
  const dc = defaults.color ?? PAL.warm, ds = defaults.size ?? 0.35, dt = defaults.twinkle ?? 0.25, dsp = defaults.speed ?? 2.2, k = defaults.intensity ?? 1;
  for (let i = 0; i < n; i++) {
    const p = list[i];
    pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
    const c = col(p.color ?? dc);
    const ki = k * (p.intensity ?? 1);
    colr[i * 3] = c.r * ki; colr[i * 3 + 1] = c.g * ki; colr[i * 3 + 2] = c.b * ki;
    lp[i * 4] = p.size ?? ds; lp[i * 4 + 1] = ((i * 0.618034) % 1); lp[i * 4 + 2] = p.twinkle ?? dt; lp[i * 4 + 3] = (p.speed ?? dsp) * (0.7 + 0.6 * ((i * 0.37) % 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
  g.setAttribute('lp', new THREE.BufferAttribute(lp, 4));
  g.computeBoundingSphere();
  const pts = new THREE.Points(g, lightMaterial(!!defaults.dimmable));
  pts.name = 'lights';
  // dimmbar: pts.userData.level.value = 0..1 (oder darüber) regelt die Helligkeit dieser einen Lichtergruppe
  if (defaults.dimmable) pts.userData.level = pts.material.uniforms.uLevel;
  return pts;
}

/** Punkte entlang einer durchhängenden Kette zwischen a und b ([x,y,z]); sag = Durchhang in m. Ergebnis: Liste für lightPoints. */
export function chainPoints(a, b, count, sag = 1, extra = {}) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    out.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), z: a[2] + (b[2] - a[2]) * t, ...extra });
  }
  return out;
}

// ───────────────────────────── Texturen ─────────────────────────────
/** Zeichnet in ein Canvas und liefert eine sRGB-Textur. draw(ctx, w, h) */
export function canvasTex(w, h, draw, { repeat = false, filter = true } = {}) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (!filter) { tex.magFilter = THREE.NearestFilter; }
  return tex;
}

let _poolTex = null;
/** Weicher Lichtfleck am Boden (additiv). Liegt flach, Mitte im Ursprung. intensity ~0.3–1.2 */
export function lightPool(radius, color = PAL.warm, intensity = 0.6) {
  if (!_poolTex) {
    _poolTex = canvasTex(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    });
  }
  const mat = new THREE.MeshBasicMaterial({ map: _poolTex, color: col(color).clone().multiplyScalar(intensity), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: true });
  const mesh = new THREE.Mesh(cached('pool', () => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)), mat);
  mesh.scale.setScalar(radius);
  mesh.position.y = 0.06;
  mesh.renderOrder = 2;
  mesh.name = 'pool';
  return mesh;
}

/**
 * Schild oder Banner mit Text als ebene Fläche (Breite w, Höhe h in m). Text wird ins Canvas gezeichnet.
 * opts: { bg, fg (CSS-Farben), font ('700 64px Fredoka'), glow (true = selbstleuchtend), pad, draw(ctx,w,h) für eigene Zeichnung, res (px je m) }
 */
export function sign(text, w, h, opts = {}) {
  const res = opts.res || 96;
  const cw = Math.min(1024, Math.round(w * res)), ch = Math.min(1024, Math.round(h * res));
  const tex = canvasTex(cw, ch, (c) => {
    if (opts.bg !== null) { c.fillStyle = opts.bg || '#f3e9d2'; c.fillRect(0, 0, cw, ch); }
    if (opts.draw) opts.draw(c, cw, ch);
    if (text) {
      c.fillStyle = opts.fg || '#14213d';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      let size = Math.round(ch * (opts.size || 0.56));
      const fam = opts.family || 'Fredoka, "Trebuchet MS", sans-serif';
      const weight = opts.weight || 700;
      c.font = `${weight} ${size}px ${fam}`;
      const max = cw * (1 - 2 * (opts.pad ?? 0.08));
      const mw = c.measureText(text).width;
      if (mw > max) { size = Math.floor((size * max) / mw); c.font = `${weight} ${size}px ${fam}`; }
      c.fillText(text, cw / 2, ch / 2 + size * 0.04);
    }
  });
  const mat = opts.glow
    ? new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide, transparent: opts.bg === null, color: new THREE.Color().setScalar(opts.glow === true ? 1 : opts.glow) })
    : new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, transparent: opts.bg === null });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.name = 'sign:' + text;
  return mesh;
}

// ───────────────────────────── Aufräumen ─────────────────────────────
/** Entfernt ein Objekt aus der Szene und gibt Geometrien, eigene Materialien und Texturen frei. */
export function disposeTree(obj) {
  if (!obj) return;
  obj.traverse((o) => {
    if (o.geometry && !_isCachedGeo(o.geometry)) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (m.userData && m.userData.shared) continue;
      if (m.map && m.map !== _poolTex) m.map.dispose();
      m.dispose();
    }
  });
  if (obj.parent) obj.parent.remove(obj);
}
function _isCachedGeo(g) {
  for (const c of _geoCache.values()) if (c === g) return true;
  return false;
}

/** Zählt Dreiecke und Zeichenaufrufe eines Teilbaums (für das Leistungsbudget). */
export function stats(obj) {
  let tris = 0, calls = 0;
  obj.traverse((o) => {
    if (!o.visible) return;
    if (o.isMesh || o.isPoints) {
      calls++;
      const g = o.geometry;
      const n = g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
      tris += o.isPoints ? 0 : n * (o.isInstancedMesh ? o.count : 1);
    }
  });
  return { tris: Math.round(tris), calls };
}
