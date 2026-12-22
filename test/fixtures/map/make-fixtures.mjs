// Makes the map fixtures in this folder from real tiles recorded on 22 Dec 2026 (see README.md). Run by hand, not by the tests:
//   node test/fixtures/map/make-fixtures.mjs <folder with the recorded tiles> [<raw RGBA of the terrain tile>]
// The folder holds tilejson.json, v14-12819-8048.pbf, v14-12819-8049.pbf and t12-3204-2012.webp, as downloaded from the exact addresses
// src/mapplan.mjs plans for the 500 m box around 3.139 N, 101.6869 E. The vector tiles are cut down to the two layers the page reads
// (building, transportation) and to the features near the box; the result is checked to build exactly the same buildings and roads as the full tiles.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { decodeTile, groupRings } from '../../../src/mvt.mjs';
import { encodeTile } from '../../helpers/mvt-encode.mjs';
import { areaBox, buildFeatures, buildTerrain } from '../../../src/mapbuild.mjs';
import { latLonToTileFloat, decodeTerrarium } from '../../../src/elevation.mjs';

const [dir, rgbaPath] = process.argv.slice(2);
if (!dir) { console.error('usage: node make-fixtures.mjs <recorded tiles folder> [<terrain raw rgba>]'); process.exit(1); }
const here = new URL('./', import.meta.url);
const AREA = { lat: 3.139, lon: 101.6869, sideMetres: 500 };
const box = areaBox(AREA);
const MARGIN = 150; // pixels, about 90 m at z14: keeps everything that could touch the box or be cut by it
const TILES = [{ z: 14, x: 12819, y: 8048 }, { z: 14, x: 12819, y: 8049 }];
const pxBox = (t) => {
  const a = latLonToTileFloat(box.north, box.west, 14), b = latLonToTileFloat(box.south, box.east, 14);
  return { x0: (a.x - t.x) * 4096 - MARGIN, y0: (a.y - t.y) * 4096 - MARGIN, x1: (b.x - t.x) * 4096 + MARGIN, y1: (b.y - t.y) * 4096 + MARGIN };
};
const hits = (pts, r) => { const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return Math.max(...xs) >= r.x0 && Math.min(...xs) <= r.x1 && Math.max(...ys) >= r.y0 && Math.min(...ys) <= r.y1; };
const read = (f) => new Uint8Array(readFileSync(new URL(f, 'file://' + dir.replace(/\/?$/, '/'))));
const full = [], small = [];
for (const t of TILES) {
  const bytes = read(`v14-${t.x}-${t.y}.pbf`), dec = decodeTile(bytes, { layers: ['building', 'transportation'] }), r = pxBox(t), layers = [];
  for (const name of ['building', 'transportation']) {
    const L = dec.layers[name], features = [];
    for (const f of L.features) {
      if (f.type === 'polygon') {
        const rings = groupRings(f.geometry).polygons.filter((p) => hits(p.exterior, r)).flatMap((p) => [p.exterior, ...p.holes]);
        if (rings.length) features.push({ id: f.id ?? undefined, type: 'polygon', props: f.props, geometry: rings });
      } else if (f.type === 'line') {
        const lines = f.geometry.filter((l) => hits(l, r));
        if (lines.length) features.push({ id: f.id ?? undefined, type: 'line', props: f.props, geometry: lines });
      }
    }
    layers.push({ name, extent: L.extent, features });
  }
  const out = encodeTile({ layers });
  writeFileSync(new URL(`v14-${t.x}-${t.y}.mvt`, here), out);
  console.log(`v14-${t.x}-${t.y}: ${bytes.length} -> ${out.length} bytes; features ${layers.map((l) => l.name + ' ' + l.features.length).join(', ')}`);
  full.push({ ...t, bytes }); small.push({ ...t, bytes: out });
}
const a = buildFeatures(full, AREA), b = buildFeatures(small, AREA);
if (JSON.stringify(a.buildings) !== JSON.stringify(b.buildings) || JSON.stringify(a.roads) !== JSON.stringify(b.roads)) throw new Error('trimmed tiles build something different from the full tiles');
console.log(`checked: trimmed and full tiles build the same ${b.buildings.length} buildings and ${b.roads.length} road pieces`);
// TileJSON: only what the loader reads (the tile address with its version) and what it shows (name, attribution)
const tj = JSON.parse(readFileSync(new URL('tilejson.json', 'file://' + dir.replace(/\/?$/, '/')), 'utf8'));
const keep = Object.fromEntries(['tilejson', 'name', 'description', 'version', 'attribution', 'tiles', 'minzoom', 'maxzoom', 'bounds'].filter((k) => k in tj).map((k) => [k, tj[k]]));
writeFileSync(new URL('tilejson.json', here), JSON.stringify(keep, null, 1) + '\n');
copyFileSync(new URL('t12-3204-2012.webp', 'file://' + dir.replace(/\/?$/, '/')), new URL('t12-3204-2012.webp', here));
if (rgbaPath) { // expected terrain, from pixels decoded OUTSIDE the browser (Pillow), so the page's own decoding is checked against an independent one
  const px = new Uint8Array(readFileSync(rgbaPath));
  const tile = { z: 12, x: 3204, y: 2012, ...decodeTerrarium(px, { size: 512, channels: 4 }) };
  const t = buildTerrain([tile], AREA).item;
  writeFileSync(new URL('terrain-expected.json', here), JSON.stringify({ size: t.size, cell: t.cell, position: t.position, heights: t.heights }) + '\n');
  console.log(`terrain: ${t.heights.length} heights, min ${Math.min(...t.heights)}, max ${Math.max(...t.heights)}`);
}
