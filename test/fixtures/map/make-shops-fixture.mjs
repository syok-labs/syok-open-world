// Makes shops14-12820-8048.mvt: a 300 m box of Petaling Street, Kuala Lumpur, with the shop points and land use, for the shops, uses and
// guessed heights (src/mapshops.mjs). Of the points only class, subclass and level are kept: no names. Run by hand:
// node test/fixtures/map/make-shops-fixture.mjs <folder with 12820-8048.pbf>
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeTile, groupRings } from '../../../src/mvt.mjs';
import { encodeTile } from '../../helpers/mvt-encode.mjs';
import { areaBox, buildFeatures } from '../../../src/mapbuild.mjs';
import { latLonToTileFloat } from '../../../src/elevation.mjs';

const [dir] = process.argv.slice(2);
if (!dir) { console.error('usage: node make-shops-fixture.mjs <recorded tiles folder>'); process.exit(1); }
const AREA = { lat: 3.144, lon: 101.6977, sideMetres: 300 }, box = areaBox(AREA), MARGIN = 40;
const NAMES = ['building', 'transportation', 'transportation_name', 'poi', 'water', 'waterway', 'landcover', 'landuse', 'park'];
const hits = (pts, r) => { const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return Math.max(...xs) >= r.x0 && Math.min(...xs) <= r.x1 && Math.max(...ys) >= r.y0 && Math.min(...ys) <= r.y1; };
const only = (props, keys) => Object.fromEntries(keys.filter((k) => props[k] !== undefined).map((k) => [k, props[k]]));
const t = { z: 14, x: 12820, y: 8048 };
const bytes = new Uint8Array(readFileSync(`${dir}/${t.x}-${t.y}.pbf`)), dec = decodeTile(bytes, { layers: NAMES });
const a = latLonToTileFloat(box.north, box.west, 14), b = latLonToTileFloat(box.south, box.east, 14);
const r = { x0: (a.x - t.x) * 4096 - MARGIN, y0: (a.y - t.y) * 4096 - MARGIN, x1: (b.x - t.x) * 4096 + MARGIN, y1: (b.y - t.y) * 4096 + MARGIN };
const layers = [];
for (const name of NAMES) {
  const L = dec.layers[name], features = [];
  for (const f of L?.features ?? []) {
    // street names only for the street search; of a point only what sort of place it is
    const props = name === 'poi' ? only(f.props, ['class', 'subclass', 'level']) : name === 'transportation_name' ? only(f.props, ['class', 'name', 'name_en', 'name:latin', 'brunnel']) : f.props;
    let geometry = [];
    if (f.type === 'polygon') geometry = groupRings(f.geometry).polygons.filter((p) => hits(p.exterior, r)).flatMap((p) => [p.exterior, ...p.holes]);
    else if (f.type === 'line') geometry = f.geometry.filter((l) => hits(l, r));
    else geometry = f.geometry.filter((p) => hits([p], r));
    if (geometry.length) features.push({ id: f.id ?? undefined, type: f.type, props, geometry });
  }
  if (features.length) layers.push({ name, extent: L.extent, features });
}
const out = encodeTile({ layers });
writeFileSync(new URL(`shops14-${t.x}-${t.y}.mvt`, import.meta.url), out);
console.log(`shops14-${t.x}-${t.y}: ${bytes.length} -> ${out.length} bytes; ${layers.map((l) => l.name + ' ' + l.features.length).join(', ')}`);
const whole = buildFeatures([{ ...t, bytes }], { ...AREA, surroundings: true, detail: true }), cut = buildFeatures([{ ...t, bytes: out }], { ...AREA, surroundings: true, detail: true });
for (const k of ['buildings', 'roads', 'areas', 'trees']) if (JSON.stringify(whole[k]) !== JSON.stringify(cut[k])) throw new Error(`trimmed tile builds different ${k}`);
console.log(`checked: trimmed and full tile build the same ${cut.buildings.length} buildings, ${cut.roads.length} road pieces; ${cut.report.shops} shops, ${cut.report.guessedHeights} heights guessed`);
