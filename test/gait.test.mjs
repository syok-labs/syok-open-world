// Animals move their own bodies while they walk a path (src/gait.mjs): legs, wings, tail, the whole snake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gaitOf, gaitAngles, wriggleAt, LEG_SWING } from '../src/gait.mjs';
import { buildKind } from '../src/kinds.mjs';
import { ANIMAL_KINDS } from '../src/kinds-animals.mjs';

const gait = (kind) => gaitOf(kind, buildKind(kind));
const kinds = Object.keys(ANIMAL_KINDS);

test('every animal has something that moves when it walks, and stands as built when it does not', () => {
  assert.ok(kinds.length >= 19);
  for (const kind of kinds) {
    const g = gait(kind);
    assert.ok(g, `${kind} has no gait`);
    const still = gaitAngles(g, { moving: false, speed: 0, t: 3.3, phase: 0.2 });
    assert.ok(Object.values(still).every((v) => v === 0), `${kind} moves while standing`);
    const moving = [0.11, 0.37, 0.71].map((t) => gaitAngles(g, { moving: true, speed: 1.4, t }));
    assert.ok(moving.some((a) => Object.values(a).some((v) => v !== 0)), `${kind} does not move while walking`);
    assert.deepEqual(gaitAngles(g, { moving: true, speed: 1.4, t: 0.37 }), moving[1], 'the same time, the same pose');
  }
});

test('four legs take turns when walking and go in diagonals when trotting; a rabbit hops', () => {
  const horse = gait('animal_horse'), at = (speed, t) => gaitAngles(horse, { moving: true, speed, t });
  assert.equal(horse.limbs.length, 4);
  const walk = at(1.2, 0.19), values = Object.values(walk);
  assert.equal(new Set(values.map((v) => v.toFixed(4))).size, 4, 'walking: no two legs together');
  assert.ok(values.every((v) => Math.abs(v) <= LEG_SWING));
  const trot = at(6, 0.19);
  assert.equal(trot['leg-fL'], trot['leg-bR']); assert.equal(trot['leg-fR'], trot['leg-bL']); assert.notEqual(trot['leg-fL'], trot['leg-fR']);
  const hop = gaitAngles(gait('animal_rabbit'), { moving: true, speed: 1, t: 0.13 });
  assert.equal(hop['leg-fL'], hop['leg-fR']); assert.equal(hop['leg-bL'], hop['leg-bR']); assert.notEqual(hop['leg-fL'], hop['leg-bL']);
});

test('birds flap both wings together, fish beat their tail, a dolphin beats it up and down, a snake bends along its body', () => {
  const bird = gaitAngles(gait('animal_bird'), { moving: true, speed: 4, t: 0.1 });
  assert.ok(Math.abs(bird.wingL) > 0.1); assert.equal(bird.wingL, -bird.wingR);
  assert.equal(gait('animal_fish').tail, 'side'); assert.equal(gait('animal_dolphin').tail, 'updown');
  assert.notEqual(gaitAngles(gait('animal_shark'), { moving: true, speed: 2, t: 0.1 }).tail, 0);
  const snake = gaitAngles(gait('animal_snake'), { moving: true, speed: 0.6, t: 0.4 });
  assert.ok(Math.sign(wriggleAt(snake.wriggle, -0.4)) !== Math.sign(wriggleAt(snake.wriggle, -0.02)), 'two places on the body bend opposite ways');
});
