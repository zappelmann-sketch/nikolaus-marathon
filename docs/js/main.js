// Start des Spiels: Technik hochfahren, Welt bauen, Menü zeigen.
//
// URL-Parameter (für Tests und zum Verlinken):
//   ?runde=4        diese Runde sofort als Einzelrunde starten      ?marathon      alle zehn Runden sofort starten
//   ?auto           Autopilot spielt (Testlauf)                     ?speed=3       Zeitraffer
//   ?q=low|mid|high Grafikstufe festnageln                          ?seed=123      fester Seed
//   ?spiel=<id>     einem Mehrspieler-Spiel beitreten               ?offline       kein Netz anfassen
//   ?stumm          ohne Ton                                        ?test          window.__nm zum Hineinschauen
import * as THREE from 'three';
import { Engine } from './core/engine.js';
import { Input } from './core/input.js';
import { UI } from './core/ui.js';
import { Audio } from './core/audio.js';
import { FX } from './core/fx.js';
import { Emitter, urlParams, isTouch, clamp, store } from './core/util.js';
import { loadWorld } from './world/index.js';
import { Game } from './game/game.js';
import { Menu } from './game/menu.js';
import { placeholders } from './game/rounds/index.js';

window.__errors = [];
window.addEventListener('error', (e) => window.__errors.push(String(e.message || e.error)));
window.addEventListener('unhandledrejection', (e) => window.__errors.push('Promise: ' + String(e.reason && (e.reason.stack || e.reason.message) || e.reason)));

const nextFrame = () => new Promise((res) => requestAnimationFrame(() => res()));

async function boot() {
  const params = urlParams();
  const touch = isTouch();
  let engine;
  try {
    engine = new Engine(document.getElementById('gl'), { quality: params.q || (touch ? 'mid' : 'high') });
  } catch (e) {
    console.error(e);
    document.getElementById('loading-text').textContent = 'Dieses Gerät kann leider kein WebGL. Ohne das fliegt hier kein Schlitten.';
    return;
  }
  if (params.q) engine.autoQuality = false;
  engine.cam.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ui = new UI(engine);
  ui.loading(0.15, 'Rentiere werden angespannt …');
  const input = new Input(document.getElementById('stage'));
  // Hinweise folgen der zuletzt benutzten Eingabeart: am PC Tastatur und Maus, am Handy der Finger
  ui.setDevice(input.device);
  input.on('device', (d) => ui.setDevice(d));
  const audio = new Audio();
  if ('stumm' in params) audio.muted = true;
  const fx = new FX(engine.scene);
  /** Der Kontext, den alle Teile des Spiels teilen. Beschreibung siehe game/game.js. */
  const ctx = { engine, scene: engine.scene, camera: engine.camera, cam: engine.cam, input, ui, audio, fx, params, isTouch: touch, store,
    flags: {}, events: new Emitter(), world: null, session: null, roundRng: null, boost: null, game: null };

  await Promise.race([document.fonts.ready, new Promise((res) => setTimeout(res, 2500))]);
  ui.loading(0.4, 'Köln wird aufgebaut …');
  await nextFrame();
  ctx.world = await loadWorld(ctx);
  ui.loading(0.85, 'Glühwein wird warm gestellt …');
  await nextFrame();

  const game = new Game(ctx);
  const menu = new Menu(ctx, game);
  ctx.menu = menu;
  menu.getBoard(); // Bestenliste im Hintergrund laden und abgleichen (bei ?offline nur lokal)
  try {
    const extras = await import('./game/extras.js');
    extras.initExtras(ctx, game, menu);
  } catch (e) { console.info('[Extras] nicht geladen –', e.message); }

  let last = performance.now();
  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    game.frame(dt);
  };
  requestAnimationFrame(loop);

  // Ton darf erst nach der ersten Nutzergeste laufen
  const unlock = () => { audio.unlock(); audio.music(game.state === 'menu' || game.state === 'end' ? 'title' : audio.track); };
  window.addEventListener('pointerdown', unlock, { once: true, capture: true });
  window.addEventListener('keydown', unlock, { once: true, capture: true });

  await nextFrame(); await nextFrame(); // zwei Bilder rechnen lassen, damit die Shader fertig sind, bevor der Vorhang aufgeht
  ui.loading(1);
  ui.loadingDone();

  if ('test' in params) window.__nm = { ctx, game, menu, engine, placeholders, THREE,
    state: () => ({ state: game.state, nr: game.round ? game.round.meta.nr : 0, score: game.round ? game.round.score : 0, t: game.round ? Math.round(game.round.t * 10) / 10 : 0,
      total: game.session ? game.session.self.total : 0, errors: window.__errors.length, info: engine.info, placeholders: [...placeholders], last: menu.last && { total: menu.last.total, scores: menu.last.scores },
      device: input.device, holding: input.holding, boost: ctx.boost ? ctx.boost.charges : 0, screen: ui.screen }) };

  if (params.runde) menu.startSolo({ rounds: [clamp(parseInt(params.runde, 10) || 1, 1, 10)] });
  else if ('marathon' in params) menu.startSolo();
  else menu.showStart();
  if (!('offline' in params)) {
    if (params.spiel) menu.joinGame(String(params.spiel).slice(0, 40));
    else menu.initLobby();
  }
  window.__ready = true;
}

boot().catch((e) => {
  console.error('[Start] fehlgeschlagen:', e);
  window.__errors.push('Start: ' + (e && e.message));
  const t = document.getElementById('loading-text');
  if (t) t.textContent = 'Da klemmt eine Kufe. Bitte die Seite neu laden.';
});
