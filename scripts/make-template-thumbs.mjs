// Makes the Templates catalogue pictures: site/editor/template-thumbs/<id>.webp, 480 x 300, and the list of ids in src/templatethumbs.mjs.
// Run by hand, never by CI or npm test:
//   npm ci && npm run build:site && (cd test/e2e && npm ci) && CHROME_PATH=/usr/bin/google-chrome node scripts/make-template-thumbs.mjs
// With ids after it, only those are drawn again. It serves site/ on this computer, opens the real page in headless Chrome and draws each template
// with the same code Scene Builder and View Maker use (src/worlddraw.mjs). Nothing goes over the internet and nothing random is used.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startServer } from '../test/e2e/server.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { buildCastPlan } from '../src/editor/shoot-panel.mjs';
import { createWorld } from '../src/world.mjs';
import { TEMPLATES, buildTemplate } from '../src/templates.mjs';

const root = new URL('../', import.meta.url);
const OUT = new URL('site/editor/template-thumbs/', root);
const WIDTH = 480, HEIGHT = 300, QUALITIES = [0.7, 0.6, 0.5, 0.4], TARGET_BYTES = 25 * 1024;
const ROOMS = ['Indoor', 'Office', 'Shops and cafes', 'Public rooms'];   // may have walls: look in through the open side

// Every entry as { id, type, category, world() | film() }. The catalogue when it exists, otherwise the eighteen starting templates.
async function catalogueEntries() {
  if (!existsSync(new URL('src/templatecatalog.mjs', root))) return Object.keys(TEMPLATES).map((id) => ({ id, type: 'place', category: '', world: () => buildTemplate(id) }));
  const C = await import(new URL('src/templatecatalog.mjs', root));
  const { entries, rejected } = C.catalogue();
  for (const r of rejected) console.warn(`left out of the catalogue: ${r.id}: ${r.reason}`);
  return entries.map((e) => (e.type === 'film' ? e : { id: e.id, type: e.type, category: e.category, world: () => C.worldFor(e) }));
}

// What the page needs to draw one entry, worked out here from src/ so it can never be out of date.
function job(e) {
  if (e.type === 'film') {
    const film = e.film();
    const items = [...film.items].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
    const shown = items.filter((i) => !film.tracks.find((t) => t.id === i.track)?.hidden);
    const card = shown.find((i) => i.track === 'titles') ?? shown[0] ?? items[0];
    const end = Math.max(1, ...items.map((i) => i.start + i.length));
    const shots = shown.filter((i) => i.track !== 'titles').map((i) => [i.start / end, i.length / end]);
    return { type: 'film', words: String(card?.text ?? card?.name ?? '').split('\n')[0].slice(0, 60), shots, seconds: Math.round(end / film.fps) };
  }
  const world = e.world() ?? createWorld();
  return { type: e.type, room: ROOMS.includes(e.category), scene: buildScene(world), plan: buildCastPlan(world) };
}

// Runs inside the page.
async function draw({ job: j, width, height, qualities, target }) {
  const save = (canvas) => {
    const out = document.createElement('canvas'); out.width = width; out.height = height;
    const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, width, height);
    let url = '';
    for (const q of qualities) { url = out.toDataURL('image/webp', q); if (url.length * 0.75 <= target) break; }
    return url;
  };
  if (j.type === 'film') {   // no 3D in a film layout: its first words over a strip showing how long each shot is
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const g = c.getContext('2d');
    g.fillStyle = '#F5F4ED'; g.fillRect(0, 0, width, height);
    g.fillStyle = '#3D3D3A'; g.fillRect(40, 30, 400, 180);
    g.fillStyle = '#FFFFFF'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 26px system-ui, sans-serif';
    g.fillText(j.words, width / 2, 120, 370);
    j.shots.forEach(([at, len], i) => { g.fillStyle = i % 2 ? '#E4A58D' : '#D97757'; g.fillRect(40 + at * 400 + 1, 232, Math.max(2, len * 400 - 2), 26); });
    g.fillStyle = '#73726C'; g.font = '16px system-ui, sans-serif'; g.fillText(`${j.seconds} seconds, ${j.shots.length} shots`, width / 2, 278);
    return { url: save(c) };
  }
  const THREE = await import('three');
  const { createWorldDraw } = await import(new URL('editor/src/worlddraw.mjs', document.baseURI).href);
  const { frameBox } = await import(new URL('editor/src/viewmaker.mjs', document.baseURI).href);
  const state = (window.__thumbs ??= (() => {
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1); renderer.setSize(width * 2, height * 2, false); renderer.setClearColor(0xffffff, 1);
    return { renderer, draw: createWorldDraw(THREE), faces: null };
  })());
  const { renderer, draw: d } = state;
  if (j.plan.some((e) => e.face)) {
    state.faces ??= (await import(new URL('editor/faces.js', document.baseURI).href)).createFaces();
    await state.faces.ensure();
  }
  const scene = new THREE.Scene(), group = new THREE.Group(), { hemi, sun } = d.makeLights(), owned = [];
  scene.add(hemi, sun, sun.target, group);
  d.itemsInto(group, j.scene.meshes);
  const terrain = j.scene.meshes.find((m) => m.type === 'terrain');
  if (terrain) group.add(d.terrainObject(terrain));
  for (const e of j.plan) {
    const { object, rig } = d.castObject(e, { own: (m) => { owned.push(m); return m; }, faces: state.faces });
    d.poseCast(e, object, rig, 0); group.add(object);
  }
  group.updateMatrixWorld(true);
  // Frame what stands up; flat ground, roads and water may run out of the picture.
  const boxes = group.children.filter((o) => !o.userData.ground).map((o) => new THREE.Box3().setFromObject(o)).filter((b) => !b.isEmpty());
  const all = new THREE.Box3(); for (const b of boxes) all.union(b);
  const tall = new THREE.Box3(); for (const b of boxes) if (b.max.y > 0.3) tall.union(b);
  let box = tall.isEmpty() ? all : tall;
  if (box.isEmpty()) box = new THREE.Box3(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 4, 10));
  const single = j.type !== 'place';
  let azimuth = single ? 28 : 34, elevation = single ? 12 : 30;
  if (j.room) {
    // How much of each side of the room is closed by something wall-like (thin, and higher than a table).
    const near = 0.8, sides = [[0, 'z', 'max', 'x'], [90, 'x', 'max', 'z'], [180, 'z', 'min', 'x'], [270, 'x', 'min', 'z']].map(([turn, axis, end, along]) => {
      let length = 0;
      for (const b of boxes) if (b.max.y - b.min.y > 1.5 && b.max[axis] - b.min[axis] < near && Math.abs(b[end][axis] - box[end][axis]) < near) length += b.max[along] - b.min[along];
      return { turn, closed: length / Math.max(0.1, box.max[along] - box.min[along]) };
    });
    if (sides.filter((s) => s.closed > 0.5).length >= 2) {
      const open = sides.reduce((a, b) => (b.closed < a.closed - 0.01 ? b : a));
      azimuth = open.turn + 18; elevation = 40;
    }
  }
  // Fit to the corners of each thing rather than of one big box, which would leave the picture mostly empty.
  const points = [];
  for (const b of boxes) if (tall.isEmpty() || b.max.y > 0.3) for (let n = 0; n < 8; n++) points.push([n & 1 ? b.max.x : b.min.x, n & 2 ? b.max.y : b.min.y, n & 4 ? b.max.z : b.min.z]);
  const fov = single ? 30 : 36, camera = new THREE.PerspectiveCamera(fov, width / height, 0.05, 5000);
  const view = frameBox({ min: box.min.toArray(), max: box.max.toArray() }, { fov, aspect: width / height, azimuth, elevation, margin: single ? 1.12 : 1.06, points });
  camera.position.set(...view.position); camera.lookAt(...view.target);
  d.applySky(j.scene.sky, { scene, sun, hemi, centre: box.getCenter(new THREE.Vector3()) });
  if (scene.fog) scene.fog.density = Math.min(scene.fog.density, 0.4 / view.distance);   // a small picture of a big place must not fade away
  renderer.render(scene, camera);
  const url = save(renderer.domElement);
  group.traverse((o) => o.material?.dispose?.());
  for (const m of owned) m.dispose();
  return { url };
}

// Rewrites the list from the pictures that are really there, keeping the file's opening comment.
function writeManifest() {
  const ids = readdirSync(OUT).map((n) => /^([a-z0-9_]+)\.webp$/.exec(n)?.[1]).filter(Boolean).sort();
  const file = new URL('src/templatethumbs.mjs', root);
  const head = readFileSync(file, 'utf8').split('export const')[0];
  writeFileSync(file, `${head}export const THUMB_IDS = Object.freeze([${ids.map((i) => `'${i}'`).join(', ')}]);\n`);
  return ids;
}

async function main() {
  const { chromium } = createRequire(new URL('test/e2e/package.json', root))('playwright-core');
  const all = await catalogueEntries(), only = process.argv.slice(2);
  const entries = only.length ? all.filter((e) => only.includes(e.id)) : all;
  mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: ['--no-sandbox'] });
  const started = Date.now();
  let total = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    page.on('pageerror', (e) => console.error(`page error: ${e.message}`));
    await page.addInitScript(() => { try { localStorage.setItem('syok-open-world:entered', '1'); } catch (e) { /* no storage */ } });
    await page.goto(`${server.url}#/library`, { waitUntil: 'load' });   // not Scene Builder, so its own view is not being drawn meanwhile
    for (const e of entries) {
      const { url } = await page.evaluate(draw, { job: job(e), width: WIDTH, height: HEIGHT, qualities: QUALITIES, target: TARGET_BYTES });
      if (!url.startsWith('data:image/webp;base64,')) throw new Error(`${e.id}: this browser did not make a WebP picture`);
      const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
      writeFileSync(new URL(`${e.id}.webp`, OUT), bytes);
      total += bytes.length;
      console.log(`${e.id}  ${(bytes.length / 1024).toFixed(1)} KB`);
    }
  } finally { await browser.close(); await server.close(); }
  if (!only.length) for (const n of readdirSync(OUT)) if (n.endsWith('.webp') && !all.some((e) => `${e.id}.webp` === n)) rmSync(new URL(n, OUT));
  const ids = writeManifest();
  const seconds = (Date.now() - started) / 1000;
  console.log(`${entries.length} pictures drawn, ${(total / 1024).toFixed(1)} KB, ${seconds.toFixed(1)} s (${(seconds / Math.max(1, entries.length)).toFixed(2)} s each). ${ids.length} listed in src/templatethumbs.mjs. Now run: npm run build:site`);
}
await main();
