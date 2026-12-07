# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Stand

Das Spiel ist fertig gebaut: „Nikolaus-Marathon – Vier Märkte, eine Nacht“, zehn Runden mit je anderer Mechanik, Einzelspiel gegen drei Bot-Nikoläuse und Mehrspieler übers Netz (Sammelraum mit „Bereit“, Begegnung in den Flugrunden), dazu eine Bestenliste. Bedienung: am Handy ein Finger, am PC W A S D, Leertaste (Booster) und linke Maustaste. Ziel-Repo: `zappelmann-sketch/nikolaus-marathon` (GitHub Pages aus `main:/docs`). Was vor dem Abgabe-Post zu prüfen ist (Repo öffentlich, Pages eingeschaltet), steht in `abgabe/02-minigame/README.md`. Verbindliche Regeln und alle Schnittstellen stehen in `konzept/handbuch.md` – vor Änderungen am Spiel lesen. Solange `konzept/stand.md` existiert, steht dort der Zwischenstand der laufenden Arbeit; dann dort weitermachen und nicht neu anfangen.

## Befehle

Es gibt keinen Build-Schritt und nichts zu installieren; `docs/` wird unverändert ausgeliefert.

- Starten: `node tools/server.mjs --open` (oder `web-starten.bat`); zeigt auch die Adresse fürs Handy im WLAN. Per `file://` läuft das Spiel nicht (ES-Module).
- Eine Runde automatisch prüfen (kopfloser Edge mit eigenem Profil, räumt nachweislich auf):
  `node tools/cdp.mjs --name lead --port 9330 --profile <Scratch-Ordner> --url "index.html?test&offline&stumm&runde=6&auto&q=mid" --wait "window.__nm.menu.last" --do "eval=window.__nm.state()" --shot <datei.png>`
  Handy nachstellen: zusätzlich `--mobile --size 390x844`. Die letzten Zeilen müssen „0 (sauber)“ und „Ergebnis: in Ordnung“ lauten.
- URL-Schalter: `runde=N`, `marathon`, `auto` (Autopilot), `speed=3`, `q=low|mid|high`, `seed=123`, `offline`, `stumm`, `test`. `window.__nm.state()` liefert Zustand, Punkte, Fehler, Zeichenaufrufe und Dreiecke sowie `placeholders` (Teile, für die noch ein Platzhalter einspringt).
- Bausteine einzeln ansehen: `docs/dev.html?view=sleigh|bot|crane|props|people|market:dom|city|landmark:dom`.
- Mehrspieler prüfen: Werkzeuge in `tools/netz/` (Kopf von `test.mjs` lesen).
- Nachweise für die Abgabe neu erzeugen: `node tools/protokoll.mjs` (schreibt `abgabe/02-minigame/prompts.md`, `kosten.md` und `docs/nachweis/`).

## Architektur

- `docs/js/main.js` baut den gemeinsamen Kontext `ctx` (Engine, Kamera, Eingabe, Oberfläche, Ton, Partikel, Welt, Sitzung) und startet `game/game.js` (Ablauf einer Nacht) und `game/menu.js` (Bildschirme).
- `core/`: `engine.js` (Renderer, Lichtschein, Kamera-Rig, Stimmung), `build.js` (Baukasten, aus dem alle Modelle entstehen; `PAL` ist die Palette), `input.js` (Finger, Maus, Tastatur; `input.device` ist `'touch'` oder `'pc'`), `ui.js` (einzige Stelle, die das DOM anfasst), `fx.js`, `audio.js` (alle Klänge synthetisiert). Es gibt keine Bild- und keine Tondateien; Texturen entstehen auf einem Canvas.
- `world/`: `map.js` ist die einzige Quelle für Orte und Maße (Dom im Ursprung, x = Osten, z = Süden, Meter). `index.js` lädt die echten Module (`city`, `market`, `sleigh`, `people`, `crane`, `props`) und fällt je Modul auf `greybox.js` zurück; `greybox.js` ist zugleich die Schnittstellen-Referenz. Die Stadt ist auf `city_*.js` verteilt (Dom in `city_dom*.js`, Wahrzeichen in `city_landmarks.js`, Ampeln in `city_traffic.js`), der Himmel mit Polarlicht steht in `sky.js`.
- `game/round.js` legt den Lebenslauf einer Runde fest (`build → intro → start → update/frame → finish → outro → cleanup`). Jede Runde ist eine Klasse in `game/rounds/rNN_*.js` mit eigenem Autopiloten; Stammdaten in `rounds/meta.js` (`hint` für den Finger, `hintPc` für Tastatur und Maus). Fehlt eine Rundendatei oder wirft sie, springt eine Platzhalter-Runde ein.
- `game/session.js`: Spieler, Bots, Seeds, Punkte. Alles Spielentscheidende kommt aus dem gemeinsamen Seed (`this.rng`), damit alle Mitspieler dieselbe Runde sehen. `game/flight.js`: gemeinsame Flug-Engine der fünf Flugrunden. `game/extras.js`: Easter Eggs und Orden.
- `net/`: Mehrspieler ohne eigenen Server (Spielliste, Sammelraum mit Bereit-Meldung, Abgleich der Zwischenstände, Positionen und Punkte) und die Bestenliste (`board.js`: im Browser gespeichert und über dieselben öffentlichen MQTT-Server geteilt, nicht fälschungssicher).

## Aufgabe

Beitrag zum Community-Contest „Ship It Adventure“ (Advent 2026, vier Wochenaufgaben, jeden Sonntag um 18:00 eine neue). Quelle: `2_minigame.webp`.

Aufgabe 2 – **Minigame, Thema Nikolaus**

- Start So 06.12., 18:00 · **Abgabe bis Mi 09.12., 23:59** · Voting bis Sa 12.12., 20:00
- Definition laut Aufgabe: „Ein Minigame ist ein kleines, schnelles Spiel mit nur einer Grundidee und kurzen Runden. Man versteht es in Sekunden, spielt es im Browser oder auf dem Handy und will direkt noch eine Runde. Dein Spiel dreht sich um den Nikolaus, mit KI gebaut und spielbar.“
- Beispielideen der Aufgabe: Geschenke fangen, Stiefel füllen, Rentier-Rennen.

Der Abgabe-Post braucht zwingend beides, sonst zählt er nicht:

1. Ergebnis: Bild, Video, Datei oder Link
2. KI-Nachweis: Chat-Link oder Screenshot

Freiwillig dazu: benutzte Tools und ein, zwei Sätze zum Vorgehen.

Punkte: gültige Abgabe 1 · Platz 1/2/3 im Voting 5/3/1 · schnellste passende Abgabe +1. Die Community vergibt außerdem pro Woche je ein Emoji für „Wow-Effekt“, „Beste Idee“ und „Beste Umsetzung“.

## Vorgaben des Users

- Professionelles Erscheinungsbild; Licht und Kameraführung bewusst gestaltet.
- UI übersichtlich, geordnet und für den Spieler praktisch bedienbar.
- Im Browser spielbar, ausdrücklich auch im Handy-Browser.
- Witzig; soll dazu einladen, direkt weitere Runden zu spielen.
- Maximal 10 Runden, jede Runde mit einer anderen Spielmechanik.
- Erst Ideen vorschlagen und abstimmen, dann bauen.

Beim Entwurf aufzulösen: Die Aufgabe verlangt „nur eine Grundidee“, der User wünscht je Runde eine andere Mechanik. Das Spiel braucht deshalb eine klare Klammer (ein Rahmen, eine einheitliche Bedienung), unter der die Runden variieren.

## Abgrenzung zum Projekt der Vorwoche

`E:\Projekt-Ship-it-Adventure` ist das Projekt der Vorwoche aus demselben Contest. Sein Inhalt ist für dieses Projekt irrelevant: nichts daraus ableiten, übernehmen oder wiederverwenden. Thema und Umsetzung hier sind eigenständig.

## Inspirationsmaterial

Die übrigen Bilder im Projektstamm sind Fotos des Users von Kölner Weihnachtsmärkten (06.12.2026). Sie dürfen „bunt gemixt“ als Inspiration dienen, sind aber keine Pflicht:

- Kölner Dom, bei Nacht angestrahlt und bei Tag
- großer Weihnachtsbaum mit Lichterzelt und Stern auf der Spitze, Marktbuden
- Schlitten mit Rentiergespann, der als Plattform an einem Kran über dem Markt schwebt („Santa in the Sky“)
- goldene Riesenkugeln in einem Weiher mit beleuchteten Fontänen
- Marktbude „Santas Schenke“
- Halsbandsittich (grüner Papagei) im Baum

Die Fotos zeigen Markenlogos und eine Privatperson. Beides nicht ins Spiel oder in die Abgabe übernehmen, solange der User es nicht ausdrücklich wünscht.
