// Partikel: Funken (additiv, leuchtend) und Flocken (deckend: Schnee, Konfetti, Spritzer). Zwei Zeichenaufrufe für alles.
import * as THREE from 'three';
import { PAL, UNI, col } from './build.js';

const MAX = 1400;

class Pool {
  constructor(additive) {
    this.n = 0; this.cursor = 0;
    this.pos = new Float32Array(MAX * 3); this.col = new Float32Array(MAX * 3); this.ps = new Float32Array(MAX * 2); // Größe, Alpha
    this.vel = new Float32Array(MAX * 3); this.life = new Float32Array(MAX); this.max = new Float32Array(MAX);
    this.grav = new Float32Array(MAX); this.drag = new Float32Array(MAX); this.size0 = new Float32Array(MAX);
    const g = (this.geo = new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('ps', new THREE.BufferAttribute(this.ps, 2).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uPx: UNI.uPx, uGlow: UNI.uGlow },
      vertexShader: /* glsl */ `
        attribute vec3 color; attribute vec2 ps; uniform float uPx, uGlow; varying vec3 vCol; varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(ps.x * uPx / max(-mv.z, 0.1), 0.0, 128.0);
          vCol = color; vA = ps.y;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: additive
        ? /* glsl */ `varying vec3 vCol; varying float vA; void main(){ vec2 p = gl_PointCoord*2.0-1.0; float r = dot(p,p); if (r>1.0) discard; gl_FragColor = vec4(vCol * exp(-r*3.0) * vA * 1.8, 1.0); }`
        : /* glsl */ `varying vec3 vCol; varying float vA; void main(){ vec2 p = gl_PointCoord*2.0-1.0; float r = dot(p,p); if (r>1.0) discard; gl_FragColor = vec4(vCol, vA * smoothstep(1.0, 0.55, r)); }`,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, transparent: true, depthWrite: false,
    });
    mat.userData.shared = true;
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
    g.setDrawRange(0, 0);
  }
  spawn(x, y, z, vx, vy, vz, c, size, life, grav, drag) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX;
    if (this.n < MAX) this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
    this.size0[i] = size; this.life[i] = life; this.max[i] = life; this.grav[i] = grav; this.drag[i] = drag;
  }
  update(dt) {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      let l = this.life[i];
      if (l <= 0) { this.ps[i * 2 + 1] = 0; this.ps[i * 2] = 0; continue; }
      l -= dt; this.life[i] = l;
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 2] *= d;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d + this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const k = Math.max(0, l / this.max[i]);
      this.ps[i * 2] = this.size0[i] * (0.4 + 0.6 * k);
      this.ps[i * 2 + 1] = Math.min(1, k * 2.2);
    }
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.ps.needsUpdate = true;
  }
  clear() { this.life.fill(0); this.n = 0; this.cursor = 0; this.geo.setDrawRange(0, 0); }
}

const _c = new THREE.Color();

export class FX {
  constructor(scene) {
    this.spark = new Pool(true);
    this.flake = new Pool(false);
    this.group = new THREE.Group();
    this.group.name = 'fx';
    this.group.add(this.flake.points, this.spark.points);
    scene.add(this.group);
  }
  /**
   * Partikelstoß. pos: Vector3.
   * o: { count, color | colors:[...], speed, up (Zusatzschub nach oben), spread (0..1 Kugel), dir: Vector3 (Hauptrichtung),
   *      life, size (m), gravity, drag, solid (true = deckende Flocken statt Funken), glow (Helligkeit der Funken) }
   */
  burst(pos, o = {}) {
    const pool = o.solid ? this.flake : this.spark;
    const count = o.count ?? 18, speed = o.speed ?? 6, up = o.up ?? 2, life = o.life ?? 0.8, size = o.size ?? 0.45;
    const grav = o.gravity ?? -9, drag = o.drag ?? 0.8, spread = o.spread ?? 1, glow = o.solid ? 1 : (o.glow ?? 1.6);
    const colors = o.colors || [o.color ?? PAL.goldBright];
    for (let i = 0; i < count; i++) {
      // gleichmäßig auf der Kugel
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      let vx = s * Math.cos(a), vy = u, vz = s * Math.sin(a);
      if (o.dir) { vx = vx * spread + o.dir.x; vy = vy * spread + o.dir.y; vz = vz * spread + o.dir.z; }
      const sp = speed * (0.45 + Math.random() * 0.75);
      _c.copy(col(colors[(Math.random() * colors.length) | 0])).multiplyScalar(glow);
      pool.spawn(pos.x, pos.y, pos.z, vx * sp, vy * sp + up, vz * sp, _c, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.7), grav, drag);
    }
  }
  /** Einzelnes Funkelteilchen, z. B. für Schweife (jede Frame ein bis drei Stück). */
  sparkle(pos, color = PAL.goldBright, size = 0.4, life = 0.7, jitter = 0.4) {
    _c.copy(col(color)).multiplyScalar(1.6);
    this.spark.spawn(pos.x + (Math.random() - 0.5) * jitter, pos.y + (Math.random() - 0.5) * jitter, pos.z + (Math.random() - 0.5) * jitter,
      (Math.random() - 0.5) * 0.6, (Math.random() - 0.3) * 0.6, (Math.random() - 0.5) * 0.6, _c, size, life, -0.6, 0.5);
  }
  snowPuff(pos, count = 16, size = 0.5) { this.burst(pos, { count, colors: [PAL.snow, PAL.snowShade, PAL.white], speed: 4, up: 2.5, life: 0.9, size, gravity: -7, drag: 1.6, solid: true }); }
  confetti(pos, count = 40) { this.burst(pos, { count, colors: [PAL.redBright, PAL.goldBright, PAL.greenBright, PAL.lampBlue, PAL.white, PAL.purple], speed: 9, up: 6, life: 1.6, size: 0.35, gravity: -8, drag: 1.2, solid: true }); }
  splash(pos, count = 18) { this.burst(pos, { count, colors: [0x9fc0ff, 0xdfeaff, 0x6f90d0], speed: 5, up: 6, life: 0.8, size: 0.4, gravity: -16, drag: 0.6, solid: true }); }
  stars(pos, count = 14, color = PAL.goldBright) { this.burst(pos, { count, color, speed: 7, up: 1, life: 0.7, size: 0.55, gravity: -2, drag: 2.2 }); }
  update(dt) { this.spark.update(dt); this.flake.update(dt); }
  clear() { this.spark.clear(); this.flake.clear(); }
}
