// Lädt die Welt-Module. Für jedes Modul gilt: Gibt es die echte Datei und exportiert sie das Nötige, wird sie benutzt,
// sonst springt der Platzhalter aus greybox.js ein. So bleibt das Spiel während des Baus immer lauffähig.
import * as grey from './greybox.js';
import { createSky } from './sky.js';

async function pick(path, names) {
  try {
    const mod = await import(path);
    for (const n of names) if (!(n in mod)) throw new Error('Export fehlt: ' + n);
    return mod;
  } catch (e) {
    console.info('[Welt] Platzhalter für', path, '–', e.message);
    return null;
  }
}

export async function loadModules() {
  const [city, sleigh, people, crane, propsMod, market] = await Promise.all([
    pick('./city.js', ['createCity']),
    pick('./sleigh.js', ['createSleigh']),
    pick('./people.js', ['Crowd']),
    pick('./crane.js', ['createCrane']),
    pick('./props.js', ['props']),
    pick('./market.js', ['buildMarket']),
  ]);
  return {
    createCity: (city || grey).createCity,
    createSleigh: (sleigh || grey).createSleigh,
    Crowd: (people || grey).Crowd,
    createCrane: (crane || grey).createCrane,
    props: { ...grey.props, ...(propsMod ? propsMod.props : {}) },
    buildMarket: (market || grey).buildMarket,
    real: { city: !!city, sleigh: !!sleigh, people: !!people, crane: !!crane, props: !!propsMod, market: !!market },
  };
}

/**
 * Baut die dauerhafte Welt: Himmel, Stadt, Helden-Schlitten. Ergebnis landet in ctx.world:
 *   world.sky, world.city, world.sleigh            dauerhaft in der Szene
 *   world.createSleigh(opts), world.Crowd, world.createCrane(opts), world.props.*, world.buildMarket(id, ctx, opts)
 */
export async function loadWorld(ctx) {
  const mods = await loadModules();
  const world = { ...mods };
  world.sky = createSky(ctx);
  ctx.scene.add(world.sky.group);
  world.city = mods.createCity(ctx);
  ctx.scene.add(world.city.group);
  world.sleigh = mods.createSleigh({ hero: true });
  ctx.scene.add(world.sleigh.group);
  return world;
}
