// Where a roof or a ceiling stops what falls from the sky. Pure: a world and a point in, a height out. No clock, no three.js, no DOM.
//   coverHeight(world, x, z)          the highest roof, ceiling, awning or deck above the point (x, z), in metres, or null for open sky
//   coverLookup(world)                the same question asked many times: builds the list once and returns (x, z) => height or null
// A part counts when it is at least 0.8 m across both ways and starts above head height (LOW) or is the top of something solid: a wall
// edge or a post does not shelter anyone, and rain that lands on a table top is not the business of this module.
import { buildKind, clampParams } from './kinds.mjs';
import { isMapItem, EXTRUSION_KIND } from './mapitems.mjs';

export const ROOFED = Object.freeze(['house', 'shop', 'warehouse', 'tower', 'lighthouse', 'tower_block', 'storage_tank', 'grandstand', 'gazebo', 'stage',
  'food_stall', 'tent', 'tent_marquee', 'bus_stop', 'tram_stop', 'fuel_canopy', 'roof', 'container', 'ceiling', 'beach_umbrella']);
const WIDE = 0.8;

const inRing = (ring, x, z) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
};

// One part of a thing: its reach, and the height of its top above a point inside that reach.
function partCover(item, part) {
  const [w, h, d] = part.size;
  if (w < WIDE || d < WIDE) return null;
  const turn = ((item.rotationY ?? 0) * Math.PI) / 180, c = Math.cos(turn), s = Math.sin(turn);
  const [ox, oy, oz] = part.offset;
  const px = item.position[0] + ox * c + oz * s, py = item.position[1] + oy, pz = item.position[2] - ox * s + oz * c;
  const round = part.shape === 'cone' || part.shape === 'cylinder' || part.shape === 'sphere';
  return (x, z) => {
    const dx = x - px, dz = z - pz, lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (!round) return Math.abs(lx) <= w / 2 && Math.abs(lz) <= d / 2 ? py + h / 2 : null;
    const r = Math.hypot(lx / (w / 2), lz / (d / 2));
    if (r > 1) return null;
    if (part.shape === 'cone') return py - h / 2 + h * (1 - r);
    if (part.shape === 'sphere') return py + (h / 2) * Math.sqrt(1 - r * r);
    return py + h / 2;
  };
}

export function coverLookup(world) {
  const tests = [];
  for (const item of world?.layers?.build?.items ?? []) {
    if (isMapItem(item)) {
      if (item.kind !== EXTRUSION_KIND) continue;
      const [px, py, pz] = item.position;
      tests.push((x, z) => (inRing(item.ring, x - px, z - pz) ? py + item.y1 : null));
    } else if (ROOFED.includes(item.kind)) {
      for (const part of buildKind(item.kind, clampParams(item.kind, item.params ?? {}))) { const t = partCover(item, part); if (t) tests.push(t); }
    }
  }
  return (x, z) => {
    let top = null;
    for (const t of tests) { const y = t(x, z); if (y !== null && (top === null || y > top)) top = y; }
    return top;
  };
}

export const coverHeight = (world, x, z) => coverLookup(world)(x, z);
