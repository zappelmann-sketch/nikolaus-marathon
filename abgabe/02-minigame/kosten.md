# Verbrauch und rechnerische Kosten

Automatisch aus den Sitzungsprotokollen von Claude Code erzeugt (`node tools/protokoll.mjs`).

Zeitraum: 06.12.2026, 21:25 bis 07.12.2026, 11:45 Uhr

| Wer | Modell | Anfragen | Eingabe | Cache geschrieben | Cache gelesen | Ausgabe | Kosten |
|---|---|---:|---:|---:|---:|---:|---:|
| Leitung | Claude Fable 5.2 | 519 | 1.090 | 2.686.050 | 114.128.237 | 1.154.009 | 111,97 $ |
| Leitung | <synthetic> | 1 | 0 | 0 | 0 | 0 | – |
| Agent „welt“ | Claude Opus 5.5 | 134 | 276 | 1.318.228 | 22.424.863 | 400.928 | 19,10 $ |
| Agent „welt“ | <synthetic> | 1 | 0 | 0 | 0 | 0 | – |
| Agent „fahrzeug“ | Claude Opus 5.5 | 169 | 342 | 1.575.054 | 28.740.009 | 436.219 | 22,35 $ |
| Agent „fahrzeug“ | <synthetic> | 1 | 0 | 0 | 0 | 0 | – |
| Agent „flug“ | Claude Opus 5.5 | 157 | 316 | 1.264.501 | 29.533.041 | 370.556 | 19,64 $ |
| Agent „netz“ | Claude Opus 5.5 | 102 | 208 | 939.855 | 16.089.197 | 257.790 | 13,07 $ |
| Agent „netz“ | <synthetic> | 1 | 0 | 0 | 0 | 0 | – |
| Agent „dom“ | Claude Opus 5.5 | 151 | 308 | 1.280.337 | 30.175.017 | 327.844 | 18,99 $ |
| Agent „stadt“ | Claude Opus 5.5 | 204 | 422 | 834.238 | 39.847.132 | 180.072 | 15,74 $ |
| Agent „gespann“ | Claude Opus 5.5 | 92 | 184 | 434.204 | 19.997.107 | 159.469 | 9,36 $ |
| Agent „flug2“ | Claude Opus 5.5 | 108 | 222 | 337.724 | 27.275.787 | 115.491 | 9,45 $ |
| Agent „netz2“ | Claude Opus 5.5 | 96 | 202 | 275.352 | 19.394.768 | 106.519 | 7,39 $ |
| Agent „bedienung“ | Claude Opus 5.5 | 74 | 152 | 311.907 | 16.619.284 | 101.696 | 6,92 $ |
| Agent „markt“ | Claude Opus 5.5 | 45 | 92 | 214.496 | 6.353.941 | 96.226 | 4,27 $ |
| **Summe** | | **1.855** | **3.814** | **11.471.946** | **370.578.383** | **3.706.819** | **258,26 $** (ohne Modelle ohne Preisangabe) |

Alle Zahlen sind Token. „Kosten“ ist der Listenpreis der Anthropic-API für genau diesen Verbrauch – gearbeitet wurde in Claude Code,
abgerechnet wird dort über das Abo des Nutzers, nicht nach dieser Tabelle. Der Betrag zeigt, was dieselbe Arbeit über die API gekostet hätte.

Preise je Million Token (US-Dollar, Stand der mit Claude Code gelieferten Preisliste vom 03.11.2026):

| Modell | Eingabe | Ausgabe | Cache lesen | Cache schreiben (5 min) | Cache schreiben (1 h) |
|---|---:|---:|---:|---:|---:|
| Claude Fable 5.2 | 8 | 40 | 0.2 | 10 | 16 |
| Claude Opus 5.5 | 4 | 20 | 0.2 | 5 | 8 |
| Claude Sonnet 5.5 | 2 | 10 | 0.1 | 2.5 | 4 |
