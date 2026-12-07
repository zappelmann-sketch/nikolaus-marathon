// Rundenlader. Jede Runde liegt in einer eigenen Datei (Name siehe meta.js) und exportiert ihre Klasse als default.
// Fehlt die Datei oder ist sie kaputt, springt eine spielbare Platzhalter-Runde ein – das Spiel bleibt immer lauffähig.
import * as THREE from 'three';
import { META } from './meta.js';
import { Round } from '../round.js';
import { MAP } from '../../world/map.js';

const cache = new Map();
/** Nummern der Runden, für die gerade der Platzhalter läuft (für Tests). */
export const placeholders = new Set();

export async function loadRoundClass(nr) {
  if (cache.has(nr)) return cache.get(nr);
  const meta = META[nr];
  let cls = null;
  try {
    const mod = await import('./' + meta.file);
    cls = mod.default;
    if (typeof cls !== 'function') throw new Error('kein default-Export mit der Rundenklasse');
  } catch (e) {
    console.info('[Runde ' + nr + '] Platzhalter für', meta.file, '–', e.message);
    cls = placeholderFor(meta);
    placeholders.add(nr);
  }
  cls.meta = meta;
  cache.set(nr, cls);
  return cls;
}

/** Platzhalter als Notnagel, falls eine echte Runde beim Aufbau scheitert. */
export function placeholderFor(meta) {
  return class extends Placeholder { static meta = meta; };
}

class Placeholder extends Round {
  async build() {
    const { ctx } = this;
    const m = MAP.markets[this.meta.market];
    this.market = this.useMarket(this.meta.market);
    this.home = new THREE.Vector3(m.x, 12, m.z);
    this.sleigh.group.position.copy(this.home);
    ctx.cam.snap(new THREE.Vector3(m.x + 30, 26, m.z + 52), this.home, 50);
    this.need = 12; this.count = 0; this._auto = 0;
  }
  intro() {
    this.ctx.cam.move({ pos: new THREE.Vector3(this.home.x + 14, 17, this.home.z + 30), target: this.home, dur: 2 });
    return 2.2;
  }
  start() {
    this.ctx.ui.hint('Platzhalter-Runde: 12-mal tippen');
    this.ctx.ui.hud.objective(`0/${this.need}`);
  }
  onTap(p) {
    this.count++;
    this.score = Math.min(100, (this.count / this.need) * 100);
    this.ctx.ui.popup('+1', p, 'good');
    this.ctx.ui.hud.objective(`${this.count}/${this.need}`);
    this.ctx.audio.play('coin', { pitch: 1 + this.count * 0.04 });
    this.ctx.fx.stars(this.sleigh.group.position, 8);
    this.live(this.count / this.need);
    if (this.count >= this.need) this.finish(100 - this.timeFrac * 30, { comment: 'Platzhalter bezwungen.' });
  }
  frame(dt, time) {
    this.sleigh.group.position.y = this.home.y + Math.sin(time * 1.6) * 0.5;
    this.sleigh.group.rotation.y = time * 0.3;
    this.sleigh.state.cheer = this.finished ? 1 : 0;
  }
  autoplay(dt) {
    this._auto += dt;
    if (this._auto > 0.2) { this._auto = 0; this.onTap({ x: this.ctx.engine.size.w / 2, y: this.ctx.engine.size.h / 2 }); }
  }
  outro() {
    this.ctx.cam.move({ pos: new THREE.Vector3(this.home.x + 30, 26, this.home.z + 52), dur: 1.2 });
    return 1.2;
  }
}
