import test from 'node:test';
import assert from 'node:assert/strict';
import {
  digSurface, digBoxes, shapeStrokes, rockAt, rockAtLocal, fieldOf, scaledDig, digIntent, toWorld, toLocal, validateDigItem, baseY,
  MAX_BLOCKS, MAX_STROKES, SIZE_MAX, DEFAULT_SIZE, CARVE, FILL, SHAPES,
} from '../src/dig.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations, OP_NAMES } from '../src/ops.mjs';
import { parseIntents, compileIntents, wants, places } from '../src/director.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { createNavmesh, planRoute, walkWorld } from '../src/navmesh.mjs';
import { bakeMotion } from '../src/physics.mjs';
import { createWalk, freeStart } from '../src/play.mjs';
import { runShotChecks } from '../src/shotchecks.mjs';
import { checkShots } from '../src/shotcheck.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { worldToFragment, fragmentToWorld } from '../src/share.mjs';
import * as core from '../site/vendor/recast/recast-core.mjs';
import wasm from '../site/vendor/recast/recast-navigation.wasm-compat.js';

const block = (extra = {}) => ({ id: 'dig-1', kind: 'dig_block', label: 'hand_made', position: [0, 0, 0], size: [...DEFAULT_SIZE], strokes: [], ...extra });
const worldWith = (...items) => { const w = createWorld(); w.layers.build.items.push(...items); return w; };
const internal = (w, ops) => applyOperations(w, ops, { internal: true });
const say = (w, sentence, context = {}) => {
  const intents = parseIntents(sentence, w);
  assert.ok(intents, `read without a model: ${sentence}`);
  const r = compileIntents(w, intents, { centre: { x: 0, z: 0 }, ...context });
  return { ...r, world: r.ok ? internal(w, r.ops) : w };
};
const rocks = (w) => w.layers.build.items.filter((i) => i.kind === 'dig_block');

// how often each edge is used, by the two directions it can be walked
function edges(s) {
  const both = new Map(), one = new Map();
  for (let t = 0; t < s.indices.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = s.indices[t + e], b = s.indices[t + ((e + 1) % 3)];
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    both.set(k, (both.get(k) ?? 0) + 1);
    one.set(`${a}_${b}`, (one.get(`${a}_${b}`) ?? 0) + 1);
  }
  return { both: [...both.values()], one: [...one.values()] };
}
const closed = (s, what) => {
  assert.ok(s.indices.length > 0, what);
  const e = edges(s);
  assert.ok(e.both.every((n) => n === 2), `${what}: every edge is shared by exactly two faces`);
  assert.ok(e.one.every((n) => n === 1), `${what}: the two faces run along it in opposite directions`);
};
const volume = ({ positions: P, indices }) => {
  let v = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => indices[t + i] * 3);
    v += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6;
  }
  return v;
};

test('a solid block is closed, faces the air and fills most of its box', () => {
  const s = digSurface(block());
  closed(s, 'solid block');
  const v = volume(s), box = DEFAULT_SIZE[0] * DEFAULT_SIZE[1] * DEFAULT_SIZE[2];
  assert.ok(v > box * 0.4 && v < box, `volume ${v} of ${box}`);
  for (let i = 0; i < s.positions.length; i += 3) assert.ok(s.positions[i + 1] >= -0.01 && s.positions[i + 1] <= DEFAULT_SIZE[1], 'nothing below its foot or above its top');
});

test('a carved ball inside the rock is a closed hollow of about that volume', () => {
  const whole = volume(digSurface(block())), ball = block({ strokes: [[CARVE, 2, 0, 3.5, 0]] });
  closed(digSurface(ball), 'ball hollow');
  const took = whole - volume(digSurface(ball)), real = (4 / 3) * Math.PI * 8;
  assert.ok(took > real * 0.75 && took < real * 1.25, `took ${took}, a ball of 2 m is ${real}`);
  assert.equal(rockAtLocal(ball, 0, 3.5, 0), false, 'the middle of the hollow is air');
  assert.equal(rockAtLocal(ball, 3.5, 3.5, 0), true, 'beside it is still rock');
});

test('fill puts rock back, and never outside the block', () => {
  const carved = block({ strokes: [[CARVE, 2, 0, 3, 0]] }), filled = block({ strokes: [[CARVE, 2, 0, 3, 0], [FILL, 2.5, 0, 3, 0]] });
  assert.equal(rockAtLocal(carved, 0, 3, 0), false);
  assert.equal(rockAtLocal(filled, 0, 3, 0), true);
  const out = digSurface(block({ strokes: [[FILL, 8, 0, 8, 0], [FILL, 8, 6, 2, 6]] }));
  closed(out, 'overfilled');
  for (let i = 0; i < out.positions.length; i += 3) assert.ok(Math.abs(out.positions[i]) <= 6.01 && Math.abs(out.positions[i + 2]) <= 6.01 && out.positions[i + 1] <= 8.01);
});

test('every ready shape is closed at the smallest, the usual and the largest size, and opens what it says', () => {
  for (const size of [[6, 4, 6], [...DEFAULT_SIZE], [...SIZE_MAX]]) for (const shape of Object.keys(SHAPES)) {
    const it = block({ size, strokes: shapeStrokes(shape, size) });
    assert.equal(validateDigItem(it), null);
    closed(digSurface(it), `${shape} ${size.join('x')}`);
  }
  const at = (shape, x, y, z) => rockAtLocal(block({ strokes: shapeStrokes(shape, DEFAULT_SIZE) }), x, y, z);
  assert.equal(at('cave', 0, 1.2, 5.4), false, 'the mouth is open');
  assert.equal(at('cave', 0, 1.2, 0), false, 'the hollow is open');
  assert.equal(at('cave', 0, 1.2, -4.8), true, 'the back is closed: one mouth only');
  assert.equal(at('cave', 0, 6, 0), true, 'there is a roof');
  for (let z = -6; z <= 6; z += 0.5) assert.equal(at('tunnel', 0, 1.2, z), false, `the tunnel is open at ${z}`);
  assert.equal(at('tunnel', 4.5, 1.2, 0), true);
  assert.equal(at('arch', 0, 1.5, 0), false, 'under the arch');
  assert.equal(at('arch', 0, 6.4, 0), true, 'the top of the arch');
  assert.equal(at('arch', 4.4, 1, 0), true, 'a leg');
  assert.equal(at('arch', -4.4, 1, 0), true, 'the other leg');
  // how far forward the rock reaches at a height, in the middle
  const front = (y) => { for (let z = 6; z > -6; z -= 0.25) if (at('overhang', 0, y, z)) return z; return -6; };
  assert.ok(front(6.25) - front(2) >= 1.75, `the top juts out ${front(6.25)} over the foot ${front(2)}`);
});

test('the same strokes give exactly the same numbers', () => {
  const strokes = [...shapeStrokes('cave', DEFAULT_SIZE), [CARVE, 1.25, -3, 5, 2, 1, 6.5, -2]];
  const a = digSurface(block({ strokes }));
  const first = JSON.stringify([a.positions, a.normals, a.indices, [...fieldOf(block({ strokes })).f]]);
  // push it out of every cache, then work it out again from a fresh copy
  for (let i = 0; i < 10; i++) digSurface(block({ strokes: [[CARVE, 1, i - 5, 2, 0]] }));
  for (const size of [[6, 4, 6], [7, 4, 6], [8, 4, 6], [9, 4, 6], [10, 4, 6]]) digSurface(block({ size }));
  const b = digSurface(block({ strokes: structuredClone(strokes) }));
  assert.notEqual(a, b, 'worked out again');
  assert.equal(JSON.stringify([b.positions, b.normals, b.indices, [...fieldOf(block({ strokes })).f]]), first);
});

test('turned blocks: world and block directions agree', () => {
  for (const rotationY of [0, 90, 180, 270, 37]) {
    const it = block({ position: [10, 2, -4], rotationY });
    const back = toLocal(it, ...toWorld(it, 1.5, 3, -2.5));
    [1.5, 3, -2.5].forEach((v, i) => assert.ok(Math.abs(back[i] - v) < 1e-9, `${rotationY}`));
  }
  const it = block({ position: [10, 0, 0], rotationY: 90, strokes: shapeStrokes('cave', DEFAULT_SIZE) });
  assert.equal(rockAt(worldWith(it), 15.4, 1.2, 0), null, 'the mouth looks along +x');
  assert.equal(rockAt(worldWith(it), 5.2, 1.2, 0)?.id, 'dig-1');
});

test('caps and checks: strokes, size, count, fields and layer', () => {
  const ok = worldWith(block());
  assert.deepEqual(validateWorld(ok), []);
  const bad = (change) => validateWorld(worldWith(block(change))).join(' ');
  assert.match(bad({ strokes: Array.from({ length: MAX_STROKES + 1 }, () => [0, 1, 0, 1, 0]) }), /at most 200 strokes/);
  assert.match(bad({ size: [40, 8, 12] }), /size must be/);
  assert.match(bad({ size: [12.5, 8, 12] }), /size must be/);
  assert.match(bad({ strokes: [[0, 50, 0, 1, 0]] }), /radius/);
  assert.match(bad({ strokes: [[0, 1, 0, 1]] }), /5 or 8 numbers/);
  assert.match(bad({ strokes: [[9, 1, 0, 1, 0]] }), /starts with/);
  assert.match(bad({ strokes: [[0, 1, 999, 1, 0]] }), /within/);
  assert.match(bad({ colour: 'red' }), /unknown field/);
  assert.match(validateWorld(worldWith(...Array.from({ length: MAX_BLOCKS + 1 }, (_, i) => block({ id: `dig-${i}` })))).join(' '), /at most 4 rock blocks/);
  const wrong = createWorld(); wrong.layers.events.items.push(block());
  assert.match(validateWorld(wrong).join(' '), /build layer/);
  assert.throws(() => internal(worldWith(block({ strokes: Array.from({ length: MAX_STROKES }, () => [0, 1, 0, 1, 0]) })), [{ op: 'set_dig', id: 'dig-1', add: [[0, 1, 0, 1, 0]] }]), /at most 200 strokes/);
  // the two operations are the page's own: the typed-words model is never offered them
  assert.ok(!OP_NAMES.includes('add_dig') && !OP_NAMES.includes('set_dig'));
  assert.throws(() => applyOperations(createWorld(), [{ op: 'add_dig', id: 'dig-1', position: [0, 0, 0], size: [12, 8, 12] }]));
});

test('old worlds load unchanged, and share links and saved text keep a rock block', async () => {
  const old = createWorld();
  const text = JSON.stringify(old);
  assert.deepEqual(validateWorld(old), []);
  assert.equal(JSON.stringify(old), text, 'checking adds nothing');
  const w = say(createWorld(), 'add a cave').world;
  assert.deepEqual(JSON.parse(JSON.stringify(w)).layers.build.items, w.layers.build.items);
  const link = await worldToFragment(w);
  assert.deepEqual((await fragmentToWorld(link)).layers.build.items, w.layers.build.items);
  const full = block({ strokes: Array.from({ length: MAX_STROKES }, (_, i) => [0, 1.25, -5.25 + (i % 7), 1.75, -4.5 + (i % 9), -4.25 + (i % 5), 2.25, -3.5 + (i % 11)]) });
  const per = JSON.stringify(full.strokes).length / MAX_STROKES;
  assert.ok(per < 48, `a stroke is about ${per} characters saved`);
});

test('a block stands on the lowest ground under it', () => {
  const w = createWorld();
  assert.equal(baseY(w, 0, 0, DEFAULT_SIZE), 0);
  const size = 41, heights = Array.from({ length: size * size }, (_, i) => (i % size) * 0.25);
  w.layers.ground.items.push({ id: 'terrain', kind: 'heightgrid', label: 'measured', position: [-20, 0, -20], size, cell: 1, heights, materials: Array(size * size).fill(0) });
  const y = baseY(w, 0, 0, DEFAULT_SIZE);
  assert.ok(y > 3.5 && y < 4, `lowest of the slope under it: ${y}`);
});

test('the sentences: each does the job with no model call, and says Dig', () => {
  let r = say(createWorld(), 'dig a cave');
  assert.equal(r.message, 'Dig added a rock block with a cave in the middle of your view.');
  assert.equal(rocks(r.world).length, 1);
  r = say(r.world, 'make the cave bigger');
  assert.match(r.message, /^Dig made the cave bigger/);
  assert.deepEqual(rocks(r.world)[0].size, [15, 10, 15]);
  r = say(r.world, 'dig a tunnel through the rock');
  assert.equal(r.message, 'Dig carved a tunnel into the rock block.');
  assert.equal(rocks(r.world).length, 1);
  r = say(r.world, 'fill the tunnel');
  assert.equal(r.message, 'Dig filled the tunnel.');
  assert.ok(rocks(r.world)[0].strokes.every((s) => s[0] === SHAPES.cave));
  r = say(r.world, 'remove the cave');
  assert.equal(r.message, 'Dig removed the rock block.');
  assert.equal(rocks(r.world).length, 0);
  for (const [sentence, shape] of [['make a rock arch by the beach', 'arch'], ['carve an overhang', 'overhang'], ['dig a tunnel', 'tunnel'], ['please carve the rock', 'cave'], ['can you hollow out a cave', 'cave']]) {
    const out = say(createWorld(), sentence);
    assert.match(out.message, /^Dig /, sentence);
    assert.ok(rocks(out.world)[0].strokes.some((s) => s[0] === SHAPES[shape]), sentence);
  }
  assert.equal(say(createWorld(), 'add a rock block').message, 'Dig added a rock block in the middle of your view.');
  for (const s of ['dig a cave', 'make a tunnel', 'carve an overhang']) assert.ok(wants(s, createWorld()), s);
});

test('a named place is used, an unknown one is said out loud', () => {
  const w = applyOperations(createWorld(), [{ op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [0, 0, 0] }]);
  const r = say(w, 'add a cave in the hill behind the house', { centre: { x: 30, z: 30 } });
  assert.equal(r.message, 'Dig added a rock block with a cave behind the house.');
  const [rock] = rocks(r.world);
  assert.ok(rock.position[2] < -8, `behind the house: ${rock.position}`);
  assert.match(say(w, 'make a rock arch by the beach').message, /middle of your view, because I could not find “beach”/);
  // the block is a thing other words can name
  assert.ok(places(r.world).some((p) => p.id === rock.id && p.loose.includes('cave') && p.label === 'rock block'));
});

test('ordinary build sentences are left alone', () => {
  const none = createWorld(), some = say(createWorld(), 'dig a cave').world;
  for (const s of ['add an arch', 'add a rock', 'add a house by the road', 'dig a pond', 'fill the pond', 'remove the arch', 'remove the rock', 'make the house bigger', 'add a mountain', 'make hills', 'remove the block', 'carve a pumpkin']) {
    assert.equal(digIntent(s, none), null, s);
    assert.equal(digIntent(s, some), null, s);
  }
  for (const s of ['remove the cave', 'fill the tunnel', 'make the cave bigger']) assert.equal(digIntent(s, none), null, `${s} with no rock in the world`);
});

test('bigger and smaller keep the shape, and stop at the limits', () => {
  const it = block({ strokes: shapeStrokes('tunnel', DEFAULT_SIZE) });
  const big = scaledDig(it, 1.25);
  assert.deepEqual(big.size, [15, 10, 15]);
  const grown = block(big);
  for (let z = -7.5; z <= 7.5; z += 0.5) assert.equal(rockAtLocal(grown, 0, 1.5, z), false);
  assert.equal(scaledDig(block({ size: [...SIZE_MAX] }), 1.25), null);
  assert.equal(scaledDig(block({ size: [6, 4, 6] }), 0.8), null);
});

test('the scene and the GLB carry it as triangles, turned as it stands', () => {
  const w = worldWith(block({ rotationY: 90, strokes: shapeStrokes('cave', DEFAULT_SIZE) }));
  const mesh = buildScene(w).meshes.find((m) => m.kind === 'dig_block');
  assert.equal(mesh.type, 'trimesh');
  assert.deepEqual(mesh.rotation, [0, 90, 0]);
  const part = sceneToGlbParts(buildScene(w)).find((p) => p.id === 'build/dig-1#0');
  assert.deepEqual(part.rotation, [0, 90, 0]);
  assert.ok(part.indices.length > 1000);
});

test('the level file carries it as boxes that leave the hollow open', () => {
  const w = worldWith(block({ strokes: shapeStrokes('tunnel', DEFAULT_SIZE) }));
  const r = levelManifest(w);
  assert.ok(r.ok);
  const boxes = r.manifest.colliders.filter((c) => c.source === 'build/dig-1');
  assert.ok(boxes.length > 4 && boxes.length < 200 && boxes.every((c) => c.approximate));
  const inBox = (x, y, z) => boxes.some((b) => Math.abs(x - b.center[0]) < b.size[0] / 2 && Math.abs(y - b.center[1]) < b.size[1] / 2 && Math.abs(z - b.center[2]) < b.size[2] / 2);
  for (let z = -5; z <= 5; z += 0.5) assert.equal(inBox(0.1, 1, z), false, `open at ${z}`);
  assert.equal(inBox(4.6, 1, 0.1), true);
  assert.equal(inBox(0.1, 5.5, 0.1), true, 'the roof');
});

test('walking: a route goes through a tunnel and never through the rock', async () => {
  await core.init(wasm);
  const route = async (strokes, from, to) => {
    const ww = walkWorld(worldWith(block({ strokes })));
    assert.ok(ww.solids.some((s) => s.id === 'dig-1' && s.noun === 'rock'));
    const r = planRoute(ww, [from, to], { mesh: (w, area) => createNavmesh(core, w, area) });
    assert.deepEqual(r.reasons, []);
    return r;
  };
  const inRock = (strokes, path) => {
    const it = block({ strokes });
    for (let i = 0; i + 1 < path.length; i++) for (let k = 0; k <= 20; k++) {
      const x = path[i][0] + ((path[i + 1][0] - path[i][0]) * k) / 20, z = path[i][1] + ((path[i + 1][1] - path[i][1]) * k) / 20;
      if (rockAtLocal(it, x, 1.2, z)) return [x, z];
    }
    return null;
  };
  const longest = (path) => Math.max(...path.map((p) => Math.abs(p[0])));
  const solid = await route([], [0, 12], [0, -12]);
  assert.ok(longest(solid.points) > 4, 'a solid block is walked round');
  assert.equal(inRock([], solid.points), null);
  const tunnel = shapeStrokes('tunnel', DEFAULT_SIZE), through = await route(tunnel, [0, 12], [0, -12]);
  assert.ok(longest(through.points) < 2, `straight through: ${JSON.stringify(through.points)}`);
  assert.equal(inRock(tunnel, through.points), null);
  const cave = shapeStrokes('cave', DEFAULT_SIZE), inside = await route(cave, [0, 12], [0, 0]);
  const end = inside.points[inside.points.length - 1];
  assert.ok(Math.hypot(end[0], end[1]) < 1, `into the cave: ${JSON.stringify(inside.points)}`);
  assert.equal(inRock(cave, inside.points), null);
});

test('falling: a ball comes to rest on top of the rock, and on the floor of a cave', async () => {
  const J = await (await import('../site/vendor/jolt/jolt-physics.wasm.js')).default();
  const drop = (strokes, from) => {
    const w = worldWith(block({ strokes }), { id: 'ball-1', kind: 'ball', label: 'hand_made', position: from, loose: true });
    const r = bakeMotion(J, w, 4);
    assert.ok(r.ok, r.message);
    const t = r.motion.tracks[0];
    return t.frames.slice(-7, -4);
  };
  const top = drop([], [0, 14, 0]);
  assert.ok(top[1] > 4, `it rests up on the rock: ${top}`);
  assert.equal(rockAtLocal(block(), top[0], top[1], top[2]), false);
  const cave = shapeStrokes('cave', DEFAULT_SIZE), floor = drop(cave, [0, 2.5, -1]);
  assert.ok(floor[1] > -0.1 && floor[1] < 2, `it rests on the floor inside: ${floor}`);
  assert.equal(rockAtLocal(block({ strokes: cave }), floor[0], floor[1] + 0.2, floor[2]), false);
});

test('shot checks: a camera in the rock is flagged, one in the hollow is not', () => {
  const cam = (z0, z1) => ({ id: 'cam-a', kind: 'camera', name: 'Cam A', label: 'hand_made', position: [0, 1.5, z0], hfov: 60, vfov: 36, sensorHeight: 20.25, sensorWidth: 36, aspect: 16 / 9, focalLength: 28, aperture: 'f/2.8', near: 0.1, far: 1000, interpolation: 'linear',
    keyframes: [{ t: 0, position: [0, 1.5, z0], target: [0, 1.5, -10], focalLength: 28 }, { t: 2, position: [0, 1.5, z1], target: [0, 1.5, -10], focalLength: 28 }] });
  const check = (strokes, z0, z1) => {
    const w = worldWith(block({ strokes }));
    w.layers.shoot.items.push(cam(z0, z1));
    w.layers.shoot.cuts = [{ camera: 'cam-a', start: 0, end: 2 }]; w.layers.shoot.duration = 2; w.layers.shoot.fps = 24;
    const rules = runShotChecks({ world: w, shot: { cameraId: 'cam-a', start: 0, end: 2 } });
    const bad = checkShots(w).find((r) => r.code === 'bad_shoot'); assert.equal(bad, undefined, bad?.message);
    return { rules: Object.fromEntries(rules.map((r) => [r.rule, r.ok])), codes: checkShots(w).map((r) => r.code) };
  };
  const solid = check([], 0, 0);
  assert.equal(solid.rules.camera_inside_solid, false);
  assert.ok(solid.codes.includes('camera_inside_rock'), solid.codes.join());
  const cave = shapeStrokes('cave', DEFAULT_SIZE), inside = check(cave, 1, 0);
  assert.equal(inside.rules.camera_inside_solid, true);
  assert.equal(inside.rules.path_through_geometry, true);
  assert.ok(!inside.codes.some((c) => c.endsWith('_rock')), inside.codes.join());
  const through = check([], 12, -12);
  assert.equal(through.rules.path_through_geometry, false);
});

test('play: a walker is stopped by the rock and walks right through a tunnel and into a cave', async () => {
  const J = await (await import('../site/vendor/jolt/jolt-physics.wasm.js')).default();
  // from the front (+z), walking towards -z for `seconds`
  const walk = (strokes, seconds, x = 0) => {
    const w = worldWith(block({ strokes }));
    const walker = createWalk(J, w, { x, z: 10, yaw: 0 });
    let feet = walker.feet(), inRock = 0;
    for (let i = 0; i < seconds * 10; i++) {
      feet = walker.advance({ forward: 1, yaw: 0 }, 0.1);
      if (rockAt(w, feet[0], feet[1] + 1, feet[2])) inRock++;
    }
    walker.dispose();
    return { feet, inRock };
  };
  const solid = walk([], 6);
  assert.ok(solid.feet[2] > 4, `stopped at the face of the rock: ${solid.feet}`);
  assert.equal(solid.inRock, 0);
  const tunnel = walk(shapeStrokes('tunnel', DEFAULT_SIZE), 7);
  assert.ok(tunnel.feet[2] < -8, `out of the far end: ${tunnel.feet}`);
  assert.equal(tunnel.inRock, 0);
  assert.ok(tunnel.feet[1] < 1, 'on the floor, not over the top');
  const cave = walk(shapeStrokes('cave', DEFAULT_SIZE), 7);
  assert.ok(cave.feet[2] > -5 && cave.feet[2] < 1, `deep in the cave, stopped by its back: ${cave.feet}`);
  assert.equal(cave.inRock, 0);
  const free = freeStart(worldWith(block()), 0, 0, 0);
  assert.equal(rockAt(worldWith(block()), free.x, 1, free.z), null, 'play never starts inside the rock');
});

test('adding strokes one at a time gives exactly the numbers of working them all out at once', () => {
  const size = [9, 5, 11], strokes = [...shapeStrokes('cave', size), [CARVE, 1.5, -2, 4, 1], [FILL, 2, 0, 1, 0], [CARVE, 1, 3, 2, -3, -3, 2, 3]];
  const numbers = (list) => JSON.stringify([...fieldOf(block({ size, strokes: list })).f]);
  const atOnce = numbers(strokes);
  // forget everything about this size, then build the same list up stroke by stroke
  for (let i = 0; i < 8; i++) fieldOf(block({ size: [6 + i, 4, 6] }));
  let last;
  for (let n = 0; n <= strokes.length; n++) last = numbers(strokes.slice(0, n));
  assert.equal(last, atOnce);
});
