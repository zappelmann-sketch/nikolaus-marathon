// Oberfläche: HUD, Ansagen, Ergebnis, Bildschirme. Reines DOM über dem Canvas.
// Runden benutzen nur die hier dokumentierten Methoden und fassen das DOM sonst nicht an.
import * as THREE from 'three';
import { Emitter, clamp, starsFor, fmt, store } from './util.js';
import { hexCss } from './build.js';
import { META, hintFor } from '../game/rounds/meta.js';

const $ = (id) => document.getElementById(id);
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z"/></svg>';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const colorCss = (c) => (typeof c === 'string' ? c : hexCss(Number.isFinite(c) ? c : 0xffffff));
const BOARD_STATUS = { online: 'wird mit allen abgeglichen', connecting: 'verbindet zum Abgleich …', offline: 'nur auf diesem Gerät' };

export class UI extends Emitter {
  constructor(engine) {
    super();
    this.engine = engine;
    this.layer = $('round-layer');
    this._labels = new Map();
    this._scr = { x: 0, y: 0 };
    this._cueT = 0;
    this._toastT = 0;
    this.screens = ['start', 'practice', 'lobby', 'room', 'end', 'pause', 'controls', 'board'];
    /** 'pc' oder 'touch' – bestimmt, welche Hinweise erscheinen (setzt main.js aus input.device). */
    this.device = 'touch';
    /** Stammdaten der laufenden Runde (setzt das Spiel), für den PC-Hinweis in der Zeile unten. */
    this.roundMeta = null;
    this._startHint = false;
    this._ctlFrom = 'start';
    this._wire();
    this._buildRoundGrid();
    this._buildControls();

    const self = this;
    /** Anzeige während der Runde */
    this.hud = {
      show(on) { $('hud').hidden = !on; },
      /** Rundenzähler links oben */
      round(index, total, title) { $('hud-nr').textContent = `${index + 1}/${total}`; $('hud-title').textContent = title; },
      score(n) { $('hud-score').textContent = fmt(n); },
      /** Zeitbalken: 1 = voll … 0 = leer, null = ausblenden */
      timer(frac) {
        const bar = $('hud-timer').parentElement;
        bar.classList.toggle('off', frac == null);
        if (frac == null) return;
        $('hud-timer').style.transform = `scaleX(${clamp(frac)})`;
        bar.classList.toggle('low', frac < 0.25);
      },
      /** Kurzer Zähler oben mittig, z. B. „Ringe 3/9“. null blendet aus. */
      objective(text) { const o = $('hud-obj'); o.hidden = text == null; if (text != null && o.textContent !== text) o.textContent = text; },
      /** Platzierung im Rennen, z. B. place(2, 4). null blendet aus. */
      place(n, total) { const o = $('hud-place'); o.hidden = n == null; if (n != null) o.textContent = `Platz ${n}/${total}`; },
      /** Live-Rangliste rechts: [{ name, color (Hex), value (Text oder Zahl), self }] oder null */
      live(rows) { self._renderLive(rows); },
    };
    /** Boost-Knopf */
    this.boost = {
      show(on) { $('btn-boost').hidden = !on; },
      /** true, solange der Boost-Knopf zu sehen ist (dann zündet die Leertaste den Booster). */
      get visible() { return !$('btn-boost').hidden; },
      set(charges, frags, max = 3, per = 3) {
        const b = $('btn-boost');
        b.classList.toggle('empty', charges <= 0);
        b.querySelectorAll('.boost-pips i').forEach((p, i) => p.classList.toggle('on', i < charges));
        b.querySelectorAll('.boost-frags i').forEach((p, i) => { p.classList.toggle('on', i < frags); p.style.visibility = charges >= max ? 'hidden' : ''; });
      },
      fire() { const b = $('btn-boost'); b.classList.remove('fire'); void b.offsetWidth; b.classList.add('fire'); },
    };
  }

  // ───────────── Allgemein ─────────────
  /** Schwarzblende. Rückgabe: Promise, das nach der Blende erfüllt ist. */
  fade(on) {
    $('fade').classList.toggle('on', on);
    return new Promise((res) => setTimeout(res, on ? 300 : 60));
  }
  toast(text, ms = 2600) {
    const t = $('toast');
    t.textContent = text; t.hidden = false;
    t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { t.hidden = true; }, ms);
  }
  /** Genau einen Bildschirm zeigen oder keinen (null). */
  show(name) {
    for (const s of this.screens) $('screen-' + s).hidden = s !== name;
    this.screen = name;
  }
  loading(frac, text) { $('loading-bar').style.width = Math.round(clamp(frac) * 100) + '%'; if (text) $('loading-text').textContent = text; }
  loadingDone() { $('loading').classList.add('gone'); setTimeout(() => { $('loading').hidden = true; }, 600); }

  // ───────────── Für Runden ─────────────
  /** Große Einblendung in der Bildmitte. kind: 'info' | 'good' | 'bad' | 'gold'. ms = 0 lässt sie stehen, bis cue(null) kommt. */
  cue(text, kind = 'info', ms = 900) {
    const c = $('cue');
    clearTimeout(this._cueT);
    if (text == null) { c.hidden = true; return; }
    if (c.textContent !== text || c.hidden) {
      c.textContent = text; c.className = kind; c.hidden = false;
      c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
    }
    if (ms > 0) this._cueT = setTimeout(() => { c.hidden = true; }, ms);
  }
  /**
   * Zeile am unteren Rand. null blendet aus. pcText (optional): eigener Text für Tastatur und Maus.
   * Den ersten Hinweis, den eine Runde in start() setzt, ersetzt die Oberfläche am PC von selbst durch META[nr].hintPc.
   */
  hint(text, pcText) {
    const h = $('hint');
    if (text != null && this.device === 'pc') {
      if (pcText) text = pcText;
      else if (this._startHint && this.roundMeta && this.roundMeta.hintPc) text = this.roundMeta.hintPc;
    }
    h.hidden = text == null;
    if (text != null) h.textContent = text;
  }
  /** Mauszeiger über dem Spielfeld: 'crosshair' (Fadenkreuz), 'pointer' (Hand) oder null (normal). */
  cursor(kind) { $('stage').className = kind ? 'cur-' + kind : ''; }
  /** Aufsteigender Text, z. B. „+10“. where: THREE.Vector3 (Weltpunkt) oder { x, y } in Pixeln. kind: 'good' | 'bonus' | 'bad' | 'info' */
  popup(text, where, kind = 'good') {
    const p = this._toPx(where);
    if (!p) return;
    const box = $('popups');
    if (box.childElementCount > 14) box.firstElementChild.remove();
    // Einblendungen, die fast gleichzeitig am selben Ort entstehen, stapeln statt übereinanderzulegen
    const now = performance.now(), recent = (this._pops || []).filter((q) => now - q.t < 750);
    let y = p.y;
    for (let i = 0; i < 4 && recent.some((q) => Math.abs(q.x - p.x) < 110 && Math.abs(q.y - y) < 30); i++) y -= 34;
    recent.push({ t: now, x: p.x, y });
    this._pops = recent;
    const e = el('div', 'popup ' + kind, text);
    e.style.left = p.x + 'px'; e.style.top = y + 'px';
    box.appendChild(e);
    setTimeout(() => e.remove(), 1000);
  }
  /**
   * Dauerhaftes Schild. where: Vector3 (wird jede Frame neu auf den Bildschirm gerechnet) oder { x, y }.
   * Erneuter Aufruf mit derselben id ändert Text, Ort und Klasse. Klassen: 'num' 'next' 'done' 'name' (kombinierbar).
   */
  label(id, text, where, cls = '') {
    let l = this._labels.get(id);
    if (!l) {
      l = { el: el('div', 'wlabel'), where: null, world: null };
      $('labels').appendChild(l.el);
      this._labels.set(id, l);
    }
    if (l.text !== text) { l.el.textContent = text; l.text = text; }
    if (l.cls !== cls) { l.el.className = 'wlabel ' + cls; l.cls = cls; }
    if (where) { if (where.isVector3) { l.world = l.world || new THREE.Vector3(); l.world.copy(where); l.px = null; } else { l.px = where; l.world = null; } }
    this._placeLabel(l);
    return l.el;
  }
  unlabel(id) { const l = this._labels.get(id); if (l) { l.el.remove(); this._labels.delete(id); } }
  clearLabels() { for (const l of this._labels.values()) l.el.remove(); this._labels.clear(); }
  /** Eigenes HTML-Element in die Rundenebene setzen (wird am Rundenende entfernt). */
  widget(html) { const d = el('div'); d.innerHTML = html; const e = d.firstElementChild; this.layer.appendChild(e); return e; }
  /**
   * Fertige Balkenanzeige. o: { pos: 'bottom' | 'top' | 'left' | 'right', label, zone: [von, bis] (0..1, grüner Bereich), center: true (Zeiger statt Füllung) }
   * Rückgabe: { set(wert 0..1), zone(von, bis), text(str), flash(), remove() }
   */
  meter(o = {}) {
    const pos = o.pos || 'bottom';
    const root = el('div', 'meter ' + pos + (o.center ? ' center' : ''));
    const lab = el('div', 'meter-label', o.label || '');
    const track = el('div', 'meter-track');
    const zone = el('i', 'meter-zone'), fill = el('i', 'meter-fill'), needle = el('i', 'meter-needle');
    track.append(zone, fill, needle);
    root.append(lab, track);
    this.layer.appendChild(root);
    const vert = pos === 'left' || pos === 'right';
    const api = {
      el: root,
      set(v) {
        v = clamp(v);
        if (o.center) needle.style[vert ? 'bottom' : 'left'] = v * 100 + '%';
        else { fill.style[vert ? 'height' : 'width'] = v * 100 + '%'; needle.style[vert ? 'bottom' : 'left'] = v * 100 + '%'; }
      },
      zone(a, b) { zone.style.display = a == null ? 'none' : ''; if (a == null) return; zone.style[vert ? 'bottom' : 'left'] = a * 100 + '%'; zone.style[vert ? 'height' : 'width'] = (b - a) * 100 + '%'; },
      text(s) { lab.textContent = s; },
      flash(cls = 'ok') { root.classList.remove('ok', 'no'); void root.offsetWidth; root.classList.add(cls); },
      remove() { root.remove(); },
    };
    api.zone(o.zone ? o.zone[0] : null, o.zone ? o.zone[1] : null);
    api.set(o.value ?? 0);
    return api;
  }
  /** Kurzes Aufblitzen des ganzen Bildes (Treffer, Start). */
  flash(color = '#fff', ms = 180) {
    const f = el('div');
    f.style.cssText = `position:absolute;inset:0;background:${color};opacity:.55;transition:opacity ${ms}ms;pointer-events:none`;
    this.layer.appendChild(f);
    requestAnimationFrame(() => { f.style.opacity = '0'; });
    setTimeout(() => f.remove(), ms + 60);
  }
  /** Räumt alles Rundenspezifische ab. Ruft das Spiel zwischen den Runden auf. */
  resetRound() {
    this.clearLabels();
    this.layer.replaceChildren();
    $('popups').replaceChildren();
    this.cue(null); this.hint(null); this.cursor(null);
    this.hud.objective(null); this.hud.place(null); this.hud.live(null); this.hud.timer(null);
    this.boost.show(false);
  }

  _toPx(where) {
    if (!where) return null;
    if (where.isVector3) {
      const s = this.engine.toScreen(where, this._scr);
      if (s.z > 1 || s.z < -1) return null;
      return { x: clamp(s.x, 30, this.engine.size.w - 30), y: clamp(s.y, 70, this.engine.size.h - 40) };
    }
    return where;
  }
  _placeLabel(l) {
    let x, y, vis = true;
    if (l.world) { const s = this.engine.toScreen(l.world, this._scr); x = s.x; y = s.y; vis = s.z < 1 && s.z > -1; } else if (l.px) { x = l.px.x; y = l.px.y; } else return;
    l.el.style.display = vis ? '' : 'none';
    if (vis) l.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
  }
  /** Jede Frame: Welt-Schilder nachführen. */
  update() { for (const l of this._labels.values()) if (l.world) this._placeLabel(l); }

  _renderLive(rows) {
    const box = $('hud-live');
    if (!rows || !rows.length) { box.replaceChildren(); return; }
    const key = rows.map((r) => r.name + r.value + (r.self ? '*' : '')).join('|');
    if (key === this._liveKey) return;
    this._liveKey = key;
    box.replaceChildren(...rows.slice(0, 6).map((r, i) => this._row({ rank: r.rank ?? i + 1, name: r.name, color: r.color, total: r.value, self: r.self })));
  }

  // ───────────── Ansage, Ergebnis, Endstand ─────────────
  banner(meta, index, total, marketName) {
    const b = $('banner');
    $('banner-kicker').textContent = `Runde ${index + 1} von ${total}` + (marketName ? ' · ' + marketName : '');
    $('banner-title').textContent = meta.title;
    $('banner-story').textContent = meta.story;
    $('banner-cmd').textContent = meta.command;
    $('banner-hint').textContent = hintFor(meta, this.device);
    $('banner-gesture').className = 'gesture ' + (meta.gesture || 'tap');
    this._bannerMeta = meta;
    b.classList.remove('out'); b.hidden = false;
    b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
  }
  bannerHide() { const b = $('banner'); if (b.hidden) return; b.classList.add('out'); setTimeout(() => { b.hidden = true; }, 240); }

  _row({ rank, name, color, total, delta, self, tag, tagCls, off, you, pl, when }) {
    const r = el('div', 'srow' + (self ? ' self' : '') + (off ? ' off' : ''));
    r.append(el('span', 'rank', rank != null ? String(rank) : ''));
    const dot = el('span', 'dot'); dot.style.background = dot.style.color = colorCss(color ?? 0xffffff);
    r.append(dot, el('span', 'name', name));
    if (you) r.append(el('span', 'you', you));
    if (tag) r.append(el('span', 'tag' + (tagCls ? ' ' + tagCls : ''), tag));
    if (pl) r.append(el('span', 'pl', pl));
    if (delta != null) r.append(el('span', 'delta', '+' + delta));
    if (total != null) r.append(el('span', 'total', typeof total === 'number' ? fmt(total) : String(total)));
    if (when) r.append(el('span', 'when', when));
    return r;
  }
  /** Rangliste rendern: oberste fünf, dazu man selbst (mit Lücke), falls weiter hinten. */
  _standings(box, standings, deltas = {}, max = 5) {
    const rows = [];
    const selfIdx = standings.findIndex((s) => s.player.isSelf);
    standings.forEach((s, i) => {
      if (i >= max && i !== selfIdx) return;
      if (i === selfIdx && i > max) rows.push(el('div', 'srow gap', '···'));
      const p = s.player;
      rows.push(this._row({ rank: s.rank, name: p.name, color: p.color, total: s.total, delta: deltas[p.id], self: p.isSelf, tag: p.isBot ? 'Bot' : p.isHost ? 'Host' : null, off: p.connected === false }));
    });
    if (standings.length > max + 1 && selfIdx <= max) rows.push(el('div', 'srow gap', `··· und ${standings.length - Math.min(standings.length, max)} weitere`));
    box.replaceChildren(...rows);
  }
  /** Ergebniskarte. o: { meta, index, total, score, comment, standings, results, canNext, nextLabel, status } */
  result(o) {
    $('result-kicker').textContent = `Runde ${o.index + 1} von ${o.total} · ${o.meta.title}`;
    const n = starsFor(o.score);
    $('result-stars').innerHTML = [0, 1, 2].map((i) => STAR.replace('<svg', `<svg class="${i < n ? 'on' : ''}"`)).join('');
    $('result-points').textContent = String(o.score);
    $('result-comment').textContent = o.comment || '';
    const deltas = {};
    for (const r of o.results || []) deltas[r.id] = r.score;
    this._standings($('result-standings'), o.standings || [], deltas);
    this.resultStatus(o.status || '', o.canNext !== false, o.nextLabel);
    const r = $('result');
    r.hidden = false; r.style.animation = 'none'; void r.offsetWidth; r.style.animation = '';
  }
  resultStatus(text, canNext = true, label = 'Weiter') { $('result-status').textContent = text; const b = $('btn-next'); b.hidden = !canNext; b.textContent = label || 'Weiter'; }
  resultHide() { $('result').hidden = true; }
  /** Endstand. o: { title, total, scores: {nr: punkte}, rounds: [nr...], standings, note } */
  end(o) {
    $('end-title').textContent = o.title;
    $('end-total').textContent = fmt(o.total);
    $('end-total').nextElementSibling.textContent = `von ${fmt(o.rounds.length * 100)} Punkten`;
    $('end-stars').replaceChildren(...o.rounds.map((nr) => {
      const d = el('div');
      const s = o.scores[nr] ?? 0;
      d.append(el('b', '', String(s)), el('i', '', '★'.repeat(starsFor(s)) + '☆'.repeat(3 - starsFor(s))));
      d.title = META[nr].title;
      return d;
    }));
    this._standings($('end-standings'), o.standings || [], {}, 6);
    $('end-new').textContent = o.note || '';
    this.endBoard(null);
    this.show('end');
  }
  /** Zeile „Platz N der Bestenliste“ auf dem Endstand. text = null blendet sie aus. place > 0 hebt die Zahl hervor. */
  endBoard(text, place = 0) {
    const box = $('end-board');
    box.hidden = text == null;
    if (text == null) return;
    const t = $('end-board-text');
    if (place > 0) t.replaceChildren('Platz ', el('b', '', String(place)), ' der Bestenliste');
    else t.textContent = text;
  }

  // ───────────── Gerät ─────────────
  /** Eingabeart umstellen ('pc' | 'touch'): Hinweise im Menü, in der Ansage und auf der Steuerungskarte folgen. */
  setDevice(d) {
    this.device = d === 'pc' ? 'pc' : 'touch';
    document.body.dataset.device = this.device;
    this._renderRoundHints();
    this._renderControls();
    if (this._bannerMeta && !$('banner').hidden) $('banner-hint').textContent = hintFor(this._bannerMeta, this.device);
  }

  // ───────────── Menüs ─────────────
  _buildRoundGrid() {
    const grid = $('roundgrid');
    this._gridHints = [];
    for (let nr = 1; nr < META.length; nr++) {
      const m = META[nr];
      const b = el('button', 'btn');
      const h = el('small', 'rg-hint');
      b.append(el('b', '', `Runde ${nr}`), el('span', '', m.title), el('i', '', m.command), h);
      b.addEventListener('click', () => this.emit('practice', { nr }));
      grid.appendChild(b);
      this._gridHints.push([m, h]);
    }
    this._renderRoundHints();
  }
  _renderRoundHints() { for (const [m, h] of this._gridHints || []) h.textContent = hintFor(m, this.device); }

  /** Steuerungskarte: die zehn Runden mit ihrem Hinweis fürs aktuelle Gerät. */
  _buildControls() {
    const list = $('ctl-rounds');
    this._ctlHints = [];
    for (let nr = 1; nr < META.length; nr++) {
      const m = META[nr];
      const li = el('li');
      const h = el('span', 'h');
      li.append(el('b', '', String(nr)), el('span', 't', m.title), h);
      list.appendChild(li);
      this._ctlHints.push([m, h]);
    }
    this._renderControls();
  }
  _renderControls() {
    for (const [m, h] of this._ctlHints || []) h.textContent = hintFor(m, this.device);
    $('ctl-sub').textContent = this.device === 'pc' ? 'Die zehn Runden am PC' : 'Die zehn Runden am Handy';
    $('ctl-pc').classList.toggle('here', this.device === 'pc');
    $('ctl-touch').classList.toggle('here', this.device !== 'pc');
  }
  /** Steuerungskarte zeigen. from: Bildschirm, zu dem „Zurück“ führt ('start' oder 'pause'). */
  openControls(from = 'start') {
    this._ctlFrom = from;
    this._renderControls();
    $('ctl-rounds').scrollTop = 0;
    this.show('controls');
  }
  /** Steuerungskarte oder Bestenliste schließen (Esc). Rückgabe: true, wenn etwas geschlossen wurde. */
  closeOverlay() {
    if (this.screen === 'controls') { this.show(this._ctlFrom || 'start'); return true; }
    if (this.screen === 'board') { this.emit('boardBack'); return true; }
    return false;
  }

  /**
   * Bestenliste. o: { kind: 'solo'|'daily'|'multi', rows: [{ name, color, total, players, rank, ts, self }] | null,
   * status: 'online'|'connecting'|'offline'|'none', mark: id eines Eintrags, der hervorgehoben wird }
   */
  board(o) {
    for (const t of $('board-tabs').children) t.classList.toggle('on', t.dataset.kind === o.kind);
    const box = $('boardlist');
    const rows = o.rows || [];
    if (o.status === 'none') box.replaceChildren(el('div', 'empty', 'Die Bestenliste ist gerade nicht verfügbar. Später noch einmal schauen.'));
    else if (!rows.length) box.replaceChildren(el('div', 'empty', o.kind === 'daily' ? 'Heute ist noch niemand die Tagesstrecke geflogen. Du kannst der Erste sein.' : o.kind === 'multi' ? 'Noch keine Mehrspieler-Nacht eingetragen.' : 'Noch kein Eintrag. Flieg eine ganze Nacht!'));
    else {
      box.replaceChildren(...rows.map((r, i) => {
        const d = r.ts ? new Date(r.ts) : null;
        const when = d ? (o.kind === 'daily' ? d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })) : '';
        const row = this._row({ rank: i + 1, name: r.name, color: r.color, total: r.total, self: r.self, you: r.self ? 'Du' : null,
          pl: o.kind === 'multi' && r.rank ? `Platz ${r.rank}/${r.players || '?'}` : null, when });
        if (o.mark && r.id === o.mark) row.classList.add('mark');
        return row;
      }));
      const mark = box.querySelector('.mark') || box.querySelector('.self');
      if (mark && o.scroll) mark.scrollIntoView({ block: 'nearest' });
    }
    const st = $('board-status');
    st.className = 'board-status ' + (o.status || '');
    st.textContent = BOARD_STATUS[o.status] || '';
  }
  setName(name) { $('in-name').value = name; }
  setBest(best) { $('start-best').innerHTML = best ? `Bestleistung: <b>${fmt(best)}</b> Punkte` : 'Noch kein Eintrag im Goldenen Buch'; }
  setSound(on) { $('btn-sound').classList.toggle('off', !on); }
  setQualityLabel(text) { $('quality-label').textContent = 'Grafik: ' + text; }
  /** Zeile unter „Mit anderen spielen“. live = true: Es läuft gerade mindestens ein Spiel (grüner Punkt). */
  setMultiInfo(text, live) { $('multi-sub').textContent = text; $('btn-multi').classList.toggle('live', !!live); }
  /** Liste offener Spiele (Mehrspieler). games: [{ id, title, players, state, round, total, joinable }] */
  games(list, status) {
    if (status != null) $('lobby-status').textContent = status;
    if (!list) return;
    $('gamelist').replaceChildren(...list.map((g) => {
      const row = el('div', 'gameitem');
      const info = g.state === 'running' ? `läuft · Runde ${g.round}/${g.total}` : 'sammelt sich';
      row.append(el('span', 'g-name', g.title), el('span', 'g-info', `${g.players} ${g.players === 1 ? 'Nikolaus' : 'Nikoläuse'} · ${info}`));
      const b = el('button', 'btn primary', g.state === 'running' ? 'Einsteigen' : 'Beitreten');
      b.addEventListener('click', () => this.emit('join', { id: g.id }));
      row.appendChild(b);
      return row;
    }));
  }
  /**
   * Sammelraum. o: { title, players, isHost, note, running,
   *   readyKnown: Sitzung kennt Bereitschaft, ready: eigene Bereitschaft oder null (kein Bereit-Knopf),
   *   canStart: false = Start-Knopf gesperrt, startHint: Satz unter dem Start-Knopf }
   */
  room(o) {
    $('room-title').textContent = o.title;
    $('room-kicker').textContent = o.running ? 'Spiel läuft' : 'Sammelraum';
    $('roster').replaceChildren(...o.players.map((p, i) => {
      let tag = null, tagCls = '';
      if (p.isBot) tag = 'Bot';
      else if (p.isHost) { tag = 'Gastgeber'; tagCls = 'host'; }
      else if (o.readyKnown && !o.running) { tag = p.ready ? 'bereit' : 'noch nicht bereit'; tagCls = p.ready ? 'ready' : 'wait'; }
      return this._row({ rank: i + 1, name: p.name, color: p.color, self: p.isSelf, tag, tagCls, off: p.connected === false });
    }));
    $('room-note').textContent = o.note || '';
    const rb = $('btn-ready');
    rb.hidden = o.ready == null;
    if (o.ready != null) {
      rb.classList.toggle('primary', !o.ready);
      rb.classList.toggle('on', !!o.ready);
      rb.replaceChildren(o.ready ? 'Doch noch nicht' : 'Ich bin bereit', el('small', '', o.ready ? 'Du bist bereit' : 'sobald du loslegen willst'));
    }
    const sb = $('btn-start-multi');
    sb.hidden = !o.isHost;
    sb.disabled = !!o.isHost && o.canStart === false;
    const sh = $('start-hint');
    sh.hidden = !o.startHint;
    sh.textContent = o.startHint || '';
    sh.classList.toggle('ok', !!o.isHost && o.canStart === true);
    $('chk-bots').closest('label').hidden = !o.isHost;
    this.show('room');
  }

  _wire() {
    const on = (id, type, fn) => $(id).addEventListener(type, fn);
    const click = (id, ev, data) => on(id, 'click', () => this.emit(ev, typeof data === 'function' ? data() : data));
    click('btn-solo', 'solo'); click('btn-multi', 'multi'); click('btn-daily', 'daily');
    on('btn-practice', 'click', () => this.show('practice'));
    click('btn-next', 'next'); click('btn-again', 'again'); click('btn-home', 'home'); click('btn-share', 'share');
    click('btn-pause', 'pause'); click('btn-resume', 'resume'); click('btn-quit', 'quit');
    on('btn-controls', 'click', () => { this.emit('click'); this.openControls('start'); });
    on('btn-pause-controls', 'click', () => { this.emit('click'); this.openControls('pause'); });
    on('btn-controls-back', 'click', () => { this.emit('click'); this.closeOverlay(); });
    click('btn-board', 'board', { from: 'start' }); click('btn-end-board', 'board', { from: 'end' }); click('btn-board-back', 'boardBack');
    click('btn-ready', 'ready');
    for (const t of $('board-tabs').children) t.addEventListener('click', () => this.emit('boardTab', { kind: t.dataset.kind }));
    click('btn-sound', 'sound'); click('btn-quality', 'quality');
    click('btn-create', 'create'); click('btn-leave', 'leave'); click('btn-start-multi', 'startMulti'); click('btn-invite', 'invite');
    on('chk-bots', 'change', (e) => this.emit('bots', { on: e.target.checked }));
    on('btn-boost', 'pointerdown', (e) => { e.preventDefault(); this.emit('boost'); });
    document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => this.emit('back')));
    const name = $('in-name');
    name.addEventListener('change', () => this.emit('name', { name: name.value }));
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
  }
}

/** Spielernamen säubern: nur Buchstaben, Ziffern und ein paar Zeichen, höchstens 16 Zeichen. Gilt auch für Namen aus dem Netz. */
export function cleanName(raw, fallback = 'Klaus') {
  const s = String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return s || fallback;
}

const VOR = ['Glühwein', 'Turbo', 'Bommel', 'Sittich', 'Zimtstern', 'Kran', 'Lebkuchen', 'Spekulatius', 'Rhein', 'Stiefel', 'Mandel', 'Printen', 'Kamelle', 'Rodel'];
export function randomName() { return VOR[(Math.random() * VOR.length) | 0] + '-Klaus'; }
export function loadName() { let n = store.get('name'); if (!n) { n = randomName(); store.set('name', n); } return cleanName(n); }
