// Small hand-written places for the tests of the building fronts. Buildings are rectangles in world metres (x east, z south).
export const KL = { lat: 3.144, lon: 101.6977 }, PARIS = { lat: 48.857, lon: 2.352 }, SINGAPORE = { lat: 1.29, lon: 103.85 };

export function house(id, x0, z0, x1, z1, more = {}) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hw = (x1 - x0) / 2, hd = (z1 - z0) / 2;
  return { id, kind: 'extrusion', label: 'map_data', position: [cx, 0, cz], ring: [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]], y0: -1, y1: 7.5, ...more };
}
export const street = (z, width = 8, roadClass = 'minor', x0 = -60, x1 = 60) => ({ pts: [[x0, z], [x1, z]], width, roadClass });
// three touching shop houses, their fronts along z = 0, the street north of them
export const row = (more = {}) => [0, 1, 2].map((i) => house(`h${i}`, -9 + i * 6, 0, -3 + i * 6, 14, { use: 'shops', ...more }));
