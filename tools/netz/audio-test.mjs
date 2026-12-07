#!/usr/bin/env node
// Prüft den synthetisierten Ton im kopflosen Edge (hören kann man dort nichts):
//  1. Live: jeder SFX-Name, jede Schleife, jede Note und jedes Musikstück lässt sich ohne Fehler auslösen (window.__errors bleibt leer),
//     auch unbekannte Namen, unsinnige Werte, Stummschaltung und Pause.
//  2. Offline: Klänge mit OfflineAudioContext in Zahlen rendern – Pegelspitze, wirksamer Pegel, Dauer, Clipping, Stimmung der Noten,
//     Musik gegen Effekte.
//   node tools/netz/audio-test.mjs --profile <scratch>
import { launch } from '../cdp.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const profile = arg('profile', process.env.NM_PROFILE_BASE);
if (!profile) { console.log('Bitte --profile <Scratch-Ordner> angeben.'); process.exit(1); }
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok }); console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' – ' + info : ''}`); };
const watchdog = setTimeout(() => { console.log('Notbremse'); process.exit(3); }, 8 * 60000);

const LIVE = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const a = window.__nm.ctx.audio;
  const before = window.__errors.length;
  const { SFX, LOOPS, TRACKS } = await import('./js/core/audio.js');
  // vor unlock(): alles stumm und folgenlos
  const fresh = new (await import('./js/core/audio.js')).Audio();
  fresh.play('win'); fresh.loop('wind', true); fresh.note(60); fresh.music('game'); fresh.update(0.016); fresh.pause(true); fresh.pause(false);
  const silentBefore = fresh.ctx === null;
  a.muted = false;
  a.unlock(); a.unlock();
  await sleep(300);
  for (const n of SFX) { a.play(n); await sleep(40); a.play(n, { vol: 0.4, pitch: 1.6 }); await sleep(40); }
  a.play('gibtsnicht'); a.play(undefined); a.play('tap', { vol: NaN, pitch: Infinity }); a.play('bellBig', { pitch: -3 });
  for (const n of LOOPS) { a.loop(n, true, { vol: 0.8, pitch: 1 }); await sleep(250); for (let k = 0; k < 10; k++) { a.loop(n, true, { vol: 0.5 + k / 10, pitch: 0.6 + k / 6 }); await sleep(30); } a.loop(n, false); }
  a.loop('gibtsnicht', true); a.loop('gibtsnicht', false); a.loop('wind', false);
  for (let m = 60; m <= 84; m += 2) { a.note(m, { dur: 0.3 }); await sleep(25); }
  a.note(72, { type: 'sine' }); a.note(72, { type: 'square' }); a.note(NaN); a.note(200, { dur: -1 });
  for (const tr of TRACKS) { a.music(tr, { intensity: 0 }); await sleep(900); a.music(tr, { intensity: 1 }); await sleep(900); }
  a.music('gibtsnicht'); a.music(null);
  a.pause(true); await sleep(200); const paused = a.ctx.state; a.pause(false); await sleep(200);
  a.muted = true; a.play('win'); a.loop('boost', true); a.loop('boost', false); a.muted = false;
  a.music('title');
  await sleep(500);
  return { silentBefore, state: a.ctx.state, paused, voices: a._voices, track: a.track, newErrors: window.__errors.slice(before), sfx: SFX.length };
})()`;

const OFFLINE = `(async () => {
  const { Audio, SFX, LOOPS, TRACKS } = await import('./js/core/audio.js');
  const rate = 44100;
  function measure(buf) {
    let peak = 0, sum = 0, last = 0, nan = false;
    const n = buf.length;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) { const v = Math.abs(d[i]); if (v !== v) nan = true; if (v > peak) peak = v; if (v > 0.003) last = Math.max(last, i); }
    }
    const end = Math.max(1, last);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < end; i++) sum += d[i] * d[i]; }
    const rms = Math.sqrt(sum / (end * buf.numberOfChannels));
    const db = (x) => Math.round(20 * Math.log10(Math.max(1e-6, x)) * 10) / 10;
    // Kurzzeitpegel (Fenster 100 ms): lautester Moment und typischer Pegel (Median) – so vergleicht man kurze Effekte fair mit Musik
    const win = Math.floor(rate * 0.1), st = [];
    for (let s = 0; s + win <= Math.max(win, end); s += win) {
      let q = 0;
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = s; i < s + win && i < n; i++) q += d[i] * d[i]; }
      st.push(Math.sqrt(q / (win * buf.numberOfChannels)));
    }
    const sorted = [...st].sort((x, y) => x - y);
    return { peakDb: db(peak), rmsDb: db(rms), stMaxDb: db(sorted[sorted.length - 1] || 0), stMedDb: db(sorted[Math.floor(sorted.length / 2)] || 0), dur: Math.round(last / rate * 100) / 100, clip: peak >= 0.999, nan };
  }
  async function render(secs, fn, tick = false) {
    const off = new OfflineAudioContext(2, Math.ceil(rate * secs), rate);
    const a = new Audio(); a._muted = false; a._init(off);
    if (tick) for (let t = 0.05; t < secs; t += 0.1) off.suspend(t).then(() => { a.update(0.1); off.resume(); });
    fn(a);
    if (tick) a.update(0.016);
    const t0 = performance.now();
    const buf = await off.startRendering();
    return { ...measure(buf), ms: Math.round(performance.now() - t0), buf };
  }
  const sfx = {};
  for (const name of SFX) { const r = await render(name === 'bellBig' ? 9 : 3, (a) => a.play(name)); delete r.buf; sfx[name] = r; }
  const loops = {};
  for (const name of LOOPS) { const r = await render(4, (a) => a.loop(name, true, { vol: 1, pitch: 1 }), true); delete r.buf; loops[name] = r; }
  const music = {};
  for (const tr of TRACKS) { const r = await render(12, (a) => a.music(tr, { intensity: tr === 'game' ? 1 : 0.5 }), true); delete r.buf; music[tr] = r; }
  { const r = await render(12, (a) => a.music('game', { intensity: 0 }), true); delete r.buf; music['game (intensity 0)'] = r; }
  // Stimmung der Glockenspielnoten: Grundfrequenz per Autokorrelation
  const tuning = {};
  for (const m of [60, 64, 67, 69, 72, 76, 79, 84]) {
    const r = await render(1, (a) => a.note(m, { dur: 0.8 }));
    const d = r.buf.getChannelData(0).slice(Math.floor(rate * 0.06), Math.floor(rate * 0.06) + 4096);
    let best = 0, bestLag = 0;
    const minLag = Math.floor(rate / 2500), maxLag = Math.floor(rate / 150);
    const corr = (lag) => { let s = 0; for (let i = 0; i + lag < d.length; i++) s += d[i] * d[i + lag]; return s; };
    for (let lag = minLag; lag <= maxLag; lag++) { const c = corr(lag); if (c > best) { best = c; bestLag = lag; } }
    const c0 = corr(bestLag - 1), c1 = corr(bestLag), c2 = corr(bestLag + 1);
    const shift = (c0 - c2) / (2 * (c0 - 2 * c1 + c2));
    const f = rate / (bestLag + shift), want = 440 * 2 ** ((m - 69) / 12);
    tuning[m] = { f: Math.round(f * 10) / 10, want: Math.round(want * 10) / 10, cents: Math.round(1200 * Math.log2(f / want) * 10) / 10 };
  }
  return { sfx, loops, music, tuning };
})()`;

let A = null;
try {
  A = await launch({ name: 'netz-a', port: 9334, profile });
  await A.page.goto('index.html?test&offline&q=low');
  await A.page.waitFor('window.__ready && window.__nm', 60000);
  console.log('▶ Live: alles einmal auslösen');
  const live = await A.page.eval(LIVE);
  check('Vor unlock() stumm und folgenlos (kein AudioContext)', live.silentBefore);
  check(`Alle ${live.sfx} SFX, 4 Schleifen, Noten, 3 Musikstücke ohne Fehler`, live.newErrors.length === 0 && A.page.errors.length === 0, JSON.stringify(live.newErrors.concat(A.page.errors)).slice(0, 300));
  check('Kontext läuft, Pause hält an', live.state === 'running' && live.paused === 'suspended', `nach Pause: ${live.paused}, danach: ${live.state}`);
  check('Zuletzt gewähltes Stück gemerkt', live.track === 'title', live.track);
  console.log('▶ Offline rendern');
  const off = await A.page.eval(OFFLINE);
  const row = (n, r) => `${n.padEnd(20)} Spitze ${String(r.peakDb).padStart(6)} dBFS · Pegel ${String(r.rmsDb).padStart(6)} dBFS · kurzzeitig max ${String(r.stMaxDb).padStart(6)} / typ. ${String(r.stMedDb).padStart(6)} dBFS · Dauer ${String(r.dur).padStart(5)} s · ${r.ms} ms Rechenzeit${r.clip ? ' · CLIPPING' : ''}${r.nan ? ' · NaN' : ''}`;
  console.log('  Effekte:'); for (const [n, r] of Object.entries(off.sfx)) console.log('   ', row(n, r));
  console.log('  Schleifen (4 s):'); for (const [n, r] of Object.entries(off.loops)) console.log('   ', row(n, r));
  console.log('  Musik (12 s):'); for (const [n, r] of Object.entries(off.music)) console.log('   ', row(n, r));
  console.log('  Stimmung der Noten:'); for (const [m, r] of Object.entries(off.tuning)) console.log(`    MIDI ${m}: ${r.f} Hz (soll ${r.want} Hz) → ${r.cents} Cent`);
  const all = [...Object.values(off.sfx), ...Object.values(off.loops), ...Object.values(off.music)];
  check('Kein Clipping, keine NaN', all.every((r) => !r.clip && !r.nan), `höchste Spitze ${Math.max(...all.map((r) => r.peakDb))} dBFS`);
  const silent = Object.entries(off.sfx).filter(([, r]) => r.peakDb < -40);
  check('Jeder Effekt ist hörbar (Spitze über −40 dBFS)', silent.length === 0, silent.map(([n]) => n).join(', '));
  const short = Object.entries(off.sfx).filter(([n, r]) => n !== 'bellBig' && r.dur > 2.2);
  check('Effekte kurz (unter 2,2 s, außer Domglocke)', short.length === 0, short.map(([n, r]) => `${n} ${r.dur}s`).join(', '));
  check('Domglocke mit langem Ausklang (über 4 s)', off.sfx.bellBig.dur > 4, `${off.sfx.bellBig.dur} s`);
  // fair vergleichen: typischer Kurzzeitpegel der Musik gegen den lautesten Moment der Effekte (Median über alle Effekte)
  const sfxSt = Object.values(off.sfx).map((r) => r.stMaxDb).sort((x, y) => x - y);
  const medSfx = sfxSt[Math.floor(sfxSt.length / 2)];
  const musSt = Math.max(...Object.values(off.music).map((r) => r.stMedDb));
  check('Musik deutlich leiser als Effekte (mind. 6 dB)', musSt < medSfx - 6, `Musik typisch höchstens ${musSt} dBFS, Effekte im lautesten Moment im Median ${medSfx} dBFS`);
  const maxCents = Math.max(...Object.values(off.tuning).map((r) => Math.abs(r.cents)));
  check('Noten sauber gestimmt (Abweichung unter 5 Cent)', maxCents < 5, `größte Abweichung ${maxCents} Cent`);
  check('Keine Seitenfehler insgesamt', A.page.errors.length === 0 && (await A.page.eval('window.__errors.length')) === 0);
} catch (e) {
  check('Ablauf', false, e.message);
} finally {
  if (A) await A.close();
}
clearTimeout(watchdog);
const bad = results.filter((r) => !r.ok);
console.log(`\nErgebnis: ${results.length - bad.length}/${results.length} bestanden`);
setTimeout(() => process.exit(bad.length ? 1 : 0), 200);
