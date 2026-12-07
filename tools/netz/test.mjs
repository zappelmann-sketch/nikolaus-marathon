#!/usr/bin/env node
// Szenario-Tests für den Mehrspieler über die echten öffentlichen Broker.
//   node tools/netz/test.mjs                 alle Szenarien
//   node tools/netz/test.mjs basis spaet     nur diese
// Szenarien: basis · spaet · ausfall · dreissig · leiche · feind · broker · netzweg
// Jeder Lauf benutzt ein eigenes, zufälliges Themen-Präfix und räumt behaltene Nachrichten am Ende ab.
import { net, proto, META, PAL, TEST_PREFIX, sleep, rand, mkLobby, waitEvent, until, Bot, startWhenReady, crash, outage, raw, retainedUnder, wipe, consoleErrors } from './harness.mjs';
import { load } from './setup.mjs';

const results = [];
const log = (...a) => console.log('  ', ...a);
function check(name, ok, info = '') {
  results.push({ name, ok: !!ok, info });
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' – ' + info : ''}`);
  return !!ok;
}
const ms = (t0) => Math.round(performance.now() - t0);
const sessions = [];
const track = (s) => { sessions.push(s); return s; };
const keyOf = (b) => Bot.standKey(b.gameEnds.at(-1).standings);

async function joinVia(lobby, gid) { return track(await lobby.joinGame(gid)); }

// ───────────── 1. Basis: eröffnen, in der Liste sehen, beitreten, drei Runden, gleiche Endstände ─────────────
async function basis() {
  const la = mkLobby({ name: 'Test-Klaus', skew: -2000 });
  const lb = mkLobby({ name: 'Test-Niko', skew: 5000 });
  let t0 = performance.now();
  await Promise.all([la.connect(), lb.connect()]);
  log(`Lobbys verbunden in ${ms(t0)} ms (Leitungen: ${la.relay.up}/${la.relay.links.length})`);
  t0 = performance.now();
  const a = track(await la.createGame({ bots: true }));
  const ba = new Bot(a, { skew: -2000 });
  log(`Spiel ${a.id} eröffnet in ${ms(t0)} ms`);
  t0 = performance.now();
  await until(() => lb.games.some((g) => g.id === a.id), 15000, 'Spiel in der Liste');
  const g = lb.games.find((x) => x.id === a.id);
  check('Spiel erscheint bei zweitem Client in der Liste', g && g.title === 'Spiel von Test-Klaus' && g.state === 'open' && g.players === 1, `${ms(t0)} ms, ${JSON.stringify(g)}`);
  t0 = performance.now();
  const b = await joinVia(lb, a.id);
  const bb = new Bot(b, { skew: 5000 });
  log(`Beitritt in ${ms(t0)} ms`);
  await until(() => a.players.filter((p) => !p.isBot).length === 2 && b.players.length === 4, 8000, 'Besetzung');
  check('Beitritt: Besetzung bei beiden gleich (2 Menschen + 2 Bots)', a.players.map((p) => p.id).join() === b.players.map((p) => p.id).join() && a.players.length === 4,
    a.players.map((p) => `${p.name}${p.isBot ? '(Bot)' : ''}${p.isHost ? '(Host)' : ''}`).join(', '));
  check('Gastgeber-Rolle', a.isHost && !b.isHost && b.player(a.pid).isHost, '');
  check('Einladungslink', b.inviteUrl === `http://test.invalid/?spiel=${a.id}`, b.inviteUrl);
  await until(() => lb.games.find((x) => x.id === a.id)?.players === 2, 15000, 'Lobby zählt 2');
  check('Lobby zählt 2 Nikoläuse', true);
  // Uhrabgleich abwarten
  await until(() => b._clock.ok && b._clock.samples.length >= 3, 6000, 'Uhrabgleich');
  log(`Uhrabgleich: Versatz ${Math.round(b._clock.offset)} ms (soll ≈ -7000), RTT ${Math.round(b._clock.rtt)} ms`);
  check('Uhrendifferenz geschätzt', Math.abs(b._clock.offset - -7000) < 250, `${Math.round(b._clock.offset)} ms`);

  await startWhenReady(a, [1, 4, 6]);
  await until(() => ba.gameEnds.length && bb.gameEnds.length, 60000, 'Spielende');
  check('Drei Runden gestartet (bei beiden)', ba.starts.length === 3 && bb.starts.length === 3 && ba.starts.map((s) => s.nr + ':' + s.seed).join() === bb.starts.map((s) => s.nr + ':' + s.seed).join(),
    ba.starts.map((s) => s.nr).join('/'));
  const dStart = ba.starts.map((s, i) => Math.abs(s.realStart - bb.starts[i].realStart));
  check('startAt bei beiden gleichzeitig (Uhren verstellt um -2 s / +5 s)', bb.starts.every((s) => s.startAt != null) && Math.max(...dStart) < 300, `Abweichung ${dStart.map((x) => Math.round(x)).join('/')} ms`);
  const sameEnds = ba.ends.length === 3 && bb.ends.length === 3 && ba.ends.every((e, i) => JSON.stringify(e.results.map((r) => [r.id, r.score]).sort()) === JSON.stringify(bb.ends[i].results.map((r) => [r.id, r.score]).sort()));
  check('Rundenenden mit identischen Ergebnissen', sameEnds, ba.ends.map((e) => e.results.map((r) => r.score).join('+')).join(' | '));
  check('Identische Endstände', keyOf(ba) === keyOf(bb), keyOf(ba));
  check('Danach wieder Warteraum', a.state === 'room' && b.state === 'room');
  check('Zwischenstände kommen an', ba.lives > 5 && bb.lives > 5, `${ba.lives} / ${bb.lives}`);
  // gleich noch einmal
  await startWhenReady(a, [9]);
  await until(() => ba.gameEnds.length === 2 && bb.gameEnds.length === 2, 60000, 'zweites Spiel');
  check('Noch eine Runde mit denselben Leuten', keyOf(ba) === keyOf(bb) && a.seed === b.seed, keyOf(ba));
  b.leave();
  await until(() => a.players.filter((p) => !p.isBot).length === 1, 8000, 'Abschied');
  check('Abschied im Warteraum entfernt den Spieler', true);
  a.leave();
  await until(() => !lb.games.some((x) => x.id === a.id), 8000, 'Spiel verschwindet');
  check('Spiel verschwindet nach dem Gehen aus der Liste', true);
  la.disconnect(); lb.disconnect();
}

// ───────────── 2. Späteinsteiger ─────────────
async function spaet() {
  const la = mkLobby({ name: 'Test-Bommel' }), lb = mkLobby({ name: 'Test-Printe' }), lc = mkLobby({ name: 'Test-Stiefel' });
  await Promise.all([la.connect(), lb.connect(), lc.connect()]);
  const a = track(await la.createGame({ bots: false }));
  const ba = new Bot(a, { delay: 2500 });
  const b = await joinVia(lb, a.id);
  const bb = new Bot(b, { delay: 2500 });
  await until(() => a.players.length === 2, 8000, 'Besetzung');
  await startWhenReady(a, [2, 3, 5, 7]);
  await until(() => ba.starts.length === 2, 40000, 'Runde 2');
  // auf den Aushang zu Runde 2 warten (der zu Runde 1 kann noch unterwegs sein)
  await until(() => lc.games.some((g) => g.id === a.id && g.state === 'running' && g.round === 2), 15000, 'läuft in der Liste');
  const g = lc.games.find((x) => x.id === a.id);
  check('Laufendes Spiel in der Liste mit Runde', g.state === 'running' && g.round === 2 && g.total === 4, JSON.stringify(g));
  const c = await joinVia(lc, a.id);
  const bc = new Bot(c);
  check('Späteinsteiger wartet im Warteraum', c.state === 'running' && bc.starts.length === 0 && c.player(c.pid).waiting === true);
  await until(() => ba.gameEnds.length && bb.gameEnds.length && bc.gameEnds.length, 90000, 'Spielende');
  check('Späteinsteiger steigt zur nächsten Runde ein', bc.starts.length === 2 && bc.starts[0].index === 2, bc.starts.map((s) => s.index).join('/'));
  const cs = c.self.scores;
  check('Frühere Runden zählen 0', cs[2] == null && cs[3] == null && c.self.total === (cs[5] || 0) + (cs[7] || 0), JSON.stringify(cs));
  check('Identische Endstände (3 Menschen)', keyOf(ba) === keyOf(bb) && keyOf(bb) === keyOf(bc), keyOf(ba));
  a.leave(); b.leave(); c.leave();
  la.disconnect(); lb.disconnect(); lc.disconnect();
}

// ───────────── 3. Gastgeber fällt mitten im Spiel aus ─────────────
async function ausfall() {
  const lob = [mkLobby({ name: 'Test-Mandel' }), mkLobby({ name: 'Test-Zimt' }), mkLobby({ name: 'Test-Rodel', skew: 3000 }), mkLobby({ name: 'Test-Klaus 2', skew: -4000 })];
  await Promise.all(lob.map((l) => l.connect()));
  const a = track(await lob[0].createGame({ bots: true }));
  const bots = [new Bot(a)];
  const others = [];
  for (const l of lob.slice(1, 3)) { const s = await joinVia(l, a.id); others.push(s); bots.push(new Bot(s, { skew: l === lob[2] ? 3000 : 0 })); }
  await until(() => a.players.filter((p) => !p.isBot).length === 3, 8000, 'Besetzung');
  check('Bots füllen auf vier auf', a.players.length === 4 && a.players.filter((p) => p.isBot).length === 1);
  await startWhenReady(a, [4, 6, 1]);
  await until(() => bots.every((b) => b.starts.length === 2), 50000, 'Runde 2');
  const t0 = performance.now();
  crash(a);
  log('Gastgeber abgestürzt (ohne Abmeldung)');
  const expected = others.map((s) => s.pid).sort()[0];
  await until(() => others.some((s) => s.isHost), 30000, 'Übernahme');
  const nh = others.find((s) => s.isHost);
  check('Übernahme durch kleinste Spieler-ID', nh.pid === expected && others.every((s) => s.st.h === expected), `${ms(t0)} ms nach Absturz`);
  await until(() => lob[3].games.some((g) => g.id === a.id), 20000, 'Lobby zieht um');
  const g = lob[3].games.find((x) => x.id === a.id);
  check('Lobby-Anzeige zieht um', g && g.players === 2, JSON.stringify(g));
  const rem = bots.slice(1);
  await until(() => rem.every((b) => b.gameEnds.length), 90000, 'Spielende nach Übernahme');
  check('Spiel läuft nach Übernahme bis zum Ende', rem.every((b) => b.ends.length === 3), rem.map((b) => b.ends.length).join('/'));
  check('Abgestürzter Gastgeber: getrennt, Runde 2 mit 0', others[0].player(a.pid).connected === false && others[0].player(a.pid).scores[6] === 0, JSON.stringify(others[0].player(a.pid).scores));
  check('Identische Endstände nach Übernahme', keyOf(rem[0]) === keyOf(rem[1]), keyOf(rem[0]));
  // Will hat den alten Aushang gelöscht?
  await sleep(1500);
  const left = await retainedUnder(`${TEST_PREFIX}/l/${a.id}`, 2000);
  check('Alter Aushang des Gastgebers ist gelöscht (Last Will / Nachfolger)', !left.some((x) => x.topic && x.topic.endsWith('/' + a.pid)), JSON.stringify(left.map((x) => x.topic && x.topic.split('/').pop())));
  for (const s of others) s.leave();
  lob.forEach((l) => l.disconnect());
}

// ───────────── 4. Dreißig Testspieler ─────────────
async function dreissig() {
  const N = 30;
  const host = mkLobby({ name: 'Test-Klaus' });
  await host.connect();
  const a = track(await host.createGame({ bots: true }));
  const bots = [new Bot(a, { delay: 1500 })];
  const t0 = performance.now();
  const joiners = [];
  // in Wellen beitreten (ein öffentlicher Broker drosselt neue Verbindungen je Adresse)
  for (let w = 0; w < N - 1; w += 6) {
    const wave = [];
    for (let i = w; i < Math.min(N - 1, w + 6); i++) {
      const l = mkLobby({ name: `Test-Spieler ${i + 2}` });
      wave.push(l.joinGame(a.id).then((s) => { track(s); joiners.push(s); bots.push(new Bot(s, { delay: 1000 + (i % 5) * 300 })); }, (e) => log('Beitritt fehlgeschlagen:', e.message)));
    }
    await Promise.all(wave);
  }
  log(`${joiners.length} beigetreten in ${ms(t0)} ms`);
  await until(() => a.players.length === N && joiners.every((s) => s.players.length === N), 20000, 'Besetzung 30');
  check('30 Menschen in einem Spiel, Besetzung überall gleich', joiners.every((s) => s.players.map((p) => p.id).join() === a.players.map((p) => p.id).join()), `${a.players.length} Spieler, keine Bots: ${a.players.every((p) => !p.isBot)}`);
  const chunks = proto.chunkRows(a._rows()).length;
  log(`Stand wird in ${chunks} Teilen verschickt`);
  const stat0 = bots.map((b) => b.s.relay.stats.in);
  const t1 = performance.now();
  await startWhenReady(a, [4, 6]);
  await until(() => bots.every((b) => b.gameEnds.length), 90000, 'Spielende bei allen 30');
  const secs = (performance.now() - t1) / 1000;
  const inRates = bots.map((b, i) => (b.s.relay.stats.in - stat0[i]) / secs);
  log(`Empfang je Client: Mittel ${Math.round(inRates.reduce((x, y) => x + y) / N)} Nachrichten/s (über beide Broker, vor dem Entdoppeln), Spiel dauerte ${secs.toFixed(1)} s`);
  const keys = new Set(bots.map(keyOf));
  check('Alle 30 haben identische Endstände', keys.size === 1, [...keys][0].slice(0, 120) + '…');
  check('Alle 30 haben beide Rundenenden', bots.every((b) => b.ends.length === 2));
  const gotLive = bots.filter((b) => b.lives > 0).length;
  check('Zwischenstände gedrosselt, kommen aber an', gotLive === N, `${gotLive}/${N} Clients bekamen Zwischenstände; Takt bei mehr als 24 Menschen: Flug 2/s, sonst 0,5/s`);
  for (const s of joiners) s.leave();
  a.leave();
  host.disconnect();
}

// ───────────── 5. Karteileiche ─────────────
async function leiche() {
  const gid = proto.randomId(), pid = proto.randomId();
  const gid2 = proto.randomId(), pid2 = proto.randomId();
  const T = proto.topics(TEST_PREFIX);
  // Leiche 1: behaltener Aushang, dessen Gastgeber sauber (ohne Will) verschwunden ist
  for (const b of net.BROKERS) {
    const c = await raw(b.url);
    c.publish(T.ad(gid, pid), JSON.stringify({ i: 'leiche1', t: 'a', on: 'Test-Geist', n: 3, st: 'o', r: 0, tt: 10 }), true);
    await sleep(300);
    c.close();
  }
  const l = mkLobby({ name: 'Test-Zimt' });
  await l.connect();
  // Leiche 2: Gastgeber war frisch zu sehen und schweigt dann
  const c2 = await raw(net.BROKERS[0].url);
  c2.publish(T.ad(gid2, pid2), JSON.stringify({ i: 'leiche2', t: 'a', on: 'Test-Gespenst', n: 2, st: 'r', r: 3, tt: 10 }), true);
  await sleep(1500);
  c2.close();
  check('Frisch gesehener Gastgeber wird angezeigt', l.games.some((g) => g.id === gid2));
  await sleep(4000);
  check('Uralter behaltener Aushang wird nie angezeigt', !l.games.some((g) => g.id === gid), JSON.stringify(l.games.map((g) => g.title)));
  const t0 = performance.now();
  await until(() => !l.games.some((g) => g.id === gid2), 30000, 'Leiche 2 verschwindet');
  check('Schweigender Gastgeber verschwindet aus der Liste', true, `nach ${Math.round(ms(t0) / 1000 + 1.5)} s Stille`);
  await until(() => l.stats.killed >= 2, 60000, 'Karteileichen gelöscht');
  await sleep(1200);
  const left = await retainedUnder(`${TEST_PREFIX}/l`, 2500);
  check('Karteileichen auf den Brokern gelöscht', !left.some((x) => x.topic && (x.topic.includes(gid) || x.topic.includes(gid2))), JSON.stringify(left));
  l.disconnect();
}

// ───────────── 6. Feindlicher Client ─────────────
async function feind() {
  const la = mkLobby({ name: 'Test-Klaus' }), lb = mkLobby({ name: 'Test-Niko' }), le = mkLobby({ name: 'Test-Bommel' });
  await Promise.all([la.connect(), lb.connect(), le.connect()]);
  const a = track(await la.createGame({ bots: false }));
  const ba = new Bot(a, { delay: 1500 });
  const b = await joinVia(lb, a.id);
  const bb = new Bot(b, { delay: 1500 });
  await until(() => a.players.length === 2, 8000, 'Besetzung');
  const errs0 = consoleErrors.length;
  const T = proto.topics(TEST_PREFIX);
  const evil = proto.randomId();
  const conns = await Promise.all(net.BROKERS.map((x) => raw(x.url)));
  const pub = (topic, payload, retain = false) => conns.forEach((c) => c.publish(topic, payload, retain));
  const me = T.game(a.id, evil);
  // Müll aller Art
  const junk = ['nicht json', '{"i":1}', '[1,2,3]', 'null', '{"i":"x","t":"s"}', '{"i":"y","t":"s","v":1e99,"he":-5,"k":0,"n":1,"ps":"nein"}',
    JSON.stringify({ i: 'z1', t: 'l', q: 'x', d: { p: 'NaN', sc: 1e9, '<b>': 1 } }), 'x'.repeat(5000), JSON.stringify({ i: 'z2', t: 'r', q: 1, s: 1e9 }),
    JSON.stringify({ i: 'z3', t: '__proto__', a: 1 }), JSON.stringify({ i: 'z4', t: 'p', a: 'nan' }), JSON.stringify({ i: 'z5', t: 'o', b: 1, r: [[b.pid, -1e15, -3]] })];
  for (const j of junk) pub(me, j);
  // Beitritt mit gefährlichem Namen und unsinniger Farbe
  pub(me, JSON.stringify({ i: 'e1', t: 'j', n: '<img src=x onerror=alert(1)>Ätzend', c: 999 }));
  // Fälschung: Stand mit hoher Epoche vom Angreifer (Gastgeber lebt)
  const fake = (v, he) => JSON.stringify({ i: 'e' + v, t: 's', v, he, h: evil, k: 0, n: 1, st: 'run', gn: 9, sd: 5, rs: [1], ix: 0, q: 99, ph: 'd', at: 0, nb: 0, bo: 0, on: 'Böse',
    ps: [[evil, 'Böse', 0, 1, [100]], [b.pid, 'Opfer', 0, 1, [0]]] });
  await sleep(800);
  for (let k = 0; k < 5; k++) pub(me, fake(1000 + k, 999));
  // Ergebnis im Namen des Opfers mit Unsinnswert (Schummeln geht, aber geklemmt)
  // Flut
  for (let k = 0; k < 400; k++) pub(me, JSON.stringify({ i: 'f' + k, t: 'b', v: 1 }));
  // 30 erfundene Spieler fluten den Beitritt
  for (let k = 0; k < 30; k++) pub(T.game(a.id, proto.randomId()), JSON.stringify({ i: 'g' + k, t: 'j', n: 'Flut ' + k, c: k }));
  // Ein Lobby-Aushang mit Unsinn
  pub(T.ad(proto.randomId(), evil), JSON.stringify({ i: 'h1', t: 'a', on: '<script>alert(1)</script>', n: -5, st: 'x', r: 99, tt: 1e9 }));
  await sleep(3000);
  const evilP = a.player(evil);
  check('Gefährlicher Name gesäubert, Farbe aus der Palette', evilP && evilP.name === 'img srcx onerror' && !/[<>=()]/.test(evilP.name) && evilP.name.length <= 16 && PAL.players.includes(evilP.color),
    evilP && JSON.stringify([evilP.name, evilP.color]));
  check('Gefälschter Stand ignoriert (Gastgeber bleibt)', a.isHost && b.st.h === a.pid && b.st.he === 1 && b.state === 'room', `h=${b.st.h === a.pid ? 'echt' : 'FALSCH'} he=${b.st.he}`);
  const humans = a.players.length;
  check('Beitritts-Flut begrenzt', humans <= 2 + 1 + 30 && humans >= 3, `${humans} Einträge`);
  check('Keine Ausnahmen durch Müll', consoleErrors.length === errs0, consoleErrors.slice(errs0).join(' | ').slice(0, 300));
  check('Lobby-Aushang mit Unsinn gesäubert', le.games.every((g) => !/[<>]/.test(g.title) && g.players >= 0 && g.total <= 10), JSON.stringify(le.games.filter((g) => g.title.includes('script'))));
  // Spiel geht trotzdem: erfundene Spieler blockieren nicht (sie gelten nach 10 s ohne Lebenszeichen als getrennt)
  // erfundene Spieler sind nie bereit; sie gelten nach 10 s ohne Lebenszeichen als getrennt und blockieren dann nicht mehr
  check('Erfundene Spieler blockieren den Start zunächst (nicht bereit)', !a.canStart, a.startHint);
  await startWhenReady(a, [4], 40000);
  // Angreifer meldet zwischendurch Unsinnspunkte im Namen des Opfers
  await sleep(1000);
  pub(T.game(a.id, b.pid), JSON.stringify({ i: 'k1', t: 'r', q: a.st.q, s: 1e9 }));
  await until(() => ba.gameEnds.length && bb.gameEnds.length, 60000, 'Spielende trotz Angriff');
  const sc = bb.ends[0].results.find((r) => r.id === b.pid).score;
  check('Runde endet trotz Angriff, Punkte geklemmt (0..100)', sc >= 0 && sc <= 100 && keyOf(ba) === keyOf(bb), `Opfer: ${sc}`);
  conns.forEach((c) => c.close());
  a.leave(); b.leave();
  la.disconnect(); lb.disconnect(); le.disconnect();
}

// ───────────── 7. Ein Broker fällt aus ─────────────
async function broker() {
  const dead = { url: 'wss://127.0.0.1:9/mqtt', rate: 10 };
  const brokers = [net.BROKERS[0], dead];
  const la = mkLobby({ name: 'Test-Klaus', brokers }), lb = mkLobby({ name: 'Test-Niko', brokers: [dead, net.BROKERS[0]] });
  await Promise.all([la.connect(), lb.connect()]);
  const a = track(await la.createGame({ bots: true }));
  const ba = new Bot(a);
  const b = await joinVia(lb, a.id);
  const bb = new Bot(b);
  await startWhenReady(a, [1, 4]);
  await until(() => ba.gameEnds.length && bb.gameEnds.length, 60000, 'Spielende mit einem Broker');
  check('Spiel läuft mit nur einem erreichbaren Broker', keyOf(ba) === keyOf(bb), `Leitungen oben: ${a.relay.up}/${a.relay.links.length}`);
  // Während des Spiels eine Leitung kappen (die andere trägt weiter, die gekappte verbindet neu)
  const lc = mkLobby({ name: 'Test-Zimt' }), ld = mkLobby({ name: 'Test-Rodel' });
  await Promise.all([lc.connect(), ld.connect()]);
  const c = track(await lc.createGame({ bots: false }));
  const bc = new Bot(c, { delay: 3000 });
  const d = await joinVia(ld, c.id);
  const bd = new Bot(d, { delay: 3000 });
  await startWhenReady(c, [6, 9]);
  await until(() => bc.starts.length === 1, 20000, 'Start');
  await sleep(1500);
  c.relay._dropLink(0); d.relay._dropLink(1);
  await until(() => bc.gameEnds.length && bd.gameEnds.length, 90000, 'Spielende trotz gekappter Leitungen');
  check('Gekappte Leitung: Spiel läuft weiter, Leitung verbindet neu', keyOf(bc) === keyOf(bd) && c.relay.up === 2 && d.relay.up === 2, `Leitungen ${c.relay.up}/${d.relay.up}`);
  a.leave(); b.leave(); c.leave(); d.leave();
  [la, lb, lc, ld].forEach((l) => l.disconnect());
}

// ───────────── 8. Netz weg und wieder da ─────────────
async function netzweg() {
  const la = mkLobby({ name: 'Test-Klaus' }), lb = mkLobby({ name: 'Test-Niko' }), lc = mkLobby({ name: 'Test-Bommel' });
  await Promise.all([la.connect(), lb.connect(), lc.connect()]);
  const a = track(await la.createGame({ bots: false }));
  const ba = new Bot(a, { delay: 6000 });
  const b = await joinVia(lb, a.id), c = await joinVia(lc, a.id);
  const bb = new Bot(b, { delay: 6000 }), bc = new Bot(c, { delay: 6000 });
  await until(() => a.players.length === 3, 8000, 'Besetzung');
  await startWhenReady(a, [4, 6, 1]);
  await until(() => ba.starts.length === 1, 20000, 'Start');
  outage(c, 16000);
  log('Spieler C: 16 s ohne Netz');
  await until(() => a.player(c.pid).connected === false, 20000, 'als getrennt markiert');
  // B erfährt es mit dem nächsten Stand des Gastgebers (gebündelt alle 200 ms plus Laufzeit)
  const seenByB = await until(() => b.player(c.pid).connected === false, 3000, 'B sieht die Trennung').then(() => true, () => false);
  check('Getrennter Spieler wird markiert (beim Gastgeber und bei B)', seenByB);
  await until(() => ba.ends.length >= 1, 40000, 'Runde endet ohne den Getrennten');
  check('Getrennter blockiert das Rundenende nicht', ba.ends[0].results.find((r) => r.id === c.pid) != null, 'Punkte des Getrennten: ' + ba.ends[0].results.find((r) => r.id === c.pid)?.score);
  await until(() => a.player(c.pid).connected === true, 40000, 'wieder verbunden');
  check('Kommt zurück und ist wieder verbunden', true);
  await until(() => ba.gameEnds.length && bb.gameEnds.length && bc.gameEnds.length, 90000, 'Spielende');
  check('Rückkehrer spielt weiter', bc.starts.length >= 2 && bc.ends.length >= 2, `C hat ${bc.starts.length} Runden gestartet, Punkte ${JSON.stringify(c.self.scores)}`);
  check('Endstände gleich (mit Rückkehrer)', keyOf(ba) === keyOf(bb) && keyOf(bb) === keyOf(bc), keyOf(ba));
  a.leave(); b.leave(); c.leave();
  [la, lb, lc].forEach((l) => l.disconnect());
}

// ───────────── 9. Warteraum mit Bereit-Knopf (Vertrag B) ─────────────
async function bereit() {
  const lob = ['Test-Klaus', 'Test-Niko', 'Test-Bommel', 'Test-Printe'].map((name) => mkLobby({ name }));
  await Promise.all(lob.map((l) => l.connect()));
  const a = track(await lob[0].createGame({ bots: true }));
  const ba = new Bot(a, { delay: 800 });
  const humans = (s) => s.players.filter((p) => !p.isBot).length;
  check('Allein: kein Start, Hinweis', !a.canStart && a.ready === true && a.startHint === 'Warte auf einen zweiten Nikolaus', a.startHint);
  const b = await joinVia(lob[1], a.id);
  const bb = new Bot(b, { ready: false, delay: 800 });
  await until(() => humans(a) === 2, 8000, 'zu zweit');
  check('Genau zwei Menschen: Eröffner darf sofort starten (B nicht bereit)', a.canStart && !b.canStart && !a.player(b.pid).ready && b.ready === false, `${a.startHint} / ${b.startHint}`);
  const c = await joinVia(lob[2], a.id);
  const bc = new Bot(c, { ready: false, delay: 800 });
  await until(() => humans(a) === 3 && humans(b) === 3, 8000, 'zu dritt');
  check('Drei Menschen, keiner bereit: kein Start', !a.canStart && a.startHint === '1 von 3 sind bereit', a.startHint);
  a.start([4]);
  await sleep(1500);
  check('start() wird ohne Bereitschaft verweigert', a.state === 'room' && ba.starts.length === 0 && bb.starts.length === 0, a.state);
  b.setReady(true);
  check('Eigene Bereitschaft sofort sichtbar', b.ready && b.self.ready);
  await until(() => a.player(b.pid).ready && c.player(b.pid)?.ready, 8000, 'B bereit bei A und C');
  check('B bereit: bei allen sichtbar, Start noch gesperrt', !a.canStart && a.startHint === '2 von 3 sind bereit', a.startHint);
  c.setReady(true);
  await until(() => a.canStart, 8000, 'alle bereit');
  check('Alle bereit: Start erlaubt', a.startHint === 'Alle bereit – los!' && a.players.every((p) => p.ready), a.startHint);
  c.setReady(false);
  await until(() => !a.canStart, 8000, 'C nimmt zurück');
  check('Bereitschaft zurücknehmen sperrt den Start wieder', !a.player(c.pid).ready);
  c.setReady(true);
  await startWhenReady(a, [4]);
  await until(() => [ba, bb, bc].every((x) => x.gameEnds.length), 60000, 'Spielende');
  check('Spiel mit drei bereiten Menschen läuft, gleicher Endstand', keyOf(ba) === keyOf(bb) && keyOf(bb) === keyOf(bc));
  await until(() => a.state === 'room' && b.state === 'room' && c.state === 'room', 5000, 'Warteraum');
  await sleep(500);
  check('Nach dem Spiel: alle wieder nicht bereit', !b.ready && !c.ready && !a.player(b.pid).ready && !a.player(c.pid).ready && !a.canStart, a.startHint);
  // Gastgeberwechsel übernimmt den Stand der Bereitschaft
  const d = await joinVia(lob[3], a.id);
  new Bot(d, { ready: false });
  await until(() => humans(a) === 4, 8000, 'zu viert');
  b.setReady(true);
  await until(() => a.player(b.pid).ready && c.player(b.pid).ready && d.player(b.pid).ready, 8000, 'B bereit überall');
  a.leave();
  const rest = [b, c, d];
  await until(() => { const h = rest.find((s) => s.isHost); return h && rest.every((s) => s.st && s.st.h === h.pid && humans(s) === 3); }, 15000, 'Übergabe');
  const nh = rest.find((s) => s.isHost);
  const ok = rest.filter((s) => s !== nh).every((s) => nh.player(s.pid).ready === (s === b));
  check('Gastgeberwechsel übernimmt die Bereitschaft', ok && !nh.canStart, `neuer Gastgeber ${nh.self.name}: ${nh.startHint}`);
  for (const s of rest) s.leave();
  lob.forEach((l) => l.disconnect());
}

// ───────────── 10. Bestenliste (Vertrag C) ─────────────
/** Behaltene Bestenlisten je Broker lesen: Map(url → Map(thema → Anzahl Einträge)). */
async function retainedLists(prefix, ms = 2500) {
  const out = new Map();
  const { BOARD_BROKERS } = await load('net/board.js');
  await Promise.all(BOARD_BROKERS.map(async (b) => {
    const m = new Map();
    out.set(b.url, m);
    try {
      const c = await raw(b.url);
      c.on('message', (x) => { if (x.payload.length) { try { m.set(x.topic.slice(prefix.length + 1), JSON.parse(new TextDecoder().decode(x.payload)).e.length); } catch { m.set(x.topic, -1); } } });
      // genaue Themen statt '#': EMQX liefert Behaltenes über Wildcards nur unzuverlässig (broker-check: retainWildcard false)
      const { dayKey } = await load('net/board.js');
      await c.subscribe(['solo', 'multi', 'd' + dayKey()].map((k) => `${prefix}/${k}`));
      await sleep(ms);
      c.close();
    } catch (e) { m.set('fehler', e.message); }
  }));
  return out;
}
/** Die drei Listen auf allen Brokern löschen (wie ein Broker-Neustart, der alles Behaltene verliert). */
async function wipeLists(prefix) {
  const { dayKey } = await load('net/board.js');
  const { BOARD_BROKERS } = await load('net/board.js');
  await Promise.all(BOARD_BROKERS.map(async (b) => {
    try { const c = await raw(b.url); for (const k of ['solo', 'multi', 'd' + dayKey()]) c.publish(`${prefix}/${k}`, '', true); await sleep(600); c.close(); } catch { /* egal */ }
  }));
}
/** Broker, die Behaltenes verlässlich halten (EMQX behält seit Dezember 2026 nur unzuverlässig – nur zur Info). */
const rel = (rl) => [...rl].filter(([u]) => !u.includes('emqx')).map(([, m]) => m);
const memStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

async function brett() {
  const BP = TEST_PREFIX + '/b';
  const mk = (storage, extra = {}) => new net.Board({ prefix: BP, storage, ...extra });
  // lokal: kürzen auf 50, sortieren, doppelt Eingetragenes nur einmal, Unsinn geklemmt
  const off = mk(null, { offline: true });
  for (let k = 0; k < 60; k++) await off.submit({ kind: 'solo', name: 'Test-' + k, color: PAL.players[k % 8], total: k * 10, players: 1, rank: 1 });
  const l = off.list('solo', 100);
  check('Lokal: beste 50, absteigend', l.length === 50 && l[0].total === 590 && l[49].total === 100 && l.every((e, i) => !i || l[i - 1].total >= e.total), `${l.length} Einträge`);
  const p1 = await off.submit({ kind: 'multi', name: 'Test-Doppelt', color: PAL.players[1], total: 512, players: 3, rank: 2 });
  const p2 = await off.submit({ kind: 'multi', name: 'Test-Doppelt', color: PAL.players[1], total: 512, players: 3, rank: 2 });
  const w = await off.submit({ kind: 'multi', name: '<b>Sehr-langer-Name-ohne-Ende</b>', color: 'lila', total: 99999, players: -4, rank: 9 });
  const wl = off.list('multi').find((e) => e.total === 1000);
  check('Lokal: Doppeltes einmal, Unsinn geklemmt', p1.place === 1 && p2.place === 1 && w.place === 1 && off.list('multi').length === 2 && wl && wl.name.length <= 16 && !/[<>]/.test(wl.name) && wl.players === 1 && wl.rank === 1 && PAL.players.includes(wl.color), JSON.stringify(wl));
  check('Unbekannte Art wird abgelehnt', (await off.submit({ kind: 'quatsch', total: 5 })).place === 0 && off.list('quatsch').length === 0);

  // A trägt ein (verbindet dabei von selbst), Speicher übersteht ein Neuladen
  const sa = memStore();
  const A = mk(sa);
  const ra = await A.submit({ kind: 'solo', name: 'Test-Klaus', color: PAL.players[3], total: 640, players: 4, rank: 1 });
  await A.submit({ kind: 'multi', name: 'Test-Klaus', color: PAL.players[3], total: 500, players: 2, rank: 2 });
  await A.submit({ kind: 'daily', name: 'Test-Klaus', color: PAL.players[3], total: 300, players: 4, rank: 3 });
  const A2 = mk(sa, { offline: true });
  check('Eintrag sofort lokal, auch nach Neuladen', ra.place === 1 && A2.list('solo').length === 1 && A2.list('solo')[0].self === true && A2.list('daily').length === 1 && A2.list('multi')[0].total === 500);
  await until(() => A.status === 'online', 15000, 'A verbunden');
  let t0 = performance.now();
  let rl;
  for (;;) {
    rl = await retainedLists(BP, 1500);
    if (rel(rl).every((m) => m.size === 3)) break;
    if (performance.now() - t0 > 20000) break;
  }
  check('Listen liegen behalten auf den verlässlichen Brokern (solo, multi, Tag)', rel(rl).every((m) => m.size === 3), JSON.stringify([...rl].map(([u, m]) => [u.split('/')[2], [...m]])));

  // B kommt neu dazu und bekommt alles; B trägt ein, A hört live mit
  const B = mk(memStore());
  t0 = performance.now();
  await B.connect();
  await until(() => B.list('solo').length === 1 && B.list('multi').length === 1 && B.list('daily').length === 1, 15000, 'B hat die Listen');
  check('Neuer Teilnehmer bekommt die Listen', B.list('solo')[0].name === 'Test-Klaus' && B.list('solo')[0].self === false, `${ms(t0)} ms`);
  await B.submit({ kind: 'multi', name: 'Test-Niko', color: PAL.players[5], total: 700, players: 2, rank: 1 });
  t0 = performance.now();
  await until(() => A.list('multi').length === 2, 15000, 'A sieht B');
  check('Neuer Eintrag kommt bei allen an (Mehrspieler)', A.list('multi').map((e) => e.name).join() === 'Test-Niko,Test-Klaus' && A.list('multi')[0].self === false, `${ms(t0)} ms`);

  // Unsinn auf dem Broker: gültige Einträge werden übernommen, der Rest verworfen, die Liste wird geheilt
  const nowS = Math.floor(Date.now() / 1000);
  const evil = await raw(net.BROKERS[0].url);
  evil.publish(`${BP}/solo`, JSON.stringify({ i: 'junk1', t: 'B', e: [[proto.randomId(), 'Test-Zuviel', 0, 5000, 1, 1, nowS], [proto.randomId(), 'Test-Zukunft', 0, 100, 1, 1, nowS + 86400],
    ['kurz', 'X', 0, 1, 1, 1, nowS], [proto.randomId(), 'Test-Echt', 1, 333, 2, 2, nowS], 'quatsch', [proto.randomId(), { n: 1 }, 0, 1, 1, 1, nowS], [proto.randomId(), 'Test-Platz', 0, 50, 2, 7, nowS]] }), true);
  await until(() => A.list('solo').length === 2 && B.list('solo').length === 2, 10000, 'gültiger Eintrag übernommen');
  check('Unsinn verworfen, Gültiges übernommen', A.list('solo').map((e) => e.name).join() === 'Test-Klaus,Test-Echt', A.list('solo').map((e) => `${e.name}:${e.total}`).join());
  evil.close();
  t0 = performance.now();
  for (;;) {
    rl = await retainedLists(BP, 1500);
    if (rel(rl).every((m) => m.get('solo') === 2)) break;
    if (performance.now() - t0 > 20000) break;
  }
  check('Überschriebene Liste wird auf allen Brokern geheilt', rel(rl).every((m) => m.get('solo') === 2), JSON.stringify([...rl].map(([u, m]) => [u.split('/')[2], [...m]])));

  // Broker verliert alles, während niemand verbunden ist; wer die Liste lokal hat, legt sie beim Verbinden wieder ab
  A.disconnect(); B.disconnect();
  await sleep(500);
  await wipeLists(BP);
  rl = await retainedLists(BP, 1500);
  const gone = rel(rl).every((m) => m.size === 0);
  const C = mk(sa);
  await C.connect();
  t0 = performance.now();
  for (;;) {
    rl = await retainedLists(BP, 1500);
    if (rel(rl).every((m) => m.size === 3)) break;
    if (performance.now() - t0 > 25000) break;
  }
  check('Nach Broker-Verlust: lokale Liste heilt die Broker', gone && rel(rl).every((m) => m.size === 3) && rel(rl).every((m) => m.get('multi') === 2), `geheilt nach ${ms(t0)} ms: ${JSON.stringify([...rl].map(([u, m]) => [u.split('/')[2], [...m]]))}`);
  check('Kein Seitenfehler im Abgleich', !consoleErrors.some((e) => e.includes('Bestenliste')), consoleErrors.filter((e) => e.includes('Bestenliste')).join(' | ').slice(0, 200));
  C.disconnect();
}

const ALL = { basis, spaet, ausfall, dreissig, leiche, feind, broker, netzweg, bereit, brett };
const pick = process.argv.slice(2).filter((x) => ALL[x]);
const run = pick.length ? pick : Object.keys(ALL);
console.log(`Themen-Präfix dieses Laufs: ${TEST_PREFIX}`);
const watchdog = setTimeout(() => { console.log('Notbremse: Gesamtzeit überschritten'); process.exit(3); }, 30 * 60000);
for (const name of run) {
  console.log(`\n▶ ${name}`);
  const t0 = performance.now();
  try { await ALL[name](); } catch (e) { check(`${name}: Ablauf`, false, e.message); }
  for (const s of sessions.splice(0)) { try { if (s.state !== 'ended') s.leave(); } catch { /* egal */ } }
  console.log(`  (${(ms(t0) / 1000).toFixed(1)} s)`);
}
await sleep(1500);
const wiped = await wipe(TEST_PREFIX);
const rest = await retainedUnder(TEST_PREFIX, 2000);
check('Aufgeräumt: keine behaltenen Testnachrichten mehr', !rest.some((x) => x.topic), `${wiped} Reste gelöscht`);
const bad = results.filter((r) => !r.ok);
console.log(`\nErgebnis: ${results.length - bad.length}/${results.length} Prüfungen bestanden${bad.length ? ' – FEHLGESCHLAGEN: ' + bad.map((r) => r.name).join('; ') : ''}`);
clearTimeout(watchdog);
setTimeout(() => process.exit(bad.length ? 1 : 0), 300);
