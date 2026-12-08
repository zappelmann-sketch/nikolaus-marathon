# Nikolaus-Marathon – Handbuch für alle, die mitbauen

Dieses Handbuch ist die gemeinsame Grundlage. Wer am Spiel baut, liest es zuerst ganz und hält sich daran.
Im Zweifel gilt der Code der Grundlage (`docs/js/core`, `docs/js/world/greybox.js`, `docs/js/game/round.js`, `session.js`, `game.js`).

## 1. Das Spiel in einem Absatz

„Nikolaus-Marathon – Vier Märkte, eine Nacht“ ist ein Minigame für den Browser (Handy und PC). Der Nikolaus fliegt mit einem
riesigen Schlitten, der an einem Autokran hängt (16 Fahrgäste außen, vier Rentiere, Schriftzug „SHIP IT CLUB“), in einer Nacht über
vier Kölner Weihnachtsmärkte: MediaPark → Dom → Altstadt → Hafen → zurück zum Kran. Das sind zehn Blitzrunden von 12 bis 30 Sekunden,
jede mit einer anderen Mechanik, alle am Handy mit einem Finger und am PC mit W A S D, Leertaste und linker Maustaste spielbar.
Vor jeder Runde steht ein einziges Befehlswort („SCHAUKELN!“).
Jede Runde bringt 0 bis 100 Punkte, zusammen höchstens 1000. Man spielt allein gegen drei Bot-Nikoläuse (Dom-Klaus, Altstadt-Klaus,
Hafen-Klaus) oder übers Netz gegen beliebig viele andere.

Ton des Spiels: witzig, herzlich, Slapstick ohne Häme. Weihnachtlich, aber nicht kitschig. Kölsch darf sparsam vorkommen.
Hans Muff (der rheinische Begleiter des Nikolaus) ist der Gegenspieler: ein zotteliger Tunichtgut, der Geschenke klaut.

## 2. Wer baut was (Dateien gehören genau einer Partei)

| Partei | Dateien (nur diese anlegen und ändern) |
|---|---|
| Leitung | `docs/index.html`, `docs/css/*`, `docs/js/main.js`, `docs/js/dev.js`, `docs/js/core/*` außer `audio.js`, `docs/js/world/{map,sky,greybox,index}.js`, `docs/js/game/{game,menu,round,session,extras}.js`, `docs/js/game/rounds/{meta,index}.js`, `r04_lichterzelt.js`, `r06_schneeball.js`, `r09_glockenspiel.js`, `tools/*`, alles außerhalb von `docs/js` |
| `welt` | `docs/js/world/city.js`, `docs/js/world/market.js`, eigene Unterdateien `docs/js/world/city_*.js` und `market_*.js` |
| `fahrzeug` | `docs/js/world/sleigh.js`, `people.js`, `crane.js`, `props.js`, `docs/js/game/rounds/r01_kran.js`, `r07_balance.js` |
| `flug` | `docs/js/game/flight.js`, `docs/js/game/rounds/r02_wettflug.js`, `r03_gassenflug.js`, `r05_bruecken.js`, `r08_bescherung.js`, `r10_zielsprint.js` |
| `netz` | `docs/js/net/*`, `docs/js/core/audio.js`, `tools/netz/*` |

Braucht jemand eine Änderung an fremden Dateien (neues Feld, anderer Wert in `map.js`, neue UI-Funktion): NICHT selbst ändern,
sondern im Abschlussbericht unter „Wünsche an die Leitung“ nennen und bis dahin mit dem Vorhandenen arbeiten.
Kein Git (kein init, add, commit). Keine Dateien außerhalb des Projektordners außer im eigenen Scratch-Unterordner.

## 3. Technischer Rahmen

- Statische Seite unter `docs/`, kein Build-Schritt, ES-Module, three.js r187 liegt bei (`import * as THREE from 'three'`).
  Nachbearbeitung nur über die Engine. Keine weiteren Bibliotheken, keine CDN, keine externen Dateien, keine Bild- oder Tondateien:
  Alle Modelle entstehen im Code, alle Klänge werden synthetisiert, Texturen höchstens per Canvas (`canvasTex`, `sign`).
- Kommentare auf Deutsch (mit Umlauten), Bezeichner auf Englisch. Zwei Leerzeichen Einzug, einfache Anführungszeichen, Semikolons.
- Koordinaten: Meter. x = Osten, z = Süden, y = oben. Der Dom steht im Ursprung. Alle Orte stehen in `world/map.js` (`MAP`) –
  das ist die einzige Quelle für Positionen und Maße. Niemand erfindet eigene Koordinaten für Dinge, die dort stehen.
- Schlitten lokal: vorn ist +Z, oben +Y, +X ist in Fahrtrichtung LINKS. Blickrichtung setzen mit `rotation.y = Math.atan2(dirX, dirZ)`.
- Echte Module ersetzen Platzhalter automatisch: `world/index.js` lädt `city.js`, `sleigh.js`, `people.js`, `crane.js`, `props.js`,
  `market.js` und fällt auf `greybox.js` zurück, wenn die Datei fehlt, einen Export nicht hat oder beim Laden einen Fehler wirft.
  Genauso springt für jede fehlende oder kaputte Rundendatei eine Platzhalter-Runde ein. `greybox.js` ist die verbindliche
  Schnittstellen-Referenz: gleiche Namen, gleiche Felder, gleiche Bedeutung. Mehr anbieten ist erlaubt, weniger nicht.

## 4. Die Bausteine

### 4.1 Baukasten `core/build.js` (Pflicht für alle Modelle)

`PAL` (Farben), `Builder` (viele Grundkörper → höchstens vier Meshes), `Instances`, `lightPoints`, `chainPoints`, `lightPool`,
`sign`, `canvasTex`, `disposeTree`, `stats`. Vor dem ersten Modell die Datei lesen.

```js
const b = new Builder();
b.box(4, 2.6, 3, PAL.wood);                                          // Körper stehen mit der Unterseite auf y = 0
b.prism(4.6, 1.3, 3.6, [PAL.redDark, PAL.red], { at: [0, 2.6, 0] }); // Farbe als [unten, oben] = Verlauf
b.box(1.2, 0.8, 0.05, PAL.window, { at: [0, 1.2, 1.53], glow: 2.2 }); // glow > 1 leuchtet mit Schein (Bloom)
b.at(10, 0, 0, () => { b.rotY(0.4); b.cyl(0.3, 0.4, 3, 6, PAL.steel); });
const group = b.build('bude');                                       // THREE.Group, matrixAutoUpdate der Meshes ist aus
```

Optionen jedes Körpers: `{ at: [x,y,z], rot: [rx,ry,rz], scale, glow, smooth, double }`.
`glow`: 0.4–0.9 = angestrahlte Fläche (Fassade, Schild), 1.5–4 = Lampe, die überstrahlt. Nur Leuchtteile bekommen `glow`.
Viele gleiche Dinge: `new Instances(proto, anzahl)`. Viele Lichter: `lightPoints([...])` – ein Zeichenaufruf für tausende Lämpchen.
Bewegliche Teile sind eigene `build()`-Gruppen, die man als Ganzes bewegt (z. B. Rentierbein, Kranhaken).
Eigene Materialien und Shader nur, wenn der Baukasten es wirklich nicht kann (Wasser, Schweif); dann `fog` beachten und
`material.userData.shared = true` setzen, falls es mehrfach benutzt wird.

### 4.2 Engine, Kamera, Licht (`core/engine.js`)

- `ctx.cam.snap(pos, ziel, fov)`, `ctx.cam.follow(pos, ziel, dt, härte, fov)` (jede Frame), `ctx.cam.move({ pos, target, fov, roll, dur, ease, onDone })`
  (Kamerafahrt; währenddessen wird `follow` ignoriert), `ctx.cam.shake(stärke, dauer)`, `ctx.cam.punch(fovPlus)`, `ctx.cam.roll`.
  `fov` ist der senkrechte Bildwinkel im Querformat; im Hochformat weitet das Rig selbst auf (`cam.hMin`, Standard 46° waagerecht).
- Stimmung: `ctx.engine.mood({ fog, fogColor, exposure, hemi, moon, bloom })`. Das Spiel setzt vor jeder Runde auf Standard zurück.
  `ctx.engine.lights.key` ist ein warmes Punktlicht (Stärke 0 = aus) für Führungslicht am Schlitten oder auf der Bühne.
- Hilfen: `engine.toScreen(v3)` → `{ x, y, z, visible }`, `engine.screenToGround(x, y, höheY)`, `engine.screenRay(x, y)`, `engine.size`
  (`w`, `h`, `aspect`, `portrait`), `engine.time`.
- Es gibt keine Schattenwurf-Karten. Tiefe entsteht durch Lichtflecken (`lightPool`), Nebel, Leuchtteile und Farbverläufe.

### 4.3 Eingabe (`core/input.js`) und Runden-Haken

Runden bekommen Eingaben über ihre Methoden: `onDown(p)`, `onUp(p)`, `onMove(p)`, `onTap(p)`, `onSwipe(dir, p)`, `onKey(code, down)`,
`onBoost()`. `p = { x, y }` in CSS-Pixeln. Rohzugriff: `ctx.input.holding`, `ctx.input.pointer` (`down, x, y, dx, dy`; die Maus führt
`x/y` auch ohne gedrückte Taste mit, Ereignis `hover`), `ctx.input.nx/ny` (−1..1), `ctx.input.axisX/axisY` (Tastatur).

Am Handy wird alles mit einem Finger gespielt, am PC mit Tastatur und Maus – und zwar überall gleich:

- **W A S D und Pfeiltasten lenken:** `axisX/axisY` und je Tastendruck ein Wisch-Ereignis (`onSwipe(dir, { key: true })`).
- **Die Leertaste zündet den Booster.** Solange eine Runde den Boost-Knopf zeigt (`ui.boost.show(true)`), ruft das Spiel bei
  Leertaste `round.onBoost()` auf (`input.spaceBoost`); sie wirkt dann nicht als Finger und zählt nicht zu `holding`.
  `B` und Umschalt zünden ebenfalls. In Runden ohne Booster wirken Leertaste und Enter wie ein Finger in der Bildmitte (`p.key === true`).
- **Die linke Maustaste löst aus** (werfen, halten, antippen): Zeiger-Ereignisse wie beim Finger.
- `ctx.input.device` ist `'touch'` oder `'pc'` (Startwert aus dem Gerät, wechselt mit der zuletzt benutzten Eingabeart, Ereignis `device`).
  Hinweise richten sich danach: `META[nr].hint` (Finger) und `META[nr].hintPc` (Tastatur und Maus), abgefragt über `hintFor(meta, device)`.
  `ui.hint(text, pcText)` nimmt beide Fassungen; den ersten Hinweis einer Runde ersetzt die Oberfläche am PC von selbst durch `hintPc`.

Jede Runde muss am PC allein mit diesen Tasten und der Maus flüssig spielbar sein und am Handy mit einem Finger.

### 4.4 Oberfläche (`core/ui.js`) – Runden fassen das DOM nie selbst an

`ui.cue(text, 'good'|'bad'|'gold'|'info', ms)` große Einblendung · `ui.hint(text)` Zeile unten · `ui.popup('+10', weltpunktOderPx, 'good'|'bonus'|'bad'|'info')`
· `ui.label(id, text, weltpunkt, 'num next done name')` und `ui.unlabel(id)` · `ui.meter({ pos, label, zone, center })` → `{ set, zone, text, flash, remove }`
· `ui.flash(farbe, ms)` · `ui.hud.objective('Ringe 3/9')` · `ui.hud.place(2, 4)` · `ui.hud.live([{ name, color, value, self }])`
· `ui.boost.show(true)` (Boost-Knopf einblenden) · `ui.cursor('crosshair'|'pointer'|null)` (Mauszeiger am PC).
Das Spiel räumt nach jeder Runde alles ab (`ui.resetRound`).
Texte kurz, deutsch, mit echten Umlauten. Keine Emojis in der Oberfläche.

### 4.5 Partikel (`core/fx.js`) und Ton (`core/audio.js`)

`ctx.fx.burst(pos, {...})`, `sparkle`, `snowPuff`, `confetti`, `splash`, `stars`. Zwei Zeichenaufrufe für alles, also großzügig benutzen.
`ctx.audio.play(name, { vol, pitch })` mit den Namen aus `SFX` in `audio.js`; `audio.loop('wind'|'winch'|'gallop'|'boost', an, { vol, pitch })`;
`audio.note(midi, { dur, vol, type })`. Jede Aktion des Spielers bekommt Bild UND Ton als Rückmeldung.

### 4.6 Welt (`ctx.world`, Schnittstellen in `world/greybox.js`)

- `world.sleigh` – der Helden-Schlitten, dauerhaft in der Szene. Runden setzen `sleigh.group.position/rotation` und `sleigh.state`
  (`speed, gallop, cheer, fear, lean, boost, lights`); das Spiel ruft `sleigh.update` auf und vor jeder Runde `sleigh.reset()`.
- `world.createSleigh({ hero: false, color, name })` – Schlitten der Bot-Nikoläuse und Mitspieler (kleiner, ohne Fahrgäste).
- `world.createCrane()`, `world.Crowd`, `world.props.*` (gift, boot, zimtstern, snowball, hat, sack, ring, herrnhuter, parakeet, muff, heinzel, paperBoat).
- `world.buildMarket(id, ctx)` – Runden rufen stattdessen `this.useMarket(id)` auf (hängt den Markt unter die Runde, animiert und räumt ab).
  Die Startszene zeigt den Sternmarkt am Dom als Kulisse (`Game._titleMarketShow`): Er wird beim ersten Leerlauf-Bild gebaut und
  während einer Runde nur ausgeblendet. Der Schlitten kreist dort um Dom und Markt (`Game._idleFrame`); von Süden liegt der Markt
  vor dem Dom wie auf dem Luftbild. Buden kennen im Baukasten `roofEmit`, `roofTop`, `roofLine` (leuchtende Dächer, Lichterkette an der Traufe).
  `market.anchors` liefert benannte Punkte je Markt, `market.crowd` die Besucher, `market.setLights(k)` dimmt die Beleuchtung.
- `world.city` – dauerhaft in der Szene: `city.heightAt(x, z)` (Dachhöhe, 0 = frei; enthält auch Brücken und Tore – wer darunter
  durchfliegt, darf den Kameraboden dort nicht daraus ableiten), `city.focus(x, z, radius)` (nur Umgebung zeigen; ohne Argumente alles).
- `world.sky.setAurora(k)` und `world.sky.setClouds(k)` stellen Polarlicht und Wolkenschleier ein (Standard 1 und 0.8).
  Das Polarlicht besteht aus drei Vorhängen über geschwungenen West-Ost-Linien im Norden; der Shader schneidet den Blickstrahl
  mit dem Vorhang (`auR` in `sky.js`), daher kommen Bogenform, Falten und Bewegung.
- `world.sky.setSnow(menge, wind)`.

### 4.7 Runde (`game/round.js`) – Lebenslauf und Regeln

```js
import { Round } from '../round.js';
import { META } from './meta.js';
export default class Kran extends Round {
  static meta = META[1];
  async build() { /* Szene aufbauen: this.useMarket('mediapark'), Objekte unter this.group, Kamera und Schlitten in Ausgangslage */ }
  intro() { /* Auftakt, z. B. ctx.cam.move(...) */ return 2.4; }       // Sekunden; währenddessen steht die Ansage im Bild
  start() { /* Spielzeit beginnt: Hinweise, Anzeigen */ }
  update(dt) { /* nur während des Spiels; this.t zählt die Spielzeit */ }
  frame(dt, time) { /* in JEDER Phase: Animation, Kamera */ }
  outro(score) { /* Abgang mit Pointe */ return 1.8; }
  autoplay(dt) { /* Test-Autopilot: spielt ordentlich, aber nicht perfekt (Ziel 70–90 Punkte) */ }
}
```

- Ende: `this.finish(punkte, { comment: 'Spruch fürs Ergebnis' })`. Läuft `meta.maxTime` ab, ruft das Spiel `timeUp()` auf
  (Standard: `finish(this.score)`); wer Teilpunkte anders rechnet, überschreibt `timeUp()`.
- Punkte 0..100, nur aus eigener Leistung. Richtwerte: Erstspieler 50–75, gut gespielt 85+, perfekt 100, „nichts getan“ unter 15.
  Sterne gibt es ab 25, 55 und 85. `this.score` laufend aktuell halten (wird live angezeigt und an Mitspieler gemeldet).
- Alles Spielentscheidende (Lage von Zielen, Reihenfolgen, Böen) kommt aus `this.rng` (Seed = Spiel + Runde, bei allen Mitspielern gleich).
  `Math.random()` nur für Zierde. Feste Zeitschritte sind nicht nötig, aber Logik darf nicht von der Bildrate abhängen (`dt` benutzen).
- Alle eigenen Objekte unter `this.group`, Zeitabläufe über `this.tweens` (läuft in jeder Phase, wird am Ende geleert). Keine
  `setTimeout`/`setInterval`, keine eigenen Event-Listener am Fenster. Töne in Schleife in `cleanup()` abstellen.
- Mitspieler: `this.live(fortschritt 0..1, extra)` höchstens bei Änderungen aufrufen (wird gedrosselt). `ctx.session.players` enthält alle
  (auch Bots: `isBot`), `ctx.session.botScore(id, nr)` die vorherbestimmten Bot-Punkte, `ctx.session.live(id)` den letzten Zwischenstand
  eines Mitspielers (`{ t, p, sc, ... }`). Was eine Runde über die anderen zeigt (Rennen, Rangliste), muss zu deren Punkten passen:
  Wer mehr Punkte bekommt, liegt auch im Bild vorn.
- Boost: `ctx.boost.addFrag()` beim Einsammeln eines Zimtstern-Splitters (drei ergeben eine Ladung, höchstens drei Ladungen),
  `ctx.boost.use()` in `onBoost()` (liefert `false`, wenn leer). Der Vorrat bleibt über die Runden erhalten.
- Robustheit: Eine Runde darf nie hängen bleiben. Kein `await` nach `build()`. Fehler in `update` beenden die Runde notfalls von selbst.

### 4.8 Mehrspieler und Bestenliste (`net/`)

- **Sammelraum:** Wer einen Raum eröffnet, ist Gastgeber. `session.players[i].ready` (Gastgeber und Bots gelten immer als bereit),
  `session.setReady(an)`, `session.ready`, `session.canStart` (nur beim Gastgeber wahr: mindestens zwei Menschen; bei genau zwei sofort,
  sonst erst, wenn alle außer dem Gastgeber bereit sind), `session.startHint` (kurzer Satz für die Anzeige). `session.start(rounds)` tut
  nichts ohne `canStart`. Nach jedem Spiel sind alle wieder „nicht bereit“. `SoloSession` kennt diese Felder nicht.
- **Begegnung im Flug:** Die Flug-Engine meldet ihre Lage fünfmal je Sekunde (`live(fortschritt, { f: [s, ox, oy, v] })`); die anderen
  erscheinen als Schlitten mit Namensschild (`Others` in `game/flight.js`). Der Takt sinkt bei vielen Mitspielern von selbst (`liveGap()`).
- **Bestenliste:** `createBoard()` aus `net/index.js` liefert `board.list(kind, limit)`, `board.submit({ kind, name, color, total, players, rank })`,
  `board.status`, `board.connect()` und das Ereignis `change`. Arten: `solo`, `daily` (nur heute), `multi`. Nur ganze Nächte zählen.
  Die Liste liegt im Speicher des Browsers und zusätzlich als dauerhaft hinterlegte Nachricht je Art auf den Brokern; jeder, der sie
  hat, führt zusammen (Vereinigung nach Eintrags-`id`, beste 50) und legt sie wieder ab. Sie ist damit nicht fälschungssicher.
  Mit `?test` gilt ein eigener Themenbaum und Speicherschlüssel, mit `?offline` gibt es kein Netz.
- Stand 07.12.2026: Einer der drei öffentlichen Broker (EMQX) behält hinterlegte Nachrichten nicht verlässlich; die Bestenliste nutzt
  deshalb alle drei, und das Relay behandelt auf dieser Leitung alles in den ersten 1,2 s nach dem Abonnieren als hinterlegt.

## 5. Gestaltung

- Stil: stilisiertes Low-Poly, kantig (flatShading), klare Silhouetten, wenige kräftige Farben aus `PAL`. Nacht in tiefem Blau,
  dagegen warmes Gold der Lichter. Leuchtpunkte und Lichtflecken tragen die Stimmung, nicht Texturen.
- Proportionen leicht übertrieben und freundlich: Figuren mit großen Köpfen, dicke Bommel, runde Rentiernasen. Lesbarkeit geht vor Realismus:
  Alles, was man antippen oder fangen soll, ist groß, hell und hat einen Schein.
- Wahrzeichen müssen an der Silhouette erkennbar sein (Domtürme mit durchbrochenen Helmen, Bogenbrücke, Kranhäuser), nicht an Details.
- Keine Markenlogos, keine echten Firmennamen, keine realen Personen. Einziger Schriftzug am Schlitten: „SHIP IT CLUB“.
  Buden heißen z. B. „Glühwein“, „Reibekuchen“, „Printen“, „Zur goldenen Kugel“. Der Nikolaus trägt Mitra und Bischofsstab.
- Kamera: Jede Runde beginnt mit einer kurzen Einstellung, die Ort und Aufgabe zeigt, und endet mit einer Pointe. Während des Spiels
  bleibt das Wichtige im mittleren Bilddrittel; oben liegen HUD und Zeitbalken (ca. 110 px), unten Hinweis und Boost-Knopf (ca. 120 px).
  Im Hochformat (Handy, 390 × 844) muss alles Spielwichtige sichtbar und mit dem Daumen erreichbar sein.
- Humor steckt in der Bewegung: Fahrgäste reißen die Arme hoch, Mützen fliegen davon, Marktbesucher werfen sich flach hin,
  Hans Muff zappelt. Niemand wird verletzt, alle stehen wieder auf.

## 6. Leistung (läuft auf Mittelklasse-Handys)

- Ziel: 60 Bilder je Sekunde auf dem PC, 30+ auf dem Handy. Budget für ein ganzes Bild: höchstens 260.000 Dreiecke und 110
  Zeichenaufrufe (Dom samt Domplatte 75.000 / 8, übrige Stadt samt Himmel 125.000 / 46, Markt 45.000 / 20, Helden-Schlitten mit
  16 Fahrgästen und 4 Rentieren 32.000 / 14, Runde 30.000 / 25). Die Teilbudgets sind Obergrenzen je Baustein; alle zusammen
  dürfen die Grenze fürs ganze Bild nicht reißen. Gemessen (07.12.2026): Startseite 173.000 Dreiecke und 51 Aufrufe.
  Prüfen mit `stats(objekt)` und der Anzeige in `dev.html`.
- Statisches zu wenigen großen Meshes zusammenfassen (ein `Builder` je Stadtviertel), Wiederholtes instanzieren.
- Pro Frame nichts anlegen: keine `new Vector3()` in `update`, keine Arrays, keine Closures. Hilfsobjekte einmal auf Modulebene.
- Keine Echtzeit-Lichter hinzufügen (höchstens `engine.lights.key` benutzen). Transparenz sparsam, keine großen überlagerten Flächen.
- Aufräumen: Was eine Runde baut, hängt unter `this.group` und wird automatisch freigegeben.

## 7. Die zehn Runden

Stammdaten (Titel, Befehlswort, Hinweis, Zeit) stehen in `game/rounds/meta.js`. Kurzfassung der Mechaniken:

1. **Abflug am Kran** (MediaPark, 12 s, halten) – Der Kran hebt den vollbesetzten Schlitten an; er pendelt am Haken. Halten, während er
   nach vorn schwingt, schaukelt ihn auf. Bei vollem Schwung klinkt der Haken aus, die Rentiere greifen in die Luft. Punkte nach Tempo.
2. **Wettflug zum Dom** (24 s, ziehen) – Flug MediaPark → Dom gegen die anderen Nikoläuse. Durch goldene Ringe lenken (jeder Ring
   beschleunigt), Zimtstern-Splitter sammeln, zum Schluss zwischen den beiden Domspitzen hindurch.
3. **Gassenflug im Sternmarkt** (25 s, wischen bzw. A/D) – Ruhiger Tiefflug durch die sternförmigen Budengassen am Dom, drei Spuren,
   zwei Kehren um den Baum. Geschenke, Zimtsterne und Hans Muff fangen (er wird rechtzeitig angesagt), Girlanden ausweichen.
   Besucher werfen sich hin; wer zu spät ist, fährt auf dem Dach mit. Die Kamera hält das Gespann in jeder Kehre ganz im Bild.
4. **Stromausfall am großen Baum** (Dom, 12 s, nachfahren) – Der Baum ist dunkel. Nummerierte Sterne der Reihe nach mit dem Finger
   verbinden; mit dem letzten Stern geht das ganze Lichterzelt an.
5. **Brücken-Hüpfen** (26 s, hoch- und runterziehen bzw. W/S) – Den Rhein entlang: unter den Brücken durch, über die Schiffe drüber, am
   Sittichschwarm vorbei. Der Finger (oder W/S) verschiebt eine Zielhöhe, der Schlitten folgt ihr weich. Die Kamera bleibt mit
   dem Schlitten unter der Fahrbahn und schaut flach voraus.
6. **Schneeballschlacht mit Hans Muff** (Altstadt, 15 s, tippen) – Hans Muff taucht mit geklauten Geschenken hinter Buden und in
   Fenstern auf. Antippen = Schneeball. Gäste verschonen.
7. **Rhein-Böe** (14 s, ziehen) – Böen kippen den schwebenden Schlitten. Finger nach links und rechts ist das Gegengewicht. Wer zu lange
   schräg hängt, verliert Fahrgäste (sie baumeln erst, dann segeln sie am Regenschirm davon). Punkte = verbliebene Fahrgäste.
8. **Bescherung im Vorbeiflug** (24 s, tippen) – Der Schlitten fliegt von selbst über die Dächer. Eine Zielmarke läuft auf der Spur des
   nächsten Stiefels voraus; tippen, wenn sie sich mit dem goldenen Ring an seinem Fuß deckt (Mitte der Marke im Ring = Volltreffer 10,
   bis 5 m = Treffer 6). Marke und Ring liegen in derselben Ebene und werden über alles gezeichnet; der Schlitten weicht zur
   Gegenseite aus. Zehn Stiefel, das Finale auf den Kranhäusern.
9. **Rentier-Glockenspiel** (Hafen, 30 s, tippen) – Die vier Rentiere klingeln eine Tonfolge vor (drei, vier, fünf Töne), der Spieler
   klingelt sie nach.
10. **Zielsprint zum Kran** (24 s, hämmern) – Tippen, tippen, tippen = Galopp. Durchs Hahnentor zurück zum MediaPark, alle restlichen
    Boosts zünden, am Ende fängt der Kranhaken den Schlitten wieder ein.

## 8. Testen

- Spiel im kopflosen Edge prüfen (eigener Port und eigene Kennung je Partei, siehe Auftrag):
  `node tools/cdp.mjs --name <kennung> --port <port> --profile <scratch> --url "index.html?test&offline&stumm&runde=3&auto&q=mid" --wait "window.__nm.state().state==='result'" --do "eval=window.__nm.state()" --shot <scratch>/bild.png`
  Schritte mit `--do`: `sleep=ms`, `shot=datei`, `eval=js`, `wait=js`, `tap=x,y`, `hold=x,y,ms`, `drag=x1,y1,x2,y2,ms`, `key=Space`, `goto=pfad`, `size=390x844`.
  Handy nachstellen: `--mobile --size 390x844`. Das Werkzeug meldet Konsolenfehler, fehlende Dateien und beendet Edge nachweislich
  (letzte Zeilen: „Edge-Prozesse mit Profil …: 0 (sauber)“ und „Ergebnis: in Ordnung“). Bleibt etwas übrig, sofort selbst beenden –
  aber nur Prozesse mit der EIGENEN Kennung. Der Browser des Nutzers und die Instanzen der anderen Parteien werden nie angefasst.
  Niemals `Start-Process msedge` oder Ähnliches, was im Browser des Nutzers landet.
- URL-Parameter: `runde=N`, `marathon`, `auto` (Autopilot), `speed=3`, `q=low|mid|high`, `seed=123`, `offline`, `stumm`, `test`.
  `window.__nm.state()` liefert `{ state, nr, score, t, total, errors, info: { calls, tris, ms }, placeholders, device, holding, boost, screen }`;
  `window.__nm.game.round` ist die laufende Runde, `window.__errors` die Liste der Seitenfehler.
- Bausteine einzeln ansehen: `dev.html?view=sleigh|bot|crane|props|people|market:dom|city|landmark:dom` (Kopf von `docs/js/dev.js` lesen:
  Kamera mit `&cam=abstand,azimut,höhe,zx,zy,zz`, helles Arbeitslicht mit `&day=1`).
- Bildschirmfotos selbst ansehen (Read-Werkzeug) und kritisch beurteilen: Erkennt man es sofort? Sieht es nach einem fertigen Spiel aus?
  Stimmt das Licht? Dann nachbessern. Immer auch 390 × 844 hochkant prüfen. Bilder nicht in VS Code öffnen, das macht die Leitung.
- Syntax schnell prüfen: `node --check datei.js` funktioniert für Module ohne Browser-Importe nicht immer; verlässlich ist der Lauf im Browser.

## 9. Fertig ist ein Teil, wenn

1. er im Spiel läuft, ohne Konsolenfehler, im Quer- und im Hochformat,
2. er das Leistungsbudget einhält (Zahlen im Bericht nennen),
3. er per Finger, Maus und Tastatur bedienbar ist und einen brauchbaren Autopiloten hat (bei Runden),
4. Bildschirmfotos zeigen, dass er gut aussieht (Pfade im Bericht nennen),
5. der Abschlussbericht vorliegt: was gebaut wurde, was offen ist, Wünsche an die Leitung, Zahlen (Dreiecke, Aufrufe, Punkte des Autopiloten).

## 10. Verboten

- Nichts aus `E:\Projekt-Ship-it-Adventure` (Projekt der Vorwoche) lesen oder übernehmen.
- Die Fotos im Projektstamm nicht ins Spiel übernehmen (sie zeigen Markenlogos und eine Privatperson). Sie sind nur Anschauung.
- Keine Namen, E-Mail-Adressen oder Pfade des Nutzers in Code, Kommentaren, Netzwerk-Nachrichten oder Testdaten.
- Keine bestehenden Spiele, Figuren oder Marken nachbauen oder nennen (kein Grinch, kein Rudolph, keine Firmennamen).
