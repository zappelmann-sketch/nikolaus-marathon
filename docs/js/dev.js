// Werkbank: einzelne Bausteine der Welt ansehen, ohne das Spiel zu starten.
//
//   dev.html?view=sleigh            Helden-Schlitten        &run=1  galoppierend   &cheer=1 &fear=1 &lean=0.6 &boost=1
//   dev.html?view=bot               Schlitten eines Bot-Nikolaus
//   dev.html?view=crane             Autokran mit Haken
//   dev.html?view=props             alle Requisiten in einer Reihe (Reihenfolge steht unten links)
//   dev.html?view=people            Figuren in allen Haltungen
//   dev.html?view=market:dom        Markt (mediapark | dom | altstadt | hafen), samt Stadt drumherum
//   dev.html?view=city              ganze Stadt
//   dev.html?view=landmark:dom      Kamera auf ein Wahrzeichen aus MAP.landmarks (oder dom, hohenzollern, deutzer, severins)
// Kamera:  &cam=abstand,azimut,höhenwinkel[,zielX,zielY,zielZ]   (Grad; Azimut 0 = Blick von Süden nach Norden)
// Sonst:   &day=1 helles Arbeitslicht · &q=low|mid|high · &nocity=1 Stadt weglassen · &dark=0..1 Marktlichter dimmen
// Maus/Finger: ziehen = drehen, Rad/zwei Finger = Abstand, Umschalt+ziehen = Ziel verschieben.
import * as THREE from 'three';
import { Engine } from './core/engine.js';
import { FX } from './core/fx.js';
import { Audio } from './core/audio.js';
import { urlParams, clamp, Emitter, RNG } from './core/util.js';
import { stats } from './core/build.js';
import { loadModules } from './world/index.js';
import { createSky } from './world/sky.js';
import { MAP } from './world/map.js';

const params = urlParams();
const info = document.getElementById('info');
const engine = new Engine(document.getElementById('gl'), { quality: params.q || 'high' });
engine.autoQuality = false;
const noop = () => {};
const uiStub = new Proxy({}, { get: () => new Proxy(noop, { get: () => noop }) });
const ctx = { engine, scene: engine.scene, camera: engine.camera, cam: engine.cam, fx: new FX(engine.scene), audio: new Audio(), ui: uiStub, params, flags: {}, events: new Emitter(), roundRng: new RNG(7), session: null };

const [what, arg] = String(params.view || 'sleigh').split(':');
const orbit = { dist: 30, az: 30, el: 18, target: new THREE.Vector3(0, 2, 0) };
const updaters = [];
let subject = null, note = '';

async function build() {
  const mods = await loadModules();
  const world = (ctx.world = { ...mods });
  world.sky = createSky(ctx);
  ctx.scene.add(world.sky.group);
  const needCity = ['market', 'city', 'landmark'].includes(what) && !params.nocity;
  if (needCity) {
    world.city = mods.createCity(ctx);
    ctx.scene.add(world.city.group);
    updaters.push((dt, t) => world.city.update(dt, t));
  } else {
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x2a3350 }));
    ctx.scene.add(ground);
  }
  world.sleigh = mods.createSleigh({ hero: true });

  if (what === 'sleigh' || what === 'bot') {
    const s = what === 'sleigh' ? world.sleigh : mods.createSleigh({ hero: false, color: 0x3a7bd5, name: 'Dom-Klaus' });
    s.group.position.y = 1.2;
    ctx.scene.add(s.group);
    Object.assign(s.state, { gallop: params.run ? 0.9 : 0, speed: params.run ? 22 : 0, cheer: Number(params.cheer) || 0, fear: Number(params.fear) || 0, lean: Number(params.lean) || 0, boost: Number(params.boost) || 0 });
    updaters.push((dt, t) => s.update(dt, t));
    subject = s.group;
    Object.assign(orbit, { dist: what === 'sleigh' ? 30 : 18, target: new THREE.Vector3(0, 3.4, 2) });
    note = `dims ${JSON.stringify(s.dims)}`;
  } else if (what === 'crane') {
    const c = mods.createCrane();
    ctx.scene.add(c.group);
    const hook = new THREE.Vector3(0, 30, c.reach);
    updaters.push((dt, t) => { hook.set(Math.sin(t * 0.8) * 4, 30 + Math.sin(t * 0.5) * 6, c.reach + Math.cos(t * 0.6) * 2); c.setHook(hook); c.update(dt, t); });
    subject = c.group;
    Object.assign(orbit, { dist: 95, el: 12, target: new THREE.Vector3(0, 28, 8) });
  } else if (what === 'props') {
    const g = new THREE.Group();
    const names = Object.keys(mods.props);
    names.forEach((n, i) => {
      const r = mods.props[n]();
      const o = r.group || r;
      o.position.set((i - (names.length - 1) / 2) * 5, n === 'ring' ? 8 : 1, 0);
      g.add(o);
      if (r.update) updaters.push((dt, t) => r.update(dt, t));
      if (r.setLit) r.setLit(1);
    });
    ctx.scene.add(g);
    subject = g;
    Object.assign(orbit, { dist: 44, el: 14, target: new THREE.Vector3(0, 2, 0) });
    note = 'Reihenfolge: ' + names.join(' · ');
  } else if (what === 'people') {
    const poses = ['stand', 'sit', 'cheer', 'duck', 'lie', 'dangle', 'wave'];
    const c = new mods.Crowd(poses.length * 3, { rng: new RNG(3) });
    poses.forEach((p, i) => { for (let k = 0; k < 3; k++) { const n = i * 3 + k; c.place(n, (i - 3) * 2.2, 0, k * 2.2 - 2, k * 0.6); if (p === 'lie') c.dive(n, 0, 1); else c.pose(n, p); } });
    ctx.scene.add(c.group);
    updaters.push((dt, t) => c.update(dt, t));
    subject = c.group;
    Object.assign(orbit, { dist: 17, el: 16, target: new THREE.Vector3(0, 1, 0) });
    note = 'von links: ' + poses.join(' · ');
  } else if (what === 'market') {
    const id = arg || 'dom';
    const m = mods.buildMarket(id, ctx, {});
    ctx.scene.add(m.group);
    if (params.dark != null && m.setLights) m.setLights(Number(params.dark));
    updaters.push((dt, t) => m.update(dt, t));
    subject = m.group;
    Object.assign(orbit, { dist: 150, el: 28, target: m.center.clone().setY(6) });
    note = 'anchors: ' + Object.keys(m.anchors).join(', ');
  } else if (what === 'landmark') {
    const all = { dom: MAP.dom, ...MAP.landmarks };
    for (const [k, b] of Object.entries(MAP.bridges)) all[k] = { x: (b.x0 + b.x1) / 2, z: b.z, h: 40 };
    const l = Array.isArray(all[arg]) ? all[arg][1] : all[arg] || MAP.dom;
    subject = world.city.group;
    Object.assign(orbit, { dist: 260, el: 16, target: new THREE.Vector3(l.x, (l.h || 80) * 0.4, l.z) });
  } else {
    subject = world.city ? world.city.group : ctx.scene;
    Object.assign(orbit, { dist: 1500, el: 32, target: new THREE.Vector3(-100, 0, 250) });
  }

  if (params.cam) {
    const c = params.cam.split(',').map(Number);
    if (c[0]) orbit.dist = c[0];
    if (c.length > 1) orbit.az = c[1];
    if (c.length > 2) orbit.el = c[2];
    if (c.length > 5) orbit.target.set(c[3], c[4], c[5]);
  }
  if (params.day) engine.mood({ exposure: 1.5, hemi: 3.2, moon: 2.6, fog: 0.0004 });
}

// Kamerasteuerung
const cv = engine.canvas;
const ptr = new Map();
let pinch = 0;
cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = 0; });
cv.addEventListener('pointerup', (e) => ptr.delete(e.pointerId));
cv.addEventListener('pointermove', (e) => {
  const p = ptr.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (ptr.size === 2) {
    const [a, b] = [...ptr.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) orbit.dist *= pinch / d;
    pinch = d;
  } else if (e.shiftKey) {
    const right = new THREE.Vector3().setFromMatrixColumn(engine.camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(engine.camera.matrixWorld, 1);
    orbit.target.addScaledVector(right, -dx * orbit.dist * 0.0015).addScaledVector(up, dy * orbit.dist * 0.0015);
  } else { orbit.az -= dx * 0.3; orbit.el = clamp(orbit.el + dy * 0.3, -10, 89); }
});
cv.addEventListener('wheel', (e) => { e.preventDefault(); orbit.dist *= Math.exp(e.deltaY * 0.001); }, { passive: false });

const pos = new THREE.Vector3();
let last = performance.now(), frames = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = engine.time;
  for (const u of updaters) u(dt, t);
  ctx.fx.update(dt);
  const az = (orbit.az * Math.PI) / 180, el = (orbit.el * Math.PI) / 180;
  pos.set(orbit.target.x + Math.sin(az) * Math.cos(el) * orbit.dist, orbit.target.y + Math.sin(el) * orbit.dist, orbit.target.z + Math.cos(az) * Math.cos(el) * orbit.dist);
  engine.cam.snap(pos, orbit.target, Number(params.fov) || 45);
  ctx.world.sky.update(dt, t, engine.camera);
  engine.render(dt);
  if (++frames % 20 === 0) {
    const i = engine.info, s = subject ? stats(subject) : { tris: 0, calls: 0 };
    info.textContent = `${params.view || 'sleigh'}  ·  Objekt: ${s.tris} Dreiecke, ${s.calls} Aufrufe  ·  Bild: ${i.tris} Dreiecke, ${i.calls} Aufrufe, ${i.ms} ms\ncam=${Math.round(orbit.dist)},${Math.round(orbit.az)},${Math.round(orbit.el)},${orbit.target.toArray().map((v) => Math.round(v)).join(',')}\n${note}`;
    window.__stats = { object: s, frame: i };
  }
}

build().then(() => { requestAnimationFrame(loop); setTimeout(() => { window.__ready = true; }, 300); })
  .catch((e) => { console.error(e); info.textContent = 'Fehler: ' + e.message; window.__ready = true; });
