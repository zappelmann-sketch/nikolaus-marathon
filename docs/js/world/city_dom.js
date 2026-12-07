// Kölner Dom nach MAP.dom samt Domplatte, nachts angestrahlt.
// Aufbau in Teilen: city_dom_kit.js (gotische Bauteile: Maßwerkfenster, Portale, Wimperge, Fialen, Strebebögen, Figuren),
// city_dom_tex.js (Canvas-Texturen: Bleiglasfenster, Maßwerk, Stein), city_dom_west.js (Westtürme und Westfassade),
// city_dom_body.js (Langhaus, Querhaus, Vierungsturm, Chor mit Kapellenkranz), city_dom_platte.js (Belag, Laternen, Bäume).
// Drei Meshes in dom.extra: Stein (Stadtmaterial + Quaderstruktur), Bleiglas (Atlas, leuchtet von innen),
// Maßwerk (durchbrochene Helme, Brüstungen, Blendmaßwerk, Tympana, Türen; Alpha-Test). Der übergebene Builder bleibt leer.
// Licht entsteht über Leuchtwerte je Ecke (vertexFn): unten hell angestrahlt, nach oben dunkler, über jeder Galerie ein
// Streiflicht, die Spitzen wieder mit Lichtakzent.
import * as THREE from 'three';
import { MAP } from './map.js';
import { EBuilder, bake } from './city_kit.js';
import { Kit, EM, glassLayout } from './city_dom_kit.js';
import { GlassSet, TexSet, glassAtlas, traceryAtlas, domMaterial } from './city_dom_tex.js';
import { buildWest, spireSpec } from './city_dom_west.js';
import { buildBody } from './city_dom_body.js';
import { buildPlatte } from './city_dom_platte.js';

/** Leuchtwert für Dach und Platz: knapp unter der Steinmaske des Shaders (0,095), Farbe gleicht die Helligkeit aus. */
const EM_LOW = 0.085;

/**
 * Baut den Dom. b (der Builder der Stadt) bleibt leer; alles steckt in extra (drei Meshes).
 * Rückgabe: { vertexFn, extra, heights(grid), spots: { domBell, parakeet }, pools: [[x, z, r, k], ...], lamps: [{ x, y, z, color, size }, ...] }
 */
export function buildDom(b) {
  const D = MAP.dom;
  const eb = new EBuilder(), glass = new GlassSet(), tex = new TexSet();
  const kit = new Kit(eb, glass, tex);
  const pools = [], lamps = [];
  const { perch } = buildWest(kit);
  buildBody(kit);
  // Höhen der Platz-Ausstattung erst merken, eingetragen wird in heights(grid)
  const later = [];
  buildPlatte(kit, lamps, pools, { circle: (...a) => later.push(a) });

  // ── Flugwarnlichter (pulsierend) und Scheinwerfer am Boden ──
  for (const s of [-1, 1]) lamps.push({ x: D.towerX, y: D.spireTopY + 6.4, z: s * D.towerZ, color: 0xff3020, size: 2.6, twinkle: 0.85, speed: 1.6 });
  lamps.push({ x: D.flecheX, y: D.flecheY + 1.1, z: 0, color: 0xff3020, size: 1.8, twinkle: 0.85, speed: 1.6 });
  const fx = D.towerX - D.towerW / 2 - 9;
  for (const z of [-30, -14, 14, 30]) lamps.push({ x: fx, y: 0.9, z, color: 0xfff0d0, size: 1.1, twinkle: 0 });
  for (const s of [-1, 1]) for (let x = -40; x < 70; x += 15.3) lamps.push({ x, y: 0.8, z: s * (D.aisleHalfW + 9), color: 0xfff0d0, size: 0.9, twinkle: 0 });

  // ── Lichtflecken der Scheinwerfer ──
  const ncx = (D.naveX0 + D.naveX1) / 2, aw = D.aisleHalfW;
  for (const s of [-1, 1]) {
    pools.push([D.towerX - 20, s * D.towerZ, 18, 0.75], [ncx - 30, s * (aw + 12), 20, 0.5], [ncx + 20, s * (aw + 12), 20, 0.5],
      [D.transeptX, s * (D.transeptHalfLen + 8), 16, 0.6], [D.choirX + 14, s * 30, 16, 0.45]);
  }
  pools.push([D.towerX - D.towerW / 2 - 16, 0, 20, 0.8], [D.choirX + 38, 0, 18, 0.5]);

  // ── Farbe und Leuchtwert je Ecke ──
  const tLevels = [0, 26, 52, D.octY];
  const bLevels = [0, D.aisleY, D.eavesY];
  const near = (a, v) => Math.abs(a - v) < 2e-4;
  const vertexFn = (i, pos, col, em) => {
    const e0 = em[i];
    if (e0 >= 1) return;
    const x = pos[i * 3], y = pos[i * 3 + 1];
    if (near(e0, EM.plaza)) { const k = 0.2 / EM_LOW; col[i * 3] *= k; col[i * 3 + 1] *= k; col[i * 3 + 2] *= k; em[i] = EM_LOW; return; }
    if (near(e0, EM.roof)) {
      const t = smooth(D.aisleY, D.ridgeY, y), k = ((0.95 - 0.25 * t) * (0.2 - 0.08 * t)) / EM_LOW;
      col[i * 3] *= k; col[i * 3 + 1] *= k; col[i * 3 + 2] *= k;
      em[i] = EM_LOW;
      return;
    }
    // Stein: unten hell angestrahlt, nach oben dunkler; Streiflicht über jeder Galerie
    let e = 0.56 - 0.32 * smooth(0, 95, y);
    const lv = x < D.naveX0 - 1 ? tLevels : bLevels;
    let L = 0;
    for (const l of lv) if (y >= l - 0.05) L = l;
    e += 0.2 * Math.exp(-(y - L) / 4.5);
    if (y > D.spireBaseY) e = 0.5 - 0.14 * smooth(D.spireBaseY + 6, D.spireTopY - 14, y) + 0.3 * smooth(D.spireTopY - 12, D.spireTopY + 3, y);
    if (near(e0, EM.bright)) e = Math.max(e, 0.75);
    const g = 1.06 - 0.3 * smooth(4, 125, y);
    col[i * 3] *= g; col[i * 3 + 1] *= g * 0.95; col[i * 3 + 2] *= g * 0.84;
    em[i] = Math.min(0.9, Math.max(0.1, e));
  };

  // ── Höhen für das Raster (Dachhöhe; Flugrunden und Kollision) ──
  const heights = (grid) => {
    for (const s of [-1, 1]) {
      const tz = s * D.towerZ;
      grid.rect(D.towerX, tz, D.towerW + 1, D.towerW + 1, 0, D.spireBaseY + 7, 0);
      grid.circle(D.towerX, tz, D.spireBaseR, 0, (d) => D.spireTopY + 5 - (d / D.spireBaseR) * (D.spireTopY - D.spireBaseY));
    }
    grid.rect(-61.25, 0, 27, 23, 0, D.ridgeY + 4, 0);
    grid.rect((D.naveX0 + D.choirX) / 2, 0, D.choirX - D.naveX0, D.naveHalfW * 2 + 2, 0, D.ridgeY, 0);
    grid.rect((D.naveX0 + D.choirX) / 2, 0, D.choirX - D.naveX0, (aw + 5) * 2, 0, 44, 0);
    grid.rect(D.transeptX, 0, D.transeptHalfW * 2 + 2, D.transeptHalfLen * 2 + 6, 0, D.ridgeY + 4, 0);
    grid.circle(D.flecheX, 0, 5, D.flecheY + 3);
    grid.circle(D.choirX, 0, D.naveHalfW + 1, D.ridgeY);
    grid.circle(D.choirX, 0, aw + 10, 44);
    for (const s of [-1, 1]) for (const sx of [-1, 1]) grid.circle(D.transeptX + sx * (D.transeptHalfW - 1.5), s * (D.transeptHalfLen + 0.6), 4.5, 70);
    for (const a of later) grid.circle(...a);
  };

  // ── Meshes: Stein, Bleiglas, Maßwerk ──
  const extra = new THREE.Group();
  extra.name = 'dom-extra';
  const stone = bake(eb, domMaterial(), { name: 'dom-stein', vertexFn });
  const ga = glassAtlas({ west: glassLayout(9, 15.4, 4, 0), north: glassLayout(10, 19, 4, 1), south: glassLayout(10, 19, 4, 1) });
  const ta = traceryAtlas(spireSpec());
  extra.add(stone, glass.build(ga.mat, 'dom-glas'), tex.build(ta.mat, 'dom-masswerk', vertexFn));
  extra.userData.tris = stone.userData.tris + glass.tris + tex.tris;

  const parakeet = perch || new THREE.Vector3(D.towerX - 12, 59, D.towerZ + 12);
  return { vertexFn, extra, heights, pools, lamps, spots: { domBell: new THREE.Vector3(D.towerX, 62, D.towerZ), parakeet } };
}

function smooth(a, b, v) { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }
