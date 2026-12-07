// Basisklasse aller Runden. Eine Runde ist eine in sich geschlossene Mini-Szene mit eigener Mechanik.
//
// Lebenslauf (das Spiel ruft in dieser Reihenfolge auf):
//   new Runde(ctx) → await build() → intro() → start() → update(dt) je Frame … finish(punkte) → outro() → dispose()
//   frame(dt, time) läuft in JEDER Phase (Animationen, Kamera). this.tweens läuft ebenfalls in jeder Phase mit.
//   Vor build() hat das Spiel aufgeräumt: Stimmung zurückgesetzt (engine.moodReset), Schlitten zurückgesetzt (sleigh.reset),
//   Stadt vollständig sichtbar (city.focus()), HUD leer (ui.resetRound). Die Runde stellt nur ein, was sie braucht.
//
// Regeln für alle Runden:
//   - Alles Spielentscheidende (Positionen, Reihenfolgen, Zufall) kommt aus this.rng. Dann sehen im Mehrspieler alle dasselbe.
//     Math.random() ist nur für reine Zierde erlaubt (Partikel, Wackeln).
//   - Punkte sind immer 0..100 und hängen NUR von der eigenen Leistung ab (keine Platzierung einrechnen).
//   - Alle Objekte der Runde hängen unter this.group. dispose() der Basisklasse räumt sie ab.
//   - Der Helden-Schlitten ist ctx.world.sleigh. Die Runde setzt ihn selbst an seinen Platz.
import * as THREE from 'three';
import { Tweens, clamp } from '../core/util.js';
import { disposeTree } from '../core/build.js';

export class Round {
  /** In der Unterklasse überschreiben: static meta = META[n] */
  static meta = { nr: 0, id: 'r00', kind: 'markt', title: 'Runde', command: 'LOS!', hint: '', story: '', maxTime: 10 };

  constructor(ctx) {
    this.ctx = ctx;
    this.meta = this.constructor.meta;
    this.group = new THREE.Group();
    this.group.name = this.meta.id;
    this.tweens = new Tweens();
    /** Deterministischer Zufall dieser Runde (Seed = Spiel-Seed + Rundennummer). */
    this.rng = ctx.roundRng;
    /** Spielzeit in Sekunden, läuft nur während der Phase 'play'. */
    this.t = 0;
    /** 'build' | 'intro' | 'play' | 'outro' | 'done' (setzt das Spiel) */
    this.phase = 'build';
    /** Laufender Punktestand 0..100. finish() übernimmt ihn, wenn kein Wert übergeben wird. */
    this.score = 0;
    this.finished = false;
    this.detail = {};
    /** Der Helden-Schlitten (bleibt über alle Runden derselbe). */
    this.sleigh = ctx.world.sleigh;
    this._markets = [];
  }

  /**
   * Marktkulisse bauen und unter die Runde hängen. Wird automatisch animiert und am Rundenende abgeräumt.
   * id: 'mediapark' | 'dom' | 'altstadt' | 'hafen'. Rückgabe: market (siehe world/greybox.js → buildMarket).
   */
  useMarket(id, opts) {
    const m = this.ctx.world.buildMarket(id, this.ctx, opts);
    this.group.add(m.group);
    this._markets.push(m);
    return m;
  }

  /** Ruft das Spiel jede Frame auf. Nicht überschreiben – dafür gibt es update() und frame(). */
  tick(dt, time) {
    this.tweens.update(dt);
    for (const m of this._markets) m.update(dt, time);
    if (this.phase === 'play' && !this.finished) { this.t += dt; this.update(dt); }
    this.frame(dt, time);
  }

  // ── Von der Unterklasse zu füllen ──
  /** Szene aufbauen. Darf async sein. Kamera und Schlitten hier in die Ausgangslage bringen. */
  async build() {}
  /** Auftakt (Kamerafahrt, kleine Szene). Rückgabe: Dauer in Sekunden. Währenddessen steht die Ansage im Bild. */
  intro() { return 2.4; }
  /** Die Spielzeit beginnt. */
  start() {}
  /** Jede Frame während des Spiels. */
  update(dt) {}
  /** Jede Frame in jeder Phase: Animationen, Kamera, Schlitten. */
  frame(dt, time) {}
  /** Zeit abgelaufen, ohne dass finish() kam. Standard: aktuellen Punktestand werten. */
  timeUp() { this.finish(this.score); }
  /** Abgang nach dem Ende (Jubel, Kamerafahrt). Rückgabe: Dauer in Sekunden. */
  outro(score) { return 1.6; }
  /** Zusätzliches Aufräumen (Listener, Töne). Die Objekte unter this.group räumt die Basisklasse ab. */
  cleanup() {}
  /** Test-Autopilot: spielt die Runde ordentlich, aber nicht perfekt. Wird je Frame aufgerufen, wenn ?auto gesetzt ist. */
  autoplay(dt) {}

  // ── Eingaben, nur während 'play'. p = { x, y } in CSS-Pixeln ──
  onDown(p) {}
  onUp(p) {}
  onMove(p) {}
  onTap(p) {}
  onSwipe(dir, p) {}
  onKey(code, down) {}
  /** Der Spieler drückt den Boost-Knopf. Die Runde ruft selbst ctx.boost.use() auf. */
  onBoost() {}

  // ── Hilfen ──
  /** Runde beenden. score 0..100 (ohne Angabe: this.score). detail: frei, z. B. { comment: 'Volltreffer!', hits: 7 } */
  finish(score = this.score, detail = {}) {
    if (this.finished) return;
    this.finished = true;
    this.score = clamp(Math.round(score), 0, 100);
    this.detail = { ...this.detail, ...detail };
  }
  /** Zwischenstand an Mitspieler melden (gedrosselt). p = Fortschritt 0..1. extra z. B. { f: [s, ox, oy, v] } bei Flugrunden. */
  live(p, extra) {
    this.ctx.session.sendLive({ p: Math.round(clamp(p) * 100) / 100, sc: Math.round(this.score), ...extra });
  }
  get timeLeft() { return Math.max(0, this.meta.maxTime - this.t); }
  /** Bruchteil der verbrauchten Zeit 0..1 */
  get timeFrac() { return clamp(this.t / this.meta.maxTime); }

  dispose() {
    try { this.cleanup(); } catch (e) { console.error(e); }
    this.tweens.clear();
    for (const m of this._markets) { try { m.dispose(); } catch (e) { console.error(e); } }
    this._markets.length = 0;
    if (this.group.parent) this.group.parent.remove(this.group);
    disposeTree(this.group);
    this.phase = 'done';
  }
}
