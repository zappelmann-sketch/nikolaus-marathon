// Runde 6 – Schneeballschlacht mit Hans Muff.
// Mechanik: Schießbude. Hans Muff taucht mit geklauten Geschenken hinter Buden und in Fenstern auf – antippen wirft einen
// Schneeball. Manchmal taucht ein harmloser Gast auf: den verschont man. Punkte = Trefferquote, Gäste kosten Abzug.
import * as THREE from 'three';
import { Round } from '../round.js';
import { META } from './meta.js';
import { clamp, lerp, ease } from '../../core/util.js';

const RISE = 0.16, FALL = 0.2;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s1 = { x: 0, y: 0, z: 0 }, _s2 = { x: 0, y: 0, z: 0 };

export default class Schneeball extends Round {
  static meta = META[6];

  async build() {
    const { ctx } = this;
    const m = (this.market = this.useMarket('altstadt'));
    const A = m.anchors;
    this.viewPos = A.viewPos.clone();
    this.fwdH = new THREE.Vector3(A.viewTarget.x - A.viewPos.x, 0, A.viewTarget.z - A.viewPos.z).normalize();
    this.right = new THREE.Vector3(-this.fwdH.z, 0, this.fwdH.x);
    this.target = A.viewTarget.clone();
    this.wall = new THREE.Plane();
    this.spots = A.spots.map((s) => ({ pos: s.pos.clone(), kind: s.kind, busy: false }));
    this.use = [];
    this.fov = 50;
    this.scale = 1;
    this._setupView();
    ctx.cam.snap(this.viewPos, this.target, this.fov);

    // Führungslicht von vorn: hebt Figuren, Fässer und Buden aus dem Dunkel, damit der dunkle Hans Muff gut zu erkennen ist
    const key = ctx.engine.lights.key;
    // hoch und nah an der Fassade: so bekommt der Schneeboden weniger Licht ab als die Hauswand (kein weißer Fleck im Hochformat)
    key.position.copy(this.target).addScaledVector(this.fwdH, -11).setY(this.target.y + 17);
    key.intensity = 250;

    // Der Schlitten schwebt hinter der Kamera – geworfen wird „von Bord“
    const s = this.sleigh;
    s.group.position.copy(this.viewPos).addScaledVector(this.fwdH, -16);
    s.group.position.y += 2;
    s.group.rotation.set(0, Math.atan2(this.fwdH.x, this.fwdH.z), 0);

    // Darsteller: drei Hans Muffs (es sind nie mehr gleichzeitig zu sehen) und drei harmlose Gäste
    this.muffs = [];
    for (let i = 0; i < 3; i++) {
      const p = ctx.world.props.muff();
      p.group.visible = false;
      this.group.add(p.group);
      this.muffs.push({ prop: p, free: true });
    }
    this.guests = new ctx.world.Crowd(3, { rng: this.rng.fork('gast') });
    this.group.add(this.guests.group);
    this.guestFree = [true, true, true];
    for (let i = 0; i < 3; i++) this.guests.hide(i);

    this.balls = [];
    for (let i = 0; i < 6; i++) {
      const b = ctx.world.props.snowball();
      const g = b.group || b;
      g.visible = false;
      this.group.add(g);
      this.balls.push({ g, busy: false });
    }

    // Fahrplan: wer taucht wann wie lange auf (Zeiten und Rollen sind für alle Mitspieler gleich)
    const rng = this.rng;
    const T = this.meta.maxTime;
    this.plan = [];
    let t = 0.45, sinceGuest = 0;
    while (t < T - 1.1) {
      const f = t / T;
      const guest = sinceGuest >= 2 && (sinceGuest >= 5 || rng.chance(0.3));
      sinceGuest = guest ? 0 : sinceGuest + 1;
      this.plan.push({ t, spot: rng.int(0, 999), type: guest ? 'gast' : 'muff', up: lerp(1.05, 0.68, f) * rng.range(0.9, 1.1) });
      t += lerp(0.92, 0.5, f) * rng.range(0.82, 1.2);
    }
    this.total = this.plan.filter((e) => e.type === 'muff').length;
    this.planI = 0;
    this.active = [];
    this.recent = [];
    this.hits = 0; this.oops = 0; this.combo = 0; this.cool = 0;
    this.camT = 0;
  }

  /**
   * Bildausschnitt fürs aktuelle Format: Quer sind alle Auftauchstellen im Bild; hochkant nur die sechs mittleren,
   * dafür näher herangeholt. Die Figuren werden so skaliert, dass sie am Bildschirm gut antippbar sind.
   */
  _setupView() {
    const { engine, cam } = this.ctx;
    const { w, h } = engine.size;
    this._aspect = w / h;
    const info = this.spots.map((s, i) => {
      _a.copy(s.pos).sub(this.viewPos);
      const depth = Math.max(1, _a.dot(this.fwdH)), lat = _a.dot(this.right);
      return { i, depth, y: s.pos.y, ang: Math.abs(Math.atan2(lat, depth)) };
    }).sort((p, q) => p.ang - q.ang);
    const use = h > w ? info.slice(0, Math.min(6, info.length)) : info;
    let maxH = 0, yMin = 1e9, yMax = -1e9, dSum = 0;
    for (const u of use) { maxH = Math.max(maxH, u.ang); yMin = Math.min(yMin, u.y); yMax = Math.max(yMax, u.y); dSum += u.depth; }
    const dist = dSum / use.length;
    this.target.copy(this.viewPos).addScaledVector(this.fwdH, dist).setY((yMin + yMax) / 2 + 0.6);
    const halfV = Math.atan2(((yMax - yMin) / 2 + 2.6) / 0.7, dist); // oben HUD, unten Hinweis: nur die mittleren 70 % nutzen
    const halfH = maxH + 0.075;
    this.fov = clamp((2 * Math.max(halfV, Math.atan(Math.tan(halfH) / (w / h))) * 180) / Math.PI, 22, 64);
    cam.hMin = 1; // der Ausschnitt ist hier genau berechnet, das Rig soll nicht von selbst aufweiten
    this.use = use.map((u) => u.i);
    const pxPerM = h / (2 * dist * Math.tan((this.fov * Math.PI) / 360));
    this.scale = clamp(Math.max(64, Math.min(w, h) * 0.125) / (2.2 * pxPerM), 1, 1.75);
    this.down = 2.5 * this.scale;   // so tief taucht eine Figur hinter ihre Deckung ab
    this.chest = 1.35 * this.scale; // Brusthöhe über den Füßen
    this.wall.setFromNormalAndCoplanarPoint(_a.copy(this.fwdH).negate(), this.target);
    if (this.muffs) this._applyScale();
  }

  _applyScale() {
    for (const mf of this.muffs) mf.prop.group.scale.setScalar(this.scale);
    for (let i = 0; i < 3; i++) this.guests.f[i].s = this.scale * 1.15;
    for (const b of this.balls) b.g.scale.setScalar(1.6 * this.scale);
  }

  cleanup() { this.ctx.cam.hMin = 46; }

  intro() {
    const { ctx } = this;
    this._applyScale();
    // Kamerafahrt heran; dabei lugen drei Muffs kurz hervor, damit man weiß, auf wen es ankommt
    ctx.cam.snap(this.viewPos.clone().addScaledVector(this.fwdH, -12).add(_a.set(0, 7, 0)), this.target, this.fov);
    ctx.cam.move({ pos: this.viewPos, target: this.target, dur: 2.3, ease: ease.outCubic });
    const n = this.use.length;
    [n - 1, 0, Math.max(0, n - 2)].forEach((k, i) => this.tweens.wait(0.7 + i * 0.3, () => { this._spawn({ spot: this.use[k], type: 'muff', up: 0.7 }, true); if (i === 0) ctx.audio.play('muff'); }));
    return 2.5;
  }

  start() {
    const { ctx } = this;
    this.tweens.clear();
    for (const a of this.active) this._release(a);
    this.active.length = 0;
    ctx.cam.snap(this.viewPos, this.target, this.fov);
    ctx.ui.hint('Hans Muff antippen – die Gäste verschonen!', 'Mit der Maus zielen · Linksklick = Schneeball – Gäste verschonen!');
    ctx.ui.cursor('crosshair');
    this.tweens.wait(3.5, () => ctx.ui.hint(null));
    ctx.ui.hud.objective(`Treffer 0/${this.total}`);
  }

  /** Abstrakte Platznummer aus dem Fahrplan auf eine freie, nicht gerade benutzte Auftauchstelle abbilden. */
  _pickSpot(n) {
    const len = this.use.length;
    for (let k = 0; k < len; k++) {
      const i = this.use[(n + k) % len];
      if (!this.spots[i].busy && !this.recent.includes(i)) return i;
    }
    for (let k = 0; k < len; k++) { const i = this.use[(n + k) % len]; if (!this.spots[i].busy) return i; }
    return -1;
  }

  _spawn(e, demo = false) {
    const idx = demo ? e.spot : this._pickSpot(e.spot);
    if (idx < 0) return null;
    const spot = this.spots[idx];
    if (spot.busy) return null;
    const a = { type: e.type, spot, up: e.up, t: 0, k: 0, state: 'rise', demo, seen: 0, react: 0.24 + Math.random() * 0.3, slot: -1, shot: false, yaw: 0 };
    a.yaw = Math.atan2(this.viewPos.x - spot.pos.x, this.viewPos.z - spot.pos.z);
    if (e.type === 'muff') {
      a.slot = this.muffs.findIndex((x) => x.free);
      if (a.slot < 0) return null;
      const mf = this.muffs[a.slot];
      mf.free = false;
      mf.prop.state.hit = 0;
    } else {
      a.slot = this.guestFree.indexOf(true);
      if (a.slot < 0) return null;
      this.guestFree[a.slot] = false;
      this.guests.pose(a.slot, 'wave');
    }
    spot.busy = true;
    this.recent.push(idx);
    if (this.recent.length > Math.min(3, this.use.length - 2)) this.recent.shift();
    this.active.push(a);
    if (!demo) this.ctx.audio.play('pop', { vol: 0.5, pitch: e.type === 'muff' ? 0.8 : 1.3 });
    return a;
  }

  _release(a) {
    a.spot.busy = false;
    if (a.type === 'muff') { const mf = this.muffs[a.slot]; mf.free = true; mf.prop.group.visible = false; }
    else { this.guestFree[a.slot] = true; this.guests.hide(a.slot); }
  }

  /** Brustpunkt eines Darstellers in Weltkoordinaten (wandert beim Auf- und Abtauchen mit). */
  _chest(a, out) { return out.copy(a.spot.pos).setY(a.spot.pos.y - this.down * (1 - a.k)); }

  _place(a, time) {
    const y = a.spot.pos.y - this.chest - this.down * (1 - a.k);
    if (a.type === 'muff') {
      const g = this.muffs[a.slot].prop.group;
      g.visible = a.k > 0.02;
      g.position.set(a.spot.pos.x, y, a.spot.pos.z);
      g.rotation.y = a.yaw + (a.state === 'hit' ? (1 - a.k) * 5 : Math.sin(time * 6 + a.slot) * 0.12);
      this.muffs[a.slot].prop.state.pop = a.k;
    } else {
      if (a.k > 0.02) this.guests.show(a.slot); else this.guests.hide(a.slot);
      this.guests.place(a.slot, a.spot.pos.x, y, a.spot.pos.z, a.yaw);
    }
  }

  update(dt) {
    this.cool -= dt;
    while (this.planI < this.plan.length && this.plan[this.planI].t <= this.t) this._spawn(this.plan[this.planI++]);
  }

  frame(dt, time) {
    const { ctx } = this;
    const { engine } = ctx;
    if (this.phase === 'play' && Math.abs(engine.size.w / engine.size.h - this._aspect) > 0.04) { this._setupView(); ctx.cam.snap(this.viewPos, this.target, this.fov); } // Gerät gedreht
    // Darsteller auf- und abtauchen lassen
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i];
      a.t += dt;
      if (a.state === 'rise') { a.k = ease.outBack(clamp(a.t / RISE)); if (a.t >= RISE) { a.state = 'up'; a.t = 0; a.k = 1; } }
      else if (a.state === 'up') { a.seen += dt; if (a.t >= a.up) { a.state = 'fall'; a.t = 0; } }
      else if (a.state === 'fall') { a.k = 1 - ease.inQuad(clamp(a.t / FALL)); if (a.t >= FALL) a.state = 'gone'; }
      else if (a.state === 'hit') { if (a.t > 0.16) a.k = Math.max(0, a.k - dt * 3.4); if (a.k <= 0) a.state = 'gone'; }
      if (a.state === 'gone') {
        if (a.type === 'muff' && !a.shot && !a.demo && this.phase === 'play') this.combo = 0; // entwischt
        this._release(a);
        this.active.splice(i, 1);
        continue;
      }
      this._place(a, time);
    }
    for (const mf of this.muffs) if (!mf.free) { mf.prop.state.hit = Math.max(0, mf.prop.state.hit - dt * 1.6); mf.prop.update(dt, time); }
    this.guests.update(dt, time);
    // ganz leichte Handkamera, damit das Bild lebt
    if (this.phase === 'play') {
      this.camT += dt;
      ctx.cam.follow(_a.copy(this.viewPos).addScaledVector(this.right, Math.sin(this.camT * 0.5) * 0.3), _b.copy(this.target).addScaledVector(this.right, Math.sin(this.camT * 0.37) * 0.4), dt, 3, this.fov);
    }
  }

  _hitTest(x, y) {
    const { engine } = this.ctx;
    const pc = this.ctx.input.device === 'pc'; // Maus: großzügigere Trefferfläche, damit Zielen Spaß macht statt Pixelsuche
    let best = null, bestD = 1e9;
    for (const a of this.active) {
      if (a.k < 0.35 || a.state === 'hit' || a.state === 'gone') continue;
      const s = engine.toScreen(this._chest(a, _a), _s1);
      if (s.z > 1) continue;
      const top = engine.toScreen(_b.copy(_a).setY(_a.y + 1.1 * this.scale), _s2);
      const r = pc ? Math.max(58, Math.abs(top.y - s.y) * 2.1) : Math.max(46, Math.abs(top.y - s.y) * 1.7);
      const d = Math.hypot(x - s.x, y - (s.y + (top.y - s.y) * 0.3));
      if (d < r && d < bestD) { best = a; bestD = d; }
    }
    return best;
  }

  onDown(p) {
    if (this.cool > 0) return;
    let a = null;
    if (p.key) {
      // Tastatur: wirft auf den, der zuletzt aufgetaucht ist (egal wer – also aufpassen)
      for (const c of this.active) if (c.k >= 0.35 && c.state !== 'hit' && c.state !== 'gone' && (!a || c.seen < a.seen)) a = c;
      if (!a) return;
    } else a = this._hitTest(p.x, p.y);
    this.cool = 0.09;
    this._throw(p, a);
  }

  _throw(p, a) {
    const { ctx } = this;
    const { engine } = ctx;
    ctx.audio.play('whoosh', { vol: 0.45, pitch: 1.7 });
    // Ziel bestimmen und Treffer sofort werten (das Bild folgt eine Zehntelsekunde später)
    const end = new THREE.Vector3();
    if (a) this._chest(a, end);
    else if (!engine.screenRay(p.x, p.y).intersectPlane(this.wall, end)) engine.screenToWorld(p.x, p.y, 40, end);
    if (a) {
      a.state = 'hit'; a.t = 0; a.shot = true;
      if (a.type === 'muff') { this.hits++; this.combo++; } else { this.oops++; this.combo = 0; }
      this.score = this._points();
      ctx.ui.hud.objective(`Treffer ${this.hits}/${this.total}`);
      this.live(this.t / this.meta.maxTime);
    } else this.combo = 0;
    const combo = this.combo;
    const ball = this.balls.find((b) => !b.busy);
    const start = new THREE.Vector3().copy(ctx.camera.position).addScaledVector(this.fwdH, 2.6).addScaledVector(this.right, (Math.random() - 0.5) * 2.2);
    start.y -= 1.5;
    const impact = () => {
      if (ball) { ball.busy = false; ball.g.visible = false; }
      ctx.fx.snowPuff(end, a ? 26 : 10, (a ? 0.75 : 0.45) * this.scale);
      if (!a) { ctx.audio.play('snow', { vol: 0.5 }); return; }
      if (a.type === 'muff') {
        this.muffs[a.slot].prop.state.hit = 1;
        ctx.audio.play('snow');
        ctx.audio.play('muff', { pitch: 1 + Math.min(combo, 8) * 0.05 });
        ctx.cam.shake(0.25, 0.15);
        ctx.fx.stars(end, 10);
        ctx.ui.popup(combo >= 3 ? `${combo}er-Serie!` : 'Treffer!', end, combo >= 3 ? 'bonus' : 'good');
      } else {
        this.guests.popHat(a.slot);
        ctx.audio.play('aww');
        ctx.ui.popup('Hoppla!', end, 'bad');
        ctx.ui.cue('Tschuldigung!', 'bad', 700);
      }
    };
    if (!ball) { impact(); return; }
    ball.busy = true;
    ball.g.visible = true;
    const size = 1.6 * this.scale;
    this.tweens.add({ dur: 0.15, ease: ease.linear, onDone: impact, onUpdate: (k) => {
      ball.g.position.lerpVectors(start, end, k);
      ball.g.position.y += Math.sin(k * Math.PI) * 1.2;
      ball.g.rotation.x = k * 9;
      ball.g.scale.setScalar(size * lerp(0.3, 1, k)); // nah an der Kamera klein halten, sonst verdeckt der Ball das halbe Bild
    } });
  }

  _points() { return this.total ? clamp(Math.round((this.hits / this.total) * 100) - this.oops * 8, 0, 100) : 0; }

  timeUp() {
    const sc = this._points();
    let comment = sc >= 85 ? 'Hans Muff ist jetzt ein Schneemann.' : sc >= 55 ? 'Die meisten Geschenke sind gerettet.' : sc >= 25 ? 'Hans Muff hat reichlich Beute gemacht.' : 'Hans Muff bedankt sich für die ruhige Schicht.';
    if (this.oops >= 2) comment += ` ${this.oops} Gäste brauchen eine neue Mütze.`;
    this.finish(sc, { comment, hits: this.hits, total: this.total, oops: this.oops });
  }

  autoplay() {
    const { engine } = this.ctx;
    for (const a of this.active) {
      if (a.state !== 'up' || a.shot || a.skip || a.type !== 'muff' || a.seen < a.react || this.cool > 0) continue;
      if (Math.random() < 0.12) { a.skip = true; continue; } // den verschläft der Autopilot
      const s = engine.toScreen(this._chest(a, _a), _s1);
      this.onDown({ x: s.x, y: s.y - 6 });
    }
  }

  outro(score) {
    const { ctx } = this;
    // Schlussbild: Hans Muff taucht noch einmal in der Bildmitte auf
    for (const a of this.active) if (a.state !== 'hit') { a.state = 'fall'; a.t = 0; }
    const best = this.use[0];
    this.tweens.wait(0.35, () => {
      this.spots[best].busy = false;
      const a = this._spawn({ spot: best, type: 'muff', up: 3 }, true);
      if (!a) return;
      if (score >= 85) {
        // er bekommt die ganz große Ladung ab
        const end = a.spot.pos.clone();
        const ball = this.balls[0];
        ball.busy = true; ball.g.visible = true; ball.g.scale.setScalar(7 * this.scale);
        const start = end.clone().add(_a.set(0, 22, 0)).addScaledVector(this.fwdH, -10);
        ball.g.position.copy(start);
        this.tweens.add({ delay: 0.3, dur: 0.45, ease: ease.inQuad, onUpdate: (k) => ball.g.position.lerpVectors(start, end, k), onDone: () => {
          ball.g.visible = false;
          ctx.fx.snowPuff(end, 90, 1.3 * this.scale);
          ctx.audio.play('thud'); ctx.audio.play('snow'); ctx.audio.play('muff', { pitch: 0.7 });
          ctx.cam.shake(0.8, 0.4);
          this.muffs[a.slot].prop.state.hit = 1;
          a.state = 'hit'; a.t = 0;
          ctx.ui.cue('Hans Muff gibt auf!', 'good', 1200);
        } });
      } else {
        ctx.audio.play('muff');
        ctx.ui.cue(score >= 55 ? 'Bis zum nächsten Jahr!' : 'Hans Muff lacht sich ins Fäustchen', 'info', 1400);
      }
    });
    return 2.1;
  }
}
