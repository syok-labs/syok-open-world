// Makes rich14-12819-8048.mvt and -8049.mvt: the same recorded tiles as the v14 fixtures, but keeping the water, waterway, landcover, landuse and
// park layers too. Run by hand: node test/fixtures/map/make-rich-fixtures.mjs <folder with v14-12819-8048.pbf and -8049.pbf>
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeTile, groupRings } from '../../../src/mvt.mjs';
import { encodeTile } from '../../helpers/mvt-encode.mjs';
import { areaBox, buildFeatures } from '../../../src/mapbuild.mjs';
import { latLonToTileFloat } from '../../../src/elevation.mjs';

const [dir] = process.argv.slice(2);
if (!dir) { console.error('usage: node make-rich-fixtures.mjs <recorded tiles folder>'); process.exit(1); }
const AREA = { lat: 3.139, lon: 101.6869, sideMetres: 500 }, box = areaBox(AREA), MARGIN = 150;
const NAMES = ['building', 'transportation', 'water', 'waterway', 'landcover', 'landuse', 'park'];
const hits = (pts, r) => { const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return Math.max(...xs) >= r.x0 && Math.min(...xs) <= r.x1 && Math.max(...ys) >= r.y0 && Math.min(...ys) <= r.y1; };
const full = [], small = [];
for (const t of [{ z: 14, x: 12819, y: 8048 }, { z: 14, x: 12819, y: 8049 }]) {
  const bytes = new Uint8Array(readFileSync(`${dir}/v14-${t.x}-${t.y}.pbf`)), dec = decodeTile(bytes, { layers: NAMES });
  const a = latLonToTileFloat(box.north, box.west, 14), b = latLonToTileFloat(box.south, box.east, 14);
  const r = { x0: (a.x - t.x) * 4096 - MARGIN, y0: (a.y - t.y) * 4096 - MARGIN, x1: (b.x - t.x) * 4096 + MARGIN, y1: (b.y - t.y) * 4096 + MARGIN };
  const layers = [];
  for (const name of NAMES) {
    const L = dec.layers[name], features = [];
    for (const f of L?.features ?? []) {
      if (f.type === 'polygon') {
        const rings = groupRings(f.geometry).polygons.filter((p) => hits(p.exterior, r)).flatMap((p) => [p.exterior, ...p.holes]);
        if (rings.length) features.push({ id: f.id ?? undefined, type: 'polygon', props: f.props, geometry: rings });
      } else if (f.type === 'line') {
        const lines = f.geometry.filter((l) => hits(l, r));
        if (lines.length) features.push({ id: f.id ?? undefined, type: 'line', props: f.props, geometry: lines });
      }
    }
    if (features.length) layers.push({ name, extent: L.extent, features });
  }
  const out = encodeTile({ layers });
  writeFileSync(new URL(`rich14-${t.x}-${t.y}.mvt`, import.meta.url), out);
  console.log(`rich14-${t.x}-${t.y}: ${bytes.length} -> ${out.length} bytes; ${layers.map((l) => l.name + ' ' + l.features.length).join(', ')}`);
  full.push({ ...t, bytes }); small.push({ ...t, bytes: out });
}
const a = buildFeatures(full, { ...AREA, surroundings: true, detail: true }), b = buildFeatures(small, { ...AREA, surroundings: true, detail: true });
for (const k of ['buildings', 'roads', 'areas', 'trees']) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) throw new Error(`trimmed tiles build different ${k}`);
console.log(`checked: trimmed and full tiles build the same ${b.buildings.length} buildings, ${b.roads.length} road pieces, ${b.areas.length} areas, ${b.trees.length} trees`);
