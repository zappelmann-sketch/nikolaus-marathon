// Kleine Werkzeuge ohne Abhängigkeiten: Mathe, Zufall mit Seed, Easing, Tweens, Ereignisse.

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const remap = (v, a, b, c, d, doClamp = true) => {
  let t = invLerp(a, b, v);
  if (doClamp) t = clamp(t);
  return lerp(c, d, t);
};
export const smoothstep = (a, b, v) => {
  const t = clamp(invLerp(a, b, v));
  return t * t * (3 - 2 * t);
};
/** Bildratenunabhängiges Annähern: lambda = „Härte“ (größer = schneller). */
export const damp = (cur, target, lambda, dt) => lerp(cur, target, 1 - Math.exp(-lambda * dt));
/** Kürzeste Winkeldifferenz in Bogenmaß (-PI..PI). */
export const angleDiff = (a, b) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
export const dampAngle = (cur, target, lambda, dt) => cur + angleDiff(cur, target) * (1 - Math.exp(-lambda * dt));
export const sign = (v) => (v < 0 ? -1 : 1);
export const round = (v, n = 0) => {
  const f = 10 ** n;
  return Math.round(v * f) / f;
};

export const ease = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outQuart: (t) => 1 - (1 - t) ** 4,
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
  inBack: (t) => {
    const c1 = 1.70158;
    return (c1 + 1) * t * t * t - c1 * t * t;
  },
  outElastic: (t) => {
    if (t === 0 || t === 1) return t;
    return 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1;
  },
  outBounce: (t) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  },
};

/** Zufallsgenerator mit Seed (mulberry32). Für alles, was im Mehrspieler bei allen gleich sein muss. */
export class RNG {
  constructor(seed = 1) {
    this.s = (seed >>> 0) || 1;
  }
  next() {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a = 0, b = 1) {
    return a + (b - a) * this.next();
  }
  int(a, b) {
    return Math.floor(this.range(a, b + 1));
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p) {
    return this.next() < p;
  }
  sign() {
    return this.next() < 0.5 ? -1 : 1;
  }
  gauss() {
    // Box-Muller, Mittel 0, Streuung 1
    const u = Math.max(1e-9, this.next());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * this.next());
  }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  /** Unabhängiger Ableger, z. B. rng.fork('ringe'). */
  fork(tag = '') {
    return new RNG(hashStr(String(this.s) + ':' + tag));
  }
}

/** Stabiler 32-Bit-Hash einer Zeichenkette (FNV-1a). */
export function hashStr(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mischt zwei Seeds zu einem neuen. */
export const mixSeed = (a, b) => hashStr(a + '|' + b);

/**
 * Tween-Verwaltung. Jede Runde hat ihre eigene Instanz (this.tweens), sie wird beim Rundenende geleert.
 *   tweens.add({ dur: 0.6, delay: 0.2, ease: ease.outBack, onUpdate: (k) => ..., onDone: () => ... })
 *   tweens.wait(1.2, () => ...)
 */
export class Tweens {
  constructor() {
    this.list = [];
  }
  add(o) {
    const tw = { t: -(o.delay || 0), dur: Math.max(1e-4, o.dur ?? 0.5), ease: o.ease || ease.outCubic, onUpdate: o.onUpdate, onDone: o.onDone, dead: false };
    this.list.push(tw);
    return tw;
  }
  wait(sec, fn) {
    return this.add({ dur: sec, ease: ease.linear, onDone: fn });
  }
  /** Promise-Variante für Abläufe: await tweens.sleep(1) */
  sleep(sec) {
    return new Promise((res) => this.wait(sec, res));
  }
  update(dt) {
    const l = this.list;
    for (let i = 0; i < l.length; i++) {
      const tw = l[i];
      if (tw.dead) continue;
      tw.t += dt;
      if (tw.t < 0) continue;
      const k = Math.min(1, tw.t / tw.dur);
      if (tw.onUpdate) tw.onUpdate(tw.ease(k), k);
      if (k >= 1) {
        tw.dead = true;
        if (tw.onDone) tw.onDone();
      }
    }
    if (l.length > 64 || l.some((t) => t.dead)) this.list = l.filter((t) => !t.dead);
  }
  kill(tw) {
    if (tw) tw.dead = true;
  }
  clear() {
    this.list.length = 0;
  }
}

/** Minimaler Ereignisverteiler. */
export class Emitter {
  constructor() {
    this._h = new Map();
  }
  on(type, fn) {
    if (!this._h.has(type)) this._h.set(type, new Set());
    this._h.get(type).add(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) {
    this._h.get(type)?.delete(fn);
  }
  emit(type, data) {
    const set = this._h.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(data);
      } catch (e) {
        console.error('[Emitter]', type, e);
      }
    }
  }
}

/** Punkte (0..100) in Sterne (0..3). */
export const starsFor = (score) => (score >= 85 ? 3 : score >= 55 ? 2 : score >= 25 ? 1 : 0);

/** Zahl mit deutschem Tausenderpunkt. */
export const fmt = (n) => Math.round(n).toLocaleString('de-DE');

export const isTouch = () => typeof window !== 'undefined' && (('ontouchstart' in window) || navigator.maxTouchPoints > 0);

/** URL-Parameter als Objekt, z. B. ?runde=3&auto → { runde: '3', auto: '' } */
export function urlParams() {
  const out = {};
  if (typeof location === 'undefined') return out;
  for (const [k, v] of new URLSearchParams(location.search)) out[k] = v;
  return out;
}

export const store = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem('nm.' + key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem('nm.' + key, JSON.stringify(value));
    } catch {
      /* privater Modus: egal */
    }
  },
};
