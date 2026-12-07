// Autokran: gelber Mehrachser mit Stützen, Fahrerhaus, Oberwagen mit Gegengewicht, Teleskopausleger, Hakenflasche am Seil.
// Schnittstelle wie world/greybox.js (createCrane). Ursprung: Fahrzeugmitte am Boden; der Ausleger zeigt nach +Z,
// seine Spitze liegt bei lokal (0, tipY, reach). Das Fahrgestell steht quer (entlang x), der Oberwagen ist zur Last gedreht.
//   crane.tip      Object3D an der Auslegerspitze
//   crane.hook     Object3D am Greifpunkt des Hakens (unten im Haken, dort hängt die Öse der Last)
//   crane.setHook(weltPos)   Haken an diese Stelle; das Seil spannt sich (auch schräg) von der Spitze dorthin, der Haken richtet sich am Seil aus
//   crane.update(dt, time)   Rundumleuchte blinkt
// Zeichenaufrufe: Kran (beleuchtet + leuchtend, ein Skelett-Modell), Schilder (ein Atlas), Rundumleuchte, Arbeitslichter, Lichtkegel.
import * as THREE from 'three';
import { PAL, MAT, lightPoints, sign } from '../core/build.js';
import { Rig, makeRig, selfLitMaterial } from './props.js';

const PI = Math.PI;
const YEL = PAL.craneYellow, YELD = 0xc8920f, STEEL = PAL.steelDark, GREY = 0x8a939c, TIRE = 0x18181c, GLASS = 0x23324c, BLACK = 0x1d1d20, RED = 0xc23a2e, ORANGE = 0xff8a1e;
const HOOK_DROP = 14; // Ruhelage: Greifpunkt so weit unter der Spitze
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0), _tipL = new THREE.Vector3();

/** Rad: Achse entlang z, Außenseite nach sz. */
function wheel(b, x, sz) {
  const z0 = sz > 0 ? 0.86 : -1.44;
  b.cyl(0.62, 0.62, 0.58, 10, TIRE, { at: [x, 0.62, z0], rot: [PI / 2, 0, 0] });
  b.cyl(0.32, 0.32, 0.6, 6, GREY, { at: [x, 0.62, z0 - 0.01], rot: [PI / 2, 0, 0] });
}

function bakeCrane(reach, tipY) {
  const rig = new Rig();
  const root = rig.bone([0, 0, 0], -1, 0, 'kran');
  const G = [0, tipY - HOOK_DROP, reach];
  const hook = rig.bone(G, root, 0, 'haken');
  const P0 = [0, 4.6, -2.0], dir = new THREE.Vector3(0, tipY - P0[1], reach - P0[2]);
  const Lb = dir.length();
  dir.normalize();
  const at = (f) => [P0[0], P0[1] + dir.y * Lb * f, P0[2] + dir.z * Lb * f];
  const ropeTop = tipY - 0.55, ropeBot = G[1] + 1.9;

  rig.part(root, (b) => {
    // Fahrgestell mit vier Achsen, Kotflügeln, Seitenkästen und Stoßfängern
    b.box(13, 1.0, 2.6, [YELD, YEL], { at: [-0.5, 1.0, 0] });
    b.box(9.2, 0.25, 2.8, YELD, { at: [-1.9, 2.0, 0] });
    for (const sz of [-1, 1]) {
      for (const x of [-5.6, -4.1, 3.0, 4.5]) wheel(b, x, sz);
      b.box(3.6, 0.14, 0.72, YEL, { at: [-4.85, 1.32, sz * 1.08] });
      b.box(3.4, 0.14, 0.72, YEL, { at: [3.75, 1.32, sz * 1.08] });
      b.box(5.3, 0.95, 0.12, YEL, { at: [-0.7, 1.08, sz * 1.36] });
      // Stützen: Ausleger, Zylinder, Teller
      for (const x of [-6.4, 2.2]) {
        b.box(0.5, 0.45, 2.3, YEL, { at: [x, 1.1, sz * 2.4] });
        b.box(0.52, 0.22, 0.5, BLACK, { at: [x, 1.15, sz * 3.3] });
        b.box(0.34, 1.25, 0.34, STEEL, { at: [x, 0.1, sz * 3.4] });
        b.box(0.95, 0.12, 0.95, BLACK, { at: [x, 0, sz * 3.4] });
      }
      b.box(0.6, 0.3, 0.1, 0xff2a20, { at: [-6.75, 1.05, sz * 1.0], glow: 1.6 }); // Rücklichter
      b.box(0.1, 0.22, 0.42, PAL.warmWhite, { at: [6.32, 1.05, sz * 0.95], glow: 2.4 }); // Scheinwerfer
    }
    b.box(0.3, 0.45, 2.7, STEEL, { at: [6.2, 0.55, 0] });
    b.box(0.3, 0.45, 2.7, STEEL, { at: [-7.05, 0.55, 0] });
    // Fahrerhaus vorn (+x)
    b.box(2.3, 2.1, 2.7, YEL, { at: [4.85, 1.3, 0] });
    b.box(0.06, 0.95, 2.36, GLASS, { at: [6.01, 2.25, 0] });
    for (const sz of [-1, 1]) b.box(1.3, 0.85, 0.06, GLASS, { at: [5.0, 2.3, sz * 1.36] });
    b.box(2.4, 0.12, 2.8, YELD, { at: [4.85, 3.4, 0] });
    b.box(0.4, 0.14, 0.4, BLACK, { at: [4.6, 3.52, 0.9] });
    // Oberwagen: Drehkranz, Rahmen, Gegengewicht (−z), Kranführerkabine
    b.cyl(1.3, 1.3, 0.35, 12, STEEL, { at: [0, 2.0, 0] });
    b.box(2.6, 1.25, 5.6, YEL, { at: [0, 2.35, -0.9] });
    b.box(2.4, 0.9, 1.6, YELD, { at: [-0.1, 3.6, -2.3] });
    for (let i = 0; i < 3; i++) b.box(3.2, 0.5, 1.5, i % 2 ? YELD : YEL, { at: [0, 2.3 + i * 0.55, -4.35] });
    b.box(3.25, 0.06, 1.55, BLACK, { at: [0, 2.8, -4.35] });
    b.box(3.25, 0.06, 1.55, BLACK, { at: [0, 3.35, -4.35] });
    b.box(1.1, 1.65, 2.0, YEL, { at: [1.85, 3.0, 0.9] });
    b.box(1.14, 0.9, 0.06, GLASS, { at: [1.85, 3.75, 1.91] });
    b.box(0.06, 0.9, 1.6, GLASS, { at: [2.41, 3.75, 0.9] });
    b.box(0.06, 0.9, 1.6, GLASS, { at: [1.29, 3.75, 0.9] });
    b.box(1.0, 0.6, 1.0, PAL.warm, { at: [1.85, 3.3, 0.8], glow: 0.55 }); // Licht in der Kabine
    b.cyl(0.07, 0.07, 1.4, 5, BLACK, { at: [-1.0, 3.6, -1.6], open: true }); // Auspuff
    // Teleskopausleger in vier Stufen, Kopf mit Rollen
    const secs = [[0, 0.36, 1.25, 1.45, YEL], [0.33, 0.6, 1.05, 1.22, YEL], [0.57, 0.82, 0.88, 1.02, YEL], [0.79, 0.985, 0.72, 0.84, YEL]];
    for (const [f0, f1, w, h, c] of secs) b.beam(at(f0), at(f1), w, c, { depth: h });
    for (const sx of [-1, 1]) b.beam([sx * 0.66, P0[1] - 0.6, P0[2] - 0.2], [sx * 0.66, P0[1] + 0.3, P0[2] + 0.2], 0.12, STEEL);
    b.box(0.9, 1.0, 1.3, YELD, { at: [0, tipY - 0.75, reach - 0.2] });
    b.cyl(0.55, 0.55, 0.62, 10, STEEL, { at: [-0.31, tipY - 0.05, reach + 0.1], rot: [0, 0, -PI / 2] });
    // Wippzylinder
    const r0 = [0, 3.4, 1.2], r1 = at(0.3);
    const rm = [r0[0] + (r1[0] - r0[0]) * 0.56, r0[1] + (r1[1] - r0[1]) * 0.56, r0[2] + (r1[2] - r0[2]) * 0.56];
    b.rod(r0, rm, 0.3, 8, STEEL, { open: true });
    b.rod([rm[0] - (r1[0] - r0[0]) * 0.05, rm[1] - (r1[1] - r0[1]) * 0.05, rm[2] - (r1[2] - r0[2]) * 0.05], r1, 0.17, 6, GREY, { open: true });
    // Rundumleuchte und Arbeitsscheinwerfer
    b.cyl(0.13, 0.13, 0.12, 6, BLACK, { at: [1.85, 4.65, 0.9] });
    b.dome(0.15, ORANGE, { at: [1.85, 4.77, 0.9], glow: 1.8, seg: 8 });
    b.cyl(0.13, 0.13, 0.12, 6, BLACK, { at: [4.6, 3.46, -0.9] });
    b.dome(0.15, ORANGE, { at: [4.6, 3.58, -0.9], glow: 1.8, seg: 8 });
    const wl = at(0.12);
    b.box(0.5, 0.32, 0.25, BLACK, { at: [0.85, wl[1], wl[2]] });
    b.box(0.42, 0.24, 0.05, PAL.warmWhite, { at: [0.85, wl[1] + 0.04, wl[2] + 0.13], glow: 2.6 });
    b.box(0.45, 0.25, 0.45, BLACK, { at: [0, tipY - 1.45, reach + 0.55] });
    b.box(0.36, 0.04, 0.36, PAL.warmWhite, { at: [0, tipY - 1.47, reach + 0.55], glow: 2.6 });
    // Seil, oberer Teil (läuft an der Rolle ab)
  });
  // Zwei Seilstränge: oben an der Spitze, unten an der Hakenflasche (dehnen sich mit)
  for (const sx of [-1, 1]) {
    const a = [sx * 0.2, ropeTop, reach], bb = [sx * 0.2, ropeBot, reach];
    rig.part(root, (b) => b.beam(a, bb, 0.06, 0x2b2b2e), (x, y) => (y > (ropeTop + ropeBot) / 2 ? root : hook));
  }
  rig.part(hook, (b) => {
    const [gx, gy, gz] = G;
    b.box(0.95, 1.0, 0.62, YEL, { at: [gx, gy + 0.9, gz] });
    b.box(0.97, 0.12, 0.64, BLACK, { at: [gx, gy + 1.36, gz] });
    for (const sz of [-1, 1]) b.cyl(0.36, 0.36, 0.06, 10, RED, { at: [gx, gy + 1.4, gz + sz * 0.31], rot: [sz * PI / 2, 0, 0] });
    b.box(0.5, 0.16, 0.5, STEEL, { at: [gx, gy + 1.88, gz] });
    b.rod([gx, gy + 0.9, gz], [gx, gy + 0.48, gz], 0.07, 6, STEEL);
    b.torus(0.25, 0.075, GREY, { at: [gx, gy + 0.25, gz], rot: [-PI / 2, 0, 0], seg: 10, segT: 4, arc: PI * 1.45 });
    b.box(0.05, 0.3, 0.05, RED, { at: [gx + 0.22, gy + 0.22, gz], rot: [0, 0, 0.6] });
  });
  return { data: rig.bake(), root, hook, G, Lb, P0, dir: dir.toArray(), at: [at(0.06), at(0.24), at(0.12)] };
}

/** Schilder als Atlas: oben Schriftzug, unten das Kennzeichen. */
function signAtlas() {
  return sign('', 8, 4, {
    bg: null, glow: 0.62, res: 128,
    draw: (c, w, h) => {
      // Schriftzug (0..200 px)
      c.fillStyle = '#1f1f22'; c.fillRect(0, 0, w, 200);
      c.fillStyle = '#f2b81e'; c.fillRect(0, 8, w, 10); c.fillRect(0, 182, w, 10);
      c.font = '700 104px Fredoka, "Trebuchet MS", sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      let fs = 104; const txt = 'SHIP IT KRANVERLEIH';
      while (c.measureText(txt).width > w * 0.92 && fs > 40) { fs -= 4; c.font = `700 ${fs}px Fredoka, "Trebuchet MS", sans-serif`; }
      c.fillText(txt, w / 2, 104);
      // Kennzeichen (0..480 × 260..362)
      const y0 = 260, pw = 480, ph = 102;
      c.fillStyle = '#f4f4f2'; c.fillRect(0, y0, pw, ph);
      c.strokeStyle = '#111'; c.lineWidth = 6; c.strokeRect(3, y0 + 3, pw - 6, ph - 6);
      c.fillStyle = '#1d44a8'; c.fillRect(6, y0 + 6, 50, ph - 12);
      c.fillStyle = '#ffd400';
      for (let i = 0; i < 10; i++) { const a = (i / 10) * PI * 2; c.beginPath(); c.arc(31 + Math.cos(a) * 12, y0 + 34 + Math.sin(a) * 12, 2.4, 0, PI * 2); c.fill(); }
      c.fillStyle = '#fff'; c.font = '700 30px "Trebuchet MS", sans-serif'; c.fillText('D', 31, y0 + 76);
      c.fillStyle = '#111'; c.font = '700 78px "Trebuchet MS", "DIN Alternate", sans-serif';
      c.fillText('K NI 612', 56 + (pw - 56) / 2, y0 + ph / 2 + 3);
    },
  });
}

/** Viereck mit Atlas-Ausschnitt: Mitte c, Achsen u (Breite) und v (Höhe) als Vektoren, uv = [u0, v0, u1, v1]. */
function quad(out, c, u, v, uv) {
  const n = out.pos.length / 3;
  const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const UV = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
  const nrm = new THREE.Vector3(...u).cross(new THREE.Vector3(...v)).normalize();
  P.forEach(([a, b], k) => {
    out.pos.push(c[0] + u[0] * a * 0.5 + v[0] * b * 0.5, c[1] + u[1] * a * 0.5 + v[1] * b * 0.5, c[2] + u[2] * a * 0.5 + v[2] * b * 0.5);
    out.nrm.push(nrm.x, nrm.y, nrm.z);
    out.uv.push(UV[k][0], UV[k][1]);
  });
  out.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
}

const _bakes = new Map();

export function createCrane({ reach = 22, tipY = 58 } = {}) {
  const key = reach + ':' + tipY;
  let bk = _bakes.get(key);
  if (!bk) { bk = bakeCrane(reach, tipY); _bakes.set(key, bk); }
  const group = new THREE.Group();
  group.name = 'crane';
  const r = makeRig(bk.data, { litMat: selfLitMaterial(0.1), name: 'kran' });
  group.add(r.group);
  const hookBone = r.bones[bk.hook];

  // Schilder: Kennzeichen vorn und hinten, Schriftzug an beiden Seitenkästen und am Ausleger
  const atlas = signAtlas();
  const q = { pos: [], nrm: [], uv: [], idx: [] };
  const LET = [0, 1 - 200 / 512, 1, 1], PLATE = [0, 1 - 362 / 512, 480 / 1024, 1 - 260 / 512];
  quad(q, [6.37, 0.62, 0], [0, 0, -1.04], [0, 0.22, 0], PLATE);
  quad(q, [-7.22, 0.62, 0], [0, 0, 1.04], [0, 0.22, 0], PLATE);
  for (const sz of [-1, 1]) quad(q, [-0.7, 1.55, sz * 1.43], [sz * 5.0, 0, 0], [0, 0.82, 0], LET);
  const [d0, d1] = bk.at, bd = new THREE.Vector3(...bk.dir), bn = new THREE.Vector3(0, -bd.z, bd.y); // entlang und quer zum Ausleger
  const mid = [(d0[0] + d1[0]) / 2, (d0[1] + d1[1]) / 2, (d0[2] + d1[2]) / 2];
  for (const sx of [-1, 1]) quad(q, [sx * 0.64, mid[1], mid[2]], bd.clone().multiplyScalar(-sx * 5.6).toArray(), bn.clone().multiplyScalar(1.1).toArray(), LET);
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3));
  sg.setAttribute('normal', new THREE.Float32BufferAttribute(q.nrm, 3));
  sg.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2));
  sg.setIndex(q.idx);
  sg.computeBoundingSphere();
  atlas.geometry.dispose();
  atlas.geometry = sg;
  atlas.material.side = THREE.FrontSide;
  atlas.material.transparent = false;
  atlas.name = 'kran-schilder';
  group.add(atlas);

  // Rundumleuchten (blinken) und Arbeitslichter
  const beacon = lightPoints([{ x: 1.85, y: 4.85, z: 0.9, size: 2.4 }, { x: 4.6, y: 3.66, z: -0.9, size: 2.4 }], { color: ORANGE, twinkle: 0, dimmable: true });
  beacon.name = 'rundumleuchte';
  group.add(beacon);
  const wl = bk.at[2];
  const work = lightPoints([{ x: 0.85, y: wl[1] + 0.05, z: wl[2] + 0.2, size: 2.2 }, { x: 0, y: tipY - 1.55, z: reach + 0.55, size: 2.6 }, { x: 6.34, y: 1.16, z: 0.95, size: 1.3 }, { x: 6.34, y: 1.16, z: -0.95, size: 1.3 }], { color: PAL.warmWhite, twinkle: 0.04 });
  work.name = 'arbeitslicht';
  group.add(work);
  // weicher Lichtkegel vom Auslegerkopf nach unten
  const H = 26, cone = new THREE.ConeGeometry(6.5, H, 18, 1, true).translate(0, -H / 2, 0);
  const cc = new Float32Array(cone.attributes.position.count * 3);
  for (let i = 0; i < cone.attributes.position.count; i++) { const k = 1 + cone.attributes.position.getY(i) / H; cc[i * 3] = 1.0 * k; cc[i * 3 + 1] = 0.85 * k; cc[i * 3 + 2] = 0.6 * k; }
  cone.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  const coneMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color().setScalar(0.07), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: true });
  const beam = new THREE.Mesh(cone, coneMat);
  beam.name = 'lichtkegel';
  beam.position.set(0, tipY - 1.5, reach + 0.55);
  beam.renderOrder = 3;
  group.add(beam);

  const tip = new THREE.Object3D();
  tip.name = 'spitze';
  tip.position.set(0, tipY, reach);
  group.add(tip);
  _tipL.set(0, tipY - 0.55, reach);

  const api = {
    group, tip, hook: hookBone, reach, tipY,
    setHook(world) {
      group.updateWorldMatrix(true, false);
      _v.copy(world);
      group.worldToLocal(_v);
      hookBone.position.copy(_v);
      _d.copy(_tipL).sub(_v);
      const len = _d.length();
      if (len > 1e-4) hookBone.quaternion.setFromUnitVectors(_Y, _d.divideScalar(len));
      hookBone.updateMatrixWorld(true);
    },
    update(dt, time) {
      const f = Math.max(0, Math.sin(time * PI * 2 * 1.4));
      beacon.userData.level.value = 0.12 + 1.5 * f * f * f;
    },
  };
  return api;
}
