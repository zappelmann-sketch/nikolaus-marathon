// Markt am Dom: der Sternmarkt. Großer Baum in der Mitte, acht Budenreihen strahlenförmig, dazwischen acht Gassen,
// darüber das Lichterzelt aus Tausenden Lichtpunkten von der Baumspitze zu Masten am Außenring. Am Platzrand weitere
// Budenreihen, die Bühne mit hellem Dach, das beleuchtete Eingangstor und ein Herz aus Lichtern (wie auf dem Luftbild).
// Frei bleiben: die Gassen (12 m breit, bis 9 m Höhe), der Ring um den Baum, der Außenring (Rundflug der Runde 3, Radius 60–72 m)
// und die Ein- und Ausflugschneisen der Runde 3 (Süden 90°, Südosten 45°/52°).
import * as THREE from 'three';
import { lightPoints } from '../core/build.js';
import { MAP, starPoint, spokeAngle, alleyAngle } from './map.js';
import { UNIT } from './city_kit.js';
import { MarketKit, C, toW, scatter } from './market_kit.js';

const D2R = Math.PI / 180;
const NAMES = ['Glühwein-Kontor', 'Zuckerbäckerei Flöckchen', 'Reibekuchen-Rudi', 'Mandel-Manufaktur', 'Kerzenzieherei', 'Lebkuchenherz & Co',
  'Bratwurst-Bahnhof', 'Spekulatius-Eck', 'Holzspielzeug Kunterbunt', 'Kugel-Kontor', 'Maronen Marie', 'Punsch-Paradies', 'Flammkuchen-Ofen',
  'Waffel-Welt', 'Wollsocken-Werkstatt', 'Schmalzkuchen-Stube', 'Krippen-Kabinett', 'Honig-Hütte', 'Glöckchen-Laden', 'Pfeffernuss-Palast',
  'Stern-Schmiede', 'Kakao-Kutsche', 'Nussknacker-Nest', 'Printen-Probierstube', 'Laternen-Laden', 'Schneekugel-Shop', 'Zimtstern-Zentrale', 'Käsefondue-Kate'];

// Dächer wie auf dem Luftbild: kräftiges Rot, das aus der Luft leuchtet, an den Traufen Lichterketten in Warmweiß und Rot
const ROOF = { roof: 0xe82a1c, roofTop: 0xf23c2a, roofEmit: 0.95, roofLine: [0xfff0d8, 0xff4634], roofLineSize: 0.42 };
// Jede zweite Bude etwas dunkler: Aus der Luft liest man so einzelne Dächer statt eines langen roten Balkens.
const ROOF2 = { ...ROOF, roof: 0xcf2218, roofTop: 0xdb3022, roofEmit: 0.8 };

export function buildDomMarket(ctx, opts) {
  const k = new MarketKit('dom', ctx, opts);
  const m = k.m, S = m.star, b = k.b, rng = k.rng;
  const cx = m.x, cz = m.z;
  const P = (aDeg, r, y = 0) => starPoint(aDeg, r, y);
  /** Drehung für ein Teil am Winkel aDeg, dessen Vorderseite (lokal +z) zur Platzmitte zeigt */
  const faceIn = (aDeg) => Math.atan2(-Math.cos(aDeg * D2R), -Math.sin(aDeg * D2R));
  // Zwei Abstimmungen der Lichter. FAR (opts.far, Startszene): Der Markt wird aus 100 bis 350 m gesehen und soll kräftig leuchten.
  // Sonst (Runden): Die Kamera fliegt mitten durch den Markt – dieselben Werte würden dort das Bild überstrahlen.
  const FAR = !!(opts && opts.far);
  const roofA = FAR ? ROOF : { ...ROOF, roofEmit: 0.4, roofLineSize: 0.34 };
  const roofB = FAR ? ROOF2 : { ...ROOF2, roofEmit: 0.32, roofLineSize: 0.34 };

  // Boden: festgetretenes, dunkles Pflaster mit leicht warmem Schein – die Lichter zeichnen den Platz, nicht der Schnee
  b.cyl(m.clear, m.clear, 0.16, 48, 0x574c4e, { at: [cx, 0, cz], emit: 0.24 });
  // dunklerer Ring um den Baum und hellere Gassenbänder (von oben ein Stern)
  b.cyl(S.r0 - 0.5, S.r0 - 0.5, 0.19, 40, 0x4a4044, { at: [cx, 0, cz], emit: 0.22 });
  for (let i = 0; i < S.spokes; i++) {
    const a = alleyAngle(i) * D2R;
    const [x, , z] = P(alleyAngle(i), (S.r0 + S.outerR) / 2);
    b.box(S.r1 - S.r0 + 4, 0.03, S.alleyW - 1, 0x62575a, { at: [x - Math.cos(a) * 3.5, 0.16, z - Math.sin(a) * 3.5], rot: [0, -a, 0], emit: 0.22 });
    // Lichtflecken in der Gasse: Widerschein der Buden auf dem Pflaster
    for (const r of [31, 43, 55]) { const [px, , pz] = P(alleyAngle(i), r); k.pool(px, pz, 6.5, C.warm, FAR ? 0.42 : 0.24); }
  }

  // ── Baum ──
  const H = S.treeH;
  const R = (y) => 9.4 * (1 - y / (H + 0.5));
  b.box(1.6, 2.2, 1.6, C.woodDark, { at: [cx, 0, cz] });
  b.cyl(10.5, 10.8, 0.9, 24, 0x4a3a2e, { at: [cx, 0, cz], emit: 0.12 });
  b.cyl(10.2, 10.2, 0.1, 24, C.snow, { at: [cx, 0.9, cz], emit: 0.2 });
  const tiers = 10;
  b.withEmit(0.1, () => {
    for (let i = 0; i < tiers; i++) {
      const y0 = 1.6 + i * ((H - 4.5) / tiers), hgt = 6.2 - i * 0.28;
      const r = R(y0) + 0.8;
      b.geo(UNIT.spike8, [0x14382a, 0x2c5a48], { at: [cx, y0, cz], rot: [0, i * 0.37, 0], scale: [r, hgt, r] });
      b.geo(UNIT.spike8, [0x184432, 0x9fb4c0], { at: [cx, y0 + hgt * 0.35, cz], rot: [0, i * 0.37 + 0.39, 0], scale: [r * 0.78, hgt * 0.8, r * 0.78] });
    }
  });
  // Stern auf der Spitze (zwei gekreuzte Sterne, golden leuchtend)
  const star = [];
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.9 : 2.1; star.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const starY = H + 1.7;
  b.extrude(star, 0.45, 0xffd36a, { at: [cx, starY, cz], glow: 1.7 });
  b.extrude(star, 0.45, 0xffd36a, { at: [cx, starY, cz], rot: [0, Math.PI / 2, 0], glow: 1.7 });
  k.light(cx, starY, cz, 0xffe7a0, 5, 0.08);
  // Lichter am Baum: dicht und golden wie auf dem Luftbild, dazwischen ein paar rote
  const NT = 1750;
  for (let i = 0; i < NT; i++) {
    const u = (i + 0.5) / NT;
    const y = 1.8 + (H - 2.6) * (1 - Math.sqrt(1 - u * 0.985));
    const a = i * 2.39996, r = R(y) + 0.35 + Math.sin(i * 7.31) * 0.25;
    const c = i % 11 === 0 ? 0xff5a40 : i % 3 === 0 ? 0xffc040 : 0xffe2a0;
    k.light(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, c, FAR ? 0.55 : 0.46, 0.45);
  }
  k.pool(cx, cz, 17, C.warm, 0.6);
  // goldener Widerschein des Lichterzelts auf dem ganzen Platz
  k.pool(cx, cz, 62, 0xffb060, FAR ? 0.26 : 0.06);

  // ── Budenreihen (Doppelbuden Rücken an Rücken, Theken zu beiden Gassen) ──
  const stalls = [];
  let ni = 0;
  for (let s = 0; s < S.spokes; s++) {
    const aDeg = spokeAngle(s), yaw = -aDeg * D2R;
    const n = 7, uw = 4.0, gap = 0.3;
    for (let j = 0; j < n; j++) {
      const r = S.r0 + 0.2 + uw / 2 + j * (uw + gap);
      const [x, , z] = P(aDeg, r);
      k.stall(x, z, yaw, { w: uw, d: 2.6, double: true, ...(j % 2 ? roofB : roofA), name: NAMES[ni++ % NAMES.length], name2: NAMES[(ni * 7 + 3) % NAMES.length], signStyle: j % 2 });
      stalls.push({ x, z, yaw });
    }
    // Lichterkette entlang des Firsts: von oben die Strahlen des Sterns
    const a0 = P(aDeg, S.r0 + 0.2, 3.92), a1 = P(aDeg, S.r0 + 0.2 + n * (uw + gap) - gap, 3.92);
    k.chain(a0, a1, 52, 0, [0xffe4a8, 0xffd27a], 0.5);
    // Stehtisch und Feuertonne in den Zwickeln zwischen Bude und Gasse
    for (const side of [-1, 1]) {
      const pt = toW(cx, cz, yaw, 47, 0, side * 7.2);
      if ((s + (side > 0 ? 1 : 0)) % 2) k.barrel(pt[0], pt[2]); else k.table(pt[0], pt[2]);
      const pt2 = toW(cx, cz, yaw, 41, 0, side * 6.0);
      k.table(pt2[0], pt2[2]);
    }
  }

  // ── Budenreihen am Platzrand (außerhalb des Außenrings, mit Lücken für die Flugschneisen) ──
  const ER = 75.2, edgeStalls = [];
  const edgeRow = (aDeg, n) => {
    const uw = 4.0, gap = 0.35, step = (uw + gap) / ER;
    for (let j = 0; j < n; j++) {
      const a = aDeg + ((j - (n - 1) / 2) * step) / D2R;
      const [x, , z] = P(a, ER), yaw = faceIn(a);
      k.stall(x, z, yaw, { w: uw, d: 2.6, ...(j % 2 ? roofB : roofA), name: NAMES[ni++ % NAMES.length], signStyle: (j + 1) % 2 });
      edgeStalls.push({ x, z, yaw });
      const r0 = toW(x, z, yaw, -uw / 2 - 0.2, 3.92, 0), r1 = toW(x, z, yaw, uw / 2 + 0.2, 3.92, 0);
      k.chain(r0, r1, 10, 0, [0xffe4a8, 0xffd27a], 0.45);
    }
  };
  for (const a of [22.5, 67.5, 112.5, 202.5, 337.5]) edgeRow(a, 7);

  // ── Bühne mit hellem Dach (Südwesten, Blick zum Baum) ──
  {
    const aDeg = 157.5, [x, , z] = P(aDeg, 74), yaw = faceIn(aDeg);
    b.push(); b.move(x, 0, z); b.rotY(yaw);
    b.box(12, 1.2, 7, 0x3b2d25, { emit: 0.12 });
    b.box(12.1, 1.0, 0.1, 0x9a1f18, { at: [0, 0.1, 3.52], emit: 0.45 });
    b.box(12, 5.4, 0.35, 0x2a2230, { at: [0, 1.2, -3.3], emit: 0.1 });
    b.box(10.6, 3.8, 0.06, 0x3a4cff, { at: [0, 1.6, -3.1], glow: 0.7 });
    for (const sx of [-5.8, 5.8]) for (const sz of [-3.2, 3.2]) b.cyl(0.2, 0.2, 5.2, 8, 0xd8d2c8, { at: [sx, 1.2, sz], emit: 0.4 });
    b.geo(UNIT.roofX, [0xf2ece2, 0xffffff], { at: [0, 6.4, 0], scale: [13.6, 1.7, 8.6], emit: 0.9 });
    b.geo(UNIT.gableXp, 0xe8e2d8, { at: [0, 6.4, 0], scale: [13.2, 1.7, 8.2], emit: 0.7 });
    b.geo(UNIT.gableXm, 0xe8e2d8, { at: [0, 6.4, 0], scale: [13.2, 1.7, 8.2], emit: 0.7 });
    b.box(12, 0.5, 0.5, 0x22252c, { at: [0, 5.9, 3.6] }); // Traverse mit Scheinwerfern
    b.pop();
    const spotCols = [0xffe6b0, 0x7ab0ff, 0xff6a9a, 0xffe6b0, 0x9aff8a];
    for (let i = 0; i < 9; i++) {
      const p = toW(x, z, yaw, -5.2 + i * 1.3, 5.85, 3.95);
      k.light(p[0], p[1], p[2], spotCols[i % spotCols.length], 0.9, 0.1);
    }
    const eave = [0xfff0d8, 0xffd890];
    for (let i = 0; i < 30; i++) {
      const p = toW(x, z, yaw, -6.8 + (13.6 * i) / 29, 6.42, 4.32);
      k.light(p[0], p[1], p[2], eave[i % 2], 0.42, 0.15);
    }
    const st = toW(x, z, yaw, 0, 1.25, 0.5);
    k.pool(st[0], st[2], 6.5, 0xffd8a0, 0.7, 1.4);
    const fr = toW(x, z, yaw, 0, 0, 7.5);
    k.pool(fr[0], fr[2], 7, 0x8a8aff, 0.4, 1.3);
    k.sign('Sternbühne', toW(x, z, yaw, 0, 7.15, 4.4), yaw, 4.2, 0.62, 1);
  }

  // ── Eingangstor mit Lichterbogen (Gasse Südwesten, außerhalb des Außenrings) ──
  {
    const aDeg = 135, [x, , z] = P(aDeg, 74.5), yaw = faceIn(aDeg);
    const GX = 7.6, TOP = 9.7;
    b.push(); b.move(x, 0, z); b.rotY(yaw);
    for (const sx of [-GX, GX]) {
      b.box(1.5, 0.5, 1.5, C.stone, { at: [sx, 0, 0], emit: 0.2 });
      b.box(1.0, TOP - 0.5, 1.0, 0x6a2a22, { at: [sx, 0.5, 0], emit: 0.3 });
      b.geo(UNIT.hip, 0xffcf6a, { at: [sx, TOP + 1.1, 0], scale: [1.4, 1.3, 1.4], emit: 0.8 });
    }
    b.box(2 * GX + 1.4, 1.1, 0.8, 0x6a2a22, { at: [0, TOP, 0], emit: 0.3 });
    b.pop();
    const gold = [0xffe6b0, 0xffd27a, 0xffc860];
    // Lichterbogen über dem Querbalken, vorn und hinten
    for (const sz of [-0.46, 0.46]) {
      for (let i = 0; i < 44; i++) {
        const t = i / 43, lx = -GX + 2 * GX * t, ly = TOP + 1.2 + 2.0 * Math.sin(Math.PI * t);
        const p = toW(x, z, yaw, lx, ly, sz);
        k.light(p[0], p[1], p[2], gold[i % 3], 0.5, 0.2);
      }
      // Pfeiler: Lichter an den Kanten
      for (const sx of [-GX - 0.52, -GX + 0.52, GX - 0.52, GX + 0.52]) {
        for (let i = 0; i < 18; i++) { const p = toW(x, z, yaw, sx, 0.7 + i * 0.52, sz * 1.1); k.light(p[0], p[1], p[2], gold[(i + 1) % 3], 0.4, 0.2); }
      }
    }
    k.sign('Sternmarkt', toW(x, z, yaw, 0, TOP + 0.55, 0.42), yaw, 5.2, 0.8, 1);
    k.sign('Sternmarkt', toW(x, z, yaw, 0, TOP + 0.55, -0.42), yaw + Math.PI, 5.2, 0.8, 1);
    k.pool(x, z, 9, C.warm, 0.5, 1.4);
  }

  // ── Herz aus Lichtern (Westrand), zum Süden gedreht ──
  {
    const [hx, , hz] = P(180, 75.5), yawH = Math.atan2(cx - hx, cz + 300 - hz);
    b.box(0.2, 1.35, 0.2, C.iron, { at: [hx, 0, hz] });
    b.box(1.2, 0.2, 0.8, C.iron, { at: [hx, 0, hz] });
    const s = 0.19, y0 = 1.25 + 17 * s;
    for (const [n, k2, colA, colB] of [[96, 1, 0xff3446, 0xff6a7a], [74, 0.78, 0xff8aa0, 0xffd0d8]]) {
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        const hxl = 16 * Math.sin(t) ** 3 * s * k2;
        const hyl = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * s * k2 + (1 - k2) * 1.2;
        const p = toW(hx, hz, yawH, hxl, y0 + hyl, 0);
        k.light(p[0], p[1], p[2], i % 2 ? colA : colB, 0.5, 0.25);
      }
    }
    k.pool(hx, hz, 5, 0xff5a6a, 0.45);
  }

  // ── Masten am Außenring und das Lichterzelt ──
  const MR = 58, MH = 11.5, flank = Math.asin(9 / MR) / D2R;
  const mastAngles = [];
  for (let i = 0; i < 8; i++) {
    mastAngles.push(alleyAngle(i) - flank, alleyAngle(i) + flank, spokeAngle(i));
  }
  mastAngles.sort((p, q) => p - q);
  const poles = [];
  for (const aDeg of mastAngles) {
    const [x, , z] = P(aDeg, MR);
    b.box(0.6, 0.5, 0.6, C.iron, { at: [x, 0, z] });
    b.beam([x, 0.4, z], [x, MH, z], 0.3, 0x2b3a33, { emit: 0.15 });
    b.cyl(0.32, 0.22, 0.5, 6, 0xd9a441, { at: [x, MH, z], emit: 0.5 });
    // Laternenkopf auf halber Höhe zum Markt hin
    const [lx, , lz] = P(aDeg, MR - 0.7);
    b.box(0.36, 0.5, 0.36, C.warmWhite, { at: [lx, 4.3, lz], glow: 1.1 });
    k.light(lx, 4.55, lz, C.warmWhite, 1.0, 0.04);
    k.pool(lx, lz, 4.5, C.warm, 0.4);
    poles.push(new THREE.Vector3(x, MH + 0.5, z));
  }
  // Ketten: Reihenfolge rundherum (Strahl zum Mast, Saum zum nächsten Mast, dann die Stränge, die am Saum hängen),
  // damit das Zelt beim Einschalten umläuft. Von oben ergibt das einen dichten goldenen Stern wie auf dem Luftbild.
  const top = new THREE.Vector3(cx, H + 0.4, cz);
  const chains = [], tentPts = [], ranges = [];
  // fromTopFade: Stränge von der Spitze werden oben gedämpft – sonst addieren sich 120 Stränge an der Spitze zu einem weißen Fleck
  const addChain = (a, c, n, sag, col, size = 0.5, fromTopFade = false, gain = 1) => {
    const s0 = tentPts.length;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      if (fromTopFade && i < 2) continue;
      const intensity = (fromTopFade ? Math.min(1, 0.04 + (t / 0.38) ** 2) : 1) * gain;
      tentPts.push({ x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t - sag * 4 * t * (1 - t), z: a.z + (c.z - a.z) * t, color: col(i), size, twinkle: 0.18, intensity });
    }
    ranges.push([s0, tentPts.length]);
    chains.push({ a: a.clone(), b: c.clone() });
  };
  const warmCol = (i) => (i % 5 === 0 ? 0xffb848 : i % 2 ? 0xffd88c : 0xffe6b0);
  const fromTop = (p) => top.clone().add(new THREE.Vector3(p.x - cx, 0, p.z - cz).setLength(0.6));
  const SUB = 3, HEM_SAG = 0.7;
  const hem = new THREE.Vector3();
  for (let i = 0; i < poles.length; i++) {
    const p = poles[i], q = poles[(i + 1) % poles.length];
    let st = fromTop(p);
    addChain(st, p, Math.round(st.distanceTo(p) / 0.55), 1.5, warmCol, FAR ? 0.5 : 0.42, true);
    addChain(p, q, Math.round(p.distanceTo(q) / 0.6), HEM_SAG, (j) => (j % 2 ? 0xffe6b0 : 0xffc868), FAR ? 0.5 : 0.42);
    for (let u = 1; u <= SUB; u++) {
      const t = u / (SUB + 1);
      hem.set(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t - HEM_SAG * 4 * t * (1 - t), p.z + (q.z - p.z) * t);
      // Zwischenstränge hängen an einem Ring etwas unterhalb der Spitze, nur die 24 Hauptstränge laufen bis ganz oben
      st = fromTop(hem).lerp(hem, 0.2);
      // aus der Nähe nur ein zarter Schleier zwischen den Hauptsträngen, aus der Ferne ein dichter Stern
      addChain(st, hem, Math.round(st.distanceTo(hem) / 0.6), 1.4, warmCol, FAR ? 0.46 : 0.36, false, FAR ? 1 : 0.3);
    }
  }
  const tent = lightPoints(tentPts, {});
  tent.name = 'lichterzelt';
  k.group.add(tent);
  const col = tent.geometry.attributes.color;
  const base = col.array.slice();
  const chainK = new Float32Array(chains.length).fill(1);
  const applyChain = (i) => {
    const [s0, s1] = ranges[i], kk = chainK[i], arr = col.array;
    for (let j = s0 * 3; j < s1 * 3; j++) arr[j] = base[j] * kk;
  };
  const setChain = (i, v) => {
    if (i < 0 || i >= chains.length) return;
    chainK[i] = Math.max(0, Math.min(1.5, Number(v) || 0));
    applyChain(i);
    col.needsUpdate = true;
  };
  let lastK = -1;
  k.lightHooks.push((v) => {
    if (v === lastK) return;
    lastK = v;
    chainK.fill(v);
    for (let i = 0; i < chains.length; i++) applyChain(i);
    col.needsUpdate = true;
  });

  // ── Tannen am Rand: im Norden zur Domplatte hin und in den Lücken der Randreihen (nicht in den Flugschneisen) ──
  for (const sa of [247.5, 292.5]) {
    for (const off of [-12, 0, 12]) {
      const [x, , z] = P(sa + off, 73 + (off ? 0 : 1.5));
      k.fir(x, z, 0.9 + rng.next() * 0.35, off ? 0 : 10);
    }
  }
  for (const a of [0, 315, 187]) { const [x, , z] = P(a, 75.5); k.fir(x, z, 1.05, 14); }

  // ── Besucher: in den Gassen, im Ring um den Baum, vor den Randbuden und vor der Bühne; mindestens 1,5 m von den Buden ──
  const alleyDist = (x, z) => {
    let best = 1e9;
    for (let i = 0; i < 8; i++) {
      const a = alleyAngle(i) * D2R, ux = Math.cos(a), uz = Math.sin(a);
      const dx = x - cx, dz = z - cz, along = dx * ux + dz * uz;
      if (along < 0) continue;
      best = Math.min(best, Math.abs(-dx * uz + dz * ux));
    }
    return best;
  };
  const allStalls = stalls.concat(edgeStalls);
  const nearStall = (x, z) => {
    for (const st of allStalls) {
      const c = Math.cos(st.yaw), s = Math.sin(st.yaw), dx = x - st.x, dz = z - st.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) < 2.0 + 1.5 && Math.abs(lz) < 2.6 + 0.6 + 1.5) return true;
    }
    return false;
  };
  const EDGE_ARCS = [[12, 33], [57, 78], [102, 123], [148, 167], [192, 213], [327, 348]];
  // 84 Plätze: Die Runden zeigen alle (Budget des Markts samt Besuchern 45.000 Dreiecke), die Startseite die ersten 48
  const spots = scatter(rng, 84, () => {
    const u = rng.next();
    if (u < 0.28) { // vor den Randbuden und vor der Bühne
      const [a0, a1] = EDGE_ARCS[Math.floor(rng.next() * EDGE_ARCS.length)];
      const a = (a0 + rng.next() * (a1 - a0)) * D2R, r = 66.5 + rng.next() * 3.5;
      return [cx + Math.cos(a) * r, cz + Math.sin(a) * r, 1];
    }
    const ring = u < 0.5;
    const a = rng.next() * Math.PI * 2, r = ring ? 12.5 + rng.next() * 11 : S.r0 + rng.next() * (S.outerR - S.r0 - 4);
    return [cx + Math.cos(a) * r, cz + Math.sin(a) * r, 0];
  }, (x, z) => {
    const r = Math.hypot(x - cx, z - cz);
    if (r < 12) return false;
    if (r > 24 && r < 64 && alleyDist(x, z) > 5.5) return false;
    return !nearStall(x, z);
  }, 1.2).map(([x, z, edge]) => {
    // Blick zum Baum; am Rand zu den Buden hinter sich (also nach außen)
    const toTree = Math.atan2(cx - x, cz - z) + (edge ? Math.PI : 0);
    return [x, z, toTree + (rng.next() - 0.5) * 2.2];
  });

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const anchors = {
    tree: V(cx, 0, cz), treeTop: V(cx, H, cz), stalls,
    // vom Südrand: Baum und Zelt im Quer- und Hochformat ganz im Bild, der Dom dahinter
    camTree: V(cx, 58, cz + 268), camTreeTarget: V(cx, 17, cz),
    poles, chains,
  };
  return k.finish({ anchors, crowdSpots: spots, extra: { setChain } });
}
