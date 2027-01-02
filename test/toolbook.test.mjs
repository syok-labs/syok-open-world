// The tool book, the picker, and the rule that every static control carries a description. Rules: docs/tool-book.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TOOLS_BOOK, toolById, toolForRoute, publicTools, EFFECTS, EFFECT_WORDS, strictestEffect } from '../src/toolbook.mjs';
import { pickTool, openedMessage, withPicker, stem } from '../src/toolpick.mjs';
import { ROUTES } from '../src/editor/frame.mjs';
import { OP_NAMES } from '../src/ops.mjs';
import { createAgentApi } from '../src/agentapi.mjs';

const words = (s) => s.trim().split(/\s+/).length;
const sentenceOk = (s) => typeof s === 'string' && s.endsWith('.') && words(s) >= 3 && words(s) <= 20;

test('every entry has the full shape, a unique id and plain sentences', () => {
  const ids = new Set();
  for (const t of TOOLS_BOOK) {
    assert.deepEqual(Object.keys(t).sort(), ['asks', 'auto', 'does', 'effect', 'id', 'name', 'ops', 'spends', 'tip', 'where'], t.id);   // updated: every entry now says what it can do to the world
    assert.match(t.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(!ids.has(t.id), 'duplicate id ' + t.id); ids.add(t.id);
    assert.ok(t.name.length > 1, t.id);
    assert.ok(sentenceOk(t.tip), `${t.id} tip: ${t.tip}`);
    assert.ok(t.does.endsWith('.'), `${t.id} does`);
    assert.ok(Array.isArray(t.asks) && t.asks.length >= 3, `${t.id} needs at least three phrases`);
    assert.equal(typeof t.auto, 'string');
    assert.equal(typeof t.spends, 'boolean');
  }
});

test('every route exists, every page has an entry, and every op named exists', () => {
  for (const t of TOOLS_BOOK) {
    assert.ok(ROUTES.includes(t.where.route), `${t.id}: unknown route ${t.where.route}`);
    for (const op of t.ops) assert.ok(OP_NAMES.includes(op), `${t.id}: unknown op ${op}`);
  }
  for (const r of ROUTES) assert.ok(toolForRoute(r), 'no tool book entry for the page ' + r);
});

test('every control named in the book is in the page markup or made by an editor file', () => {
  const dir = new URL('../site/', import.meta.url);
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  const js = ['weather-view', 'panels', 'area-panel', 'cities-box', 'interiors-panel', 'captured-panel', 'bible-panel', 'glbimport-panel', 'effects-panel', 'picture-panel', 'shoot-panel', 'actions-panel', 'director-panel', 'camrig-panel', 'multicam-panel', 'phonecam-panel', 'live-panel', 'film-panel', 'sound-panel', 'filmsound-panel', 'share-panel', 'storage-panel', 'live-chat', 'recorder', 'settings-panel', 'talk-panel', 'page-film-editor', 'sky-photo', 'picturemesh-box', 'page-view-maker']
    .map((f) => readFileSync(new URL(`editor/${f}.js`, dir), 'utf8')).join('\n');
  for (const t of TOOLS_BOOK) if (t.where.control) assert.ok(html.includes(`id="${t.where.control}"`) || js.includes(`'${t.where.control}'`), `${t.id}: no control #${t.where.control}`);
});

// [sentence, tool id]
const REACH = [
  ['describe a new movement', 'person-make-move'], ['make a new movement with AI', 'person-make-move'],
  ['export a model with far copies', 'export'],
  ['make a photo of this', 'photo-picture'], ['take a photo picture', 'photo-picture'], ['make a photo picture', 'photo-picture'], ['make this look like a photograph', 'photo-picture'], ['photograph my world', 'photo-picture'],
  ['make a reference sheet', 'reference-sheet'], ['make a character sheet', 'reference-sheet'], ['prop reference sheet', 'reference-sheet'],
  ['give me a real sky', 'free-assets'], ['find a wooden table', 'free-assets'], ['make the road cobblestone', 'free-assets'], ['free assets', 'free-assets'], ['poly haven', 'free-assets'],
  ['save my world to my storage', 'my-storage'], ['keep my world in the cloud', 'my-storage'], ['open a world from my storage', 'my-storage'], ['back up my world', 'my-storage'],
  ['show me what you changed', 'logbook'], ['what did you change', 'logbook'], ['open the logbook', 'logbook'],
  ['relief view', 'relief'], ['show the relief', 'relief'], ['show the hills', 'relief'], ['show contour lines', 'relief'], ['show how high the ground is', 'relief'],
  ['change the look', 'look'], ['turn on shadows', 'look'], ['make it prettier', 'look'],
  ['open the scene builder', 'scene-builder'], ['go back to my world', 'scene-builder'], ['build a world', 'scene-builder'],
  ['open the view maker', 'view-maker'], ['get new views of a place', 'view-maker'],
  ['turn photos into a 3D place', 'place-from-photos'], ['turn my photos into 3d', 'place-from-photos'], ['make a 3d place from a video', 'place-from-photos'],
  ['make a 3d place from one picture', 'place-from-picture'], ['walk into my picture', 'place-from-picture'],
  ['step into my photo', 'step-in'], ['walk into this picture', 'step-in'], ['fill the gaps in my photo place', 'step-in'],
  ['make a 3d place from words', 'place-from-words'], ['describe a place and walk into it', 'place-from-words'],
  ['see my world from above', 'layout-builder'], ['draw a floor plan', 'layout-builder'], ['open layout builder', 'layout-builder'],
  ['make a picture of this', 'picture-maker'], ['draw me a picture', 'picture-maker'], ['Can you make an image?', 'picture-maker'],
  ['relight the scene', 'lighting'], ['change the lighting', 'lighting'], ['please add a spotlight', 'lighting'],
  ['make a mesh from my scan', 'mesh-maker'], ['open the mesh maker', 'mesh-maker'],
  ['view a splat file', 'splat-viewer'], ['open my 3d scan', 'splat-viewer'],
  ['cut my clips into a film', 'film-editor'], ['edit my video', 'film-editor'], ['join my clips', 'film-editor'],
  ['show my library', 'library'], ['where are my videos', 'library'],
  ['show my activity', 'activity'], ['which jobs failed', 'activity'],
  ['connect a web service', 'connectors'], ['add an MCP server', 'connectors'], ['connect another app', 'connectors'],
  ['change the settings', 'settings'], ['turn off animations', 'settings'],
  ['show the api docs', 'developer'], ['open the developer pages', 'developer'],
  ['walking map', 'walking-routes'], ['show where people can walk', 'walking-routes'], ['make her walk around the house', 'walking-routes'],
  ['where do i type', 'words-box'], ['open the words box', 'words-box'],
  ['i want to speak', 'talk'], ['use my voice', 'talk'],
  ['show me templates', 'templates'], ['open templates', 'templates'],
  ['terrain tools', 'terrain'], ['show the ground brush', 'terrain'],
  ['ask the ai to look at the picture', 'look-ai'], ['attach a document', 'attach'],
  ['change the weather', 'weather'], ['weather settings', 'weather'],
  ['stand things in the photo', 'sky-photo'], ['turn the sky photo', 'sky-photo'], ['remove the sky photo', 'sky-photo'],
  ['load a real place', 'area'], ['find a street', 'area'],
  ['show the aerial photo', 'aerial-photo'], ['turn off the aerial photo', 'aerial-photo'], ['put the air photo on the ground', 'aerial-photo'],
  ['add windows to the buildings', 'building-fronts'], ['show windows and doors on the buildings', 'building-fronts'], ['put shops on the buildings', 'building-fronts'], ['hide the windows on the buildings', 'building-fronts'], ['make the map buildings plain', 'building-fronts'], ['remove the shopfronts', 'building-fronts'],
  ['draw my area on the map', 'draw-area'], ['draw a shape on the map', 'draw-area'],
  ['about this place', 'about-place'], ['where is this map from', 'about-place'], ['copy the map credits', 'about-place'],
  ['jump to a city', 'city-jump'], ['search for a city', 'city-jump'],
  ['find a place by name', 'place-search'], ['search for a place', 'place-search'], ['find an address', 'place-search'], ['find a landmark', 'place-search'],
  ['furnish a room', 'interiors'],
  ['add my scan to the world', 'captured'],
  ['open the story bible', 'story-bible'],
  ['open my brief', 'my-brief'], ['what must stay', 'my-brief'],
  ['check my world', 'world-check'], ['is my world ready', 'world-check'], ['is my world ready to film?', 'world-check'],
  ['hear the effects', 'effects'], ['play effect sounds', 'effects'], ['add fire', 'effects'], ['make an explosion', 'effects'], ['add a campfire', 'effects'], ['open effects', 'effects'], ['smoke', 'effects'],
  ['open dig', 'dig'], ['dig a cave', 'dig'], ['make a tunnel', 'dig'], ['carve the rock', 'dig'],
  ['bring in a model', 'glb-import'], ['import my glb', 'glb-import'],
  ['start from a picture', 'start-picture'], ['build from a photo', 'start-picture'],
  ['show the cast', 'cast'], ['draw a walking route', 'cast'],
  ['write what people do', 'people-actions'], ['name the people', 'people-actions'],
  ['open the director', 'director'], ['direct my scene', 'director'],
  ['camera shake settings', 'camera-feel'], ['make the camera steady', 'camera-feel'],
  ['turn on gravity', 'falling'], ['add physics', 'falling'],
  ['walk around my scene', 'play'], ['first person view', 'play'], ['explore it on foot', 'play'],
  ['make the tail move', 'sway'], ['sway settings', 'sway'], ['make it less floppy', 'sway'], ['turn off sway', 'sway'],
  ['change clothes', 'clothes-and-hair'], ['dress my person', 'clothes-and-hair'], ['clothes and hair', 'clothes-and-hair'],
  ['show all cameras at once', 'multicam'], ['switch between cameras', 'multicam'],
  ['record a video', 'record'], ['record a clip', 'record'],
  ['use my phone as a camera', 'phone-camera'], ['connect my phone', 'phone-camera'],
  ['invite a friend', 'live-link'], ['build with friends', 'live-link'],
  ['make it real', 'film-shots'],
  ['add sound cues', 'sound-cues'],
  ['add voices to my film', 'film-sound'], ['add music to my video', 'film-sound'],
  ['share my world', 'share'], ['make a share link', 'share'],
  ['export to godot', 'export'], ['download a glb', 'export'],
  ['check the look', 'look-check'], ['what looks fake', 'look-check'], ['why does it look fake', 'look-check'], ['fix what looks fake', 'look-check'], ['make it less fake', 'look-check'],
  ['make a 3D model from this picture', 'picture-model'], ['turn my picture into a 3d model', 'picture-model'], ['make a model from a picture', 'picture-model'],
  ['add a real object', 'real-thing'], ['bring in a real object', 'real-thing'],
  ['add something from the community', 'community-thing'], ['add a shared thing', 'community-thing'], ['community things', 'community-thing'],
  ['open the fab tab', 'fab'], ['find a megascans rock', 'fab'],   // updated: the Fab tab
  ['what can you do', 'what-can-i-do'], ['what tools are there', 'what-can-i-do'], ['help', 'what-can-i-do'], ['What can I do here?', 'what-can-i-do'],
  ['walk the camera down a street', 'street-camera'],
  ['save the captured place', 'save-scan'], ['export my scan as ply', 'save-scan'],
  ['view replay', 'view-replay'], ['replay how i built it', 'view-replay'],
  ['system status', 'system-status'], ['is everything working', 'system-status'],
  ['how do i duplicate something', 'duplicate'], ['copy an object', 'duplicate'],
  ['lay a video over the view', 'match-by-eye'], ['match a shot by eye', 'match-by-eye'], ['speed up my clip', 'film-editor'], ['cross dissolve two clips', 'film-editor'], ['set a spending limit', 'spending-cap'],
  ['make my person sit', 'person-act'], ['person movements', 'person-act'],
  ['use my own 3d person', 'person-own-model'], ['back to the simple figure', 'person-own-model'],
];

test('every entry says truthfully what it can do to the world', () => {
  for (const t of TOOLS_BOOK) {
    assert.ok(EFFECTS.includes(t.effect), `${t.id}: effect ${t.effect}`);
    assert.ok(EFFECT_WORDS[t.effect].word && sentenceOk(EFFECT_WORDS[t.effect].tip), t.id);
    if (t.ops.some((op) => op.startsWith('remove_'))) assert.equal(t.effect, 'removes', `${t.id} can remove things`);
    if (t.ops.length) assert.notEqual(t.effect, 'reads', `${t.id} runs operations`);
  }
  assert.equal(toolById('logbook').effect, 'reads');
  assert.equal(toolById('what-can-i-do').effect, 'reads');
});
test('a tool that runs other tools takes the strictest effect of anything it can run', () => {
  assert.equal(strictestEffect(['reads']), 'reads'); assert.equal(strictestEffect(['reads', 'changes']), 'changes');
  assert.equal(strictestEffect(['removes', 'reads', 'changes']), 'removes'); assert.equal(strictestEffect([]), 'reads');
  const all = strictestEffect(TOOLS_BOOK.map((t) => t.effect));
  for (const id of ['words-box', 'talk']) assert.equal(toolById(id).effect, all, id);
  for (const t of publicTools()) assert.ok(EFFECTS.includes(t.effect), t.name);
});

test('plain sentences reach their tool', () => {
  assert.ok(REACH.length >= 60);
  for (const [sentence, id] of REACH) assert.equal(pickTool(sentence)?.tool.id, id, sentence);
  for (const t of TOOLS_BOOK) assert.ok(REACH.some(([, id]) => id === t.id), `${t.id}: no test sentence reaches it`);
});

const BUILD = [
  'add a house by the road', 'add an arch', 'add a rock by the house', 'dig a pond', 'add a cabin by the hill', 'put a lighthouse on the left', 'make hills', 'add a camera', 'add three people walking to the market', 'remove the tree',
  'make it night', 'add a red car', 'move the boat closer to the pier', 'turn the house around', 'build a seaside town with a lighthouse', 'make the road wider',
  'add wind and rain', 'follow her with a handheld camera', 'give me a sunny beach', 'put a table and two chairs on the patio', 'add a bridge over the river',
  'delete all the cars', 'make the building taller', 'add ten trees along the street', 'a fisherman mends a net', 'paint the wall blue', 'add a fire near the tent',
  'make her walk to the door', 'place a bench facing the sea', 'add a second floor', 'lower the hill behind the house', 'name the tall man Sam',
  'add a shop with a sign that says bread', 'show a dog running across the park', 'a picture frame hangs on the wall', 'add a phone box on the corner',
  'put a film poster on the cinema wall', 'add a library building next to the school', 'make the weather stormy and add waves',
];

test('ordinary build sentences reach no tool', () => {
  assert.ok(BUILD.length >= 25);
  for (const s of BUILD) assert.equal(pickTool(s), null, s);
  assert.equal(pickTool(''), null); assert.equal(pickTool(null), null); assert.equal(pickTool('make a picture '.repeat(10)), null);
});

test('the page you are on is never opened again, and words are matched by their stem', () => {
  assert.equal(pickTool('open the film editor', { route: 'film-editor' }), null);
  assert.equal(pickTool('open the film editor')?.tool.id, 'film-editor');
  assert.equal(stem('cutting'), stem('cuts')); assert.equal(stem('making'), stem('make'));
});

const fakeWords = (handled = () => false) => {
  const sent = [], subs = new Set();
  return { sent, voiceSupported: false, state: () => ({ phase: 'idle' }), subscribe(f) { subs.add(f); return () => subs.delete(f); }, listen() {}, handles: handled, submit(s) { sent.push(s); return Promise.resolve({ ok: true }); } };
};

test('the picker in front of the words box opens and says, and passes everything else on unchanged', async () => {
  const ctl = fakeWords(), opened = [], seen = [];
  const w = withPicker(ctl, { route: () => 'scene-builder', open: (tool, s) => opened.push([tool.id, s]) });
  w.subscribe((st) => seen.push(st));
  await w.submit('relight the scene');
  assert.deepEqual(opened, [['lighting', 'relight the scene']]);
  assert.equal(seen[0].message, openedMessage(toolById('lighting')));
  assert.match(seen[0].message, /^Opened Lighting: .+\.$/);
  assert.deepEqual(ctl.sent, []);
  await w.submit('add a house by the road');
  assert.deepEqual(ctl.sent, ['add a house by the road']);
  assert.equal(opened.length, 1);
});

test('a sentence the director already does is left to the director', async () => {
  const ctl = fakeWords(() => true), opened = [];
  await withPicker(ctl, { route: () => 'scene-builder', open: (t) => opened.push(t) }).submit('direct my scene');
  assert.deepEqual(ctl.sent, ['direct my scene']); assert.equal(opened.length, 0);
});

test('outside agents can read names, hover sentences and phrases, and nothing else', () => {
  for (const t of publicTools()) assert.deepEqual(Object.keys(t).sort(), ['asks', 'effect', 'name', 'tip']);   // updated: the AI is told each tool's effect
  const api = createAgentApi({ app: { toolBook: publicTools() } });
  const d = api.call('describe');
  assert.equal(d.tools.length, TOOLS_BOOK.length);
  assert.ok(!/token|secret|password|bearer|authorization|api[-_]?key|endpoint|workers\.dev|SyokOpenWorldBridge/i.test(JSON.stringify(d.tools)));
  assert.deepEqual(createAgentApi({ app: {} }).call('describe').tools, []);
});

test('every static control in the two pages has a description', () => {
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const html = read('../site/index.html') + read('../site/editor/phone.html');
  const tags = [...html.matchAll(/<(button|select|textarea|summary|input|a)\b([^<>]*)>/g)].filter(([, tag, attrs]) =>
    !(tag === 'input' && /type="hidden"/.test(attrs)) && !(tag === 'a' && !/\bhref=|\bid=/.test(attrs)));
  assert.ok(tags.length > 60, 'found ' + tags.length);
  const missing = tags.filter(([, , attrs]) => { const m = /data-tip="([^"]*)"/.exec(attrs); return !m || !sentenceOk(m[1]); }).map((m) => m[0]);
  assert.deepEqual(missing, []);
});
