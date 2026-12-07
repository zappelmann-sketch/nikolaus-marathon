// Himmel über Köln: Verlaufskuppel mit Milchstraße, Polarlicht, Wolkenschleiern, Sternschnuppen und Weihnachtsstern,
// dazu Sterne, der Mond mit der echten Phase des heutigen Tages und der Schneefall.
import * as THREE from 'three';
import { PAL, UNI, col } from '../core/build.js';

/** Mondphase 0..1 (0 = Neumond, 0.5 = Vollmond) aus dem Datum, über den synodischen Monat gerechnet. */
export function moonPhase(date = new Date()) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const p = ((jd - 2451550.1) / 29.530588853) % 1;
  return p < 0 ? p + 1 : p;
}

// Gemeinsames Rauschen und die Wolkendecke. Kuppel und Sterne rechnen dieselbe Decke, damit Wolken die Sterne verdecken.
const NOISE = /* glsl */ `
  float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y); }
  float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hh(vec2(i, 7.3)), hh(vec2(i + 1.0, 7.3)), f); }
  float cloud(vec3 d, float t){
    vec2 p = d.xz / (d.y + 0.24) * 1.5 + vec2(t * 0.011, t * 0.004);
    float c = n2(p) * 0.55 + n2(p * 2.3 + 3.1) * 0.3 + n2(p * 5.1 + 9.2) * 0.15;
    return smoothstep(0.5, 0.82, c) * smoothstep(0.03, 0.22, d.y);
  }`;

/** Richtung am Himmel aus Azimut (0 = Norden, wächst nach Osten) und Höhe, beides in Grad. x = Osten, z = Süden. */
const skyDir = (azDeg, elDeg) => {
  const a = (azDeg * Math.PI) / 180, e = (elDeg * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
};
const UP = new THREE.Vector3(0, 1, 0);

export function createSky(ctx) {
  const group = new THREE.Group();
  group.name = 'sky';
  const moonDir = new THREE.Vector3(0.62, 0.42, 0.66).normalize(); // steht im Südosten über Deutz

  // Milchstraße: Band quer über den Himmel, dem Mond abgewandt. A = höchster Punkt des Bandes (die Naht des Winkels liegt unter dem Horizont).
  const mwN = new THREE.Vector3(0.58, 0.36, -0.73).normalize();
  const mwA = UP.clone().addScaledVector(mwN, -mwN.y).normalize();
  const mwB = new THREE.Vector3().crossVectors(mwN, mwA);
  // Weihnachtsstern: hell im Nordnordosten, mit langem Strahl nach unten
  const xmas = skyDir(28, 12.5);
  const xmasU = new THREE.Vector3().crossVectors(UP, xmas).normalize();
  const xmasV = new THREE.Vector3().crossVectors(xmas, xmasU);

  // ── Kuppel ──
  const domeUni = {
    uTop: { value: col(0x040712).clone() }, uMid: { value: col(0x101c44).clone() }, uHor: { value: col(0x2d3a70).clone() }, uGlow: { value: col(0x6b4a3a).clone() },
    uMoon: { value: moonDir }, uMwN: { value: mwN }, uMwA: { value: mwA }, uMwB: { value: mwB },
    uStar: { value: xmas }, uStarU: { value: xmasU }, uStarV: { value: xmasV },
    uTime: UNI.uTime, uAurora: { value: 1 }, uClouds: { value: 0.8 },
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(4500, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: domeUni,
      vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uMid, uHor, uGlow, uMoon, uMwN, uMwA, uMwB, uStar, uStarU, uStarV;
        uniform float uTime, uAurora, uClouds;
        varying vec3 vDir;
        ${NOISE}
        // Abstand eines Polarlicht-Vorhangs im Grundriss, gesehen in Richtung az (0 = Norden); z0 = Abstand genau im Norden.
        float auR(float az, float z0, float fi, float t){
          float ca = max(cos(az), 0.1);
          float x = z0 * sin(az) / ca;
          float k = sqrt(3.2 / z0);
          // wenig regelmäßige Welle, viel unregelmäßiger Faltenwurf: sonst sieht die Unterkante wie eine Hügelkette aus
          float w = 0.10 * sin(x * 2.25 * k + t * 0.24 + fi * 2.1) + 0.05 * sin(x * 6.3 * k - t * 0.55 + fi * 4.0)
            + 0.34 * (n1(x * 0.8 + t * 0.10 + fi * 9.0) - 0.5) + 0.13 * (n1(x * 2.6 * k - t * 0.26 + fi * 3.3) - 0.5);
          return z0 * (1.0 + w * smoothstep(0.1, 0.5, ca)) / ca;
        }
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -0.2, 1.0);
          float up = max(h, 0.0);
          vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.28, h));
          c = mix(c, uTop, smoothstep(0.25, 0.9, h));
          c += uGlow * 0.55 * exp(-up * 9.0);                 // Lichtglocke der Stadt am Horizont
          // Mondschein hellt den Himmel rund um den Mond auf
          float md = max(dot(d, uMoon), 0.0);
          c += vec3(0.05, 0.075, 0.15) * pow(md, 6.0) + vec3(0.16, 0.19, 0.28) * pow(md, 48.0);
          float sky = smoothstep(0.0, 0.16, h);               // alles Folgende nur über dem Horizont

          // Milchstraße: blasses Band mit dunklen Staubwolken
          float mw = dot(d, uMwN);
          float band = exp(-mw * mw * 20.0) * sky;
          if (band > 0.01) {
            float ang = atan(dot(d, uMwB), dot(d, uMwA));
            float dust = n2(vec2(ang * 5.0, mw * 9.0) + 2.0);
            float lane = smoothstep(0.3, 0.62, n2(vec2(ang * 2.4 + 7.0, mw * 13.0 + 1.0)));
            c += vec3(0.13, 0.15, 0.25) * band * (0.3 + 0.7 * dust) * mix(0.3, 1.0, lane) * 0.6;
          }

          // Polarlicht: drei dünne Lichtvorhänge hoch über dem Nordhimmel. Jeder steht im Grundriss über einer geschwungenen
          // West-Ost-Linie; der Blickstrahl wird mit dem Vorhang geschnitten. Daraus folgen von selbst die Bogenform, die Staffelung
          // in die Tiefe und die hellen Falten (dort schaut man der Länge nach durch den Vorhang). Wellen laufen die Vorhänge
          // entlang, die Strahlen wandern und reichen verschieden hoch, helle Felder ziehen über den Bogen.
          float hl = max(length(d.xz), 1e-4);
          float ca = -d.z / hl;                                 // Kosinus des Azimuts: 1 = genau Norden
          if (uAurora > 0.001 && d.y > 0.02 && ca > 0.1) {
            float az = atan(d.x, -d.z);
            float tanEl = d.y / hl;
            vec3 au = vec3(0.0);
            for (int i = 0; i < 3; i++) {
              float fi = float(i);
              float z0 = 3.2 + fi * 1.9 + fi * fi * 0.25;       // Abstand im Norden: 3,2 · 5,35 · 8,0 (Höhe der Unterkante = 1)
              float r = auR(az, z0, fi, uTime);
              float y = r * tanEl;                              // Höhe, in der der Blick den Vorhang trifft
              if (y < 0.9 || y > 3.4) continue;
              float x = r * d.x / hl;                           // Ost-West-Lage des Treffpunkts
              float tall = (0.5 + fi * 0.08) * (0.55 + 0.9 * n1(x * 2.1 + uTime * 0.33 + fi * 11.0));
              float u = (y - 1.0) / tall;                       // 0 = Unterkante, 1 = eine Strahllänge darüber
              float body = smoothstep(-0.07, 0.03, u) * exp(-max(u, 0.0) * 1.7);
              float fine = n1(x * 9.0 + uTime * 1.3 + fi * 17.0) * (0.6 + 0.4 * n1(x * 23.0 - uTime * 2.1 + fi * 5.0));
              float stri = mix(0.8 + 0.2 * fine, 0.25 + 1.15 * fine, smoothstep(0.0, 0.55, u) * smoothstep(0.2, 0.55, ca));
              float puls = 0.42 + 0.58 * smoothstep(0.15, 0.8, n1(x * 0.6 - uTime * 0.42 + fi * 3.0));
              float slope = (auR(az + 0.012, z0, fi, uTime) - r) / (0.012 * r);
              float edge = min(sqrt(1.0 + slope * slope * 0.8), 2.3);
              float dim = 1.0 / (1.0 + 0.02 * r * r);
              float win = smoothstep(0.1, 0.42, ca) * smoothstep(0.02, 0.09, d.y);
              vec3 tint = mix(vec3(0.16, 1.0, 0.42), vec3(0.08, 0.78, 0.70), smoothstep(0.1, 0.7, u));
              tint = mix(tint, vec3(0.66, 0.24, 0.86), smoothstep(0.5, 1.6, u));
              tint = mix(tint, vec3(1.0, 0.46, 0.62), (1.0 - smoothstep(0.0, 0.12, u)) * 0.22);   // zarter rosa Saum ganz unten
              au += tint * body * stri * puls * edge * dim * win * (0.5 - fi * 0.05);
            }
            float breath = 0.82 + 0.18 * sin(uTime * 0.23);
            c += au * uAurora * breath;
            // diffuser grüner Schein unter und zwischen den Vorhängen
            float gl = (d.y - 0.2) / 0.16;
            c += vec3(0.03, 0.16, 0.10) * exp(-gl * gl) * smoothstep(0.0, 0.6, ca) * uAurora * 0.3 * sky;
          }

          // Sternschnuppe: alle paar Sekunden zieht eine kurze Spur über den Himmel
          float slot = floor(uTime / 6.5), life = (uTime / 6.5 - slot) * 6.5 / 0.9;
          if (life < 1.0) {
            float r1 = hh(vec2(slot, 1.7)), r2 = hh(vec2(slot, 5.1)), r3 = hh(vec2(slot, 9.4));
            float a0 = r1 * 6.2831, e0 = 0.42 + r2 * 0.4, ce = sqrt(1.0 - e0 * e0);
            vec3 s0 = vec3(sin(a0) * ce, e0, -cos(a0) * ce);
            vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), s0));
            vec3 v = normalize(side * (r3 - 0.5) * 1.6 - cross(s0, side));   // schräg nach unten
            vec3 A = normalize(s0 + v * max(life - 0.32, 0.0) * 0.42), B = normalize(s0 + v * life * 0.42);
            vec3 pa = d - A, ba = B - A;
            float k = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
            float dist = length(pa - ba * k);
            c += vec3(0.9, 0.95, 1.0) * exp(-dist * dist * 240000.0) * k * sin(life * 3.1416) * 1.7;
          }

          // Wolkenschleier: ziehen langsam, oben vom Mond bläulich, zum Horizont hin warm von der Stadt angestrahlt
          float cl = cloud(d, uTime) * uClouds;
          if (cl > 0.003) {
            vec3 cc = mix(vec3(0.085, 0.11, 0.21), vec3(0.27, 0.22, 0.24), exp(-up * 5.0));
            cc += vec3(0.22, 0.25, 0.34) * pow(md, 10.0) * 0.7;
            c = mix(c, cc, cl * 0.7);
          }

          // Weihnachtsstern: heller Kern, Strahlenkreuz, langer Strahl nach unten
          if (dot(d, uStar) > 0.9) {
            vec2 sp = vec2(dot(d, uStarU), dot(d, uStarV));
            float r2 = dot(sp, sp);
            float tw = 0.85 + 0.15 * sin(uTime * 2.3);
            float core = exp(-r2 * 30000.0) * 2.4 + exp(-r2 * 2600.0) * 0.32;
            float sv = exp(-abs(sp.x) * 520.0) * exp(-abs(sp.y) * (sp.y < 0.0 ? 13.0 : 26.0));
            float sh = exp(-abs(sp.y) * 520.0) * exp(-abs(sp.x) * 40.0);
            vec2 dg = vec2(sp.x + sp.y, sp.x - sp.y) * 0.7071;
            float sd = (exp(-abs(dg.x) * 520.0) * exp(-abs(dg.y) * 90.0) + exp(-abs(dg.y) * 520.0) * exp(-abs(dg.x) * 90.0)) * 0.5;
            c += vec3(1.0, 0.92, 0.7) * (core + (sv * 0.95 + sh * 0.7 + sd * 0.45) * tw) * smoothstep(-0.02, 0.07, d.y);
          }

          c = mix(c, uHor * 0.6, smoothstep(0.0, -0.2, h));
          gl_FragColor = vec4(c, 1.0);
        }`,
      side: THREE.BackSide, depthWrite: false, fog: false,
    })
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  group.add(dome);

  // ── Sterne: viele schwache, wenige helle, in den Farben echter Sterne; knapp die Hälfte verdichtet sich zur Milchstraße ──
  const N = 2400;
  const sp = new Float32Array(N * 3), sc = new Float32Array(N * 3), sl = new Float32Array(N * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) * 1.15;
  const TINTS = [[0.72, 0.84, 1.0], [0.9, 0.95, 1.0], [1.0, 1.0, 1.0], [1.0, 0.95, 0.8], [1.0, 0.82, 0.6], [1.0, 0.68, 0.5]];
  const v = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const inBand = rnd() < 0.42;
    do {
      if (inBand) {
        const a = rnd() * Math.PI * 2;
        v.copy(mwA).multiplyScalar(Math.cos(a)).addScaledVector(mwB, Math.sin(a)).addScaledVector(mwN, gauss() * 0.13).normalize();
      } else {
        const a = rnd() * Math.PI * 2, y = 0.05 + rnd() * 0.95, r = Math.sqrt(1 - y * y);
        v.set(Math.cos(a) * r, y, Math.sin(a) * r);
      }
    } while (v.y < 0.05);
    sp[i * 3] = v.x * 4200; sp[i * 3 + 1] = v.y * 4200; sp[i * 3 + 2] = v.z * 4200;
    const b = (0.2 + rnd() ** 4.5 * 2.3) * (inBand ? 0.75 : 1);
    const big = !inBand && b > 1.75;
    const t = TINTS[Math.min(TINTS.length - 1, (rnd() ** 1.4 * TINTS.length) | 0)];
    sc[i * 3] = b * t[0]; sc[i * 3 + 1] = b * t[1]; sc[i * 3 + 2] = b * t[2];
    sl[i * 4] = big ? 6.5 + rnd() * 3 : 1.15 + b * 1.25; // Größe in Pixeln (ab 5: Stern mit Strahlenkreuz)
    sl[i * 4 + 1] = rnd(); sl[i * 4 + 2] = 0.22 + rnd() * 0.4; sl[i * 4 + 3] = 1 + rnd() * 3.2;
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sg.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  sg.setAttribute('lp', new THREE.BufferAttribute(sl, 4));
  const starUni = { uTime: UNI.uTime, uScale: { value: 1 }, uClouds: domeUni.uClouds };
  const stars = new THREE.Points(sg, new THREE.ShaderMaterial({
    uniforms: starUni,
    vertexShader: /* glsl */ `attribute vec3 color; attribute vec4 lp; uniform float uTime, uScale, uClouds; varying vec3 vCol; varying float vBig;
      ${NOISE}
      void main(){
        vec3 d = normalize(position);
        float tw = 1.0 - lp.z * (0.5 + 0.5 * sin(uTime * lp.w + lp.y * 6.2831));
        // am Horizont schluckt der Dunst die Sterne, hinter Wolken verschwinden sie
        float vis = smoothstep(0.04, 0.3, d.y) * (1.0 - 0.94 * cloud(d, uTime) * uClouds);
        vCol = color * tw * vis;
        vBig = step(5.0, lp.x);
        gl_PointSize = lp.x * uScale;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
      }`,
    fragmentShader: /* glsl */ `varying vec3 vCol; varying float vBig;
      void main(){
        vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0) discard;
        float a = exp(-r * 2.5);
        if (vBig > 0.5) a = exp(-r * 16.0) * 1.5 + (exp(-abs(p.x) * 18.0) + exp(-abs(p.y) * 18.0)) * exp(-r * 2.4) * 0.5;
        gl_FragColor = vec4(vCol * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false,
  }));
  stars.frustumCulled = false; stars.renderOrder = -9;
  group.add(stars);

  // ── Mond: Sichel nach der echten Phase (für die Sichtbarkeit mindestens 12 % beleuchtet), mit Maren, Randverdunklung und Hof ──
  const phase = moonPhase();
  const illum = (1 - Math.cos(phase * Math.PI * 2)) / 2;
  const shown = Math.max(illum, 0.12);
  const k = 1 - 2 * shown; // Lage der Lichtgrenze: 1 = Neumond, -1 = Vollmond
  const moon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    uniforms: { uK: { value: k }, uWax: { value: phase < 0.5 ? 1 : -1 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uK, uWax; varying vec2 vUv;
      ${NOISE}
      void main(){
        float r = length(vUv);
        float halo = exp(-max(r - 0.42, 0.0) * 6.0) * 0.26 + exp(-max(r - 0.42, 0.0) * 22.0) * 0.2;
        if (r > 0.42) { gl_FragColor = vec4(vec3(0.78, 0.86, 1.0) * halo, halo); return; }
        vec2 p = vUv / 0.42;
        float limb = sqrt(max(0.0, 1.0 - p.y * p.y));
        float lit = smoothstep(-0.05, 0.05, p.x * uWax - uK * limb);
        float maria = smoothstep(0.42, 0.7, n2(p * 2.1 + 4.0)) * 0.24 + smoothstep(0.5, 0.8, n2(p * 5.3 + 11.0)) * 0.1;
        float edge = 0.84 + 0.16 * sqrt(max(0.0, 1.0 - dot(p, p)));
        vec3 surf = vec3(1.25, 1.2, 1.05) * (1.0 - maria) * edge;
        vec3 c = mix(vec3(0.07, 0.09, 0.16) * (1.0 - maria * 0.6), surf, lit);
        gl_FragColor = vec4(c, 1.0);
      }`,
    transparent: true, depthWrite: false, fog: false,
  }));
  moon.renderOrder = -8;
  moon.frustumCulled = false;
  moon.scale.setScalar(520);
  group.add(moon);

  // ── Schnee: fällt in einem Würfel um die Kamera, komplett im Shader ──
  const SN = 2600, BOX = 110;
  const fp = new Float32Array(SN * 3), fr = new Float32Array(SN * 2);
  for (let i = 0; i < SN; i++) { fp[i * 3] = rnd() * BOX; fp[i * 3 + 1] = rnd() * BOX; fp[i * 3 + 2] = rnd() * BOX; fr[i * 2] = rnd(); fr[i * 2 + 1] = 0.5 + rnd(); }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
  fg.setAttribute('rnd', new THREE.BufferAttribute(fr, 2));
  const snowUni = { uTime: UNI.uTime, uPx: UNI.uPx, uCam: { value: new THREE.Vector3() }, uBox: { value: BOX }, uDrift: { value: new THREE.Vector3() }, uAmount: { value: 1 }, uColor: { value: col(PAL.snow).clone() }, uSize: { value: 0.16 } };
  // Der Wind wird aufsummiert (uDrift), damit die Flocken bei einer Windänderung nicht springen.
  const wind = new THREE.Vector3(1.2, -5.5, 0.6), windTo = wind.clone();
  const snow = new THREE.Points(fg, new THREE.ShaderMaterial({
    uniforms: snowUni,
    vertexShader: /* glsl */ `
      attribute vec2 rnd; uniform float uTime, uPx, uBox, uAmount, uSize; uniform vec3 uCam, uDrift; varying float vA;
      void main(){
        vec3 p = position + uDrift * rnd.y;
        p.x += sin(uTime * 0.7 + rnd.x * 20.0) * 1.4; p.z += cos(uTime * 0.6 + rnd.x * 31.0) * 1.4;
        p = mod(p - uCam, uBox) - uBox * 0.5 + uCam;   // um die Kamera herum wiederholen
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        gl_PointSize = clamp(uSize * (0.6 + rnd.x) * uPx / max(d, 0.5), 1.0, 14.0);
        vA = smoothstep(uBox * 0.5, uBox * 0.3, d) * smoothstep(0.5, 3.0, d) * step(rnd.x, uAmount) * 0.85;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vA; void main(){ vec2 p = gl_PointCoord*2.0-1.0; float r = dot(p,p); if (r>1.0) discard; gl_FragColor = vec4(uColor, vA * (1.0 - r)); }`,
    transparent: true, depthWrite: false, fog: false,
  }));
  snow.frustumCulled = false; snow.renderOrder = 7;
  group.add(snow);

  const canvas = ctx && ctx.engine && ctx.engine.renderer ? ctx.engine.renderer.domElement : null;
  const api = {
    group, phase, illum, moonDir,
    /** Schneemenge 0..1 und Wind (Vector3, m/s; y negativ = fällt). */
    setSnow(amount, wind) { snowUni.uAmount.value = amount; if (wind) windTo.copy(wind); },
    /** Schnee umfärben, z. B. Konfetti-Modus. */
    setFlakes(hex, size = 0.16) { snowUni.uColor.value.set(hex); snowUni.uSize.value = size; },
    /** Stärke des Polarlichts (0 = aus, 1 = Standard). */
    setAurora(k) { domeUni.uAurora.value = k; },
    /** Dichte der Wolkenschleier (0 = sternklar, 1 = stark bewölkt; Standard 0.8). */
    setClouds(k) { domeUni.uClouds.value = k; },
    update(dt, time, camera) {
      wind.lerp(windTo, 1 - Math.exp(-dt * 4));
      snowUni.uDrift.value.addScaledVector(wind, dt);
      dome.position.copy(camera.position);
      stars.position.copy(camera.position);
      moon.position.copy(camera.position).addScaledVector(moonDir, 4000);
      moon.quaternion.copy(camera.quaternion);
      snowUni.uCam.value.copy(camera.position);
      // Sterne wachsen mit der Auflösung mit, sonst wären sie auf dichten Bildschirmen kaum zu sehen
      if (canvas) starUni.uScale.value = Math.min(2.6, Math.max(0.8, canvas.height / 760));
    },
  };
  return api;
}
