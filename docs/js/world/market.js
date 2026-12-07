// Die vier Weihnachtsmärkte. Jede Runde baut sich ihren Markt neu (useMarket) und räumt ihn am Ende wieder ab.
//
//   const market = buildMarket(id, ctx, { crowd, lights })
//     id       'mediapark' | 'dom' | 'altstadt' | 'hafen'
//     crowd    false = keine Besucher, Zahl = höchstens so viele, sonst die vorgesehene Menge
//     lights   Anfangshelligkeit 0..1 (Standard 1)
//     far      nur dom: Lichter für den Blick aus der Ferne abstimmen (Startszene); ohne far für den Flug mitten durch den Markt
//   market.group, market.id, market.center (Vector3), market.anchors (Weltkoordinaten), market.crowd (Crowd oder null)
//   market.setLights(k)       stufenlos 0..1: Buden, Ketten, Laternen, Lichtflecken, Schilder (ohne Neuaufbau)
//   market.update(dt, time), market.dispose()
//   nur dom:  market.setChain(i, k) schaltet eine Kette des Lichterzelts (anchors.chains[i])
//
// Anker je Markt:
//   mediapark  hook, ground, launchDir, crane {x, z, yaw}, camWide, camLow
//   dom        tree, treeTop, stalls [{x, z, yaw}], camTree, camTreeTarget, poles [Vector3], chains [{a, b}]
//   altstadt   viewPos, viewTarget, spots [{pos, kind}], hover, snowHeap
//   hafen      stage (Mitte der Bühnenoberfläche), stageYaw, stageSize {w, d, clear}, viewPos, viewTarget, hover
import { buildDomMarket } from './market_dom.js';
import { buildMediaparkMarket } from './market_mediapark.js';
import { buildAltstadtMarket } from './market_altstadt.js';
import { buildHafenMarket } from './market_hafen.js';

const BUILDERS = { dom: buildDomMarket, mediapark: buildMediaparkMarket, altstadt: buildAltstadtMarket, hafen: buildHafenMarket };

export function buildMarket(id, ctx, opts = {}) {
  const fn = BUILDERS[id];
  if (!fn) throw new Error('Unbekannter Markt: ' + id);
  return fn(ctx, opts || {});
}
