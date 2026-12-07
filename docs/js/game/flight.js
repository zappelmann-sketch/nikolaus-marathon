// Flug-Engine: gemeinsame Grundlage der Flugrunden 2, 3, 5, 8 und 10.
//
// Bahn (Track): weiche Kurve durch Wegpunkte, nach Bogenlänge vermessen. Lage auf der Bahn = (s, ox, oy):
//   s  = Strecke in m ab Bahnanfang, ox = Versatz nach rechts (in Flugrichtung), oy = Versatz nach oben (senkrecht zur Bahn).
//   track.frame(s, F) liefert das ruckfreie Begleitdreibein { pos, fwd, right, up, bank }, track.point(s, ox, oy, out) die Weltposition.
//
// Flight: der Helden-Schlitten auf der Bahn – Steuerart, Tempo, Lage, Verfolgerkamera, Effekte, Mitflieger, Zwischenstand.
//   const fl = new Flight(this, MAP.routes.r02, { mode: 'free', speed: 34, maxX: 13, maxY: 8 });
//   frame(dt, time) { this.fl.frame(dt, time); }   ← in JEDER Phase aufrufen (lenkt, bewegt, posiert, Kamera, Effekte)
//   start()         { this.fl.go(); }               ← losfliegen
//   Steuerarten: 'free' (Finger ziehen / Pfeile), 'lanes' (Wischen, fl.swipe(dir)), 'hold' (Halten = steigen), 'rail' (keine)
//   Tempo:       fl.vBase, fl.kick(dv), fl.brake(dv), fl.boost(sek), fl.bump(stärke)
//   Mitflieger:  fl.addOthers({ mode: 'race', finishS, arrival: (punkte) => sekunden }) oder { mode: 'escort' }
//
// ItemSet: viele gleiche Dinge (Geschenke, Zimtsterne …) in Bahnkoordinaten, instanziert, mit Berührungsprüfung.
// Tosser:  kleine Wurfteile mit Schwerkraft (Mützen, Federn, Geschenke), aus einem festen Vorrat.
//
// Regeln: pro Frame keine Speicheranforderungen (alle Hilfsobjekte liegen auf Modulebene oder im Objekt), alles über dt.
import * as THREE from 'three';
import { MAP, routeCurve } from '../world/map.js';
import { clamp, damp, lerp, angleDiff, smoothstep, RNG } from '../core/util.js';
import { PAL } from '../core/build.js';

const Y = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _m = new THREE.Matrix4(), _s3 = new THREE.Vector3(1, 1, 1);
const _c1 = new THREE.Vector3(), _c2 = new THREE.Vector3();
const LOOP = { vol: 0, pitch: 1 }, LOOP2 = { vol: 0, pitch: 1 }, LOOP3 = { vol: 0.6, pitch: 1 };

/** Wird gerade am PC (Tastatur/Maus) gespielt? Richtet sich nach input.device, sonst nach der Art des Zeigegeräts. */
export function pcMode(ctx) {
  const d = ctx.input && ctx.input.device;
  if (d) return d === 'pc';
  try { return !window.matchMedia('(pointer: coarse)').matches; } catch { return true; }
}
/** Passender Hinweis der Runde (Finger oder PC). */
export function hintText(round) {
  const m = round.meta;
  return pcMode(round.ctx) && m.hintPc ? m.hintPc : m.hint;
}
/** Leertaste in Booster-Runden: höchstens ein Boost je Tastendruck, auch wenn Kern und Runde ihn beide melden. */
export function boostOnce(round) {
  const now = performance.now();
  if (now - (round._boostAt || 0) < 250) return false;
  round._boostAt = now;
  return true;
}

/** Begleitdreibein an einer Stelle der Bahn. */
export class Frame {
  constructor() {
    this.pos = new THREE.Vector3();
    this.fwd = new THREE.Vector3(0, 0, 1);
    this.right = new THREE.Vector3(-1, 0, 0);
    this.up = new THREE.Vector3(0, 1, 0);
    this.bank = 0;
    this.s = 0;
  }
}

// ───────────────────────────── Bahn ─────────────────────────────
/**
 * Bahn durch Wegpunkte [[x,y,z], …]. Abgetastet in gleichen Abständen (step m), Querneigung aus der waagerechten Krümmung.
 *   track.length · track.frame(s, F) · track.point(s, ox, oy, out) · track.closest(x, z) → { s, ox } · track.sAtZ(z)
 * s außerhalb 0..length wird geradlinig fortgesetzt.
 */
export class Track {
  constructor(points, { step = 1, speedRef = 36, bankScale = 1, maxBank = 0.42, smooth = 34 } = {}) {
    this.points = points;
    const curve = routeCurve(points);
    let approx = 0;
    for (let i = 1; i < points.length; i++) approx += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1], points[i][2] - points[i - 1][2]);
    curve.arcLengthDivisions = Math.max(200, Math.ceil(approx * 2));
    const L = curve.getLength();
    const n = Math.max(3, Math.ceil(L / step) + 1);
    this.n = n; this.length = L; this.ds = L / (n - 1);
    const P = (this.P = new Float32Array(n * 3)), T = (this.T = new Float32Array(n * 3)), B = (this.B = new Float32Array(n));
    const p = new THREE.Vector3(), t = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      curve.getPointAt(u, p);
      curve.getTangentAt(u, t).normalize();
      P[i * 3] = p.x; P[i * 3 + 1] = p.y; P[i * 3 + 2] = p.z;
      T[i * 3] = t.x; T[i * 3 + 1] = t.y; T[i * 3 + 2] = t.z;
    }
    // Querneigung: tan(φ) = v²·κ/g aus der waagerechten Krümmung, begrenzt und zweimal geglättet (ruckfrei)
    const yaw = new Float32Array(n);
    for (let i = 0; i < n; i++) yaw[i] = Math.atan2(T[i * 3], T[i * 3 + 2]);
    const k = Math.max(1, Math.round(4 / this.ds));
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - k), b = Math.min(n - 1, i + k);
      const kappa = b > a ? angleDiff(yaw[a], yaw[b]) / ((b - a) * this.ds) : 0;
      raw[i] = clamp(Math.atan((-kappa * speedRef * speedRef) / 9.81) * bankScale, -maxBank, maxBank);
    }
    const w = Math.max(1, Math.round(smooth / 2 / this.ds));
    const box = (src, dst) => {
      let acc = 0;
      const cnt = (i) => Math.min(n - 1, i + w) - Math.max(0, i - w) + 1;
      for (let i = 0; i <= Math.min(n - 1, w); i++) acc += src[i];
      for (let i = 0; i < n; i++) {
        dst[i] = acc / cnt(i);
        const add = i + w + 1, rem = i - w;
        if (add < n) acc += src[add];
        if (rem >= 0) acc -= src[rem];
      }
    };
    const tmp = new Float32Array(n);
    box(raw, tmp); box(tmp, B);
  }

  /** Begleitdreibein bei s (out wird befüllt). */
  frame(s, out) {
    const n = this.n, P = this.P, T = this.T;
    let i, k = 0, ext = 0;
    if (s <= 0) { i = 0; ext = s; } else if (s >= this.length) { i = n - 2; k = 1; ext = s - this.length; } else {
      const f = s / this.ds;
      i = Math.min(n - 2, f | 0);
      k = f - i;
    }
    const a = i * 3, b = a + 3;
    out.fwd.set(T[a] + (T[b] - T[a]) * k, T[a + 1] + (T[b + 1] - T[a + 1]) * k, T[a + 2] + (T[b + 2] - T[a + 2]) * k).normalize();
    out.pos.set(P[a] + (P[b] - P[a]) * k, P[a + 1] + (P[b + 1] - P[a + 1]) * k, P[a + 2] + (P[b + 2] - P[a + 2]) * k);
    if (ext) out.pos.addScaledVector(out.fwd, ext);
    out.right.crossVectors(out.fwd, Y);
    const l = out.right.length();
    if (l < 1e-4) out.right.set(-1, 0, 0); else out.right.multiplyScalar(1 / l);
    out.up.crossVectors(out.right, out.fwd);
    out.bank = ext ? 0 : this.B[i] + (this.B[i + 1] - this.B[i]) * k;
    out.s = s;
    return out;
  }

  /** Weltposition zu Bahnkoordinaten (s, ox, oy). */
  point(s, ox, oy, out = new THREE.Vector3()) {
    this.frame(s, TF);
    return out.copy(TF.pos).addScaledVector(TF.right, ox).addScaledVector(TF.up, oy);
  }

  /** Höhe der Bahn bei s. */
  y(s) { return this.frame(s, TF).pos.y; }

  /** Nächste Stelle der Bahn zu einem Punkt (waagerecht). sMin/sMax begrenzen die Suche. Rückgabe: { s, ox, d } (gemeinsames Objekt!). */
  closest(x, z, sMin = 0, sMax = this.length) {
    const P = this.P, n = this.n;
    const i0 = clamp(Math.floor(sMin / this.ds), 0, n - 1), i1 = clamp(Math.ceil(sMax / this.ds), 0, n - 1);
    let best = Infinity, bi = i0;
    for (let i = i0; i <= i1; i++) {
      const dx = P[i * 3] - x, dz = P[i * 3 + 2] - z, d = dx * dx + dz * dz;
      if (d < best) { best = d; bi = i; }
    }
    // fein nachziehen: Projektion auf die Tangente
    this.frame(bi * this.ds, TF);
    const dx = x - TF.pos.x, dz = z - TF.pos.z;
    const h = Math.hypot(TF.fwd.x, TF.fwd.z) || 1;
    const along = (dx * TF.fwd.x + dz * TF.fwd.z) / h;
    const s = clamp(bi * this.ds + along, 0, this.length);
    this.frame(s, TF);
    const rx = TF.right.x, rz = TF.right.z, rl = Math.hypot(rx, rz) || 1;
    CL.s = s; CL.ox = ((x - TF.pos.x) * rx + (z - TF.pos.z) * rz) / rl; CL.d = Math.hypot(x - TF.pos.x, z - TF.pos.z);
    return CL;
  }

  /** Strecke, an der die Bahn zuerst die Breite z kreuzt (für Brücken). */
  sAtZ(z, sMin = 0) {
    const P = this.P, n = this.n;
    for (let i = Math.max(1, Math.floor(sMin / this.ds)); i < n; i++) {
      const z0 = P[(i - 1) * 3 + 2], z1 = P[i * 3 + 2];
      if ((z0 - z) * (z1 - z) <= 0 && z0 !== z1) return (i - 1 + (z - z0) / (z1 - z0)) * this.ds;
    }
    return -1;
  }

  /** Mittlere Flugrichtung zwischen s0 und s1 (für Schneetreiben). */
  meanDir(s0, s1, out = new THREE.Vector3()) {
    this.point(s1, 0, 0, out);
    this.point(s0, 0, 0, _w);
    return out.sub(_w).normalize();
  }
}
const TF = new Frame();
const CL = { s: 0, ox: 0, d: 0 };

// ───────────────────────────── Hilfen ─────────────────────────────
/** Kritisch gedämpfte Feder (ohne Überschwingen). st = { x, v }. */
function spring(st, target, omega, dt) {
  const f = 1 + 2 * dt * omega, oo = omega * omega, hoo = dt * oo, hhoo = dt * hoo;
  const det = 1 / (f + hhoo);
  const x = (f * st.x + dt * st.v + hhoo * target) * det;
  st.v = (st.v + hoo * (target - st.x)) * det;
  st.x = x;
}

/** Objekt längs einer Richtung ausrichten (vorn = +Z), mit Rolle um die Längsachse. */
export function orient(obj, dir, roll = 0) {
  const h = Math.hypot(dir.x, dir.z);
  obj.rotation.set(-Math.atan2(dir.y, h), Math.atan2(dir.x, dir.z), roll, 'YXZ');
  return obj;
}

/**
 * Macht aus einem Requisit (Gruppe mit Meshes, auch verschachtelt) instanzierte Meshes: ein Zeichenaufruf je Teil für alle Kopien.
 * Leuchtpunkte (Points) im Requisit entfallen dabei. Rückgabe: { group, count, set(i, matrix), commit() } oder null.
 */
export function instanced(proto, count) {
  proto.updateMatrixWorld(true);
  const group = new THREE.Group();
  group.name = 'inst:' + (proto.name || 'prop');
  const meshes = [];
  proto.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.geometry) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const im = new THREE.InstancedMesh(g, o.material, count);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.frustumCulled = false;
    im.name = o.name;
    meshes.push(im);
    group.add(im);
  });
  if (!meshes.length) return null;
  _m.makeScale(0, 0, 0);
  for (const im of meshes) for (let i = 0; i < count; i++) im.setMatrixAt(i, _m);
  return {
    group, count, meshes,
    set(i, m) { for (const im of meshes) im.setMatrixAt(i, m); },
    commit() { for (const im of meshes) im.instanceMatrix.needsUpdate = true; },
  };
}

/** Gruppe eines Requisits (manche Requisiten liefern { group, … }, andere direkt die Gruppe). */
export const propGroup = (p) => (p && p.isObject3D ? p : p && p.group);

// ───────────────────────────── Wurfteile ─────────────────────────────
/**
 * Kleine Wurfteile mit Schwerkraft und Drehung, fester Vorrat. Die Objekte bleiben unter parent und werden wiederverwendet.
 *   const t = new Tosser(parent, () => props.hat(), 6);   t.toss(pos, vel, { onLand, ground })
 * ground: Zahl oder (x, z) => Höhe; onLand(pos, data) wird einmal aufgerufen, danach verschwindet das Teil (fade = Restzeit).
 */
export class Tosser {
  constructor(parent, make, max = 6) {
    this.items = [];
    for (let i = 0; i < max; i++) {
      const obj = propGroup(make());
      obj.visible = false;
      parent.add(obj);
      this.items.push({ obj, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0, grav: -14, drag: 0.3, ground: -1e9, onLand: null, data: null, landed: false, scale: 1 });
    }
    this.cursor = 0;
  }
  toss(pos, vel, o = {}) {
    const it = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    it.obj.position.copy(pos);
    it.obj.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    it.vel.copy(vel);
    const sp = o.spin ?? 7;
    it.spin.set((Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp);
    it.life = o.life ?? 2.2; it.grav = o.gravity ?? -14; it.drag = o.drag ?? 0.3;
    it.ground = o.ground ?? -1e9; it.onLand = o.onLand || null; it.data = o.data ?? null; it.landed = false;
    it.scale = o.scale ?? 1;
    it.obj.scale.setScalar(it.scale);
    it.obj.visible = true;
    return it;
  }
  update(dt) {
    for (const it of this.items) {
      if (!it.obj.visible) continue;
      it.life -= dt;
      if (it.life <= 0) { it.obj.visible = false; continue; }
      const o = it.obj;
      if (!it.landed) {
        const d = Math.exp(-it.drag * dt);
        it.vel.x *= d; it.vel.z *= d;
        it.vel.y = it.vel.y * d + it.grav * dt;
        o.position.addScaledVector(it.vel, dt);
        o.rotation.x += it.spin.x * dt; o.rotation.y += it.spin.y * dt; o.rotation.z += it.spin.z * dt;
        const g = typeof it.ground === 'function' ? it.ground(o.position.x, o.position.z) : it.ground;
        if (o.position.y <= g && it.vel.y < 0) {
          o.position.y = g;
          it.landed = true;
          it.life = Math.min(it.life, 0.9);
          if (it.onLand) { const fn = it.onLand; it.onLand = null; fn(o.position, it.data, it); }
        }
      } else {
        o.scale.setScalar(it.scale * clamp(it.life / 0.5));
      }
    }
  }
}

// ───────────────────────────── Flug ─────────────────────────────
const CAM = {
  back: 21, up: 8.5, ahead: 34, lookUp: 4.2, followX: 0.55, followY: 0.6, aimX: 0.7, aimY: 0.6,
  backP: 30, upP: 17, aheadP: 50, lookUpP: 1.5,
  fov: 54, fovSpeed: 13, lambda: 7, roll: 0.26, floor: 2.5, level: 0.7, levelT: 0.45,
};

export class Flight {
  /**
   * round: die Runde · route: Wegpunkte oder Track.
   * o: { mode, speed, s0, maxX, maxY, minY, lanes, laneOmega, sens, cam: {...}, track: {...},
   *      yMin, yMax, lift, sink (Steuerart 'hold', absolute Höhe), trail: true, progress: (fl) => 0..1 }
   */
  constructor(round, route, o = {}) {
    this.r = round;
    this.ctx = round.ctx;
    this.sleigh = round.sleigh;
    this.track = route instanceof Track ? route : new Track(route, o.track);
    this.mode = o.mode || 'rail';
    this.vBase = o.speed ?? 34;
    this.vMin = o.vMin ?? 0;
    this.v = 0;
    this.s = o.s0 ?? 0;
    this.sEnd = o.sEnd ?? this.track.length;
    this.lat = { x: 0, v: 0 };
    this.ver = { x: 0, v: 0 };
    this.tx = 0; this.ty = 0;
    this.maxX = o.maxX ?? 12; this.maxY = o.maxY ?? 8; this.minY = o.minY ?? -this.maxY;
    this.restY = o.restY ?? 0;
    this.limX = this.maxX; this.limY0 = this.minY; this.limY1 = this.maxY; // aktuelle Grenzen (Runde darf sie enger ziehen)
    this.sens = o.sens ?? 1;
    this.recenter = o.recenter ?? 0.55;
    this.omega = o.omega ?? 6.5;
    this.lanes = o.lanes || [-3, 0, 3];
    this.lane = (this.lanes.length - 1) >> 1;
    this.laneOmega = o.laneOmega ?? 15;
    // 'hold' und 'height': absolute Höhe
    this.alt = this.mode === 'hold' || this.mode === 'height';
    this.yMin = o.yMin ?? 0; this.yMax = o.yMax ?? 40;
    this.lift = o.lift ?? 34; this.sink = o.sink ?? 24; this.vDrag = o.vDrag ?? 2.4;
    this.y = 0; this.vy = 0; this.holding = false;
    // 'height': Zielhöhe, die der Finger (ziehen) bzw. W/S verschiebt; die Höhe folgt ihr weich (kritisch gedämpft)
    this.yAim = null;
    this.aimRate = o.aimRate ?? 12; // m/s bei gehaltener Taste
    this.aimOmega = o.aimOmega ?? 4;
    this.dragRange = o.dragRange ?? 0.42; // Anteil der Bildhöhe für den ganzen Höhenbereich
    this._ys = { x: 0, v: 0 };
    this._kx = 0; this._ky = 0; // weich anlaufende Tastenlenkung
    this.ground = o.ground || null; // (x, z) → Bodenhöhe für die Kamera (Standard: city.heightAt)
    this.yTarget = null; this.yLambda = 2.5; // gesetzt: Höhe wird geführt statt gesteuert
    this.guard = null; // (fl, dt) → darf fl.y / fl.vy nach der Höhenrechnung korrigieren
    this.camS = 0; // Bahnstelle der Kamera (für Kamera-Haken)
    this.auto = false;
    this.running = false;
    this.steer = true; // Eingaben annehmen (nur während des Spiels)
    this.poseOn = true; // Schlitten setzen
    this.camOn = true; // Kamera führen
    this.camCeil = null; // (x, z) → höchste Kamerahöhe oder Infinity
    this.cam = { ...CAM, ...(o.cam || {}) };
    this.trail = o.trail ?? true;
    this.progressFn = o.progress || null;
    this.dims = this.sleigh.dims || { length: 17.5, width: 4.4, height: 6.6, front: 11.5, back: -5.1, ringY: 6.2 };
    this.cy = this.dims.height * 0.45; // Mitte des Schlittens über dem Ursprung
    this._kick = 0; this._kickTau = 1.4; this._brake = 0; this._brakeTau = 0.8;
    this._boostT = 0; this._boostDv = 16; this._boostVis = 0;
    this._fear = 0; this._cheer = 0;
    this._roll = 0; this._camRoll = 0; this._idle = 9;
    this._t10 = 0; this._tLive = 0; this._tPlace = 0;
    this._trailAcc = 0;
    this._wobble = 0;
    this.time = 0;
    this.F = new Frame();
    this.pos = new THREE.Vector3(); // Weltposition des Schlitten-Ursprungs
    this.center = new THREE.Vector3(); // Mitte des Schlittens
    this.dir = new THREE.Vector3(0, 0, 1);
    this._camPos = new THREE.Vector3(); this._camTgt = new THREE.Vector3();
    this._CF = new Frame(); this._AF = new Frame();
    this._f = [0, 0, 0, 0];
    this.others = null;
    this.place = 0;
    if (this.alt) this.y = o.y0 ?? this.track.y(this.s);
    this.snowWind = new THREE.Vector3();
  }

  // ── Steuerung von außen ──
  /** Losfliegen (Anfangstempo v0, sonst halbes Grundtempo). */
  go(v0) {
    this.running = true;
    this.v = v0 ?? Math.max(this.v, this.vBase * 0.55);
    this.ctx.audio.play('whoosh', { vol: 0.8 });
    this.ctx.cam.punch(5);
  }
  /** Schub (z. B. Ring): sofort spürbar, klingt mit tau ab. */
  kick(dv = 9, tau = 1.4) {
    this._kick = Math.max(this._kick, 0) + dv; this._kickTau = tau;
    this.v += dv * 0.45;
    this.ctx.cam.punch(Math.min(9, dv * 0.6));
  }
  brake(dv = 7, tau = 0.8) { this._brake += dv; this._brakeTau = tau; }
  /** Boost: dur Sekunden Extraschub. */
  boost(dur = 2, dv = 16) {
    this._boostT = Math.max(this._boostT, dur); this._boostDv = dv;
    this.v += dv * 0.35;
    this.ctx.cam.punch(10);
    this.ctx.cam.shake(0.5, 0.3);
    this._cheer = Math.max(this._cheer, 1.2);
    this.ctx.fx.burst(this.center, { count: 30, colors: [PAL.goldBright, PAL.warmWhite, PAL.white], speed: 9, up: 1, life: 0.6, size: 0.6, gravity: 0, drag: 2, dir: _v.copy(this.dir).multiplyScalar(-1), spread: 0.6 });
  }
  get boosting() { return this._boostT > 0; }
  /** Rempler: Bremse, Wackeln, Funken, Aufschrei, erschrockene Fahrgäste, fliegende Mützen. */
  bump(power = 1, at = null) {
    const { ctx } = this;
    this.v *= 1 - 0.2 * power;
    this.brake(7 * power, 0.9);
    ctx.cam.shake(1.1 * power, 0.45);
    ctx.audio.play('bump', { vol: 0.9 });
    ctx.audio.play('scream', { vol: 0.7, pitch: 0.9 + Math.random() * 0.3 });
    this._fear = Math.max(this._fear, 1.6);
    this._wobble = 0.35 * power * (Math.random() < 0.5 ? -1 : 1);
    ctx.fx.burst(at || this.center, { count: 26, colors: [PAL.goldBright, PAL.warmDeep, PAL.white], speed: 10, up: 3, life: 0.6, size: 0.5, gravity: -14 });
    const c = this.sleigh.crowd;
    if (c && c.popHat) for (let k = 0; k < 2; k++) { try { c.popHat((Math.random() * 16) | 0); } catch { /* egal */ } }
    if (this.hats) for (let k = 0; k < 2; k++) {
      _v.copy(this.center).addScaledVector(this.F.up, 2.5).addScaledVector(this.F.right, (k ? 1 : -1) * 1.5);
      _w.copy(this.dir).multiplyScalar(this.v * 0.55).addScaledVector(this.F.right, (k ? 1 : -1) * (3 + Math.random() * 3)).addScaledVector(Y, 6 + Math.random() * 3);
      this.hats.toss(_v, _w, { life: 1.6, gravity: -12, spin: 10, scale: 2.2 });
    }
  }
  cheer(sec = 1.2) { this._cheer = Math.max(this._cheer, sec); }
  scare(sec = 1.2) { this._fear = Math.max(this._fear, sec); }
  /** Wischen bei Steuerart 'lanes' ('left' | 'right'). Rückgabe: true, wenn die Spur gewechselt wurde. */
  swipe(dir) {
    if (this.mode !== 'lanes') return false;
    const old = this.lane;
    if (dir === 'left') this.lane = Math.max(0, this.lane - 1);
    else if (dir === 'right') this.lane = Math.min(this.lanes.length - 1, this.lane + 1);
    if (this.lane !== old) {
      this.ctx.audio.play('whoosh', { vol: 0.5, pitch: 1.3 });
      this._wobble = (this.lane > old ? 1 : -1) * 0.12;
      return true;
    }
    return false;
  }
  /** Zielversatz direkt setzen (Autopilot, Inszenierung). */
  steerTo(ox, oy) { this.tx = ox; this.ty = oy; }
  /** Fliegende Mützen bei Remplern (optional, braucht props.hat). */
  enableHats(parent) { try { this.hats = new Tosser(parent, () => this.ctx.world.props.hat(), 4); } catch { this.hats = null; } }

  get ox() { return this.lat.x; }
  get oy() { return this.alt ? this.y - this.F.pos.y : this.ver.x; }
  /** Fortschritt 0..1 für den Zwischenstand. */
  get progress() { return this.progressFn ? this.progressFn(this) : clamp(this.s / this.sEnd); }

  // ── jede Frame ──
  frame(dt, time) {
    this.time = time;
    const play = this.r.phase === 'play' && !this.r.finished && this.steer;
    if (play && !this.auto) this._input(dt);
    this._lateral(dt);
    this._speed(dt);
    if (this.running) this.s += this.v * dt;
    this.track.frame(this.s, this.F);
    if (this.alt) this._hold(dt, play);
    this._place();
    if (this.poseOn) this._pose(dt);
    if (this.camOn) this._camera(dt);
    this._fx(dt);
    if (this.hats) this.hats.update(dt);
    if (this.others) this.others.update(dt, play);
    if (play) {
      this._tLive -= dt;
      if (this._tLive <= 0) {
        this._tLive = Math.max(0.05, this._tLive + 0.2); // fünf Lagemeldungen je Sekunde
        const f = this._f;
        f[0] = Math.round(this.s * 10) / 10; f[1] = Math.round(this.ox * 100) / 100; f[2] = Math.round(this.oy * 100) / 100; f[3] = Math.round(this.v * 10) / 10;
        this.r.live(this.progress, { f });
      }
    }
  }

  _input(dt) {
    const inp = this.ctx.input, sz = this.ctx.engine.size;
    if (this.mode === 'free') {
      const p = inp.pointer;
      let active = false;
      if (p.down) {
        active = true;
        // Empfindlichkeit unabhängig von der Bildschirmgröße und gleich in beiden Achsen: voller Ausschlag auf 55 % der kurzen Seite.
        // Einzelne Ausreißer (Fingerwechsel, verschluckte Ereignisse) werden gekappt, damit nichts springt.
        const k = ((2 * this.maxX) / (0.55 * Math.max(260, Math.min(sz.w, sz.h)))) * this.sens;
        const lim = 0.09 * Math.max(260, Math.min(sz.w, sz.h));
        this.tx += clamp(p.dx, -lim, lim) * k;
        this.ty -= clamp(p.dy, -lim, lim) * k;
      }
      // Tastatur: Lenkgeschwindigkeit läuft weich an und aus (kein Ruck beim Drücken und Loslassen)
      const ax = inp.axisX, ay = inp.axisY;
      this._kx = damp(this._kx, ax, ax ? 9 : 14, dt);
      this._ky = damp(this._ky, ay, ay ? 9 : 14, dt);
      if (ax || ay) active = true;
      if (Math.abs(this._kx) > 0.01 || Math.abs(this._ky) > 0.01) { this.tx += this._kx * this.maxX * 1.5 * dt; this.ty += this._ky * this.maxY * 1.5 * dt; }
      this._idle = active ? 0 : this._idle + dt;
    } else if (this.mode === 'hold') {
      this.holding = inp.holding || inp.axisY > 0;
    } else if (this.mode === 'height') {
      // Finger (oder Maus mit gedrückter Taste) hoch und runter ziehen bzw. W/S: verschiebt die Zielhöhe
      if (this.yAim == null) this.yAim = this.y;
      const p = inp.pointer;
      if (p.down && p.dy) {
        const lim = 0.08 * sz.h;
        const k = (this.yMax - this.yMin) / (this.dragRange * Math.max(320, sz.h));
        this.yAim -= clamp(p.dy, -lim, lim) * k;
      }
      const ay = inp.axisY;
      this._ky = damp(this._ky, ay, ay ? 10 : 16, dt);
      if (Math.abs(this._ky) > 0.01) this.yAim += this._ky * this.aimRate * dt;
      this.yAim = clamp(this.yAim, this.yMin, this.yMax);
    }
  }

  _lateral(dt) {
    if (this.mode === 'free') {
      if (this._idle > 0.9 || this.r.phase !== 'play') {
        // sanft einsetzende Rückkehr zur Mitte, wenn niemand lenkt
        const k = this.r.phase !== 'play' ? 1 : smoothstep(0.9, 1.8, this._idle);
        this.tx = damp(this.tx, 0, this.recenter * k, dt);
        this.ty = damp(this.ty, this.restY, this.recenter * k, dt);
      }
      this.tx = clamp(this.tx, -this.limX, this.limX);
      this.ty = clamp(this.ty, this.limY0, this.limY1);
      spring(this.lat, this.tx, this.omega, dt);
      spring(this.ver, this.ty, this.omega, dt);
    } else if (this.mode === 'lanes') {
      spring(this.lat, this.lanes[this.lane], this.laneOmega, dt);
      spring(this.ver, this.ty, 6, dt);
    } else {
      spring(this.lat, this.tx, 4, dt);
      spring(this.ver, this.ty, 4, dt);
    }
  }

  _hold(dt, play) {
    if (this.yTarget != null) {
      // Inszenierung: Höhe folgt einem Ziel (Auftakt, Abgang)
      const y0 = this.y;
      this.y = damp(this.y, this.yTarget, this.yLambda ?? 2.5, dt);
      this.vy = (this.y - y0) / Math.max(dt, 1e-3);
    } else if (this.mode === 'height') {
      if (this.yAim == null) this.yAim = this.y;
      const st = this._ys;
      st.x = this.y; st.v = this.vy;
      spring(st, this.yAim, this.aimOmega, dt);
      this.y = clamp(st.x, this.yMin, this.yMax);
      this.vy = this.y === st.x ? st.v : 0;
    } else {
      const up = play && this.holding;
      this.vy += (up ? this.lift : -this.sink) * dt;
      this.vy -= this.vy * this.vDrag * dt;
      this.y += this.vy * dt;
      if (this.y < this.yMin) { this.y = this.yMin; if (this.vy < 0) this.vy *= -0.15; }
      if (this.y > this.yMax) { this.y = this.yMax; if (this.vy > 0) this.vy = 0; }
    }
    // Runde darf feste Hindernisse durchsetzen (Schlitten springt aufs Schiff, statt hindurchzufliegen)
    if (this.guard) this.guard(this, dt);
  }

  _speed(dt) {
    if (this._boostT > 0) this._boostT -= dt;
    this._kick *= Math.exp(-dt / this._kickTau);
    this._brake *= Math.exp(-dt / this._brakeTau);
    if (!this.running) return;
    const target = Math.max(this.vMin, this.vBase + this._kick + (this._boostT > 0 ? this._boostDv : 0) - this._brake);
    this.v = damp(this.v, target, target > this.v ? 2.6 : 3.2, dt);
  }

  _place() {
    const F = this.F;
    const p = this.pos.copy(F.pos).addScaledVector(F.right, this.lat.x);
    if (this.alt) p.y = this.y; else p.addScaledVector(F.up, this.ver.x);
    this.center.copy(p).addScaledVector(F.up, this.cy);
    const vy = this.alt ? this.vy : this.ver.v;
    this.dir.copy(F.fwd).multiplyScalar(Math.max(this.v, 8)).addScaledVector(F.right, this.lat.v).addScaledVector(Y, vy * 0.8).normalize();
  }

  _pose(dt) {
    const g = this.sleigh.group, st = this.sleigh.state, F = this.F;
    const steerRoll = clamp((this.lat.v / Math.max(this.v, 12)) * 2.2, -0.45, 0.45);
    this._wobble = damp(this._wobble, 0, 5, dt);
    const target = F.bank * 0.9 + steerRoll + this._wobble * Math.sin(this.time * 22);
    this._roll = damp(this._roll, target, 7, dt);
    g.position.copy(this.pos);
    if (!this.running) g.position.y += Math.sin(this.time * 1.7) * 0.3;
    orient(g, this.dir, this._roll);
    this._boostVis = damp(this._boostVis, this._boostT > 0 ? 1 : 0, 6, dt);
    this._fear = Math.max(0, this._fear - dt);
    this._cheer = Math.max(0, this._cheer - dt);
    st.speed = this.running ? this.v : 0;
    if (!this.gallopOverride) st.gallop = this.running ? clamp(0.35 + this.v / 70, 0, 1) : 0.3;
    st.lean = clamp(this._roll * 1.6, -1, 1);
    st.boost = this._boostVis;
    st.fear = clamp(this._fear);
    st.cheer = this._fear > 0 ? 0 : clamp(this._cheer);
  }

  /**
   * Verfolgerkamera: Lage hinter und über dem Schlitten (auf der Bahn, daher nie quer durch Häuser) und Blickpunkt voraus.
   * Schreibt in cp und ct, Rückgabe: Bildwinkel. Im Hochformat weiter zurück und höher.
   */
  chasePose(cp, ct) {
    const c = this.cam, ctx = this.ctx, portrait = ctx.engine.size.portrait;
    const sp = clamp((this.v - this.vBase) / Math.max(10, this.vBase), -0.4, 1);
    const back = (portrait ? c.backP : c.back) * (1 + 0.14 * sp);
    const up = portrait ? c.upP : c.up, ahead = portrait ? c.aheadP : c.ahead, look = portrait ? c.lookUpP : c.lookUp;
    const oy = this.oy, sy = this.pos.y;
    // waagerecht auf der Bahn hinter dem Schlitten; senkrecht zwischen Bahnhöhe und Schlittenhöhe gemittelt,
    // damit die Kamera an steilen Stellen nicht nach oben oder unten wegkippt
    this.camS = this.s - back;
    const CF = this.track.frame(this.s - back, this._CF);
    cp.copy(CF.pos).addScaledVector(CF.right, this.ox * c.followX);
    cp.y = lerp(CF.pos.y + oy * c.followY, sy, c.level) + up;
    const AF = this.track.frame(this.s + ahead, this._AF);
    ct.copy(AF.pos).addScaledVector(AF.right, this.ox * c.aimX);
    ct.y = lerp(AF.pos.y + oy * c.aimY, sy, c.levelT) + look;
    if (c.hook) c.hook(cp, ct, this);
    // nie unter den Boden, nie in Dächer, unter Brücken bleiben
    // (Achtung: city.heightAt kennt auch Brücken und Tore – Runden, die darunter durchfliegen, geben eigenen Boden vor)
    let floor = c.floor;
    try { floor = Math.max(floor, ((this.ground ? this.ground(cp.x, cp.z) : ctx.world.city.heightAt(cp.x, cp.z)) || 0) + 3); } catch { /* egal */ }
    if (cp.y < floor) cp.y = floor;
    if (this.camCeil) { const ce = this.camCeil(cp.x, cp.z); if (cp.y > ce) cp.y = Math.max(floor, ce); }
    return c.fov + Math.max(0, sp) * c.fovSpeed + this._boostVis * 4;
  }

  _camera(dt) {
    const c = this.cam, ctx = this.ctx;
    const cp = this._camPos, ct = this._camTgt;
    const fov = this.chasePose(cp, ct);
    ctx.cam.follow(cp, ct, dt, c.lambda, fov);
    // Rolle: das Kamera-Rig kippt den Oben-Vektor in der Welt-xy-Ebene; umrechnen auf die Blickrichtung
    const want = (this.F.bank * 0.9 + this._roll * 0.4) * c.roll;
    this._camRoll = damp(this._camRoll, want, 3, dt);
    const dz = (ct.z - cp.z) / (Math.hypot(ct.x - cp.x, ct.z - cp.z) || 1);
    ctx.cam.roll = Math.abs(dz) > 0.3 ? clamp(Math.atan(Math.tan(this._camRoll) / -dz), -0.3, 0.3) * smoothstep(0.3, 0.6, Math.abs(dz)) : 0;
  }

  _fx(dt) {
    const ctx = this.ctx;
    // Funkenschweif an den Kufen
    // kurz genug, dass die Kamera (gut 20 m dahinter) nicht durch den Schweif fliegt
    if (this.trail && this.running && this.v > 4) {
      this._trailAcc += dt * (18 + this.v * 0.9) * (1 + this._boostVis * 1.2);
      const F = this.F, hw = this.dims.width * 0.36;
      const life = clamp(10 / Math.max(this.v, 10), 0.12, 0.45);
      while (this._trailAcc >= 1) {
        this._trailAcc -= 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        _v.copy(this.pos).addScaledVector(F.right, side * hw).addScaledVector(this.dir, this.dims.back + Math.random() * 2).addScaledVector(F.up, 0.25);
        const boost = this._boostVis > 0.3;
        ctx.fx.sparkle(_v, boost ? (Math.random() < 0.5 ? PAL.white : PAL.goldBright) : PAL.goldBright, boost ? 0.42 : 0.3, life * (boost ? 1.3 : 1), 0.25);
      }
    }
    // Ton zehnmal je Sekunde nachführen
    this._t10 -= dt;
    if (this._t10 <= 0) {
      this._t10 = 0.1;
      const on = this.running && !this.muted;
      const sp = clamp(this.v / 70);
      LOOP.vol = 0.25 + sp * 0.6; LOOP.pitch = 0.75 + sp * 0.7;
      ctx.audio.loop('wind', on, LOOP);
      const g = this.sleigh.state.gallop || 0;
      LOOP2.vol = 0.3 + g * 0.4; LOOP2.pitch = 0.8 + g * 0.5;
      ctx.audio.loop('gallop', on && g > 0.15, LOOP2);
      ctx.audio.loop('boost', on && this._boostT > 0, LOOP3);
    }
  }

  /** Schneetreiben in Flugrichtung (einmal setzen, nicht jede Frame: der Schnee-Shader verträgt keine laufenden Windwechsel). */
  snow(amount = 1, strength = 9) {
    const d = this.track.meanDir(this.s, Math.min(this.track.length, this.s + 400), _u);
    this.snowWind.set(-d.x * strength, -5, -d.z * strength);
    this.ctx.world.sky.setSnow(amount, this.snowWind);
  }

  /** Mitflieger anlegen (siehe Others). */
  addOthers(o = {}) { this.others = new Others(this, o); return this.others; }

  /** Töne aus (cleanup). */
  stop() {
    const a = this.ctx.audio;
    for (const n of ['wind', 'gallop', 'boost']) a.loop(n, false);
  }
}

// ───────────────────────────── Mitflieger ─────────────────────────────
const _of = new Frame();
/**
 * Andere Nikoläuse als kleine Schlitten mit Namensschild. Höchstens max (8) werden gezeichnet, die nächsten zuerst.
 *   mode 'race':   Bots fliegen eine vorherbestimmte Fahrt; finishS = Ziellinie, arrival(punkte) = Ankunftszeit in s.
 *   mode 'escort': Bots begleiten in Formation (keine Wertung im Bild), Zwischenstände über hud.live.
 * Echte Mitspieler: Lage aus session.live(id).f = [s, ox, oy, v], vorausgerechnet und geglättet.
 * o.adjust(o, fl, t) darf s/ox/oy jedes Mitfliegers nachträglich ändern (z. B. Höhe auf die Ideallinie).
 * o.live: true → Zwischenstände (hud.live) mit Punkten anzeigen; o.place: true → Platzierung (hud.place).
 */
export class Others {
  constructor(fl, o = {}) {
    this.fl = fl;
    this.ctx = fl.ctx;
    this.mode = o.mode || 'race';
    this.finishS = o.finishS ?? fl.sEnd;
    this.arrival = o.arrival || ((sc) => 30 - sc * 0.15);
    this.adjust = o.adjust || null;
    this.showLive = o.live ?? this.mode !== 'race';
    this.showPlace = o.place ?? this.mode === 'race';
    this.max = o.max ?? 8;
    this.bots = o.bots ?? true; // Bots im Bild zeigen (false: nur echte Mitspieler, Bots nur in der Anzeige)
    this.spread = o.spread ?? 1;
    this.gap = o.gap ?? 13; // seitlicher Mindestabstand zum Helden (m)
    this.personal = o.personal ?? 60; // in diesem Abstand längs der Bahn gilt er
    this.camNear = o.camNear ?? 22; // näher an der Kamera wird ein Mitflieger ausgeblendet
    // Echte Mitspieler: in Runden ohne eigene Seitensteuerung (Schiene, Höhe) bekommen sie eine eigene Spur daneben,
    // sonst fliegen sie genau dort, wo sie wirklich sind – dann kann man sich auch berühren (Rempler, ohne Punktabzug).
    this.realLane = o.realLane ?? !(fl.mode === 'free' || fl.mode === 'lanes');
    this.bumpCd = 0;
    this.list = [];
    this.root = new THREE.Group();
    this.root.name = 'others';
    fl.r.group.add(this.root);
    this._tSort = 0; this._tHud = 0;
    this.selfFinishT = -1;
    const rng = new RNG((fl.r.meta.nr + 1) * 7919);
    const session = this.ctx.session;
    const nr = fl.r.meta.nr;
    const players = (session && session.players) || [];
    let k = 0;
    const lanes = o.lanes || [[-11, 4], [11, 1], [-5, 9], [6, 10], [-14, -2], [14, -3], [0, 13], [-8, -4]];
    for (const p of players) {
      if (p.isSelf) continue;
      const lane = lanes[k % lanes.length];
      const e = {
        id: p.id, p, name: p.name, color: p.color, isBot: !!p.isBot, labelId: 'fl:' + p.id,
        score: p.isBot && session.botScore ? session.botScore(p.id, nr) : 0,
        T: 0, s: fl.s, ox: lane[0] * this.spread, oy: lane[1] * this.spread, v: 0, slotS: 0,
        laneX: lane[0] * this.spread, laneY: lane[1] * this.spread,
        f1: 0.5 + rng.next() * 0.6, f2: 0.4 + rng.next() * 0.5, p1: rng.next() * 6.28, p2: rng.next() * 6.28, wobA: (rng.next() - 0.5) * 24, wobK: 1 + ((rng.next() * 2) | 0),
        sleigh: null, drawn: false, dist: 0, done: false, finishT: -1, value: 0, liveS: fl.s, _pt: -1,
        dir: new THREE.Vector3(0, 0, 1), roll: 0, pos: new THREE.Vector3(),
      };
      if (e.isBot) e.T = this.arrival(e.score);
      e.slotS = o.escortS ? o.escortS[k % o.escortS.length] : [-26, 22, 48, -50, 70, -70, 90, -90][k % 8];
      this.list.push(e);
      k++;
    }
    this.total = this.list.length + 1;
    // Bots gleich anlegen (wenige), echte Mitspieler erst bei Bedarf
    for (const e of this.list) if (e.isBot) this._make(e);
  }

  _make(e) {
    if (e.sleigh) return e.sleigh;
    try {
      e.sleigh = this.ctx.world.createSleigh({ hero: false, color: e.color, name: e.name });
      e.sleigh.group.visible = false;
      this.root.add(e.sleigh.group);
    } catch (err) { console.error(err); e.sleigh = null; }
    return e.sleigh;
  }

  /** Bot-Strecke zur Spielzeit t (Rennen): Anlauf, kleine Tempowechsel, Ankunft genau bei T. */
  _botS(e, t) {
    const L = this.finishS, s0 = this.s0 ?? 0, T = Math.max(1, e.T), tau = 0.8;
    const h = (x) => x - tau * (1 - Math.exp(-x / tau));
    if (t <= T) {
      const base = s0 + ((L - s0) * h(t)) / h(T);
      return base + e.wobA * Math.sin((Math.PI * 2 * e.wobK * t) / T) * Math.min(1, t / 1.5);
    }
    const vEnd = ((L - s0) / T) * 0.9;
    return L + vEnd * (t - T) - 0.5 * Math.min(t - T, 3) ** 2 * vEnd * 0.12;
  }

  update(dt, play) {
    const fl = this.fl, t = fl.r.t, now = performance.now() / 1000;
    const session = this.ctx.session;
    for (const e of this.list) {
      let s, ox, oy;
      if (e.isBot) {
        if (this.mode === 'race') s = this._botS(e, t);
        else s = fl.s + e.slotS + Math.sin(t * 0.3 + e.p1) * 6;
        ox = e.laneX + Math.sin(fl.time * e.f1 + e.p1) * 2.4;
        oy = e.laneY + Math.sin(fl.time * e.f2 + e.p2) * 1.6;
        e.value = Math.round(e.score * clamp(this.mode === 'race' ? (s - (this.s0 ?? 0)) / (this.finishS - (this.s0 ?? 0)) : t / fl.r.meta.maxTime));
        if (this.mode === 'race' && t >= e.T && e.finishT < 0) e.finishT = e.T;
      } else {
        const L = session && session.live ? session.live(e.id) : null;
        if (!L || !L.f) { s = e.liveS; ox = e.laneX; oy = e.laneY; e.hidden = !L; }
        else {
          // Meldungen kommen etwa fünfmal je Sekunde: Strecke mit dem gemeldeten Tempo vorausrechnen, dann weich nachführen
          let age = now - (L.t || now);
          if (!(age >= 0 && age < 3)) age = 0;
          const v = L.f[3] || 0;
          const est = L.f[0] + v * age;
          e.liveS = Math.abs(est - e.liveS) > 120 ? est : damp(e.liveS + v * dt, est, 4, dt);
          e.v = v;
          s = e.liveS; ox = L.f[1]; oy = L.f[2];
          if (this.realLane) { ox += e.laneX; oy += e.laneY * 0.4; }
          e.hidden = false;
          e.value = Math.round(L.sc || 0);
          if (L.p >= 1 && e.finishT < 0) e.finishT = t;
        }
      }
      // nie in der Bahn des Spielers kleben und nicht zwischen Kamera und Schlitten drängeln:
      // in der Nähe des Helden (und hinter ihm, wo die Kamera fliegt) seitlich Abstand halten.
      // Echte Mitspieler weichen nur aus, wenn sie hinter dem Helden (also vor der Linse) sind.
      const ds = s - fl.s;
      // Berührung mit echten Mitspielern nach ihrer wirklichen Lage prüfen (bevor sie fürs Bild beiseitegeschoben werden)
      if (!e.isBot && !e.hidden && play) this._touch(e, fl, s, ox, oy);
      const near = 1 - smoothstep(this.personal * 0.5, this.personal, ds > 0 ? ds : -ds * 0.7);
      if (near > 0 && (e.isBot || ds < -3)) {
        const side = (ox - fl.ox) === 0 ? (e.laneX >= 0 ? 1 : -1) : Math.sign(ox - fl.ox);
        const need = this.gap * near * (ds < 0 ? 1.6 : 1) * (e.isBot ? 1 : smoothstep(-3, -12, ds));
        if (Math.abs(ox - fl.ox) < need) ox = fl.ox + side * need;
      }
      // Echter Mitspieler fast an derselben Stelle: im Bild knapp neben dem Helden zeigen statt in ihm (sonst steckt er unsichtbar darin)
      if (!e.isBot && ds > -3 && ds < fl.dims.front + 8) {
        const need = fl.dims.width * 0.5 + 2.4;
        if (Math.abs(ox - fl.ox) < need && Math.abs(oy - fl.oy) < fl.dims.height) ox = fl.ox + (Math.abs(ox - fl.ox) > 0.3 ? Math.sign(ox - fl.ox) : fl.ox > 0 ? -1 : 1) * need;
      }
      e.s = s; e.tox = ox; e.toy = oy;
      if (this.adjust) this.adjust(e, fl, t);
      e.ox = e._pt < 0 ? e.tox : damp(e.ox, e.tox, e.isBot ? 3 : 4, dt);
      e.oy = e._pt < 0 ? e.toy : damp(e.oy, e.toy, e.isBot ? 3 : 4, dt);
      e._pt = 1;
      e.dist = Math.abs(e.s - fl.s);
    }
    if (this.bumpCd > 0) this.bumpCd -= dt;
    // die nächsten zeichnen (zweimal je Sekunde neu sortieren)
    this._tSort -= dt;
    if (this._tSort <= 0) {
      this._tSort = 0.5;
      let drawn = 0;
      const sorted = this._sorted || (this._sorted = []);
      sorted.length = 0;
      for (const e of this.list) sorted.push(e);
      sorted.sort((a, b) => a.dist - b.dist);
      for (const e of sorted) {
        const want = !e.hidden && (this.bots || !e.isBot) && drawn < this.max && e.dist < 420;
        if (want) { drawn++; this._make(e); }
        if (e.drawn && !want) this.ctx.ui.unlabel(e.labelId);
        e.drawn = want && !!e.sleigh;
        if (e.sleigh) e.sleigh.group.visible = e.drawn;
      }
    }
    for (const e of this.list) {
      if (!e.drawn) continue;
      const F = fl.track.frame(e.s, _of);
      const g = e.sleigh.group;
      e.pos.copy(F.pos).addScaledVector(F.right, e.ox).addScaledVector(F.up, e.oy);
      const vel = e.isBot ? Math.max(8, (e.s - (e._ls ?? e.s)) / Math.max(dt, 1e-3)) : Math.max(8, e.v || 30);
      e._ls = e.s;
      const lv = clamp((e.ox - (e._lox ?? e.ox)) / Math.max(dt, 1e-3), -20, 20);
      e._lv = damp(e._lv || 0, lv, 6, dt);
      e.dir.copy(F.fwd).multiplyScalar(vel).addScaledVector(F.right, e._lv).normalize();
      e._lox = e.ox;
      e.wob = damp(e.wob || 0, 0, 4, dt);
      e.roll = damp(e.roll, F.bank * 0.9 + clamp(e._lv / vel * 2, -0.4, 0.4) + e.wob * Math.sin(fl.time * 20), 5, dt);
      g.position.copy(e.pos);
      orient(g, e.dir, e.roll);
      // dicht vor der Linse nicht zeichnen (sonst verdeckt ein riesiger Schlitten das Bild) und nie zwischen Kamera und Helden
      const cam = this.ctx.camera.position;
      const dCam = e.pos.distanceTo(cam);
      let close = dCam < this.camNear;
      if (!close) {
        const dHero = fl.center.distanceTo(cam);
        if (dCam < dHero - 2) {
          _c1.copy(e.pos).sub(cam).multiplyScalar(1 / dCam);
          _c2.copy(fl.center).sub(cam).multiplyScalar(1 / Math.max(dHero, 1e-3));
          close = _c1.dot(_c2) > 0.975; // innerhalb von gut 12 Grad vor dem Helden
        }
      }
      g.visible = !close;
      if (close) { this.ctx.ui.unlabel(e.labelId); continue; }
      const st = e.sleigh.state;
      if (st) { st.speed = vel; st.gallop = clamp(0.4 + vel / 70); st.lean = clamp(e.roll * 1.6, -1, 1); }
      e.sleigh.update(dt, fl.time);
      _v.copy(e.pos).addScaledVector(F.up, 6.5);
      this.ctx.ui.label(e.labelId, e.name, _v, 'name');
    }
    // Anzeige: Platzierung bzw. Zwischenstände
    this._tHud -= dt;
    if (this._tHud <= 0 && (play || fl.r.phase === 'outro')) {
      this._tHud = 0.25;
      if (this.showPlace && play) {
        let ahead = 0;
        for (const e of this.list) if (e.s > fl.s || (e.finishT >= 0 && this.selfFinishT < 0)) ahead++;
        const place = ahead + 1;
        if (place !== fl.place) { fl.place = place; this.ctx.ui.hud.place(place, this.total); }
      }
      if (this.showLive) {
        const rows = this._rows || (this._rows = []);
        rows.length = 0;
        rows.push({ name: session.self ? session.self.name : 'Ich', color: session.self ? session.self.color : PAL.players[0], value: Math.round(fl.r.score), self: true });
        for (const e of this.list) rows.push({ name: e.name, color: e.color, value: e.value, self: false });
        rows.sort((a, b) => b.value - a.value);
        this.ctx.ui.hud.live(rows);
      }
    }
  }

  /** Berührung mit einem echten Mitspieler: Wackler, Ton, kurze Einblendung – höchstens alle 2 Sekunden, ohne Punktabzug. */
  _touch(e, fl, s, ox, oy) {
    if (this.bumpCd > 0 || fl.r.t < 2) return; // am Start stehen alle beieinander – das ist noch kein Rempler
    const d = fl.dims, ds = s - fl.s;
    if (ds < d.back - 2 || ds > d.front + 1) return;
    if (Math.abs(ox - fl.ox) > d.width * 0.5 + 1.0) return;
    if (Math.abs(oy - fl.oy) > d.height * 0.5 + 1.6) return;
    this.bumpCd = 2;
    const ctx = this.ctx;
    const side = Math.sign(ox - fl.ox) || 1;
    fl._wobble = -0.28 * side;
    e.wob = 0.35;
    ctx.cam.shake(0.45, 0.3);
    ctx.audio.play('bump', { vol: 0.7, pitch: 1.25 });
    fl.scare(0.6);
    _v.copy(fl.center).addScaledVector(fl.F.up, 2);
    ctx.ui.popup('Rempler!', _v, 'info');
    ctx.fx.burst(_v.copy(fl.center).addScaledVector(fl.F.right, side * d.width * 0.5), { count: 14, colors: [PAL.goldBright, PAL.warmWhite], speed: 6, up: 2, life: 0.45, size: 0.4, gravity: -8 });
  }

  /** Rang des Spielers jetzt (1 = vorn). */
  rank() {
    let ahead = 0;
    for (const e of this.list) if (e.s > this.fl.s) ahead++;
    return ahead + 1;
  }

  dispose() { for (const e of this.list) this.ctx.ui.unlabel(e.labelId); }
}

// ───────────────────────────── Dinge auf der Bahn ─────────────────────────────
/**
 * Viele gleiche Requisiten in Bahnkoordinaten, als Instanzen (ein Zeichenaufruf je Teil für alle).
 *   const gifts = new ItemSet(fl, () => props.gift(), 24, { scale: 1.6, spin: 1.2, r: 1.4 });
 *   const i = gifts.add(s, ox, oy, data);   gifts.touch((i) => { gifts.take(i); … });   gifts.update(dt) jede Frame
 * oy bezieht sich auf den Schlitten-Ursprung; die Berührung prüft gegen die Schlittenmitte (fl.cy).
 * Eingesammelte Dinge fliegen kurz zum Schlitten und schrumpfen. Sichtbar ist nur, was in [s − behind, s + ahead] liegt.
 */
export class ItemSet {
  constructor(fl, make, max, o = {}) {
    this.fl = fl;
    this.max = max;
    this.n = 0;
    this.S = new Float32Array(max); this.X = new Float32Array(max); this.Yo = new Float32Array(max);
    this.state = new Uint8Array(max); // 0 = da, 1 = wird eingesammelt, 2 = weg
    this.k = new Float32Array(max);
    this.data = new Array(max).fill(null);
    this.scale = o.scale ?? 1;
    this.spin = o.spin ?? 1.4;
    this.bob = o.bob ?? 0.25;
    this.r = o.r ?? 1.2;
    this.ahead = o.ahead ?? 260;
    this.behind = o.behind ?? 30;
    this.lift = o.lift ?? 0; // Modell-Ursprung → Mitte
    this.inst = instanced(propGroup(make()), max);
    this.objs = null;
    if (this.inst) fl.r.group.add(this.inst.group);
    else {
      this.objs = [];
      for (let i = 0; i < max; i++) { const g = propGroup(make()); g.visible = false; fl.r.group.add(g); this.objs.push(g); }
    }
    this._p = new THREE.Vector3();
  }
  add(s, ox, oy, data = null) {
    if (this.n >= this.max) return -1;
    const i = this.n++;
    this.S[i] = s; this.X[i] = ox; this.Yo[i] = oy; this.state[i] = 0; this.k[i] = 0; this.data[i] = data;
    return i;
  }
  /** Weltposition eines Dings. */
  world(i, out) { return this.fl.track.point(this.S[i], this.X[i], this.Yo[i] + this.fl.cy, out); }
  /** Berührung mit dem Schlitten in Bahnkoordinaten. cb(i) für jedes neu berührte Ding (nicht eingesammelte). */
  touch(cb, padX = 0, padY = 0) {
    const fl = this.fl, d = fl.dims;
    const hw = d.width * 0.5 + this.r + padX, hh = d.height * 0.5 + this.r + padY;
    const s0 = fl.s + d.back, s1 = fl.s + d.front * 0.75;
    const ox = fl.ox, oy = fl.oy;
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] !== 0) continue;
      const s = this.S[i];
      if (s < s0 || s > s1) continue;
      if (Math.abs(this.X[i] - ox) <= hw && Math.abs(this.Yo[i] - oy) <= hh) cb(i);
    }
  }
  take(i) { if (this.state[i] === 0) { this.state[i] = 1; this.k[i] = 0; } }
  hide(i) { this.state[i] = 2; }
  update(dt, time) {
    const fl = this.fl, p = this._p;
    const sA = fl.s - this.behind, sB = fl.s + this.ahead;
    for (let i = 0; i < this.n; i++) {
      const st = this.state[i];
      let sc = this.scale;
      const s = this.S[i];
      if (st === 2 || s < sA || s > sB) sc = 0;
      if (sc > 0) {
        fl.track.frame(s, TF);
        p.copy(TF.pos).addScaledVector(TF.right, this.X[i]).addScaledVector(TF.up, this.Yo[i] + fl.cy + Math.sin(time * 2.2 + i * 1.7) * this.bob);
        if (st === 1) {
          this.k[i] += dt / 0.35;
          const k = Math.min(1, this.k[i]);
          p.lerp(fl.center, k * k);
          sc *= 1 - k * 0.85;
          if (k >= 1) this.state[i] = 2;
        }
        _q.setFromEuler(_e.set(0, time * this.spin + i * 0.9, 0));
        _m.compose(p.sub(_v.set(0, this.lift * sc, 0)), _q, _s3.set(sc, sc, sc));
      } else _m.makeScale(0, 0, 0);
      if (this.inst) this.inst.set(i, _m);
      else { const g = this.objs[i]; g.visible = sc > 0; if (sc > 0) { g.position.copy(p); g.quaternion.copy(_q); g.scale.setScalar(sc); } }
    }
    if (this.inst) this.inst.commit();
  }
}
