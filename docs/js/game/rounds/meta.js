// Stammdaten der zehn Runden: Titel, Ansage, Hinweis, Zeitlimit. Die Rundenklassen holen sich ihre Daten von hier.
// kind: 'markt' (feste Szene an einem Markt) oder 'flug' (Flug zwischen zwei Märkten).
// hint: Hinweis für den Finger (Handy), hintPc: Hinweis für Tastatur und Maus (PC). Welcher gilt, sagt hintFor().
export const META = [
  null,
  { nr: 1, id: 'r01', file: 'r01_kran.js', kind: 'markt', market: 'mediapark', title: 'Abflug am Kran', command: 'SCHAUKELN!',
    hint: 'Halten, wenn der Schlitten nach vorn schwingt', hintPc: 'Maustaste oder Leertaste halten, wenn der Schlitten nach vorn schwingt',
    story: 'Alle einsteigen! Der Kran macht den Rest. Fast.', maxTime: 12, gesture: 'hold' },
  { nr: 2, id: 'r02', file: 'r02_wettflug.js', kind: 'flug', market: 'dom', title: 'Wettflug zum Dom', command: 'DURCH DIE RINGE!',
    hint: 'Finger ziehen = lenken', hintPc: 'W A S D = lenken · Leertaste = Booster',
    story: 'Die anderen Nikoläuse drängeln schon. Zeig ihnen die Domspitzen von innen.', maxTime: 24, gesture: 'drag' },
  { nr: 3, id: 'r03', file: 'r03_gassenflug.js', kind: 'flug', market: 'dom', title: 'Gassenflug im Sternmarkt', command: 'FANGEN!',
    hint: 'Wischen = Spur wechseln', hintPc: 'A / D = Spur wechseln',
    story: 'Tiefflug durch die Budengassen. Die Gäste kennen das schon.', maxTime: 25, gesture: 'swipe' },
  { nr: 4, id: 'r04', file: 'r04_lichterzelt.js', kind: 'markt', market: 'dom', title: 'Stromausfall am großen Baum', command: 'VERBINDEN!',
    hint: 'Sterne der Reihe nach mit dem Finger verbinden', hintPc: 'Mit gedrückter Maustaste von Stern zu Stern fahren oder Stern für Stern anklicken',
    story: 'Am großen Baum ist die Sicherung raus. Du bist jetzt die Lichterkette.', maxTime: 12, gesture: 'trace' },
  { nr: 5, id: 'r05', file: 'r05_bruecken.js', kind: 'flug', market: 'altstadt', title: 'Brücken-Hüpfen', command: 'DRUNTER! DRÜBER!',
    hint: 'Finger hoch- und runterziehen = Höhe', hintPc: 'W = steigen · S = sinken',
    story: 'Brücken von unten, Schiffe von oben. Bitte nicht verwechseln.', maxTime: 26, gesture: 'drag' },
  { nr: 6, id: 'r06', file: 'r06_schneeball.js', kind: 'markt', market: 'altstadt', title: 'Schneeballschlacht mit Hans Muff', command: 'FEUER FREI!',
    hint: 'Hans Muff antippen, Gäste verschonen', hintPc: 'Mit der Maus zielen · Linksklick = Schneeball',
    story: 'Hans Muff klaut Geschenke aus den Buden. Schneeball marsch!', maxTime: 15, gesture: 'tap' },
  { nr: 7, id: 'r07', file: 'r07_balance.js', kind: 'markt', market: 'altstadt', title: 'Rhein-Böe', command: 'BALANCE!',
    hint: 'Finger nach links und rechts = Gegengewicht', hintPc: 'A / D = Gegengewicht',
    story: 'Böe von links! Hier fällt niemand raus. Hoffentlich.', maxTime: 14, gesture: 'drag' },
  { nr: 8, id: 'r08', file: 'r08_bescherung.js', kind: 'flug', market: 'hafen', title: 'Bescherung im Vorbeiflug', command: 'ABWURF!',
    hint: 'Tippen, wenn die Zielmarke auf dem goldenen Ring liegt', hintPc: 'Linksklick oder Leertaste = Geschenk abwerfen',
    story: 'Die Stiefel stehen heute auf dem Dach. Zielwasser getrunken?', maxTime: 24, gesture: 'tap' },
  { nr: 9, id: 'r09', file: 'r09_glockenspiel.js', kind: 'markt', market: 'hafen', title: 'Rentier-Glockenspiel', command: 'NACHKLINGELN!',
    hint: 'Glöckchen in derselben Reihenfolge antippen', hintPc: 'Glöckchen anklicken oder Tasten 1 bis 4',
    story: 'Die Rentiere proben fürs Hafenkonzert. Hör gut zu.', maxTime: 30, gesture: 'tap' },
  { nr: 10, id: 'r10', file: 'r10_zielsprint.js', kind: 'flug', market: 'mediapark', title: 'Zielsprint zum Kran', command: 'GALOPP!',
    hint: 'Tippen, tippen, tippen!', hintPc: 'Abwechselnd A und D hämmern oder klicken · Leertaste = Booster',
    story: 'Letzte Meile: durchs Hahnentor und zurück an den Haken.', maxTime: 24, gesture: 'mash' },
];

export const ROUND_COUNT = 10;

/** Hinweis einer Runde für das Gerät ('pc' oder 'touch'). */
export const hintFor = (meta, device) => (device === 'pc' && meta.hintPc ? meta.hintPc : meta.hint);
