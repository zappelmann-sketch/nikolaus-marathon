// Ton: alle Effekte, Dauerklänge und die Musik werden live synthetisiert (Web Audio API). Es gibt keine Tondateien.
//
//   audio.unlock()                       nach der ersten Nutzergeste aufrufen (Browser-Regel; darf mehrfach kommen)
//   audio.play(name, { vol, pitch })     einmaliger Effekt, Namen siehe SFX
//   audio.loop(name, on, { vol, pitch }) Dauerklang an/aus: 'wind' | 'winch' | 'gallop' | 'boost'; erneuter Aufruf mit on = true
//                                        führt vol/pitch weich nach (z. B. jede Frame mit dem Tempo)
//   audio.note(midi, { dur, vol, type }) heller Glockenspielton, sauber gestimmt (midi 60 = c', 69 = a' = 440 Hz)
//   audio.music(track, { intensity })    'title' | 'game' | 'finale' | null (aus); intensity 0..1 schaltet Schichten zu
//   audio.pause(on)                      alles anhalten/fortsetzen (Pause-Menü, Tab im Hintergrund)
//   audio.update(dt)                     jede Frame (Taktgeber für Musik und Hufgetrappel)
//   audio.muted = true/false             wird gespeichert (store 'muted') und greift sofort
// Unbekannte Namen werfen nie einen Fehler. Vor unlock() ist alles stumm und folgenlos.
//
// Mischung: Effekte → Effektbus, Dauerklänge → Schleifenbus, Musik → Musikbus (deutlich leiser) → gemeinsamer Hall →
// Summen-Kompressor → Begrenzer → Hauptregler. Nichts Schrilles: hohe Anteile sind gefiltert, Pegelspitzen begrenzt.
import { store } from './util.js';

export const SFX = ['tap', 'click', 'good', 'bad', 'perfect', 'coin', 'star', 'ring', 'ringMiss', 'whoosh', 'boost', 'bump', 'thud', 'pop',
  'splat', 'snow', 'jingle', 'bell', 'bellBig', 'cheer', 'aww', 'scream', 'squawk', 'splash', 'creak', 'launch', 'countdown', 'go', 'win', 'lose',
  'hoho', 'hat', 'muff', 'catch', 'drop', 'hit', 'miss', 'tick', 'unlock'];

export const LOOPS = ['wind', 'winch', 'gallop', 'boost'];
export const TRACKS = ['title', 'game', 'finale'];

const MASTER = 0.95; // hinter dem Begrenzer (−2,5 dB): Spitzen bleiben unter −2 dBFS
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const rnd = (a, b) => a + Math.random() * (b - a);
const clampNum = (v, a, b, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
// Vokal-Formanten (F1, F2, F3) für die Stimmen-Karikaturen
const VOWEL = { a: [800, 1150, 2900], e: [450, 1900, 2600], o: [450, 800, 2830], u: [325, 700, 2530] };

export class Audio {
  constructor() {
    this.ctx = null;
    this._muted = store.get('muted', false);
    this.loops = new Map();
    this.track = null;
    this._intensity = 0.5;
    this._paused = false;
    this._seqs = [];
    this._voices = 0;
    this._last = new Map();
    this._resumeAt = 0;
  }

  get muted() { return this._muted; }
  set muted(v) {
    this._muted = !!v;
    store.set('muted', this._muted);
    if (this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(this._muted ? 0 : MASTER, t, 0.015);
    }
  }

  // ───────────── Aufbau ─────────────
  unlock() {
    try {
      if (!this.ctx) {
        const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
        if (!AC) return;
        let ctx;
        try { ctx = new AC({ latencyHint: 'interactive' }); } catch { ctx = new AC(); }
        this._init(ctx);
        // iOS: ein stiller Puffer innerhalb der Geste schaltet die Ausgabe wirklich frei
        const b = ctx.createBuffer(1, 1, ctx.sampleRate), s = ctx.createBufferSource();
        s.buffer = b; s.connect(ctx.destination); s.start(0);
        ctx.onstatechange = () => { if (ctx.state !== 'running' && !this._paused) this._resumeAt = 0; };
      }
      if (!this._paused && this.ctx.state !== 'running' && this.ctx.resume) this.ctx.resume().catch(() => {});
      if (this.track && !this._seqs.some((q) => q.name === this.track && !q.dead)) this._startTrack(this.track);
    } catch (e) { console.warn('[Ton] nicht verfügbar:', e && e.message); }
  }

  /** Klanggraph auf einem gegebenen Kontext aufbauen (auch OfflineAudioContext für Prüfungen). */
  _init(ctx) {
    this.ctx = ctx;
    this._offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.master = g(this._muted ? 0 : MASTER);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.25;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -2.5; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1;
    // sanfte Höhenbremse auf der Summe (Handylautsprecher, nichts Schrilles)
    const tone = ctx.createBiquadFilter(); tone.type = 'highshelf'; tone.frequency.value = 6500; tone.gain.value = -4;
    this.pre = g(1);
    this.pre.connect(tone); tone.connect(comp); comp.connect(lim); lim.connect(this.master); this.master.connect(ctx.destination);
    // Mischung (gemessen mit tools/netz/audio-test.mjs): Musik liegt typisch gut 6 dB unter dem lautesten Moment der Effekte
    this.sfx = g(1.25); this.sfx.connect(this.pre);
    this.loopBus = g(0.75); this.loopBus.connect(this.pre);
    this.musicBus = g(0.13); this.musicBus.connect(this.pre);
    // gemeinsamer Hall (erzeugte Impulsantwort)
    this.verb = ctx.createConvolver();
    this.verb.buffer = this._impulse(2.2);
    this.verbSend = g(1); this.verbRet = g(0.32);
    this.verbSend.connect(this.verb); this.verb.connect(this.verbRet); this.verbRet.connect(this.pre);
    // Rauschen (weiß) für Wind, Schnee, Wasser, Schellen
    const len = Math.floor(ctx.sampleRate * 2);
    this._noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this._noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  _impulse(sec) {
    const ctx = this.ctx, rate = ctx.sampleRate, len = Math.floor(rate * sec);
    const buf = ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / rate;
        lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.4 * (t / sec)); // wird nach hinten dunkler
        d[i] = t < 0.012 ? 0 : lp * Math.exp(-t * 3.1) * 0.6;
      }
    }
    return buf;
  }

  get _ok() { return !!this.ctx && !this._muted; }

  // ───────────── Bausteine ─────────────
  _gain(v = 0) { const n = this.ctx.createGain(); n.gain.value = v; return n; }
  _filter(type, f, q = 0.7) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  _osc(type, f) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; return o; }
  _noiseSrc() { const s = this.ctx.createBufferSource(); s.buffer = this._noiseBuf; s.loop = true; return s; }

  /** Anschlag-Hüllkurve: in a Sekunden auf peak, dann exponentiell in d Sekunden ausklingen. */
  _ad(param, t, peak, a, d) {
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(Math.max(0.0002, peak), t + a);
    param.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  /** Quelle starten und zählen (Schutz gegen zu viele gleichzeitige Stimmen). */
  _run(src, t, end) {
    this._voices++;
    src.onended = () => { this._voices--; };
    src.start(t);
    src.stop(end);
  }

  /** Einfacher Ton mit optionalem Gleiten und Filter. */
  _tone({ type = 'sine', f, f2 = 0, t, a = 0.005, d = 0.2, vol = 0.3, out = this.sfx, lp = 0, send = 0, curve = 'exp' }) {
    const o = this._osc(type, f), gn = this._gain(0);
    if (f2) {
      if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + a + d);
      else o.frequency.linearRampToValueAtTime(Math.max(20, f2), t + a + d);
    }
    let node = o;
    if (lp) { const fl = this._filter('lowpass', lp, 0.7); o.connect(fl); node = fl; }
    node.connect(gn);
    gn.connect(out);
    if (send) { const s = this._gain(send); gn.connect(s); s.connect(this.verbSend); }
    this._ad(gn.gain, t, vol, a, d);
    this._run(o, t, t + a + d + 0.05);
    return { o, gn };
  }

  /** Gefiltertes Rauschen mit Hüllkurve; f2 = Zielfrequenz des Filters (Sweep). */
  _noise({ t, a = 0.005, d = 0.2, vol = 0.3, type = 'bandpass', f = 1000, f2 = 0, q = 1, out = this.sfx, send = 0 }) {
    const s = this._noiseSrc(), fl = this._filter(type, f, q), gn = this._gain(0);
    if (f2) fl.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t + a + d);
    s.connect(fl); fl.connect(gn); gn.connect(out);
    if (send) { const sg = this._gain(send); gn.connect(sg); sg.connect(this.verbSend); }
    this._ad(gn.gain, t, vol, a, d);
    this._voices++;
    s.onended = () => { this._voices--; };
    s.start(t, Math.random() * 1.5);
    s.stop(t + a + d + 0.05);
    return { s, fl, gn };
  }

  /** Glocke aus Teiltönen [Verhältnis, Lautstärke, Ausklang-Faktor]. */
  _bell(f, t, { vol = 0.3, decay = 1, partials, out = this.sfx, send = 0.25, strike = 0.15 } = {}) {
    const P = partials || [[1, 1, 1], [2, 0.32, 0.55], [3, 0.12, 0.35], [4.07, 0.08, 0.08], [5.43, 0.05, 0.05]];
    const gn = this._gain(1);
    gn.connect(out);
    if (send) { const sg = this._gain(send); gn.connect(sg); sg.connect(this.verbSend); }
    for (const [r, amp, dk] of P) {
      const fr = f * r;
      if (fr > 12000) continue;
      const o = this._osc('sine', fr), g = this._gain(0);
      o.connect(g); g.connect(gn);
      this._ad(g.gain, t, vol * amp, 0.002, Math.max(0.03, decay * dk));
      this._run(o, t, t + decay * dk + 0.08);
    }
    if (strike) this._noise({ t, a: 0.001, d: 0.025, vol: vol * strike, type: 'bandpass', f: Math.min(9000, f * 3), q: 1.5, out: gn });
  }

  /** Stimme durch Formantfilter (für Jubel, Aufschrei, „Ho ho“, Hans Muff). */
  _voice({ t, f, f2, dur, vowel = 'a', vowel2, vol = 0.2, vib = 0, vibRate = 6, type = 'sawtooth', out = this.sfx, a = 0.04, lp = 3200, send = 0.1, bend }) {
    const ctx = this.ctx;
    const o = this._osc(type, f);
    if (bend) o.frequency.setValueCurveAtTime(bend.map((k) => f * k), t, dur);
    else if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    if (vib) {
      const l = this._osc('sine', vibRate), lg = this._gain(f * vib);
      l.connect(lg); lg.connect(o.frequency);
      this._run(l, t, t + dur + 0.1);
    }
    const sum = this._gain(1), env = this._gain(0), low = this._filter('lowpass', lp, 0.5);
    const F = VOWEL[vowel] || VOWEL.a, F2 = VOWEL[vowel2 || vowel] || F;
    const amps = [1, 0.55, 0.22];
    for (let i = 0; i < 3; i++) {
      const bp = this._filter('bandpass', F[i], i === 0 ? 6 : 9);
      if (F2 !== F) bp.frequency.linearRampToValueAtTime(F2[i], t + dur);
      const ga = this._gain(amps[i] * (i === 0 ? 2.2 : 3));
      o.connect(bp); bp.connect(ga); ga.connect(sum);
    }
    sum.connect(low); low.connect(env); env.connect(out);
    if (send) { const sg = this._gain(send); env.connect(sg); sg.connect(this.verbSend); }
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(vol, t + a);
    env.gain.setValueAtTime(vol, t + Math.max(a, dur - 0.12));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    this._run(o, t, t + dur + 0.05);
    return { o, env };
  }

  // ───────────── Einmalige Effekte ─────────────
  play(name, { vol = 1, pitch = 1 } = {}) {
    if (!this._ok || this.ctx.state === 'closed') return;
    const fn = this._sfx[name];
    if (!fn) return;
    if (this._voices > 260) return; // Notbremse bei Dauerfeuer (zählt Musik mit)
    const t0 = this.ctx.currentTime;
    // gleiche Klänge im selben Augenblick nicht stapeln (Dauerfeuer klingt sonst nach Kreissäge)
    const last = this._last.get(name);
    if (last != null && t0 - last < 0.03) return;
    this._last.set(name, t0);
    try { fn.call(this, t0 + 0.005, clampNum(vol, 0, 3, 1) * (SFX_GAIN[name] || 1), clampNum(pitch, 0.25, 4, 1)); } catch (e) { console.warn('[Ton]', name, e && e.message); }
  }

  get _sfx() { return SFX_IMPL; }

  /** Heller Glockenspielton, sauber gestimmt. type: 'triangle' (Standard, Glockenspiel), 'sine' (weich), 'square' (hell, Glöckchen). */
  note(midi, { dur = 0.4, vol = 1, type = 'triangle' } = {}) {
    if (!this._ok) return;
    const m = clampNum(midi, 24, 108, 72);
    const f = mtof(m), t = this.ctx.currentTime + 0.005, v = clampNum(vol, 0, 3, 1);
    const d = clampNum(dur, 0.05, 6, 0.4);
    const parts = type === 'sine' ? [[1, 1, 1], [2, 0.12, 0.4]]
      : type === 'square' ? [[1, 1, 1], [2, 0.45, 0.6], [3, 0.25, 0.4], [4, 0.12, 0.25], [6.2, 0.06, 0.06]]
        : [[1, 1, 1], [2, 0.28, 0.5], [3, 0.1, 0.3], [4.07, 0.06, 0.06]];
    this._bell(f, t, { vol: 0.32 * v, decay: Math.max(0.35, d * 2.2), partials: parts, send: 0.3, strike: 0.12 });
  }

  // ───────────── Dauerklänge ─────────────
  loop(name, on, { vol = 1, pitch = 1 } = {}) {
    if (!this.ctx) return;
    const cur = this.loops.get(name);
    const v = clampNum(vol, 0, 3, 1), p = clampNum(pitch, 0.2, 5, 1);
    if (!on) {
      if (cur) { this.loops.delete(name); try { cur.stop(); } catch { /* egal */ } }
      return;
    }
    if (cur) { try { cur.set(v, p); } catch { /* egal */ } return; }
    const make = LOOP_IMPL[name];
    if (!make || this._muted) return;
    try {
      const l = make.call(this, v, p);
      if (l) this.loops.set(name, l);
    } catch (e) { console.warn('[Ton] Schleife', name, e && e.message); }
  }

  /** Gemeinsames Gerüst einer Schleife: Ausgang mit weichem Ein- und Ausblenden. */
  _loopShell(level, fadeIn = 0.25) {
    const t = this.ctx.currentTime;
    const out = this._gain(0);
    out.connect(this.loopBus);
    out.gain.setValueAtTime(0, t);
    out.gain.setTargetAtTime(level, t, fadeIn / 3);
    const srcs = [];
    const shell = {
      out, srcs, level,
      fade: (lv) => out.gain.setTargetAtTime(lv, this.ctx.currentTime, 0.08),
      stop: () => {
        const n = this.ctx.currentTime;
        out.gain.cancelScheduledValues(n);
        out.gain.setTargetAtTime(0, n, 0.09);
        for (const s of srcs) { try { s.stop(n + 0.6); } catch { /* egal */ } }
        shell.dead = true;
        setTimeout(() => { try { out.disconnect(); } catch { /* egal */ } }, 1500);
      },
    };
    return shell;
  }

  // ───────────── Musik ─────────────
  music(track, { intensity } = {}) {
    if (intensity != null) this._intensity = clampNum(intensity, 0, 1, 0.5);
    if (track != null && !SONGS[track]) return;
    this.track = track || null;
    if (!this.ctx) return;
    const cur = this._seqs.find((q) => !q.dead);
    if (cur && cur.name === track) { this._layers(cur); return; }
    for (const q of this._seqs) if (!q.dead) this._stopSeq(q, 0.9);
    if (track) this._startTrack(track);
  }

  _startTrack(name) {
    if (!this.ctx || !SONGS[name]) return;
    for (const q of this._seqs) if (!q.dead && q.name !== name) this._stopSeq(q, 0.9);
    if (this._seqs.some((q) => !q.dead && q.name === name)) return;
    const song = SONGS[name];
    const t = this.ctx.currentTime;
    const out = this._gain(0);
    out.connect(this.musicBus);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(1, t + 0.7);
    const layers = [0, 1, 2, 3].map(() => { const g = this._gain(0); g.connect(out); return g; });
    const seq = { name, song, out, layers, step: 0, next: t + 0.08, stepDur: 60 / song.bpm / 4, dead: false, on: [true, false, false, false] };
    this._seqs.push(seq);
    this._layers(seq, true);
  }

  /** Schichten nach intensity zu- oder abschalten (weich über etwa einen Takt). */
  _layers(seq, instant = false) {
    const k = seq.song.layers(this._intensity);
    const t = this.ctx.currentTime;
    seq.layers.forEach((g, i) => {
      seq.on[i] = k[i] > 0;
      g.gain.cancelScheduledValues(t);
      if (instant) g.gain.setValueAtTime(k[i], t);
      else g.gain.setTargetAtTime(k[i], t, 0.6);
    });
  }

  _stopSeq(q, fade) {
    const t = this.ctx.currentTime;
    q.dead = true;
    q.out.gain.cancelScheduledValues(t);
    q.out.gain.setValueAtTime(q.out.gain.value, t);
    q.out.gain.linearRampToValueAtTime(0, t + fade);
    setTimeout(() => { try { q.out.disconnect(); } catch { /* egal */ } }, (fade + 4) * 1000);
  }

  pause(on) {
    this._paused = !!on;
    if (!this.ctx) return;
    try {
      if (on) { if (this.ctx.suspend) this.ctx.suspend().catch(() => {}); } else if (this.ctx.resume) this.ctx.resume().catch(() => {});
    } catch { /* egal */ }
  }

  /** Jede Frame: Musik und Hufgetrappel vorausplanen (taktgenau über die Uhr des AudioContext). */
  update() {
    const ctx = this.ctx;
    if (!ctx) return;
    // iOS kann den Kontext unterbrechen ('interrupted') – ohne Pause von uns sanft wieder aufnehmen
    if (!this._offline && ctx.state !== 'running' && !this._paused && ctx.resume) {
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      if (now - this._resumeAt > 1000) { this._resumeAt = now; ctx.resume().catch(() => {}); }
      return;
    }
    const t = ctx.currentTime, ahead = t + 0.25;
    for (const q of this._seqs) {
      if (q.dead) continue;
      if (q.next < t - 0.1) { const skip = Math.ceil((t - q.next) / q.stepDur); q.step += skip; q.next += skip * q.stepDur; }
      while (q.next < ahead) {
        if (!this._muted) { try { q.song.step.call(this, q, q.step, q.next); } catch (e) { console.warn('[Ton] Musik', e && e.message); q.dead = true; break; } }
        q.step++;
        q.next += q.stepDur;
      }
    }
    if (this._seqs.length > 4) this._seqs = this._seqs.filter((q) => !q.dead).concat(this._seqs.filter((q) => q.dead).slice(-2));
    for (const l of this.loops.values()) if (l.tick) { try { l.tick(t, ahead); } catch { /* egal */ } }
  }

  // ───────────── Instrumente der Musik ─────────────
  _iBell(midi, t, dur, vol, out) { this._bell(mtof(midi), t, { vol, decay: dur, partials: [[1, 1, 1], [2, 0.25, 0.5], [3, 0.08, 0.3], [4.07, 0.05, 0.05]], out, send: 0.22, strike: 0.08 }); }
  _iPluck(midi, t, dur, vol, out) {
    const f = mtof(midi);
    const o = this._osc('triangle', f), o2 = this._osc('sine', f), lp = this._filter('lowpass', f * 6, 0.9), g = this._gain(0);
    lp.frequency.setValueAtTime(f * 8, t);
    lp.frequency.exponentialRampToValueAtTime(f * 1.5, t + dur * 0.6);
    o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(out);
    this._ad(g.gain, t, vol, 0.004, dur);
    this._run(o, t, t + dur + 0.05);
    this._run(o2, t, t + dur + 0.05);
  }
  _iPad(midis, t, dur, vol, out) {
    const lp = this._filter('lowpass', 900, 0.5), g = this._gain(0);
    lp.connect(g); g.connect(out);
    const sg = this._gain(0.35); g.connect(sg); sg.connect(this.verbSend);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.35, dur * 0.3));
    g.gain.setValueAtTime(vol, t + dur * 0.75);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.15);
    for (const m of midis) {
      for (const det of [-6, 6]) {
        const o = this._osc('sawtooth', mtof(m));
        o.detune.value = det;
        const og = this._gain(0.18);
        o.connect(og); og.connect(lp);
        this._run(o, t, t + dur + 0.2);
      }
    }
  }
  _iJingle(t, vol, out) {
    // Schlittenschellen: kurzes, helles Rasseln aus Rauschen und zwei Metallteiltönen
    this._noise({ t, a: 0.002, d: 0.06, vol: vol * 0.7, type: 'bandpass', f: 6500, q: 2.2, out });
    for (const f of [3900, 5300]) this._tone({ type: 'sine', f: f * rnd(0.98, 1.02), t: t + rnd(0, 0.01), a: 0.001, d: 0.05, vol: vol * 0.18, out });
  }
  _iKick(t, vol, out) { this._tone({ type: 'sine', f: 130, f2: 42, t, a: 0.002, d: 0.16, vol, out }); }
  _iClap(t, vol, out) {
    this._noise({ t, a: 0.001, d: 0.09, vol, type: 'bandpass', f: 1700, q: 0.9, out });
    this._noise({ t: t + 0.012, a: 0.001, d: 0.05, vol: vol * 0.6, type: 'bandpass', f: 2300, q: 1.2, out });
  }
  _iHat(t, vol, out) { this._noise({ t, a: 0.001, d: 0.03, vol, type: 'highpass', f: 7500, q: 0.7, out }); }
}

// Feinabgleich einzelner Effekte: kurze Spiel-Rückmeldungen müssen auch über der Musik klar hörbar sein
const SFX_GAIN = { hit: 1.6, miss: 1.5, bump: 1.6, splat: 1.5, countdown: 1.6, drop: 1.5, coin: 1.4, bad: 1.3, whoosh: 1.3, jingle: 1.4, pop: 1.5, snow: 1.4 };

// ───────────── Effekte (this = Audio, t = Startzeit, v = Lautstärke, p = Tonhöhenfaktor) ─────────────
const SFX_IMPL = {
  tap(t, v, p) {
    this._tone({ type: 'sine', f: 1100 * p, f2: 800 * p, t, a: 0.002, d: 0.045, vol: 0.16 * v });
    this._noise({ t, a: 0.001, d: 0.015, vol: 0.05 * v, f: 3000 * p, q: 2 });
  },
  click(t, v, p) {
    this._tone({ type: 'triangle', f: 760 * p, f2: 620 * p, t, a: 0.001, d: 0.05, vol: 0.2 * v });
    this._tone({ type: 'sine', f: 1900 * p, t, a: 0.001, d: 0.02, vol: 0.07 * v });
  },
  good(t, v, p) {
    this._bell(mtof(81) * p, t, { vol: 0.2 * v, decay: 0.45, send: 0.2 });
    this._bell(mtof(88) * p, t + 0.07, { vol: 0.22 * v, decay: 0.6, send: 0.25 });
  },
  perfect(t, v, p) {
    [84, 88, 91, 96].forEach((m, i) => this._bell(mtof(m) * p, t + i * 0.055, { vol: (0.16 + i * 0.02) * v, decay: 0.5 + i * 0.15, send: 0.3 }));
    this._noise({ t: t + 0.18, a: 0.05, d: 0.4, vol: 0.035 * v, type: 'bandpass', f: 7000, q: 3, send: 0.3 });
  },
  bad(t, v, p) {
    this._tone({ type: 'square', f: 196 * p, f2: 147 * p, t, a: 0.006, d: 0.26, vol: 0.16 * v, lp: 900 });
    this._tone({ type: 'sine', f: 98 * p, f2: 80 * p, t, a: 0.006, d: 0.22, vol: 0.18 * v });
  },
  miss(t, v, p) {
    this._tone({ type: 'sine', f: 520 * p, f2: 260 * p, t, a: 0.004, d: 0.2, vol: 0.16 * v });
    this._noise({ t, a: 0.02, d: 0.16, vol: 0.06 * v, type: 'bandpass', f: 1400 * p, f2: 500 * p, q: 1 });
  },
  coin(t, v, p) {
    this._tone({ type: 'square', f: mtof(83) * p, t, a: 0.002, d: 0.07, vol: 0.09 * v, lp: 3500 });
    this._tone({ type: 'square', f: mtof(88) * p, t: t + 0.07, a: 0.002, d: 0.28, vol: 0.09 * v, lp: 3500, send: 0.15 });
  },
  star(t, v, p) {
    [79, 84, 88, 91, 96].forEach((m, i) => this._bell(mtof(m) * p, t + i * 0.035, { vol: 0.12 * v, decay: 0.35 + i * 0.08, send: 0.35 }));
  },
  catch(t, v, p) {
    this._tone({ type: 'sine', f: 380 * p, f2: 760 * p, t, a: 0.003, d: 0.07, vol: 0.2 * v });
    this._bell(mtof(86) * p, t + 0.04, { vol: 0.16 * v, decay: 0.4, send: 0.2 });
  },
  unlock(t, v, p) {
    [72, 76, 79, 84, 88].forEach((m, i) => this._bell(mtof(m) * p, t + i * 0.06, { vol: 0.15 * v, decay: 0.7, send: 0.35 }));
    this._tone({ type: 'triangle', f: 300 * p, f2: 1200 * p, t, a: 0.05, d: 0.3, vol: 0.06 * v, lp: 2500 });
    this._iJingle(t + 0.3, 0.25 * v, this.sfx);
  },
  ring(t, v, p) {
    this._bell(mtof(84) * p, t, { vol: 0.2 * v, decay: 0.9, send: 0.4 });
    this._bell(mtof(91) * p, t + 0.02, { vol: 0.15 * v, decay: 0.8, send: 0.4 });
    this._noise({ t, a: 0.01, d: 0.25, vol: 0.05 * v, type: 'bandpass', f: 2500, f2: 5000, q: 1.5 });
  },
  ringMiss(t, v, p) {
    this._bell(mtof(55) * p, t, { vol: 0.2 * v, decay: 0.5, send: 0.1, partials: [[1, 1, 1], [2.02, 0.4, 0.5], [3.1, 0.2, 0.3]] });
    this._bell(mtof(56) * p, t + 0.01, { vol: 0.12 * v, decay: 0.45, send: 0.1, partials: [[1, 1, 1], [2.5, 0.3, 0.4]] });
  },
  whoosh(t, v, p) {
    this._noise({ t, a: 0.12, d: 0.3, vol: 0.22 * v, type: 'bandpass', f: 500 * p, f2: 2600 * p, q: 1.2 });
    this._noise({ t: t + 0.1, a: 0.05, d: 0.25, vol: 0.12 * v, type: 'bandpass', f: 2200 * p, f2: 700 * p, q: 1.5 });
  },
  boost(t, v, p) {
    this._noise({ t, a: 0.05, d: 0.6, vol: 0.25 * v, type: 'bandpass', f: 300 * p, f2: 2400 * p, q: 0.9 });
    this._tone({ type: 'sawtooth', f: 90 * p, f2: 420 * p, t, a: 0.04, d: 0.5, vol: 0.14 * v, lp: 1200 });
    this._iJingle(t + 0.05, 0.3 * v, this.sfx);
  },
  launch(t, v, p) {
    this._iKick(t, 0.5 * v, this.sfx);
    this._noise({ t, a: 0.08, d: 0.9, vol: 0.24 * v, type: 'bandpass', f: 250 * p, f2: 3000 * p, q: 0.8 });
    this._tone({ type: 'sawtooth', f: 70 * p, f2: 360 * p, t, a: 0.06, d: 0.8, vol: 0.12 * v, lp: 900 });
    for (let i = 0; i < 4; i++) this._iJingle(t + 0.15 + i * 0.09, 0.28 * v, this.sfx);
    [79, 83, 86].forEach((m, i) => this._bell(mtof(m) * p, t + 0.3 + i * 0.08, { vol: 0.12 * v, decay: 0.6, send: 0.3 }));
  },
  bump(t, v, p) {
    this._tone({ type: 'sine', f: 150 * p, f2: 70 * p, t, a: 0.003, d: 0.14, vol: 0.32 * v });
    this._noise({ t, a: 0.002, d: 0.05, vol: 0.08 * v, type: 'lowpass', f: 900 * p, q: 0.7 });
  },
  thud(t, v, p) {
    this._tone({ type: 'sine', f: 95 * p, f2: 45 * p, t, a: 0.004, d: 0.28, vol: 0.4 * v });
    this._noise({ t, a: 0.003, d: 0.12, vol: 0.14 * v, type: 'lowpass', f: 600 * p, q: 0.7 });
  },
  hit(t, v, p) {
    this._noise({ t, a: 0.001, d: 0.09, vol: 0.22 * v, type: 'bandpass', f: 1500 * p, q: 0.9 });
    this._tone({ type: 'sine', f: 210 * p, f2: 95 * p, t, a: 0.002, d: 0.12, vol: 0.3 * v });
  },
  drop(t, v, p) {
    this._tone({ type: 'sine', f: 880 * p, f2: 220 * p, t, a: 0.004, d: 0.3, vol: 0.18 * v });
    this._tone({ type: 'triangle', f: 1320 * p, f2: 330 * p, t, a: 0.004, d: 0.22, vol: 0.05 * v });
  },
  pop(t, v, p) {
    this._tone({ type: 'sine', f: 420 * p, f2: 1250 * p, t, a: 0.001, d: 0.06, vol: 0.24 * v });
    this._noise({ t, a: 0.001, d: 0.02, vol: 0.06 * v, type: 'highpass', f: 2000, q: 0.7 });
  },
  splat(t, v, p) {
    this._noise({ t, a: 0.003, d: 0.2, vol: 0.28 * v, type: 'lowpass', f: 1400 * p, f2: 300 * p, q: 2 });
    this._tone({ type: 'sine', f: 160 * p, f2: 60 * p, t, a: 0.003, d: 0.15, vol: 0.25 * v });
  },
  snow(t, v, p) {
    // Schneeball trifft: weiches Knirschen plus dumpfer Schlag
    this._noise({ t, a: 0.002, d: 0.13, vol: 0.22 * v, type: 'bandpass', f: 2600 * p, f2: 1200 * p, q: 0.8 });
    this._noise({ t: t + 0.015, a: 0.002, d: 0.08, vol: 0.12 * v, type: 'bandpass', f: 4200 * p, q: 1.5 });
    this._tone({ type: 'sine', f: 180 * p, f2: 90 * p, t, a: 0.002, d: 0.1, vol: 0.2 * v });
  },
  splash(t, v, p) {
    this._noise({ t, a: 0.01, d: 0.6, vol: 0.24 * v, type: 'highpass', f: 900 * p, f2: 2400 * p, q: 0.6, send: 0.15 });
    this._noise({ t, a: 0.003, d: 0.12, vol: 0.18 * v, type: 'lowpass', f: 700 * p, q: 0.8 });
    for (let i = 0; i < 6; i++) this._tone({ type: 'sine', f: rnd(700, 1500) * p, f2: rnd(1600, 2600) * p, t: t + 0.08 + rnd(0, 0.4), a: 0.002, d: 0.04, vol: 0.05 * v });
  },
  jingle(t, v, p) {
    for (let i = 0; i < 7; i++) this._iJingle(t + i * 0.045 + rnd(0, 0.015), (0.32 - i * 0.025) * v, this.sfx);
    this._bell(mtof(93) * p, t, { vol: 0.06 * v, decay: 0.4, send: 0.25 });
  },
  bell(t, v, p) {
    // Glöckchen
    this._bell(mtof(91) * p, t, { vol: 0.2 * v, decay: 1.1, send: 0.35, partials: [[1, 1, 1], [2.32, 0.35, 0.5], [4.25, 0.18, 0.3], [6.1, 0.08, 0.15]] });
  },
  bellBig(t, v, p) {
    // tiefe Domglocke: Summton, Prime, kleine Terz, Quinte, Oktave (Nominal) und obere Teiltöne, langer Ausklang
    const f = 98 * p;
    const P = [[0.5, 0.55, 6.5], [1, 0.45, 4.5], [1.003, 0.2, 4.2], [1.19, 0.4, 3.8], [1.5, 0.22, 2.8], [2, 0.5, 3.2], [2.003, 0.2, 3.0], [2.5, 0.16, 1.8], [2.66, 0.14, 1.6], [3.01, 0.18, 1.4], [4.02, 0.1, 0.9], [5.3, 0.06, 0.6]];
    this._bell(f, t, { vol: 0.24 * v, decay: 1.3, partials: P, send: 0.6, strike: 0.25 });
    this._noise({ t, a: 0.001, d: 0.12, vol: 0.12 * v, type: 'lowpass', f: 1800, q: 0.8, send: 0.4 });
  },
  cheer(t, v, p) {
    for (let i = 0; i < 6; i++) {
      const f = rnd(190, 330) * p;
      this._voice({ t: t + rnd(0, 0.12), f, dur: rnd(0.75, 1.0), bend: [1, 1.12, 1.18, 1.1, 1.05], vowel: i % 2 ? 'e' : 'a', vowel2: 'a', vol: 0.06 * v, vib: 0.03, vibRate: rnd(5, 7), lp: 3000 });
    }
    for (let i = 0; i < 14; i++) this._noise({ t: t + rnd(0, 0.9), a: 0.001, d: 0.03, vol: 0.06 * v, type: 'bandpass', f: rnd(1200, 2400), q: 1.2 });
  },
  aww(t, v, p) {
    for (let i = 0; i < 5; i++) {
      const f = rnd(270, 360) * p;
      this._voice({ t: t + rnd(0, 0.08), f, dur: rnd(0.8, 1.0), bend: [1, 1.04, 0.92, 0.8, 0.72], vowel: 'a', vowel2: 'o', vol: 0.065 * v, vib: 0.02, vibRate: 5, lp: 2600 });
    }
  },
  scream(t, v, p) {
    // kurzer, komischer Aufschrei einer Gruppe – mittlere Tonlage, gefiltert, nicht schrill
    for (let i = 0; i < 5; i++) {
      const f = rnd(330, 520) * p;
      this._voice({ t: t + rnd(0, 0.06), f, dur: rnd(0.5, 0.65), bend: [0.9, 1.12, 1.08, 0.95, 0.7], vowel: 'a', vowel2: 'a', vol: 0.06 * v, vib: 0.05, vibRate: rnd(7, 9), lp: 2400, a: 0.02 });
    }
  },
  squawk(t, v, p) {
    for (let k = 0; k < 2; k++) {
      const tt = t + k * 0.16;
      const o = this._osc('sawtooth', 1700 * p), m = this._osc('sine', 95), mg = this._gain(380 * p);
      o.frequency.setValueAtTime(1500 * p, tt);
      o.frequency.linearRampToValueAtTime(2300 * p, tt + 0.04);
      o.frequency.linearRampToValueAtTime(1800 * p, tt + 0.11);
      m.connect(mg); mg.connect(o.frequency);
      const bp = this._filter('bandpass', 2400 * p, 2.2), lp = this._filter('lowpass', 4500, 0.7), g = this._gain(0);
      o.connect(bp); bp.connect(lp); lp.connect(g); g.connect(this.sfx);
      this._ad(g.gain, tt, 0.22 * v, 0.008, 0.11);
      this._run(o, tt, tt + 0.14);
      this._run(m, tt, tt + 0.14);
    }
  },
  creak(t, v, p) {
    // Kranseil: Haft-Gleit-Knarzen (unregelmäßige Impulsfolge durch Holz-Resonanzen)
    const dur = 0.6;
    const o = this._osc('sawtooth', 38 * p);
    const curve = new Float32Array(16);
    for (let i = 0; i < 16; i++) curve[i] = (38 + Math.sin(i * 0.9) * 10 + rnd(-6, 6) + i * 1.5) * p;
    o.frequency.setValueCurveAtTime(curve, t, dur);
    const b1 = this._filter('bandpass', 720 * p, 5), b2 = this._filter('bandpass', 1500 * p, 7), g = this._gain(0);
    o.connect(b1); o.connect(b2); b1.connect(g); b2.connect(g); g.connect(this.sfx);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5 * v, t + 0.08);
    g.gain.setValueAtTime(0.5 * v, t + dur - 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    this._run(o, t, t + dur + 0.05);
  },
  countdown(t, v, p) {
    this._tone({ type: 'sine', f: 880 * p, t, a: 0.003, d: 0.16, vol: 0.2 * v });
    this._tone({ type: 'sine', f: 1760 * p, t, a: 0.003, d: 0.06, vol: 0.05 * v });
  },
  go(t, v, p) {
    this._tone({ type: 'triangle', f: mtof(84) * p, t, a: 0.004, d: 0.4, vol: 0.18 * v, send: 0.2 });
    this._tone({ type: 'triangle', f: mtof(88) * p, t, a: 0.004, d: 0.4, vol: 0.13 * v, send: 0.2 });
    this._tone({ type: 'triangle', f: mtof(91) * p, t, a: 0.004, d: 0.45, vol: 0.12 * v, send: 0.2 });
    this._iJingle(t, 0.3 * v, this.sfx);
  },
  tick(t, v, p) {
    this._tone({ type: 'sine', f: 1500 * p, f2: 1150 * p, t, a: 0.001, d: 0.035, vol: 0.14 * v });
    this._noise({ t, a: 0.001, d: 0.012, vol: 0.05 * v, type: 'bandpass', f: 2500, q: 3 });
  },
  win(t, v, p) {
    const brass = (m, tt, d, vol) => {
      for (const det of [-5, 5]) {
        const o = this._osc('sawtooth', mtof(m) * p), lp = this._filter('lowpass', 500, 1.2), g = this._gain(0);
        o.detune.value = det;
        lp.frequency.setValueAtTime(500, tt);
        lp.frequency.linearRampToValueAtTime(2600, tt + 0.05);
        lp.frequency.exponentialRampToValueAtTime(1200, tt + d);
        o.connect(lp); lp.connect(g); g.connect(this.sfx);
        const sg = this._gain(0.2); g.connect(sg); sg.connect(this.verbSend);
        g.gain.setValueAtTime(0.0001, tt);
        g.gain.linearRampToValueAtTime(vol, tt + 0.02);
        g.gain.setValueAtTime(vol * 0.8, tt + d * 0.7);
        g.gain.exponentialRampToValueAtTime(0.0001, tt + d);
        this._run(o, tt, tt + d + 0.05);
      }
    };
    [[72, 0, 0.13], [76, 0.12, 0.13], [79, 0.24, 0.13]].forEach(([m, dt, d]) => brass(m, t + dt, d, 0.07 * v));
    for (const m of [72, 76, 79, 84]) brass(m, t + 0.37, 0.65, 0.05 * v);
    this._bell(mtof(96) * p, t + 0.4, { vol: 0.08 * v, decay: 0.8, send: 0.35 });
  },
  lose(t, v, p) {
    // „Wah wah wah waaah“ – gedämpfte Posaune
    [[67, 0, 0.26], [66, 0.28, 0.26], [65, 0.56, 0.26], [64, 0.84, 0.7]].forEach(([m, dt, d], i) => {
      const tt = t + dt;
      const o = this._osc('sawtooth', mtof(m - 12) * p), lp = this._filter('lowpass', 400, 3), g = this._gain(0);
      lp.frequency.setValueAtTime(350, tt);
      lp.frequency.linearRampToValueAtTime(1100, tt + 0.08);
      lp.frequency.exponentialRampToValueAtTime(420, tt + d);
      if (i === 3) { const l = this._osc('sine', 5.5), lg = this._gain(4 * p); l.connect(lg); lg.connect(o.frequency); this._run(l, tt, tt + d + 0.05); }
      o.connect(lp); lp.connect(g); g.connect(this.sfx);
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.linearRampToValueAtTime(0.2 * v, tt + 0.03);
      g.gain.setValueAtTime(0.17 * v, tt + d * 0.75);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + d);
      this._run(o, tt, tt + d + 0.05);
    });
  },
  hoho(t, v, p) {
    // tiefes, gemütliches „Ho ho“: Hauch-Anlaut, Vokal o, zweite Silbe etwas tiefer
    [[0, 108, 92], [0.36, 98, 84]].forEach(([dt, f1, f2]) => {
      const tt = t + dt;
      this._noise({ t: tt, a: 0.01, d: 0.08, vol: 0.05 * v, type: 'bandpass', f: 1100, q: 1.2 });
      this._voice({ t: tt + 0.03, f: f1 * p, f2: f2 * p, dur: 0.3, vowel: 'o', vowel2: 'u', vol: 0.36 * v, vib: 0.012, vibRate: 5, lp: 2200, a: 0.03, send: 0.12 });
      this._tone({ type: 'sine', f: f1 * p, f2: f2 * p, t: tt + 0.03, a: 0.03, d: 0.3, vol: 0.12 * v });
    });
  },
  hat(t, v, p) {
    // Mütze fliegt davon: flatternder Luftzug nach oben, kleines „Plopp“ am Ende
    const flutter = this._gain(0.6);
    flutter.connect(this.sfx);
    const l = this._osc('sine', 22), lg = this._gain(0.4);
    l.connect(lg); lg.connect(flutter.gain);
    this._run(l, t, t + 0.55);
    this._noise({ t, a: 0.03, d: 0.45, vol: 0.3 * v, type: 'bandpass', f: 600 * p, f2: 3200 * p, q: 1.6, out: flutter });
    this._tone({ type: 'sine', f: 600 * p, f2: 1400 * p, t: t + 0.42, a: 0.002, d: 0.06, vol: 0.12 * v });
  },
  muff(t, v, p) {
    // Hans Muff: grummelndes Brummen (tiefe Stimme, Vokal u↔o, rollendes R als Tremolo)
    const dur = 0.8;
    const trem = this._gain(0.7);
    trem.connect(this.sfx);
    const l = this._osc('triangle', 17), lg = this._gain(0.3);
    l.connect(lg); lg.connect(trem.gain);
    this._run(l, t, t + dur + 0.05);
    this._voice({ t, f: 74 * p, dur, bend: [1, 1.08, 0.94, 1.05, 0.9, 0.98, 0.86], vowel: 'u', vowel2: 'o', vol: 0.4 * v, lp: 1600, a: 0.05, send: 0.06, out: trem });
    this._tone({ type: 'sine', f: 74 * p, f2: 62 * p, t, a: 0.05, d: dur - 0.05, vol: 0.12 * v });
  },
};

// ───────────── Dauerklänge (this = Audio) ─────────────
const LOOP_IMPL = {
  wind(v, p) {
    const sh = this._loopShell(0.3 * v, 0.6);
    const n = this._noiseSrc(), bp = this._filter('bandpass', 480 * p, 0.6), lp = this._filter('lowpass', 2200 * p, 0.5), g = this._gain(1);
    n.connect(bp); bp.connect(lp); lp.connect(g); g.connect(sh.out);
    // Böen: langsame Schwankung in Lautstärke und Färbung
    const l = this._osc('sine', 0.21), lg = this._gain(0.35), lf = this._gain(160 * p);
    l.connect(lg); lg.connect(g.gain); l.connect(lf); lf.connect(bp.frequency);
    n.start(); l.start();
    sh.srcs.push(n, l);
    sh.set = (vv, pp) => {
      const t = this.ctx.currentTime;
      sh.fade(0.3 * vv);
      bp.frequency.setTargetAtTime(480 * pp, t, 0.12);
      lp.frequency.setTargetAtTime(2200 * pp, t, 0.12);
      lf.gain.setTargetAtTime(160 * pp, t, 0.12);
    };
    return sh;
  },
  winch(v, p) {
    const sh = this._loopShell(0.22 * v, 0.2);
    const m1 = this._osc('sawtooth', 52 * p), m2 = this._osc('square', 104 * p), lp = this._filter('lowpass', 520, 0.9), am = this._gain(0.7);
    m2.detune.value = 9;
    const g2 = this._gain(0.35);
    m1.connect(lp); m2.connect(g2); g2.connect(lp); lp.connect(am); am.connect(sh.out);
    // Ratschen des Getriebes
    const r = this._osc('square', 13 * p), rg = this._gain(0.3);
    r.connect(rg); rg.connect(am.gain);
    // leises Surren
    const w = this._osc('sine', 620 * p), wg = this._gain(0.03);
    w.connect(wg); wg.connect(sh.out);
    for (const o of [m1, m2, r, w]) { o.start(); sh.srcs.push(o); }
    sh.set = (vv, pp) => {
      const t = this.ctx.currentTime;
      sh.fade(0.22 * vv);
      m1.frequency.setTargetAtTime(52 * pp, t, 0.08); m2.frequency.setTargetAtTime(104 * pp, t, 0.08);
      r.frequency.setTargetAtTime(13 * pp, t, 0.08); w.frequency.setTargetAtTime(620 * pp, t, 0.08);
    };
    return sh;
  },
  gallop(v, p) {
    // Hufgetrappel im Dreier-Galopp („ba-da-dum“) mit Schlittenschellen auf jedem Schlag; pitch = Tempo
    const sh = this._loopShell(0.55 * v, 0.15);
    sh.rate = p;
    sh.next = this.ctx.currentTime + 0.05;
    sh.n = 0;
    sh.set = (vv, pp) => { sh.fade(0.55 * vv); sh.rate = pp; };
    sh.tick = (t, ahead) => {
      if (sh.dead) return;
      const period = 0.52 / Math.max(0.3, sh.rate);
      if (sh.next < t - 0.2) sh.next = t + 0.02;
      while (sh.next < ahead) {
        const tt = sh.next;
        // drei Hufe kurz nacheinander, dann Pause bis zum nächsten Sprung
        const span = Math.min(period, 0.52) * 0.18;
        [0, 1, 2].forEach((i) => {
          const at = tt + i * span;
          this._noise({ t: at, a: 0.001, d: 0.05, vol: 0.32 - i * 0.05, type: 'lowpass', f: 900, q: 1.2, out: sh.out });
          this._tone({ type: 'sine', f: 150 - i * 12, f2: 80, t: at, a: 0.002, d: 0.06, vol: 0.28 - i * 0.04, out: sh.out });
        });
        this._iJingle(tt + 0.01, 0.22, sh.out);
        if (sh.n % 2 === 1) this._iJingle(tt + period * 0.5, 0.14, sh.out);
        sh.n++;
        sh.next += period;
      }
    };
    return sh;
  },
  boost(v, p) {
    const sh = this._loopShell(0.25 * v, 0.12);
    const n = this._noiseSrc(), bp = this._filter('bandpass', 1100 * p, 1.1), g = this._gain(1);
    n.connect(bp); bp.connect(g); g.connect(sh.out);
    const r = this._osc('sawtooth', 78 * p), rl = this._filter('lowpass', 700, 0.8), rg = this._gain(0.5);
    r.connect(rl); rl.connect(rg); rg.connect(sh.out);
    const l = this._osc('sine', 7), lg = this._gain(240 * p);
    l.connect(lg); lg.connect(bp.frequency);
    for (const o of [n, r, l]) { o.start(); sh.srcs.push(o); }
    sh.set = (vv, pp) => {
      const t = this.ctx.currentTime;
      sh.fade(0.25 * vv);
      bp.frequency.setTargetAtTime(1100 * pp, t, 0.1); r.frequency.setTargetAtTime(78 * pp, t, 0.1); lg.gain.setTargetAtTime(240 * pp, t, 0.1);
    };
    return sh;
  },
};

// ───────────── Musik: drei eigene Schleifen (Eigenkomposition) ─────────────
// Raster: Sechzehntel; ein Takt = 16 Schritte. Akkorde als MIDI-Grundton + Dur/Moll. Melodien als Achtel (null = Pause, '-' = halten).
const tri = (root, minor) => [root, root + (minor ? 3 : 4), root + 7];
const chordOf = (song, bar, half) => { const c = song.chords[bar % song.chords.length]; return Array.isArray(c[0]) ? c[half] : c; };

/** Dauer einer Melodienote in Achteln (folgende '-' zählen mit). */
function heldEighths(line, i) { let n = 1; while (line[i + n] === '-') n++; return n; }

const SONGS = {
  // Ruhig und einladend: G-Dur, 88 Schläge/min, Glockenspiel in Vierteln über weicher Fläche, Zupfbass, leise Schellen.
  title: {
    bpm: 88,
    chords: [[55, 0], [52, 1], [48, 0], [50, 0], [55, 0], [52, 1], [[45, 1], [50, 0]], [55, 0]],
    // Achtel je Takt
    mel: [
      [74, '-', 71, '-', 67, '-', 71, '-'], [76, '-', '-', '-', 74, '-', 71, '-'], [72, '-', 76, '-', 79, '-', 76, '-'], [78, '-', '-', '-', 74, '-', '-', '-'],
      [74, '-', 71, '-', 67, '-', 71, '-'], [76, '-', 79, '-', 78, '-', 76, '-'], [76, '-', 72, '-', 74, '-', 78, '-'], [79, '-', '-', '-', '-', '-', null, null],
    ],
    layers: () => [1, 0.55, 0, 0],
    step(q, step, t) {
      const s = step % 16, bar = Math.floor(step / 16) % 8, sd = q.stepDur;
      const [L0, L1] = q.layers;
      const c = chordOf(SONGS.title, bar, s < 8 ? 0 : 1);
      if (s === 0 || (s === 8 && Array.isArray(SONGS.title.chords[bar][0]))) this._iPad(tri(c[0], c[1]), t, sd * (Array.isArray(SONGS.title.chords[bar][0]) ? 8 : 16), 0.12, L0);
      if (s === 0) this._iPluck(c[0] - 12, t, 0.5, 0.34, L0);
      if (s === 8) this._iPluck(c[0] - 5, t, 0.45, 0.26, L0);
      if (s % 2 === 0) {
        const line = SONGS.title.mel[bar], i = s / 2, m = line[i];
        if (typeof m === 'number') this._iBell(m, t, Math.min(1.6, heldEighths(line, i) * sd * 2 + 0.5), 0.28, L0);
      }
      if (s === 4 || s === 12) this._iJingle(t, 0.12, L1);
      if (s === 14) this._iJingle(t, 0.06, L1);
    },
  },
  // Treibend: D-Dur, 128 Schläge/min. intensity schaltet zu: Kick/Klatschen, Gegenstimme (Arpeggio), Hi-Hat und Oktavverdopplung.
  game: {
    bpm: 128,
    chords: [[50, 0], [47, 1], [43, 0], [45, 0], [50, 0], [47, 1], [[43, 0], [45, 0]], [50, 0]],
    mel: [
      [69, 74, 78, 81, 78, '-', 74, '-'], [71, 74, 78, 83, 81, '-', 78, '-'], [79, '-', 83, '-', 81, 79, 78, 76], [76, '-', 81, '-', 85, '-', 81, '-'],
      [69, 74, 78, 81, 86, '-', 81, '-'], [83, 81, 78, 74, 78, '-', 71, '-'], [79, 78, 76, 74, 76, '-', 73, '-'], [74, '-', 78, '-', 74, '-', null, null],
    ],
    layers: (k) => [1, k >= 0.25 ? 0.9 : 0, k >= 0.5 ? 0.8 : 0, k >= 0.8 ? 0.75 : 0],
    step(q, step, t) { songStep.call(this, SONGS.game, q, step, t); },
  },
  // Finale: E-Dur, 150 Schläge/min, alle Schichten, eigene Melodie.
  finale: {
    bpm: 150,
    chords: [[52, 0], [49, 1], [45, 0], [47, 0], [52, 0], [49, 1], [[45, 0], [47, 0]], [52, 0]],
    mel: [
      [71, 76, 80, 83, 80, 76, 80, 83], [85, 83, 80, 76, 80, '-', '-', null], [81, 85, 88, 85, 83, 81, 80, 78], [78, 83, 87, 83, 78, '-', 71, '-'],
      [71, 76, 80, 83, 88, '-', 83, '-'], [85, '-', 83, '-', 80, '-', 76, '-'], [81, 83, 85, 87, 88, '-', 87, '-'], [88, '-', 83, '-', 88, '-', null, null],
    ],
    layers: () => [1, 0.95, 0.8, 0.8],
    step(q, step, t) { songStep.call(this, SONGS.finale, q, step, t); },
  },
};

/** Gemeinsamer Ablauf für 'game' und 'finale' (this = Audio). */
function songStep(song, q, step, t) {
  const s = step % 16, bar = Math.floor(step / 16) % 8, sd = q.stepDur;
  const [L0, L1, L2, L3] = q.layers;
  const split = Array.isArray(song.chords[bar][0]);
  const c = chordOf(song, bar, s < 8 ? 0 : 1);
  // Fläche und hüpfender Zupfbass (Grundton/Oktave im Achtelwechsel)
  if (s === 0 || (s === 8 && split)) this._iPad(tri(c[0] + 12, c[1]), t, sd * (split ? 8 : 16), 0.08, L0);
  if (s % 2 === 0) this._iPluck(c[0] - 12 + (s % 4 === 2 ? 12 : 0) + (s === 12 ? 7 : 0), t, sd * 1.8, 0.3, L0);
  // Schellen auf jeder Achtel, betont auf 2 und 4
  if (s % 2 === 0) this._iJingle(t, s === 4 || s === 12 ? 0.13 : 0.06, L0);
  // Melodie (Glockenspiel)
  if (s % 2 === 0) {
    const line = song.mel[bar], i = s / 2, m = line[i];
    if (typeof m === 'number') {
      const dur = Math.min(1.2, heldEighths(line, i) * sd * 2 + 0.25);
      this._iBell(m, t, dur, 0.26, L0);
      if (q.on[3]) this._iBell(m + 12, t, dur * 0.7, 0.1, L3);
    }
  }
  // Schicht 1: Kick auf 1 und 3, Klatschen auf 2 und 4
  if (q.on[1]) {
    if (s === 0 || s === 8) this._iKick(t, 0.32, L1);
    if (s === 4 || s === 12) this._iClap(t, 0.1, L1);
  }
  // Schicht 2: Gegenstimme als Sechzehntel-Arpeggio
  if (q.on[2] && s % 2 === 1) {
    const ch = tri(c[0] + 24, c[1]);
    this._iPluck(ch[(s >> 1) % 3] + (s > 8 ? 12 : 0) - 12, t, sd * 1.4, 0.07, L2);
  }
  // Schicht 3: Hi-Hat in Sechzehnteln
  if (q.on[3]) this._iHat(t, s % 4 === 2 ? 0.05 : 0.025, L3);
}
