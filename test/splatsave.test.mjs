import test from 'node:test';
import assert from 'node:assert/strict';
import { BANDS, turnBy, bandMatrix, turnColours, readSpz, spzToPly, savedName, zip, unzip, makeSaved } from '../src/splatsave.mjs';

const Q = (() => { const v = [0.3, -0.5, 0.2, 0.7], n = Math.hypot(...v); return v.map((x) => x / n); })();
// An .spz with `count` points of colour detail `degree`, built field by field.
function spz(count, degree, fill) {
  const dim = [0, 3, 8, 15][degree], raw = new Uint8Array(16 + count * (19 + dim * 3)), dv = new DataView(raw.buffer);
  dv.setUint32(0, 0x5053474e, true); dv.setUint32(4, 2, true); dv.setUint32(8, count, true); raw[12] = degree; raw[13] = 12;
  fill?.(raw, readSpz(raw).at, dv);
  return raw;
}

test('turning a scan keeps each point the same colour from the matching direction (all three detail bands)', () => {
  for (let band = 0; band < 3; band++) {
    const M = bandMatrix(Q, band), n = M.length, c = Array.from({ length: n }, (_, i) => Math.sin(i * 1.7 + 1));
    const turned = M.map((row) => row.reduce((s, m, j) => s + m * c[j], 0));
    for (const d of [[1, 0, 0], [0, 0, 1], [0.6, -0.64, 0.48]]) {
      const before = BANDS[band](...d).reduce((s, y, i) => s + y * c[i], 0);
      const after = BANDS[band](...turnBy(Q, d)).reduce((s, y, i) => s + y * turned[i], 0);
      assert.ok(Math.abs(before - after) < 1e-9, `band ${band + 1}: ${before} became ${after}`);
    }
  }
});

test('angle-dependent colour is turned in the file, plain colour is left alone', () => {
  const raw = spz(2, 1, (r, at) => { r.fill(128, at.sh); r[at.sh] = 192; r[at.colours] = 200; });
  const same = turnColours(raw.slice(), [0, 0, 0, 1]);
  assert.deepEqual(same, raw);
  const t = turnColours(raw.slice(), [0, 0, Math.SQRT1_2, Math.SQRT1_2]), at = readSpz(t).at;
  assert.equal(t[at.colours], 200);
  assert.equal(t[at.sh], 128);       // the colour that showed towards y now shows towards -x
  assert.notEqual(t[at.sh + 6], 128);
});

test('a .ply written from the converted points holds their places, colours, sizes and turns', () => {
  const raw = spz(1, 1, (r, at) => {
    r.set([0, 16, 0, 0, 224, 255, 0, 48, 0], at.positions);   // 1, -2, 3
    r[at.alphas] = 204; r.set([255, 128, 0], at.colours); r.set([160, 160, 144], at.scales); r.set([128, 128, 255], at.turns);
    r.set([192, 128, 64, 128, 128, 128, 128, 128, 128], at.sh);
  });
  const ply = spzToPly(raw), text = new TextDecoder().decode(ply.subarray(0, 800)), end = text.indexOf('end_header\n') + 11;
  assert.match(text, /element vertex 1\n/);
  const names = [...text.slice(0, end).matchAll(/property float (\w+)/g)].map((m) => m[1]);
  assert.equal(ply.length, end + names.length * 4);
  const v = Object.fromEntries(names.map((n, i) => [n, new DataView(ply.buffer).getFloat32(end + i * 4, true)]));
  assert.deepEqual([v.x, v.y, v.z], [1, -2, 3]);
  assert.ok(Math.abs(v.f_dc_0 - 0.5 / 0.15) < 1e-5);
  assert.deepEqual([v.f_rest_0, v.f_rest_3, v.f_rest_6], [0.5, 0, -0.5]);   // first coefficient: red, then green, then blue
  assert.equal(v.scale_0, 0);
  assert.ok(Math.abs(1 / (1 + Math.exp(-v.opacity)) - 0.8) < 1e-6);
  assert.ok(v.rot_3 > 0.99 && v.rot_0 < 0.1);
});

test('saving cuts in the viewer’s frame first, then applies the world’s turn, size and place', async () => {
  const calls = [], out = await zip(spz(3, 0));
  const convert = async (input) => { calls.push(input); return { fileBytes: out }; };
  const view = { quaternion: [1, 0, 0, 0], crop: { min: [-1, -1, -1], max: [1, 1, 1] } }, place = { quaternion: [1, 0, 0, 0], scale: 2, position: [5, 0, 0] };
  const made = await makeSaved(convert, { bytes: new Uint8Array(4), fileName: 'a.splat', to: 'spz', view, place });
  assert.equal(made.count, 3); assert.equal(calls.length, 2);
  assert.equal(calls[0].clipXyz, view.crop); assert.deepEqual(calls[0].inputs[0].transform, { quaternion: [1, 0, 0, 0], scale: 1, translate: [0, 0, 0] });
  assert.equal(calls[1].clipXyz, undefined); assert.equal(calls[1].inputs[0].transform.scale, 2);
  assert.ok(Math.abs(calls[1].inputs[0].transform.quaternion[3]) > 0.999999, 'the same turn twice is not applied twice');
  assert.equal((await unzip(made.bytes)).length, 16 + 3 * 19);
  await assert.rejects(async () => makeSaved(async () => ({ fileBytes: await zip(spz(0, 0)) }), { bytes: new Uint8Array(4), fileName: 'a.ply', to: 'ply', view }), /no points/);
  await assert.rejects(() => makeSaved(convert, { bytes: new Uint8Array(4), fileName: 'a.ply', to: 'obj' }), /spz or \.ply/);
  assert.equal(savedName('my yard.ksplat', 'ply'), 'my yard-saved.ply');
});
