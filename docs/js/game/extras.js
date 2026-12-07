// Ostereier, Orden und Zugaben. Alles hier ist Kür: Fehlt diese Datei oder wirft sie einen Fehler, läuft das Spiel trotzdem.
//
// Was hier steckt (Auflösung auch auf der Projektseite):
//   - Jecken-Modus: Logo siebenmal antippen, ALAAF tippen oder den Konami-Code eingeben → Konfetti statt Schnee
//   - Dicker Pitter: elfmal auf den Dom tippen → die größte Glocke des Doms läutet
//   - Sittich-Suche: vier Halsbandsittiche sitzen in der Stadt; wer sie antippt, sammelt sie ein
//   - Schwarzfahrer: Wer am Start lange nichts tut, bekommt Besuch von Hans Muff (antippen = erwischt)
//   - Orden für besondere Leistungen und Funde, Feuerwerk ab 900 Punkten, Grüße zu besonderen Tagen und Uhrzeiten
//   - Konsole: window.nikolaus.hilfe()
import * as THREE from 'three';
import { PAL } from '../core/build.js';
import { store, clamp, fmt } from '../core/util.js';
import { MAP } from '../world/map.js';

export const ORDEN = [
  { id: 'nacht1', name: 'Erste Nacht', text: 'Einen Marathon zu Ende geflogen' },
  { id: 'treffer', name: 'Volltreffer', text: '100 Punkte in einer Runde' },
  { id: 'gold', name: 'Goldenes Buch', text: '900 Punkte oder mehr in einer Nacht' },
  { id: 'sterne', name: 'Zehn mal drei', text: 'Drei Sterne in allen zehn Runden' },
  { id: 'sieger', name: 'Oberklaus', text: 'Eine Nacht als Erster beendet' },
  { id: 'laterne', name: 'Rote Laterne', text: 'Eine Nacht als Letzter beendet. Auch das will gekonnt sein.' },
  { id: 'funk', name: 'Nikolaus-Funk', text: 'Eine Nacht mit anderen gespielt' },
  { id: 'tag', name: 'Tagesstrecke', text: 'Die Strecke des Tages geflogen' },
  { id: 'eule', name: 'Nachtschwärmer', text: 'Zwischen Mitternacht und fünf Uhr geflogen' },
  { id: 'kunst', name: 'Kunstpause', text: 'Null Punkte in einer Runde', hint: 'Manchmal ist weniger mehr. Viel weniger.' },
  { id: 'elf', name: 'Elferrat', text: 'Genau elf Punkte in einer Runde', hint: 'Die kölsche Glückszahl.' },
  { id: 'jeck', name: 'Jeck', text: 'Den Jecken-Modus gefunden', hint: 'Das Logo mag es, wenn man es siebenmal antippt.' },
  { id: 'pitter', name: 'Dicker Pitter', text: 'Die größte Glocke des Doms geläutet', hint: 'Elfmal am Dom anklopfen.' },
  { id: 'sittich', name: 'Sittichflüsterer', text: 'Alle vier Halsbandsittiche gefunden', hint: 'Vier grüne Gäste sitzen irgendwo in der Stadt.' },
  { id: 'muff', name: 'Kontrolleur', text: 'Hans Muff beim Schwarzfahren erwischt', hint: 'Am Start einfach mal eine Weile nichts tun.' },
  { id: 'heinzel', name: 'Der Siebzehnte', text: 'Das Heinzelmännchen im Schlitten entdeckt', hint: 'Im Schlitten sitzen nicht nur sechzehn.' },
];

const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'];
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Color(), _s1 = {}, _s2 = {};
const $ = (id) => document.getElementById(id);

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

export function initExtras(ctx, game, menu) {
  const { ui, audio, engine, fx, input } = ctx;
  const world = ctx.world;
  const sleigh = world.sleigh;
  const spots = (world.city && world.city.spots) || {};
  const inMenu = () => game.state === 'menu' || game.state === 'end';

  // ───────────── Meldungen nacheinander statt übereinander ─────────────
  const queue = [];
  let talking = false;
  const nextSay = () => {
    const q = queue.shift();
    if (!q) { talking = false; return; }
    talking = true;
    ui.toast(q[0], q[1]);
    setTimeout(nextSay, q[1] + 300);
  };
  const say = (text, ms = 3400) => { queue.push([text, ms]); if (!talking) nextSay(); };

  // ───────────── Orden ─────────────
  const hasHeinzel = !!(sleigh.heinzel && sleigh.heinzel.isObject3D);
  const list = ORDEN.filter((o) => o.id !== 'heinzel' || hasHeinzel);
  const got = new Set((store.get('orden', []) || []).filter((id) => list.some((o) => o.id === id)));
  const ordenBtn = document.createElement('button');
  ordenBtn.className = 'iconbtn';
  ordenBtn.id = 'btn-orden';
  const foot = document.querySelector('.start-foot');
  if (foot) foot.insertBefore(ordenBtn, foot.querySelector('.textlink'));
  const ordenScreen = document.createElement('section');
  ordenScreen.id = 'screen-orden';
  ordenScreen.className = 'screen dim';
  ordenScreen.hidden = true;
  ordenScreen.innerHTML = '<div class="card wide"><h2>Orden</h2><p class="muted orden-sub"></p><div class="ordenlist scroll"></div><button class="btn">Zurück</button></div>';
  $('ui').insertBefore(ordenScreen, $('loading'));
  const renderOrden = () => {
    ordenBtn.textContent = `Orden ${got.size}/${list.length}`;
    ordenScreen.querySelector('.orden-sub').textContent = got.size === list.length ? 'Alle beisammen. Der Nikolaus zieht die Mitra.' : 'Manche gibt es fürs Fliegen, manche fürs Suchen.';
    const box = ordenScreen.querySelector('.ordenlist');
    box.replaceChildren();
    for (const o of list) {
      const on = got.has(o.id);
      const row = document.createElement('div');
      row.className = 'orden' + (on ? ' on' : '');
      const medal = document.createElement('i');
      const txt = document.createElement('div');
      const b = document.createElement('b');
      const s = document.createElement('span');
      b.textContent = on || !o.hint ? o.name : 'Geheimer Orden';
      s.textContent = on || !o.hint ? o.text : o.hint;
      txt.append(b, s);
      row.append(medal, txt);
      box.append(row);
    }
  };
  ordenBtn.addEventListener('click', () => { audio.play('click'); renderOrden(); ordenScreen.hidden = false; });
  ordenScreen.querySelector('.btn').addEventListener('click', () => { audio.play('click'); ordenScreen.hidden = true; });
  renderOrden();
  const award = (id) => {
    const o = list.find((x) => x.id === id);
    if (!o || got.has(id)) return false;
    got.add(id);
    store.set('orden', [...got]);
    renderOrden();
    audio.play('unlock');
    say(`Orden verliehen: ${o.name}`);
    return true;
  };

  // ───────────── Jecken-Modus ─────────────
  const setJeck = (on) => {
    if (!!ctx.flags.jeck === on) return;
    ctx.flags.jeck = on;
    if (on) {
      [72, 76, 79, 84, 79, 84].forEach((n, i) => setTimeout(() => audio.note(n, { dur: 0.25, vol: 0.9 }), i * 110));
      say('Kölle Alaaf! Der Jecken-Modus ist an: Konfetti statt Schnee.');
      award('jeck');
    } else {
      world.sky.setFlakes(PAL.snow, 0.16);
      say('Jecken-Modus aus. Es schneit wieder ordentlich.');
    }
  };

  // ───────────── Feuerwerk ─────────────
  let fwT = 0, fwNext = 0;
  const FW = [[PAL.goldBright, PAL.warmWhite], [PAL.lampRed, PAL.goldBright], [PAL.lampGreen, PAL.white], [PAL.lampBlue, PAL.cool], [PAL.purple, PAL.goldBright]];
  const rocket = () => {
    const cam = ctx.camera;
    cam.getWorldDirection(_v);
    const yaw = Math.atan2(_v.x, _v.z) + (Math.random() - 0.5) * 1.3, pitch = 0.05 + Math.random() * 0.35, d = 90 + Math.random() * 90;
    _w.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(d).add(cam.position);
    fx.burst(_w, { count: 54, colors: FW[(Math.random() * FW.length) | 0], speed: 24, up: 3, life: 1.7, size: 2.4, gravity: -6, drag: 1.4, glow: 2.3 });
    audio.play('pop', { vol: 0.45, pitch: 0.45 + Math.random() * 0.4 });
  };
  const fireworks = (sec = 9) => { fwT = Math.max(fwT, sec); };

  // ───────────── Dicker Pitter ─────────────
  let domTaps = 0, domT = 0, pitterBusy = false;
  const domHit = (x, y) => {
    const D = MAP.dom;
    let best = 1e9;
    for (const s of [-1, 1]) {
      const a = engine.toScreen(_v.set(D.towerX, 12, s * D.towerZ), _s1), b = engine.toScreen(_w.set(D.towerX, D.spireTopY, s * D.towerZ), _s2);
      if (a.z > 1 || b.z > 1) continue;
      best = Math.min(best, distToSeg(x, y, a.x, a.y, b.x, b.y));
    }
    return best < Math.max(38, Math.min(engine.size.w, engine.size.h) * 0.07);
  };
  const pitter = () => {
    if (pitterBusy) return;
    pitterBusy = true;
    award('pitter');
    say('Der Dicke Pitter läutet. Ganz Köln schaut verwundert auf die Uhr.', 4200);
    const pos = spots.domBell ? spots.domBell.clone() : new THREE.Vector3(MAP.dom.towerX, 62, MAP.dom.towerZ);
    for (let i = 0; i < 5; i++) {
      setTimeout(() => {
        audio.play('bellBig', { vol: 1.2 });
        ctx.cam.shake(0.35, 0.6);
        fx.burst(pos, { count: 26, color: PAL.goldBright, speed: 16, up: 2, life: 1.3, size: 1.6, gravity: -2, drag: 1.6, glow: 2 });
        if (i === 4) pitterBusy = false;
      }, i * 1500);
    }
  };

  // ───────────── Sittich-Suche ─────────────
  const birds = Array.isArray(spots.parakeets) ? spots.parakeets.filter((p) => p && p.isVector3) : [];
  const found = new Set((store.get('sittiche', []) || []).filter((i) => i < birds.length));
  let squawkT = 4, mascot = null;
  const addMascot = () => {
    // Belohnung: Ein Sittich fährt fortan oben auf der Kranöse mit
    if (mascot || !sleigh.ring || !world.props.parakeet) return;
    try {
      mascot = world.props.parakeet();
      const g = mascot.group || mascot;
      g.position.set(0.35, 0.25, 0);
      g.scale.setScalar(1.6);
      sleigh.ring.add(g);
    } catch (e) { mascot = null; }
  };
  if (birds.length && found.size >= birds.length) addMascot();
  const birdHit = (x, y) => {
    for (let i = 0; i < birds.length; i++) {
      if (found.has(i)) continue;
      const s = engine.toScreen(birds[i], _s1);
      if (!s.visible || birds[i].distanceTo(ctx.camera.position) > 600) continue;
      if (Math.hypot(x - s.x, y - s.y) > 40) continue;
      found.add(i);
      store.set('sittiche', [...found]);
      audio.play('squawk');
      fx.burst(birds[i], { count: 22, colors: [PAL.greenBright, PAL.lampGreen, PAL.goldBright], speed: 7, up: 3, life: 1, size: 0.7 });
      ui.popup(`Sittich ${found.size}/${birds.length}!`, birds[i], 'bonus');
      if (found.size >= birds.length) { award('sittich'); say('Alle Halsbandsittiche gefunden. Einer fährt ab jetzt auf dem Schlitten mit.', 4200); addMascot(); }
      else say(`Ein Halsbandsittich! Noch ${birds.length - found.size} sitzen irgendwo in der Stadt.`);
      return true;
    }
    return false;
  };

  // ───────────── Schwarzfahrer Hans Muff und das Heinzelmännchen ─────────────
  let idleT = 0, muffOn = false, muffSeen = false;
  const sleighHit = (x, y, r) => {
    const s = engine.toScreen(sleigh.group.getWorldPosition(_v).setY(_v.y + 2), _s1);
    return s.visible && Math.hypot(x - s.x, y - s.y) < r;
  };
  const dropMuff = () => { if (muffOn) { muffOn = false; try { sleigh.clearHitchhikers(); } catch (e) { /* egal */ } } };

  // ───────────── Tippen in die Welt ─────────────
  let logoTaps = 0, logoT = 0;
  input.on('down', (p) => {
    if (p.key) return;
    idleT = 0;
    if (birdHit(p.x, p.y)) return;
    if (!inMenu() || !ordenScreen.hidden) return;
    const now = performance.now();
    const logo = ui.screen === 'start' && document.querySelector('.logo h1');
    if (logo) {
      const r = logo.getBoundingClientRect();
      if (p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) {
        logoTaps = now - logoT < 1500 ? logoTaps + 1 : 1;
        logoT = now;
        audio.note(72 + logoTaps * 2, { dur: 0.12, vol: 0.5 });
        if (logoTaps >= 7) { logoTaps = 0; setJeck(!ctx.flags.jeck); }
        return;
      }
    }
    if (hasHeinzel) {
      const s = engine.toScreen(sleigh.heinzel.getWorldPosition(_v), _s1);
      if (s.visible && Math.hypot(p.x - s.x, p.y - s.y) < 34 && award('heinzel')) { audio.play('pop', { pitch: 1.8 }); say('Ein Heinzelmännchen im Geschenkesack! Es bittet um Diskretion.', 4200); return; }
    }
    if (muffOn && sleighHit(p.x, p.y, 90)) {
      dropMuff();
      audio.play('muff');
      award('muff');
      say('Erwischt! Hans Muff springt ab und tut, als wäre nichts gewesen.', 4200);
      return;
    }
    if (domHit(p.x, p.y)) {
      domTaps = now - domT < 2500 ? domTaps + 1 : 1;
      domT = now;
      audio.play('tick', { vol: 0.6, pitch: 0.7 + domTaps * 0.05 });
      if (domTaps >= 11) { domTaps = 0; pitter(); }
    }
  });

  // ───────────── Tastatur: Konami-Code und Zauberwörter (nur im Menü) ─────────────
  let kon = 0, typed = '';
  input.on('keyraw', ({ code, key, down, repeat }) => {
    if (!down || repeat) return;
    idleT = 0;
    if (!inMenu() || (document.activeElement && document.activeElement.tagName === 'INPUT')) { kon = 0; typed = ''; return; }
    kon = code === KONAMI[kon] ? kon + 1 : code === KONAMI[0] ? 1 : 0;
    if (kon === KONAMI.length) { kon = 0; setJeck(!ctx.flags.jeck); }
    if (key && key.length === 1) {
      typed = (typed + key.toUpperCase()).slice(-8);
      if (typed.endsWith('ALAAF')) { typed = ''; setJeck(!ctx.flags.jeck); }
      else if (typed.endsWith('PITTER')) { typed = ''; pitter(); }
      else if (typed.endsWith('HOHOHO')) { typed = ''; audio.play('hoho'); sleigh.state.cheer = 1; setTimeout(() => { if (inMenu()) sleigh.state.cheer = 0; }, 2200); }
    }
  });

  // ───────────── Namen mit Nebenwirkung ─────────────
  ui.on('name', () => {
    const n = (menu.name || '').toLowerCase();
    if (n.includes('grinch')) say('Den kennen wir hier nicht. Bei uns heißt der Hans Muff.', 4200);
    else if (n.includes('muff')) say('Hans Muff persönlich? Finger weg von den Geschenken!', 4200);
    else if (n.startsWith('rudol')) say('Die Stelle mit der roten Nase ist bei uns nicht besetzt.', 4200);
    else if (n === 'nikolaus' || n === 'sankt nikolaus') say('Der Chef persönlich! Die Rentiere stehen stramm.', 4200);
    else if (n.includes('tünnes') || n.includes('schäl')) say('Tünnes und Schäl lassen grüßen.', 3600);
  });

  // ───────────── Spielereignisse ─────────────
  let pauses = 0;
  game.on('round', (e) => { dropMuff(); idleT = 0; if (e.index === 0) pauses = 0; });
  game.on('quit', () => { idleT = 0; });
  ui.on('pause', () => {
    pauses++;
    if (pauses === 4 && !(game.session && game.session.mode === 'multi')) setTimeout(() => { const n = $('pause-note'); if (n) n.textContent = 'Die Heinzelmännchen verlangen ab jetzt Überstundenzuschlag.'; }, 0);
  });
  game.on('roundDone', ({ score }) => {
    if (score >= 100) award('treffer');
    if (score === 0) award('kunst');
    if (score === 11 && award('elf')) say('Elf Punkte! Die kölsche Glückszahl.', 3000);
    if (ctx.flags.jeck) { ctx.camera.getWorldDirection(_v); fx.confetti(_w.copy(ctx.camera.position).addScaledVector(_v, 14), 80); }
  });
  game.on('end', (sum) => {
    idleT = 0;
    const st = store.get('stats', { n: 0, p: 0, r: 0 }) || { n: 0, p: 0, r: 0 };
    st.r += sum.rounds.length;
    if (!sum.practice) { st.n++; st.p += sum.total; }
    store.set('stats', st);
    if (sum.practice) return;
    award('nacht1');
    if (sum.total >= 900) award('gold');
    if (sum.rounds.length >= 10 && sum.rounds.every((nr) => (sum.scores[nr] || 0) >= 85)) award('sterne');
    if (sum.players > 1 && sum.rank === 1) award('sieger');
    if (sum.players > 1 && sum.rank === sum.players) award('laterne');
    if (sum.mode === 'multi') award('funk');
    if (sum.daily) award('tag');
    if (new Date().getHours() < 5) award('eule');
    if (sum.total >= 900 || (sum.mode === 'multi' && sum.rank === 1 && sum.players > 1)) { fireworks(10); if (sum.total >= 900) say('Feuerwerk über dem Dom – das gibt es nur ab 900 Punkten.', 4200); }
  });

  // ───────────── Jede Frame ─────────────
  game.on('frame', (dt) => {
    const time = engine.time;
    if (ctx.flags.jeck) {
      world.sky.setFlakes(_c.setHSL((time * 0.22) % 1, 0.95, 0.62).getHex(), 0.34);
      if (inMenu()) sleigh.state.cheer = 1;
    }
    if (fwT > 0) {
      fwT -= dt; fwNext -= dt;
      if (fwNext <= 0) { fwNext = 0.22 + Math.random() * 0.5; rocket(); }
    }
    // Hans Muff steigt zu, wenn am Start lange nichts passiert
    if (game.state === 'menu' && ui.screen === 'start' && ordenScreen.hidden) {
      idleT += dt;
      if (idleT > 45 && !muffOn && !muffSeen) {
        muffSeen = true;
        try { sleigh.addHitchhiker('muff'); muffOn = true; say('Psst … hinten am Schlitten fährt einer schwarz mit.', 4500); } catch (e) { /* egal */ }
      }
    }
    // Ein nahes, noch nicht gefundenes Sittich-Versteck verrät sich ab und zu durch einen Ruf
    squawkT -= dt;
    if (squawkT <= 0) {
      squawkT = 1;
      for (let i = 0; i < birds.length; i++) {
        if (found.has(i) || birds[i].distanceTo(ctx.camera.position) > 220) continue;
        if (engine.toScreen(birds[i], _s1).visible) { audio.play('squawk', { vol: 0.28 }); squawkT = 8; break; }
      }
    }
  });

  // ───────────── Besondere Tage und Uhrzeiten ─────────────
  const now = new Date(), day = now.getDate(), month = now.getMonth() + 1;
  const kicker = document.querySelector('.logo-kicker');
  const greet = (text, title) => { if (kicker && title) kicker.textContent = title; setTimeout(() => { if (inMenu()) say(text, 4200); }, 2200); };
  if (month === 12 && day === 6) greet('Heute ist Nikolaustag. Die Rentiere haben extra die Glöckchen poliert.', 'Frohen Nikolaustag');
  else if (month === 12 && day === 5) greet('Stiefel schon geputzt? Heute Nacht wird geliefert.', 'Morgen ist Nikolaus');
  else if (month === 12 && day >= 24 && day <= 26) greet('Frohe Weihnachten! Heute fliegt eigentlich die Konkurrenz.', 'Frohe Weihnachten');
  else if (month === 11 && day === 11) { greet('Elfter im Elften! Heute schneit es Konfetti.', 'Kölle Alaaf'); ctx.flags.jeck = true; }
  else if ((month === 12 && day === 31) || (month === 1 && day === 1)) { greet('Guten Rutsch! Der Schlitten kennt sich damit aus.', 'Guten Rutsch'); fireworks(14); }
  let last1111 = false;
  setInterval(() => {
    const d = new Date(), hit = d.getHours() === 11 && d.getMinutes() === 11;
    if (hit && !last1111 && inMenu()) say('Es ist 11:11 Uhr. Dreimol Kölle Alaaf!', 4200);
    last1111 = hit;
  }, 20000);

  // Tab-Titel, wenn man während einer Runde wegschaut
  const title = document.title;
  document.addEventListener('visibilitychange', () => { document.title = document.hidden && !inMenu() ? 'Der Schlitten wartet … – Nikolaus-Marathon' : title; });

  // ───────────── Konsole ─────────────
  const api = {
    hilfe() {
      console.log('%cNikolaus-Marathon – geheime Schalttafel\n%c  nikolaus.jeck()        Jecken-Modus an/aus\n  nikolaus.pitter()      den Dicken Pitter läuten\n  nikolaus.feuerwerk()   Feuerwerk über der Stadt\n  nikolaus.schnee(0..3)  Schneemenge\n  nikolaus.orden()       Ordensliste\n  nikolaus.statistik()   deine Flugstatistik',
        'color:#ffcf6b;font-weight:bold', 'color:inherit');
      return 'Ho ho ho.';
    },
    jeck() { setJeck(!ctx.flags.jeck); return ctx.flags.jeck ? 'Alaaf!' : 'Schnee.'; },
    pitter() { pitter(); return 'Bimm.'; },
    feuerwerk(sec = 9) { fireworks(clamp(Number(sec) || 9, 1, 60)); return 'Aaah!'; },
    schnee(n = 1) { world.sky.setSnow(clamp(Number(n) || 0, 0, 3)); return 'Leise rieselt …'; },
    orden() { console.table(list.map((o) => ({ Orden: got.has(o.id) || !o.hint ? o.name : '???', verliehen: got.has(o.id) ? 'ja' : '', wofür: got.has(o.id) || !o.hint ? o.text : o.hint }))); return `${got.size}/${list.length}`; },
    statistik() { const s = store.get('stats', { n: 0, p: 0, r: 0 }); return `${s.n} Nächte, ${s.r} Runden, ${fmt(s.p)} Punkte insgesamt, Bestleistung ${fmt(store.get('best', 0))}`; },
  };
  window.nikolaus = api;
  console.log('%c        *\n       /^\\        Nikolaus-Marathon\n      /_+_\\       Vier Märkte, eine Nacht\n     ( o o )\n      \\ = /       Psst: nikolaus.hilfe()\n       \\_/', 'color:#ffcf6b;font-family:monospace');

  return { award, setJeck, pitter, fireworks, say, list, got, found, birds };
}
