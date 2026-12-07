// Protokoll des Nikolaus-Funks: Themen, Kennungen und die Prüfung aller ankommenden Daten.
// Grundsatz: Jede Nachricht aus dem Netz ist feindlich, bis das Gegenteil geprüft ist. Nichts davon wird je als HTML
// oder Code verwendet; Zahlen werden auf endliche Werte und feste Bereiche geklemmt, Namen gesäubert, Farben nur aus PAL.players.
//
// ── Themen (Präfix ist neutral und versioniert) ──
//   <P>/l/<spiel>/<spieler>   Aushang in der Lobby (retained). Nur der Gastgeber schreibt einen Inhalt hinein;
//                             jede Verbindung eines Spielers hat hier ihren Last Will (leere retained Nachricht = aufräumen).
//   <P>/q                     Lobby-Anfrage „Wer ist da?“ – Gastgeber antworten, indem sie ihren Aushang neu veröffentlichen.
//   <P>/g/<spiel>/<spieler>   alles, was ein Spieler im Spiel sendet (Steuerung nur vom Gastgeber gültig)
//
// ── Nachrichten (JSON, kurze Schlüssel; i = Nachrichten-ID für das Entdoppeln, setzt das Relay) ──
//   Lobby:  a  Aushang  { on: Eröffner, n: Menschen, st: 'o'|'r', r: Runde, tt: Rundenzahl }
//           q  Anfrage  {}
//   Spieler → alle:
//           j  Beitritt { n: Name, c: Farbindex }                 b  Lebenszeichen { v, r?: [q, punkte] }
//           r  Ergebnis { q, s }                                   l  Zwischenstand { q, d: { p, sc, … } }
//           p  Uhr-Ping { a: eigene Uhr ms }                       y  Bitte um vollen Stand {}
//           x  Abschied {}                                         k  Bereit im Warteraum { r: 0|1 } (auch im Lebenszeichen: b.k)
//   Gastgeber → alle:
//           s  Stand (in Teilen) { v, he, k, n, …Kopf in k=0…, ps: [[id, name, farbe, flags, [punkte…]] …] }
//           h  Lebenszeichen { v, he }                             o  Uhr-Pong { b: Uhr ms, r: [[id, a, d] …] }
import { PAL } from '../core/build.js';
import { clamp } from '../core/util.js';

export const PROTO = 1;
/** Neutrales Präfix (zufällig gewählt) plus Protokollversion. */
export const PREFIX = 'k7qx3v/' + PROTO;
/** Größte erlaubte Nachricht (Bytes). Größeres wird ungelesen verworfen. */
export const MAX_BYTES = 2048;
/** Ziel beim Zerlegen großer Stände in Teile (Bytes je Teil, mit Luft bis MAX_BYTES). */
export const CHUNK_BYTES = 1700;
export const ROUNDS_MAX = 10;
/** Schutz gegen Fluten mit erfundenen Spielern; weit über allem, was ein Spiel realistisch braucht. */
export const MAX_HUMANS = 200;

export const topics = (prefix = PREFIX) => ({
  ad: (gid, pid) => `${prefix}/l/${gid}/${pid}`,
  adsAll: `${prefix}/l/+/+`,
  adsOf: (gid) => `${prefix}/l/${gid}/+`,
  query: `${prefix}/q`,
  game: (gid, pid) => `${prefix}/g/${gid}/${pid}`,
  gameAll: (gid) => `${prefix}/g/${gid}/+`,
});

const ID_RE = /^[a-z0-9]{8}$/;
export const isId = (s) => typeof s === 'string' && ID_RE.test(s);

/** Zufällige Kennung aus 8 Zeichen [a-z0-9] – für Spiele, Spieler und Nachrichten. Nichts Dauerhaftes. */
export function randomId(n = 8) {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  let s = '';
  for (let i = 0; i < n; i++) s += abc[b[i] % 36];
  return s;
}

/** Thema zerlegen: { kind: 'ad'|'game'|'query', gid, pid } oder null. */
export function parseTopic(topic, prefix = PREFIX) {
  if (typeof topic !== 'string' || topic.length > 80 || !topic.startsWith(prefix + '/')) return null;
  const rest = topic.slice(prefix.length + 1).split('/');
  if (rest.length === 1 && rest[0] === 'q') return { kind: 'query' };
  if (rest.length !== 3) return null;
  const [k, gid, pid] = rest;
  if (!isId(gid) || !isId(pid)) return null;
  if (k === 'l') return { kind: 'ad', gid, pid };
  if (k === 'g') return { kind: 'game', gid, pid };
  return null;
}

/** Dieselbe Regel wie cleanName in core/ui.js (bewusst nachgebildet, das Netz-Modul fasst die Oberfläche nicht an). */
export function cleanName(raw, fallback = 'Klaus') {
  const s = String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return s || fallback;
}

/** Endliche Zahl im Bereich, sonst def. */
export function num(v, min, max, def = min) {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : def;
}
/** Ganze Zahl im Bereich, sonst def. */
export function int(v, min, max, def = min) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(clamp(v, min, max)) : def;
}

export const colorIndex = (hex) => Math.max(0, PAL.players.indexOf(hex));
export const colorAt = (i) => PAL.players[int(i, 0, PAL.players.length - 1, 0)];

/** Rundenliste prüfen: ganze Zahlen 1..10, keine doppelt, höchstens 10. */
export function cleanRounds(list) {
  if (!Array.isArray(list) || !list.length || list.length > ROUNDS_MAX) return null;
  const out = [];
  for (const v of list) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > ROUNDS_MAX || out.includes(v)) return null;
    out.push(v);
  }
  return out;
}

/**
 * Zwischenstand säubern: höchstens 8 Schlüssel aus 1–3 Buchstaben; Werte sind endliche Zahlen (gerundet), Wahrheitswerte
 * (als 0/1) oder kurze Zahlenlisten. p wird auf 0..1, sc auf 0..100 geklemmt. Alles andere fällt weg.
 */
export function cleanLive(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const out = {};
  let n = 0;
  for (const k of Object.keys(d)) {
    if (n >= 8) break;
    if (!/^[a-zA-Z]{1,3}$/.test(k)) continue;
    const v = d[k];
    let c;
    if (typeof v === 'number') c = Number.isFinite(v) ? Math.round(clamp(v, -1e6, 1e6) * 1000) / 1000 : undefined;
    else if (typeof v === 'boolean') c = v ? 1 : 0;
    else if (Array.isArray(v) && v.length <= 8 && v.every((x) => typeof x === 'number' && Number.isFinite(x))) c = v.map((x) => Math.round(clamp(x, -1e6, 1e6) * 1000) / 1000);
    if (c === undefined) continue;
    out[k] = c;
    n++;
  }
  if ('p' in out) out.p = typeof out.p === 'number' ? clamp(out.p, 0, 1) : 0;
  if ('sc' in out) out.sc = typeof out.sc === 'number' ? Math.round(clamp(out.sc, 0, 100)) : 0;
  return out;
}

/** Ausgehenden Zwischenstand verkleinern: Zahlen auf 2–3 Stellen runden (wie cleanLive, nur ohne Schlüsselprüfung). */
export function packLive(d) {
  return cleanLive(d) || {};
}

/** Punkte eines Spielers je Rundenindex: Zahl 0..100 oder null (noch offen / nicht dabei). */
function cleanScores(arr, len) {
  const out = new Array(len).fill(null);
  if (!Array.isArray(arr)) return out;
  for (let i = 0; i < Math.min(len, arr.length); i++) {
    const v = arr[i];
    out[i] = typeof v === 'number' && Number.isFinite(v) ? Math.round(clamp(v, 0, 100)) : null;
  }
  return out;
}

/** Spielerzeile aus einem Stand prüfen: [id, name, farbe, flags, punkte, bereit?]. flags: 1 verbunden, 2 wartet (Späteinsteiger),
 *  4 gegangen, 8 nimmt an der Runde teil. bereit: 1 = hat im Warteraum „Bereit“ gedrückt (fehlt bei älteren Ständen = 0). */
export function cleanPlayerRow(row, len) {
  if (!Array.isArray(row) || row.length < 4 || !isId(row[0])) return null;
  return { id: row[0], name: cleanName(row[1]), ci: int(row[2], 0, PAL.players.length - 1, 0), flags: int(row[3], 0, 15, 0), sc: cleanScores(row[4], len), rd: row[5] === 1 ? 1 : 0 };
}

/**
 * Kopf eines Stands prüfen (steht im ersten Teil). Rückgabe: sauberes Objekt oder null.
 *   st 'room'|'run', gn Spielnummer, sd Seed, rs Runden, ix Index, q Rundenzähler, ph 'p'|'d', at Startzeit (Uhr des Gastgebers, ms),
 *   nb Bots, bo Bots gewünscht, on Eröffner
 */
export function cleanHead(m) {
  const st = m.st === 'run' ? 'run' : m.st === 'room' ? 'room' : null;
  if (!st) return null;
  const rs = m.rs == null || (Array.isArray(m.rs) && m.rs.length === 0) ? [] : cleanRounds(m.rs);
  if (rs == null) return null;
  if (st === 'run' && !rs.length) return null;
  const ix = int(m.ix, -1, ROUNDS_MAX, -1);
  if (st === 'run' && (ix < 0 || ix >= rs.length)) return null;
  return {
    st, rs, ix,
    gn: int(m.gn, 0, 1e9, 0),
    sd: int(m.sd, 0, 4294967295, 1),
    q: int(m.q, 0, 1e9, 0),
    ph: m.ph === 'd' ? 'd' : 'p',
    at: num(m.at, -1e12, 1e13, 0),
    nb: int(m.nb, 0, 3, 0),
    bo: m.bo ? 1 : 0,
    on: cleanName(m.on),
  };
}

/** Zerlegt eine Liste so in Teile, dass jedes Teil (als JSON) unter CHUNK_BYTES bleibt. */
export function chunkRows(rows, headBytes = 300, limit = CHUNK_BYTES) {
  const enc = new TextEncoder();
  const parts = [[]];
  let size = headBytes;
  for (const r of rows) {
    const b = enc.encode(JSON.stringify(r)).length + 1;
    if (parts[parts.length - 1].length && size + b > limit) { parts.push([]); size = 120; }
    parts[parts.length - 1].push(r);
    size += b;
  }
  return parts;
}
