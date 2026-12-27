import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMesh, voxelise, largestPart, readSplatCentres, readSpzCentres, flipCentres, boundsOf, boxFromShares, suggestCell, meshScene, MAX_QUADS, TARGETS } from '../src/meshmaker.mjs';
import { inspectSplat } from '../src/splatlayer.mjs';
import { sceneToGlb } from '../src/glb.mjs';
import { plyFromPoints } from './helpers/synthetic-splat.mjs';
import { cubePoints, cubePly, spzFromPoints } from './helpers/cube-splat.mjs';

const flat = (pts) => Float32Array.from(pts.flatMap((p) => [p.x, p.y, p.z]));
const CUBE = flat(cubePoints(1, 17));
const OPTS = { cell: 0.25, minPoints: 2 };
// signed volume enclosed by the triangles, and whether every triangle's winding agrees with its stored normals
function measure(m) {
  let vol = 0, agree = true;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.positions.slice(m.indices[t + k] * 3, m.indices[t + k] * 3 + 3));
    vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
    const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const n = m.normals.slice(m.indices[t] * 3, m.indices[t] * 3 + 3);
    if (!(f[0] * n[0] + f[1] * n[1] + f[2] * n[2] > 0)) agree = false;
  }
  return { vol, agree };
}

test('cube surface points at a 0.25 cell: a 4x4x4 shell of 56 cells, 96 outer and 24 inner faces', () => {
  const v = voxelise(CUBE, OPTS);
  assert.deepEqual(v.dims, [4, 4, 4]);
  assert.equal(v.solid.size, 56);
  const m = buildMesh(CUBE, { ...OPTS, target: 'exterior' });
  assert.equal(m.ok, true);
  assert.equal(m.quads, 120);
  assert.equal(m.triangles, 240);
  assert.equal(m.vertices, 480);
  const r = measure(m);
  assert.ok(r.agree);
  assert.ok(Math.abs(r.vol - (1 - 0.5 ** 3)) < 1e-6, `volume of the shell, got ${r.vol}`);
});
test('interior turns every face the other way; exterior and object face outward', () => {
  const out = measure(buildMesh(CUBE, { ...OPTS, target: 'exterior' })), inn = measure(buildMesh(CUBE, { ...OPTS, target: 'interior' }));
  assert.ok(inn.agree);
  assert.ok(Math.abs(inn.vol + out.vol) < 1e-6);
  assert.equal(TARGETS.interior.inward, true);
  assert.equal(TARGETS.object.inward, false);
});
test('object keeps only the largest connected part; exterior keeps all', () => {
  const both = flat([...cubePoints(1, 17), ...cubePoints(0.25, 9, [-3, 0, 0])]);
  const obj = buildMesh(both, { ...OPTS, target: 'object' }), ext = buildMesh(both, { ...OPTS, target: 'exterior' });
  assert.equal(obj.quads, 120);
  assert.equal(obj.stats.left, ext.stats.solid - 56);
  assert.ok(ext.quads > 120);
  assert.equal(largestPart(new Set(), [1, 1, 1]).size, 0);
});
test('points per cell and the box decide which cells are filled', () => {
  const stray = Float32Array.from([...CUBE, -2, -2, -2]);
  assert.equal(voxelise(stray, { cell: 0.25, minPoints: 1 }).solid.size, 57);
  assert.equal(voxelise(stray, { cell: 0.25, minPoints: 2 }).solid.size, 56);
  const half = buildMesh(CUBE, { ...OPTS, target: 'exterior', box: boxFromShares(boundsOf(CUBE), { x: [0, 0.5] }) });
  assert.equal(half.ok, true);
  assert.deepEqual(half.stats.dims, [2, 4, 4]);
  assert.ok(half.quads < 120 && half.quads > 0);
});
test('smoothing keeps the face count, shares vertices, keeps unit normals and pulls the corners in', () => {
  const m = buildMesh(CUBE, { ...OPTS, target: 'exterior', smooth: 3 });
  assert.equal(m.quads, 120);
  assert.ok(m.vertices < 480);
  assert.ok(Math.max(...m.positions) < 1 && Math.min(...m.positions) > 0);
  for (let i = 0; i < m.normals.length; i += 3) assert.ok(Math.abs(Math.hypot(...m.normals.slice(i, i + 3)) - 1) < 1e-6);
});
test('refusals are plain: too many faces, no filled cell, absurd cell, bad choices', () => {
  assert.match(buildMesh(CUBE, { ...OPTS, maxQuads: 50 }).message, /more than 50 faces/);
  assert.match(buildMesh(CUBE, { cell: 0.25, minPoints: 10000 }).message, /no surface/);
  assert.match(buildMesh(CUBE, { cell: 1e-9 }).message, /too small/);
  assert.match(buildMesh(CUBE, { ...OPTS, target: 'nothing' }).message, /Choose what/);
  assert.match(buildMesh(CUBE, { cell: 0 }).message, /positive/);
  assert.match(buildMesh(CUBE, { cell: 1, minPoints: 1.5 }).message, /whole number/);
  assert.ok(MAX_QUADS >= 100_000);
});
test('.ply and .spz readers give the same centres; flipping turns y and z', async () => {
  const pts = cubePoints(1, 17);
  for (const [name, bytes] of [['cube.ply', cubePly(1, 17)], ['cube.spz', spzFromPoints(pts)]]) {
    const info = await inspectSplat({ fileName: name, head: bytes.subarray(0, 65536), size: bytes.length });
    assert.equal(info.ok, true, `${name}: ${info.message}`);
    const r = await readSplatCentres({ fileName: name, bytes, format: info.format });
    assert.equal(r.ok, true, r.message);
    assert.equal(r.read, pts.length);
    assert.deepEqual(Array.from(r.centres), Array.from(flat(pts)));
  }
  const neg = await readSpzCentres(spzFromPoints(pts.map((p) => ({ ...p, x: p.x - 2 }))));
  assert.equal(neg.centres[0], pts[0].x - 2);
  assert.deepEqual(Array.from(flipCentres(Float32Array.from([1, 2, 3]))), [1, -2, -3]);
});
test('a damaged or unknown .spz is refused, never thrown', async () => {
  assert.equal((await readSpzCentres(new Uint8Array([1, 2, 3]))).ok, false);
  const good = spzFromPoints(cubePoints(1, 9));
  assert.equal((await readSpzCentres(good.subarray(0, 40))).ok, false);
  const plain = plyFromPoints(cubePoints(1, 9));
  assert.equal((await readSpzCentres(plain)).ok, false);
});
test('the suggested cell is a round number near a 48th of the size, and ignores a few far points', () => {
  assert.equal(suggestCell(CUBE), 0.025);
  assert.equal(suggestCell(Float32Array.from([...CUBE, 500, 500, 500])), 0.025);
});
test('the mesh writes a .glb the glTF validator accepts, with the source note inside', async () => {
  const validator = await import('gltf-validator');
  for (const smooth of [0, 2]) {
    const glb = sceneToGlb(meshScene(buildMesh(CUBE, { ...OPTS, smooth }), 'folder/cube.ply'));
    const r = await validator.validateBytes(glb);
    assert.equal(r.issues.numErrors, 0, JSON.stringify(r.issues.messages));
    assert.equal(r.issues.numWarnings, 0, JSON.stringify(r.issues.messages));
    assert.equal(r.info.totalTriangleCount, 240);
    const text = new TextDecoder().decode(glb);
    assert.match(text, /from cube\.ply: a surface from splat point positions/);   // updated: it is no longer always blocky
    assert.ok(!text.includes('folder/'));
  }
});

test('every point format gives its colours, and the mesh and the .glb carry them with a collision name', async () => {
  const validator = await import('gltf-validator');
  const pts = cubePoints(1, 17);
  const files = { ply: plyFromPoints(pts), spz: spzFromPoints(pts) };
  for (const [format, bytes] of Object.entries(files)) {
    const r = await readSplatCentres({ fileName: `cube.${format}`, bytes, format });
    assert.equal(r.colours.length, r.centres.length, format);
    const first = [...r.colours.slice(0, 3)].map((v) => v / 255);
    first.forEach((v, k) => assert.ok(Math.abs(v - pts[0].rgb[k]) < 0.02, `${format} channel ${k}: ${v}`));
    for (const smooth of [0, 3]) {
      const m = buildMesh(r.centres, { ...OPTS, smooth, colours: r.colours });
      assert.equal(m.colours.length, m.positions.length);
      assert.ok(new Set(m.colours.map((v) => v.toFixed(2))).size > 3, 'the faces of the cube differ in colour');
      const glb = sceneToGlb(meshScene(m, 'cube.ply'));
      const report = await validator.validateBytes(glb);
      assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages));
      assert.equal(report.issues.numWarnings, 0, JSON.stringify(report.issues.messages));
      const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer).getUint32(12, true))));
      assert.equal(json.meshes[0].name, 'mesh-col');
      assert.ok('COLOR_0' in json.meshes[0].primitives[0].attributes);
    }
  }
  assert.equal(buildMesh(CUBE, OPTS).colours, undefined, 'no colours in, none out');
});
