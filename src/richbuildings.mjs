// The detailed shapes of buildings and street things, ready for the drawing seam. Pure: the same item gives the same numbers.
//   buildRich(item, ctx) -> RichObject, or null (draw the plain parts) at level 'plain', or for a kind this file does not know.
import { Kit, rng } from './buildkit.mjs';
import { clampParams, ALIASES } from './kinds.mjs';
import { registerRich } from './richdraw.mjs';
import { registerSurface } from './surfaces.mjs';
import { flagSurface } from './flagsurface.mjs';
import { HOUSE_BUILDERS } from './build-houses.mjs';
import { TOWER_BUILDERS } from './build-towers.mjs';
import { STREET_BUILDERS } from './build-street.mjs';

export const BUILDERS = Object.freeze({ ...HOUSE_BUILDERS, ...TOWER_BUILDERS, ...STREET_BUILDERS });
export const BUILDING_LOOK_KINDS = Object.freeze(Object.keys(BUILDERS));
// Most triangles one item draws (every copy counted), at any params. Tested in test/richbuildings.test.mjs.
export const TRIANGLE_CAPS = Object.freeze({ good: 4500, best: 12000, houseGood: 3000 });

export function buildRich(item, ctx = {}) {
  const level = ctx.level;
  if (level !== 'good' && level !== 'best') return null;
  const kind = ALIASES[item?.kind] ?? item?.kind;
  if (!Object.hasOwn(BUILDERS, kind)) return null;
  const K = new Kit();
  BUILDERS[kind](K, clampParams(kind, item.params), { item, best: level === 'best', rand: rng(ctx.seed) });
  return K.finish();
}

// ---- into the drawing seam (src/richkinds.mjs imports this file) ----
registerRich([...BUILDING_LOOK_KINDS, ...Object.keys(ALIASES).filter((a) => BUILDING_LOOK_KINDS.includes(ALIASES[a]))], { id: 'buildings', build: buildRich });
registerSurface('flag', flagSurface);
