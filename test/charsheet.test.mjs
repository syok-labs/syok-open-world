import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCastMember } from '../src/cast.mjs';
import { validateSheet, makeSheet, buildSheetPrompt, SHEET_SOURCES, VIEWS } from '../src/charsheet.mjs';

const cast = [makeCastMember({ id: 'p1', kind: 'person', position: [0, 0, 0] }), makeCastMember({ id: 'v1', kind: 'vehicle', position: [5, 0, 0] })];
const base = { id: 's1', name: 'Mira', role: 'ferry captain', look: 'Tall woman, weathered yellow raincoat, short grey hair, brass whistle.', castIds: ['p1'] };

test('makeSheet fills defaults and validates against the cast', () => {
  const s = makeSheet(base, cast);
  assert.deepEqual([s.kind, s.views, s.seed, s.source], ['character', ['front', 'side', 'back'], 0, 'generated']);
  assert.equal(validateSheet(s, cast), null);
  assert.deepEqual(base.views, undefined, 'input is not changed');
});
test('sources and views are the stated sets', () => {
  assert.deepEqual(SHEET_SOURCES, ['generated', 'uploaded', 'hand_made']);
  for (const source of SHEET_SOURCES) assert.equal(validateSheet(makeSheet({ ...base, source })), null);
  assert.equal(VIEWS.length, 7);
});
test('validators give plain errors', () => {
  const bad = (o, re, c) => assert.match(validateSheet({ ...makeSheet(base), ...o }, c), re);
  bad({ id: '' }, /id/); bad({ name: ' ' }, /name/); bad({ name: 'a\nb' }, /name/); bad({ role: '' }, /role/);
  bad({ look: '' }, /look/); bad({ look: 'x'.repeat(601) }, /look/); bad({ views: [] }, /views/); bad({ views: ['left'] }, /views must be from/);
  bad({ views: ['front', 'front'] }, /repeat/); bad({ seed: -1 }, /seed/); bad({ seed: 1.5 }, /seed/); bad({ seed: 2 ** 32 }, /seed/);
  bad({ source: 'ai' }, /source/); bad({ kind: 'animal' }, /kind/); bad({ castIds: 'p1' }, /castIds/); bad({ castIds: ['p1', 'p1'] }, /repeat/);
  bad({ castIds: ['nope'] }, /no cast member "nope"/, cast);
  assert.match(validateSheet(null), /not an object/);
  assert.throws(() => makeSheet({ ...base, seed: -3 }), /seed/);
});
test('prompt is deterministic and exact', () => {
  const s = makeSheet({ ...base, seed: 42, views: ['front', 'side', 'back', 'face-closeup'] });
  const p = buildSheetPrompt(s);
  assert.equal(p, buildSheetPrompt({ ...s }));
  assert.equal(p, [
    'Reference sheet of one character: Mira, ferry captain.',
    'Look: Tall woman, weathered yellow raincoat, short grey hair, brass whistle.',
    'Show the same character in 4 views, side by side in this order: front view, side profile view, back view, face close-up.',
    'Plain neutral grey background, even soft lighting, full body visible in every view, identical proportions, colours and details in every view, no text, no logos, no extra people or objects.',
    'Seed: 42.'
  ].join('\n'));
});
test('prompt: prop wording, whitespace collapsed, different seed changes text, invalid throws', () => {
  const p = buildSheetPrompt(makeSheet({ ...base, kind: 'prop', look: 'Brass  lantern,\n  dented', views: ['top'], seed: 7 }));
  assert.match(p, /one prop: Mira/); assert.match(p, /Look: Brass lantern, dented\n/); assert.match(p, /in 1 view, .*: top-down view\./); assert.match(p, /Seed: 7\./);
  assert.notEqual(buildSheetPrompt(makeSheet({ ...base, seed: 1 })), buildSheetPrompt(makeSheet({ ...base, seed: 2 })));
  assert.throws(() => buildSheetPrompt({ ...base }), /views/);
});
