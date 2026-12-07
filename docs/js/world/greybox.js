// Platzhalter-Welt („Greybox“). Sie hat exakt die Schnittstellen der echten Module und dient als lauffähige Referenz:
// Fehlt ein echtes Modul oder ist es gerade kaputt, springt automatisch dieser Platzhalter ein (siehe world/index.js).
// Wer ein echtes Modul schreibt, liefert dieselben Felder und Methoden wie hier.
import * as THREE from 'three';
import { Builder, PAL, Instances, lightPoints, lightPool, sign, col } from '../core/build.js';
import { MAP, starPoint, alleyAngle, spokeAngle } from './map.js';
import { damp } from '../core/util.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

// ───────────────────────────── Figurenmenge ─────────────────────────────
/**
 * Viele Figuren mit wenigen Zeichenaufrufen.
 *   crowd.place(i, x, y, z, yaw)          hinstellen (lokale Koordinaten von crowd.group)
 *   crowd.pose(i, name)                   'stand' | 'sit' | 'cheer' | 'duck' | 'lie' | 'dangle' | 'wave'
 *   crowd.dive(i, dirX, dirZ)             wirft sich in die Richtung flach hin (Slapstick)
 *   crowd.getUp(i) · crowd.hide(i) · crowd.show(i)
 *   crowd.f[i]                            Daten der Figur: { x, y, z, yaw, pose, visible, jacket, hat, s (Größe) }
 *   crowd.worldPos(i, out)                Kopfposition in Weltkoordinaten
 *   crowd.popHat(i)                       Mütze fliegt davon (rein optisch), Rückgabe: Object3D oder null
 *   crowd.update(dt, time)                jede Frame
 */
export class Crowd {
  constructor(count, { rng = null } = {}) {
    this.count = count;
    this.group = new THREE.Group();
    this.group.name = 'crowd';
    const rnd = rng ? () => rng.next() : Math.random;
    const body = new Builder().box(0.5, 1.15, 0.36, 0xffffff).build('body');
    const head = new Builder().sphere(0.2, 0xffffff, { at: [0, 0, 0], seg: 6 }).build('head');
    this._body = new Instances(body, count, { dynamic: true });
    this._head = new Instances(head, count, { dynamic: true });
    this.group.add(this._body.group, this._head.group);
    this.f = [];
    for (let i = 0; i < count; i++) {
      const jacket = PAL.jackets[(rnd() * PAL.jackets.length) | 0];
      this.f.push({ x: 0, y: 0, z: 0, yaw: 0, pose: 'stand', visible: true, jacket, hat: PAL.jackets[(rnd() * PAL.jackets.length) | 0], skin: PAL.skin[(rnd() * PAL.skin.length) | 0], s: 0.92 + rnd() * 0.2,
        _pitch: 0, _dx: 0, _dz: 0, _k: 0 });
    }
    this._dirty = true;
  }
  place(i, x, y, z, yaw = 0) { const f = this.f[i]; f.x = x; f.y = y; f.z = z; f.yaw = yaw; return this; }
  pose(i, name) { this.f[i].pose = name; return this; }
  dive(i, dirX, dirZ) { const f = this.f[i]; if (f.pose === 'lie') return; f.pose = 'lie'; f._dx = dirX; f._dz = dirZ; f.yaw = Math.atan2(dirX, dirZ); }
  getUp(i) { this.f[i].pose = 'stand'; }
  hide(i) { this.f[i].visible = false; }
  show(i) { this.f[i].visible = true; }
  popHat() { return null; }
  worldPos(i, out = new THREE.Vector3()) { const f = this.f[i]; return this.group.localToWorld(out.set(f.x, f.y + 1.4 * f.s, f.z)); }
  update(dt, time) {
    for (let i = 0; i < this.count; i++) {
      const f = this.f[i];
      const lying = f.pose === 'lie';
      f._k = damp(f._k, lying ? 1 : 0, 9, dt);
      const sit = f.pose === 'sit' ? 0.45 : 0;
      const bob = f.pose === 'cheer' ? Math.abs(Math.sin(time * 9 + i)) * 0.25 : 0;
      const sc = f.visible ? f.s : 0.0001;
      _q.setFromEuler(_e.set(f._k * 1.45, f.yaw, 0, 'YXZ'));
      const bx = f.x + f._dx * f._k * 0.9, by = f.y - sit + bob + f._k * 0.15, bz = f.z + f._dz * f._k * 0.9;
      _m.compose(_p.set(bx, by, bz), _q, _s.set(sc, sc, sc));
      this._body.set(i, _m, _c.set(f.jacket));
      _p.set(0, 1.38 * sc, 0).applyQuaternion(_q);
      _p.x += bx; _p.y += by; _p.z += bz;
      _m.compose(_p, _q, _s.set(sc, sc, sc));
      this._head.set(i, _m, _c.set(f.skin));
    }
    this._body.commit(); this._head.commit();
  }
  dispose() { /* Geometrien räumt disposeTree ab */ }
}

// ───────────────────────────── Schlitten ─────────────────────────────
/**
 * Der große Schlitten. Ursprung: Mitte der Plattform-Unterseite. Vorn ist +Z, oben +Y, +X ist in Fahrtrichtung LINKS.
 *   sleigh.group, sleigh.ring (Kranöse, Object3D), sleigh.dims { length, width, height, front, back, ringY }
 *   sleigh.seats[i] = { x, y, z, side }   16 Sitze in lokalen Koordinaten, side = +1 (links, +X) oder -1 (rechts)
 *   sleigh.crowd                          die 16 Fahrgäste (Crowd, Index = Sitz), hängt unter sleigh.group
 *   sleigh.state = { speed (m/s), gallop 0..1, cheer 0..1, fear 0..1, lean -1..1, boost 0..1, lights 0..1 }
 *   sleigh.update(dt, time)               animiert Rentiere, Fahrgäste und Lichter nach state
 *   sleigh.seatWorld(i, out)              Weltposition eines Sitzes
 *   sleigh.addHitchhiker(kind)            'gast' aufs Dach oder 'muff' hinten dran (Dauergag), sleigh.clearHitchhikers()
 *   sleigh.reset()                        Ausgangszustand (ruft das Spiel vor jeder Runde auf)
 */
export function createSleigh({ hero = true, color = PAL.red, name = '' } = {}) {
  const group = new THREE.Group();
  group.name = 'sleigh' + (hero ? ':hero' : ':' + name);
  const b = new Builder();
  const L = hero ? 9 : 5, W = hero ? 3.2 : 2;
  b.box(W, 0.35, L, PAL.woodDark, { at: [0, 0.3, 0] });
  b.box(W + 1.2, 0.2, L + 1.2, PAL.cream, { at: [0, 3.4, 0] }); // Dach
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.15, 3.1, 0.15, PAL.gold, { at: [sx * W * 0.5, 0.3, sz * L * 0.48] });
  b.box(W * 0.8, 1.3, 2.2, color, { at: [0, 0.6, L / 2 + 0.6] }); // Sitz des Nikolaus vorn
  b.box(0.5, 1.6, 0.5, PAL.redBright, { at: [0, 1.6, L / 2 + 0.6] }); // Nikolaus
  for (const sx of [-0.9, 0.9]) for (const sz of [0, 2.6]) b.box(0.7, 1.4, 1.8, PAL.wood, { at: [sx, 0.9, L / 2 + 3.4 + sz] }); // 4 Rentiere
  for (const sx of [-1, 1]) b.box(0.18, 0.18, L + 3, PAL.gold, { at: [sx * W * 0.42, 0, 0.8] }); // Kufen
  b.box(L * 0.5, 0.9, 0.05, PAL.cream, { at: [W / 2 + 0.05, -0.75, 0], rot: [0, Math.PI / 2, 0], double: true });
  group.add(b.build('sleigh-grey'));
  const ring = new THREE.Object3D();
  ring.position.set(0, hero ? 6.2 : 4.2, 0);
  group.add(ring);
  const seats = [];
  for (const side of [1, -1]) for (let k = 0; k < 8; k++) seats.push({ x: side * (W / 2 + 0.1), y: 0.75, z: -3.5 + k, side });
  const crowd = new Crowd(hero ? 16 : 0);
  if (hero) {
    seats.forEach((s, i) => crowd.place(i, s.x, s.y, s.z, s.side > 0 ? Math.PI / 2 : -Math.PI / 2).pose(i, 'sit'));
    group.add(crowd.group);
  }
  const lights = lightPoints(seats.map((s) => ({ x: s.x * 1.25, y: 3.3, z: s.z })), { color: PAL.warm, size: 0.5 });
  group.add(lights);
  const state = { speed: 0, gallop: 0, cheer: 0, fear: 0, lean: 0, boost: 0, lights: 1 };
  return {
    group, ring, seats, crowd, state, nikolaus: ring, reindeer: [],
    dims: { length: hero ? 17.5 : 9, width: W + 1.2, height: 6.6, front: L / 2 + 7, back: -L / 2 - 0.6, ringY: ring.position.y },
    update(dt, time) { if (hero) { for (let i = 0; i < 16; i++) crowd.f[i].pose = state.cheer > 0.5 ? 'cheer' : 'sit'; crowd.update(dt, time); } },
    seatWorld(i, out = new THREE.Vector3()) { const s = seats[i]; return group.localToWorld(out.set(s.x, s.y, s.z)); },
    addHitchhiker() {}, clearHitchhikers() {},
    /** Ausgangszustand: alle Fahrgäste zurück auf die Sitze, state auf Ruhe, Lage und Größe neutral, sichtbar. */
    reset() {
      Object.assign(state, { speed: 0, gallop: 0, cheer: 0, fear: 0, lean: 0, boost: 0, lights: 1 });
      group.visible = true; group.position.set(0, 0, 0); group.rotation.set(0, 0, 0); group.scale.setScalar(1);
      if (hero) seats.forEach((s, i) => { crowd.show(i); crowd.place(i, s.x, s.y, s.z, s.side > 0 ? Math.PI / 2 : -Math.PI / 2).pose(i, 'sit'); });
    },
  };
}

// ───────────────────────────── Kran ─────────────────────────────
/**
 * Autokran. Ursprung: Fahrzeugmitte am Boden. Der Ausleger zeigt nach +Z, seine Spitze liegt bei lokal (0, tipY, reach).
 *   crane.group, crane.tip (Object3D an der Spitze), crane.hook (Object3D, der Haken)
 *   crane.setHook(weltPos)   setzt den Haken; das Seil spannt sich von der Spitze dorthin
 *   crane.update(dt, time)
 */
export function createCrane({ reach = 22, tipY = 58 } = {}) {
  const group = new THREE.Group();
  group.name = 'crane';
  const b = new Builder();
  b.box(3, 2.2, 11, PAL.craneYellow, { at: [0, 0.8, -1] });
  b.box(2.6, 2.4, 2.6, PAL.steelDark, { at: [0, 1.2, 4] });
  b.beam([0, 3, -3], [0, tipY, reach], 1.1, PAL.craneYellow);
  group.add(b.build('crane-grey'));
  const tip = new THREE.Object3D();
  tip.position.set(0, tipY, reach);
  group.add(tip);
  const hook = new THREE.Object3D();
  const hb = new Builder(); hb.box(0.7, 0.9, 0.7, PAL.craneYellow, { at: [0, 0, 0] });
  hook.add(hb.build('hook'));
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 5).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: 0x9aa3ad }));
  const root = new THREE.Group(); // Seil und Haken leben in Weltkoordinaten
  root.add(cable, hook);
  group.add(root);
  const a = new THREE.Vector3(), d = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const api = {
    group, tip, hook, reach, tipY,
    setHook(world) {
      group.updateWorldMatrix(true, false);
      tip.getWorldPosition(a);
      root.matrixAutoUpdate = false;
      root.matrix.copy(group.matrixWorld).invert(); // root hebt die Kran-Transformation auf → Kinder in Weltkoordinaten
      hook.position.copy(world).add(new THREE.Vector3(0, 0.45, 0));
      d.copy(a).sub(world);
      const len = d.length();
      cable.position.copy(world);
      cable.quaternion.setFromUnitVectors(Y, d.divideScalar(len || 1));
      cable.scale.set(1, len, 1);
    },
    update() {},
  };
  return api;
}

// ───────────────────────────── Requisiten ─────────────────────────────
const simple = (fn) => () => { const b = new Builder(); fn(b); return b.build(); };
export const props = {
  gift: simple((b) => b.box(1, 1, 1, PAL.redBright).box(1.05, 0.2, 0.2, PAL.goldBright, { at: [0, 0.4, 0] })),
  boot: simple((b) => b.box(1, 2, 1, PAL.red).box(1.1, 0.4, 1.7, PAL.red, { at: [0, 0, 0.35] }).box(1.15, 0.35, 1.15, PAL.white, { at: [0, 1.8, 0] })),
  zimtstern: simple((b) => b.cyl(0.8, 0.8, 0.2, 6, PAL.goldBright, { glow: 2.2, rot: [Math.PI / 2, 0, 0] })),
  snowball: simple((b) => b.sphere(0.35, PAL.snow, { seg: 6 })),
  hat: simple((b) => b.cone(0.24, 0.3, 6, PAL.red).sphere(0.09, PAL.white, { at: [0, 0.32, 0], seg: 5 })),
  sack: simple((b) => b.sphere(0.8, PAL.wood, { at: [0, 0.7, 0], seg: 7 })),
  ring() {
    const b = new Builder(); b.torus(7, 0.35, PAL.goldBright, { glow: 2.4, rot: [Math.PI / 2, 0, 0], seg: 20 });
    const group = b.build('ring');
    return { group, r: 7, setState() {} };
  },
  herrnhuter() {
    const b = new Builder(); b.sphere(1, PAL.warm, { glow: 0.5, seg: 6 });
    const group = b.build('stern');
    return { group, setLit(k) { group.scale.setScalar(1 + k * 0.2); } };
  },
  parakeet() {
    const b = new Builder(); b.box(0.25, 0.25, 0.6, PAL.greenBright);
    const group = b.build('sittich');
    return { group, update() {} };
  },
  muff() {
    const b = new Builder(); b.box(0.8, 1.8, 0.6, PAL.woodDark).sphere(0.3, PAL.skin[2], { at: [0, 2.05, 0], seg: 6 });
    const group = b.build('muff');
    return { group, state: { pop: 0, hit: 0 }, update() {} };
  },
  heinzel: simple((b) => b.box(0.3, 0.5, 0.25, PAL.green).cone(0.2, 0.4, 5, PAL.red, { at: [0, 0.5, 0] })),
  paperBoat: simple((b) => b.prism(1.2, 0.6, 3, PAL.white, { rot: [Math.PI, 0, 0], at: [0, 0.6, 0] }).pyramid(0.9, 1.1, 0.9, PAL.white, { at: [0, 0.5, 0] })),
};

// ───────────────────────────── Stadt ─────────────────────────────
/**
 * Die Stadt. Bleibt die ganze Zeit in der Szene.
 *   city.group
 *   city.update(dt, time)        Züge, Schiffe, Blinklichter
 *   city.focus(x, z, radius)     nur Stadtteile im Umkreis zeigen (Leistung). Ohne Argumente: alles zeigen.
 *   city.heightAt(x, z)          Dachhöhe an dieser Stelle in m (0 = Straße/Platz/Wasser)
 */
export function createCity() {
  const group = new THREE.Group();
  group.name = 'city';
  const b = new Builder();
  const B = MAP.bounds;
  b.box(B.x1 - B.x0, 1, B.z1 - B.z0, PAL.asphalt, { at: [(B.x0 + B.x1) / 2, -1, (B.z0 + B.z1) / 2] });
  // Rhein als leuchtend blaues Band, damit man sich orientieren kann
  const c = MAP.rhein.center;
  for (let i = 0; i < c.length - 1; i++) {
    const [x0, z0] = c[i], [x1, z1] = c[i + 1];
    b.box(MAP.rhein.width, 0.2, Math.hypot(x1 - x0, z1 - z0) + 4, PAL.water, { at: [(x0 + x1) / 2, 0.02, (z0 + z1) / 2], rot: [0, Math.atan2(x1 - x0, z1 - z0), 0], glow: 0.9 });
  }
  const D = MAP.dom;
  b.box(D.naveX1 - D.naveX0, D.ridgeY, D.naveHalfW * 2, PAL.stone, { at: [(D.naveX0 + D.naveX1) / 2, 0, 0] });
  for (const s of [-1, 1]) {
    b.box(D.towerW, D.spireBaseY, D.towerW, PAL.stone, { at: [D.towerX, 0, s * D.towerZ] });
    b.cone(D.spireBaseR, D.spireTopY - D.spireBaseY, 8, PAL.stoneLit, { at: [D.towerX, D.spireBaseY, s * D.towerZ], glow: 0.6 });
  }
  for (const [key, br] of Object.entries(MAP.bridges)) {
    b.box(br.x1 - br.x0, br.deckTop - br.deckBottom, br.w, PAL.steel, { at: [(br.x0 + br.x1) / 2, br.deckBottom, br.z] });
    for (const px of br.piers || []) b.box(8, br.deckBottom + 2, br.w, PAL.stone, { at: [px, -2, br.z] });
    if (key === 'severins') b.box(6, br.pylon.h, 6, PAL.steelGreen, { at: [br.pylon.x, 0, br.z] });
  }
  const lm = MAP.landmarks;
  b.box(30, lm.koelnturm.h, 30, PAL.glass, { at: [lm.koelnturm.x, 0, lm.koelnturm.z] });
  b.cyl(5, 7, lm.colonius.h, 8, PAL.stone, { at: [lm.colonius.x, 0, lm.colonius.z] });
  b.box(26, lm.grossStMartin.h, 26, PAL.stoneWarm, { at: [lm.grossStMartin.x, 0, lm.grossStMartin.z] });
  for (const k of lm.kranhaus) b.box(22, 60, 22, PAL.glass, { at: [k.x, 0, k.z] }).box(66, 16, 22, PAL.glass, { at: [k.x + 22, 44, k.z] });
  const h = lm.hahnentor;
  for (const s of [-1, 1]) b.box(16, h.h, 16, PAL.stoneWarm, { at: [h.x, 0, h.z + s * (h.openW / 2 + 8)] });
  b.box(16, h.h - h.openH, h.openW, PAL.stoneWarm, { at: [h.x, h.openH, h.z] });
  group.add(b.build('city-grey'));
  return { group, update() {}, focus() {}, heightAt() { return 0; } };
}

// ───────────────────────────── Märkte ─────────────────────────────
/**
 * Baut die Kulisse eines Marktes. id: 'mediapark' | 'dom' | 'altstadt' | 'hafen'.
 *   market.group, market.id, market.center (Vector3)
 *   market.crowd            Besucher (Crowd) oder null; Runden dürfen sie scheuchen
 *   market.anchors          benannte Punkte in Weltkoordinaten, je Markt:
 *     mediapark: { hook, ground, launchDir, crane:{x,z,yaw}, camWide, camLow }
 *     dom:       { tree, treeTop, stalls:[{x,z,yaw}], camTree, camTreeTarget }   + market.setLights(k) dimmt Baum und Lichterzelt (0 = aus, 1 = an)
 *     altstadt:  { viewPos, viewTarget, spots:[{ pos, kind }] (mind. 9 Auftauchstellen), hover, snowHeap }
 *     hafen:     { stage, stageYaw, viewPos, viewTarget, hover }
 *   market.update(dt, time), market.dispose()
 */
export function buildMarket(id, ctx, opts = {}) {
  const m = MAP.markets[id];
  const group = new THREE.Group();
  group.name = 'market:' + id;
  const center = new THREE.Vector3(m.x, 0, m.z);
  const b = new Builder();
  const anchors = {};
  const stall = (x, z, yaw = 0) => b.at(x, 0, z, () => { b.rotY(yaw); b.box(4, 2.6, 3, PAL.wood).prism(4.6, 1.3, 3.6, PAL.red, { at: [0, 2.6, 0], rot: [0, Math.PI / 2, 0] }); });
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  if (id === 'mediapark') {
    for (let i = 0; i < 8; i++) stall(m.x - 40 + i * 9, m.z + 34, Math.PI);
    b.cyl(m.lake.r, m.lake.r, 0.1, 24, PAL.water, { at: [m.lake.x, 0.02, m.lake.z], glow: 0.8 });
    b.sphere(5, PAL.goldBright, { at: [m.lake.x, 4, m.lake.z], glow: 0.9 });
    Object.assign(anchors, { hook: V(m.hook.x, m.hook.y, m.hook.z), ground: V(m.hook.x, 0, m.hook.z), launchDir: V(...m.launchDir).normalize(), crane: { ...m.crane },
      camWide: V(m.x + 46, 14, m.z + 40), camLow: V(m.hook.x + 20, 3, m.hook.z + 26) });
  } else if (id === 'dom') {
    const s = m.star;
    b.cone(8, s.treeH, 8, PAL.fir, { at: [m.x, 0, m.z] });
    anchors.stalls = [];
    for (let k = 0; k < s.spokes; k++) {
      const a = spokeAngle(k);
      for (let r = s.r0 + 3; r < s.r1; r += 6) {
        const [x, , z] = starPoint(a, r);
        const yaw = -a * (Math.PI / 180);
        stall(x, z, yaw);
        anchors.stalls.push({ x, z, yaw });
      }
    }
    Object.assign(anchors, { tree: V(m.x, 0, m.z), treeTop: V(m.x, s.treeH, m.z), camTree: V(m.x + 8, 9, m.z + 62), camTreeTarget: V(m.x, 22, m.z - 20) });
  } else if (id === 'altstadt') {
    anchors.spots = [];
    for (let i = 0; i < 5; i++) { stall(m.x - 20 + i * 10, m.z - 10, 0); anchors.spots.push({ pos: V(m.x - 20 + i * 10, 4.2, m.z - 10), kind: 'bude' }); }
    for (let i = 0; i < 6; i++) {
      b.box(9, 16 + (i % 3) * 3, 10, [PAL.plaster, PAL.brick, PAL.cream][i % 3], { at: [m.x - 25 + i * 10, 0, m.z - 26] });
      if (i < 4) anchors.spots.push({ pos: V(m.x - 25 + i * 10 + 4, 9, m.z - 20.8), kind: 'fenster' });
    }
    Object.assign(anchors, { viewPos: V(m.x, 9, m.z + 26), viewTarget: V(m.x, 7, m.z - 20), hover: V(m.x, 26, m.z + 4), snowHeap: V(m.x, 0, m.z + 4) });
  } else if (id === 'hafen') {
    for (let i = 0; i < 6; i++) stall(m.x - 26 + i * 9, m.z - 20, 0);
    Object.assign(anchors, { stage: V(m.x, 0, m.z), stageYaw: 0, viewPos: V(m.x, 4.5, m.z + 17), viewTarget: V(m.x, 2.6, m.z), hover: V(m.x, 30, m.z) });
  }
  group.add(b.build('market-grey'));
  group.add(lightPool(m.clear * 0.9, PAL.warm, 0.35).translateX(m.x).translateZ(m.z));
  const label = sign('Markt: ' + m.name, 12, 2.4, { glow: 1.2 });
  label.position.set(m.x, 14, m.z);
  group.add(label);
  return { id, group, center, anchors, crowd: null, setLights() {}, update() {}, dispose() {} };
}
