// Runde 1 – Abflug am Kran.
// Mechanik: Schaukel anschubsen. Der Schlitten hängt als Pendel am Autokran. Gedrückt halten, solange er nach vorn
// schwingt (pumpt Schwung hinein), loslassen, wenn er zurückschwingt (sonst bremst man). Bei vollem Ausschlag klinkt der
// Haken beim nächsten Vorwärtsschwung aus und der Schlitten schießt Richtung Dom davon.
// Pendel: θ'' = −ω² sin θ − c θ' + A cos θ (nur beim Halten). θ > 0 = nach vorn (Abflugrichtung) ausgeschwungen.
import * as THREE from 'three';
import { Round } from '../round.js';
import { META } from './meta.js';
import { clamp, lerp, damp, ease } from '../../core/util.js';

const W = 3, C = 0.1, PUMP = 1.6; // Eigenfrequenz, Dämpfung, Schubkraft beim Halten
const TH0 = 0.15;  // kleiner Anfangsausschlag
const FULL = 0.8;  // voller Schwung (Ausschlag in rad)
const T100 = 5.8;  // bis hierhin voller Schwung = 100 Punkte
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _u = new THREE.Vector3();

export default class KranAbflug extends Round {
  static meta = META[1];

  async build() {
    const { ctx } = this;
    const m = (this.market = this.useMarket('mediapark'));
    const A = m.anchors;
    this.d = A.launchDir.clone().setY(0).normalize();
    this.yaw = Math.atan2(this.d.x, this.d.z);
    // Kameraseite: rechts vom Schlitten (Süden), 35° nach hinten gedreht – so steht der Ausleger nicht hinter dem Schlitten
    // und der Schlitten fliegt beim Abflug schräg vom Betrachter weg
    const side = new THREE.Vector3(-this.d.z, 0, this.d.x), ca = 35 * Math.PI / 180;
    this.perp = side.multiplyScalar(Math.cos(ca)).addScaledVector(this.d, -Math.sin(ca)).normalize();

    // Kran
    const crane = (this.crane = ctx.world.createCrane());
    crane.group.position.set(A.crane.x, 0, A.crane.z);
    crane.group.rotation.y = A.crane.yaw || 0;
    this.group.add(crane.group);
    crane.group.updateMatrixWorld(true);
    this.pivot = crane.tip.getWorldPosition(new THREE.Vector3());
    this.pivot.y -= 0.55; // dort läuft das Seil von der Rolle ab
    this.ringY = this.sleigh.dims.ringY;
    this.R = Math.max(8, this.pivot.y - A.hook.y);   // Seil: Spitze → Greifpunkt
    this.Ls = this.R + this.ringY;                    // Pendellänge bis zum Schlittenursprung
    this.L0 = this.pivot.y - (A.ground.y + 0.25 - this.sleigh.dims.bottom); // Schlitten steht auf dem Startplatz
    this.center = new THREE.Vector3(this.pivot.x, this.pivot.y - this.Ls, this.pivot.z);

    // Zustand
    this.th = 0; this.w = 0; this.L = this.L0;
    this.amp = 0; this.maxAmp = 0;
    this.full = false; this.tFull = 0; this.passedTop = false;
    this.released = false; this.helping = false; this.started = false;
    this.vel = new THREE.Vector3(); this.flyT = 0;
    this.hk = { th: 0, w: 0 }; // leerer Haken nach dem Ausklinken
    this.hold = false; this.autoHold = false;
    this.fwd = { t: 0, h: 0 }; this.back = { t: 0, h: 0 }; this.pumps = 0; this.jetzt = 0; this.early = 0;
    this.dangler = -1; this.introT = -1;
    this.fullScore = 0;

    // Schlitten auf den Startplatz
    const s = this.sleigh;
    Object.assign(s.state, { gallop: 0, cheer: 0.25, fear: 0, speed: 0, lean: 0, lights: 1 });
    this._pose();

    // Kamera weit
    this.camWide = A.camWide.clone();
    ctx.cam.snap(this.camWide, _a.copy(this.center).setY(6), 50);
  }

  // ── Kamera ──
  _playCam(outPos, outTarget) {
    const portrait = this.ctx.engine.size && this.ctx.engine.size.portrait;
    const D = portrait ? 52 : 50;
    outPos.copy(this.center).addScaledVector(this.perp, D).addScaledVector(this.d, 3).add(_u.set(0, -2.5, 0));
    outTarget.copy(this.center).lerp(this.sleigh.group.position, portrait ? 0.62 : 0.35).add(_u.set(0, 2.5, 0));
    return outPos;
  }

  intro() {
    const { ctx } = this;
    this.introT = 0;
    this.tweens.wait(0.75, () => {
      const p = new THREE.Vector3(), t = new THREE.Vector3();
      this.th = TH0; this.L = this.Ls; this._pose(); // Zielbild ausrechnen
      this._playCam(p, t);
      this.th = 0; this.L = this.L0; this._pose();
      ctx.cam.move({ pos: p, target: t, fov: 50, dur: 1.9, ease: ease.inOutCubic });
    });
    return 2.6;
  }

  _introFrame(dt) {
    const { ctx } = this;
    const s = this.sleigh;
    const t0 = this.introT;
    this.introT += dt;
    const t = this.introT;
    const JERK = 0.35, RISE = 1.75;
    if (t0 < JERK && t >= JERK) {
      // Ruck nach oben: Fahrgäste erschrecken, eine Mütze fliegt
      ctx.audio.play('creak', { vol: 1.2 });
      ctx.audio.play('scream', { vol: 0.5, pitch: 1.15 });
      ctx.audio.loop('winch', true, { vol: 0.9 });
      ctx.cam.shake(0.5, 0.35);
      s.state.fear = 1;
      const right = s.seats.map((q, i) => (q.side < 0 ? i : -1)).filter((i) => i >= 0);
      s.crowd.popHat(right[3] ?? 3);
    }
    if (t0 < JERK + RISE && t >= JERK + RISE) {
      ctx.audio.loop('winch', false);
      ctx.audio.play('thud', { vol: 0.8 });
      ctx.cam.shake(0.3, 0.3);
    }
    if (t >= JERK) {
      const k = clamp((t - JERK) / RISE);
      // erst ein harter Ruck, dann zügig hinauf, am Ende ein kleines Nachfedern
      const jerk = Math.min(1, (t - JERK) / 0.12) * 0.06;
      const up = ease.outBack ? ease.outBack(k) : ease.outCubic(k);
      this.L = lerp(this.L0, this.Ls, clamp(jerk + up * (1 - 0.06), 0, 1.05));
      this.th = TH0 * ease.inOutSine(k) + 0.04 * Math.sin(t * 7) * (1 - k);
    }
    s.state.fear = damp(s.state.fear, 0.15, 1.6, dt);
    s.state.cheer = damp(s.state.cheer, 0.3, 2, dt);
  }

  start() {
    const { ctx } = this;
    this.started = true;
    this.tweens.clear();
    ctx.audio.loop('winch', false);
    this.th = TH0; this.w = 0; this.L = this.Ls;
    this.sleigh.state.fear = 0.1;
    this._pose();
    const p = new THREE.Vector3(), t = new THREE.Vector3();
    this._playCam(p, t);
    ctx.cam.snap(p, t, 50);
    this.meter = ctx.ui.meter({ pos: 'left', label: 'Schwung', zone: [0.94, 1] });
    ctx.ui.hint(this._hintText());
    this.tweens.wait(4.5, () => { if (!this.full) ctx.ui.hint(null); });
    ctx.audio.loop('wind', true, { vol: 0.15 });
  }

  /** Hinweis passend zum Gerät: Finger oder Maus/Tastatur (META.hintPc, sobald vorhanden). */
  _hintText() { return (this.ctx.input.device === 'pc' && this.meta.hintPc) || this.meta.hint; }

  /** Gedrückt halten: Finger, Maustaste, Leertaste oder Enter. */
  _holding() {
    const inp = this.ctx.input, k = inp.keys;
    return inp.holding || !!(k && (k.has('Space') || k.has('Enter')));
  }

  // ── Physik ──
  _step(dt, hold, A) {
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) {
      const acc = -W * W * Math.sin(this.th) - C * this.w + (hold ? A * Math.cos(this.th) : 0);
      this.w += acc * h;
      this.th += this.w * h;
    }
    const E = 0.5 * this.w * this.w + W * W * (1 - Math.cos(this.th));
    this.amp = Math.acos(clamp(1 - E / (W * W), -1, 1));
    this.maxAmp = Math.max(this.maxAmp, this.amp);
  }

  update(dt) {
    const { ctx } = this;
    const hold = (this.hold = !this.full && (this._holding() || this.autoHold));
    const wPrev = this.w;
    this._step(dt, hold, PUMP);
    const k = clamp(this.amp / FULL);
    this.meter.set(k);

    // Halbschwünge auswerten: Rückmeldung für gutes und falsches Halten
    if (!this.full) {
      if (wPrev <= 0 && this.w > 0) { // Vorwärtsschwung beginnt
        if (this.back.t > 0.25 && this.back.h / this.back.t > 0.55) {
          this.meter.flash('no');
          if (this.early < 2) { this.early++; ctx.ui.cue('Zu früh!', 'bad', 650); }
        }
        this.fwd.t = 0; this.fwd.h = 0;
        if (this.jetzt < 2 && this.pumps < 2) { this.jetzt++; ctx.ui.cue('JETZT!', 'gold', 520); }
      } else if (wPrev > 0 && this.w <= 0) { // Umkehr vorn
        if (this.fwd.t > 0.25 && this.fwd.h / this.fwd.t > 0.5) {
          this.pumps++;
          this.meter.flash('ok');
          ctx.audio.play('whoosh', { vol: 0.4 + 0.5 * k, pitch: 0.8 + 0.4 * k });
        }
        this.back.t = 0; this.back.h = 0;
      }
      const half = this.w > 0 ? this.fwd : this.back;
      half.t += dt; if (hold) half.h += dt;
    }

    // Stimmung: Jubel und Angst wachsen mit dem Ausschlag
    const s = this.sleigh;
    s.state.gallop = damp(s.state.gallop, hold && this.w > 0 ? 1 : 0.08, 6, dt);
    s.state.cheer = damp(s.state.cheer, 0.2 + 0.8 * k, 3, dt);
    s.state.fear = damp(s.state.fear, clamp((k - 0.4) / 0.6) * 0.45, 3, dt);
    ctx.audio.loop('wind', true, { vol: 0.12 + Math.min(0.9, Math.abs(this.w) * 0.35), pitch: 0.8 + Math.abs(this.w) * 0.15 });
    if (k > 0.72 && this.dangler < 0) this._dangle();

    if (!this.full && this.amp >= FULL) {
      this.full = true;
      this.tFull = this.t;
      this.fullScore = this.t <= T100 ? 100 : Math.round(100 - ((this.t - T100) / (this.meta.maxTime - T100)) * 45);
      this.score = this.fullScore;
      this.meter.set(1);
      this.meter.flash('ok');
      ctx.ui.hint(null);
      ctx.ui.cue('VOLLER SCHWUNG!', 'good', 1100);
      ctx.audio.play('perfect');
      this.passedTop = this.w <= 0;
    }
    if (!this.full) this.score = Math.round(45 * Math.pow(clamp(this.maxAmp / FULL), 1.5));
    this.live(this.full ? 1 : k);
  }

  /** Ein Fahrgast auf der rechten (Kamera-)Seite rutscht vom Sitz und hängt am Bügel. */
  _dangle() {
    const s = this.sleigh;
    const right = s.seats.map((q, i) => (q.side < 0 ? i : -1)).filter((i) => i >= 0 && s.crowd.f[i].visible);
    const i = right[Math.min(right.length - 1, 4)];
    if (i == null) { this.dangler = 99; return; }
    this.dangler = i;
    const f = s.crowd.f[i];
    f.free = true; f.tiltX = 0; f.tiltZ = 0; f.shake = 1;
    s.crowd.pose(i, 'dangle');
    this.ctx.audio.play('scream', { vol: 0.8 });
    this.ctx.ui.popup('Festhalten!', s.crowd.worldPos(i, _a), 'bad');
  }

  /** Haken klinkt aus: Schlitten fliegt tangential los, die Rentiere übernehmen. */
  _release() {
    const { ctx } = this;
    this.released = true;
    this.hk.th = this.th; this.hk.w = this.w;
    const v = this.Ls * this.w;
    this.vel.set(Math.cos(this.th) * this.d.x, Math.sin(this.th), Math.cos(this.th) * this.d.z).multiplyScalar(v * 0.7);
    this.flyT = 0;
    const s = this.sleigh;
    Object.assign(s.state, { gallop: 1, boost: 1, cheer: 1, fear: 0 });
    s.jingle(-1);
    ctx.audio.play('launch');
    ctx.audio.play('jingle', { vol: 0.8 });
    ctx.audio.play('cheer', { vol: 0.9 });
    ctx.audio.loop('gallop', true, { vol: 0.6 });
    ctx.audio.loop('wind', false);
    ctx.cam.punch(8);
    ctx.cam.shake(0.4, 0.4);
    ctx.fx.stars(_a.copy(s.group.position).add(_b.set(0, this.ringY, 0)), 18);
    const mc = this.market && this.market.crowd;
    if (mc) for (let i = 0; i < mc.count; i++) if (!mc.f[i].free) mc.pose(i, 'cheer');
    if (!this.finished) this._finishFull();
  }

  _finishFull() {
    const sc = this.fullScore;
    const comment = sc >= 100 ? 'Abflug wie aus dem Bilderbuch – der Kranführer applaudiert.'
      : sc >= 80 ? 'Sauber geschaukelt, ab in die Nacht!'
        : 'Etwas spät, aber der Schlitten fliegt.';
    this.finish(sc, { comment, time: Math.round(this.tFull * 10) / 10 });
  }

  timeUp() {
    if (this.full) { this._finishFull(); return; }
    // nicht geschafft: Teilpunkte, und der Kranführer hilft nach
    const sc = Math.round(45 * Math.pow(clamp(this.maxAmp / FULL), 1.5));
    this.helping = true;
    this.finish(sc, { comment: this.maxAmp > 0.55 ? 'Knapp! Der Kranführer gibt noch einen Schubs.' : 'Der Kranführer musste kräftig nachhelfen.' });
  }

  // ── jede Frame ──
  frame(dt, time) {
    const { ctx } = this;
    if (this.phase === 'intro' && this.introT >= 0) this._introFrame(dt);

    // außerhalb der Spielzeit läuft das Pendel weiter (Kranführer hilft, Ausklinken nach Zeitende)
    if (this.started && !this.released && this.phase !== 'play') {
      const help = this.helping && !this.full;
      this._step(dt, help && this.w > 0, help ? 4.2 : 0);
      if (help && this.amp >= FULL) { this.full = true; this.passedTop = this.w <= 0; }
    }
    // Ausklinken beim nächsten Vorwärtsschwung nach vollem Schwung
    if (this.full && !this.released) {
      if (this.w <= 0) this.passedTop = true;
      if (this.passedTop && this.w > 0 && this.th >= 0.25) this._release();
    }

    if (!this.released) this._pose();
    else this._fly(dt);
    this.crane.update(dt, time);

    // Kamera während des Spiels: seitlich, folgt dem Schlitten ein Stück
    if (this.started && !ctx.cam.busy) {
      if (!this.released) {
        const p = _a, t = _b;
        this._playCam(p, t);
        ctx.cam.follow(p, t, dt, 3);
      } else {
        // Kamera bleibt stehen und schaut dem Schlitten nach
        const sp = this.sleigh.group.position;
        _a.copy(ctx.cam.pos).lerp(_b.copy(sp).addScaledVector(this.perp, 60).add(_u.set(0, 4, 0)), 0.15);
        ctx.cam.follow(_a, sp, dt, 2.2);
      }
    }
  }

  _pose() {
    const s = this.sleigh;
    const th = this.th;
    _u.set(Math.sin(th) * this.d.x, -Math.cos(th), Math.sin(th) * this.d.z);
    s.group.position.copy(this.pivot).addScaledVector(_u, this.L);
    s.group.rotation.set(-th, this.yaw, 0, 'YXZ');
    this.crane.setHook(_a.copy(this.pivot).addScaledVector(_u, this.L - this.ringY));
  }

  _fly(dt) {
    const s = this.sleigh;
    this.flyT += dt;
    // die Rentiere übernehmen: Richtung Dom und steigen
    const tx = this.d.x * 40, ty = 10, tz = this.d.z * 40;
    const k = 1 - Math.exp(-1.4 * dt);
    this.vel.x += (tx - this.vel.x) * k; this.vel.y += (ty - this.vel.y) * k; this.vel.z += (tz - this.vel.z) * k;
    s.group.position.addScaledVector(this.vel, dt);
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const pitch = Math.atan2(this.vel.y, Math.max(1, hs));
    s.group.rotation.set(-pitch, this.yaw, 0, 'YXZ');
    s.state.speed = this.vel.length();
    s.state.boost = Math.max(0, 1 - this.flyT / 1.4);
    // leerer Haken pendelt aus
    const h = this.hk, Wh = W * Math.sqrt(this.Ls / this.R);
    const n = Math.max(1, Math.ceil(dt / 0.008)), st = dt / n;
    for (let i = 0; i < n; i++) { h.w += (-Wh * Wh * Math.sin(h.th) - 0.25 * h.w) * st; h.th += h.w * st; }
    _u.set(Math.sin(h.th) * this.d.x, -Math.cos(h.th), Math.sin(h.th) * this.d.z);
    this.crane.setHook(_a.copy(this.pivot).addScaledVector(_u, this.R));
  }

  autoplay() {
    // hält, sobald der Schlitten nach vorn schwingt – mit menschlicher Verzögerung und lässt zu früh wieder los
    const sg = this.w > 0 ? 1 : -1;
    if (sg !== this._aSg) {
      this._aSg = sg;
      if (sg > 0) { this._aOn = this.t + 0.24 + Math.random() * 0.1; this._aOff = this._aOn + 0.4 + Math.random() * 0.12; }
    }
    this.autoHold = this._aOn != null && this.t >= this._aOn && this.t < this._aOff;
  }

  outro(score) {
    const { ctx } = this;
    ctx.ui.hint(null);
    if (this.helping) {
      ctx.ui.cue('Kranführer hilft nach!', 'info', 1200);
      ctx.audio.play('creak', { vol: 1.2 });
      ctx.cam.shake(0.5, 0.5);
      return 4.6;
    }
    if (score >= 100) ctx.ui.popup('Bilderbuchstart!', this.sleigh.group.position, 'bonus');
    return this.released ? 2.4 : 3.4;
  }

  cleanup() {
    const a = this.ctx.audio;
    for (const n of ['winch', 'wind', 'gallop']) a.loop(n, false);
  }
}
