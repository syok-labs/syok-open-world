import test from 'node:test';
import assert from 'node:assert/strict';
import { WATER_KINDS, WAVES, MAX_SWELL, wave, swell, windStrength, groundGrid, groundAt, hash2, caustic, causticStrength, rainRing, pondDepth, drawnDepth, waterRich } from '../src/water.mjs';
import { createTerrain, terrainMesh, sampleHeight } from '../src/terrain.mjs';
import { KINDS, HIDDEN_KINDS, kindDef, buildKind } from '../src/kinds.mjs';

const item = (kind, params, more = {}) => ({ id: `${kind}-1`, layer: 'ground', kind, params, position: [0, 0, 0], rotationY: 0, scale: 1, ...more });
const ctx = (level) => ({ level, style: 'film', seed: 7 });
const sizesOf = (kind) => { const k = kindDef(kind); return [{}, Object.fromEntries(k.params.map((p) => [p.name, p.min])), Object.fromEntries(k.params.map((p) => [p.name, p.max]))]; };
const tris = (rich) => rich.meshes.reduce((n, m) => n + m.indices.length / 3, 0);

test('plain level, other kinds and a material preset keep the plain parts', () => {
  for (const kind of WATER_KINDS) {
    assert.equal(waterRich(item(kind), ctx('plain')), null);
    assert.equal(waterRich(item(kind, {}, { material: 'brick' }), ctx('good')), null);
  }
  assert.equal(waterRich(item('rock'), ctx('best')), null);
});

for (const kind of WATER_KINDS) for (const level of ['good', 'best']) {
  test(`${kind} at ${level}: same twice, finite, inside the plain shape, under the triangle cap`, () => {
    for (const params of sizesOf(kind)) {
      const a = waterRich(item(kind, params), ctx(level)), b = waterRich(item(kind, params), ctx(level));
      assert.deepEqual(a, b);
      assert.ok(tris(a) <= (level === 'good' ? 3500 : 30000), `${tris(a)} triangles`);
      // the outline of the plain parts, with the fountain's lip and its drop allowed their own few centimetres
      const parts = buildKind(kind, params);
      const half = (i) => Math.max(...parts.map((p) => Math.abs(p.offset[i]) + p.size[i] / 2));
      const top = Math.max(...parts.map((p) => p.offset[1] + p.size[1] / 2));
      for (const m of a.meshes) {
        assert.equal(m.positions.length, m.normals.length);
        assert.equal(m.uvs.length / 2, m.positions.length / 3);
        assert.ok([...m.indices].every((i) => i < m.positions.length / 3));
        for (let i = 0; i < m.positions.length; i += 3) {
          const [x, y, z] = m.positions.subarray(i, i + 3);
          assert.ok([x, y, z].every(Number.isFinite));
          assert.ok(Math.abs(x) <= half(0) + 1e-4 && Math.abs(z) <= half(2) + 1e-4, `${x},${z}`);
          assert.ok(y >= -1e-6 && y <= top + 0.15, `y ${y} top ${top}`);
          assert.ok(Math.abs(Math.hypot(...m.normals.subarray(i, i + 3)) - 1) < 1e-5);
        }
      }
    }
  });
}

test('water triangles face up', () => {
  for (const kind of WATER_KINDS) {
    const m = waterRich(item(kind), ctx('good')).meshes.find((x) => x.surface.kind === 'water');
    for (let i = 0; i < m.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => m.positions.subarray(m.indices[i + k] * 3, m.indices[i + k] * 3 + 3));
      const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      assert.ok(ny > 0, `${kind} triangle ${i / 3}`);
    }
  }
});

test('waves move with time, grow with wind, repeat exactly, and the slope matches the height', () => {
  for (const flavour of Object.keys(WAVES)) {
    assert.deepEqual(wave(flavour, 1.2, -0.7, 3.5, 0.4), wave(flavour, 1.2, -0.7, 3.5, 0.4));
    assert.notEqual(wave(flavour, 1.2, -0.7, 3.5).h, wave(flavour, 1.2, -0.7, 4.1).h);
    assert.ok(Math.abs(wave(flavour, 1.2, -0.7, 3.5, 1).h) > Math.abs(wave(flavour, 1.2, -0.7, 3.5, 0).h));
    const e = 1e-5, w = wave(flavour, 0.3, 0.9, 2);
    assert.ok(Math.abs((wave(flavour, 0.3 + e, 0.9, 2).h - w.h) / e - w.dx) < 1e-3);
    assert.ok(Math.abs((wave(flavour, 0.3, 0.9 + e, 2).h - w.h) / e - w.dz) < 1e-3);
  }
  for (let i = 0; i < 500; i++) assert.ok(Math.abs(swell(i * 0.37, i * 0.91, i * 0.05, 1, 9)) <= MAX_SWELL);
  assert.ok(Math.abs(swell(3, 4, 5, 1, 0)) === 0, 'the sides of the sea sheet stay still');
  assert.ok(Math.max(...WAVES.sea.map((w) => w[2])) > Math.max(...WAVES.pond.map((w) => w[2])) * 3, 'the sea swell is longer than pond ripples');
});

test('dancing light: a thin bright net that moves, and only under a high, bright sun', () => {
  let bright = 0, dark = 0, moved = 0;
  for (let i = 0; i < 2000; i++) {
    const x = i * 0.0731 % 9, z = i * 0.1317 % 7;
    const a = caustic(x, z, 1);
    assert.ok(a >= 0 && a <= 1);
    assert.equal(a, caustic(x, z, 1));
    if (a > 0.5) bright++; if (a < 0.05) dark++; if (Math.abs(a - caustic(x, z, 2)) > 0.2) moved++;
  }
  assert.ok(bright > 100 && bright < 700, `bright ${bright}`);
  assert.ok(dark > 700, `dark ${dark}`);
  assert.ok(moved > 200, `moved ${moved}`);
  assert.ok(causticStrength(0.94, 'clear') > 0.9);
  assert.equal(causticStrength(-0.2, 'clear'), 0);                 // night
  assert.equal(causticStrength(0.94, 'overcast', 1), 0);
  assert.equal(causticStrength(0.94, 'rain', 0.6), 0);
  assert.ok(causticStrength(0.94, 'fog', 0.15) > 0.8);             // a little mist keeps it
  assert.ok(causticStrength(0.2, 'clear') < causticStrength(0.9, 'clear'));
});

test('rain rings are a fixed function of place and time', () => {
  let ringing = 0;
  for (let i = 0; i < 3000; i++) {
    const x = i * 0.0517 % 6, z = i * 0.0831 % 5, v = rainRing(x, z, 2.5);
    assert.ok(v >= -1 && v <= 1);
    assert.equal(v, rainRing(x, z, 2.5));
    if (v !== 0) ringing++;
  }
  assert.ok(ringing > 100 && ringing < 1800, `${ringing}`);
  for (const [a, b] of [hash2(3, 4), hash2(-12, 90)]) assert.ok(a >= 0 && a < 1 && b >= 0 && b < 1);
});

test('the drawn bed is shallow at the rim and deepest in the middle', () => {
  assert.equal(drawnDepth(0, 3, 1), 0);
  assert.equal(drawnDepth(9, 3, 1), 1);
  assert.ok(drawnDepth(1, 3, 1) > 0 && drawnDepth(1, 3, 1) < drawnDepth(2, 3, 1));
  assert.ok(pondDepth(1) >= 0.25 && pondDepth(25) <= 1.2);
  assert.ok(KINDS.pond && HIDDEN_KINDS.sea_water && HIDDEN_KINDS.fountain);
});

test('the real ground under the water is read from the drawn grid', () => {
  const t = createTerrain({ size: 9, cell: 2, amplitude: 3, seed: 4 });
  const g = groundGrid(Float32Array.from(terrainMesh(t).positions));
  assert.equal(g.n, 9); assert.equal(g.cell, 2);
  for (const [x, z] of [[0, 0], [3.3, 7.1], [16, 16], [5, 0]]) assert.ok(Math.abs(groundAt(g, x, z) - sampleHeight(t, x, z)) < 0.3, `${x},${z}`);
  assert.equal(groundAt(g, -1, 3), null);
  assert.equal(groundGrid(new Float32Array(30)), null);
});
