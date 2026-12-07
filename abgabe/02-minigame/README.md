# Abgabe Aufgabe 2 – Minigame, Thema Nikolaus

Contest „Ship It Adventure“, Advent 2026. Abgabe bis Mittwoch, 09.12.2026, 23:59 Uhr. Voting bis Samstag, 12.12.2026, 20:00 Uhr.

Der Abgabe-Post braucht zwingend ein Ergebnis und einen KI-Nachweis. Beides steht hier, dazu freiwillig Werkzeuge und Vorgehen.

## Pflicht 1 – Ergebnis

**Nikolaus-Marathon – Vier Märkte, eine Nacht**: zehn Blitzrunden mit dem Kran-Schlitten über vier Kölner Weihnachtsmärkte, jede Runde mit anderer Mechanik, allein oder gegen andere. Am Handy mit einem Finger, am Rechner mit W A S D, Leertaste und Maus; mit Sammelraum für den Mehrspieler und einer Bestenliste.

- Spiel: https://zappelmann-sketch.github.io/nikolaus-marathon/
- Quelltext: https://github.com/zappelmann-sketch/nikolaus-marathon
- Projektseite mit allen Punkten: https://zappelmann-sketch.github.io/nikolaus-marathon/projekt.html
- Bilder für den Discord-Post liegen direkt in diesem Ordner: [discord-bild-1-spiel.jpg](discord-bild-1-spiel.jpg) (Startbildschirm) und [discord-bild-2-ki-nachweis.jpg](discord-bild-2-ki-nachweis.jpg) (KI-Nachweis)
- Weitere Bilder: Ordner [ergebnis](ergebnis/) – Startbildschirm (`01-startbildschirm.jpg`), alle zehn Runden auf einen Blick (`02-zehn-runden.jpg`), das Spiel am Handy (`03-am-handy.jpg`), vier Einzelbilder aus dem Spiel, dazu Steuerung, Bestenliste und Sammelraum (`08` bis `10`)

## Pflicht 2 – KI-Nachweis

- KI-Nachweis mit dem ersten Prompt im Wortlaut, den Zahlen der ganzen Sitzung und den elf Agenten: https://zappelmann-sketch.github.io/nikolaus-marathon/nachweis/protokoll.html
- Dasselbe als Bild für den Post: [discord-bild-2-ki-nachweis.jpg](discord-bild-2-ki-nachweis.jpg)
- Der erste Prompt im Wortlaut: [prompts.md](prompts.md)
- Verbrauch und rechnerische Kosten: [kosten.md](kosten.md)

## Freiwillig – Werkzeuge

- Claude Code in VS Code, Modell Claude Fable 5.2 als Leitung
- elf Agenten mit Claude Opus 5.5 in zwei Durchgängen: vier beim Bau (Welt, Fahrzeug, Flug, Netz), sieben für die Wunschlisten nach dem Probespielen (Dom, Stadt, Gespann, Flug, Netz, Bedienung, Markt)
- three.js r187 für das 3D-Bild; sonst keine Bibliothek, keine Bild- und keine Tondateien
- Node.js und Microsoft Edge im kopflosen Betrieb für die automatischen Tests
- GitHub Pages zum Ausliefern

## Freiwillig – Vorgehen

Aus dem Aufgabenbild und eigenen Fotos von vier Kölner Weihnachtsmärkten hat die KI zuerst vier Spielideen vorgeschlagen. Nach der Auswahl hat sie das Spiel in einem Zug gebaut: Die Leitung schrieb Grundgerüst und Handbuch, vier Agenten lieferten parallel Stadt, Schlitten, Flugrunden und Mehrspieler, und ein Autopilot je Runde prüfte alles im kopflosen Browser im Quer- und im Hochformat. Nach dem ersten Probespielen kamen Wunschlisten (Steuerung am Rechner, Bestenliste, Sammelraum, detaillierterer Dom, schönerer Himmel mit Polarlicht, der Sternmarkt am Dom auf der Startseite); sieben weitere Agenten haben sie abgearbeitet.

## Vor dem Posten prüfen

1. Das Repo ist öffentlich und GitHub Pages ist eingeschaltet (Quelle: Branch `main`, Ordner `/docs`).
2. Der Spiel-Link öffnet sich am Handy und am Rechner.
3. Der Post enthält den Spiel-Link (Ergebnis) und den Protokoll-Link oder das Protokoll-Bild (KI-Nachweis).

Der fertige Text für Discord steht in [discord-post.md](discord-post.md).
