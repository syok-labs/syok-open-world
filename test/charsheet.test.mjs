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

// ---- what a world keeps of a sheet ----
import { checkKeptSheet, withPicture, withoutPicture, usedPicture, sheetKindOf, startingLook, parseProps, nextPropId, MAX_PICTURES } from '../src/charsheet.mjs';
import { applyOperations } from '../src/ops.mjs';
import { validateWorld } from '../src/world.mjs';
import { buildTemplate } from '../src/templates.mjs';
import { castLooks } from '../src/look.mjs';

const kept = { look: 'red jacket', views: ['front', 'back'], seed: 7, pictures: [] };

test('a kept sheet: pictures go in front, the chosen one is used, removing it falls back', () => {
  let k = withPicture(kept, { clip: 'a', by: 'made by x' });
  k = withPicture(k, { link: 'https://example.com/b.png' });
  assert.equal(checkKeptSheet(k), null);
  assert.equal(usedPicture(k).link, 'https://example.com/b.png');
  assert.equal(usedPicture({ ...k, use: 'a' }).clip, 'a');
  assert.equal(usedPicture(withoutPicture(k, 'https://example.com/b.png')).clip, 'a');
  assert.equal(withoutPicture(withoutPicture(k, 'a'), 'https://example.com/b.png').use, undefined);
  for (let i = 0; i < MAX_PICTURES + 3; i++) k = withPicture(k, { clip: `c${i}` });
  assert.equal(k.pictures.length, MAX_PICTURES);
  for (const bad of [{ ...kept, extra: 1 }, { ...kept, views: [] }, { ...kept, pictures: [{ link: 'http://x.test/a.png' }] }, { ...kept, pictures: [{ clip: 'a', link: 'https://x.test/' }] }, { ...kept, use: 'nothing' }, null]) assert.equal(typeof checkKeptSheet(bad), 'string');
});

test('set_sheet saves a sheet on a cast member, is one operation, and null takes it away; old worlds are untouched', () => {
  const w = buildTemplate('seaside_town');
  const withCast = applyOperations(w, [{ op: 'add_cast', id: 'person-9', kind: 'person', position: [0, 0, 0] }, { op: 'add_cast', id: 'crowd-9', kind: 'crowd', count: 3, position: [5, 0, 0] }]);
  const op = { op: 'set_sheet', id: 'person-9', sheet: kept };
  assert.throws(() => applyOperations(withCast, [op]), /unknown operation/);   // internal: the typed words never reach it
  const after = applyOperations(withCast, [op], { internal: true });
  assert.deepEqual(after.layers.cast.items.find((m) => m.id === 'person-9').sheet, kept);
  assert.deepEqual(validateWorld(after).errors ?? [], []);
  const gone = applyOperations(after, [{ op: 'set_sheet', id: 'person-9', sheet: null }], { internal: true });
  assert.equal('sheet' in gone.layers.cast.items.find((m) => m.id === 'person-9'), false);
  assert.throws(() => applyOperations(withCast, [{ op: 'set_sheet', id: 'crowd-9', sheet: kept }], { internal: true }), /crowd/);
  assert.throws(() => applyOperations(withCast, [{ op: 'set_sheet', id: 'person-9', sheet: { ...kept, views: ['x'] } }], { internal: true }), /views/);
});

test('a new sheet starts from what the world knows', () => {
  const m = { id: 'person-1', kind: 'person', position: [0, 0, 0] };
  const look = startingLook(m, castLooks([{ ...m, look: { top: '#d62828', head: 'cap', headColour: '#23395b' } }]).get('person-1'));
  assert.match(look, /red top/); assert.match(look, /cap \(dark blue\)/);
  assert.equal(sheetKindOf({ kind: 'vehicle' }), 'prop'); assert.equal(sheetKindOf({ kind: 'crowd' }), null);
  assert.equal(nextPropId([{ id: 'prop-4' }]), 'prop-5');
  assert.deepEqual(parseProps('not json'), []);
  assert.equal(parseProps(JSON.stringify([{ id: 'prop-1', name: 'Lamp', ...kept }, { id: 'x', name: 'Bad', ...kept }])).length, 1);
});
