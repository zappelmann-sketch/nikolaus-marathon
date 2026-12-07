// Menüführung: Startbildschirm, Einzelrunde, Mehrspieler-Lobby, Warteraum, Endstand, Teilen, Einstellungen.
import { store, fmt, starsFor, hashStr } from '../core/util.js';
import { PAL } from '../core/build.js';
import { cleanName, loadName } from '../core/ui.js';
import { SoloSession, dailySeed } from './session.js';
import { META, ROUND_COUNT } from './rounds/meta.js';

const ALL = Array.from({ length: ROUND_COUNT }, (_, i) => i + 1);
const QUALITIES = [['auto', 'Auto'], ['high', 'Hoch'], ['mid', 'Mittel'], ['low', 'Niedrig']];
const TITLES = [[950, 'Heiliger Bimbam!'], [850, 'Ehrenbürger der Lüfte'], [700, 'Oberster Schlittenlenker'], [550, 'Brav gewesen'], [400, 'Ausbaufähig, aber herzlich'], [200, 'Glühwein-Pilot'], [0, 'Rute statt Rentier']];
// Spielerfarbe aus dem Namen; die drei Farben der Bot-Nikoläuse (Index 1, 2, 4) bleiben frei
const FREE = PAL.players.filter((_, i) => i !== 1 && i !== 2 && i !== 4);
const colorFor = (name) => FREE[hashStr(name) % FREE.length];

export class Menu {
  constructor(ctx, game) {
    this.ctx = ctx;
    this.game = game;
    this.name = loadName();
    this.lobby = null;
    this.multi = null;      // laufende Mehrspieler-Sitzung
    this.last = null;       // letzter Endstand (für „Teilen“ und „Noch eine Nacht“)
    this._roomOff = [];
    const ui = ctx.ui;
    ui.setName(this.name);
    ui.setBest(store.get('best', 0));
    ui.setSound(!ctx.audio.muted);
    this._setQuality(store.get('q', 'auto'), false);

    ui.on('name', ({ name }) => { this.name = cleanName(name, this.name); store.set('name', this.name); ui.setName(this.name); if (this.lobby) this.lobby.setProfile({ name: this.name, color: colorFor(this.name) }); });
    ui.on('solo', () => this.startSolo());
    ui.on('daily', () => this.startSolo({ daily: true }));
    ui.on('practice', ({ nr }) => this.startSolo({ rounds: [nr] }));
    ui.on('back', () => this.showStart());
    ui.on('home', () => { if (this.multi) this.leaveMulti(); this.showStart(); });
    ui.on('again', () => this.again());
    ui.on('share', () => this.share());
    ui.on('sound', () => { ctx.audio.muted = !ctx.audio.muted; ui.setSound(!ctx.audio.muted); ctx.audio.play('click'); });
    ui.on('quality', () => { const i = QUALITIES.findIndex((q) => q[0] === this.quality); this._setQuality(QUALITIES[(i + 1) % QUALITIES.length][0], true); });
    ui.on('multi', () => this.openLobby());
    ui.on('create', () => this.createGame());
    ui.on('join', ({ id }) => this.joinGame(id));
    ui.on('leave', () => { this.leaveMulti(); this.openLobby(); });
    // Seite wird geschlossen oder verlassen: sofort abmelden, damit ein Gastgeber das Spiel gleich übergibt und niemand warten muss.
    window.addEventListener('pagehide', () => { if (this.multi) { try { this.multi.leave(); } catch { /* Seite ist ohnehin weg */ } } });
    window.addEventListener('pageshow', (e) => { if (e.persisted && this.multi) location.reload(); }); // aus dem Seitenspeicher zurück: Sitzung ist beendet
    ui.on('startMulti', () => {
      const s = this.multi;
      if (!s || !s.isHost) return;
      if (s.canStart === false) { ctx.audio.play('miss'); ui.toast(s.startHint || 'Noch nicht alle bereit'); return; }
      ctx.audio.play('click');
      s.start(ALL);
    });
    ui.on('ready', () => {
      const s = this.multi;
      if (!s || typeof s.setReady !== 'function') return;
      ctx.audio.play('click');
      s.setReady(!s.ready);
      this.showRoom();
    });
    ui.on('click', () => ctx.audio.play('click'));
    // Bestenliste
    this.board = null;
    this.boardKind = 'solo';
    this._boardFrom = 'start';
    ui.on('board', ({ from } = {}) => this.openBoard({ from }));
    ui.on('boardTab', ({ kind }) => { ctx.audio.play('click'); this.boardKind = kind; this._mark = null; this.renderBoard(true); });
    ui.on('boardBack', () => { ctx.audio.play('click'); if (this._boardFrom === 'end' && this.last) ui.show('end'); else this.showStart(); });
    ui.on('bots', ({ on }) => { if (this.multi && this.multi.isHost && this.multi.setBots) this.multi.setBots(on); });
    ui.on('invite', () => this.invite());
    game.on('end', (sum) => this.onEnd(sum));
    game.on('quit', () => { if (this.multi) { this._roomUnwire(); this.multi = null; } this.showStart(); });
  }

  showStart() {
    this.ctx.ui.setBest(store.get('best', 0));
    this.ctx.ui.show('start');
  }

  // ───────────── Allein ─────────────
  startSolo({ daily = false, rounds = ALL } = {}) {
    const { ctx } = this;
    ctx.audio.unlock();
    ctx.audio.play('click');
    const seedParam = Number(ctx.params.seed);
    const session = new SoloSession({ name: this.name, color: colorFor(this.name), seed: daily ? dailySeed() : seedParam || undefined });
    session.daily = daily;
    this.game.attach(session);
    session.start(rounds);
  }

  again() {
    const l = this.last;
    if (this.multi) { this.showRoom(); return; }
    if (l && l.practice) this.startSolo({ rounds: l.rounds });
    else this.startSolo({ daily: !!(l && l.daily) });
  }

  // ───────────── Endstand ─────────────
  onEnd(sum) {
    const { ui } = this.ctx;
    this.last = sum;
    this.ctx.events?.emit('end', sum);
    if (sum.practice) {
      // Einzelrunde: zurück zur Auswahl
      const nr = sum.rounds[0];
      const key = 'r' + nr, old = store.get(key, 0);
      if (sum.total > old) store.set(key, sum.total);
      ui.show('practice');
      ui.toast(`${META[nr].title}: ${sum.total} Punkte` + (sum.total > old && old > 0 ? ' – neue Bestleistung!' : ''));
      return;
    }
    let note = '';
    if (sum.mode === 'solo') {
      const best = store.get('best', 0);
      if (sum.total > best) { store.set('best', sum.total); note = best > 0 ? `Neue Bestleistung! Vorher: ${fmt(best)}` : 'Dein erster Eintrag im Goldenen Buch.'; }
      else note = `Bestleistung: ${fmt(best)} Punkte`;
      if (sum.daily) {
        const d = new Date().toDateString(), old = store.get('daily', null);
        if (!old || old.d !== d || sum.total > old.p) store.set('daily', { d, p: sum.total });
        note = 'Tagesstrecke · ' + note;
      }
    } else {
      note = sum.rank === 1 ? 'Du bist der schnellste Nikolaus der Stadt.' : `Platz ${sum.rank} von ${sum.players}.`;
    }
    const title = (TITLES.find((t) => sum.total >= t[0]) || TITLES[TITLES.length - 1])[1];
    ui.end({ title, total: sum.total, scores: sum.scores, rounds: sum.rounds, standings: sum.standings, note });
    document.getElementById('btn-again').textContent = this.multi ? 'Zurück in den Sammelraum' : 'Noch eine Nacht';
    this.ctx.audio.play(sum.total >= 550 ? 'win' : 'hoho');
    this.submitBoard(sum);
  }

  // ───────────── Bestenliste ─────────────
  /** Bestenliste einmal je Seite anlegen (net/index.js → createBoard). Rückgabe: Board oder null, wenn das Netz-Modul fehlt. */
  getBoard() {
    if (this._boardP) return this._boardP;
    this._boardP = (async () => {
      try {
        const net = await import('../net/index.js');
        const board = net.createBoard ? net.createBoard() : null;
        if (!board) throw new Error('createBoard fehlt');
        this.board = board;
        const rerender = () => { if (this.ctx.ui.screen === 'board') this.renderBoard(); };
        board.on('change', rerender);
        board.on('status', rerender);
        if (!('offline' in this.ctx.params)) Promise.resolve().then(() => board.connect()).catch(() => { /* dann eben nur lokal */ });
        return board;
      } catch (e) {
        console.info('[Bestenliste] nicht verfügbar –', e.message);
        this._boardP = null; // später noch einmal versuchen
        return null;
      }
    })();
    return this._boardP;
  }
  async openBoard({ from = 'start', kind, mark } = {}) {
    const { ui, audio } = this.ctx;
    audio.unlock();
    audio.play('click');
    this._boardFrom = from;
    if (kind) this.boardKind = kind;
    else if (from === 'end' && this._lastKind) this.boardKind = this._lastKind;
    this._mark = mark ?? (from === 'end' ? this._lastId : null);
    this.renderBoard(true);
    ui.show('board');
    const board = await this.getBoard();
    if (board && board.status === 'offline' && !('offline' in this.ctx.params)) board.connect().catch(() => { /* nur lokal */ });
    if (ui.screen === 'board') this.renderBoard(true);
  }
  renderBoard(scroll = false) {
    const b = this.board;
    if (!b) { this.ctx.ui.board({ kind: this.boardKind, rows: [], status: this._boardP ? 'connecting' : 'none' }); return; }
    let rows = [];
    try { rows = b.list(this.boardKind, 20) || []; } catch (e) { console.warn('[Bestenliste]', e); }
    this.ctx.ui.board({ kind: this.boardKind, rows, status: b.status || 'offline', mark: this._mark, scroll });
  }
  /** Nach einer ganzen Nacht (zehn Runden) den eigenen Eintrag ablegen und den Platz auf dem Endstand zeigen. */
  async submitBoard(sum) {
    const { ui } = this.ctx;
    if (sum.practice || sum.rounds.length < ROUND_COUNT) return;
    const kind = sum.mode === 'multi' ? 'multi' : sum.daily ? 'daily' : 'solo';
    const me = (sum.standings || []).find((x) => x.player && x.player.isSelf);
    const entry = { kind, name: this.name, color: me ? me.player.color : colorFor(this.name), total: sum.total, players: sum.players || 1, rank: sum.rank || 1 };
    this._lastKind = kind;
    this._lastId = null;
    ui.endBoard('Wird in die Bestenliste eingetragen …');
    const board = await this.getBoard();
    if (!board) { ui.endBoard('Bestenliste gerade nicht verfügbar'); return; }
    try {
      const res = await board.submit(entry);
      const place = (res && res.place) || 0;
      sum.boardPlace = place;
      // eigenen Eintrag wiederfinden, um ihn in der Liste hervorzuheben
      const mine = (board.list(kind, 50) || []).filter((r) => r.self && r.total === sum.total).sort((a, b) => (b.ts || 0) - (a.ts || 0))[0];
      this._lastId = mine ? mine.id : null;
      if (this.ctx.ui.screen === 'end') ui.endBoard(place > 0 ? `Platz ${place} der Bestenliste` : 'Diesmal nicht in der Bestenliste', place);
    } catch (e) {
      console.warn('[Bestenliste] Eintrag fehlgeschlagen', e);
      ui.endBoard('Eintrag in die Bestenliste hat nicht geklappt');
    }
  }

  async share() {
    const l = this.last;
    if (!l) return;
    const stars = l.rounds.map((nr) => '★'.repeat(starsFor(l.scores[nr])).padEnd(3, '☆')).join(' ');
    const url = location.origin + location.pathname.replace(/index\.html$/, '');
    const text = `Nikolaus-Marathon: ${fmt(l.total)} von ${fmt(l.rounds.length * 100)} Punkten${l.daily ? ' (Tagesstrecke)' : ''}\n${stars}\nSchaffst du mehr?`;
    try {
      if (navigator.share && this.ctx.isTouch) { await navigator.share({ title: 'Nikolaus-Marathon', text, url }); return; }
      await navigator.clipboard.writeText(text + '\n' + url);
      this.ctx.ui.toast('Ergebnis in die Zwischenablage kopiert');
    } catch { this.ctx.ui.toast('Teilen hat nicht geklappt'); }
  }

  _setQuality(q, save) {
    const { engine, ui } = this.ctx;
    if (!QUALITIES.some((x) => x[0] === q)) q = 'auto';
    this.quality = q;
    if (save) store.set('q', q);
    if (!this.ctx.params.q) {
      engine.autoQuality = q === 'auto';
      engine.setQuality(q === 'auto' ? (this.ctx.isTouch ? 'mid' : 'high') : q);
    }
    ui.setQualityLabel(QUALITIES.find((x) => x[0] === q)[1]);
  }

  // ───────────── Mehrspieler ─────────────
  /** Lobby im Hintergrund verbinden, damit schon der Startbildschirm zeigt, ob gerade ein Spiel läuft. */
  async initLobby() {
    if (this.lobby || this._lobbyFail) return this.lobby;
    try {
      const net = await import('../net/index.js');
      this.lobby = net.createLobby({ name: this.name, color: colorFor(this.name) });
    } catch (e) {
      console.info('[Netz] Mehrspieler-Modul fehlt oder ist kaputt –', e.message);
      this._lobbyFail = true;
      this.ctx.ui.setMultiInfo('Mehrspieler wird gerade verkabelt', false);
      return null;
    }
    const lobby = this.lobby;
    const refresh = () => {
      const games = lobby.games || [];
      const n = games.length, p = games.reduce((a, g) => a + (g.players || 0), 0);
      this.ctx.ui.setMultiInfo(n ? `${n === 1 ? 'Ein Spiel läuft' : n + ' Spiele laufen'} · ${p} ${p === 1 ? 'Nikolaus' : 'Nikoläuse'} – jetzt einsteigen` : 'Sammelraum eröffnen oder beitreten', n > 0);
      if (this.ctx.ui.screen === 'lobby') this.ctx.ui.games(games, this._lobbyText());
    };
    lobby.on('games', refresh);
    lobby.on('status', refresh);
    lobby.connect().then(refresh, () => refresh());
    return lobby;
  }
  _lobbyText() {
    const l = this.lobby;
    if (!l) return 'Der Nikolaus-Funk ist gerade nicht erreichbar.';
    if (l.status === 'connecting') return 'Verbinde mit dem Nikolaus-Funk …';
    if (l.status !== 'online') return 'Keine Verbindung zum Nikolaus-Funk. Gleich noch einmal versuchen.';
    return l.games.length ? 'Offene Sammelräume – einfach dazukommen:' : 'Du bist früh dran.';
  }
  async openLobby() {
    const { ui, audio } = this.ctx;
    audio.unlock();
    audio.play('click');
    ui.show('lobby');
    ui.games([], 'Verbinde mit dem Nikolaus-Funk …');
    const lobby = await this.initLobby();
    if (!lobby) { ui.games([], 'Der Mehrspieler ist gerade nicht verfügbar.'); return; }
    if (lobby.status !== 'online') { try { await lobby.connect(); } catch { /* Status zeigt es an */ } }
    if (ui.screen === 'lobby') ui.games(lobby.games || [], this._lobbyText());
  }
  async createGame() {
    if (!this.lobby || this._busy) return;
    this._busy = true;
    try { this.enterRoom(await this.lobby.createGame({ bots: true })); }
    catch (e) { console.warn(e); this.ctx.ui.toast('Das Spiel konnte nicht eröffnet werden.'); }
    this._busy = false;
  }
  async joinGame(id) {
    if (this._busy) return;
    const lobby = await this.initLobby();
    if (!lobby) return;
    this._busy = true;
    try {
      if (lobby.status !== 'online') await lobby.connect();
      this.enterRoom(await lobby.joinGame(id));
    } catch (e) { console.warn(e); this.ctx.ui.toast('Beitritt hat nicht geklappt. Gibt es das Spiel noch?'); if (this.ctx.ui.screen !== 'lobby') this.openLobby(); }
    this._busy = false;
  }
  enterRoom(session) {
    this._roomUnwire();
    this.multi = session;
    this.game.attach(session);
    const render = () => { if (this.multi === session && this.ctx.ui.screen === 'room') this.showRoom(); };
    this._roomOff = [
      session.on('roster', render),
      session.on('host', render),
      session.on('status', render),
      session.on('closed', ({ reason } = {}) => {
        if (this.multi !== session) return;
        this._roomUnwire();
        this.multi = null;
        this.game.detach();
        this.game.session = null;
        this.game.toMenu().then(() => { this.openLobby(); this.ctx.ui.toast(reason || 'Das Spiel wurde beendet.'); });
      }),
    ];
    this.showRoom();
  }
  showRoom() {
    const s = this.multi;
    if (!s) return;
    const running = s.state === 'running';
    const humans = s.players.filter((p) => !p.isBot).length;
    // Bereitschaft (Vertrag B) – fehlt sie in der Sitzung noch, gilt das bisherige Verhalten (Gastgeber startet jederzeit)
    const readyKnown = typeof s.setReady === 'function';
    const myReady = readyKnown && !s.isHost && !running ? !!s.ready : null;
    let note;
    if (running) note = 'Das Spiel läuft schon. Zur nächsten Runde steigst du ein.';
    else if (s.isHost) note = humans > 1 ? (readyKnown ? 'Sobald alle bereit sind, startest du die Nacht.' : 'Alle da? Dann los.') : 'Du hast den Sammelraum eröffnet. Schick den Einladungslink herum oder warte, bis jemand dazukommt.';
    else if (readyKnown) note = myReady ? 'Du bist bereit. Gleich startet der Gastgeber.' : 'Drück „Ich bin bereit“, sobald du loslegen willst.';
    else note = 'Der Gastgeber startet das Spiel.';
    let canStart, startHint = null;
    try { canStart = s.canStart; startHint = s.startHint || null; } catch { /* Sitzung ohne diese Felder */ }
    this.ctx.ui.room({ title: s.title || 'Spiel', players: s.players, isHost: s.isHost && !running, note, running, readyKnown, ready: myReady,
      canStart: typeof canStart === 'boolean' ? canStart : undefined, startHint: running ? null : startHint });
  }
  leaveMulti() {
    const s = this.multi;
    this._roomUnwire();
    this.multi = null;
    this.game.detach();
    this.game.session = null;
    if (s) { try { s.leave(); } catch (e) { console.error(e); } }
  }
  _roomUnwire() { for (const off of this._roomOff) off(); this._roomOff = []; }
  async invite() {
    const s = this.multi;
    if (!s) return;
    const url = s.inviteUrl || `${location.origin}${location.pathname}?spiel=${encodeURIComponent(s.id)}`;
    try {
      if (navigator.share && this.ctx.isTouch) { await navigator.share({ title: 'Nikolaus-Marathon', text: 'Komm in mein Spiel:', url }); return; }
      await navigator.clipboard.writeText(url);
      this.ctx.ui.toast('Einladungslink kopiert');
    } catch { this.ctx.ui.toast(url, 6000); }
  }
}
