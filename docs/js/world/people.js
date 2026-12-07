// Figurenmenge: viele kleine, rundliche Menschen mit wenigen Zeichenaufrufen.
// Jede Figur besteht aus fünf instanzierten Teilen (Rumpf, Kopf, Mütze, Arme, Beine). Egal wie viele Figuren: fünf Zeichenaufrufe.
// Runder Kopf mit Augen, Nase und Haaren, Bommelmütze mit Umschlag, Jacke mit Schal, Fäustlinge, Stiefel – weich schattiert.
// Zwei Detailstufen: 'lo' (Standard, Marktbesucher, rund 230 Dreiecke) und 'hi' (Fahrgäste im Schlitten, rund 640 Dreiecke).
// Jedes Teil trägt zwei Instanzfarben (Hauptfarbe, Zweitfarbe) und feste Farben (Augen, Bommel, Stiefel) –
// dafür bekommt das Lambert-Material einen kleinen Zusatz im Vertex-Shader.
//
// Schnittstelle wie world/greybox.js (Crowd), zusätzlich:
//   f[i].seat     true = sitzt auf einem Sitz: Jubeln, Ducken und Winken dann im Sitzen; 'dangle' hängt am Bügel vorn am Sitz
//   f[i].tiltX/Z  Neigung um die x- bzw. z-Achse der Menge (Bogenmaß), z. B. für die Seitenlage im Schlitten
//   f[i].shake    0..1 Zittern, die Mütze wackelt
//   f[i].hatOn    trägt die Mütze (popHat nimmt sie ab, setHat(i, true) setzt sie wieder auf)
//   f[i].free     Merker für Besitzer (der Schlitten lässt solche Figuren in Ruhe), die Menge selbst wertet ihn nicht aus
//   crowd.setHat(i, on) · crowd.lieDown(i) (hinfallen ohne Hechtsprung) · crowd.setColors(i, { jacket, hat, skin, hair, pants })
//   new Crowd(n, { rng, self, detail })  self = 0..0,3 etwas Eigenleuchten (für die Fahrgäste im Schlitten), Standard 0;
//                                        detail = 'lo' (Standard) | 'hi' (nah gezeigte Figuren)
//
// Bezugspunkt f (x, y, z): Füße bei 'stand', 'cheer', 'duck', 'wave', 'lie'; Sitzfläche bei 'sit' (und bei allem mit f.seat);
// bei 'dangle' greifen die Hände 2,05 m über f (mit f.seat: am Bügel 0,42 m vor und 0,22 m über der Sitzfläche).
import * as THREE from 'three';
import { PAL, polyGeo, col, disposeTree } from '../core/build.js';

// Maße einer Figur bei Größe 1 (m)
const LEG = 0.52, TORSO = 0.56, HEAD_H = 0.42;
const SX = 0.25, SY = 0.47, HX = 0.105, ARM = 0.52;
const FLY = 4; // so viele Mützen können gleichzeitig durch die Luft fliegen
const PI = Math.PI;

const PANTS = [0x26304a, 0x34363e, 0x4a3a2c, 0x1d2840, 0x3b4a5e, 0x51443a];
const HAIR = [0x2a1a10, 0x5a3a1e, 0xd2a85a, 0x8a3a1a, 0x9a9a9a, 0x15120f, 0x6b4a2e];
const EYE = 0x17110d, POM = 0xf6f2ea, BOOT = 0x2e231c, MOUTH = 0x7a2e26, BUTTON = 0xeadfc6, GLINT = 0xffffff;

// ───────────────────────────── Material: Vertexfarbe × (Hauptfarbe | Zweitfarbe | fest) ─────────────────────────────
const _mats = new Map();
function crowdMaterial(self = 0) {
  if (_mats.has(self)) return _mats.get(self);
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 iC1;\nattribute vec3 iC2;\nattribute float aSel;')
      .replace('#include <color_vertex>', '#include <color_vertex>\n\tvColor.rgb *= aSel < 0.5 ? iC1 : ( aSel < 1.5 ? iC2 : vec3( 1.0 ) );');
    // optional etwas Eigenleuchten (Fahrgäste im Schlitten, damit sie nachts lesbar bleiben)
    if (self > 0) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * ' + self.toFixed(3) + ';');
  };
  m.customProgramCacheKey = () => 'nm-crowd-2-' + self.toFixed(3);
  m.userData.shared = true;
  _mats.set(self, m);
  return m;
}

// ───────────────────────────── Grundformen (weich schattiert) ─────────────────────────────
const _M4 = new THREE.Matrix4(), _E = new THREE.Euler(), _Q = new THREE.Quaternion(), _V1 = new THREE.Vector3(), _V2 = new THREE.Vector3(), _ONE = new THREE.Vector3(1, 1, 1);
const _mix = new THREE.Color(), _mix2 = new THREE.Color();
const mixHex = (a, b, t) => _mix.setHex(a).lerp(_mix2.setHex(b), Math.max(0, Math.min(1, t))).getHex();
const cl01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Umschlag der Mütze: helle Strickfarbe passend zur Mütze. */
const _cuff = new Map();
const cuffOf = (hat) => { let c = _cuff.get(hat); if (c == null) { c = mixHex(hat, 0xf4ecdc, 0.6); _cuff.set(hat, c); } return c; };

/** Sammelt Dreiecke mit Normalen, Vertexfarbe und Farbwahl (aSel: 0 = Hauptfarbe, 1 = Zweitfarbe, 2 = fest). */
class Part3 {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.sel = []; }
  /** Geometrie übernehmen (wird verbraucht). paint(c, v) → [Farbe, Wahl, Helligkeit]; c = Flächenmitte, v = Ecke. */
  add(geo, paint) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const P = g.attributes.position.array, N = g.attributes.normal.array;
    const c = [0, 0, 0], v = [0, 0, 0];
    for (let i = 0; i < P.length; i += 9) {
      const ux = P[i + 3] - P[i], uy = P[i + 4] - P[i + 1], uz = P[i + 5] - P[i + 2], wx = P[i + 6] - P[i], wy = P[i + 7] - P[i + 1], wz = P[i + 8] - P[i + 2];
      const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
      if (cx * cx + cy * cy + cz * cz < 1e-14) continue; // entartete Dreiecke an den Polen weglassen
      c[0] = (P[i] + P[i + 3] + P[i + 6]) / 3; c[1] = (P[i + 1] + P[i + 4] + P[i + 7]) / 3; c[2] = (P[i + 2] + P[i + 5] + P[i + 8]) / 3;
      for (let k = 0; k < 9; k += 3) {
        v[0] = P[i + k]; v[1] = P[i + k + 1]; v[2] = P[i + k + 2];
        const r = paint(c, v), cc = col(r[0]), br = r[2] ?? 1;
        this.pos.push(v[0], v[1], v[2]);
        this.nrm.push(N[i + k], N[i + k + 1], N[i + k + 2]);
        this.col.push(cc.r * br, cc.g * br, cc.b * br);
        this.sel.push(r[1]);
      }
    }
    if (g !== geo) g.dispose();
    geo.dispose();
    return this;
  }
  get tris() { return this.pos.length / 9; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSel', new THREE.Float32BufferAttribute(this.sel, 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Drehkörper um y: profile [[r, y], ...] von UNTEN nach OBEN, Querschnitt elliptisch (sx, sz). */
function latheG(profile, seg, sx = 1, sz = 1, at = [0, 0, 0]) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  g.applyMatrix4(_M4.makeScale(sx, 1, sz));
  g.translate(at[0], at[1], at[2]);
  return g;
}
/** Ellipsoid mit Radien r = [rx, ry, rz] an at, optional gedreht. */
function ellG(r, ws, hs, at, rot) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  g.applyMatrix4(_M4.compose(_V1.set(at[0], at[1], at[2]), _Q.setFromEuler(_E.set(...(rot || [0, 0, 0]))), _V2.set(r[0], r[1], r[2])));
  return g;
}
/** Kleiner Körper aus einem Ikosaeder bzw. Oktaeder (billig und rund genug für Bommel und Nasen). */
function polyG(kind, r, at) {
  const g = kind === 'oct' ? new THREE.OctahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, 0);
  const P = g.attributes.position, N = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) { _V1.fromBufferAttribute(P, i).normalize(); N[i * 3] = _V1.x; N[i * 3 + 1] = _V1.y; N[i * 3 + 2] = _V1.z; }
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.applyMatrix4(_M4.compose(_V1.set(at[0], at[1], at[2]), _Q.identity(), _V2.set(r[0], r[1], r[2])));
  return g;
}
/** Flache Scheibe mit n Ecken (Augen, Knöpfe): Mitte p, Außennormale nrm, Halbachsen rx (quer) und ry (hoch). */
function discG(n, p, nrm, rx, ry) {
  const ring = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * PI * 2 + PI / 2; ring.push([Math.cos(a) * rx, Math.sin(a) * ry]); }
  const pos = [], nr = [];
  for (let i = 1; i < n - 1; i++) for (const k of [0, i, i + 1]) { pos.push(ring[k][0], ring[k][1], 0); nr.push(0, 0, 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
  _V2.set(nrm[0], nrm[1], nrm[2]).normalize();
  g.applyMatrix4(_M4.compose(_V1.set(p[0], p[1], p[2]), _Q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _V2), _ONE));
  return g;
}
/** Dünner Streifen entlang pts ([x, y] in der Gesichtsebene), auf eine Fläche projiziert: surf(x, y) → { p, n }. */
function stripG(pts, w, surf) {
  const pos = [], nr = [], L = [], U = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    L.push(surf(pts[i][0] + ty * w, pts[i][1] - tx * w));
    U.push(surf(pts[i][0] - ty * w, pts[i][1] + tx * w));
  }
  const put = (q) => { pos.push(...q.p); nr.push(...q.n); };
  for (let i = 0; i < pts.length - 1; i++) { put(L[i]); put(L[i + 1]); put(U[i + 1]); put(L[i]); put(U[i + 1]); put(U[i]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
  return g;
}
/** Freie Dreiecke (gegen den Uhrzeigersinn von außen) mit einer gemeinsamen Normalen. */
function trisG(list, nrm) {
  const pos = [], nr = [];
  for (const t of list) for (const p of t) { pos.push(...p); nr.push(...nrm); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
  return g;
}

// Kopf: Ellipsoid über dem Hals (Ursprung des Kopfes = Hals, oben bei HEAD_H)
const HC = [0, 0.205, 0.012], HRAD = [0.205, 0.215, 0.2];
/** Punkt auf der Gesichtsfläche zu (x, y) samt Normale, 3 mm davor. */
function faceAt(x, y, off = 0.003) {
  const u = (x - HC[0]) / HRAD[0], v = (y - HC[1]) / HRAD[1];
  const w = Math.sqrt(Math.max(0, 1 - u * u - v * v));
  const z = HC[2] + HRAD[2] * w;
  const n = new THREE.Vector3(u / HRAD[0], v / HRAD[1], w / HRAD[2]).normalize();
  return { p: [x + n.x * off, y + n.y * off, z + n.z * off], n: n.toArray() };
}

const _bases = new Map();
/** Die fünf Grundgeometrien je Detailstufe (einmal gebaut, je Menge kopiert). */
function baseGeos(detail = 'lo') {
  let B = _bases.get(detail);
  if (B) return B;
  const hi = detail === 'hi';
  const q = (h, l) => (hi ? h : l);

  // Rumpf: Winterjacke (unten etwas dunkler), Schal um den Hals in der Zweitfarbe, Schalende vorn
  const torso = new Part3();
  const tp = hi
    ? [[0, -0.075], [0.19, -0.065], [0.226, 0.16], [0.205, 0.4], [0.17, 0.465], [0.165, 0.54], [0.08, 0.6]]
    : [[0.2, -0.07], [0.226, 0.2], [0.17, 0.47], [0.07, 0.6]];
  torso.add(latheG(tp, q(7, 6), 1, 0.78), (c, v) => (c[1] > 0.45 ? [0xffffff, 1, 1] : [0xffffff, 0, 0.8 + 0.2 * cl01((v[1] + 0.07) / 0.3)]));
  const T0 = [[0.035, 0.47, 0.152], [0.115, 0.47, 0.15]], T1 = [[0.05, 0.36, 0.178], [0.13, 0.36, 0.172]], T2 = [[0.06, 0.25, 0.182], [0.14, 0.25, 0.176]];
  torso.add(trisG([[T1[0], T1[1], T0[1]], [T1[0], T0[1], T0[0]], [T2[0], T2[1], T1[1]], [T2[0], T1[1], T1[0]]], [0, 0.15, 0.99]), () => [0xffffff, 1, 0.92]);
  const rAt = (y) => { for (let i = 0; i < tp.length - 1; i++) if (y <= tp[i + 1][1]) return tp[i][0] + ((tp[i + 1][0] - tp[i][0]) * (y - tp[i][1])) / (tp[i + 1][1] - tp[i][1]); return 0.1; };
  if (hi) for (const by of [0.06, 0.17, 0.28]) torso.add(discG(5, [-0.02, by, rAt(by) * 0.78 + 0.002], [0, 0.05, 1], 0.017, 0.017), () => [BUTTON, 2]);

  // Kopf: rundes Gesicht, Haare hinten und oben, Augen, Nase; fein: Ohren, Brauen, Lächeln, rote Wangen
  const head = new Part3();
  head.add(ellG(HRAD, q(9, 7), q(6, 4), HC), (c, v) => {
    const nx = (c[0] - HC[0]) / HRAD[0], ny = (c[1] - HC[1]) / HRAD[1], nz = (c[2] - HC[2]) / HRAD[2];
    if (ny > 0.62 || (nz < 0.3 && ny > -0.38)) return [0xffffff, 1];
    if (!hi) return [0xffffff, 0];
    const ch = Math.exp(-((Math.abs(v[0]) - 0.115) ** 2 + (v[1] - 0.15) ** 2) / 0.0022);
    return [mixHex(0xffffff, 0xffb3a6, ch * 0.9), 0];
  });
  for (const sx of [-1, 1]) {
    const e = faceAt(0.072 * sx, 0.218, 0.002);
    head.add(discG(q(6, 4), e.p, e.n, 0.021, 0.03), () => [EYE, 2]);
    if (hi) {
      const g = faceAt(0.072 * sx + 0.008, 0.229, 0.004);
      head.add(discG(4, g.p, g.n, 0.007, 0.008), () => [GLINT, 2, 1.3]);
      head.add(stripG([[0.045 * sx, 0.252], [0.075 * sx, 0.262], [0.105 * sx, 0.256]].sort((a, b) => a[0] - b[0]), 0.008, (x, y) => faceAt(x, y, 0.003)), () => [0xffffff, 1, 0.85]);
      head.add(ellG([0.032, 0.058, 0.045], 4, 3, [0.2 * sx, 0.195, 0.0]), () => [0xffe0d4, 0]);
    }
  }
  if (hi) head.add(stripG([-0.05, -0.025, 0, 0.025, 0.05].map((x) => [x, 0.128 + 0.018 * (x / 0.05) ** 2]), 0.0065, (x, y) => faceAt(x, y, 0.003)), () => [MOUTH, 2]);
  const np = faceAt(0, 0.17, -0.012);
  if (hi) head.add(ellG([0.042, 0.038, 0.04], 5, 3, np.p), () => [0xffc8b8, 0]);
  else head.add(polyG('oct', [0.04, 0.036, 0.04], np.p), () => [0xffc8b8, 0]);

  // Bommelmütze: Umschlag (Zweitfarbe), runde Kuppel, dicker Bommel
  const hat = new Part3();
  const hp = hi
    ? [[0.205, -0.145], [0.228, -0.135], [0.228, -0.07], [0.2, -0.045], [0.17, 0.06], [0.09, 0.115], [0, 0.128]]
    : [[0.222, -0.14], [0.226, -0.07], [0.17, 0.06], [0, 0.125]];
  hat.add(latheG(hp, q(7, 6), 1, 1),(c) => (c[1] < -0.055 ? [0xffffff, 1] : [0xffffff, 0, 0.88 + 0.12 * cl01((c[1] + 0.05) / 0.15)]));
  if (hi) hat.add(ellG([0.085, 0.08, 0.085], 6, 4, [0, 0.17, 0]), () => [POM, 2]);
  else hat.add(polyG('ico', [0.09, 0.085, 0.09], [0, 0.165, 0]), () => [POM, 2]);

  // Arm: Ärmel (Jacke) mit rundem Schulteransatz, Fäustling (Zweitfarbe)
  const arm = new Part3();
  const ap = hi
    ? [[0, -0.535], [0.055, -0.505], [0.068, -0.44], [0.064, -0.375], [0.076, -0.05], [0.058, 0.045], [0, 0.072]]
    : [[0, -0.53], [0.064, -0.46], [0.062, -0.38], [0.07, 0.005], [0, 0.065]];
  arm.add(latheG(ap, q(5, 4)), (c, v) => (c[1] < -0.38 ? [0xffffff, 1] : [0xffffff, 0, 0.9 + 0.1 * cl01((v[1] + 0.4) / 0.45)]));

  // Bein: Hose, darunter Stiefel (fest), fein mit Stiefelspitze
  const leg = new Part3();
  const lp = hi
    ? [[0, -0.525], [0.085, -0.51], [0.094, -0.44], [0.093, -0.345], [0.083, -0.335], [0.092, 0.06]]
    : [[0, -0.525], [0.09, -0.49], [0.083, -0.34], [0.092, 0.06]];
  leg.add(latheG(lp, q(5, 4)), (c, v) => (c[1] < -0.337 ? [BOOT, 2] : [0xffffff, 0, 0.85 + 0.15 * cl01((v[1] + 0.34) / 0.4)]));
  if (hi) leg.add(ellG([0.078, 0.05, 0.1], 5, 3, [0, -0.485, 0.05]), () => [BOOT, 2]);

  B = { torso: torso.geometry(), head: head.geometry(), hat: hat.geometry(), arm: arm.geometry(), leg: leg.geometry(),
    tris: { torso: torso.tris, head: head.tris, hat: hat.tris, arm: arm.tris, leg: leg.tris } };
  _bases.set(detail, B);
  return B;
}

// ───────────────────────────── Hilfsobjekte (keine Speicheranforderungen je Frame) ─────────────────────────────
const _mRoot = new THREE.Matrix4(), _mHead = new THREE.Matrix4(), _mL = new THREE.Matrix4(), _mW = new THREE.Matrix4(), _mZero = new THREE.Matrix4().makeScale(0, 0, 0);
const _q = new THREE.Quaternion(), _qT = new THREE.Quaternion(), _qY = new THREE.Quaternion(), _qTY = new THREE.Quaternion(), _qL = new THREE.Quaternion();
const _e = new THREE.Euler(), _v = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
const _Y = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
const NP = 18; // Zahl der Haltungswerte
// Indizes der Haltungswerte
const RY = 0, RF = 1, PIT = 2, ROL = 3, YAW = 4, HP = 5, HY = 6, HR = 7, ALR = 8, ALS = 9, ARR = 10, ARS = 11, LLR = 12, LLS = 13, LRR = 14, LRS = 15, SQ = 16, HT = 17;
const _T = new Float32Array(NP);

function setLocal(out, x, y, z, rx, ry, rz, order) {
  _qL.setFromEuler(_e.set(rx, ry, rz, order));
  return out.compose(_p.set(x, y, z), _qL, _one);
}
const ease3 = (u) => 1 - (1 - u) ** 3;

/**
 * Viele Figuren mit fünf Zeichenaufrufen. Schnittstelle siehe Kopf dieser Datei und world/greybox.js.
 */
export class Crowd {
  constructor(count, { rng = null, self = 0, detail = 'lo' } = {}) {
    this.count = count;
    this._self = self;
    this._detail = detail === 'hi' ? 'hi' : 'lo';
    this.group = new THREE.Group();
    this.group.name = 'crowd';
    this.f = [];
    this._time = 0;
    this._frame = 0;
    const rnd = rng ? () => rng.next() : Math.random;
    const pick = (arr) => arr[(rnd() * arr.length) | 0];
    for (let i = 0; i < count; i++) {
      const jacket = pick(PAL.jackets);
      let hat = pick(PAL.jackets);
      if (hat === jacket) hat = PAL.jackets[(PAL.jackets.indexOf(jacket) + 3) % PAL.jackets.length];
      this.f.push({
        x: 0, y: 0, z: 0, yaw: 0, pose: 'stand', visible: true, jacket, hat, skin: pick(PAL.skin), hair: pick(HAIR), pants: pick(PANTS),
        s: 0.88 + rnd() * 0.24, seat: false, tiltX: 0, tiltZ: 0, shake: 0, hatOn: true, free: false,
        _ph: rnd() * PI * 2, _tm: 0.85 + rnd() * 0.3, _dive: -1, _dd: 0, _P: new Float32Array(NP), _snap: true, _hz: false, _cj: -1, _ch: -1, _cs: -1, _chair: -1, _cp: -1,
      });
    }
    this._head = new Float32Array(count * 3);
    this._hatM = new Float32Array(count * 16);
    this._flying = [];
    if (count > 0) this._buildMeshes();
  }

  _buildMeshes() {
    const B = baseGeos(this._detail), mat = crowdMaterial(this._self), n = this.count;
    const make = (base, inst, name) => {
      const g = base.clone();
      g.setAttribute('iC1', new THREE.InstancedBufferAttribute(new Float32Array(inst * 3), 3));
      g.setAttribute('iC2', new THREE.InstancedBufferAttribute(new Float32Array(inst * 3), 3));
      const m = new THREE.InstancedMesh(g, mat, inst);
      m.name = name;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      for (let k = 0; k < inst; k++) m.setMatrixAt(k, _mZero);
      this.group.add(m);
      return m;
    };
    this._torso = make(B.torso, n, 'torso');
    this._headM = make(B.head, n, 'head');
    this._hat = make(B.hat, n + FLY, 'hat');
    this._arm = make(B.arm, n * 2, 'arms');
    this._leg = make(B.leg, n * 2, 'legs');
    this._meshes = [this._torso, this._headM, this._hat, this._arm, this._leg];
    for (let k = 0; k < FLY; k++) {
      const proxy = new THREE.Object3D();
      proxy.name = 'flying-hat';
      proxy.visible = false;
      this.group.add(proxy);
      this._flying.push({ on: false, life: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), q: new THREE.Quaternion(), spin: new THREE.Vector3(), sc: 1, proxy });
    }
  }

  // ───────── Schnittstelle ─────────
  place(i, x, y, z, yaw = 0) {
    const f = this.f[i];
    f.x = x; f.y = y; f.z = z; f.yaw = yaw;
    if (f.pose === 'lie') { f.pose = 'stand'; f._dive = -1; }
    f._P[RF] = 0;
    return this;
  }
  pose(i, name) {
    const f = this.f[i];
    if (name === f.pose) return this;
    if (name === 'lie') { this.lieDown(i); return this; }
    if (f.pose === 'lie') this._commitDive(f);
    f.pose = name;
    return this;
  }
  /** Hechtsprung in Richtung (dirX, dirZ) der Menge, danach flach liegen bleiben. */
  dive(i, dirX, dirZ) {
    const f = this.f[i];
    if (f.pose === 'lie') return;
    const len = Math.hypot(dirX, dirZ);
    if (len > 1e-4) f.yaw = Math.atan2(dirX, dirZ);
    f.pose = 'lie';
    f._dive = 0;
    f._dd = 1.75;
  }
  /** Ohne Anlauf flach hinfallen (Blickrichtung bleibt). */
  lieDown(i) {
    const f = this.f[i];
    if (f.pose === 'lie') return;
    f.pose = 'lie';
    f._dive = 0;
    f._dd = 0.25;
  }
  getUp(i) { this.pose(i, 'stand'); }
  hide(i) { this.f[i].visible = false; }
  show(i) { this.f[i].visible = true; }
  setHat(i, on) { this.f[i].hatOn = !!on; }
  setColors(i, c = {}) { Object.assign(this.f[i], c); }

  /** Mütze fliegt im Bogen davon. Rückgabe: Object3D, das der fliegenden Mütze folgt, oder null. */
  popHat(i) {
    const f = this.f[i];
    if (!f || !f.visible || !f.hatOn || !this._hat) return null;
    const slot = this._flying.find((h) => !h.on) || this._flying.reduce((a, b) => (a.life < b.life ? a : b));
    f.hatOn = false;
    _mW.fromArray(this._hatM, i * 16);
    _mW.decompose(slot.pos, slot.q, _s);
    slot.sc = _s.y;
    const back = f.yaw + PI + (Math.random() - 0.5) * 1.6;
    const hs = 1.2 + Math.random() * 1.6;
    slot.vel.set(Math.sin(back) * hs, 4.6 + Math.random() * 1.6, Math.cos(back) * hs);
    slot.spin.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 14);
    slot.life = 1.5;
    slot.on = true;
    const k = this.count + this._flying.indexOf(slot);
    this._setColor(this._hat, k, f.hat, cuffOf(f.hat));
    slot.proxy.visible = true;
    slot.proxy.position.copy(slot.pos);
    slot.proxy.quaternion.copy(slot.q);
    return slot.proxy;
  }

  /** Kopfmitte in Weltkoordinaten. */
  worldPos(i, out = new THREE.Vector3()) {
    const f = this.f[i];
    if (f._snap) out.set(f.x, f.y + (f.pose === 'sit' || f.seat ? 0.07 + TORSO + HEAD_H / 2 : LEG + TORSO + HEAD_H / 2) * f.s, f.z);
    else out.set(this._head[i * 3], this._head[i * 3 + 1], this._head[i * 3 + 2]);
    this.group.updateWorldMatrix(true, false);
    return out.applyMatrix4(this.group.matrixWorld);
  }

  dispose() { disposeTree(this.group); }

  // ───────── Innenleben ─────────
  _setColor(mesh, k, c1, c2) {
    const a1 = mesh.geometry.attributes.iC1, a2 = mesh.geometry.attributes.iC2;
    _c.setHex(c1); a1.setXYZ(k, _c.r, _c.g, _c.b);
    _c.setHex(c2); a2.setXYZ(k, _c.r, _c.g, _c.b);
    a1.needsUpdate = true; a2.needsUpdate = true;
  }
  _syncColors(i, f) {
    this._setColor(this._torso, i, f.jacket, f.hat);
    this._setColor(this._headM, i, f.skin, f.hair);
    this._setColor(this._hat, i, f.hat, cuffOf(f.hat));
    this._setColor(this._arm, i * 2, f.jacket, f.hat);
    this._setColor(this._arm, i * 2 + 1, f.jacket, f.hat);
    this._setColor(this._leg, i * 2, f.pants, f.pants);
    this._setColor(this._leg, i * 2 + 1, f.pants, f.pants);
    f._cj = f.jacket; f._ch = f.hat; f._cs = f.skin; f._chair = f.hair; f._cp = f.pants;
  }
  /** Hechtsprung abschließen: die Figur steht dort auf, wo sie lag. */
  _commitDive(f) {
    const d = f._P[RF] * f.s;
    f.x += Math.sin(f.yaw) * d; f.z += Math.cos(f.yaw) * d;
    f._P[RF] = 0;
    f._dive = -1;
  }

  /** Zielhaltung der Figur in _T schreiben. */
  _target(f, t) {
    const T = _T, ph = f._ph, tm = t * f._tm, seat = f.seat || f.pose === 'sit';
    // Grundhaltung: stehen
    T[RY] = LEG + 0.012 * Math.sin(2.4 * tm + ph); T[RF] = 0;
    T[PIT] = 0.03 * Math.sin(1.3 * tm + ph); T[ROL] = 0.025 * Math.sin(0.9 * tm + ph); T[YAW] = 0;
    T[HP] = 0.05 * Math.sin(0.5 * tm + ph); T[HY] = 0.5 * Math.sin(0.31 * tm + ph) * Math.sin(0.17 * tm + 2 * ph); T[HR] = 0.04 * Math.sin(0.7 * tm + ph);
    T[ALR] = 0.06 + 0.03 * Math.sin(2.4 * tm + ph); T[ALS] = 0.13; T[ARR] = 0.06 + 0.03 * Math.sin(2.4 * tm + ph + 1); T[ARS] = 0.13;
    T[LLR] = 0; T[LLS] = 0.04; T[LRR] = 0; T[LRS] = 0.04; T[SQ] = 1; T[HT] = 0;
    if (seat && f.pose !== 'dangle' && f.pose !== 'lie') {
      // Sitzen: Beine baumeln, Hände am Bügel
      T[RY] = 0.07; T[PIT] = -0.07 + 0.02 * Math.sin(1.1 * tm + ph);
      T[LLR] = 1.12 + 0.24 * Math.sin(3.1 * tm + ph); T[LRR] = 1.12 + 0.24 * Math.sin(3.1 * tm + ph + PI); T[LLS] = 0.1; T[LRS] = 0.1;
      T[ALR] = 0.98 + 0.05 * Math.sin(2 * tm + ph); T[ARR] = 0.98 + 0.05 * Math.sin(2 * tm + ph + 2); T[ALS] = -0.06; T[ARS] = -0.06;
    }
    switch (f.pose) {
      case 'cheer': {
        const j = Math.max(0, Math.sin(9 * tm + ph));
        T[ALR] = 2.75 + 0.22 * Math.sin(17 * tm + ph); T[ARR] = 2.75 + 0.22 * Math.sin(17 * tm + ph + 1.7); T[ALS] = 0.42; T[ARS] = 0.42;
        T[HP] = -0.28; T[HY] *= 0.3;
        if (seat) { T[RY] = 0.07 + 0.07 * j; T[LLR] = 1.25 + 0.5 * Math.sin(11 * tm + ph); T[LRR] = 1.25 + 0.5 * Math.sin(11 * tm + ph + PI); }
        else { T[RY] = LEG + 0.34 * j; T[LLR] = 0.35 * j; T[LRR] = 0.25 * j; T[LLS] = 0.1; T[LRS] = 0.1; T[SQ] = 1 + 0.06 * j; }
        break;
      }
      case 'duck': {
        const tr = 0.035 * Math.sin(41 * t + ph);
        T[ALR] = 2.5 + tr; T[ARR] = 2.5 - tr; T[ALS] = -0.34; T[ARS] = -0.34; T[HP] = 0.38; T[HY] = 0; T[ROL] = tr * 0.8;
        if (seat) { T[RY] = 0.04; T[PIT] = 0.62; T[LLR] = 0.75; T[LRR] = 0.75; T[LLS] = 0.18; T[LRS] = 0.18; }
        else { T[RY] = 0.3; T[PIT] = 0.55; T[LLR] = 1.3; T[LRR] = 1.3; T[LLS] = 0.36; T[LRS] = 0.36; T[SQ] = 0.94; }
        break;
      }
      case 'wave': {
        T[ARR] = 2.65; T[ARS] = 0.3 + 0.42 * Math.sin(10 * tm + ph); T[HR] = 0.1 * Math.sin(5 * tm + ph); T[HY] *= 0.4; T[HP] = -0.08;
        if (!seat) { T[ALR] = 0.08; T[ROL] = -0.04; }
        break;
      }
      case 'dangle': {
        // Hände oben am Griff, der Körper pendelt darunter, die Beine strampeln
        const L = SY + ARM, gf = f.seat ? 0.42 : 0, gy = f.seat ? 0.22 : 2.05;
        const sw = 0.17 * Math.sin(2.5 * tm + ph) + 0.05 * Math.sin(7.3 * tm);
        T[PIT] = sw; T[RF] = gf - L * Math.sin(sw); T[RY] = gy - L * Math.cos(sw); T[ROL] = 0.06 * Math.sin(3.1 * tm + ph);
        T[ALR] = PI; T[ARR] = PI; T[ALS] = 0.1; T[ARS] = 0.1;
        T[LLR] = 0.45 + 0.62 * Math.sin(12 * tm + ph); T[LRR] = 0.45 + 0.62 * Math.sin(12 * tm + ph + PI); T[LLS] = 0.16; T[LRS] = 0.16;
        T[HP] = -0.42; T[HY] = 0.35 * Math.sin(4 * tm + ph); T[HR] = 0;
        break;
      }
      case 'lie': this._lieTarget(f, t, tm); break;
      default: break;
    }
  }

  /** Hechtsprung: Ausholen, Flug, Aufprall mit Rutschen, dann flach liegen und mit den Beinen zappeln. */
  _lieTarget(f, t, tm) {
    const T = _T, k = f._dive, D = f._dd, ph = f._ph;
    T[YAW] = 0; T[HY] = 0; T[HR] = 0; T[ROL] = 0; T[ALS] = 0.3; T[ARS] = 0.3; T[LLS] = 0.12; T[LRS] = 0.12;
    if (k < 0.12) {
      const u = k / 0.12;
      T[RY] = LEG * (1 - 0.3 * u); T[RF] = 0; T[PIT] = 0.4 * u; T[ALR] = -0.75 * u; T[ARR] = -0.75 * u; T[ALS] = 0.15; T[ARS] = 0.15;
      T[LLR] = 0.45 * u; T[LRR] = 0.45 * u; T[SQ] = 1 - 0.14 * u; T[HP] = -0.2 * u;
    } else if (k < 0.52) {
      const u = (k - 0.12) / 0.4;
      T[RF] = D * u; T[RY] = LEG * 0.7 + (0.17 - LEG * 0.7) * u + 0.8 * 4 * u * (1 - u);
      T[PIT] = 0.4 + (1.72 - 0.4) * ease3(u); T[ALR] = -0.75 + (PI + 0.75) * Math.min(1, u * 2.2); T[ARR] = T[ALR];
      T[LLR] = 0.45 - 0.85 * u; T[LRR] = 0.45 - 0.75 * u; T[SQ] = 1.1; T[HP] = -0.6;
    } else if (k < 0.9) {
      const u = (k - 0.52) / 0.38;
      T[RF] = D + 0.38 * ease3(u); T[RY] = 0.17 + 0.07 * Math.abs(Math.sin(u * PI * 2.2)) * (1 - u);
      T[PIT] = PI / 2 + 0.16 * (1 - u) * Math.cos(u * 9); T[SQ] = 1 - 0.28 * Math.exp(-7 * u) * Math.cos(u * 11);
      T[ALR] = PI; T[ARR] = PI; T[LLR] = -0.4 + 0.5 * Math.sin(u * 14) * (1 - u); T[LRR] = -0.4 + 0.5 * Math.sin(u * 14 + 2) * (1 - u); T[HP] = -0.3;
    } else {
      // liegen bleiben: ab und zu zappeln die Beine, der Kopf schaut sich um
      const kick = Math.max(0, Math.sin(0.9 * tm + ph)) ** 6;
      T[RF] = D + 0.38; T[RY] = 0.17; T[PIT] = PI / 2; T[SQ] = 1;
      T[ALR] = PI; T[ARR] = PI; T[ALS] = 0.36 + 0.06 * Math.sin(1.3 * tm + ph); T[ARS] = T[ALS];
      T[LLR] = -0.15 - 0.85 * kick * (0.5 + 0.5 * Math.sin(13 * t)); T[LRR] = -0.15 - 0.85 * kick * (0.5 + 0.5 * Math.sin(13 * t + PI));
      T[HP] = -0.55 + 0.1 * Math.sin(0.8 * tm + ph); T[HY] = 0.3 * Math.sin(0.5 * tm + ph);
    }
  }

  update(dt, time) {
    if (!this.count) return;
    this._time = time;
    this._frame++;
    const n = this.count, lod = n > 48;
    let moved = false, last = -1;
    for (let i = 0; i < n; i++) {
      const f = this.f[i];
      if (f.jacket !== f._cj || f.hat !== f._ch || f.skin !== f._cs || f.hair !== f._chair || f.pants !== f._cp) this._syncColors(i, f);
      if (!f.visible) {
        if (!f._hz) { this._zero(i); f._hz = true; moved = true; }
        continue;
      }
      last = i;
      if (f._hz) { f._hz = false; f._snap = true; }
      if (f._dive >= 0) f._dive += dt;
      // große Mengen: ruhig stehende und sitzende Figuren nur jede zweite Frame neu rechnen
      if (lod && !f._snap && (f.pose === 'stand' || f.pose === 'sit') && f.shake < 0.05 && ((i + this._frame) & 1)) continue;
      this._target(f, time);
      const P = f._P;
      if (f._snap) { P.set(_T); f._snap = false; }
      else {
        const lam = f.pose === 'lie' && f._dive < 0.95 ? 30 : 11;
        const k = 1 - Math.exp(-lam * dt * (lod ? 2 : 1));
        for (let j = 0; j < NP; j++) P[j] += (_T[j] - P[j]) * k;
      }
      this._write(i, f, P, time);
      moved = true;
    }
    const fly = this._updateFlying(dt);
    if (fly) moved = true;
    if (moved) for (const m of this._meshes) m.instanceMatrix.needsUpdate = true;
    // nur bis zur letzten sichtbaren Figur zeichnen (ausgeblendete Plätze am Ende kosten nichts)
    const nv = last + 1;
    if (nv !== this._nv || fly !== this._fly) {
      this._nv = nv; this._fly = fly;
      this._torso.count = nv; this._headM.count = nv; this._arm.count = nv * 2; this._leg.count = nv * 2;
      this._hat.count = fly ? n + FLY : nv;
    }
  }

  _zero(i) {
    this._torso.setMatrixAt(i, _mZero); this._headM.setMatrixAt(i, _mZero); this._hat.setMatrixAt(i, _mZero);
    this._arm.setMatrixAt(i * 2, _mZero); this._arm.setMatrixAt(i * 2 + 1, _mZero);
    this._leg.setMatrixAt(i * 2, _mZero); this._leg.setMatrixAt(i * 2 + 1, _mZero);
  }

  _write(i, f, P, time) {
    const s = f.s;
    const sh = f.shake > 0 ? f.shake : 0;
    const trem = sh * 0.04 * Math.sin(47 * time + f._ph);
    // Wurzel (Becken): Neigung der Menge → Blickrichtung → Körperhaltung
    _qT.setFromEuler(_e.set(f.tiltX || 0, 0, f.tiltZ || 0, 'XYZ'));
    _qY.setFromAxisAngle(_Y, f.yaw);
    _qTY.multiplyQuaternions(_qT, _qY);
    _v.set(0, P[RY], P[RF]).applyQuaternion(_qTY).multiplyScalar(s);
    _q.setFromEuler(_e.set(P[PIT], P[YAW], P[ROL] + trem, 'YXZ'));
    _q.premultiply(_qTY);
    const sq = P[SQ], sxz = s / Math.sqrt(Math.max(0.3, sq));
    _mRoot.compose(_p.set(f.x + _v.x, f.y + _v.y, f.z + _v.z), _q, _s.set(sxz, s * sq, sxz));
    this._torso.setMatrixAt(i, _mRoot);
    // Kopf
    setLocal(_mL, 0, TORSO, 0, P[HP] + trem, P[HY], P[HR], 'YXZ');
    _mHead.multiplyMatrices(_mRoot, _mL);
    this._headM.setMatrixAt(i, _mHead);
    const e = _mHead.elements, hh = HEAD_H / 2;
    this._head[i * 3] = e[12] + e[4] * hh; this._head[i * 3 + 1] = e[13] + e[5] * hh; this._head[i * 3 + 2] = e[14] + e[6] * hh;
    // Mütze (wackelt bei Angst)
    const wob = sh * 0.3 * Math.sin(23 * time + f._ph);
    setLocal(_mL, 0, HEAD_H, 0, wob * 0.6, 0, wob + P[HT], 'XYZ');
    _mW.multiplyMatrices(_mHead, _mL);
    _mW.toArray(this._hatM, i * 16);
    this._hat.setMatrixAt(i, f.hatOn ? _mW : _mZero);
    // Arme und Beine
    setLocal(_mL, SX, SY, 0, -P[ALR], 0, P[ALS], 'XYZ'); _mW.multiplyMatrices(_mRoot, _mL); this._arm.setMatrixAt(i * 2, _mW);
    setLocal(_mL, -SX, SY, 0, -P[ARR], 0, -P[ARS], 'XYZ'); _mW.multiplyMatrices(_mRoot, _mL); this._arm.setMatrixAt(i * 2 + 1, _mW);
    setLocal(_mL, HX, 0, 0, -P[LLR], 0, P[LLS], 'XYZ'); _mW.multiplyMatrices(_mRoot, _mL); this._leg.setMatrixAt(i * 2, _mW);
    setLocal(_mL, -HX, 0, 0, -P[LRR], 0, -P[LRS], 'XYZ'); _mW.multiplyMatrices(_mRoot, _mL); this._leg.setMatrixAt(i * 2 + 1, _mW);
  }

  _updateFlying(dt) {
    let any = false;
    for (let k = 0; k < this._flying.length; k++) {
      const h = this._flying[k];
      if (!h.on) continue;
      any = true;
      h.life -= dt;
      const idx = this.count + k;
      if (h.life <= 0) { h.on = false; h.proxy.visible = false; this._hat.setMatrixAt(idx, _mZero); continue; }
      h.vel.y -= 8.5 * dt;
      h.pos.addScaledVector(h.vel, dt);
      _qL.setFromEuler(_e.set(h.spin.x * dt, h.spin.y * dt, h.spin.z * dt, 'XYZ'));
      h.q.multiply(_qL);
      const sc = h.sc * Math.min(1, h.life / 0.3);
      _mW.compose(h.pos, h.q, _s.set(sc, sc, sc));
      this._hat.setMatrixAt(idx, _mW);
      h.proxy.position.copy(h.pos);
      h.proxy.quaternion.copy(h.q);
    }
    return any;
  }
}
