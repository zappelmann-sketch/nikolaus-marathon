// Die Stadt: Köln bei Nacht als Karikatur. Bleibt die ganze Zeit in der Szene.
//   city.group, city.update(dt, time), city.focus(x, z, radius), city.heightAt(x, z), city.spots
// Aufbau: Boden und Rhein · Dom · Wahrzeichen und Brücken · Füllhäuser in 4 × 4 Kacheln · Lichter · Leben (Zug, Schiffe, Uhr).
// Fast alles läuft über cityMaterial (city_kit.js): beleuchtete und leuchtende Flächen teilen sich EIN Mesh, Fenster entstehen im Shader.
import * as THREE from 'three';
import { lightPoints } from '../core/build.js';
import { MAP } from './map.js';
import { EBuilder, bake, sharedCityMaterial, PoolSet, UNIT } from './city_kit.js';
import { generateFill, buildCaps, Grid } from './city_fill.js';
import { createWater, buildGround, buildPlazas } from './city_ground.js';
import { buildDom } from './city_dom.js';
import { buildLandmarks } from './city_landmarks.js';
import { createLife, addParakeet, addBareTree } from './city_life.js';
import { bankL } from './city_ground.js';
import { addHouseDetail, DETAIL } from './city_detail.js';
import { buildTraffic } from './city_traffic.js';
import { smoothstep } from '../core/util.js';

const TILES = 4;
const PLATE = { alt: 0x4d4c58, nord: 0x566076, innen: 0x566076, sued: 0x59637a, neu: 0x5b6479, deutz: 0x5b6479, vorort: 0x5f6a82 };

/** Füllhaus in den Builder (Ursprung Mitte am Boden, lokale x-Achse entlang der Straße). */
export function addHouse(b, H) {
  b.push(); b.move(H.x, 0, H.z); b.rotY(H.rot);
  const e = H.mode + Math.min(0.97, Math.max(0.01, H.lit));
  const sc = [H.w, H.h, H.d];
  b.withEmit(e, () => {
    b.geo(UNIT.walls2, H.wall, { scale: sc });
    if (H.sR) b.geo(UNIT.right, H.wall, { scale: sc });
    if (H.sL) b.geo(UNIT.left, H.wall, { scale: sc });
  });
  if (H.roof === 'flat') {
    b.geo(UNIT.top, H.roofCol, { scale: sc });
  } else if (H.roof === 'street') {
    b.geo(UNIT.roofX, H.roofCol, { at: [0, H.h, 0], scale: [H.w + 0.15, H.rh, H.d + 0.9] });
    if (H.gR ?? true) b.geo(UNIT.gableXp, H.wall, { at: [0, H.h, 0], scale: [H.w, H.rh, H.d] });
    if (H.gL ?? true) b.geo(UNIT.gableXm, H.wall, { at: [0, H.h, 0], scale: [H.w, H.rh, H.d] });
  } else if (H.roof === 'front') {
    // First quer zur Straße: Giebel zeigt nach vorn (lokal ±z)
    b.geo(UNIT.roofX, H.roofCol, { at: [0, H.h, 0], rot: [0, Math.PI / 2, 0], scale: [H.d + 0.5, H.rh, H.w + 0.25] });
    b.geo(UNIT.gableXp, H.wall, { at: [0, H.h, 0], rot: [0, Math.PI / 2, 0], scale: [H.d, H.rh, H.w] });
    if (H.steps) {
      // Treppengiebel an der Straßenseite (+z)
      const n = 4;
      for (let i = 0; i < n; i++) {
        const w = H.w * (1 - i / n), hh = H.rh / n;
        b.box(w, hh + 0.35, 0.5, H.wall, { at: [0, H.h + i * hh, H.d / 2 + 0.05] });
      }
    } else b.geo(UNIT.gableXm, H.wall, { at: [0, H.h, 0], rot: [0, Math.PI / 2, 0], scale: [H.d, H.rh, H.w] });
  } else if (H.roof === 'hip') {
    b.geo(UNIT.hip, H.roofCol, { at: [0, H.h, 0], scale: [H.w + 0.6, H.rh, H.d + 0.6] });
  }
  b.pop();
}

export function addTree(b, x, z, s = 1) {
  b.geo(UNIT.spike5, 0x15382a, { at: [x, 1.0 * s, z], scale: [2.6 * s, 5.2 * s, 2.6 * s] });
  b.geo(UNIT.spike5, 0x1d4a36, { at: [x, 3.8 * s, z], scale: [1.9 * s, 4.6 * s, 1.9 * s] });
}

export function createCity(ctx) {
  const t0 = performance.now();
  const group = new THREE.Group();
  group.name = 'city';
  const mat = sharedCityMaterial();
  const lamps = [], pools = new PoolSet(), trees = [];
  const heights = new Grid(8, 0);
  const timing = {};
  const mark = (k) => { timing[k] = Math.round(performance.now() - t0); };

  // ── Boden und Rhein ──
  const gb = new EBuilder();
  buildGround(gb, lamps, pools, trees);
  buildPlazas(gb);
  const ground = bake(gb, mat, { name: 'ground', frustum: false });
  const water = createWater();
  group.add(ground, water);
  mark('boden');

  // ── Dom ──
  const db = new EBuilder();
  const dom = buildDom(db);
  group.add(bake(db, mat, { name: 'dom', vertexFn: dom.vertexFn }));
  if (dom.extra) group.add(dom.extra);
  dom.heights(heights);
  if (dom.lamps) for (const l of dom.lamps) lamps.push(l);
  for (const [x, z, r, k] of dom.pools) pools.add(x, 0.15, z, r, 0xffc98a, k);
  mark('dom');

  // ── Wahrzeichen und Brücken (drei Meshes: Innenstadt, Rhein, Ferne) ──
  const spots = { parakeets: [], domBell: dom.spots.domBell, stationClock: new THREE.Vector3(), paperBoat: new THREE.Vector3(), ships: [] };
  const lg = { center: new EBuilder(), rhein: new EBuilder(), far: new EBuilder() };
  const blinks = [];
  buildLandmarks(lg, heights, lamps, pools, blinks, spots);
  // Halsbandsittiche: Domfiale, Brückenbogen, Kranhaus, Baum am Rheinufer
  const treeZ = 621, treeX = bankL(treeZ) - 9;
  const perch = addBareTree(lg.center, treeX, treeZ, lamps);
  heights.circle(treeX, treeZ, 5, 11);
  const birds = [
    [lg.center, dom.spots.parakeet, 2.4],
    [lg.rhein, spots.bridgeParakeet, Math.PI / 2],
    [lg.rhein, spots.kranParakeet, 0.3],
    [lg.center, perch, -1.2],
  ];
  for (const [b, p, yaw] of birds) {
    addParakeet(b, p.x, p.y, p.z, yaw);
    spots.parakeets.push(new THREE.Vector3(p.x, p.y + 0.3, p.z));
  }
  delete spots.bridgeParakeet;
  delete spots.kranParakeet;
  for (const [k, b] of Object.entries(lg)) group.add(bake(b, mat, { name: 'wahrzeichen-' + k }));
  mark('wahrzeichen');

  // ── Füllhäuser in Kacheln ──
  const cap = buildCaps();
  const fill = generateFill(cap);
  mark('plan');
  const B = MAP.bounds;
  const tw = (B.x1 - B.x0) / TILES, td = (B.z1 - B.z0) / TILES;
  const tiles = [];
  for (let j = 0; j < TILES; j++) for (let i = 0; i < TILES; i++) {
    tiles.push({ b: new EBuilder(), x0: B.x0 + i * tw, x1: B.x0 + (i + 1) * tw, z0: B.z0 + j * td, z1: B.z0 + (j + 1) * td, n: 0 });
  }
  const tileOf = (x, z) => {
    const i = Math.min(TILES - 1, Math.max(0, Math.floor((x - B.x0) / tw))), j = Math.min(TILES - 1, Math.max(0, Math.floor((z - B.z0) / td)));
    return tiles[j * TILES + i];
  };
  let detailTris = 0;
  for (const H of fill.houses) {
    const t = tileOf(H.x, H.z);
    addHouse(t.b, H);
    // Kleinteile (Schornsteine, Gauben, Läden, Lichterketten) nur rund um Dom und Altstadt
    const dk = 1 - smoothstep(DETAIL.r * 0.55, DETAIL.r, Math.hypot(H.x - DETAIL.x, H.z - DETAIL.z));
    if (dk > 0.02) detailTris += addHouseDetail(t.b, H, lamps, dk);
    t.n++;
    heights.rect(H.x, H.z, H.w, H.d, H.rot, H.h + H.rh, 1);
  }
  // Laternenmasten und Lichtflecken der Straßenlampen in der Innenstadt (Köpfe sind Lichtpunkte)
  for (const l of fill.lamps) {
    const d = Math.hypot(l.x - DETAIL.x, l.z - DETAIL.z);
    if (d > DETAIL.r * 1.05) continue;
    if (d < DETAIL.r * 0.6) tileOf(l.x, l.z).b.geo(UNIT.walls4, 0x23262d, { at: [l.x, 0, l.z], scale: [0.2, l.y - 0.2, 0.2] });
    pools.add(l.x, 0.16, l.z, 5.2, l.color, 0.2 * (1 - smoothstep(DETAIL.r * 0.6, DETAIL.r * 1.05, d)) + 0.04);
  }
  // Ampeln: Masten in die Kacheln, Signallichter als eine Punktwolke
  const traffic = fill.signals.length ? buildTraffic(fill.signals, (x, z) => tileOf(x, z).b) : null;
  for (const p of fill.plates) {
    const t = tileOf(p.x, p.z);
    t.b.geo(UNIT.top, PLATE[p.district] || 0x5b6479, { at: [p.x, -0.8, p.z], rot: [0, p.rot, 0], scale: [p.w, 1, p.d], emit: 5 });
  }
  for (const tr of trees) addTree(tileOf(tr.x, tr.z).b, tr.x, tr.z, tr.s);
  for (const t of tiles) {
    if (!t.b.vertexCount) continue;
    t.mesh = bake(t.b, mat, { name: `kachel-${tiles.indexOf(t)}` });
    t.b = null;
    group.add(t.mesh);
  }
  mark('häuser');

  // ── Lichter ──
  for (const l of fill.lamps) lamps.push(l);
  const lampPts = lightPoints(lamps, { twinkle: 0.06, speed: 1.3 });
  lampPts.name = 'lampen';
  group.add(lampPts);
  group.add(pools.build('lichtflecken'));
  if (traffic) group.add(traffic);
  mark('lichter');

  // ── Leben: Zug, Schiffe, Boote, Uhr, Blinklichter ──
  const life = createLife(group, spots, mat, blinks);
  mark('leben');

  group.updateMatrixWorld(true);
  const ms = Math.round(performance.now() - t0);
  const info = { ms, timing, houses: fill.houses.length, lamps: lamps.length, signals: fill.signals.length, detailTris, tiles: tiles.filter((t) => t.mesh).map((t) => t.n) };
  console.info('[welt] Stadt gebaut', JSON.stringify(info));

  return {
    group, spots, info,
    update(dt, time) {
      life.update(dt, time);
      // Lage der Schiffe an das Wasser melden (Lichtschein und Bugscheinwerfer auf den Wellen)
      const U = water.material.uniforms;
      for (let i = 0; i < spots.ships.length && i < 3; i++) {
        const s = spots.ships[i];
        U.uShipA.value[i].set(s.pos.x, s.pos.z, Math.sin(s.yaw), Math.cos(s.yaw));
        U.uShipB.value[i].set(s.length, s.beam || 10, s.glow || 1, 0);
      }
    },
    focus(x, z, radius) {
      if (traffic) traffic.visible = x == null || radius == null; // Signallichter ohne ihre Masten nicht schweben lassen
      for (const t of tiles) {
        if (!t.mesh) continue;
        if (x == null || radius == null) { t.mesh.visible = true; continue; }
        const dx = Math.max(t.x0 - x, 0, x - t.x1), dz = Math.max(t.z0 - z, 0, z - t.z1);
        t.mesh.visible = dx * dx + dz * dz <= radius * radius;
      }
    },
    heightAt(x, z) { return heights.get(x, z); },
  };
}
