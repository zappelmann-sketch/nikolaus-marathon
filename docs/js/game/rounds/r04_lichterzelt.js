// Runde 4 – Stromausfall am großen Baum.
// Mechanik: Nummerierte Sterne der Reihe nach mit dem Finger verbinden. Jede Verbindung wird zur Lichterkette,
// der letzte Stern ist der auf der Baumspitze: Mit ihm geht das ganze Lichterzelt wieder an. Punkte nach Tempo.
import * as THREE from 'three';
import { Round } from '../round.js';
import { META } from './meta.js';
import { PAL, lightPoints, chainPoints } from '../../core/build.js';
import { clamp, lerp, ease } from '../../core/util.js';

const N = 9;                                   // acht Sterne im Zickzack + der Stern auf der Baumspitze
const TONES = [0, 2, 4, 5, 7, 9, 11, 12, 16];  // Tonleiter aufwärts, zum Schluss die Terz obendrauf
const BAND = 14;                               // Lichtpunkte des „Gummibands“ zum Finger
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _scr = { x: 0, y: 0, z: 0 };

/** Abstand eines Punktes von einer Strecke (alles in Pixeln). */
function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

export default class Lichterzelt extends Round {
  static meta = META[4];

  async build() {
    const { ctx } = this;
    const m = (this.market = this.useMarket('dom'));
    const A = m.anchors;
    this.tree = A.tree.clone();
    this.top = A.treeTop.clone();
    this.camPos = A.camTree.clone();
    this.camTarget = A.camTreeTarget.clone();
    ctx.cam.snap(this.camPos, this.camTarget, 50);

    // Der Schlitten parkt schwebend neben dem Baum; seine Lichterkette ist das Einzige, was noch leuchtet
    const s = this.sleigh;
    s.group.position.set(this.tree.x - 32, 15, this.tree.z - 12);
    s.group.rotation.set(0, 2.0, 0);
    this.sleighY = 15;

    // Blickrichtung waagerecht und die senkrechte Ebene durch den Baum, auf der die Sterne hängen
    this.fwd = new THREE.Vector3(this.camTarget.x - this.camPos.x, 0, this.camTarget.z - this.camPos.z).normalize();
    this.right = new THREE.Vector3(-this.fwd.z, 0, this.fwd.x);
    this.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.fwd.clone().negate(), this.tree);

    this.dir = this.rng.sign();
    this.jx = []; this.jy = [];
    for (let i = 0; i < N; i++) { this.jx.push(this.rng.range(-1, 1)); this.jy.push(this.rng.next()); }

    this.stars = [];
    for (let i = 0; i < N; i++) {
      const prop = ctx.world.props.herrnhuter();
      prop.setLit(0.1);
      const box = new THREE.Box3().setFromObject(prop.group);
      const r0 = Math.max(0.2, box.getSize(_a).length() / 3.4); // ungefährer Radius des Modells
      prop.group.scale.setScalar(0.0001);
      this.group.add(prop.group);
      this.stars.push({ prop, r0, pos: new THREE.Vector3(), lab: new THREE.Vector3(), on: false, pop: 0, scale: 1 });
    }
    this.chains = [];
    this.band = lightPoints(Array.from({ length: BAND }, () => ({ x: 0, y: 0, z: 0 })), { color: PAL.goldBright, size: 0.55, twinkle: 0, dimmable: true });
    this.band.frustumCulled = false;
    this.band.userData.level.value = 0;
    this.group.add(this.band);

    this.next = 0;
    this.tracing = false;
    this.px = 0; this.py = 0;
    this.light = 1;         // 1 = Markt strahlt, 0 = Stromausfall
    this.keyCool = 0;
    this.done = false;
    this._aspect = 0;
    this._ap = null;
    this._layout();
    this._applyLight();
  }

  /**
   * Kamera und Sterne fürs aktuelle Bildformat einrichten (quer wie hochkant).
   * Die Sterne bilden eine Zickzack-Girlande den Baum hinauf: unten breit, oben schmal, der letzte sitzt auf der Spitze.
   */
  _layout() {
    const { ctx } = this;
    const { engine, camera } = ctx;
    const { w, h } = engine.size;
    this._aspect = w / h;
    const portrait = h > w;
    const treeH = this.top.y - this.tree.y;
    let L = portrait ? 12 : 21;
    // Abstand so wählen, dass der Baum gut die halbe Bildhöhe füllt UND die Girlande seitlich ins Bild passt
    ctx.cam.fov = 50;
    const vHalf = Math.tan((ctx.cam.effectiveFov() * Math.PI) / 360), hHalf = vHalf * (w / h);
    const D = Math.max((treeH + 7) / (0.58 * 2 * vHalf), (L + 4) / hHalf);
    this.camPos.copy(this.tree).addScaledVector(this.fwd, -D).setY(Math.max(7, this.tree.y + treeH * 0.3));
    this.camTarget.copy(this.tree).setY(this.tree.y + treeH * 0.5);
    ctx.cam.snap(this.camPos, this.camTarget, 50);
    ctx.cam.update(0, engine.time);
    camera.updateMatrixWorld(true);
    const P = (lat, y, out) => out.copy(this.tree).addScaledVector(this.right, lat).setY(this.tree.y + y);
    const sx = (lat, y) => engine.toScreen(P(lat, y, _a), _scr).x / w;
    for (let i = 0; i < 30 && (sx(-L, 6) < 0.17 || sx(L, 6) > 0.83); i++) L *= 0.95; // Rand lassen: die unteren Sterne hängen weiter vorn
    // Sterngröße: am Bildschirm etwa gleich groß, egal wie weit weg
    const pxPerM = Math.abs(engine.toScreen(P(1, 6, _a), _scr).x - engine.toScreen(P(0, 6, _b), { x: 0 }).x) || 8;
    const radius = clamp(20 / pxPerM, 1.0, 2.6);
    // Trefferfläche je Stern: am PC (Klicken mit der Maus) etwas großzügiger
    this.hitPx = ctx.input.device === 'pc' ? Math.max(46, Math.min(w, h) * 0.07) : Math.max(38, Math.min(w, h) * 0.06);
    const yMin = 5.5, yMax = treeH - 2.5;
    for (let i = 0; i < N; i++) {
      const st = this.stars[i];
      if (i === N - 1) st.pos.copy(this.top).setY(this.top.y + radius * 0.9);
      else {
        const f = i / (N - 2);
        const side = (i % 2 === 0 ? 1 : -1) * this.dir;
        const lat = side * L * lerp(1, 0.4, f) * (0.9 + 0.1 * this.jx[i]);
        P(lat, lerp(yMin, yMax, Math.pow(f, 0.9)) + (this.jy[i] - 0.5) * 1.2, st.pos);
        st.pos.addScaledVector(this.fwd, -(2.5 + 6 * (1 - f))); // vor dem Baum, unten weiter vorn (der Baum ist dort breiter)
      }
      st.scale = (i === N - 1 ? radius * 1.35 : radius) / st.r0;
      st.lab.copy(st.pos).setY(st.pos.y - radius * 1.55);
      st.prop.group.position.copy(st.pos);
    }
    // Ketten zwischen aufeinanderfolgenden Sternen neu spannen
    for (const c of this.chains) { this.group.remove(c); c.geometry.dispose(); c.material.dispose(); }
    this.chains.length = 0;
    for (let i = 1; i < N; i++) {
      const a = this.stars[i - 1].pos, b = this.stars[i].pos;
      const n = clamp(Math.round(a.distanceTo(b) / 0.9), 10, 44);
      const c = lightPoints(chainPoints([a.x, a.y, a.z], [b.x, b.y, b.z], n, a.distanceTo(b) * 0.07), { color: PAL.warm, size: 0.6, twinkle: 0.35, dimmable: true });
      c.userData.level.value = this.stars[i].on ? 1 : 0;
      this.group.add(c);
      this.chains.push(c);
    }
  }

  _applyLight() {
    const L = this.light;
    this.market.setLights(lerp(0.03, 1, L));
    this.ctx.engine.mood({ exposure: lerp(0.86, 1.18, L), hemi: lerp(0.8, 1.35, L) });
    this.sleigh.state.lights = 1;
  }

  intro() {
    const { ctx } = this;
    // Der Markt strahlt noch – dann flackert es und alles geht aus
    this.tweens.add({ delay: 0.55, dur: 0.75, ease: ease.linear, onUpdate: (k) => {
      this.light = k >= 1 ? 0 : (Math.sin(k * 40) > 0.2 - k ? 1 - k * 0.6 : 0.05);
      this._applyLight();
    } });
    this.tweens.wait(0.55, () => { ctx.audio.play('bad'); ctx.cam.shake(0.5, 0.3); });
    this.tweens.wait(1.3, () => ctx.audio.play('aww'));
    // danach ploppen die Sterne der Reihe nach auf
    this.stars.forEach((st, i) => this.tweens.add({ delay: 1.45 + i * 0.09, dur: 0.35, ease: ease.outBack, onUpdate: (k) => { st.pop = k; },
      onDone: () => { if (i === 0) ctx.audio.play('pop'); } }));
    // Kamerafahrt: von weiter hinten heran auf die Einstellung, für die die Sterne ausgelegt sind
    ctx.cam.snap(this.camPos.clone().addScaledVector(this.fwd, -16).setY(this.camPos.y + 5), this.camTarget, 50);
    ctx.cam.move({ pos: this.camPos, target: this.camTarget, dur: 2.5, ease: ease.outCubic });
    return 2.7;
  }

  start() {
    this.tweens.clear(); // falls der Auftakt abgekürzt wurde
    this.ctx.cam.snap(this.camPos, this.camTarget, 50);
    this.ctx.ui.hint('Vom Stern 1 aus mit dem Finger von Stern zu Stern ziehen', 'Maustaste halten und von Stern zu Stern fahren – oder Stern für Stern anklicken');
    this.ctx.ui.cursor('pointer');
    this.ctx.ui.hud.objective(`Sterne 0/${N}`);
    this.light = 0;
    this._applyLight();
    for (const st of this.stars) st.pop = 1;
  }

  _connect(i) {
    const { ctx } = this;
    const st = this.stars[i];
    st.on = true;
    this.next = i + 1;
    st.prop.setLit(1);
    st.bump = 1;
    ctx.audio.note(72 + TONES[i], { dur: 0.5, vol: 1 });
    ctx.fx.stars(st.pos, 12);
    if (i > 0) {
      const c = this.chains[i - 1];
      this.tweens.add({ dur: 0.25, onUpdate: (k) => { c.userData.level.value = k; } });
    }
    // echtes Lichterzelt des Marktes Stück für Stück zuschalten, wenn der Markt das anbietet
    const ch = this.market.anchors.chains;
    if (this.market.setChain && ch && ch.length) {
      const from = Math.floor((i / N) * ch.length), to = Math.floor(((i + 1) / N) * ch.length);
      for (let k = from; k < to; k++) this.market.setChain(k, 1);
    }
    ctx.ui.hud.objective(`Sterne ${this.next}/${N}`);
    if (this.next === 1) ctx.ui.hint('Weiter zur 2, zur 3 … bis zum Stern auf der Baumspitze');
    else if (this.next === 3) ctx.ui.hint(null);
    this.score = Math.round((this.next / N) * 38);
    this.live(this.next / N);
    if (this.next >= N) {
      this.done = true;
      const sc = clamp(100 - Math.max(0, this.t - 3.2) * 8, 40, 100);
      this.finish(sc, { comment: sc >= 85 ? 'Du bist die schnellste Lichterkette von Köln.' : 'Es werde Licht. Und es ward Lichterzelt.', time: Math.round(this.t * 10) / 10 });
    }
  }

  /** Prüft, ob der Zeiger auf dem Weg von (ax,ay) nach (bx,by) den nächsten Stern berührt hat. Mehrere hintereinander möglich. */
  _trace(ax, ay, bx, by) {
    for (let guard = 0; guard < N && this.next < N && !this.finished; guard++) {
      const st = this.stars[this.next];
      const s = this.ctx.engine.toScreen(st.pos, _scr);
      if (s.z > 1 || distToSeg(s.x, s.y, ax, ay, bx, by) > this.hitPx) break;
      this._connect(this.next);
    }
  }

  onDown(p) { if (p.key) return; this.tracing = true; this.px = p.x; this.py = p.y; this._trace(p.x, p.y, p.x, p.y); }
  onMove(p) { if (!this.tracing || !p.primary) return; this._trace(this.px, this.py, p.x, p.y); this.px = p.x; this.py = p.y; }
  onUp(p) { if (p.key) return; this.tracing = false; }
  onKey(code, down) {
    // Tastatur: Leertaste oder Enter verbindet den nächsten Stern (mit kurzer Sperre, damit es kein Dauerfeuer wird)
    if (!down || (code !== 'Space' && code !== 'Enter') || this.keyCool > 0 || this.next >= N) return;
    this.keyCool = 0.55;
    this._connect(this.next);
  }

  update(dt) {
    this.keyCool -= dt;
  }

  timeUp() {
    this.finish(Math.round((this.next / N) * 38), { comment: this.next >= N - 2 ? 'Fast! Den letzten Stecker hat der Hausmeister gefunden.' : 'Den Rest hat der Hausmeister erledigt.' });
  }

  frame(dt, time) {
    const { ctx } = this;
    const { engine } = ctx;
    if (Math.abs(engine.size.w / engine.size.h - this._aspect) > 0.04 && this.phase === 'play') this._layout(); // Gerät gedreht
    const s = this.sleigh;
    s.group.position.y = this.sleighY + Math.sin(time * 1.3) * 0.4;
    // Sterne: aufploppen, drehen, der nächste pulsiert
    for (let i = 0; i < N; i++) {
      const st = this.stars[i];
      st.bump = st.bump ? Math.max(0, st.bump - dt * 3) : 0;
      const pulse = i === this.next && this.phase === 'play' ? 1 + Math.sin(time * 9) * 0.1 : 1;
      st.prop.group.scale.setScalar(Math.max(0.0001, st.scale * st.pop * pulse * (1 + st.bump * 0.5)));
      st.prop.group.rotation.y = time * 0.6 + i;
      if (!st.on) st.prop.setLit(i === this.next ? 0.45 + Math.sin(time * 9) * 0.15 : 0.12);
      if (st.pop > 0.5 && this.phase !== 'outro') ctx.ui.label('st' + i, String(i + 1), st.lab, 'num' + (st.on ? ' done' : i === this.next ? ' next' : ''));
    }
    // Gummiband vom letzten Stern zum Finger – am PC folgt es der Maus auch ohne gedrückte Taste (zum Anklicken)
    const band = this.band;
    const inp = ctx.input;
    const hover = !this.tracing && inp.device === 'pc' && !inp.pointer.down && !this.ctx.game?.auto;
    const active = (this.tracing || hover) && this.next > 0 && this.next < N && this.phase === 'play';
    band.userData.level.value = lerp(band.userData.level.value, active ? (hover ? 0.6 : 1) : 0, clamp(dt * 14));
    if (active) {
      const hx = hover ? inp.pointer.x : this.px, hy = hover ? inp.pointer.y : this.py;
      const hit = engine.screenRay(hx, hy).intersectPlane(this.plane, _b);
      if (hit) {
        const a = this.stars[this.next - 1].pos;
        const arr = band.geometry.attributes.position.array;
        const sag = a.distanceTo(_b) * 0.06;
        for (let i = 0; i < BAND; i++) {
          const t = i / (BAND - 1);
          arr[i * 3] = lerp(a.x, _b.x, t); arr[i * 3 + 1] = lerp(a.y, _b.y, t) - sag * 4 * t * (1 - t); arr[i * 3 + 2] = lerp(a.z, _b.z, t);
        }
        band.geometry.attributes.position.needsUpdate = true;
        if (!hover && Math.random() < 0.5) ctx.fx.sparkle(_b, PAL.goldBright, 0.5, 0.5, 0.3);
      }
    }
  }

  autoplay(dt) {
    const { engine } = this.ctx;
    if (this.next >= N) return;
    const s = engine.toScreen(this.stars[this.next].pos, _scr);
    if (!this._ap) { this._ap = { x: engine.size.w / 2, y: engine.size.h * 0.6, wait: 0.5 }; }
    const ap = this._ap;
    if (ap.wait > 0) { ap.wait -= dt; return; }
    const dx = s.x - ap.x, dy = s.y - ap.y, d = Math.hypot(dx, dy);
    const step = Math.min(d, (engine.size.w + engine.size.h) * 0.24 * dt);
    const nx = d > 0 ? ap.x + (dx / d) * step : ap.x, ny = d > 0 ? ap.y + (dy / d) * step : ap.y;
    if (!this.tracing) this.onDown({ x: ap.x, y: ap.y });
    this.onMove({ x: nx, y: ny, primary: true });
    ap.x = nx; ap.y = ny;
  }

  outro(score) {
    const { ctx } = this;
    this.tracing = false;
    for (let i = 0; i < N; i++) ctx.ui.unlabel('st' + i);
    const full = this.done;
    const target = full ? 1 : 0.62;
    // Licht an: erst ein Zucken, dann die volle Pracht
    this.tweens.add({ delay: full ? 0.1 : 0.5, dur: full ? 0.9 : 1.2, ease: ease.outCubic, onUpdate: (k) => {
      this.light = full ? Math.min(1, k * 1.15) * (k < 0.25 && Math.sin(k * 90) < 0 ? 0.4 : 1) * target : k * target;
      this._applyLight();
      ctx.engine.mood({ bloom: 0.85 + (full ? Math.sin(Math.min(1, k) * Math.PI) * 0.9 : 0) });
    } });
    if (this.market.setChain && this.market.anchors.chains) this.market.anchors.chains.forEach((_, k) => this.market.setChain(k, 1));
    if (full) {
      ctx.ui.flash('#ffe9b0', 450);
      ctx.audio.play('bellBig');
      ctx.audio.play('cheer');
      for (const st of this.stars) { st.prop.setLit(1); st.bump = 1; }
      this.chains.forEach((c) => { c.userData.level.value = 1; });
      for (let i = 0; i < 5; i++) this.tweens.wait(0.15 + i * 0.22, () => ctx.fx.confetti(_a.copy(this.tree).setY(6 + Math.random() * 16).addScaledVector(this.right, (Math.random() - 0.5) * 36), 36));
      this.tweens.wait(0.2, () => ctx.fx.stars(this.stars[N - 1].pos, 40));
      const crowd = this.market.crowd;
      if (crowd) for (let i = 0; i < crowd.count; i++) crowd.pose(i, 'cheer');
      this.sleigh.state.cheer = 1;
    } else {
      ctx.audio.play('click');
    }
    ctx.cam.move({ pos: this.camPos.clone().addScaledVector(this.fwd, -12).setY(this.camPos.y + 9), target: this.camTarget.clone().setY(this.camTarget.y - 3), dur: full ? 2.4 : 1.6, ease: ease.inOutSine });
    return full ? 2.5 : 1.7;
  }
}
