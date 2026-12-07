// Runde 9 – Rentier-Glockenspiel.
// Mechanik: Merkspiel. Die vier Rentiere läuten eine Tonfolge vor (drei, dann vier, dann fünf Töne), der Spieler läutet sie nach.
// Jeder richtige Ton zählt; ein falscher Ton beendet die laufende Folge. Punkte = richtige Töne von zwölf.
// Aufbau: Jedes Rentier steht auf einem Geschenkestapel, über ihm hängt seine Glocke. Zum Läuten springt es mit dem Geweih dagegen.
// Querformat: vier nebeneinander (tief → hoch von links nach rechts). Hochformat: zwei unten, zwei oben auf Geschenketürmen.
import * as THREE from 'three';
import { Round } from '../round.js';
import { META } from './meta.js';
import { Builder, PAL, MAT, lightPool, disposeTree } from '../../core/build.js';
import { clamp, lerp, ease, damp, DEG } from '../../core/util.js';

const LENGTHS = [3, 4, 5];
const BEAT = [0.62, 0.55, 0.5]; // Abstand der vorgespielten Töne je Folge
const TOTAL = 12;
const JUMP = 0.36;              // Dauer eines Sprungs
const IDLE = 0.5, ARMED = 0.85, PEAK = 3.1; // Helligkeit der Glocken: Ruhe, „du bist dran“, Anschlag
const BELLS = [
  { color: PAL.redBright, dark: PAL.redDark, box: PAL.red, ribbon: PAL.goldBright, midi: 72 },
  { color: PAL.goldBright, dark: PAL.goldDark, box: PAL.gold, ribbon: PAL.red, midi: 76 },
  { color: 0x4fd67d, dark: PAL.green, box: PAL.greenBright, ribbon: PAL.goldBright, midi: 79 },
  { color: PAL.lampBlue, dark: 0x163f73, box: 0x1f5fa8, ribbon: PAL.goldBright, midi: 84 },
];
const KEYS = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Numpad1: 0, Numpad2: 1, Numpad3: 2, Numpad4: 3, KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3 };
const _a = new THREE.Vector3(), _s1 = { x: 0, y: 0, z: 0 }, _s2 = { x: 0, y: 0, z: 0 };

/** Glocke: Aufhängepunkt im Ursprung, Öffnung nach unten. Eigenes Leuchtmaterial, damit jede einzeln aufblitzen kann. */
function makeBell(spec) {
  const b = new Builder();
  b.lathe([[0.68, -1.32], [0.57, -1.2], [0.45, -0.86], [0.38, -0.52], [0.27, -0.3], [0.1, -0.21], [0, -0.2]], 12, [spec.color, spec.dark], { glow: 1 });
  b.torus(0.68, 0.065, spec.color, { at: [0, -1.31, 0], glow: 1.25, seg: 12, segT: 5 });
  b.rod([0, -0.2, 0], [0, -1.34, 0], 0.03, 4, PAL.goldDark);
  b.sphere(0.17, PAL.gold, { at: [0, -1.44, 0], seg: 6 });                       // Klöppel
  b.torus(0.12, 0.035, PAL.gold, { at: [0, -0.1, 0], rot: [Math.PI / 2, 0, 0], seg: 8, segT: 4 }); // Öse
  const group = b.build('glocke');
  const mat = MAT.glow.clone();
  mat.userData.shared = false;
  for (const m of group.children) if (m.name === 'glow') m.material = mat;
  mat.color.setScalar(IDLE);
  return { group, mat };
}

/** Geschenk mit Schleifenband und Deckelrand, Boden auf y = 0 des aktuellen Rahmens. */
function gift(b, w, h, d, spec, alt) {
  b.box(w, h - 0.04, d, alt ? [spec.dark, spec.box] : [spec.box, spec.dark]);
  b.box(w + 0.14, 0.18, d + 0.14, spec.box, { at: [0, h - 0.18, 0] }); // Deckel
  b.box(w + 0.18, h + 0.015, 0.36, spec.ribbon);
  b.box(0.36, h + 0.015, d + 0.18, spec.ribbon);
}

/**
 * Einfaches Rentier als Rückfalllösung, falls props.reindeer() fehlt. Ursprung an den Hufen, Blick nach +Z.
 * Dunkle Nase (kein leuchtendes Näschen), Halsband in der Farbe der eigenen Glocke.
 */
function makeDeer(spec) {
  const fur = PAL.wood, furDark = PAL.woodDark, K = 0.8;
  const b = new Builder();
  b.scale(K);
  b.sphere(0.5, [furDark, fur], { at: [0, 1.25, 0], scale: [0.95, 0.9, 1.75], seg: 8 });
  b.sphere(0.36, PAL.cream, { at: [0, 1.12, 0.62], scale: [0.9, 1, 0.8], seg: 7 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.cyl(0.1, 0.075, 0.98, 5, fur, { at: [sx * 0.27, 0.1, sz * 0.58] });
    b.cyl(0.095, 0.11, 0.14, 5, PAL.black, { at: [sx * 0.27, 0, sz * 0.58] });
  }
  b.sphere(0.13, PAL.cream, { at: [0, 1.45, -0.9], seg: 5 });
  b.rod([0, 1.35, 0.62], [0, 2.02, 0.92], 0.2, 6, fur);
  b.torus(0.24, 0.065, spec.color, { at: [0, 1.62, 0.74], rot: [0.42, 0, 0], seg: 8, segT: 4 });
  b.sphere(0.09, PAL.goldBright, { at: [0, 1.46, 0.95], seg: 5 });
  const body = b.build('rentier');
  const h = new Builder();
  h.scale(K);
  h.sphere(0.3, fur, { at: [0, 0.12, 0.1], scale: [1, 0.95, 1.15], seg: 7 });
  h.sphere(0.2, PAL.woodLight, { at: [0, 0.02, 0.42], scale: [1, 0.85, 1.2], seg: 6 });
  h.sphere(0.085, PAL.black, { at: [0, 0.07, 0.64], seg: 5 });
  for (const sx of [-1, 1]) {
    h.sphere(0.05, PAL.black, { at: [sx * 0.19, 0.2, 0.3], seg: 4 });
    h.cone(0.09, 0.26, 4, fur, { at: [sx * 0.3, 0.22, -0.02], rot: [0, 0, -sx * 1.15] });
    h.beam([sx * 0.12, 0.36, 0], [sx * 0.42, 0.92, -0.06], 0.07, PAL.cream);
    h.beam([sx * 0.42, 0.92, -0.06], [sx * 0.38, 1.3, 0.05], 0.06, PAL.cream);
    h.beam([sx * 0.3, 0.7, -0.04], [sx * 0.62, 0.86, 0.1], 0.055, PAL.cream);
    h.beam([sx * 0.42, 0.95, -0.05], [sx * 0.7, 1.16, -0.02], 0.05, PAL.cream);
  }
  const head = h.build('kopf');
  head.position.set(0, 2.0 * K, 0.92 * K);
  const group = new THREE.Group();
  group.add(body, head);
  const state = { nod: 0 };
  const phase = Math.random() * 6;
  return {
    group, state, height: 3.3 * K,
    update(dt, time) { head.rotation.x = state.nod * -0.35 + Math.sin(time * 1.7 + phase) * 0.05; head.rotation.z = Math.sin(time * 1.1 + phase * 2) * 0.04; },
  };
}

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

export default class Glockenspiel extends Round {
  static meta = META[9];

  async build() {
    const { ctx } = this;
    const m = (this.market = this.useMarket('hafen'));
    const A = m.anchors;
    this.S = A.stage.clone(); // Mitte des Bühnenbodens
    this.toCam = new THREE.Vector3(A.viewPos.x - A.stage.x, 0, A.viewPos.z - A.stage.z);
    this.dist0 = Math.max(10, this.toCam.length());
    this.toCam.normalize();
    this.right = new THREE.Vector3(this.toCam.z, 0, -this.toCam.x); // im Bild rechts
    this.yaw = Math.atan2(this.toCam.x, this.toCam.z);              // Blick zur Kamera
    this.camPos = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.fov = 34;

    // Tonfolgen: für alle Mitspieler gleich; keine Dreifachtöne, jede Folge nutzt mehrere Glocken
    const rng = this.rng;
    this.seq = LENGTHS.map((n) => {
      for (let tries = 0; ; tries++) {
        const s = [];
        while (s.length < n) {
          const v = rng.int(0, 3), k = s.length;
          if (k >= 1 && s[k - 1] === v && (rng.chance(0.65) || (k >= 2 && s[k - 2] === v))) continue;
          s.push(v);
        }
        if (new Set(s).size >= Math.min(3, n - 1) || tries > 20) return s;
      }
    });

    // Vier Stationen: Rentier + Glocke in einem Rahmen, der zur Kamera schaut
    const make = ctx.world.props.reindeer;
    this.stations = BELLS.map((spec, i) => {
      let deer = null;
      if (typeof make === 'function') { try { deer = make(); } catch (e) { console.warn('[Runde 9] props.reindeer fehlgeschlagen, nehme Ersatzmodell', e); } }
      if (!deer || !deer.group) deer = makeDeer(spec);
      if (i === 0) {
        const box = new THREE.Box3().setFromObject(deer.group);
        this.deerH = deer.height || box.max.y;
        this.headZ = clamp(box.max.z - 0.5, 0.3, 1.6);
      }
      const bell = makeBell(spec);
      const frame = new THREE.Group();
      frame.rotation.y = this.yaw;
      frame.add(deer.group, bell.group);
      this.group.add(frame);
      return { i, spec, frame, deer, bell, sc: deer.group.scale.y, baseY: 0, jt: -1, jy: 0, drop: 0, shake: 0, lit: 0, bt: 9, swing: 0,
        foot: new THREE.Vector3(), top: new THREE.Vector3(), bellPos: new THREE.Vector3() };
    });

    // warmer Lichtfleck auf dem Bühnenboden und Führungslicht von vorn oben
    const pool = lightPool(9, PAL.warm, 0.5);
    pool.position.copy(this.S);
    pool.position.y += 0.07;
    this.group.add(pool);
    const key = ctx.engine.lights.key;
    key.position.copy(this.S).addScaledVector(this.toCam, 9);
    key.position.y += 8;
    key.intensity = 150;

    this.set = null;
    this._layout();
    ctx.cam.snap(this.camPos, this.target, this.fov);
    this.sleigh.group.visible = false; // die Rentiere stehen auf der Bühne – der Schlitten parkt außer Sicht

    this.mode = 'idle'; // 'idle' | 'listen' | 'input' | 'pause'
    this.seqI = 0; this.noteI = 0; this.showI = 0; this.showT = 0;
    this.correct = 0; this.arm = 0;
    this._autoT = 0; this._autoErr = false;
  }

  /** Aufstellung und Bildausschnitt fürs aktuelle Format. Baut Geschenkestapel und Glockenseile neu. */
  _layout() {
    const { engine, cam } = this.ctx;
    const { w, h } = engine.size;
    this._aspect = w / h;
    const portrait = h > w * 1.08;
    const LOW = 0.7, pivot = this.deerH + 1.62; // Aufhängepunkt der Glocke über dem Stapel: Glockenrand knapp über dem Geweih
    const tall = LOW + pivot + 0.3;
    const slots = portrait
      ? [{ x: -1.8, z: 1.7, ped: LOW }, { x: 1.8, z: 1.7, ped: LOW }, { x: -1.8, z: -1.7, ped: tall }, { x: 1.8, z: -1.7, ped: tall }]
      : [{ x: -4.65, z: 0.5, ped: LOW }, { x: -1.55, z: 0, ped: LOW }, { x: 1.55, z: 0, ped: LOW }, { x: 4.65, z: 0.5, ped: LOW }];
    if (this.set) disposeTree(this.set);
    const b = new Builder();
    let top = 0, halfW = 0;
    this.stations.forEach((st, i) => {
      const sl = slots[i];
      _a.copy(this.S).addScaledVector(this.right, sl.x).addScaledVector(this.toCam, sl.z);
      st.frame.position.copy(_a);
      st.baseY = sl.ped;
      st.bell.group.position.set(0, sl.ped + pivot, this.headZ);
      st.foot.copy(_a).addScaledVector(this.toCam, this.headZ);
      st.foot.y = this.S.y + sl.ped + 0.2;
      st.top.copy(st.foot).setY(this.S.y + sl.ped + pivot);
      st.bellPos.copy(st.top);
      st.bellPos.y -= 0.85;
      b.at(_a.x, this.S.y, _a.z, () => {
        b.rotY(this.yaw);
        const n = sl.ped > 2 ? 4 : 1;
        for (let k = 0, y = 0; k < n; k++) {
          const hh = sl.ped / n;
          b.push().move(0, y, 0).rotY(n > 1 ? [0.07, -0.1, 0.06, -0.04][k] : 0);
          gift(b, 2.3 + (n - 1 - k) * 0.16, hh, 3.0 + (n - 1 - k) * 0.1, st.spec, k % 2 === 1);
          b.pop();
          y += hh;
        }
        const yP = sl.ped + pivot, zB = this.headZ;
        if (portrait && i < 2) {
          // vordere Reihe im Hochformat: Die Glocke hängt an einem Brett, das unter dem Rentier dahinter aus dem Turm ragt
          const yArm = tall + 0.09, dz = slots[i + 2].z - sl.z;
          b.beam([0, yArm, dz - 0.4], [0, yArm, zB + 0.3], 0.16, PAL.woodLight);
          b.rod([0, yP, zB], [0, yArm, zB], 0.035, 4, PAL.cream);
        } else b.rod([0, yP, zB], [0, yP + 18, zB], 0.035, 4, PAL.cream); // sonst verschwindet das Seil nach oben aus dem Bild
        b.sphere(0.09, PAL.gold, { at: [0, yP, zB], seg: 5 });
      });
      top = Math.max(top, sl.ped + pivot);
      halfW = Math.max(halfW, Math.abs(sl.x));
    });
    this.set = b.build('glockenspiel-kulisse');
    this.group.add(this.set);

    // Bildausschnitt: alles zwischen Bühnenboden und oberster Glocke, oben bleibt Platz fürs HUD, unten für den Hinweis
    const bottom = -0.6, topY = top + 0.55, cy = (bottom + topY) / 2;
    const fracV = clamp(1 - 250 / h, 0.5, 0.8), fracH = 0.88;
    this.target.copy(this.S).addScaledVector(this.toCam, 0.4);
    this.target.y = this.S.y + cy;
    let D = this.dist0;
    let tanHalf = Math.max((topY - bottom) / (2 * fracV * D), (halfW + 1.65) / (fracH * D * this._aspect));
    const tMax = Math.tan(27 * DEG);
    if (tanHalf > tMax) { D *= tanHalf / tMax; tanHalf = tMax; }
    tanHalf = Math.max(tanHalf, Math.tan(10 * DEG));
    this.fov = (2 * Math.atan(tanHalf)) / DEG;
    this.camPos.copy(this.S).addScaledVector(this.toCam, D);
    this.camPos.y = this.S.y + lerp(2.3, cy, 0.45);
    cam.hMin = 1; // der Ausschnitt ist genau berechnet, das Rig soll nicht von selbst aufweiten
    this.hitPx = clamp(Math.min(w, h) * 0.24, 60, 130);
  }

  cleanup() {
    this.ctx.cam.hMin = 46;
    this.sleigh.group.visible = true;
  }

  intro() {
    const { ctx } = this;
    // Kamerafahrt von schräg unten heran; die Rentiere hüpfen nacheinander auf ihre Stapel und läuten ihren Ton an
    const from = this.camPos.clone().addScaledVector(this.right, -7).addScaledVector(this.toCam, 6);
    from.y = Math.max(this.S.y + 1.4, this.camPos.y - 1.5);
    ctx.cam.snap(from, this.target, this.fov + 5);
    ctx.cam.move({ pos: this.camPos, target: this.target, fov: this.fov, dur: 2.3, ease: ease.outCubic });
    this.stations.forEach((st, i) => {
      st.drop = 9;
      this.tweens.add({ delay: 0.35 + i * 0.32, dur: 0.5, ease: ease.outBounce, onUpdate: (k) => { st.drop = (1 - k) * 9; },
        onDone: () => { st.drop = 0; this._ring(i, 0.8); } });
    });
    return 2.5;
  }

  start() {
    const { ctx } = this;
    this.tweens.clear();
    for (const st of this.stations) st.drop = 0;
    ctx.cam.snap(this.camPos, this.target, this.fov);
    ctx.ui.cursor('pointer');
    this.tweens.wait(0.25, () => this._listen(0));
  }

  _objective() {
    const n = this.seq[this.seqI].length;
    this.ctx.ui.hud.objective(this.mode === 'input' ? `Folge ${this.seqI + 1}/3 · Ton ${Math.min(this.noteI + 1, n)}/${n}` : `Folge ${this.seqI + 1}/3 · zuhören`);
  }

  _listen(k) {
    const { ctx } = this;
    this.seqI = k; this.noteI = 0; this.showI = 0; this.showT = 0.6;
    this.mode = 'listen';
    ctx.ui.cue('ZUHÖREN', 'info', 750);
    ctx.ui.hint(null);
    this._objective();
  }

  update(dt) {
    if (this.mode !== 'listen') return;
    this.showT -= dt;
    if (this.showT > 0) return;
    const seq = this.seq[this.seqI];
    if (this.showI < seq.length) {
      this._ring(seq[this.showI]);
      this.showI++;
      this.showT = this.showI < seq.length ? BEAT[this.seqI] : 0.55;
    } else {
      this.mode = 'input';
      this._autoT = 0.5;
      this.ctx.ui.cue('JETZT DU!', 'gold', 650);
      this.ctx.ui.hint('Glöckchen in derselben Reihenfolge antippen', 'Glöckchen anklicken oder Tasten 1 bis 4');
      this._objective();
    }
  }

  /** Rentier springt, Glocke blitzt auf und klingt. */
  _ring(i, vol = 1) {
    const { ctx } = this;
    const st = this.stations[i];
    st.jt = 0; st.lit = 1; st.bt = 0;
    st.swing = (Math.random() < 0.5 ? -1 : 1) * 0.45;
    ctx.audio.note(st.spec.midi, { dur: 0.9, vol });
    ctx.fx.stars(st.bellPos, 9, st.spec.color);
  }

  _points() { return Math.round((this.correct / TOTAL) * 100); }

  _press(i) {
    const { ctx } = this;
    if (this.mode === 'listen') { ctx.audio.play('tick', { vol: 0.5 }); ctx.ui.hint('Erst zuhören …'); return; }
    if (this.mode !== 'input') return;
    const seq = this.seq[this.seqI];
    if (i !== seq[this.noteI]) { this._wrong(i, seq[this.noteI]); return; }
    this._ring(i);
    this.noteI++; this.correct++;
    this.score = this._points();
    this.live(this.correct / TOTAL);
    this._objective();
    if (this.noteI >= seq.length) this._seqDone(true);
  }

  _wrong(i, want) {
    const { ctx } = this;
    const st = this.stations[i];
    st.shake = 1; // das angetippte Rentier schüttelt den Kopf
    ctx.audio.play('bad');
    ctx.cam.shake(0.25, 0.2);
    ctx.ui.popup('Falsche Glocke!', st.bellPos, 'bad');
    ctx.ui.cue('Verklingelt!', 'bad', 800);
    // die richtige Glocke meldet sich leise – so lernt man die Folge fürs nächste Mal
    this.tweens.wait(0.4, () => this._ring(want, 0.5));
    this._seqDone(false);
  }

  _seqDone(ok) {
    const { ctx } = this;
    this.mode = 'pause';
    ctx.ui.hint(null);
    const last = this.seqI >= LENGTHS.length - 1;
    if (ok) {
      ctx.audio.play(last ? 'perfect' : 'good');
      ctx.ui.cue(['Sauber!', 'Bravo!', 'Meisterlich!'][this.seqI], 'good', 800);
      if (!last) this.stations.forEach((st, k) => this.tweens.wait(0.3 + k * 0.07, () => { st.jt = 0; })); // kleine La-Ola
    }
    this.tweens.wait(ok ? 0.95 : 1.25, () => { if (last) this._end(); else this._listen(this.seqI + 1); });
  }

  _comment() {
    const c = this.correct;
    return c >= TOTAL ? 'Die Rentiere wollen dich als Dirigenten behalten.'
      : c >= 10 ? 'Ein Ton daneben – im Hafen hat das keiner gemerkt.'
        : c >= 7 ? 'Zwei Folgen sitzen. An der dritten feilen die Rentiere noch.'
          : c >= 3 ? 'Für den Schellenbaum reicht es schon mal.'
            : 'Die Rentiere spielen ab jetzt lieber ohne Dirigenten.';
  }

  _end() { this.finish(this._points(), { comment: this._comment(), correct: this.correct, total: TOTAL }); }

  timeUp() { this.finish(this._points(), { comment: this.correct >= 7 ? 'Zeit um – das Konzert muss ohne Zugabe enden.' : 'Zeit um. Die Rentiere haben schon Feierabend gemacht.', correct: this.correct, total: TOTAL }); }

  frame(dt, time) {
    const { ctx } = this;
    const { engine } = ctx;
    if (Math.abs(engine.size.w / engine.size.h - this._aspect) > 0.04) { // Gerät gedreht
      this._layout();
      if (!ctx.cam.busy) ctx.cam.snap(this.camPos, this.target, this.fov);
    }
    this.arm = damp(this.arm, this.mode === 'input' ? 1 : 0, 8, dt);
    const idle = lerp(IDLE, ARMED, this.arm);
    // Am PC: Tasten 1 bis 4 an den Stapeln zeigen, und die Glocke unter dem Mauszeiger leuchtet etwas auf
    const inp = ctx.input, pc = inp.device === 'pc';
    const showKeys = pc && (this.phase === 'play' || this.phase === 'intro');
    const hov = pc && this.mode === 'input' && this.phase === 'play' ? this._pick(inp.pointer.x, inp.pointer.y) : -1;
    for (const st of this.stations) {
      if (showKeys) {
        _a.copy(st.frame.position).addScaledVector(this.toCam, 1.75);
        _a.y = this.S.y + st.baseY * 0.5 + st.drop;
        ctx.ui.label('key' + st.i, String(st.i + 1), _a, 'key' + (this.mode === 'input' ? ' armed' : '') + (hov === st.i ? ' hot' : ''));
      } else if (this._keysShown) ctx.ui.unlabel('key' + st.i);
    }
    this._keysShown = showKeys;
    for (const st of this.stations) {
      st.hot = damp(st.hot || 0, hov === st.i ? 1 : 0, 14, dt);
      let stretch = 0;
      if (st.jt >= 0) {
        st.jt += dt;
        const k = st.jt / JUMP;
        if (k >= 1) { st.jt = -1; st.jy = 0; } else { st.jy = Math.sin(Math.PI * k) * 0.42; stretch = Math.sin(Math.PI * 2 * k) * 0.07; }
      }
      const g = st.deer.group;
      g.visible = st.drop < 8.9;
      g.position.y = st.baseY + st.jy + st.drop;
      g.scale.y = st.sc * (1 + stretch);
      st.shake = Math.max(0, st.shake - dt * 1.5);
      g.rotation.y = Math.sin(time * 24) * 0.24 * st.shake;
      if (st.deer.state) st.deer.state.nod = st.lit;
      if (st.deer.update) st.deer.update(dt, time);
      // Glocke: ausschwingen und nachleuchten
      st.bt += dt;
      st.bell.group.rotation.z = st.bt < 3 ? st.swing * Math.exp(-2.4 * st.bt) * Math.sin(11 * st.bt + 0.6) : 0;
      st.lit = damp(st.lit, 0, 5, dt);
      st.bell.mat.color.setScalar(lerp(idle + st.hot * 0.55, PEAK, st.lit));
    }
    if (this.phase === 'play') ctx.cam.follow(_a.copy(this.camPos).addScaledVector(this.right, Math.sin(time * 0.45) * 0.3), this.target, dt, 3, this.fov);
  }

  _pick(x, y) {
    const { engine } = this.ctx;
    let best = -1, bestD = 1e9;
    for (const st of this.stations) {
      const a = engine.toScreen(st.foot, _s1), b = engine.toScreen(st.top, _s2);
      const d = distToSeg(x, y, a.x, a.y, b.x, b.y);
      if (d < bestD) { bestD = d; best = st.i; }
    }
    return bestD <= this.hitPx ? best : -1;
  }

  onDown(p) {
    if (p.key) return; // Leertaste und Enter hätten kein eindeutiges Ziel – dafür gibt es die Tasten 1 bis 4
    const i = this._pick(p.x, p.y);
    if (i >= 0) this._press(i);
  }

  onKey(code, down) {
    if (!down || this.phase !== 'play') return;
    const i = KEYS[code];
    if (i != null) this._press(i);
  }

  autoplay(dt) {
    if (this.mode !== 'input') return;
    this._autoT -= dt;
    if (this._autoT > 0) return;
    this._autoT = 0.4 + Math.random() * 0.25;
    let want = this.seq[this.seqI][this.noteI];
    // in der letzten Folge verspielt sich der Autopilot gern
    if (this.seqI === 2 && this.noteI >= 2 && !this._autoErr && Math.random() < 0.4) { this._autoErr = true; want = (want + 1) % 4; }
    this._press(want);
  }

  outro(score) {
    const { ctx } = this;
    this.mode = 'pause';
    ctx.ui.hint(null);
    if (score >= 85) {
      // Zugabe: Lauf nach oben, dann alle zusammen
      this.stations.forEach((st, i) => this.tweens.wait(0.15 + i * 0.13, () => this._ring(i, 0.8)));
      this.tweens.wait(0.9, () => {
        for (let i = 0; i < 4; i++) this._ring(i, 0.6);
        ctx.audio.play('cheer');
        ctx.fx.confetti(_a.copy(this.target), 70);
        ctx.cam.punch(4);
        const crowd = this.market.crowd;
        if (crowd) for (let i = 0; i < crowd.count; i++) crowd.pose(i, 'cheer');
      });
      ctx.cam.move({ pos: this.camPos.clone().addScaledVector(this.toCam, -2.5), target: this.target, dur: 2.2, ease: ease.outCubic });
      return 2.3;
    }
    if (score >= 25) {
      this.tweens.wait(0.2, () => { this._ring(0, 0.7); this._ring(2, 0.7); });
      ctx.ui.cue('Applaus!', 'info', 1100);
      ctx.audio.play('cheer', { vol: 0.6 });
      return 1.6;
    }
    // Abgang in Moll: alle vier schütteln den Kopf
    for (const st of this.stations) st.shake = 1.4;
    ctx.audio.play('aww');
    ctx.ui.cue('Das üben wir noch', 'info', 1200);
    return 1.7;
  }
}
