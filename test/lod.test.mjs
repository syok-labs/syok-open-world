import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshoptSimplifier } from '../site/vendor/meshoptimizer/meshopt_simplifier.js';
import { lodParts } from '../src/lod.mjs';
import { sceneToGlb } from '../src/glb.mjs';

await MeshoptSimplifier.ready;
const simplify = MeshoptSimplifier.simplify;
const PARTS = [
  { id: 'build/ball#0', kind: 'sphere', position: [2, 1, 0], color: '#cc5533' },
  { id: 'build/crate#0', kind: 'box', position: [0, 0.5, 0], color: '#8a6a3f' },
];

test('a heavy shape gets two lighter copies under engine names; a box is left alone', () => {
  const r = lodParts(PARTS, simplify);
  assert.deepEqual(r.parts.map((p) => p.id), ['build/ball#0_LOD0', 'build/ball#0_LOD1', 'build/ball#0_LOD2', 'build/crate#0']);
  const [a, b, c] = r.parts.slice(1, 3).length ? [r.parts[0], r.parts[1], r.parts[2]] : [];
  assert.equal(a.kind, 'sphere');
  assert.ok(b.indices.length > c.indices.length, 'each copy is lighter than the one before');
  assert.deepEqual(b.position, [2, 1, 0]);
  assert.equal(b.color, '#cc5533');
  assert.equal(r.copied, 1);
  assert.ok(r.lightest < r.before * 0.5, `${r.lightest} of ${r.before}`);
  assert.ok(Math.max(...c.indices) < c.positions.length / 3);
});

test('the .glb with far copies passes the glTF validator', async () => {
  const validator = await import('gltf-validator');
  const report = await validator.validateBytes(sceneToGlb(lodParts(PARTS, simplify).parts));
  assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages));
  assert.equal(report.issues.numWarnings, 0, JSON.stringify(report.issues.messages));
});
