// Runde 7 – Rhein-Böe.
// Mechanik: Gleichgewicht halten. Der Schlitten schwebt über dem Rhein, Blick nach Norden auf Hohenzollernbrücke und Dom.
// Böen (mit Vorwarnung: Pfeil, Schneetreiben, Rauschen) kippen ihn um die Längsachse. Finger nach links/rechts (oder Pfeiltasten)
// verlagert das Gewicht der Fahrgäste als Gegengewicht. Leicht instabil (umgekehrtes Pendel), es wird nach und nach schwerer.
// Hängt der Schlitten zu lange schief, rutscht auf der tiefen Seite ein Gast vom Sitz und hält sich am Bügel fest.
// Schnell aufrichten rettet ihn – sonst segelt er am Regenschirm davon und sein Platz bleibt leer.
// Neigung φ > 0 = rechte Seite unten:  φ'' = a·sin φ − d·φ' + Böe(t) + K·u   (u > 0 = Gewicht nach rechts)
import * as THREE from 'three';
import { Round } from '../round.js';
import { META } from './meta.js';
import { Builder } from '../../core/build.js';
import { clamp, lerp, damp, ease } from '../../core/util.js';

const D = 1.6, K = 3, STOP = 0.8;          // Dämpfung, Wirkung des Gegengewichts, Anschlag
const SLIP = 0.35, SLIP_T = 0.4, SAVE = 0.2, SAVE_T = 0.9;
const WARN = 0.9;                            // Vorwarnzeit einer Böe
const BASE_WIND = new THREE.Vector3(1.2, -5.5, 0.6);
const N_FLY = 6;
const UMB = [0xd8323c, 0x2f6fd8, 0xf2c230, 0x3aa05a, 0x8a4fd0, 0xf4f0e6];
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

export default class RheinBoe extends Round {
  static meta = META[7];

  async build() {
    const { ctx, rng } = this;
    const m = this.useMarket('altstadt');
    this.H = (m.anchors.hover ? m.anchors.hover.clone() : new THREE.Vector3(424, 52, 250));
    // Blick nach Nordnordwest: Brücke rechts vorn, Dom links
    this.fwd = new THREE.Vector3(240 - this.H.x, 0, -110 - this.H.z).normalize();
    this.yaw = Math.atan2(this.fwd.x, this.fwd.z);
    this.left = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); // lokale +X-Achse des Schlittens

    // Böen (aus dem Rundenzufall, damit alle Mitspieler dieselben bekommen); die erste kommt von links
    const T = this.meta.maxTime;
    this.gusts = [];
    let gt = 1.5;
    while (gt < T - 1) {
      const k = gt / T;
      const sgn = this.gusts.length === 0 ? 1 : rng.sign();
      this.gusts.push({ t0: gt, dur: rng.range(1.1, 1.6), s: (1.7 + 1.9 * k) * rng.range(0.85, 1.15) * sgn, st: 0 });
      gt += rng.range(1.6, 2.4) * (1 - 0.35 * k) + 1.2;
    }

    // Zustand
    this.ph = 0; this.w = 0; this.u = 0; this.uT = 0; this.ax = 0; this.kb = 0;
    this.over = 0; this.dang = []; this.lost = 0; this.saved = 0; this.atStop = false;
    this.gEnv = 0; this.introT = -1; this.ended = false;
    this.auto = false; this.aHist = []; this.aU = 0;

    // Regenschirm-Flieger: eine kleine Menge (5 Aufrufe) und sechs Schirme
    this.fly = new ctx.world.Crowd(N_FLY, { rng: rng.fork('schirm'), self: 0.16 });
    for (let j = 0; j < N_FLY; j++) this.fly.hide(j);
    this.group.add(this.fly.group);
    this.flyers = [];
    for (let j = 0; j < N_FLY; j++) {
      const b = new Builder();
      b.cone(1.2, 0.55, 8, UMB[j % UMB.length], { at: [0, 1.6, 0] });
      b.sphere(0.07, 0xf4f0e6, { at: [0, 2.17, 0], seg: 6, segH: 4 });
      b.rod([0, -0.05, 0], [0, 2.16, 0], 0.03, 4, 0x3a2a20);
      b.box(0.16, 0.05, 0.05, 0x3a2a20, { at: [0.06, -0.06, 0] });
      const g = b.build('schirm');
      g.visible = false;
      this.group.add(g);
      this.flyers.push({ g, on: false, t: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0 });
    }

    // Schlitten in die Schwebe
    const s = this.sleigh;
    Object.assign(s.state, { gallop: 0.35, speed: 0, cheer: 0.25, fear: 0, lean: 0, lights: 1 });
    this._pose(0);

    // Kamera: von der Seite über dem Rhein
    const p = _a.copy(this.H).addScaledVector(this.left, -42).addScaledVector(this.fwd, 10).add(_b.set(0, 8, 0));
    ctx.cam.snap(p, _c.copy(this.H).add(_b.set(0, 2, 0)), 50);
  }

  _camPlay(pos, target) {
    const portrait = this.ctx.engine.size && this.ctx.engine.size.portrait;
    pos.copy(this.H).addScaledVector(this.fwd, portrait ? -21 : -27).addScaledVector(this.left, -2).add(_c.set(0, portrait ? 7 : 8.5, 0));
    target.copy(this.H).addScaledVector(this.fwd, 12).add(_c.set(0, 1.5, 0));
  }

  intro() {
    const { ctx } = this;
    this.introT = 0;
    const p = new THREE.Vector3(), t = new THREE.Vector3();
    this._camPlay(p, t);
    this.tweens.wait(0.3, () => ctx.cam.move({ pos: p, target: t, fov: 50, dur: 2.2, ease: ease.inOutCubic }));
    ctx.audio.loop('wind', true, { vol: 0.25 });
    return 2.6;
  }

  start() {
    const { ctx } = this;
    this.tweens.clear();
    this.ph = 0; this.w = 0;
    const p = new THREE.Vector3(), t = new THREE.Vector3();
    this._camPlay(p, t);
    ctx.cam.snap(p, t, 50);
    this.meter = ctx.ui.meter({ pos: 'bottom', center: true, zone: [0.36, 0.64], label: 'Gleichgewicht' });
    this.meter.set(0.5);
    ctx.ui.hud.objective('Fahrgäste 16/16');
    ctx.ui.hint(this._hintText());
    this.tweens.wait(4, () => ctx.ui.hint(null));
    this.arrow = ctx.ui.widget('<div style="position:absolute;left:0;right:0;top:36%;padding:0 4%;pointer-events:none;' +
      'font:900 clamp(30px,8vw,64px)/1 system-ui,sans-serif;letter-spacing:-0.04em;color:#d6ecff;text-shadow:0 0 14px #4a90ff,0 2px 4px #0008;opacity:0"></div>');
    ctx.audio.loop('wind', true, { vol: 0.25 });
  }

  onDown(p) { if (p && !p.key) this.ax = p.x; }

  /** Hinweis passend zum Gerät: Finger oder Maus/Tastatur (META.hintPc, sobald vorhanden). */
  _hintText() { return (this.ctx.input.device === 'pc' && this.meta.hintPc) || this.meta.hint; }

  // ── Steuerung ──
  // Finger/Maus: Ziehen vom Aufsetzpunkt aus = Gegengewicht (stufenlos).
  // Tastatur (A/D, Pfeile): das Gewicht fährt weich an – kurz tippen = kleine Korrektur, halten = volles Gewicht;
  // loslassen oder Gegenrichtung nimmt es zügig zurück.
  _input(dt) {
    const { input } = this.ctx;
    let target = 0;
    const ax = input.axisX || 0;
    if (ax === 0) this.kb = Math.sign(this.kb) * Math.max(0, Math.abs(this.kb) - 4.5 * dt);
    else {
      const rate = this.kb * ax < 0 ? 6 : 2.3;
      this.kb = clamp(this.kb + Math.sign(ax - this.kb) * Math.min(Math.abs(ax - this.kb), rate * dt), -1, 1);
    }
    if (this.auto) target = this.aU;
    else if (input.pointer.down && !this._keyPtr()) {
      const R = clamp(Math.min(input.w, input.h) * 0.22, 60, 220), x = input.pointer.x;
      if (x - this.ax > R) this.ax = x - R;
      if (x - this.ax < -R) this.ax = x + R;
      target = (x - this.ax) / R;
    } else target = this.kb;
    this.uT = clamp(target, -1, 1);
    this.u = damp(this.u, this.uT, 12, dt);
  }
  /** Ist der „Finger“ in Wahrheit die Leertaste? (wirkt hier nicht als Ziehen) */
  _keyPtr() { const k = this.ctx.input.keys; return !!(k && (k.has('Space') || k.has('Enter')) && !this.ctx.input.active?.size); }

  _gust(t, dt) {
    const { ctx } = this;
    let G = 0, env = 0, warn = 0;
    for (const g of this.gusts) {
      const x = t - g.t0;
      if (g.st === 0 && x > -WARN) {
        g.st = 1;
        const fromLeft = g.s > 0;
        ctx.ui.cue(fromLeft ? 'Böe von links!' : 'Böe von rechts!', 'info', 800);
        ctx.audio.play('whoosh', { vol: 0.5, pitch: 0.7 });
        if (this.arrow) { this.arrow.textContent = fromLeft ? 'BÖE ›››' : '‹‹‹ BÖE'; this.arrow.style.textAlign = fromLeft ? 'left' : 'right'; }
      }
      if (g.st === 1 && x >= 0) {
        g.st = 2;
        ctx.audio.play('whoosh', { vol: 1.1, pitch: 0.55 });
        ctx.cam.shake(0.22, 0.5);
        // Schnee treibt in Windrichtung (nur bei Beginn und Ende umstellen)
        const dir = _a.copy(this.left).multiplyScalar(g.s > 0 ? -1 : 1);
        ctx.world.sky.setSnow(1.7, _b.copy(dir).multiplyScalar(12).add(_c.set(0, -4, 0)));
      }
      if (g.st === 2 && x >= g.dur) { g.st = 3; ctx.world.sky.setSnow(1, BASE_WIND); }
      if (x >= 0 && x < g.dur) { const e = Math.sin((Math.PI * x) / g.dur); G += g.s * e; env = Math.max(env, e); }
      if (x > -WARN && x < 0.3) warn = g.s > 0 ? 1 : -1;
    }
    this.gEnv = env;
    this.warn = warn;
    // kleines Grundzittern, damit die Instabilität auch ohne Böe spürbar ist
    return G + 0.3 * Math.sin(t * 1.7) + 0.18 * Math.sin(t * 2.9 + 1);
  }

  update(dt) {
    const { ctx } = this;
    const s = this.sleigh;
    this._input(dt);
    const k = this.timeFrac, a = 1 + k;
    const G = this._gust(this.t, dt);
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    let hit = false;
    for (let i = 0; i < n; i++) {
      const acc = a * Math.sin(this.ph) - D * this.w + G + K * this.u;
      this.w += acc * h; this.ph += this.w * h;
      if (Math.abs(this.ph) > STOP) { this.ph = Math.sign(this.ph) * STOP; this.w = 0; hit = true; }
    }
    if (hit && !this.atStop) { ctx.audio.play('bump', { vol: 0.9 }); ctx.cam.shake(0.35, 0.3); }
    this.atStop = hit;
    this.meter.set(0.5 + this.ph / 2);

    // Gäste rutschen, werden gerettet oder segeln davon
    const aph = Math.abs(this.ph);
    if (aph > SLIP) this.over += dt; else this.over = 0;
    if (this.over > SLIP_T) { this.over = 0; this._slip(this.ph > 0 ? -1 : 1); }
    for (let q = this.dang.length - 1; q >= 0; q--) {
      const d = this.dang[q];
      d.t += dt;
      if (aph < SAVE) { this.dang.splice(q, 1); this._save(d.i); }
      else if (d.t > SAVE_T) { this.dang.splice(q, 1); this._lose(d.i); }
    }

    // Stimmung
    s.state.lean = -this.u;
    s.state.fear = damp(s.state.fear, clamp((aph - 0.12) / 0.4) * 0.85, 5, dt);
    s.state.cheer = damp(s.state.cheer, 0.25, 2, dt);
    ctx.audio.loop('wind', true, { vol: 0.25 + 0.9 * this.gEnv, pitch: 0.9 + 0.3 * this.gEnv });
    this.score = Math.max(5, 100 - 7 * this.lost);
    this.live(this.timeFrac);
  }

  _slip(side) {
    const s = this.sleigh, cr = s.crowd;
    const cand = [];
    for (let i = 0; i < 16; i++) { const f = cr.f[i]; if (s.seats[i].side === side && f.visible && !f.free) cand.push(i); }
    if (!cand.length) return;
    const i = cand[Math.floor(Math.random() * cand.length)];
    const f = cr.f[i];
    f.free = true; f.tiltX = 0; f.tiltZ = 0; f.shake = 1;
    cr.pose(i, 'dangle');
    this.dang.push({ i, t: 0 });
    this.meter.flash('no');
    this.ctx.audio.play('scream', { vol: 0.8, pitch: 0.9 + Math.random() * 0.3 });
    this.ctx.ui.popup('Hilfe!', cr.worldPos(i, _a), 'bad');
  }

  _save(i) {
    const cr = this.sleigh.crowd, f = cr.f[i];
    f.free = false; f.shake = 0;
    cr.pose(i, 'cheer');
    this.saved++;
    this.ctx.audio.play('cheer', { vol: 0.6 });
    this.ctx.audio.play('good', { vol: 0.7 });
    this.ctx.ui.popup('Gerettet!', cr.worldPos(i, _a), 'good');
    this.meter.flash('ok');
  }

  _lose(i) {
    const { ctx } = this;
    const s = this.sleigh, cr = s.crowd, f = cr.f[i];
    // Griffpunkt am Bügel: 0,42 m nach außen, 0,22 m über dem Sitz
    const side = s.seats[i].side;
    const out = _b.copy(this.left).multiplyScalar(side);
    const hand = s.seatWorld(i, _a).addScaledVector(out, 0.42).add(_c.set(0, 0.22, 0));
    cr.hide(i);
    this.lost++;
    ctx.ui.hud.objective(`Fahrgäste ${16 - this.lost}/16`);
    ctx.ui.popup('Schirm auf!', hand, 'bad');
    ctx.audio.play('pop', { vol: 0.9 });
    ctx.audio.play('aww', { vol: 0.7 });
    const j = this.flyers.findIndex((q) => !q.on);
    if (j < 0) return;
    const fl = this.flyers[j];
    fl.on = true; fl.t = 0;
    fl.pos.copy(hand).y -= 2.05;
    fl.vel.copy(out).multiplyScalar(3.2).addScaledVector(this.fwd, -0.8).add(_c.set(0, 2.4, 0));
    fl.yaw = Math.atan2(-this.fwd.x, -this.fwd.z) + (Math.random() - 0.5) * 0.8;
    fl.out = out.clone();
    const fc = this.fly, ff = fc.f[j];
    fc.setColors(j, { jacket: f.jacket, hat: f.hat, skin: f.skin, hair: f.hair, pants: f.pants });
    fc.setHat(j, f.hatOn);
    fc.show(j);
    fc.place(j, fl.pos.x, fl.pos.y, fl.pos.z, fl.yaw).pose(j, 'dangle');
    ff.shake = 0.4;
    fl.g.visible = true;
    fl.g.scale.setScalar(0.01);
  }

  _flyers(dt, time) {
    for (let j = 0; j < this.flyers.length; j++) {
      const fl = this.flyers[j];
      if (!fl.on) continue;
      fl.t += dt;
      const v = fl.vel;
      v.y = damp(v.y, -0.75, 0.9, dt);
      v.x = damp(v.x, fl.out.x * 2.2 - this.fwd.x * 1.2, 0.6, dt);
      v.z = damp(v.z, fl.out.z * 2.2 - this.fwd.z * 1.2, 0.6, dt);
      fl.pos.addScaledVector(v, dt);
      fl.yaw += dt * 0.5;
      const sw = Math.sin(time * 2.3 + j * 1.7);
      this.fly.place(j, fl.pos.x + sw * 0.15, fl.pos.y, fl.pos.z, fl.yaw);
      fl.g.position.set(fl.pos.x + sw * 0.15, fl.pos.y + 2.05, fl.pos.z);
      fl.g.rotation.set(0.12 * Math.cos(time * 1.9 + j), fl.yaw, 0.2 * sw);
      fl.g.scale.setScalar(Math.min(1, 0.01 + fl.t * 5));
      if (fl.t > 8) { fl.on = false; fl.g.visible = false; this.fly.hide(j); }
    }
    this.fly.update(dt, time);
  }

  timeUp() {
    const n = this.lost;
    let comment = n === 0 ? 'Alle 16 an Bord – nicht mal eine Mütze ist weg.'
      : n <= 2 ? `Fast alle an Bord. ${n === 1 ? 'Ein Gast landet' : 'Zwei Gäste landen'} am Schirm in Deutz.`
        : n <= 5 ? `${n} Gäste segeln jetzt am Schirm über den Rhein.`
          : `Der Rhein-Schirmflug ist eröffnet: ${n} Gäste unterwegs.`;
    if (this.saved >= 2) comment += ` ${this.saved} Rettungen in letzter Sekunde.`;
    this.finish(Math.max(5, 100 - 7 * n), { comment, lost: n, saved: this.saved });
  }

  // ── jede Frame ──
  frame(dt, time) {
    const { ctx } = this;
    if (this.phase === 'intro' && this.introT >= 0) {
      this.introT += dt;
      const t = this.introT;
      this.ph = 0.12 * Math.sin(t * 2.4) * Math.exp(-t * 0.6); // erste kleine Probe-Böe
    }
    if (this.phase === 'outro' || this.phase === 'done') {
      // aufrichten; wer noch hängt, klettert zurück
      this.ph = damp(this.ph, 0, 3, dt);
      this.u = damp(this.u, 0, 4, dt);
      this.sleigh.state.lean = -this.u;
      for (const d of this.dang) this._save(d.i);
      this.dang.length = 0;
    }
    if (this.arrow) {
      const on = this.phase === 'play' && this.warn ? 0.55 + 0.45 * Math.sin(time * 14) : 0;
      this.arrow.style.opacity = on.toFixed(2);
    }
    this._pose(time);
    this._flyers(dt, time);
  }

  _pose(time) {
    const s = this.sleigh;
    s.group.position.copy(this.H);
    s.group.position.y += 0.35 * Math.sin(time * 1.1);
    s.group.rotation.set(0.02 * Math.sin(time * 0.8), this.yaw, this.ph, 'YXZ');
  }

  autoplay(dt) {
    // Regler mit Verzögerung, Trägheit und Zittern – ordentlich, aber nicht perfekt
    this.auto = true;
    this.aHist.push(this.ph, this.w);
    const lag = Math.round(0.15 / Math.max(dt, 1 / 120)) * 2;
    while (this.aHist.length > lag + 2) this.aHist.splice(0, 2);
    const p0 = this.aHist[0], w0 = this.aHist[1];
    let cmd = -(3.5 * p0 + 1.1 * w0) + (Math.random() - 0.5) * 0.4 - (this.warn || 0) * 0.25;
    cmd = clamp(cmd, -1, 1);
    this.aU += (cmd - this.aU) * (1 - Math.exp(-dt / 0.18));
  }

  outro(score) {
    const { ctx } = this;
    const s = this.sleigh;
    s.state.cheer = 1; s.state.fear = 0;
    ctx.world.sky.setSnow(1, BASE_WIND);
    ctx.audio.loop('wind', true, { vol: 0.2 });
    if (this.lost === 0) {
      ctx.fx.confetti(_a.copy(s.group.position).add(_b.set(0, 4.5, 0)), 70);
      ctx.audio.play('cheer');
      ctx.ui.popup('16/16!', s.group.position, 'bonus');
    }
    const p = _a.copy(this.H).addScaledVector(this.fwd, -20).addScaledVector(this.left, -9).add(_b.set(0, 9, 0)).clone();
    ctx.cam.move({ pos: p, target: _c.copy(this.H).add(_b.set(0, 2, 0)).clone(), dur: 2.2, ease: ease.inOutSine });
    return 2.6;
  }

  cleanup() {
    this.ctx.audio.loop('wind', false);
    this.ctx.world.sky.setSnow(1, BASE_WIND);
  }
}
