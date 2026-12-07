// Einheitliche Eingabe für Finger, Maus und Tastatur.
// Ereignisse: 'down' 'up' 'move' 'tap' 'swipe' 'key' 'hover' 'device'. Alle Koordinaten in CSS-Pixeln relativ zur Bühne.
//
// PC-Steuerung (Vertrag A):
//   W A S D und Pfeile  → axisX/axisY (-1..1) und je Tastendruck ein Wisch-Ereignis (onSwipe(dir, { key: true }))
//   Leertaste           → Booster, solange spaceBoost wahr ist (das Spiel setzt es in Runden mit Boost-Knopf);
//                         dort ist sie KEIN Finger und zählt nicht zu holding. Sonst wie Enter: Finger in der Bildmitte (p.key).
//   linke Maustaste     → Zeiger-Ereignisse wie ein Finger; die Mausposition steht auch ohne Taste in pointer.x/y ('hover').
//   device              → 'touch' | 'pc', wechselt mit der zuletzt benutzten Eingabeart (Ereignis 'device').
import { Emitter, isTouch } from './util.js';

const SWIPE_PX = 26;
const TAP_PX = 16;
const TAP_MS = 380;
const FINGER_KEYS = ['Space', 'Enter'];
const DIRS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' };

/** Startwert fürs Gerät: Handy und Tablet (grober Zeiger) = 'touch', alles mit Maus = 'pc'. */
function guessDevice() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'pc';
  const mq = (q) => { try { return window.matchMedia(q).matches; } catch { return false; } };
  if (mq('(pointer: coarse)')) return 'touch';
  return isTouch() && !mq('(any-pointer: fine)') ? 'touch' : 'pc';
}

export class Input extends Emitter {
  /** el: Element, das die Zeiger-Eingaben fürs Spiel abfängt (liegt über dem Canvas, unter den Knöpfen). */
  constructor(el) {
    super();
    this.el = el;
    this.enabled = true;
    /** Hauptzeiger (der erste aufgesetzte Finger): für Ziehen und Halten. */
    this.pointer = { down: false, id: -1, x: 0, y: 0, sx: 0, sy: 0, dx: 0, dy: 0, t0: 0, moved: 0 };
    this.active = new Map(); // alle aufgesetzten Finger: id → { x, y, sx, sy, t0, moved, swx, swy }
    this.keys = new Set();
    /** Tasten, die gerade als Finger wirken (Leertaste, Enter). */
    this.fingerKeys = new Set();
    /** Wahr (oder Funktion, die wahr liefert), solange die Leertaste den Booster zündet statt als Finger zu wirken. */
    this.spaceBoost = false;
    /** 'touch' oder 'pc' */
    this.device = guessDevice();
    this.w = 1; this.h = 1;
    this._bind();
  }

  /** true, solange irgendein Finger aufliegt, die Maustaste gedrückt oder Leertaste/Enter als Finger gehalten ist. */
  get holding() { return this.active.size > 0 || this.fingerKeys.size > 0; }
  /** Tastatur-Richtung -1..1 (Pfeile oder A/D bzw. W/S). */
  get axisX() { return (this.keys.has('ArrowRight') || this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('ArrowLeft') || this.keys.has('KeyA') ? 1 : 0); }
  get axisY() { return (this.keys.has('ArrowUp') || this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('ArrowDown') || this.keys.has('KeyS') ? 1 : 0); }
  /** Zeigerposition normiert: nx, ny in -1..1 (Mitte = 0, ny nach oben positiv). */
  get nx() { return (this.pointer.x / this.w) * 2 - 1; }
  get ny() { return -((this.pointer.y / this.h) * 2 - 1); }
  /** true am PC (Tastatur und Maus), false am Handy. */
  get pc() { return this.device === 'pc'; }

  /** Am Ende jeder Frame aufrufen. */
  endFrame() { this.pointer.dx = 0; this.pointer.dy = 0; }

  /** Eingabeart wechseln (meldet 'device', wenn sie sich ändert). */
  setDevice(d) {
    if (d !== 'pc' && d !== 'touch') return;
    if (d === this.device) return;
    this.device = d;
    this.emit('device', d);
  }

  _spaceIsBoost() { const f = this.spaceBoost; return typeof f === 'function' ? !!f() : !!f; }

  _pos(e) {
    const r = this.el.getBoundingClientRect();
    this.w = r.width || 1; this.h = r.height || 1;
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  _bind() {
    const el = this.el;
    // Eingabeart erkennen: überall auf der Seite, auch auf Knöpfen und Menüs
    window.addEventListener('pointerdown', (e) => this.setDevice(e.pointerType === 'mouse' ? 'pc' : 'touch'), { capture: true, passive: true });
    window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && (Math.abs(e.movementX) + Math.abs(e.movementY) > 0)) this.setDevice('pc'); }, { capture: true, passive: true });

    el.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* egal */ }
      const { x, y } = this._pos(e);
      const now = performance.now();
      this.active.set(e.pointerId, { x, y, sx: x, sy: y, t0: now, moved: 0, swx: x, swy: y });
      const p = this.pointer;
      if (!p.down) Object.assign(p, { down: true, id: e.pointerId, x, y, sx: x, sy: y, dx: 0, dy: 0, t0: now, moved: 0 });
      this.emit('down', { x, y, id: e.pointerId, primary: p.id === e.pointerId });
    });
    el.addEventListener('pointermove', (e) => {
      const a = this.active.get(e.pointerId);
      const { x, y } = this._pos(e);
      const p = this.pointer;
      if (!a) {
        // Maus ohne gedrückte Taste: Position trotzdem mitführen (für Zielen am PC)
        if (e.pointerType === 'mouse' && !p.down) { p.x = x; p.y = y; this.emit('hover', { x, y }); }
        return;
      }
      const dx = x - a.x, dy = y - a.y;
      a.moved += Math.abs(dx) + Math.abs(dy);
      a.x = x; a.y = y;
      const primary = p.id === e.pointerId;
      if (primary) { p.dx += dx; p.dy += dy; p.x = x; p.y = y; p.moved = a.moved; }
      this.emit('move', { x, y, dx, dy, id: e.pointerId, primary, sx: a.sx, sy: a.sy });
      // Wisch-Erkennung: nach jedem erkannten Wisch beginnt die Messung neu (mehrere Wische in einer Geste möglich)
      const wx = x - a.swx, wy = y - a.swy;
      if (Math.abs(wx) > SWIPE_PX || Math.abs(wy) > SWIPE_PX) {
        const dir = Math.abs(wx) > Math.abs(wy) ? (wx > 0 ? 'right' : 'left') : (wy > 0 ? 'down' : 'up');
        a.swx = x; a.swy = y; a.swiped = true;
        this.emit('swipe', { dir, x, y, id: e.pointerId });
      }
    });
    const up = (e) => {
      const a = this.active.get(e.pointerId);
      if (!a) return;
      this.active.delete(e.pointerId);
      const { x, y } = this._pos(e);
      const dt = performance.now() - a.t0;
      const p = this.pointer;
      const primary = p.id === e.pointerId;
      if (primary) {
        p.down = false; p.id = -1;
        // ein anderer Finger liegt noch auf: der wird zum Hauptzeiger
        const next = this.active.entries().next();
        if (!next.done) { const [id, o] = next.value; Object.assign(p, { down: true, id, x: o.x, y: o.y, sx: o.x, sy: o.y, t0: o.t0, moved: o.moved }); }
      }
      this.emit('up', { x, y, id: e.pointerId, primary, dt: dt / 1000, moved: a.moved });
      if (a.moved < TAP_PX && dt < TAP_MS && !a.swiped && e.type !== 'pointercancel') this.emit('tap', { x, y, id: e.pointerId });
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // iOS: Doppeltipp-Zoom und Gummiband-Scrollen verhindern
    el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    el.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

    window.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      const first = !this.keys.has(e.code);
      this.keys.add(e.code);
      if (!e.repeat) this.setDevice('pc');
      this.emit('keyraw', { code: e.code, key: e.key, down: true, repeat: e.repeat });
      if (!this.enabled || !first) return;
      const boost = e.code === 'Space' && this._spaceIsBoost();
      this.emit('key', { code: e.code, down: true, boost });
      const cx = this.w / 2, cy = this.h / 2;
      if (FINGER_KEYS.includes(e.code) && !boost) {
        this.fingerKeys.add(e.code);
        this.emit('down', { x: cx, y: cy, id: -2, primary: !this.pointer.down, key: true });
      }
      const dir = DIRS[e.code];
      if (dir) this.emit('swipe', { dir, x: cx, y: cy, id: -2, key: true });
    });
    window.addEventListener('keyup', (e) => {
      if (!this.keys.has(e.code)) return;
      this.keys.delete(e.code);
      const finger = this.fingerKeys.delete(e.code);
      if (!this.enabled) return;
      this.emit('key', { code: e.code, down: false });
      if (finger) {
        const cx = this.w / 2, cy = this.h / 2;
        this.emit('up', { x: cx, y: cy, id: -2, primary: !this.pointer.down, dt: 0.1, moved: 0, key: true });
        this.emit('tap', { x: cx, y: cy, id: -2, key: true });
      }
    });
    window.addEventListener('blur', () => { this.keys.clear(); this.fingerKeys.clear(); });
  }

  /** Für Tests und den Autopiloten: Eingaben künstlich auslösen. */
  fake(type, data) { this.emit(type, data); }
}
