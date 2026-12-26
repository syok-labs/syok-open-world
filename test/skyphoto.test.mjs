import test from 'node:test';
import assert from 'node:assert/strict';
import { readSky, lightCopy, halfTable, turned, pixelDirection, LIGHT_WIDTH, LIGHT_HEIGHT } from '../src/skyphoto.mjs';
import { applyOperations, checkOperation } from '../src/ops.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';

const W = 64, H = 32;
const picture = (sunX, sunY, sunValue = 5000) => {
  const data = new Float32Array(W * H * 4).fill(0.4);
  if (sunValue) data.set([sunValue, sunValue * 0.9, sunValue * 0.7, 1], (sunY * W + sunX) * 4);
  return (i) => data[i];
};
const angle = (a, b) => (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI;

test('the sun is the brightest spot above the horizon, strong and coloured by it', () => {
  const read = readSky(W, H, picture(50, 7));
  assert.ok(angle(read.direction, pixelDirection(50, 7, W, H)) < 5);
  assert.ok(Math.abs(read.elevationDeg - (0.5 - 7.5 / H) * 180) < 5);
  assert.equal(read.sunStrength, 6);
  assert.ok(read.sunColour[0] === 1 && read.sunColour[2] < 0.8);
});
test('a shiny floor is not the sun, and a sky with no sun still throws a faint shadow', () => {
  const floor = readSky(W, H, picture(10, H - 3));
  assert.ok(floor.direction[1] > 0);
  assert.equal(readSky(W, H, picture(0, 0, 0)).sunStrength, 0.3);
});
test('the sky light copy is always 1024 by 512 and leaves the sun to the sun lamp', () => {
  const at = picture(50, 7), read = readSky(W, H, at), light = lightCopy(W, H, at, read.cap);
  assert.equal(light.length, LIGHT_WIDTH * LIGHT_HEIGHT * 4);
  let most = 0;
  for (let i = 0; i < light.length; i += 4) most = Math.max(most, light[i] * 0.2126 + light[i + 1] * 0.7152 + light[i + 2] * 0.0722);
  assert.ok(most <= read.cap + 1e-3, `${most} ${read.cap}`);
});
test('turning goes round the upright axis, and half floats are read back', () => {
  const d = turned([1, 0.5, 0], 90);
  assert.ok(Math.abs(d[0]) < 1e-9 && d[1] === 0.5 && Math.abs(d[2] + 1) < 1e-9);
  const t = halfTable();
  assert.equal(t[0x3c00], 1); assert.equal(t[0xc000], -2); assert.equal(t[0x3800], 0.5);
});
test('set_sky sets, keeps and takes away a sky photo, and refuses a bad one', () => {
  const picture_ = { from: 'polyhaven', id: 'studio_small_09', size: '2k', ground: true, turn: 30 };
  const w = applyOperations(createWorld('x'), [{ op: 'set_sky', picture: picture_ }]);
  assert.deepEqual(w.sky.picture, picture_);
  assert.deepEqual(validateWorld(w), []);
  assert.deepEqual(applyOperations(w, [{ op: 'set_sky', hour: 9 }]).sky.picture, picture_);
  assert.ok(!('picture' in applyOperations(w, [{ op: 'set_sky', picture: null }]).sky));
  assert.match(checkOperation({ op: 'set_sky', picture: { ...picture_, ground: 1 } }), /ground/);
  assert.match(checkOperation({ op: 'set_sky', picture: { ...picture_, id: '../x' } }), /Poly Haven/);
  assert.notEqual(checkOperation({ op: 'set_sky' }), null);
});
