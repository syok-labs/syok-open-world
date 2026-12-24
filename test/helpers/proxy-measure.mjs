// Measures the collision proxy (src/splatproxy.mjs) against SYNTHETIC surfaces whose true height is known exactly, for several cell sizes.
// Nothing here is a real capture. Used by test/splatproxy.test.mjs, which checks that the table in docs/phase6-captured-places.md is exactly what this prints.
import { buildProxy, proxyHeightAt } from '../../src/splatproxy.mjs';
import { makeSplatItem } from '../../src/splatlayer.mjs';

export const SIDE = 20, SPACING = 0.06;     // a 20 m square sampled every 6 cm: 334 x 334 = 111,556 points
export const CELLS = [0.25, 0.5, 1, 2, 4];
export const SHAPES = {
  flat: { text: 'flat floor', f: () => 0 },
  ramp: { text: '20 degree ramp', f: (x) => Math.tan((20 * Math.PI) / 180) * x },
  hill: { text: 'smooth hill, 3 m high, 4 m wide', f: (x, z) => 3 * Math.exp(-(x * x + z * z) / (2 * 16)) },
  step: { text: '1 m step (a sharp edge at x = 0)', f: (x) => (x > 0 ? 1 : 0) },
};
export function surface(f, mode = 'top') {
  const n = Math.round(SIDE / SPACING) + 1, c = new Float32Array(n * n * 3 * (mode === 'ceiling' ? 2 : 1));
  let k = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = -SIDE / 2 + i * SPACING, z = -SIDE / 2 + j * SPACING; c[k++] = x; c[k++] = f(x, z); c[k++] = z; }
  if (mode === 'ceiling') for (let i = 0; i < n; i += 2) for (let j = 0; j < n; j += 2) { const x = -SIDE / 2 + i * SPACING, z = -SIDE / 2 + j * SPACING; c[k++] = x; c[k++] = f(x, z) + 2.5; c[k++] = z; }
  return c.subarray(0, k);
}
export const levelledItem = () => ({ ...makeSplatItem({ fileName: 'synthetic.ply', format: 'ply', count: 100000 }), levelled: true, levelMethod: 'up', rotation: [0, 0, 0], groundPoint: [0, 0, 0] });
// error over a fixed 41 x 41 set of test positions inside the middle 16 m of the square (the outer 2 m edge is left out: the grid's own edge cells are half cells)
export function measure(shapeKey, cell, mode = 'top', centres = null) {
  const s = SHAPES[shapeKey], r = buildProxy({ centres: centres ?? surface(s.f), item: levelledItem(), cell, mode, bounds: [-SIDE / 2, -SIDE / 2, SIDE / 2, SIDE / 2] });
  if (!r.ok) return { ok: false, message: r.message };
  let max = 0, sq = 0, n = 0;
  for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) {
    const x = -8 + (16 * i) / 40 + 0.0137, z = -8 + (16 * j) / 40 + 0.0091, h = proxyHeightAt(r.terrain, x, z), e = Math.abs(h - s.f(x, z));
    max = Math.max(max, e); sq += e * e; n++;
  }
  return { ok: true, max, rms: Math.sqrt(sq / n), size: r.terrain.size, chars: r.stats.jsonChars, empty: r.stats.cells - r.stats.cellsFilled };
}
const cm = (v) => (v * 100).toFixed(1);
// The markdown table the docs carry: max error and RMS error in centimetres, per shape and cell.
export function table() {
  const rows = ['| Shape | ' + CELLS.map((c) => `cell ${c} m (max / rms, cm)`).join(' | ') + ' |', '|---|' + CELLS.map(() => '---').join('|') + '|'];
  for (const [k, s] of Object.entries(SHAPES)) rows.push(`| ${s.text} | ` + CELLS.map((c) => { const m = measure(k, c); return m.ok ? `${cm(m.max)} / ${cm(m.rms)}` : 'refused'; }).join(' | ') + ' |');
  return rows.join('\n');
}
