// Runde 10 – Zielsprint zum Kran: durchs Hahnentor und zurück an den Haken am MediaPark. Das Schlussbild des ganzen Spiels.
// Steuerung: jedes Tippen (oder Leertaste) ist ein Galoppsprung. Das Tempo steigt mit der Tippfrequenz und fällt sonst ab.
// Gleichmäßiger Takt zählt mehr als hektisches Hämmern; gehaltene Tasten (Wiederholung) zählen nicht.
// Der Boost-Knopf zündet alle vorhandenen Ladungen nacheinander.
// Punkte aus der Zeit bis zur Ziellinie: bis 15 s = 100, danach linear bis 30 bei Zeitablauf (24 s).
// Wer nicht ankommt, bekommt Teilpunkte nach Strecke (höchstens 30) und wird im Abgang trotzdem vom Haken eingefangen.
// Bots kommen zu der Zeit an, die ihre Punkte über dieselbe Kennlinie ergeben.
import * as THREE from 'three';
import { Round } from '../round.js';
import { META } from './meta.js';
import { MAP } from '../../world/map.js';
import { Flight, orient, hintText, boostOnce } from '../flight.js';
import { PAL } from '../../core/build.js';
import { clamp, lerp, smoothstep, RNG } from '../../core/util.js';

const S0 = 917; // Start (hinter dem Ring, vor dem Hahnentor)
const T_FULL = 15, T_OUT = 24, P_OUT = 30;
const V_MIN = 14, V_MAX = 100, J = 9, LAMBDA = 0.75, MIN_GAP = 0.07;

/** Kennlinie: Zeit bis zur Ziellinie → Punkte. */
const pointsFor = (T) => (T <= T_FULL ? 100 : Math.max(P_OUT, 100 - ((T - T_FULL) * (100 - P_OUT)) / (T_OUT - T_FULL)));
/** Umkehrung: Punkte → Ankunftszeit (unter 30 Punkten nach dem Zeitablauf). */
const timeFor = (p) => (p >= P_OUT ? T_FULL + ((100 - p) * (T_OUT - T_FULL)) / (100 - P_OUT) : T_OUT + (P_OUT - p) * 0.3);

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler();

export default class Zielsprint extends Round {
  static meta = META[10];

  constructor(ctx) {
    super(ctx);
    // eigene Stammdaten (Zeit, Hinweise für Finger und PC), bis meta.js sie übernimmt; rounds/index.js setzt static meta zurück
    this.meta = { ...this.meta, hintPc: 'Abwechselnd A und D hämmern oder klicken · Leertaste = Booster' };
  }

  async build() {
    const { ctx } = this;
    const W = ctx.world;
    W.city.focus();
    this.market = this.useMarket('mediapark');
    const fl = (this.fl = new Flight(this, MAP.routes.r10, {
      mode: 'rail', speed: V_MIN, vMin: 0, s0: S0,
      // am Hahnentor kennt city.heightAt die Torflügel – dort gilt der Boden, damit die Kamera unter dem Gewölbe bleibt
      ground: (x, z) => (Math.hypot(x - MAP.landmarks.hahnentor.x, z - MAP.landmarks.hahnentor.z) < 32 ? 0 : (W.city.heightAt(x, z) || 0)),
      cam: { back: 19, up: 7.5, ahead: 40, lookUp: 3.8, backP: 28, upP: 16, aheadP: 52, lookUpP: 1, lambda: 8, fov: 50, fovSpeed: 0, hook: (cp, ct, f) => this._camHook(cp, ct, f) },
    }));
    const L = fl.track.length;
    this.finishS = L - 70;
    fl.sEnd = this.finishS;
    fl.progressFn = (f) => clamp((f.s - S0) / (this.finishS - S0));
    fl.enableHats(this.group);

    // ── Hahnentor: Durchflug knapp unter dem Gewölbe, die Kranöse schleift Funken ──
    const H = MAP.landmarks.hahnentor;
    this.gateS = fl.track.closest(H.x, H.z, 1000, 1400).s;
    const d = fl.dims;
    this.gateY = H.openH - (d.ringY ?? 6.2) - 0.75; // Ursprung so hoch, dass die Öse fast oben anstößt
    this._gateDone = false; this._gateCue = false;

    // ── Kran am MediaPark, Haken in Ruhe ──
    const an = this.market.anchors || {};
    const cA = an.crane || MAP.markets.mediapark.crane;
    try {
      this.crane = W.createCrane();
      this.crane.group.position.set(cA.x, 0, cA.z);
      this.crane.group.rotation.y = cA.yaw || 0;
      this.group.add(this.crane.group);
      this.group.updateMatrixWorld(true);
      this.tip = this.crane.tip.getWorldPosition(new THREE.Vector3());
    } catch (err) { console.error(err); this.crane = null; this.tip = new THREE.Vector3(cA.x, 58, cA.z + 22); }
    const hy = (an.hook ? an.hook.y : MAP.markets.mediapark.hook.y);
    this.hookRest = new THREE.Vector3(this.tip.x, Math.min(hy, this.tip.y - 8), this.tip.z);
    this.rope = this.tip.y - this.hookRest.y;
    this.hookPos = this.hookRest.clone();
    if (this.crane) this.crane.setHook(this.hookPos);
    this.camWide = an.camWide ? an.camWide.clone() : new THREE.Vector3(this.hookRest.x + 46, 14, this.hookRest.z + 40);

    // ── Mitflieger: Rennen mit derselben Kennlinie; nach dem Ziel kreisen sie um den Kran ──
    const others = fl.addOthers({ mode: 'race', finishS: this.finishS, arrival: (sc) => timeFor(sc), adjust: (e, f, t) => this._adjustBot(e, f, t) });
    others.s0 = S0;

    // ── Tempo-Zustand ──
    this.mv = V_MIN; // Galopp-Tempo aus dem Tippen
    this.gaps = new Float32Array(6); this.nGap = 0; this.iGap = 0;
    this.lastTap = -1; this.rhythm = 0.85; this.taps = 0;
    this._chain = false;
    this._praise = 0;

    // ── Ausgangslage: Blick vom Kran über die Stadt (das Ziel), dann hinüber zum Start ──
    fl.frame(0, 0);
    _a.copy(this.hookRest).add(_b.set(70, 40, 80));
    ctx.cam.snap(_a, _c.copy(this.hookRest).add(_b.set(-10, -6, 0)), 52);
    this._auto = { rng: new RNG(1010), next: 0.2 };
  }

  _adjustBot(e, fl, t) {
    // Hahnentor: alle mitten durch die Öffnung
    const w = 1 - smoothstep(25, 90, Math.abs(e.s - this.gateS));
    if (w > 0) {
      e.tox = lerp(e.tox, clamp(e.tox, -5, 5), w);
      e.toy = lerp(e.toy, this.gateY - fl.track.y(e.s), w);
    }
    // nach der Ziellinie über dem Kran kreisen, statt weiterzufliegen
    const end = fl.track.length - 35;
    if (e.s > end) {
      const k = e.s - end;
      e.s = end - 12 + Math.sin(t * 0.7 + e.p1) * 14;
      e.tox = e.laneX * 1.8 + Math.sin(t * 0.9 + e.p2) * 6;
      e.toy = 14 + e.laneY * 0.6 + Math.min(k, 20) * 0.2;
    }
  }

  /** Kamera: am Hahnentor unter dem Gewölbe bleiben; Bildwinkel wächst mit dem Tempo. */
  _camHook(cp, ct, fl) {
    const H = MAP.landmarks.hahnentor;
    const d = Math.max(Math.abs(fl.camS - this.gateS) - 9, 0);
    const w = 1 - clamp(d / 30);
    if (w > 0) {
      const ceil = H.openH - 2.2;
      if (cp.y > ceil) cp.y = lerp(cp.y, ceil, w);
      ct.y = lerp(ct.y, fl.pos.y + 3, w * 0.6);
    }
  }

  intro() {
    const { ctx } = this;
    this.fl.chasePose(_a, _b);
    ctx.cam.move({ pos: _a.clone(), target: _b.clone(), fov: this.fl.cam.fov, dur: 2.6 });
    return 2.7;
  }

  start() {
    const { ctx } = this;
    const fl = this.fl;
    fl.go(V_MIN + 8);
    this.mv = V_MIN + 8;
    fl.snow(1, 10);
    ctx.ui.boost.show(true);
    ctx.ui.hint(hintText(this) === this.meta.hint ? 'Tippen, tippen, tippen! Im Takt geht es am schnellsten.' : hintText(this));
    this._hintT = 4;
    try { this.meter = ctx.ui.meter({ pos: 'left', label: 'Galopp' }); } catch { this.meter = null; }
  }

  // ── Eingabe: jeder Druck mit Finger oder Maus und jeder Anschlag von A/D (oder Pfeil links/rechts) ist ein Sprung.
  //    Die Leertaste ist der Booster und zählt nicht als Sprung. ──
  onDown(p) { if (!p || !p.key) this._tap(performance.now() / 1000); }

  onKey(code, down) {
    if (!down) return;
    if (code === 'KeyA' || code === 'KeyD' || code === 'ArrowLeft' || code === 'ArrowRight') this._tap(performance.now() / 1000);
    else if (code === 'Space') this.onBoost();
  }

  onBoost() {
    if (!this.fl.running || this.finished || this._chain || !boostOnce(this)) return;
    if (this.ctx.boost.use()) {
      this._chain = true;
      this.fl.boost(1.2, 30);
      this.ctx.ui.popup('BOOST!', this.fl.center, 'bonus');
    }
  }

  _tap(now) {
    if (this.phase !== 'play' || this.finished) return;
    const gap = this.lastTap < 0 ? 0.3 : now - this.lastTap;
    if (gap < MIN_GAP) return; // Prellen oder Dauerfeuer
    this.lastTap = now;
    this.taps++;
    if (gap < 0.8) {
      this.gaps[this.iGap] = gap; this.iGap = (this.iGap + 1) % this.gaps.length; this.nGap = Math.min(this.nGap + 1, this.gaps.length);
    } else this.nGap = 0; // Pause: Takt beginnt neu
    // Takt: Streuung der letzten Abstände (gleichmäßig = 1, wild = 0,55)
    if (this.nGap >= 3) {
      let m = 0;
      for (let i = 0; i < this.nGap; i++) m += this.gaps[i];
      m /= this.nGap;
      let v = 0;
      for (let i = 0; i < this.nGap; i++) v += (this.gaps[i] - m) ** 2;
      const cv = Math.sqrt(v / this.nGap) / Math.max(m, 1e-3);
      this.rhythm = clamp(1 - cv * 1.2, 0.55, 1);
    }
    this.mv = Math.min(V_MAX, this.mv + J * this.rhythm);
    const fl = this.fl;
    // Galoppsprung: kleiner Hüpfer, außer im Tor
    const nearGate = Math.abs(fl.s - this.gateS) < 45;
    if (!nearGate) fl.ver.v += 2.2;
    this.ctx.audio.play('tap', { vol: 0.3, pitch: 0.7 + this.rhythm * 0.5 });
  }

  update(dt) {
    const { ctx } = this;
    const fl = this.fl;
    if (this._hintT > 0) { this._hintT -= dt; if (this._hintT <= 0) ctx.ui.hint(null); }
    // Tempo klingt ohne Tippen ab
    this.mv = V_MIN + (this.mv - V_MIN) * Math.exp(-LAMBDA * dt);
    fl.vBase = this.mv;
    // Boost-Kette: alle Ladungen nacheinander
    if (this._chain && !fl.boosting) {
      if (ctx.boost.use()) { fl.boost(1.2, 30); ctx.ui.popup('BOOST!', fl.center, 'bonus'); } else this._chain = false;
    }
    // Lob für sauberen Takt
    this._praise -= dt;
    if (this._praise <= 0 && this.nGap >= 5 && this.rhythm > 0.9 && this.mv > 60) { this._praise = 3.5; ctx.ui.popup('Im Takt!', fl.center, 'bonus'); }
    // Hahnentor
    const ahead = this.gateS - (fl.s + fl.dims.front);
    if (!this._gateCue && ahead < fl.v * 1.3) { this._gateCue = true; ctx.ui.cue('DURCHS HAHNENTOR!', 'gold', 1100); }
    if (!this._gateDone && fl.s > this.gateS - 8 && fl.s < this.gateS + 10) {
      this._gateDone = true;
      ctx.audio.play('creak', { vol: 1 });
      ctx.audio.play('whoosh', { vol: 1, pitch: 0.8 });
      ctx.cam.shake(0.45, 0.4);
      ctx.ui.popup('Funken!', fl.center, 'bonus');
      fl.cheer(1.5);
    }
    // Ziellinie
    if (fl.s >= this.finishS) { this._arrive(); return; }
    const rest = Math.max(0, this.finishS - fl.s) / Math.max(fl.v, 40);
    this.score = Math.round(pointsFor(this.t + rest));
  }

  _arrive() {
    const { ctx } = this;
    const fl = this.fl;
    const over = (fl.s - this.finishS) / Math.max(fl.v, 1);
    const T = this.t - over;
    if (fl.others) fl.others.selfFinishT = T;
    const place = fl.others ? fl.others.rank() : 1;
    ctx.audio.play('bell');
    ctx.ui.cue('ZIEL!', 'gold', 1200);
    const pts = pointsFor(T);
    const tt = T.toFixed(1).replace('.', ',');
    this.finish(pts, {
      comment: T <= T_FULL ? `${tt} s! Schneller kommt kein Schlitten an den Haken.` : place === 1 ? `${tt} s und als Erster am Haken.` : `${tt} s bis zum Kran. Die Rentiere schnaufen zufrieden.`,
      time: Math.round(T * 10) / 10, taps: this.taps,
    });
  }

  timeUp() {
    const k = clamp((this.fl.s - S0) / (this.finishS - S0));
    this.finish(P_OUT * k, { comment: 'Nicht ganz bis zum Kran. Der Haken holt dich trotzdem ab.', time: null, taps: this.taps });
  }

  frame(dt, time) {
    const fl = this.fl;
    // Höhe am Tor: knapp unter das Gewölbe
    const w = 1 - smoothstep(20, 75, Math.abs(fl.s + fl.v * 0.25 - this.gateS));
    fl.ty = w > 0 ? (this.gateY - fl.track.y(fl.s)) * w : 0;
    // Bildwinkel wächst mit dem Tempo
    fl.cam.fov = 50 + clamp((fl.v - V_MIN) / (V_MAX - V_MIN)) * 20;
    fl.frame(dt, time);
    // Funken an der Kranöse im Tor
    if (this.phase === 'play' && Math.abs(fl.s - this.gateS) < 10) {
      this.sleigh.ring.getWorldPosition(_a);
      _a.y += 0.4;
      this.ctx.fx.burst(_a, { count: 5, colors: [PAL.goldBright, PAL.warmWhite, PAL.warmDeep], speed: 9, up: -2, life: 0.45, size: 0.45, gravity: -14, drag: 0.8, dir: _b.copy(fl.dir).multiplyScalar(-1), spread: 0.7 });
    }
    if (this.meter && this.phase === 'play') this.meter.set(fl.v / V_MAX);
    if (this.crane) this.crane.update?.(dt, time);
    if (this.phase === 'outro') this._outroFrame(dt, time);
  }

  // ───────────────────────────── Abgang: der Haken fängt den Schlitten ─────────────────────────────
  outro(score) {
    const { ctx } = this;
    const fl = this.fl;
    if (this.meter) { try { this.meter.remove(); } catch { /* egal */ } this.meter = null; }
    ctx.ui.boost.show(false);
    // Nicht angekommen: kurz vor die Ziellinie setzen (harter Schnitt mit Kamera)
    if (fl.s < this.finishS - 30) {
      fl.s = this.finishS - 30;
      fl.v = Math.max(fl.v, 45);
      fl.frame(0, this.fl.time);
      fl.chasePose(_a, _b);
      ctx.cam.snap(_a, _b);
    }
    fl.poseOn = false; fl.camOn = false; fl.trail = false;
    // Anflug: Hermite-Kurve von hier bis die Öse genau am Haken hängt
    const g = this.sleigh.group;
    this.sleigh.ring.getWorldPosition(_a);
    this.ringLocal = g.worldToLocal(_a.clone());
    this.p0 = g.position.clone();
    this.v0 = fl.dir.clone().multiplyScalar(Math.min(fl.v, 60));
    this.dirC = _b.copy(this.hookRest).sub(this.p0).setY(0).normalize().clone();
    this.yawC = Math.atan2(this.dirC.x, this.dirC.z);
    this.vArr = 15;
    this.p1 = this.hookRest.clone().sub(_c.copy(this.ringLocal).applyAxisAngle(_d.set(0, 1, 0), this.yawC));
    this.v1 = this.dirC.clone().multiplyScalar(this.vArr);
    this.Ta = clamp(this.p0.distanceTo(this.p1) / 40, 1.0, 2.4);
    this._out = 0; this._caught = false;
    this.camPos = this.camWide.clone();
    if (ctx.engine.size.portrait) this.camPos.sub(this.hookRest).multiplyScalar(1.45).add(this.hookRest);
    return 6;
  }

  _outroFrame(dt, time) {
    const { ctx } = this;
    const fl = this.fl, g = this.sleigh.group, st = this.sleigh.state;
    this._out += dt;
    const t = this._out;
    if (t < this.Ta) {
      // Anflug, der Haken schwingt dem Schlitten entgegen
      const u = t / this.Ta, u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      g.position.copy(this.p0).multiplyScalar(h00).addScaledVector(this.v0, h10 * this.Ta).addScaledVector(this.p1, h01).addScaledVector(this.v1, h11 * this.Ta);
      const d00 = 6 * u2 - 6 * u, d10 = 3 * u2 - 4 * u + 1, d01 = -6 * u2 + 6 * u, d11 = 3 * u2 - 2 * u;
      _a.copy(this.p0).multiplyScalar(d00).addScaledVector(this.v0, d10 * this.Ta).addScaledVector(this.p1, d01).addScaledVector(this.v1, d11 * this.Ta);
      orient(g, _a.normalize(), 0);
      st.speed = 30; st.gallop = 1;
      const th = -0.38 * Math.sin(Math.PI * u);
      this._setHook(th);
    } else {
      if (!this._caught) this._catch();
      // Pendel: gedämpfte Schwingung um die Auslegerspitze
      const tt = t - this.Ta, om = 2.2;
      const th = ((this.vArr / this.rope) / om) * Math.exp(-0.45 * tt) * Math.sin(om * tt);
      this._setHook(th);
      // Schlitten hängt starr an der Öse und kippt mit dem Seil
      _q.setFromEuler(_e.set(-th * 1.15, this.yawC, Math.sin(time * 1.3) * 0.03, 'YXZ'));
      g.quaternion.copy(_q);
      g.position.copy(this.hookPos).sub(_a.copy(this.ringLocal).applyQuaternion(_q));
      st.speed = 0; st.gallop = 0.25; st.lean = -th; st.cheer = 1; st.fear = 0;
      if (tt > 1.2 && tt - dt <= 1.2) ctx.fx.confetti(this.hookPos, 70);
      if (tt > 2.4 && tt - dt <= 2.4) { ctx.fx.stars(this.tip, 30); ctx.audio.play('jingle'); }
    }
    // Weite Kamera: Kran, Haken und Schlitten im Bild
    _b.copy(this.hookPos).lerp(g.position, 0.55);
    ctx.cam.follow(this.camPos, _b, dt, t < 0.4 ? 1.5 : 3, 52);
    ctx.cam.roll = 0;
  }

  _setHook(th) {
    this.hookPos.set(this.tip.x + Math.sin(th) * this.rope * this.dirC.x, this.tip.y - Math.cos(th) * this.rope, this.tip.z + Math.sin(th) * this.rope * this.dirC.z);
    if (this.crane) this.crane.setHook(this.hookPos);
  }

  _catch() {
    const { ctx } = this;
    this._caught = true;
    this.fl.running = false;
    this.fl.stop();
    this.fl.muted = true;
    ctx.audio.play('catch', { vol: 1 });
    ctx.audio.play('bellBig');
    ctx.audio.play('cheer');
    ctx.audio.play('hoho');
    ctx.cam.shake(0.5, 0.4);
    ctx.ui.flash('rgba(255,220,150,0.7)', 240);
    ctx.ui.cue('AM HAKEN!', 'gold', 1800);
    ctx.fx.confetti(this.hookPos, 90);
    ctx.fx.burst(this.hookPos, { count: 40, colors: [PAL.goldBright, PAL.warmWhite], speed: 12, up: 2, life: 0.8, size: 0.6, gravity: -4, drag: 1.5 });
    try { this.sleigh.jingle?.(-1); } catch { /* egal */ }
  }

  autoplay(dt) {
    const A = this._auto, fl = this.fl;
    fl.auto = true;
    A.next -= dt;
    if (A.next <= 0) {
      A.next += (1 / 5.4) * (1 + A.rng.range(-0.09, 0.09));
      this._tap(this.t);
    }
    if (fl.s > S0 + 520 && this.ctx.boost.charges > 0 && !this._chain) this.onBoost();
  }

  cleanup() {
    this.fl.stop();
    if (this.fl.others) this.fl.others.dispose();
    if (this.meter) { try { this.meter.remove(); } catch { /* egal */ } }
  }
}
