// Mehrspieler über öffentliche MQTT-Broker (die Seite ist statisch, es gibt keinen eigenen Server).
// Einstieg für die Menüführung (game/menu.js):
//
//   const lobby = createLobby({ name, color });
//   lobby.status                 'offline' | 'connecting' | 'online'
//   lobby.games                  [{ id, title, players, state: 'open'|'running', round, total, joinable }]
//   await lobby.connect()        verbindet und abonniert die Spieleliste (mehrfach aufrufen ist harmlos)
//   lobby.setProfile({ name, color }) · lobby.disconnect()
//   await lobby.createGame({ bots: true })  → MultiSession (man selbst ist Gastgeber)
//   await lobby.joinGame(id)                → MultiSession (lehnt ab, wenn niemand antwortet; Zeitlimit etwa 6 s)
//   Ereignisse: 'games' { games }, 'status' { status, text }
//
//   Warteraum (MultiSession): session.setReady(an) · session.ready · session.canStart · session.startHint ·
//   session.players[i].ready – Gastgeber und Bots gelten immer als bereit; start() tut nichts, solange canStart falsch ist.
//
//   const board = createBoard();  Bestenliste (Schnittstelle im Kopf von board.js): board.list(kind, limit),
//   board.submit({ kind, name, color, total, players, rank }), board.connect(), board.status, Ereignis 'change'.
//
// Aufbau: mqtt.js (eigener MQTT-3.1.1-Client) → relay.js (zwei Broker gleichzeitig, Entdoppeln, Wiederverbinden)
//         → lobby.js (Aushänge), multi.js (MultiSession mit Gastgeber-Autorität) und board.js (Bestenliste).
//         proto.js prüft alles, was ankommt.
// Das Netz-Modul fasst das DOM nie an und importiert nichts aus three.js.
import { Lobby } from './lobby.js';

export { Lobby } from './lobby.js';
export { Board, createBoard, BOARD_KINDS, BOARD_PREFIX } from './board.js';
export { MultiSession, TIMING } from './multi.js';
export { BROKERS, RESERVE } from './relay.js';
export { PREFIX } from './proto.js';

/** Lobby anlegen (verbindet erst mit connect()). */
export function createLobby({ name, color, ...rest } = {}) {
  return new Lobby({ name, color, ...rest });
}
