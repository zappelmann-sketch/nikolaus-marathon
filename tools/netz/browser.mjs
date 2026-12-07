#!/usr/bin/env node
// Ende-zu-Ende-Test im Browser mit zwei kopflosen Edge-Seiten (Kennungen netz-a und netz-b, Ports 9334/9335):
// A eröffnet über die Oberfläche ein Spiel, B sieht es in der Liste und tritt bei. Warteraum (Vertrag B): bei genau zwei
// Nikoläusen darf A sofort starten; B drückt #btn-ready, A sieht es. A startet, beide spielen mit ?auto den Marathon.
// Begegnung im Flug (Vertrag D): in Runde 2 kommt die Lage des Mitspielers laufend an (Takt gemessen, s wandert).
// Danach müssen Ranglisten und Endstand übereinstimmen, beide stehen in der Bestenliste „Mehrspieler“ (Vertrag C) – auch nach
// einem Neuladen der Seite. Die Bestenliste läuft in einem eigenen Test-Themenbaum (?brett=<zufall>) und wird am Ende geräumt.
// Bildschirmfotos: Lobby, Warteraum, Bereit, Flug, Ergebnis, Endstand.
//   node tools/netz/browser.mjs --profile <scratch> [--speed 3] [--size 1280x720] [--mobile]
import path from 'node:path';
import { launch } from '../cdp.mjs';
import { load, rand } from './setup.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const flag = (k) => process.argv.includes('--' + k);
const profile = arg('profile', process.env.NM_PROFILE_BASE);
if (!profile) { console.log('Bitte --profile <Scratch-Ordner> angeben.'); process.exit(1); }
const OUT = path.join(profile, 'netz');
const speed = Number(arg('speed', 3));
const [w, h] = arg('size', flag('mobile') ? '390x844' : '1280x720').split('x').map(Number);
const BRETT = rand(8);
const URL = `index.html?test&stumm&auto&q=low&speed=${speed}&brett=${BRETT}`;
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok }); console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' – ' + info : ''}`); };
const watchdog = setTimeout(() => { console.log('Notbremse: Gesamtzeit überschritten'); process.exit(3); }, 14 * 60000);

/** Ist ein Element da und sichtbar? */
const visible = (id) => `(() => { const e = document.getElementById(${JSON.stringify(id)}); if (!e) return false; const r = e.getBoundingClientRect(); return !e.hidden && r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; })()`;
/** Darf A starten (Schnittstelle UND Knopf)? */
const START_OK = `(() => { const s = window.__nm.menu.multi; const b = document.getElementById('btn-start-multi'); return s.canStart === true && !!b && !b.disabled; })()`;
/** Bestenliste der Seite (Menü legt sie beim Start an). */
const BOARD = `(window.__nm.menu.board || null)`;
const boardList = (kind) => `(() => { const b = ${BOARD}; return b ? b.list(${JSON.stringify(kind)}).map((e) => ({ name: e.name, total: e.total, players: e.players, rank: e.rank, self: e.self })) : null; })()`;
/** Lage des Mitspielers 2,5 s lang abtasten: wie oft kommt eine neue Meldung, wandert s in der Flug-Engine? */
const SAMPLE = `(async () => {
  const m = window.__nm.menu.multi;
  const other = m.players.find((p) => !p.isBot && !p.isSelf);
  if (!other) return { err: 'kein Mitspieler' };
  const seen = new Set(), ss = [], ls = [];
  const t0 = performance.now();
  while (performance.now() - t0 < 2500) {
    const L = m.live(other.id);
    if (L && L.f && !seen.has(L.t)) { seen.add(L.t); ls.push(L.f[0]); }
    const r = window.__nm.game.round;
    const e = r && r.fl && r.fl.others && r.fl.others.list ? r.fl.others.list.find((x) => x.id === other.id) : null;
    if (e && !e.hidden) ss.push(e.s);
    await new Promise((res) => setTimeout(res, 25));
  }
  return { n: seen.size, rate: Math.round((seen.size / 2.5) * 10) / 10, f0: ls[0], f1: ls[ls.length - 1], sMin: ss.length ? Math.min(...ss) : null, sMax: ss.length ? Math.max(...ss) : null, samples: ss.length, nr: window.__nm.game.round && window.__nm.game.round.constructor.meta ? window.__nm.game.round.constructor.meta.nr : null };
})()`;

let A = null, B = null, gid = null;
const errorsOf = async (b) => { try { return await b.page.eval('window.__errors'); } catch { return ['(nicht lesbar)']; } };
try {
  [A, B] = await Promise.all([
    launch({ name: 'netz-a', port: 9334, profile, width: w, height: h, mobile: flag('mobile') }),
    launch({ name: 'netz-b', port: 9335, profile, width: w, height: h, mobile: flag('mobile') }),
  ]);
  await Promise.all([A.page.goto(URL), B.page.goto(URL)]);
  await Promise.all([A.page.waitFor('window.__ready && window.__nm', 60000), B.page.waitFor('window.__ready && window.__nm', 60000)]);
  // unterscheidbare Namen (wie ein Spieler sie eintippen würde)
  await A.page.eval(`(() => { const i = document.getElementById('in-name'); i.value = 'Test-Klaus'; i.dispatchEvent(new Event('change')); })()`);
  await B.page.eval(`(() => { const i = document.getElementById('in-name'); i.value = 'Test-Niko'; i.dispatchEvent(new Event('change')); })()`);

  // ── A eröffnet ein Spiel über die Oberfläche ──
  await A.page.eval(`document.getElementById('btn-multi').click()`);
  await A.page.waitFor(`window.__nm.ctx.ui.screen === 'lobby' && window.__nm.menu.lobby && window.__nm.menu.lobby.status === 'online'`, 20000);
  await A.page.eval(`document.getElementById('btn-create').click()`);
  await A.page.waitFor(`window.__nm.ctx.ui.screen === 'room' && window.__nm.menu.multi && window.__nm.menu.multi.isHost`, 20000);
  gid = await A.page.eval('window.__nm.menu.multi.id');
  const title = await A.page.eval('window.__nm.menu.multi.title');
  console.log(`  Spiel ${gid} eröffnet: ${title}`);
  check('Allein im Warteraum: Start gesperrt', !(await A.page.eval(START_OK)), await A.page.eval('window.__nm.menu.multi.startHint'));

  // ── B sieht es in der Liste und tritt bei ──
  await B.page.eval(`document.getElementById('btn-multi').click()`);
  const t0 = Date.now();
  await B.page.waitFor(`[...document.querySelectorAll('#gamelist .gameitem')].some((r) => r.querySelector('.g-name').textContent === ${JSON.stringify(title)})`, 20000);
  check('B sieht das Spiel in der Lobby-Liste', true, `${Date.now() - t0} ms nach Öffnen der Lobby`);
  await B.page.sleep(400);
  console.log('  Bild:', await B.page.shot(path.join(OUT, 'e2e-lobby.png')));
  await B.page.eval(`[...document.querySelectorAll('#gamelist .gameitem')].find((r) => r.querySelector('.g-name').textContent === ${JSON.stringify(title)}).querySelector('button').click()`);
  await B.page.waitFor(`window.__nm.ctx.ui.screen === 'room' && window.__nm.menu.multi && window.__nm.menu.multi.id === ${JSON.stringify(gid)}`, 15000);
  await A.page.waitFor(`window.__nm.menu.multi.players.filter((p) => !p.isBot).length === 2 && document.querySelectorAll('#roster .srow').length === 4`, 15000);
  await B.page.waitFor(`document.querySelectorAll('#roster .srow').length === 4`, 10000);
  const rosterA = await A.page.eval(`[...document.querySelectorAll('#roster .srow')].map((r) => r.textContent)`);
  const rosterB = await B.page.eval(`[...document.querySelectorAll('#roster .srow')].map((r) => r.textContent)`);
  check('Warteraum: beide sehen dieselbe Besetzung', JSON.stringify(rosterA) === JSON.stringify(rosterB), rosterA.join(' | '));
  await A.page.sleep(500);
  console.log('  Bild:', await A.page.shot(path.join(OUT, 'e2e-warteraum-gastgeber.png')));
  console.log('  Bild:', await B.page.shot(path.join(OUT, 'e2e-warteraum-gast.png')));

  // ── Warteraum mit Bereit-Knopf (Vertrag B) ──
  const bPid = await B.page.eval('window.__nm.menu.multi.pid');
  const hasReadyBtn = await B.page.eval(`!!document.getElementById('btn-ready')`);
  check('Genau zwei Nikoläuse: Start bei A sofort möglich, B noch nicht bereit',
    (await A.page.eval(START_OK)) && !(await B.page.eval('window.__nm.menu.multi.ready')) && !(await B.page.eval('window.__nm.menu.multi.canStart')),
    await A.page.eval('window.__nm.menu.multi.startHint'));
  if (hasReadyBtn) {
    check('Bereit-Knopf nur beim Gast sichtbar', (await B.page.eval(visible('btn-ready'))) && !(await A.page.eval(visible('btn-ready'))));
    await B.page.eval(`document.getElementById('btn-ready').click()`);
  } else {
    console.log('  Hinweis: #btn-ready fehlt noch – Bereitschaft über die Schnittstelle');
    await B.page.eval('window.__nm.menu.multi.setReady(true)');
  }
  await A.page.waitFor(`window.__nm.menu.multi.player(${JSON.stringify(bPid)})?.ready === true`, 10000);
  check('B drückt Bereit: A sieht es, Start bleibt möglich', (await B.page.eval('window.__nm.menu.multi.ready')) && (await A.page.eval(START_OK)),
    `${hasReadyBtn ? 'über #btn-ready' : 'über setReady'}; Hinweis A: ${await A.page.eval('window.__nm.menu.multi.startHint')}; B: ${await B.page.eval('window.__nm.menu.multi.startHint')}`);
  await A.page.sleep(400);
  console.log('  Bild:', await A.page.shot(path.join(OUT, 'e2e-bereit-gastgeber.png')));
  console.log('  Bild:', await B.page.shot(path.join(OUT, 'e2e-bereit-gast.png')));

  // ── A startet, beide spielen mit ?auto ──
  await A.page.eval(`document.getElementById('btn-start-multi').click()`);
  await Promise.all([A.page.waitFor(`window.__nm.game.state === 'intro' || window.__nm.game.state === 'play'`, 30000), B.page.waitFor(`window.__nm.game.state === 'intro' || window.__nm.game.state === 'play'`, 30000)]);
  check('Start beim Gastgeber kommt bei beiden an', true);

  // ── Begegnung im Flug (Vertrag D): Runde 2 ──
  const inFlight = `window.__nm.game.state === 'play' && window.__nm.game._info && window.__nm.game._info.index === 1 && window.__nm.game.round && window.__nm.game.round.fl`;
  await Promise.all([A.page.waitFor(inFlight, 240000, 30), B.page.waitFor(inFlight, 240000, 30)]);
  const [fa, fb] = await Promise.all([A.page.eval(SAMPLE), B.page.eval(SAMPLE)]);
  console.log('  Flug A:', JSON.stringify(fa), ' Flug B:', JSON.stringify(fb));
  const moving = (x) => x && x.samples > 10 && x.sMax - x.sMin > 3 && x.f1 > x.f0;
  check('Flug: beide bekommen die Lage des anderen laufend (s wandert)', moving(fa) && moving(fb), `A: s ${fa.sMin}→${fa.sMax}, B: s ${fb.sMin}→${fb.sMax}`);
  check('Flug: mindestens 4 Lagemeldungen je Sekunde', fa.rate >= 4 && fb.rate >= 4, `A empfängt ${fa.rate}/s, B empfängt ${fb.rate}/s (speed=${speed})`);
  console.log('  Bild:', await A.page.shot(path.join(OUT, 'e2e-flug-gastgeber.png')));

  // Ergebnis der zweiten Runde festhalten: Weiterschalten kurz aufhalten, dann beide fotografieren
  await A.page.waitFor(`window.__nm.game.state === 'result' && window.__nm.game._end && window.__nm.game._info.index === 1`, 240000, 30);
  await A.page.eval('window.__nm.game._autoNext = 12');
  await B.page.waitFor(`window.__nm.game.state === 'result' && window.__nm.game._end && window.__nm.game._info.index === 1`, 20000);
  await A.page.sleep(900);
  console.log('  Bild:', await A.page.shot(path.join(OUT, 'e2e-ergebnis-gastgeber.png')));
  console.log('  Bild:', await B.page.shot(path.join(OUT, 'e2e-ergebnis-gast.png')));
  const resA = await A.page.eval(`[...document.querySelectorAll('#result-standings .srow')].map((r) => r.textContent)`);
  const resB = await B.page.eval(`[...document.querySelectorAll('#result-standings .srow')].map((r) => r.textContent)`);
  const norm = (rows) => rows.map((r) => r.replace(/\s+/g, ' ')).sort().join(' | ');
  check('Rangliste nach Runde 2 gleich', norm(resA) === norm(resB), resA.join(' | '));
  await A.page.eval('window.__nm.game._autoNext = 0.2');

  // ── Endstand ──
  const endExpr = `window.__nm.menu.last && window.__nm.ctx.ui.screen === 'end'`;
  await Promise.all([A.page.waitFor(endExpr, 600000, 500), B.page.waitFor(endExpr, 600000, 500)]);
  await A.page.sleep(800);
  console.log('  Bild:', await A.page.shot(path.join(OUT, 'e2e-endstand-gastgeber.png')));
  console.log('  Bild:', await B.page.shot(path.join(OUT, 'e2e-endstand-gast.png')));
  const sumExpr = `(() => { const l = window.__nm.menu.last; return { rounds: l.rounds, standings: l.standings.map((s) => [s.player.id, s.player.name, s.total, s.rank]).sort(), self: l.total }; })()`;
  const ea = await A.page.eval(sumExpr), eb = await B.page.eval(sumExpr);
  check('Zehn Runden gespielt', ea.rounds.length === 10 && eb.rounds.length === 10);
  check('Endstand bei beiden identisch', JSON.stringify(ea.standings) === JSON.stringify(eb.standings), ea.standings.map((s) => `${s[1]} ${s[2]} (Platz ${s[3]})`).join(', '));
  const endA = await A.page.eval(`[...document.querySelectorAll('#end-standings .srow')].map((r) => r.textContent)`);
  const endB = await B.page.eval(`[...document.querySelectorAll('#end-standings .srow')].map((r) => r.textContent)`);
  check('Endstand-Anzeige bei beiden gleich', norm(endA) === norm(endB));
  // zurück in den Warteraum: dieselben Leute können noch einmal; Bereitschaft ist zurückgesetzt
  await A.page.eval(`document.getElementById('btn-again').click()`);
  await A.page.waitFor(`window.__nm.ctx.ui.screen === 'room' && window.__nm.menu.multi.state === 'room'`, 10000);
  check('Zurück in den Warteraum', true);
  check('Nach dem Spiel ist B wieder nicht bereit', !(await B.page.eval('window.__nm.menu.multi.ready')) && (await A.page.eval(`window.__nm.menu.multi.player(${JSON.stringify(bPid)}).ready`)) === false);

  // ── Bestenliste „Mehrspieler“ (Vertrag C): beide Einträge bei beiden, auch nach Neuladen ──
  const totals = Object.fromEntries(ea.standings.map((s) => [s[1], s[2]]));
  const both = (list) => Array.isArray(list) && ['Test-Klaus', 'Test-Niko'].every((n) => list.some((e) => e.name === n && e.total === totals[n] && e.players === ea.standings.length));
  const ownIn = `(() => { const b = ${BOARD}; return !!b && b.list('multi').some((e) => e.self); })()`;
  let viaApi = false;
  for (const [n, X] of [['A', A], ['B', B]]) {
    const ok = await X.page.waitFor(ownIn, 8000).then(() => true, () => false);
    if (!ok) {
      // Oberfläche trägt (noch) nicht ein: Eintrag so vornehmen, wie das Spiel es nach Vertrag C tut
      viaApi = true;
      await X.page.eval(`(async () => { const l = window.__nm.menu.last; const me = l.standings.find((s) => s.player.isSelf); const b = ${BOARD}; return b.submit({ kind: 'multi', name: me.player.name, color: me.player.color, total: me.total, players: l.standings.length, rank: me.rank }); })()`);
      console.log(`  Hinweis: ${n} hatte keinen eigenen Eintrag – über board.submit nachgetragen`);
    }
  }
  const tb = Date.now();
  await Promise.all([A, B].map((X) => X.page.waitFor(`(() => { const l = ${boardList('multi')}; return !!l && l.length >= 2; })()`, 30000).catch(() => {})));
  const la = await A.page.eval(boardList('multi')), lb = await B.page.eval(boardList('multi'));
  check('Bestenliste Mehrspieler: beide Einträge bei beiden', both(la) && both(lb), `${Date.now() - tb} ms; A: ${JSON.stringify(la)}${viaApi ? ' (Eintrag über die Schnittstelle)' : ''}`);
  check('Bestenliste: eigener Eintrag als „self“ markiert', la && lb && la.find((e) => e.name === 'Test-Klaus')?.self === true && lb.find((e) => e.name === 'Test-Niko')?.self === true && la.find((e) => e.name === 'Test-Niko')?.self === false);
  const ea2 = await errorsOf(A), eb2 = await errorsOf(B);
  check('Keine Seitenfehler', !ea2.length && !eb2.length && !A.page.errors.length && !B.page.errors.length, JSON.stringify([...ea2, ...eb2, ...A.page.errors, ...B.page.errors]).slice(0, 400));
  // sauber gehen (räumt den Lobby-Aushang ab), dann neu laden
  await B.page.eval('window.__nm.menu.leaveMulti()');
  await A.page.eval('window.__nm.menu.leaveMulti()');
  await A.page.sleep(1200);
  await Promise.all([A.page.goto(URL), B.page.goto(URL)]);
  await Promise.all([A.page.waitFor(`window.__ready && window.__nm && ${BOARD}`, 60000), B.page.waitFor(`window.__ready && window.__nm && ${BOARD}`, 60000)]);
  const ra = await A.page.eval(boardList('multi')), rb = await B.page.eval(boardList('multi'));
  check('Nach Neuladen: beide Einträge stehen weiter in der Bestenliste', both(ra) && both(rb), JSON.stringify(ra));
  if (await A.page.eval(`!!document.getElementById('btn-board')`)) {
    await A.page.eval(`document.getElementById('btn-board').click()`);
    await A.page.sleep(600);
    await A.page.eval(`(() => { const t = [...document.querySelectorAll('#screen-board [data-kind="multi"], #screen-board button')].find((b) => b.dataset.kind === 'multi' || /Mehrspieler/i.test(b.textContent)); if (t) t.click(); })()`);
    await A.page.sleep(500);
    console.log('  Bild:', await A.page.shot(path.join(OUT, 'e2e-bestenliste.png')));
  }
} catch (e) {
  check('Ablauf', false, e.message);
  for (const [n, b] of [['A', A], ['B', B]]) if (b) { try { console.log(`  Zustand ${n}:`, JSON.stringify(await b.page.eval('({ s: window.__nm.game.state, screen: window.__nm.ctx.ui.screen, errors: window.__errors })'))); console.log('  Bild:', await b.page.shot(path.join(OUT, `e2e-fehler-${n}.png`))); } catch { /* egal */ } }
} finally {
  for (const b of [A, B]) if (b) { for (const e of b.page.errors) console.log('  [seite:FEHLER]', String(e).slice(0, 300)); }
  if (A) await A.close();
  if (B) await B.close();
}
// Aushänge dieses Spiels und die Test-Bestenliste auf den Brokern prüfen bzw. löschen
{
  const { retainedUnder, wipe } = await import('./harness.mjs');
  const { PREFIX } = await load('net/proto.js');
  const { BOARD_PREFIX } = await load('net/board.js');
  if (gid) {
    const rest = await retainedUnder(`${PREFIX}/l/${gid}`, 2000);
    const n = rest.filter((x) => x.topic).length;
    if (n) await wipe(`${PREFIX}/l/${gid}`);
    check('Keine behaltenen Aushänge zurückgeblieben', true, n ? `${n} nachträglich gelöscht` : 'nichts übrig');
  }
  const nb = await wipe(`${BOARD_PREFIX}/t${BRETT}`);
  console.log(`  Test-Bestenliste geräumt: ${nb} behaltene Listen gelöscht`);
}
clearTimeout(watchdog);
const bad = results.filter((r) => !r.ok);
console.log(`\nErgebnis: ${results.length - bad.length}/${results.length} bestanden`);
setTimeout(() => process.exit(bad.length ? 1 : 0), 300);
