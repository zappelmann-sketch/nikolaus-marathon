// Die Karte: EINE Quelle der Wahrheit für alle Orte, Maße und Flugrouten.
// Stadtbau, Märkte und Flugrunden lesen dieselben Zahlen, deshalb passt am Ende alles zusammen.
//
// Koordinaten: x = Osten, z = Süden, y = oben. Einheit Meter. Der Dom steht im Ursprung, der Boden liegt auf y = 0.
// Die Stadt ist eine Karikatur von Köln: Bauwerke haben ungefähr echte Größe, die Wege dazwischen sind gestaucht.
import * as THREE from 'three';

export const MAP = {
  bounds: { x0: -1350, x1: 1050, z0: -850, z1: 1400 },
  waterY: -1.5,

  // Rhein: Mittellinie [x, z] von Nord nach Süd, Breite 250 → Ufer bei Mitte ± 125
  rhein: {
    width: 250,
    center: [[432, -1100], [426, -600], [420, -110], [422, 150], [420, 480], [418, 760], [410, 1000], [396, 1250], [380, 1500]],
  },

  // Kölner Dom: Längsachse entlang x, die beiden Westtürme stehen bei x = towerX, Chor im Osten
  dom: {
    x: 0, z: 0,
    towerX: -62, towerZ: 22, towerW: 28, // Turmmitten bei (towerX, ±towerZ), Schaft 28 × 28
    octY: 78, spireBaseY: 97, spireTopY: 157, spireBaseR: 11,
    naveX0: -48, naveX1: 52, naveHalfW: 15, eavesY: 44, ridgeY: 61,
    aisleHalfW: 24, aisleY: 20,
    transeptX: 12, transeptHalfLen: 38, transeptHalfW: 14,
    flecheX: 12, flecheY: 100, choirX: 74,
    // Durchflug zwischen den Turmhelmen, Flugrichtung +x. Auf Höhe y ist die Lücke etwa clearW breit.
    gate: { x: -62, y: 122, z: 0, clearW: 30, clearH: 30 },
  },

  bridges: {
    // Bögen-Eisenbahnbrücke mit drei Feldern. Durchflug UNTER dem Deck zwischen den Pfeilern (Feldmitten x = 336, 420, 504).
    hohenzollern: { z: -110, x0: 295, x1: 545, w: 34, deckBottom: 20, deckTop: 24, archH: 30, piers: [295, 378, 462, 545] },
    // Schlichte Balkenbrücke, zwei Strompfeiler
    deutzer: { z: 480, x0: 295, x1: 545, w: 26, deckBottom: 20, deckTop: 23, piers: [372, 468] },
    // Schrägseilbrücke mit A-förmigem Pylon
    severins: { z: 900, x0: 290, x1: 540, w: 26, deckBottom: 24, deckTop: 27, pylon: { x: 462, h: 96 } },
  },

  landmarks: {
    hbf: { x: 40, z: -175, w: 150, d: 76, h: 28 }, // Bahnhofshalle, Gleise führen nach Osten zur Hohenzollernbrücke
    grossStMartin: { x: 225, z: 305, h: 75 },
    rathaus: { x: 95, z: 300, h: 61 },
    koelnturm: { x: -735, z: -540, h: 148, mast: 165 },
    colonius: { x: -1150, z: -420, h: 266 },
    triangle: { x: 640, z: -40, h: 103 },
    lanxess: { x: 830, z: 400, r: 70, archH: 76 },
    messeturm: { x: 700, z: -420, h: 80 },
    schokomuseum: { x: 322, z: 730 }, // auf der Landzunge im Fluss
    kranhaus: [{ x: 300, z: 1040 }, { x: 300, z: 1130 }, { x: 300, z: 1220 }], // Kern bei x, Ausleger nach +x über den Rhein, Dach auf y = 60
    hahnentor: { x: -820, z: 300, openW: 18, openH: 20, h: 42 }, // Stadttor, Durchflug entlang x
    stAposteln: { x: -480, z: 330, h: 66 },
  },

  // Die vier Märkte. x/z = Mittelpunkt des Platzes, clear = Radius ohne Füllhäuser.
  markets: {
    mediapark: {
      name: 'MediaPark', x: -620, z: -430, clear: 95,
      crane: { x: -606, z: -452, yaw: 0 }, // Kranwagen; der Haken hängt über hook
      hook: { x: -606, z: -430, y: 34 }, // Hakenposition in Ruhe (y = Hakenhöhe über Boden, wenn der Schlitten hochgezogen ist)
      launchDir: [0.94, 0, 0.34], // Abflugrichtung (Richtung Dom), normiert
      lake: { x: -676, z: -486, r: 46 },
      schaenke: { x: -640, z: -390 },
    },
    dom: {
      name: 'Dom', x: 0, z: 120, clear: 78,
      // Sternmarkt wie auf dem Luftbild: großer Baum in der Mitte, Budenreihen strahlenförmig, dazwischen Gassen.
      star: { spokes: 8, spokeOffsetDeg: 22.5, ringR: 19, r0: 25, r1: 55, alleyW: 12, treeH: 27, outerR: 66 },
    },
    altstadt: { name: 'Altstadt', x: 150, z: 410, clear: 62 },
    hafen: { name: 'Hafen', x: 262, z: 770, clear: 48 },
  },

  // Schneisen ohne Füllhäuser: [[x,z],...] mit halber Breite. Hier fliegt der Schlitten tief.
  clear: [
    { pts: [[-520, 400], [-720, 322], [-820, 300], [-905, 284], [-990, 200]], half: 30 }, // durchs Hahnentor
  ],

  // Flugrouten als Wegpunkte [x, y, z]. Die Flug-Engine legt eine weiche Kurve hindurch.
  routes: {
    // Runde 2: MediaPark → zwischen den Domspitzen hindurch → Markt am Dom
    r02: [[-600, 40, -432], [-520, 64, -415], [-420, 84, -360], [-320, 98, -250], [-250, 108, -120], [-185, 118, -30],
      [-120, 122, 0], [-62, 122, 0], [-10, 120, 4], [42, 102, 48], [36, 72, 112], [12, 50, 168]],
    // Runde 5: Markt am Dom → über die Gleise → den Rhein hinab unter den Brücken → Altstadt
    r05: [[12, 50, 168], [120, 60, 110], [222, 62, -12], [302, 50, -196], [382, 36, -262], [424, 32, -200], [424, 32, -110],
      [423, 32, 20], [422, 32, 160], [422, 32, 330], [420, 32, 480], [402, 32, 584], [332, 38, 640], [232, 46, 602], [168, 44, 486], [150, 40, 422]],
    // Runde 8: Altstadt → über die Dächer der Südstadt → Kranhäuser → Hafen
    r08: [[150, 46, 422], [90, 58, 520], [20, 60, 640], [-10, 60, 780], [30, 60, 920], [120, 62, 1060], [220, 68, 1180],
      [300, 76, 1252], [324, 76, 1180], [324, 74, 1090], [318, 62, 960], [300, 50, 860], [264, 40, 776]],
    // Runde 10: Hafen → durchs Hahnentor → zurück zum Kran am MediaPark
    r10: [[264, 40, 776], [150, 58, 700], [-80, 66, 600], [-330, 60, 480], [-560, 38, 384], [-720, 16, 322], [-820, 11, 300],
      [-905, 18, 284], [-988, 44, 200], [-1002, 70, 20], [-932, 78, -200], [-802, 66, -360], [-690, 50, -420], [-622, 36, -434]],
  },
};

const D2R = Math.PI / 180;

/** Punkt im Sternmarkt am Dom: Winkel in Grad (0 = Osten, 90 = Süden, 270 = Norden zum Dom), Radius r, Höhe y → [x, y, z] */
export function starPoint(angleDeg, r, y = 0) {
  const m = MAP.markets.dom;
  return [m.x + Math.cos(angleDeg * D2R) * r, y, m.z + Math.sin(angleDeg * D2R) * r];
}
/** Winkel der Gasse k (0..7): Gassen liegen bei Vielfachen von 45 Grad, die Budenreihen dazwischen. */
export const alleyAngle = (k) => k * 45;
export const spokeAngle = (k) => k * 45 + MAP.markets.dom.star.spokeOffsetDeg;

/**
 * Vorschlag für die Tiefflug-Route der Runde 3 (Gassenflug): hinein durch eine Gasse, im Bogen um den Baum,
 * hinaus durch eine andere Gasse, außen wenden, wieder hinein. Ergebnis: Wegpunkte [x, y, z].
 */
export function starRoute(y = 4.5) {
  const s = MAP.markets.dom.star;
  const pts = [];
  const arc = (a0, a1, r, step = 22.5) => {
    const n = Math.max(1, Math.round(Math.abs(a1 - a0) / step));
    for (let i = 1; i <= n; i++) pts.push(starPoint(a0 + ((a1 - a0) * i) / n, r, y));
  };
  // Anflug von Süden
  pts.push(starPoint(90, 120, 34), starPoint(90, 92, 14), starPoint(90, s.outerR, y), starPoint(90, s.r0 + 8, y));
  arc(90, 225, s.ringR);                       // um den Baum (über Westen)
  pts.push(starPoint(225, s.r0 + 10, y), starPoint(225, s.r1 + 4, y));
  arc(225, 270, s.outerR, 15);                 // außen wenden
  pts.push(starPoint(270, s.r1 - 2, y), starPoint(270, s.r0 + 6, y));
  arc(270, 405, s.ringR);                      // um den Baum (über Osten)
  pts.push(starPoint(45, s.r0 + 10, y), starPoint(45, s.r1 + 4, y));
  arc(45, 0, s.outerR, 15);
  pts.push(starPoint(0, s.r1 - 2, y), starPoint(0, s.r0 + 6, y));
  arc(0, -135, s.ringR);                       // um den Baum (über Norden)
  pts.push(starPoint(-135, s.r0 + 10, y), starPoint(-135, s.r1 + 6, y), starPoint(-135, 84, 16), starPoint(-150, 110, 40));
  return pts;
}

/** Rhein-Mittellinie: x-Koordinate bei gegebenem z (linear zwischen den Stützpunkten). */
export function rheinX(z) {
  const c = MAP.rhein.center;
  if (z <= c[0][1]) return c[0][0];
  for (let i = 1; i < c.length; i++) {
    if (z <= c[i][1]) {
      const t = (z - c[i - 1][1]) / (c[i][1] - c[i - 1][1]);
      return c[i - 1][0] + (c[i][0] - c[i - 1][0]) * t;
    }
  }
  return c[c.length - 1][0];
}
/** Liegt der Punkt im Fluss? margin > 0 vergrößert den Fluss (Uferstreifen). */
export const inRhein = (x, z, margin = 0) => Math.abs(x - rheinX(z)) < MAP.rhein.width / 2 + margin;

/** Weiche Kurve durch Wegpunkte. */
export function routeCurve(points) {
  return new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal', 0.5);
}

export const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
