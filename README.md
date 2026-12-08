# Nikolaus-Marathon – Vier Märkte, eine Nacht

Ein Minigame zum Nikolaus für den Community-Contest „Ship It Adventure“ (Advent 2026, Aufgabe 2). Es läuft im Browser, am Rechner und am Handy, ohne Installation und ohne Anmeldung.

**[Jetzt spielen](https://zappelmann-sketch.github.io/nikolaus-marathon/)** · [Projektseite mit allen Abgabe-Punkten](https://zappelmann-sketch.github.io/nikolaus-marathon/projekt.html) · [KI-Nachweis](https://zappelmann-sketch.github.io/nikolaus-marathon/nachweis/protokoll.html)

![Startbildschirm: der Kran-Schlitten über dem nächtlichen Köln](docs/bilder/vorschau.jpg)

## Worum es geht

Der Nikolaus hängt mit seinem Schlitten an einem Autokran, hat 16 Fahrgäste an Bord und genau eine Nacht für vier Kölner Weihnachtsmärkte: MediaPark, Dom, Altstadt, Hafen und zurück an den Haken. Das sind zehn Blitzrunden von 12 bis 30 Sekunden. Jede hat eine andere Mechanik. Am Handy spielt man alle mit einem Finger, am Rechner mit W A S D, Leertaste und linker Maustaste.

Vor jeder Runde steht ein einziges Befehlswort im Bild. Jede Runde bringt bis zu 100 Punkte, die ganze Nacht höchstens 1.000. Gespielt wird allein gegen drei Bot-Nikoläuse oder übers Netz gegen beliebig viele andere. Die besten Nächte stehen in der Bestenliste.

## Die zehn Runden

| Nr. | Runde | Befehl | Am Handy | Am Rechner |
|---:|---|---|---|---|
| 1 | Abflug am Kran | SCHAUKELN! | Halten, wenn der Schlitten nach vorn schwingt | Maustaste oder Leertaste halten |
| 2 | Wettflug zum Dom | DURCH DIE RINGE! | Finger ziehen = lenken | W A S D = lenken, Leertaste = Booster |
| 3 | Gassenflug im Sternmarkt | FANGEN! | Wischen = Spur wechseln | A / D = Spur wechseln |
| 4 | Stromausfall am großen Baum | VERBINDEN! | Sterne der Reihe nach mit dem Finger verbinden | Mit gedrückter Maustaste von Stern zu Stern |
| 5 | Brücken-Hüpfen | DRUNTER! DRÜBER! | Finger hoch- und runterziehen = Höhe | W = steigen, S = sinken |
| 6 | Schneeballschlacht mit Hans Muff | FEUER FREI! | Hans Muff antippen, Gäste verschonen | Mit der Maus zielen, Linksklick = Schneeball |
| 7 | Rhein-Böe | BALANCE! | Finger nach links und rechts = Gegengewicht | A / D = Gegengewicht |
| 8 | Bescherung im Vorbeiflug | ABWURF! | Tippen, wenn die Zielmarke auf dem goldenen Ring liegt | Linksklick oder Leertaste |
| 9 | Rentier-Glockenspiel | NACHKLINGELN! | Glöckchen in derselben Reihenfolge antippen | Glöckchen anklicken oder Tasten 1 bis 4 |
| 10 | Zielsprint zum Kran | GALOPP! | Tippen, tippen, tippen | Abwechselnd A und D oder klicken, Leertaste = Booster |

Das Spiel erkennt selbst, ob ein Finger oder Maus und Tastatur im Spiel sind, und zeigt den passenden Hinweis. Die Karte „Steuerung“ auf dem Startbildschirm und im Pausenmenü erklärt beides. Statt W A S D gehen auch die Pfeiltasten.

## Mit anderen spielen

Jemand eröffnet ein Spiel. Alle anderen sehen auf der Startseite, dass eines offen ist, und treten bei, oder sie kommen über den Einladungslink direkt in den Sammelraum. Dort hat jeder einen Knopf „Bereit“. Zu zweit darf der Gastgeber sofort starten, ab drei Spielern erst, wenn alle bereit sind. Alle spielen dieselben Runden mit denselben Zielen, in den fünf Flugrunden sieht man die Schlitten der anderen neben sich fliegen, und nach jeder Runde steht die Rangliste im Bild.

## Bestenliste

Nach jeder ganzen Nacht landet das Ergebnis in der Bestenliste, getrennt nach „Marathon“, „Tagesstrecke“ und „Mehrspieler“. Die Einträge bleiben im Browser gespeichert und werden zusätzlich über dieselben öffentlichen Server geteilt, die auch der Mehrspieler nutzt. So sehen alle dieselbe Liste, ohne dass es ein Konto oder einen eigenen Server gibt.

Es gibt keinen eigenen Server. Die Browser verständigen sich über öffentliche MQTT-Testserver (HiveMQ und EMQX, Mosquitto als Reserve); darüber laufen nur Nikolaus-Name, Zwischenstände und Punkte. Wer das Spiel eröffnet, führt die Rangliste; fällt er aus, übernimmt ein anderer. Jeder Browser meldet seine Punkte selbst. Das reicht für einen Abend unter Freunden, schützt aber nicht vor Schummeln; das gilt auch für die Bestenliste.

## Easter Eggs

Im Spiel stecken 16 Orden, ein Teil davon ist geheim. Ein paar Hinweise stehen auf der [Projektseite](https://zappelmann-sketch.github.io/nikolaus-marathon/projekt.html#ostereier). Wer gar nicht suchen mag: Die Browser-Konsole versteht `nikolaus.hilfe()`.

## Lokal starten

Das Spiel besteht aus ES-Modulen und braucht deshalb einen Webserver (ein Doppelklick auf `index.html` genügt nicht).

```
web-starten.bat            Windows: startet den Server und öffnet das Spiel
node tools/server.mjs      alle Systeme; zeigt auch die Adresse fürs Handy im selben WLAN
```

Nützliche Zusätze in der Adresse: `?runde=6` (direkt in eine Runde), `&auto` (Autopilot), `&q=low|mid|high` (Grafikstufe), `&stumm`, `&offline`.

## Aufbau

```
docs/                 das Spiel, so wie es GitHub Pages ausliefert (kein Build-Schritt)
  index.html          Spiel            projekt.html   Projektseite zur Abgabe
  js/core/            Engine, Baukasten für Modelle, Eingabe, Oberfläche, Partikel, Ton
  js/world/           Köln, die vier Märkte, Schlitten, Figuren, Kran, Requisiten
  js/game/            Spielablauf, Menü, Bots, Easter Eggs, die zehn Runden
  js/net/             Mehrspieler und Bestenliste
  nachweis/           KI-Nachweis (erster Prompt, Zahlen der Sitzung)
tools/                Prüfwerkzeug (kopfloser Browser), Netz-Tests, Protokoll-Erzeuger, Webserver
konzept/handbuch.md   das Handbuch, nach dem Leitung und Agenten gebaut haben
abgabe/02-minigame/   Unterlagen für den Abgabe-Post
```

Alle Modelle entstehen im Code, alle Klänge werden synthetisiert. Es gibt keine Bild- und keine Tondateien, nur three.js und zwei Schriften.

## So ist es entstanden

Das Spiel wurde mit Claude Code gebaut. Der Nutzer hat mit wenigen gesprochenen Prompts die Richtung vorgegeben; Claude Fable 5.2 hat als Leitung das Grundgerüst und ein Handbuch geschrieben und vier parallel arbeitende Agenten (Claude Opus 5.5) für Stadt, Schlitten, Flugrunden und Mehrspieler eingesetzt. Nach dem ersten Probespielen kam eine Wunschliste des Nutzers; die haben sieben weitere Agenten abgearbeitet: Dom, Stadt, Gespann, Flugrunden, Netz, Bedienung und der Sternmarkt am Dom. Jede Runde hat einen Autopiloten, mit dem ein kopfloser Browser das Spiel im Quer- und im Hochformat prüft.

- [Der erste Prompt im Wortlaut](abgabe/02-minigame/prompts.md)
- [Verbrauch und rechnerische Kosten](abgabe/02-minigame/kosten.md)
- [KI-Nachweis](https://zappelmann-sketch.github.io/nikolaus-marathon/nachweis/protokoll.html) mit dem ersten Prompt, den Zahlen der Sitzung und den Agenten (Quelle: `docs/nachweis/protokoll.html`, erzeugt mit `node tools/protokoll.mjs`)

## Abgabe

Alles für den Abgabe-Post steht in [abgabe/02-minigame](abgabe/02-minigame/README.md): Ergebnis, KI-Nachweis, Werkzeuge, Vorgehen und der Text für Discord.

## Lizenzen

- three.js: MIT-Lizenz (`docs/vendor/THREE-LICENSE.txt`)
- Schriften Fredoka und Inter: SIL Open Font License 1.1 (`docs/fonts/Fredoka-OFL.txt`, `docs/fonts/Inter-OFL.txt`)
- Die Fotos von den Weihnachtsmärkten dienten nur als Inspiration und sind nicht Teil des Repos.
