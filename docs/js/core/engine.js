// Renderer, Nachbearbeitung (Bloom), Qualitätsstufen, Kamera-Rig, Grundlicht.
import * as THREE from 'three';
import { EffectComposer, RenderPass, UnrealBloomPass, OutputPass } from '../../vendor/three-post.min.js';
import { PAL, UNI, MAT } from './build.js';
import { clamp, damp, ease, Tweens } from './util.js';

const QUALITY = {
  low: { px: 1, bloom: false, glow: 1.0 },
  mid: { px: 1.5, bloom: true, bloomScale: 0.5, glow: 1.0 },
  high: { px: 2, bloom: true, bloomScale: 0.75, glow: 1.0 },
};

/**
 * Kamera mit weichem Nachführen, Kamerafahrten, Wackeln und hochkant-tauglichem Bildwinkel.
 *   cam.snap(pos, ziel, fov)            sofort setzen
 *   cam.follow(pos, ziel, dt, härte)    jede Frame aufrufen: weich nachführen
 *   cam.move({ pos, target, fov, roll, dur, ease })  Kamerafahrt vom jetzigen Zustand zum Ziel
 *   cam.shake(stärke, dauer) · cam.punch(fovPlus, dauer)
 * fov ist der senkrechte Bildwinkel im Querformat. Im Hochformat weitet das Rig automatisch auf,
 * damit waagerecht mindestens hMin Grad sichtbar bleiben.
 */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3(0, 30, 60);
    this.target = new THREE.Vector3();
    this.fov = 55;
    this.roll = 0;
    this.hMin = 46;
    this.busy = false; // true während einer Kamerafahrt (follow wird dann ignoriert)
    this._tweens = new Tweens();
    this._shake = 0; this._shakeDur = 0.001; this._shakeT = 0;
    this._punch = 0;
    this._up = new THREE.Vector3(0, 1, 0);
    this._tmp = new THREE.Vector3();
    this.aspect = 1.78;
    this.reducedMotion = false;
  }
  snap(pos, target, fov) {
    this._tweens.clear(); this.busy = false;
    this.pos.copy(pos); this.target.copy(target);
    if (fov != null) this.fov = fov;
    return this;
  }
  follow(pos, target, dt, lambda = 6, fov) {
    if (this.busy) return this;
    const k = 1 - Math.exp(-lambda * dt);
    this.pos.lerp(pos, k);
    this.target.lerp(target, 1 - Math.exp(-lambda * 1.4 * dt));
    if (fov != null) this.fov = damp(this.fov, fov, lambda * 0.6, dt);
    return this;
  }
  move({ pos, target, fov, roll, dur = 1.5, ease: e = ease.inOutCubic, onDone } = {}) {
    const p0 = this.pos.clone(), t0 = this.target.clone(), f0 = this.fov, r0 = this.roll;
    this._tweens.clear();
    this.busy = true;
    return this._tweens.add({
      dur, ease: e,
      onUpdate: (k) => {
        if (pos) this.pos.lerpVectors(p0, pos, k);
        if (target) this.target.lerpVectors(t0, target, k);
        if (fov != null) this.fov = f0 + (fov - f0) * k;
        if (roll != null) this.roll = r0 + (roll - r0) * k;
      },
      onDone: () => { this.busy = false; if (onDone) onDone(); },
    });
  }
  /** Bricht eine laufende Fahrt ab (z. B. wenn die Runde beginnt). */
  release() { this._tweens.clear(); this.busy = false; }
  shake(strength = 1, dur = 0.4) {
    if (this.reducedMotion) strength *= 0.25;
    if (strength * 1 >= this._shake * (1 - this._shakeT / this._shakeDur)) { this._shake = strength; this._shakeDur = dur; this._shakeT = 0; }
  }
  punch(fovDelta = 6) { this._punch = Math.max(this._punch, fovDelta); }
  /** Tatsächlicher senkrechter Bildwinkel für das aktuelle Seitenverhältnis. */
  effectiveFov() {
    const need = 2 * Math.atan(Math.tan((this.hMin * Math.PI) / 360) / this.aspect) * (180 / Math.PI);
    return clamp(Math.max(this.fov, need) + this._punch, 20, 100);
  }
  update(dt, time) {
    this._tweens.update(dt);
    this._punch = damp(this._punch, 0, 5, dt);
    const cam = this.camera;
    cam.position.copy(this.pos);
    if (this._shakeT < this._shakeDur) {
      this._shakeT += dt;
      const a = this._shake * (1 - this._shakeT / this._shakeDur) ** 2;
      cam.position.x += Math.sin(time * 61.3) * 0.35 * a;
      cam.position.y += Math.sin(time * 77.7 + 1.3) * 0.35 * a;
      cam.position.z += Math.sin(time * 53.1 + 2.1) * 0.25 * a;
    }
    this._up.set(Math.sin(this.roll), Math.cos(this.roll), 0);
    cam.up.copy(this._up);
    cam.lookAt(this.target);
    const f = this.effectiveFov();
    if (Math.abs(cam.fov - f) > 0.01) { cam.fov = f; cam.updateProjectionMatrix(); }
  }
}

export class Engine {
  constructor(canvas, { quality = 'mid' } = {}) {
    this.canvas = canvas;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    r.setClearColor(PAL.night, 1);
    r.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PAL.night);
    this.scene.fog = new THREE.FogExp2(PAL.fog, UNI.uFogDensity.value);

    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 6000);
    this.cam = new CameraRig(this.camera);

    // Grundlicht: kühles Mondlicht von oben, warmes Streulicht von unten (Stadt), dazu ein Führungslicht beim Schlitten
    this.lights = {
      hemi: new THREE.HemisphereLight(0x5a70b8, 0x3a2a20, 1.35),
      moon: new THREE.DirectionalLight(0xa9c0ff, 1.25),
      key: new THREE.PointLight(0xffc98a, 0, 90, 1.6),
    };
    this.lights.moon.position.set(-0.45, 1, 0.35);
    this.scene.add(this.lights.hemi, this.lights.moon, this.lights.key);

    this.size = { w: 1, h: 1, aspect: 1, portrait: false, px: 1 };
    this.time = 0;
    this.quality = quality;
    this.autoQuality = true;
    this._ft = []; this._ftSum = 0; this._qCool = 3;
    this.frameMs = 16.7;

    this.composer = null;
    this._setupComposer();
    this.setQuality(quality);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    this._v = new THREE.Vector3();
    this._ray = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
  }

  _setupComposer() {
    const r = this.renderer;
    this.composer = new EffectComposer(r);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.55, 0.92);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.outputPass);
  }

  setQuality(q) {
    if (!QUALITY[q]) q = 'mid';
    this.quality = q;
    const cfg = QUALITY[q];
    UNI.uGlow.value = cfg.glow;
    MAT.glow.color.setScalar(cfg.glow);
    this.bloom.enabled = cfg.bloom;
    this.resize();
  }

  resize() {
    const cfg = QUALITY[this.quality];
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth), h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const px = Math.min(window.devicePixelRatio || 1, cfg.px);
    this.size = { w, h, aspect: w / h, portrait: h > w, px };
    this.renderer.setPixelRatio(px);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(px);
    this.composer.setSize(w, h);
    if (cfg.bloom) this.bloom.resolution.set(Math.round(w * px * cfg.bloomScale), Math.round(h * px * cfg.bloomScale));
    this.camera.aspect = w / h;
    this.cam.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Weltpunkt → Bildschirmpunkt in CSS-Pixeln. visible = vor der Kamera und im Bild. */
  toScreen(v3, out = {}) {
    this._v.copy(v3).project(this.camera);
    out.x = (this._v.x * 0.5 + 0.5) * this.size.w;
    out.y = (-this._v.y * 0.5 + 0.5) * this.size.h;
    out.z = this._v.z;
    out.visible = this._v.z > -1 && this._v.z < 1 && Math.abs(this._v.x) <= 1.05 && Math.abs(this._v.y) <= 1.05;
    return out;
  }
  /** Sehstrahl durch einen Bildschirmpunkt (CSS-Pixel). */
  screenRay(x, y) {
    this._ndc.set((x / this.size.w) * 2 - 1, -(y / this.size.h) * 2 + 1);
    this._ray.setFromCamera(this._ndc, this.camera);
    return this._ray.ray;
  }
  /** Schnittpunkt des Sehstrahls mit einer waagerechten Ebene y = const (oder null). */
  screenToGround(x, y, planeY = 0, out = new THREE.Vector3()) {
    const ray = this.screenRay(x, y);
    if (Math.abs(ray.direction.y) < 1e-5) return null;
    const t = (planeY - ray.origin.y) / ray.direction.y;
    if (t < 0) return null;
    return out.copy(ray.origin).addScaledVector(ray.direction, t);
  }
  /** Punkt im Abstand dist vor der Kamera durch einen Bildschirmpunkt. */
  screenToWorld(x, y, dist, out = new THREE.Vector3()) {
    const ray = this.screenRay(x, y);
    return out.copy(ray.origin).addScaledVector(ray.direction, dist);
  }

  render(dt) {
    this.time += dt;
    UNI.uTime.value = this.time;
    this.cam.update(dt, this.time);
    const fovRad = (this.camera.fov * Math.PI) / 180;
    UNI.uPx.value = (this.size.h * this.size.px) / (2 * Math.tan(fovRad / 2));
    const fog = this.scene.fog;
    if (fog) { UNI.uFogDensity.value = fog.density; UNI.uFogColor.value.copy(fog.color); }
    this.renderer.info.reset();
    if (QUALITY[this.quality].bloom) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    this._governor(dt);
  }

  /** Senkt die Qualitätsstufe selbstständig, wenn das Gerät nicht mitkommt. */
  _governor(dt) {
    const ms = dt * 1000;
    this._ft.push(ms); this._ftSum += ms;
    if (this._ft.length > 90) this._ftSum -= this._ft.shift();
    this.frameMs = this._ftSum / this._ft.length;
    if (!this.autoQuality) return;
    this._qCool -= dt;
    if (this._qCool > 0 || this._ft.length < 90) return;
    if (this.frameMs > 27 && this.quality !== 'low') {
      this.setQuality(this.quality === 'high' ? 'mid' : 'low');
      this._qCool = 4; this._ft.length = 0; this._ftSum = 0;
      console.info('[Engine] Qualität gesenkt auf', this.quality);
    }
  }

  /** Stimmung setzen: Nebel, Belichtung, Lichtstärken. Alle Angaben optional. */
  mood({ fog, fogColor, exposure, hemi, moon, bloom } = {}) {
    if (fog != null) this.scene.fog.density = fog;
    if (fogColor != null) { this.scene.fog.color.set(fogColor); this.scene.background.set(fogColor); }
    if (exposure != null) this.renderer.toneMappingExposure = exposure;
    if (hemi != null) this.lights.hemi.intensity = hemi;
    if (moon != null) this.lights.moon.intensity = moon;
    if (bloom != null) this.bloom.strength = bloom;
  }
  /** Standardstimmung wiederherstellen (ruft das Spiel vor jeder Runde auf). */
  moodReset() {
    this.mood({ fog: 0.0016, fogColor: PAL.fog, exposure: 1.15, hemi: 1.35, moon: 1.25, bloom: 0.85 });
    this.lights.key.intensity = 0;
  }

  get info() {
    const i = this.renderer.info;
    return { calls: i.render.calls, tris: i.render.triangles, ms: Math.round(this.frameMs * 10) / 10, quality: this.quality };
  }
}
