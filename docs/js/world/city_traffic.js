// Ampeln an den Kreuzungen der Innenstadt: dezente Masten (Geometrie in den Kachel-Meshes) und Signallichter als EIN
// Punktwolken-Zeichenaufruf. Umgeschaltet wird im Shader über die gemeinsame Zeit (uTime) – pro Frame kostet das nichts.
// Ablauf je Signal (16 s): grün → gelb → rot → rot-gelb → grün. Die Querrichtung läuft eine halbe Phase versetzt.
import * as THREE from 'three';
import { UNI, col } from '../core/build.js';
import { UNIT } from './city_kit.js';

const PERIOD = 16;
const LAMP = [0xff2a1a, 0xffb21a, 0x2aff7a]; // rot, gelb, grün

/**
 * signals: [{ x, z, yaw, phase }] (yaw = Blickrichtung des Signalkopfs, phase 0..1).
 * builderAt(x, z) liefert den Builder der Kachel; die Masten landen dort.
 * Rückgabe: THREE.Points (ein Zeichenaufruf).
 */
export function buildTraffic(signals, builderAt) {
  const n = signals.length * 3;
  const pos = new Float32Array(n * 3), colr = new Float32Array(n * 3), tl = new Float32Array(n * 2);
  let i = 0;
  for (const s of signals) {
    const b = builderAt(s.x, s.z);
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    // Mast und Signalkopf (ohne Boden, dunkel)
    b.geo(UNIT.walls4, 0x2a2d33, { at: [s.x, 0, s.z], scale: [0.16, 3.3, 0.16] });
    b.push(); b.move(s.x + fx * 0.12, 3.0, s.z + fz * 0.12); b.rotY(s.yaw);
    b.geo(UNIT.walls4, 0x1c1e22, { scale: [0.36, 1.05, 0.26] });
    b.geo(UNIT.top, 0x1c1e22, { scale: [0.36, 1.05, 0.26] });
    b.pop();
    for (let k = 0; k < 3; k++) {
      pos[i * 3] = s.x + fx * 0.3; pos[i * 3 + 1] = 3.85 - k * 0.32; pos[i * 3 + 2] = s.z + fz * 0.3;
      const c = col(LAMP[k]);
      colr[i * 3] = c.r; colr[i * 3 + 1] = c.g; colr[i * 3 + 2] = c.b;
      tl[i * 2] = k; tl[i * 2 + 1] = s.phase;
      i++;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
  g.setAttribute('tl', new THREE.BufferAttribute(tl, 2));
  g.computeBoundingSphere();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: UNI.uTime, uPx: UNI.uPx, uFogDensity: UNI.uFogDensity, uGlow: UNI.uGlow },
    vertexShader: /* glsl */ `
      attribute vec3 color; attribute vec2 tl; // tl = (Lampe 0 rot · 1 gelb · 2 grün, Phase)
      uniform float uTime, uPx, uFogDensity, uGlow;
      varying vec3 vCol;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = -mv.z;
        float p = fract(uTime / ${PERIOD.toFixed(1)} + tl.y);
        // grün 0–0,44 · gelb 0,44–0,5 · rot 0,5–0,92 · rot-gelb 0,92–1
        float on = tl.x < 0.5 ? step(0.5, p) : tl.x < 1.5 ? (step(0.44, p) - step(0.5, p) + step(0.92, p)) : (1.0 - step(0.44, p));
        float fog = exp(-uFogDensity * uFogDensity * d * d);
        float px = 0.62 * uPx / max(d, 0.1);
        gl_PointSize = clamp(px, 1.4, 40.0);
        vCol = color * mix(0.05, 1.25, on) * fog * clamp(px / 1.4, 0.35, 1.0) * uGlow;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = dot(p, p);
        if (r > 1.0) discard;
        gl_FragColor = vec4(vCol * exp(-r * 3.0) * 1.5, 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const pts = new THREE.Points(g, mat);
  pts.name = 'ampeln';
  pts.matrixAutoUpdate = false;
  return pts;
}
