import test from 'node:test';
import { H3_CLIP_HOSTS } from '../src/filmsend-h3.mjs';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { closure, ENTRY, TARGET } from '../scripts/build-site.mjs';
import { HOSTS } from '../src/mapplan.mjs';
import { CONNECT_HOSTS as ASSET_HOSTS } from '../src/polyhaven.mjs';
import { CONNECT_HOSTS as SKETCHFAB_HOSTS } from '../src/sketchfab.mjs';
import { THUMB_IDS } from '../src/templatethumbs.mjs';
const dir = new URL('../site/', import.meta.url);
const repo = new URL('../', import.meta.url);
const files = ['bridge.js', 'index.html', 'site.css', 'site.js', 'syok-header-adapter.js'];
const read = (f) => readFileSync(new URL(f, dir), 'utf8');
const walk = (rel) => readdirSync(new URL(rel, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(rel + e.name + '/') : [rel + e.name])).sort();
const everything = walk('');
const vendorFiles = everything.filter((f) => f.startsWith('vendor/'));
// (the Templates pictures are binary images, not text, so the text rules skip them; the listing test below checks each one is a listed WebP)
// updated: the recorded sounds (editor/sounds/*.mp3) are binary too; test/soundreal.test.mjs checks each one is listed in sounds.json, is an MP3 and holds no address. sounds.json itself stays under the text rules.
// updated: editor/fronts/parts.bin (the shapes of building front parts, numbers only) is binary too; test/frontkit.test.mjs checks that every byte of it is a
// corner or a triangle that parts.json names, so it can hide nothing. parts.json and the licence beside it stay under the text rules.
const ours = everything.filter((f) => !f.startsWith('vendor/') && f !== 'editor/fronts/parts.bin' /* updated */ && !/^editor\/template-thumbs\/[a-z0-9_]+\.webp$/.test(f) && !/^editor\/sounds\/[a-z0-9-]+\.mp3$/.test(f));   // every shipped file except pinned third-party code
const copies = everything.filter((f) => f.startsWith('editor/src/'));
const all = () => files.map(read).join('\n');
/* updated: the Scene Builder seam. Each package lists every file it adds to site/editor/ inside its own block only; the list is used below in the exact
   file listing, the no-network list and editor.js's import allow-list (no assertion loosened). */
const SEAM_FILES = [
  // package P9a: visible weather, build from a picture
  'weather-view.js',
  'picture-panel.js',
  // keep and share: world files with everything, the person's own storage (kept-download.js, which downloads, is listed apart)
  'bundle-actions.js', 'storage-panel.js', 'live-chat.js', 'live-files.js',

  // seam P1 begin
  'actions-panel.js',
  // seam P1 end

  // seam P2 begin
  'director-panel.js',
  // seam P2 end

  // seam P3 begin
  'multicam-panel.js',
  // seam P3 end

  // seam P4 begin
  'camrig-panel.js',
  // seam P4 end

  // seam P5 begin
  'glbimport-panel.js',
  // seam P5 end

  // seam P8 begin
  'filmsound-panel.js', 'soundmake-render.js',
  // seam P8 end

  // plan item 9: talk to build
  'talk-panel.js',
  // seam P9b begin
  'live-panel.js',
  'phone-page.js',
  'phone.html',
  'phonecam-panel.js',
  // seam P9b end

  // effects picker: the panel, the effects in the view and recording, and the player for sample and own effect files
  'effects-panel.js', 'effects-view.js', 'effects-runtime.js',
  // dig
  'dig-panel.js',

  // find a place by name
  'place-box.js',

  // walking routes (Recast): loads the pinned library on first use
  'walking.js',

  // falling and colliding
  'physics-panel.js',
  'play-panel.js',

  // sway: the slider and the wind (sway-view), and the loose pieces of imported models (sway-model)
  'sway-view.js', 'sway-model.js',

  // the Look: the drawing pipeline and the list of picture passes
  'finish.js', 'finish-scene.js', 'finish-film.js', 'finish-passes.js', 'finish-light.js',

  // the Look check box
  'lookcheck-panel.js',

  // the free assets from Poly Haven: the shelf, things, and materials on surfaces
  'assets-service.js', 'assets-actions.js', 'assets-panel.js', 'assets-panel.css', 'assets-things.js', 'assets-material.js',

  // updated: free models from Sketchfab (hidden until its client ID is filled in) add three editor files (no assertion loosened)
  'sketchfab-service.js', 'sketchfab-panel.js', 'sketchfab-things.js',

  // tool book begin: hover descriptions and the tool opener
  'tip.js', 'toolopen.js',
  // tool book end

  // updated: "Make a model from a picture" adds one editor file (no assertion loosened)
  'picturemesh-box.js',

  // updated: System status (account menu) adds one editor file (no assertion loosened)
  'status-sheet.js',
];
const URL_RE = /(?:https?:)?\/\/[^\s"')<>]+/g;
const CSP_META = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/;

/* updated: the movement data (Quaternius, CC0) and its copied notice are data, not code: the URL rule skips that folder and the test below pins every file in it by SHA-256 (no assertion loosened). */
/* updated: the model with far copies adds the pinned meshoptimizer 1.3.0 simplifier and its licence to the exact vendor list (no assertion loosened). */
/* updated: the Look adds nine unchanged three.js 0.188.0 addon files (the picture passes and their shaders) to the exact vendor list below (no assertion loosened). */
/* updated: the Effects picker adds effects-panel.js, effects-view.js and effects-runtime.js (SEAM_FILES) and the pinned Effekseer 1.80.8 files to the exact vendor list (no assertion loosened). */
/* updated: entrygate.js added to the exact site/editor file listing below, and to the no-network check list further down (no assertion loosened). */
/* updated: the Lighting page adds five unchanged three.js 0.188.0 addon files (model loader and area-light tables) to the exact vendor list below (no assertion loosened). */
/* updated: the clip library adds clip-keeper.js, clipstore.js and media-probe.js, and the Film Editor adds its page and film-draw, film-sound, film-player and film-export.js, to the exact site/editor listing (no assertion loosened). */
/* updated: Photo picture adds photo-picture.js, photo-copy.js and photo-sky.js to the exact site/editor listing and the pinned path tracer bundle and its licence to the exact vendor list (no assertion loosened). */
test('site files exist and nothing unexpected ships', () => {
  for (const f of files) assert.ok(existsSync(new URL(f, dir)), f);
  assert.deepEqual(readdirSync(dir).sort(), [...files, 'data', 'editor', 'vendor', 'sketchfab-signin.html', 'sketchfab-signin.js' /* updated: where Sketchfab sends a person back */].sort());
  // updated: the Atlas-frame build adds frame.js, viewtools.js and one page-<route>.js/.css pair per route.
  // updated: the film package adds ai-mark.js (the "made with AI" mark), overlay-panel.js (match a shot by eye) and spend-gate.js (monthly limit).
  assert.deepEqual(readdirSync(new URL('editor/', dir)).sort(), ['sounds' /* updated: the recorded sounds; test/soundreal.test.mjs pins the folder to the list in sounds.json */, 'effects-sound.js', 'person-model.js', 'person-worker.js' /* updated: imported people that can be posed */, 'person-cast.js', 'person-pick.js' /* updated: a cast person drawn as your own 3D model */, 'act-panel.js' /* updated: What should this person do? */,  'effects-thumbs.js', 'front-kit.js' /* updated: fetches the building front parts; its exact test is further below */, 'frame.js', 'viewtools.js', 'ai-mark.js', 'overlay-panel.js', 'spend-gate.js', 'clip-keeper.js', 'clipstore.js', 'media-probe.js', 'film-draw.js', 'film-sound.js', 'film-player.js', 'film-export.js', ...['view-maker', 'layout-builder', 'picture-maker', 'lighting', 'mesh-maker', 'splat-viewer', 'film-editor', 'library', 'templates', 'activity', 'connectors', 'settings', 'developer'].flatMap((r) => [`page-${r}.js`, `page-${r}.css`]), 'agent-panel.js', 'keepclear.js', 'area-panel.js', 'audio-length.js', 'bible-panel.js', 'brief-offer.js', 'worldcheck-panel.js', 'captured-panel.js', 'cities-box.js', 'clarify-panel.js', 'clip-reader.js', 'docread.js', 'edit-export.js', 'editor.js', 'entrygate.js', 'faces.js', 'film-depth.js', 'film-frames.js', 'film-h3.js', 'film-library.js', 'film-panel.js', 'front-door.js', 'guide.js', 'sky-photo.js', 'interiors-panel.js', 'library-panel.js', 'log-row.js', 'mapload.js', 'ocr.js', 'panels.js', 'recorder.js', 'settings-panel.js', 'share-panel.js', 'shell.js', 'shoot-panel.js', 'sound-panel.js', 'splat-stage.js', 'src', 'tour.js', 'versions-panel.js', 'ai-changes.js', 'relief-view.js' /* updated: the Relief view setting */, 'draw-area.js' /* updated */, 'street-camera.js' /* updated */, 'place-panel.js' /* updated */, 'viewmaker-starts.js' /* updated: View Maker's three starts */, 'step-in.js' /* updated: Step in, walking further into a place made from one picture */, 'model-convert.js' /* updated: OBJ, STL and FBX turned into GLB */, 'charsheet-panel.js' /* updated: reference sheets */, 'film-sheets.js' /* updated: reference sheets */, 'words-attach.js' /* updated */, 'kept-download.js' /* updated */, 'community-things.js' /* updated: things from the Syok Community */, 'aerial.js' /* updated: the Dutch aerial photo on the ground */, 'photo-picture.js', 'photo-copy.js', 'photo-sky.js' /* updated: Photo picture */, 'fab-panel.js', 'model-shrink.js' /* updated: the Fab tab, and pictures made smaller for large models */, 'movements.js', 'movements' /* updated: ready movements for people: the loader and the folder of movement data */, 'fronts' /* updated: the building front parts; test/frontkit.test.mjs checks the folder (no assertion loosened) */, ...SEAM_FILES, ...(THUMB_IDS.length ? ['template-thumbs'] : [])].sort()); // updated: film-h3.js is the MiniMax H3 box; brief-offer.js and worldcheck-panel.js are the brief and Check my world; updated: ai-changes.js says what the AI changed and writes the logbook
  // the Templates pictures: exactly the listed ones, each a real WebP picture
  for (const id of THUMB_IDS) { const b = readFileSync(new URL(`editor/template-thumbs/${id}.webp`, dir)); assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP', id); }
  assert.deepEqual(vendorFiles, ['vendor/effekseer/LICENSE', 'vendor/effekseer/effekseer.min.js', 'vendor/effekseer/effekseer.wasm', 'vendor/effekseer/samples/Laser01.efk', 'vendor/effekseer/samples/Laser02.efk', 'vendor/effekseer/samples/Simple_Ring_Shape1.efk', 'vendor/effekseer/samples/Texture/Burst01.png', 'vendor/effekseer/samples/Texture/LaserMain01.png', 'vendor/effekseer/samples/Texture/LaserMain02.png', 'vendor/effekseer/samples/Texture/Particle01.png', 'vendor/effekseer/samples/Texture/Particle02.png', 'vendor/effekseer/samples/Texture/Thunder01.png', 'vendor/fonts/LICENSE-INTER', 'vendor/fonts/LICENSE-LORA', 'vendor/fonts/inter-latin-400-normal.woff2', 'vendor/fonts/inter-latin-500-normal.woff2', 'vendor/fonts/inter-latin-600-normal.woff2', 'vendor/fonts/lora-latin-400-normal.woff2', 'vendor/fonts/lora-latin-500-normal.woff2', 'vendor/fonts/lora-latin-600-normal.woff2', 'vendor/gnm/LICENSE-GNM', 'vendor/gnm/data/gnm-head-core.bin', 'vendor/gnm/data/gnm-head-expression.bin', 'vendor/gnm/data/gnm-head-identity.bin', 'vendor/gnm/data/gnm-head-pose.bin', 'vendor/gnm/data/gnm-head-sampler.bin', 'vendor/gnm/data/gnm-head.json', 'vendor/gnm/gnm.mjs', 'vendor/jolt/LICENSE', 'vendor/jolt/jolt-physics.wasm.js', 'vendor/jolt/jolt-physics.wasm.wasm', 'vendor/mammoth/LICENSE', 'vendor/mammoth/mammoth.browser.min.js', 'vendor/mediabunny/LICENSE', 'vendor/mediabunny/mediabunny.min.mjs', 'vendor/meshoptimizer/LICENSE', 'vendor/meshoptimizer/meshopt_simplifier.js', 'vendor/pathtracer/LICENSE', 'vendor/pathtracer/pathtracer.min.mjs', 'vendor/pdfjs/LICENSE', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'vendor/recast/LICENSE', 'vendor/recast/LICENSE-RECAST', 'vendor/recast/recast-core.mjs', 'vendor/recast/recast-navigation.wasm-compat.js', 'vendor/spark/LICENSE', 'vendor/spark/spark.module.min.js', 'vendor/tesseract/LICENSE', 'vendor/tesseract/LICENSE-CORE', 'vendor/tesseract/LICENSE-TESSDATA', 'vendor/tesseract/chi_sim.traineddata', 'vendor/tesseract/eng.traineddata', 'vendor/tesseract/tesseract-core-simd-lstm.wasm.js', 'vendor/tesseract/tesseract.esm.min.js', 'vendor/tesseract/worker.min.js', 'vendor/three/LICENSE', 'vendor/three/addons/controls/OrbitControls.js', 'vendor/three/addons/controls/TransformControls.js', 'vendor/three/addons/curves/NURBSCurve.js', 'vendor/three/addons/curves/NURBSUtils.js', 'vendor/three/addons/exporters/GLTFExporter.js', 'vendor/three/addons/libs/LICENSE-FFLATE', 'vendor/three/addons/libs/fflate.module.js', 'vendor/three/addons/lights/RectAreaLightTexturesLib.js', 'vendor/three/addons/lights/RectAreaLightUniformsLib.js', 'vendor/three/addons/loaders/FBXLoader.js', 'vendor/three/addons/loaders/GLTFLoader.js', 'vendor/three/addons/loaders/HDRLoader.js', 'vendor/three/addons/loaders/MTLLoader.js', 'vendor/three/addons/loaders/OBJLoader.js', 'vendor/three/addons/loaders/STLLoader.js', 'vendor/three/addons/objects/GroundedSkybox.js', 'vendor/three/addons/postprocessing/EffectComposer.js', 'vendor/three/addons/postprocessing/MaskPass.js', 'vendor/three/addons/postprocessing/OutputPass.js', 'vendor/three/addons/postprocessing/Pass.js', 'vendor/three/addons/postprocessing/RenderPass.js', 'vendor/three/addons/postprocessing/ShaderPass.js', 'vendor/three/addons/postprocessing/UnrealBloomPass.js', 'vendor/three/addons/shaders/CopyShader.js', 'vendor/three/addons/shaders/LuminosityHighPassShader.js', 'vendor/three/addons/shaders/OutputShader.js', 'vendor/three/addons/utils/BufferGeometryUtils.js', 'vendor/three/addons/utils/SkeletonUtils.js', 'vendor/three/three.core.js', 'vendor/three/three.module.js']);
});
/* updated: bringing in OBJ, STL and FBX adds unchanged three.js 0.188.0 readers, its GLB writer and the fflate copy inside it to the exact vendor list above (no assertion loosened). */
test('no external urls in any shipped file we wrote (strict); vendored files are pinned instead', () => {
  const router = 'https://syok-ai-router.hosehmanagement.workers.dev';
  const repoLink = 'https://github.com/syok-labs/syok-open-world';
  // updated: the "made with AI" mark is XMP metadata written into the person's own file. These are the exact names XMP and IPTC define (never
  // fetched), and only the one module that writes the mark may hold them.
  const xmpNames = ['http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'http://iptc.org/std/Iptc4xmpExt/2008-02-29/', 'http://cv.iptc.org/newscodes/digitalsourcetype/', 'http://ns.adobe.com/xap/1.0/'];
  for (const f of ours) {
    if (/^editor\/movements\/(LICENSE|[a-z]+\.bin)$/.test(f)) continue; // updated: the movement data and its own licence file, copied unchanged and pinned by SHA-256 in test/movements.test.mjs
    const text = f === 'index.html' || f === 'editor/phone.html' ? read(f).replace(CSP_META, '') : read(f); // each page's one CSP tag is checked exactly by its own test below
    for (const u of text.match(URL_RE) || []) {
      const ok = f === 'bridge.js' ? u.replace(/[";,]+$/, '') === router : f === 'editor/src/aimark.mjs' ? xmpNames.includes(u.replace(/['`;,$\\]+.*$/, '')) : u === repoLink;
      assert.ok(ok, f + ': ' + u);
    }
  }
  assert.ok(read('index.html').includes('href="https://github.com/syok-labs/syok-open-world"'));
});
test('the editor code makes no network calls of its own', () => {
  for (const f of ours.filter((x) => x === 'editor/editor.js' || x === 'editor/faces.js' || x === 'editor/area-panel.js' || x === 'editor/place-panel.js' /* updated: About this place */ || x === 'editor/library-panel.js' || x === 'editor/photo-picture.js' /* updated */ || x === 'editor/photo-copy.js' || x === 'editor/photo-sky.js' || x === 'editor/versions-panel.js' || x === 'editor/panels.js' || x === 'editor/share-panel.js' || x === 'editor/film-panel.js' || x === 'editor/edit-export.js' || x === 'editor/sound-panel.js' || x === 'editor/audio-length.js' || x === 'editor/bible-panel.js' || x === 'editor/brief-offer.js' || x === 'editor/worldcheck-panel.js' || x === 'editor/captured-panel.js' || x === 'editor/page-view-maker.js' || x === 'editor/page-lighting.js' || x === 'editor/interiors-panel.js' || x === 'editor/clarify-panel.js' || x === 'editor/settings-panel.js' || x === 'editor/recorder.js' || x === 'editor/shoot-panel.js' || x.startsWith('editor/src/') || x === 'editor/agent-panel.js' || x === 'editor/clip-reader.js' || x === 'editor/docread.js' || x === 'editor/ocr.js' || x === 'editor/tour.js' || x === 'editor/frame.js' || x === 'editor/viewtools.js' || x === 'editor/shell.js' || /^editor\/page-[a-z-]+\.js$/.test(x) || x === 'editor/front-door.js' || x === 'editor/log-row.js' || x === 'editor/ai-changes.js' || x === 'editor/street-camera.js' /* updated: the new page file is held to the same no-network rule */ || x === 'editor/entrygate.js' || x === 'editor/splat-stage.js' || x === 'editor/keepclear.js' || x === 'site.js' || x === 'editor/viewmaker-starts.js' || x === 'editor/step-in.js' /* updated: held to the same no-network rule */ || x === 'editor/model-convert.js' /* updated: held to the same no-network rule */ || x === 'editor/fab-panel.js' || x === 'editor/model-shrink.js' /* updated: held to the same no-network rule */ || x === 'editor/person-model.js' || x === 'editor/person-cast.js' || x === 'editor/person-pick.js' /* updated: held to the same no-network rule */ || x === 'editor/act-panel.js' /* updated: held to the same no-network rule */ || x === 'editor/person-worker.js' /* updated: held to the same no-network rule */ || x === 'editor/words-attach.js' /* updated: held to the same no-network rule */ || x === 'editor/community-things.js' /* updated: held to the same no-network rule */ || SEAM_FILES.some((s) => x === 'editor/' + s))) {
    let text = read(f);
    if (f === 'editor/step-in.js') { assert.ok(text.includes('await bridge.apiRaw(READ_LINK, {')); text = text.replace("const READ_LINK = '/v1/studio/fetch-image';", ''); }   // updated: a route of the person's own router
    // The recorder may load exactly one thing dynamically: the pinned, vendored Mediabunny file, by a constant path.
    if (f === 'editor/recorder.js') {
      assert.equal(text.match(/import\s*\(/g).length, 1, 'recorder.js: exactly one dynamic import');
      assert.ok(text.includes("const MEDIABUNNY = '../vendor/mediabunny/mediabunny.min.mjs';") && text.includes('await import(MEDIABUNNY)'));
      text = text.replace('await import(MEDIABUNNY)', '');
    }
    // updated: Photo picture loads exactly one thing dynamically, the pinned path tracer bundle, by a constant path, only when the button is pressed.
    if (f === 'editor/photo-picture.js') {
      assert.equal(text.match(/import\s*\(/g).length, 1, 'photo-picture.js: exactly one dynamic import');
      assert.ok(text.includes("const BUNDLE = '../vendor/pathtracer/pathtracer.min.mjs';") && text.includes('await import(BUNDLE)'));
      text = text.replace('await import(BUNDLE)', '');
    }
    // updated: the model panel loads exactly one thing dynamically, our own OBJ/STL/FBX converter, by a constant relative path, only when such a file is brought in.
    if (f === 'editor/glbimport-panel.js') {
      assert.equal(text.match(/import\s*\(/g).length, 1, 'glbimport-panel.js: exactly one dynamic import');
      assert.ok(text.includes("const CONVERT = './model-convert.js';") && text.includes('await import(CONVERT)'));
      text = text.replace('await import(CONVERT)', '');
    }
    // updated: the page loads the pinned meshoptimizer simplifier by a constant path, only when a model with far copies is asked for.
    if (f === 'editor/editor.js') {
      assert.ok(text.includes("const SIMPLIFIER = '../vendor/meshoptimizer/meshopt_simplifier.js';") && text.includes('await import(SIMPLIFIER)'));
      text = text.replace('await import(SIMPLIFIER)', '');
    }
    // The head loader may load exactly one thing dynamically: our own pinned GNM module, by a constant relative path. The model's
    // data files are then read by that module (site/vendor/gnm/gnm.mjs) from the folder next to it, on the same origin.
    if (f === 'editor/faces.js') {
      assert.equal(text.match(/import\s*\(/g).length, 1, 'faces.js: exactly one dynamic import');
      assert.ok(text.includes("const GNM = '../vendor/gnm/gnm.mjs';") && text.includes('import(GNM)'));
      assert.ok(text.includes("new URL('../vendor/gnm/data/', import.meta.url)"));
      text = text.replace('import(GNM)', '');
    }
    // The document reader may load exactly two things dynamically, only when a PDF or .docx is attached: our own pinned pdf.js and mammoth files, by constant relative paths.
    if (f === 'editor/docread.js') {
      assert.equal(text.match(/import\s*\(/g).length, 2, 'docread.js: exactly two dynamic imports');
      assert.ok(text.includes("const PDFJS = '../vendor/pdfjs/pdf.min.mjs';") && text.includes('await import(PDFJS)'));
      assert.ok(text.includes("const PDFJS_WORKER = '../vendor/pdfjs/pdf.worker.min.mjs';") && text.includes('new URL(PDFJS_WORKER, import.meta.url)'));
      assert.ok(text.includes("const MAMMOTH = '../vendor/mammoth/mammoth.browser.min.js';") && text.includes('await import(MAMMOTH)'));
      text = text.replace('await import(PDFJS)', '').replace('await import(MAMMOTH)', '');
    }
    // The OCR reader may load exactly one thing dynamically, only when the person presses "Read text from picture (OCR)": our own pinned tesseract.js file, by a constant relative path.
    // The engine's worker, WebAssembly core and language file are then fetched by the engine itself from the same folder (checked by the OCR vendoring test and the e2e).
    if (f === 'editor/ocr.js') {
      assert.equal(text.match(/import\s*\(/g).length, 1, 'ocr.js: exactly one dynamic import');
      assert.ok(text.includes("const TESSERACT = '../vendor/tesseract/tesseract.esm.min.js';") && text.includes('(await import(TESSERACT)).default'));
      text = text.replace('(await import(TESSERACT)).default', '');
    }
    // The Captured panel may load exactly one thing dynamically, only when a splat file is picked: our own pinned Spark file, by a constant relative path.
    if (f === 'editor/captured-panel.js') {
      assert.equal(text.match(/import\s*\(/g).length, 1, 'captured-panel.js: exactly one dynamic import');
      assert.ok(text.includes("const SPARK = '../vendor/spark/spark.module.min.js';") && text.includes('await import(SPARK)'));
      text = text.replace('await import(SPARK)', '');
    }
    // updated: the Lighting page loads exactly one thing dynamically, the same pinned splat renderer as the Captured panel, only when a splat is picked.
    if (f === 'editor/page-lighting.js') {
      assert.equal(text.match(/import\s*\(/g).length, 1, 'page-lighting.js: exactly one dynamic import');
      assert.ok(text.includes("const SPARK = '../vendor/spark/spark.module.min.js';") && text.includes('await import(SPARK)'));
      text = text.replace('await import(SPARK)', '');
    }
    // updated: the View Maker page, like the Captured panel, may load exactly one thing dynamically, only when a splat file is opened: our own pinned Spark file.
    if (f === 'editor/page-view-maker.js') {
      assert.equal(text.match(/import\s*\(/g).length, 1, 'page-view-maker.js: exactly one dynamic import');
      assert.ok(text.includes("const SPARK = '../vendor/spark/spark.module.min.js';") && text.includes('await import(SPARK)'));
      text = text.replace('await import(SPARK)', '');
    }
    // Falling and colliding may load exactly one thing dynamically, only when something has to fall: the pinned, vendored Jolt file, by a constant path.
    if (f === 'editor/physics-panel.js') {
      assert.equal(text.match(/import\s*\(/g).length, 1, 'physics-panel.js: exactly one dynamic import');
      assert.ok(text.includes("const JOLT = '../vendor/jolt/jolt-physics.wasm.js';") && text.includes('await import(JOLT)'));
      text = text.replace('await import(JOLT)', '');
    }
    // The 3D view of Splat Viewer and Mesh Maker may load exactly one thing dynamically, only when a splat file is picked: the same pinned Spark file, by a constant relative path.
    if (f === 'editor/splat-stage.js') {
      assert.equal(text.match(/import\s*\(/g).length, 1, 'splat-stage.js: exactly one dynamic import');
      assert.ok(text.includes("const SPARK = '../vendor/spark/spark.module.min.js';") && text.includes('await import(SPARK)'));
      text = text.replace('await import(SPARK)', '');
    }
    // Walking routes may load exactly two things dynamically, only when a route first runs into something or the Walking map is pressed:
    // our own pinned Recast files, by constant relative paths.
    if (f === 'editor/walking.js') {
      assert.equal(text.match(/import\s*\(/g).length, 2, 'walking.js: exactly two dynamic imports');
      assert.ok(text.includes("const CORE = '../vendor/recast/recast-core.mjs';") && text.includes('await import(CORE)'));
      assert.ok(text.includes("const WASM = '../vendor/recast/recast-navigation.wasm-compat.js';") && text.includes('await import(WASM)'));
      text = text.replace('await import(CORE)', '').replace('await import(WASM)', '');
    }
    // updated: src/polyhaven.mjs takes the request function as an argument named fetch, so it says the word; 'the free-asset service code...' below holds it to more.
    if (f === 'editor/src/polyhaven.mjs') continue;
    if (f === 'editor/assets-service.js') continue; // updated: hands window.fetch to that service; held to more below
    if (f === 'editor/sketchfab-service.js') continue; // updated: hands window.fetch to the Sketchfab service; held to more below
    if (f === 'editor/soundmake-render.js') continue; // updated: reads this site's own recorded sounds; held to more below ('soundmake-render.js reads only...')
    if (f === 'editor/front-kit.js') continue; // updated: fetches this site's own building front parts; held to more below ('front-kit.js fetches only...')
    assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b|import\s*\(/.test(text), f);
  }
});
test('no external script, link or font; three.js comes from the import map pointing at site/vendor', () => {
  const h = read('index.html');
  for (const m of h.matchAll(/<(script|link)\b[^>]*>/gi)) assert.ok(!/(?:src|href)="(?:https?:)?\/\//i.test(m[0]), m[0]);
  // updated: the owner chose Inter and Lora; they are vendored (SIL OFL), so @font-face is allowed only for our own files under vendor/fonts.
  assert.ok(!/@import|fonts\.g/i.test(read('site.css')));
  const faceRules = read('site.css').match(/@font-face\{[^}]*\}/g) ?? [];
  assert.equal((read('site.css').match(/@font-face/g) ?? []).length, faceRules.length);
  assert.equal(faceRules.length, 6);
  for (const rule of faceRules) {
    const urls = [...rule.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]);
    assert.equal(urls.length, 1, rule);
    assert.match(urls[0], /^vendor\/fonts\/(inter|lora)-latin-(400|500|600)-normal\.woff2$/);
    assert.ok(existsSync(new URL(urls[0], dir)), urls[0]);
    assert.match(rule, /font-display:swap/);
  }
  const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(h)[1]);
  assert.deepEqual(map.imports, { three: './vendor/three/three.module.js', 'three/addons/': './vendor/three/addons/' });
  for (const target of Object.values(map.imports)) assert.ok(target.startsWith('./vendor/'), target);
  assert.ok(h.indexOf('type="importmap"') < h.indexOf('type="module"'), 'import map must come before the module script');
  assert.ok(existsSync(new URL('vendor/three/three.module.js', dir)) && existsSync(new URL('vendor/three/addons/controls/OrbitControls.js', dir)));
  assert.match(read('editor/editor.js'), /from 'three'/);
});
test('vendored three.js is exactly the pinned files, with its MIT licence text', () => {
  const { entries } = JSON.parse(readFileSync(new URL('policy/vendor.json', repo)));
  assert.deepEqual(entries.map((e) => e.path).sort(), vendorFiles.map((f) => 'site/' + f).sort());
  for (const e of entries) assert.equal(createHash('sha256').update(readFileSync(new URL(e.path, repo))).digest('hex'), e.sha256, e.path);
  assert.match(read('vendor/three/LICENSE'), /MIT License/);
  assert.match(read('vendor/three/LICENSE'), /three\.js authors/);
});
test('vendored Mediabunny is the exact pinned npm file, MPL-2.0, with the licence text and a NOTICE pointer to the source', () => {
  const { entries } = JSON.parse(readFileSync(new URL('policy/vendor.json', repo)));
  const mb = entries.filter((e) => e.component === 'mediabunny');
  assert.deepEqual(mb.map((e) => e.path).sort(), ['site/vendor/mediabunny/LICENSE', 'site/vendor/mediabunny/mediabunny.min.mjs']);
  for (const e of mb) { assert.equal(e.version, '1.66.8'); assert.equal(e.licence, 'MPL-2.0'); }
  assert.equal(mb.find((e) => e.path.endsWith('.mjs')).sha256, 'e3792bdb58f6ea8de3d74a30b380057661a7621447a54df21090a0b3c8da8d8b');
  assert.equal(mb.find((e) => e.path.endsWith('LICENSE')).sha256, '3f3d9e0024b1921b067d6f7f88deb4a60cbe7a78e76c64e3f1d7fc3b779b9d04');
  assert.match(read('vendor/mediabunny/LICENSE'), /Mozilla Public License Version 2\.0/);
  assert.match(read('vendor/mediabunny/mediabunny.min.mjs'), /Mozilla Public\s+\*\s+License, v\. 2\.0/);
  const notice = readFileSync(new URL('NOTICE', repo), 'utf8');
  assert.match(notice, /Mediabunny 1\.66\.8/);
  assert.match(notice, /MPL-2\.0/);
  assert.ok(notice.includes('https://github.com/Vanilagy/mediabunny'));
  const comps = JSON.parse(readFileSync(new URL('policy/components.json', repo))).components;
  assert.ok(comps.some((c) => c.name === 'mediabunny' && c.licence === 'MPL-2.0' && c.version === '1.66.8'));
});
test('the recorder is wired into the page: buttons exist, editor.js mounts it, it imports only three and site src copies', () => {
  const h = read('index.html'), js = read('editor/recorder.js');
  for (const id of ['starter-shoot', 'record', 'record-frames', 'record-progress', 'record-status']) assert.ok(new RegExp(`id="${id}"`).test(h), id);
  assert.match(h, />Starter 3-camera shoot<\/button>/);
  assert.match(h, />Record<\/button>/);
  assert.match(h, /id="record-status"[^>]*aria-live="polite"/);
  assert.match(read('editor/editor.js'), /mountRecorder\(\{ app, scene \}\)/);
  for (const s of [...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])) assert.ok(s === 'three' || s.startsWith('./src/'), s);
  for (const id of new Set([...js.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]))) assert.ok(new RegExp(`id="${id}"`).test(h), 'missing #' + id);
  for (const name of ['Whitebox clip.mp4', 'Depth pass.mp4', 'Camera path.json']) assert.ok(read('editor/src/recorder-ui.mjs').includes(name), name);
  assert.ok(existsSync(new URL('editor/src/recorder-ui.mjs', dir)) && existsSync(new URL('editor/src/zip.mjs', dir)) && existsSync(new URL('editor/src/recorder-plan.mjs', dir)));
});
test('human heads: the model is our own copy under site/vendor/gnm, loaded only on demand, never at page start, from no other host', () => {
  const h = read('index.html'), js = read('editor/faces.js'), ed = read('editor/editor.js'), sp = read('editor/shoot-panel.js');
  assert.match(sp, /'shoot-add-person-face', 'Add person with a face'/);
  for (const s of [...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])) assert.ok(s.startsWith('./src/'), s);
  assert.ok(!/gnm/i.test(h), 'index.html must not load the model');
  for (const f of ['editor/editor.js', 'editor/shoot-panel.js', 'editor/recorder.js', 'editor/panels.js', 'site.js', 'bridge.js']) assert.ok(!/vendor\/gnm/.test(read(f)), f + ': only faces.js names the model path');
  assert.ok(!/^\s*import\s.*gnm/m.test(js), 'no static import of the model: it loads on demand');
  assert.match(ed, /faces\.ensure\(\)/); assert.match(sp, /faces\.ensure\(\)/);
  assert.match(read('editor/recorder.js'), /scene\.userData\.beforeRecord/);
  assert.ok(existsSync(new URL('vendor/gnm/gnm.mjs', dir)) && existsSync(new URL('vendor/gnm/data/gnm-head.json', dir)));
  const gnm = read('vendor/gnm/gnm.mjs');
  assert.ok(!/cdn|unpkg|jsdelivr|huggingface/i.test(gnm.replace(/^\s*\/\/.*$/gm, '')), 'no CDN in gnm.mjs code');
});
test('copies of src/ modules in site/editor/src are byte-identical to src/ (one source of truth)', () => {
  const need = closure();
  assert.deepEqual(copies.map((f) => f.slice('editor/src/'.length)), need, 'stale or missing copy: run npm run build:site');
  for (const rel of need) {
    assert.ok(Buffer.compare(readFileSync(new URL('src/' + rel, repo)), readFileSync(new URL(TARGET + rel, repo))) === 0, `site/${TARGET.slice(5)}${rel} differs from src/${rel}: run npm run build:site`);
  }
  assert.ok(ENTRY.includes('editor/app.mjs'));
});
test('browser code imports pure modules from site files only', () => {
  const src = read('editor/editor.js');
  const specs = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
  assert.ok(specs.length >= 3);
  // updated: editor.js also mounts overlay-panel.js (match a shot by eye).
  for (const s of specs) assert.ok(s === 'three' || s === './panels.js' || s === './guide.js' || s === './recorder.js' || s === './shoot-panel.js' || s === './film-panel.js' || s === './overlay-panel.js' || s === './front-kit.js' /* updated: the building front parts */ || s === './edit-export.js' || s === './sound-panel.js' || s === './bible-panel.js' || s === './captured-panel.js' || s === './interiors-panel.js' || s === './clarify-panel.js' || s === './settings-panel.js' || s === './faces.js' || s === './area-panel.js' || s === './street-camera.js' /* updated: walk the camera down a street */ || s === './place-panel.js' /* updated: About this place */ || s === './library-panel.js' || s === './versions-panel.js' || s === './share-panel.js' || s.startsWith('three/addons/') || s === './agent-panel.js' || s === './tour.js' || s === './front-door.js' || s === './shell.js' || s === './frame.js' || s === './viewtools.js' || s === './sky-photo.js' || s === './ai-changes.js' /* updated: the change line and the logbook */ || s === './worldcheck-panel.js' || s === './brief-offer.js' /* updated: the brief and Check my world */ || s === './words-attach.js' /* updated: Attach in the words box */ || s === './aerial.js' /* updated: the Dutch aerial photo on the ground */ || s === './viewmaker-starts.js' /* updated: View Maker's three starts */ || s === './movements.js' /* updated: ready movements for people */ || s === './photo-picture.js' /* updated: Photo picture */ || s === './community-things.js' /* updated: things from the Syok Community */ || SEAM_FILES.some((f) => s === './' + f) || s.startsWith('./src/'), s);
  for (const f of copies) for (const m of read(f).matchAll(/from\s+'(\.[^']+)'/g)) {
    const target = new URL(m[1], new URL(f, dir)).pathname;
    assert.ok(target.includes('/site/editor/src/') && existsSync(target), `${f} imports ${m[1]}`);
  }
});
test('every element id the editor uses exists in the page', () => {
  const h = read('index.html'), js = read('editor/editor.js');
  const ids = new Set([...js.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]));
  assert.ok(ids.size >= 10);
  for (const id of ids) assert.ok(new RegExp(`id="${id}"`).test(h), 'missing #' + id);
  assert.ok(/data-move="-1,0"/.test(h) && /data-move="0,1"/.test(h));
  // updated: the world menu and the Export menu name these "Save world", "Open saved world" and "3D model (GLB)" (same ids, same actions).
  for (const label of ['Undo', 'Redo', 'Save world', 'Open saved world', '3D model (GLB)']) assert.ok(h.includes('>' + label + '</button>'), label);
});
test('the Terrain and Sky panels mount into the page and import only site files', () => {
  assert.match(read('index.html'), /id="panels"/);
  assert.match(read('editor/editor.js'), /from '\.\/panels\.js'/);
  const src = read('editor/panels.js');
  assert.match(src, /getElementById\('panels'\)/);
  for (const s of [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])) assert.ok(s === 'three' || s.startsWith('./src/'), s);
  assert.ok(existsSync(new URL('editor/src/editor/panels.mjs', dir)));
});
test('page text is honest: no build-from-words claim, no old Phase 1 note, no disabled build button', () => {
  const h = read('index.html');
  assert.ok(!/Editor arrives in Phase 1/.test(h));
  assert.ok(!/id="build"/.test(h));
  assert.ok(!/\bAI\b/.test(h));
  assert.ok(!/Describe a place/i.test(h));
  assert.match(h, /needs a signed-in Syok account/);
  assert.ok(!/not available yet/.test(h));
  assert.match(h, /eighteen templates/);
});
// updated: the owner decided light only. No dark theme, no theme switch anywhere.
test('light theme only: no dark theme and no theme switch', () => {
  const h = read('index.html'), c = read('site.css');
  assert.ok(!/data-theme/.test(h) && !/theme-toggle/.test(h));
  assert.match(c, /:root\{color-scheme:light;--bg:#FAF9F5;/);
  assert.ok(!/data-theme|prefers-color-scheme/.test(c));
  assert.ok(!/data-theme|theme-toggle|syok-ow-theme/.test(read('site.js')));
});
test('phone width: share link shrinks and the words row wraps', () => {
  const c = read('site.css');
  assert.match(c, /#share-link\{[^}]*min-width:0/);
  assert.match(c, /\.panel\{min-width:0\}/);
  assert.match(c, /@media \(max-width:520px\)\{#nl-form\{flex-wrap:wrap\}/);
});
test('licence mention', () => assert.match(read('index.html'), /Apache-2\.0/));
test('forbidden words absent', () => {
  const t = all();
  assert.ok(!/testimonial/i.test(t));
  assert.ok(!/new in/i.test(t));
  assert.ok(!/\bv?\d+\.\d+\.\d+\b/.test(t), 'version number');
});
test('first-run tour mounts in the page with a live region, a skip button and a show-again link; site files import only site files', () => {
  const h = read('index.html');
  for (const id of ['guide', 'guide-steps', 'guide-summary', 'guide-live', 'guide-skip', 'guide-again']) assert.ok(new RegExp(`id="${id}"`).test(h), id);
  assert.match(h, /id="guide-live"[^>]*aria-live="polite"/);
  assert.match(h, />Skip tour<\/button>/);
  assert.match(h, />Show tour again<\/button>/);
  assert.match(read('editor/editor.js'), /from '\.\/guide\.js'/);
  for (const s of [...read('editor/guide.js').matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])) assert.ok(s.startsWith('./src/'), s);
  assert.ok(existsSync(new URL('editor/src/editor/guide.mjs', dir)) && existsSync(new URL('editor/src/editor/keys.mjs', dir)));
  assert.ok(!/\bAI\b/.test(read('editor/guide.js')) && !/\bAI\b/.test(read('editor/src/editor/guide.mjs')));
});
test('the Shoot panel is wired in: mount point, editor.js mounts it, it imports only three and site copies, recorder hooks are exact', () => {
  const h = read('index.html'), js = read('editor/shoot-panel.js'), rec = read('editor/recorder.js');
  assert.match(h, /id="shoot-panel"/);
  assert.match(read('editor/editor.js'), /mountShootPanel\(\{ app, scene, camera, controls, renderer, host, say, faces \}\)/);
  assert.match(js, /getElementById\('shoot-panel'\)/);
  for (const s of [...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])) assert.ok(s === 'three' || s.startsWith('./src/') || s === './person-cast.js' || s === './person-pick.js' || s === './act-panel.js' /* updated: a person drawn as your own 3D model; What should this person do? */, s);
  assert.ok(existsSync(new URL('editor/src/editor/shoot-panel.mjs', dir)));
  // the recorder hides helpers (camera glyphs, route lines) by the flag the panel sets, and asks the panel for cast positions each frame
  assert.match(js, /helperGroup\.userData\.helper = true/);
  assert.match(js, /g\.userData\.helper = true/);
  assert.match(rec, /o\.userData\.helper/);
  assert.match(rec, /scene\.userData\.setCastTime\?\.\(s\.t\)/);
  assert.match(rec, /scene\.userData\.recording = true/);
  assert.match(rec, /#ifdef USE_INSTANCING/);
  // cast meshes are never flagged as helpers, so they are drawn in the recording
  assert.ok(!/castGroup\.userData\.helper|object\.userData\.helper/.test(js));
  assert.match(js, /aria-label|setAttribute\('aria-label'/);
  for (const name of ['Add person', 'Add vehicle', 'Add crowd', 'Add camera', 'Set keyframe from current view', 'Apply cut list', 'Check shots']) assert.ok(js.includes(`'${name}'`), name);
});

test('Jump to a city: exact data files, credit text next to the box, box markup, and the script is loaded only after a focus', () => {
  assert.deepEqual(readdirSync(new URL('data/', dir)).sort(), ['cities15000.js', 'cities15000.tsv']);
  const h = read('index.html'), box = /<div id="city-box"[\s\S]*?<\/div>/.exec(h)[0];
  assert.ok(box.includes('GeoNames, CC BY 4.0'), 'credit must sit inside the box');
  assert.equal((h.match(/GeoNames, CC BY 4\.0/g) || []).length, 1);
  for (const id of ['city-input', 'city-list', 'city-status']) assert.ok(new RegExp(`id="${id}"`).test(box), id);
  assert.match(box, /<label for="city-input">Jump to a city<\/label>/);
  assert.match(box, /role="combobox"[^>]*aria-expanded="false"[^>]*aria-controls="city-list"/);
  assert.match(box, /<ul id="city-list" role="listbox"[^>]*hidden>/);
  assert.match(box, /id="city-status"[^>]*aria-live="polite"/);
  assert.ok(!/cities15000/.test(h), 'the page must not name the data file: it is added by script on first focus');
  assert.ok(h.indexOf('type="importmap"') < h.indexOf('src="editor/cities-box.js"'));
  assert.ok(!/<script[^>]*cities15000|<link[^>]*cities15000/.test(h), 'no request for the data on load');
});
test('cities-box.js: no network call of its own, no dynamic import, one data constant, imports only the site copy, every id exists in the page', () => {
  const js = read('editor/cities-box.js'), h = read('index.html');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b|import\s*\(/.test(js));
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/city-search.mjs']);
  assert.ok(js.includes("new URL('../data/cities15000.js', import.meta.url).href"));
  assert.equal((js.match(/'[^']*cities15000[^']*'/g) || []).length, 1, 'one quoted data path');
  assert.match(js, /s\.type = 'module'; s\.src = DATA;/);
  assert.match(js, /addEventListener\('focus', load\)/);
  assert.match(js, /new CustomEvent\('syok:area-picked', \{ bubbles: true, detail: \{ lat: c\.lat, lon: c\.lon, name: label\(c\) \} \}\)/);
  for (const id of new Set([...js.matchAll(/getElementById\('([\w-]+)'\)/g)].map((m) => m[1]))) assert.ok(new RegExp(`id="${id}"`).test(h), 'missing #' + id);
  assert.ok(existsSync(new URL('editor/src/city-search.mjs', dir)));
  assert.ok(!/https?:|\/\/[^\s*]/.test(js.replace(/\/\*[\s\S]*?\*\//g, '')), 'no web address');
});
test('the city data text carries no web address or script of its own and credits GeoNames', () => {
  const js = read('data/cities15000.js');
  assert.match(js.split('\n')[0], /GeoNames, CC BY 4\.0/);
  assert.equal(js.split('\n').length, 3);
  assert.ok(!/<\/?script/i.test(js));
});
// ---- Phase 3: map loading (docs/phase3-map-loading.md, section c) ----
const FORBIDDEN_API = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b|import\s*\(/;
const ROUTER = 'https://syok-ai-router.hosehmanagement.workers.dev';
// a person's own Worker has an address of its own (<name>.<account>.workers.dev); the bridge only calls addresses of that shape (see safeWorkerUrl)
const WORKERS = 'https://*.workers.dev';
const WORKERS_WS = 'wss://*.workers.dev';
test('mapload.js is the only file that fetches map data, and it follows the fetch rules exactly', () => {
  for (const f of ours) {
    if (f === 'editor/mapload.js' || f === 'bridge.js' || f === 'editor/recorder.js' || f === 'editor/film-export.js') continue; // bridge.js calls the router; recorder.js and film-export.js have their own exact tests
    if (f === 'editor/src/polyhaven.mjs') continue; // updated: has its own exact test just below
    if (f === 'editor/assets-service.js') continue; // updated: has its own exact test just below
    if (f === 'editor/sketchfab-service.js') continue; // updated: has its own exact test just below
    if (f === 'editor/kept-download.js') continue; // updated: downloads a world kept in a person's storage; its own exact test is just below
    if (f === 'editor/film-h3.js') continue; // updated: downloads a finished MiniMax H3 video; its own exact test is in test/filmh3.test.mjs
    if (f === 'editor/movements.js') continue; // updated: fetches this site's own movement files; its own exact test is just below
    if (f === 'editor/front-kit.js') continue; // updated: fetches this site's own building front parts; its own exact test is just below
    if (f === 'editor/soundmake-render.js') continue; // updated: reads this site's own recorded sounds; its own exact test is just below
    // faces.js has one pinned same-origin dynamic import of the head model (checked by its own tests); it still may not use any network API
    const re = f === 'editor/faces.js' ? /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/ : FORBIDDEN_API;
    // docread.js has exactly two pinned same-origin dynamic imports (pdf.js, mammoth; checked by 'the editor code makes no network calls of its own'); the rest of it is held to the full rule
    // ocr.js has exactly one pinned same-origin dynamic import (tesseract.js; checked by the same test) and is otherwise held to the full rule
    // walking.js has exactly two pinned same-origin dynamic imports (the two Recast files; checked by the same test) and is otherwise held to the full rule
    // step-in.js names one route of the person's own router that has the word in it (updated: a constant, used once, through the bridge) and is otherwise held to the full rule
    if (f === 'editor/step-in.js') assert.equal(read(f).split('READ_LINK').length, 3, 'named once, used once');
    const body = f === 'editor/step-in.js' ? read(f).replace("const READ_LINK = '/v1/studio/fetch-image';", '') : f === 'editor/photo-picture.js' ? read(f).replace('await import(BUNDLE)', '') /* updated: checked above */ : f === 'editor/editor.js' ? read(f).replace('await import(SIMPLIFIER)', '') /* updated: checked above */ : f === 'editor/glbimport-panel.js' ? read(f).replace('await import(CONVERT)', '') /* updated: checked just above */ : f === 'editor/physics-panel.js' ? read(f).replace('await import(JOLT)', '') : f === 'editor/docread.js' ? read(f).replace('await import(PDFJS)', '').replace('await import(MAMMOTH)', '') : f === 'editor/ocr.js' ? read(f).replace('(await import(TESSERACT)).default', '') : f === 'editor/captured-panel.js' || f === 'editor/page-view-maker.js' || f === 'editor/splat-stage.js' || f === 'editor/page-lighting.js' ? read(f).replace('await import(SPARK)', '') : f === 'editor/walking.js' ? read(f).replace('await import(CORE)', '').replace('await import(WASM)', '') : read(f);
    assert.ok(!re.test(body), f + ' must not call the network');
  }
  const t = read('editor/mapload.js');
  assert.equal((t.match(/\bfetch\s*\(/g) || []).length, 1, 'exactly one fetch call');
  assert.ok(!/XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\s*\(/.test(t), 'no other network API, no dynamic import');
  assert.equal((t.match(/['"`]https:\/\/['"`]/g) || []).length, 1, 'exactly one scheme constant');
  assert.ok(!/http:\/\//.test(t));
  assert.match(t, /method:\s*'GET'/); assert.match(t, /redirect:\s*'error'/); assert.match(t, /credentials:\s*'omit'/); assert.match(t, /referrerPolicy:\s*'no-referrer'/);
  assert.match(t, /\bfetch\(url, \{/, 'fetch is called with the single built url');
  assert.ok(!/fetch\s*\(\s*(?!url\b)/.test(t));
  assert.match(t, /const url = SCHEME \+ hostFor\(req\.hostKey\) \+ req\.path;/);
  assert.match(t, /import \{[^}]*\bcheckRequest\b[^}]*\bcheckResponse\b[^}]*\bmakeByteLimiter\b[^}]*\} from '\.\/src\/mapplan\.mjs';/);
  assert.match(t, /checkRequest\(req\)/); assert.match(t, /checkResponse\(req, /); assert.match(t, /makeByteLimiter\(req\.maxBytes\)/);
  assert.match(t, /FETCH_TIMEOUT_MS/); assert.match(t, /MAX_IN_FLIGHT = 4;/);
  for (const s of [...t.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])) assert.ok(s.startsWith('./src/'), s);
});
test('soundmake-render.js reads only the recorded sounds of this site, by a relative address', () => {
  const t = read('editor/soundmake-render.js'), code = t.replace(/\/\/.*$/gm, '');
  assert.equal((code.match(/\bfetch\b/g) || []).length, 1, 'exactly one request function, called once');
  assert.ok(t.includes("const HOME = new URL('./sounds/', import.meta.url);") && t.includes('await fetch(new URL(name, HOME));'), 'our own folder, and nothing goes with it');
  assert.deepEqual([...code.matchAll(/(?<!function )\bfile\(([^)]*)\)/g)].map((m) => m[1]), ["'sounds.json'", 'entry.file']);
  assert.ok(t.includes('!/^[a-z0-9-]+\\.mp3$/.test(entry.file)'), 'a file name from the list cannot leave the folder');
  assert.ok(!/XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\s*\(/.test(code));
});
test('movements.js fetches only the movement files of this site, by a relative address', () => {
  const t = read('editor/movements.js').replace(/^\/\/.*$/gm, '');
  assert.equal((t.match(/\bfetch\b/g) || []).length, 1, 'exactly one fetch call');
  assert.ok(t.includes('fetch(new URL(`./movements/${group}.bin`, import.meta.url))'), 'our own folder, and nothing goes with it');
  assert.ok(!/XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\s*\(|https?:|\/\/[a-z]/.test(t));
});
test('front-kit.js fetches only the two building front part files of this site, by a relative address', () => {
  const t = read('editor/front-kit.js').replace(/^\/\/.*$/gm, '');
  assert.equal((t.match(/\bfetch\b/g) || []).length, 1, 'exactly one fetch call');
  assert.ok(t.includes('await fetch(new URL(`./fronts/${name}`, import.meta.url));'), 'our own folder, and nothing goes with it');
  assert.deepEqual([...t.matchAll(/(?<![\w.])get\(([^)]*)\)/g)].map((m) => m[1]), ["'parts.json'", "'parts.bin'"], 'only the two file names');
  assert.ok(!/XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\s*\(|https?:|\/\/[a-z]/.test(t));
});
test('kept-download.js makes one plain GET (the rest of the file, by Range, after a break: updated), to a kept world on a workers.dev address only', () => {
  const t = read('editor/kept-download.js').replace(/^\/\/.*$/gm, '');
  assert.equal((t.match(/\bfetch\s*\(/g) || []).length, 1, 'exactly one fetch call');
  assert.ok(!/XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\s*\(|Authorization|localStorage/.test(t));
  assert.ok(t.includes("window.fetch(url, { method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', ...(size ? { headers: { Range: `bytes=${size}-` } } : {}) })"), 'nothing goes with it but where to go on from');
  assert.equal((t.match(/headers:/g) || []).length, 1);
  assert.ok(t.includes('workers\\.dev\\/m\\/[rob][a-f0-9]{32}\\.zip$/.test(url)) throw'), 'the address is checked before it is asked');
});
test('the free-asset service code makes no request of its own: it only uses the function handed in, and asks only allowed addresses', () => {
  const t = read('editor/src/polyhaven.mjs');
  assert.ok(!/XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\s*\(|globalThis|window|self\.|localStorage|indexedDB/.test(t), 'no network, page or storage of its own');
  const uses = t.split('\n').filter((l) => /\bfetch\b/.test(l));
  assert.equal(uses.length, 1, 'the word appears once: the handed-in function');
  assert.match(uses[0], /createPolyhaven\(\{ fetch: get, /);
  assert.equal((t.match(/\bget\(url,/g) || []).length, 2, 'one call (and the comment that says its shape)');
  assert.match(t, /if \(!allowedUrl\(url\)\) throw[^\n]*\n\s*let answer;\n\s*try \{ answer = await get\(url, \{ method: 'GET', credentials: 'omit'/);
});
test('the free-asset service is made in one file, which only hands window.fetch to it', () => {
  const t = read('editor/assets-service.js').replace(/^\/\/.*$/gm, '');
  assert.equal((t.match(/\bfetch\b/g) || []).length, 2, 'the option, and the one handed-in function');
  // updated: the handed-in function now refuses while the connection switch is off, and every method of the service is gated the same way
  assert.ok(t.includes('gated(createPolyhaven({ fetch: (url, init) => (blocked() ? Promise.reject(new Error(blocked())) : window.fetch(url, init)), keepGet: getAsset, keepPut: putAsset }))'));
  assert.ok(t.includes('const blocked = () => assetsBlocked(savedStorage());'));
  assert.ok(!/XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\s*\(|https?:/.test(t));
});
test('the Sketchfab service is made in one file, which only hands window.fetch to it; its pure part and the sign-in page ask nothing', () => {
  const t = read('editor/sketchfab-service.js').replace(/^\/\/.*$/gm, '');
  assert.equal((t.match(/\bfetch\b/g) || []).length, 1, 'the one handed-in function');
  assert.ok(t.includes("get: (url, init) => (sketchfabBlocked() ? Promise.reject(new Error('off')) : window.fetch(url, init)),"));
  assert.ok(t.includes('const gated = (method) => async (...args) => refused() ??'));
  assert.ok(t.includes('search: gated(real.search), model: gated(real.model)'), 'every method that asks is stopped by the connection switch');
  assert.ok(!/XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\s*\(|https?:|localStorage\.(get|set)/.test(t));
  const pure = read('editor/src/sketchfab.mjs').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\bfetch\b|XMLHttpRequest|WebSocket|sendBeacon|window|document|localStorage|indexedDB|import\s*\(|globalThis|console\./.test(pure), 'no network, page or storage of its own');
  assert.equal((pure.match(/Authorization/g) || []).length, 1, 'the token is put in one place');
  for (const f of ['sketchfab-signin.js', 'editor/sketchfab-panel.js', 'editor/sketchfab-things.js']) assert.ok(!FORBIDDEN_API.test(read(f)), f);
  assert.ok(!/localStorage|sessionStorage|document\.cookie|console\./.test(read('sketchfab-signin.js')), 'the sign-in page keeps nothing');
  assert.ok(read('sketchfab-signin.html').includes("default-src 'none'; script-src 'self'"));
});
test('the page carries a connect-src policy that names exactly the hosts of HOSTS, the free-asset hosts, the router, workers.dev and itself', () => {
  const m = CSP_META.exec(read('index.html'));
  assert.ok(m, 'CSP meta tag present');
  const content = /content="([^"]*)"/.exec(m[0])[1];
  const directives = content.split(';').map((d) => d.trim()).filter(Boolean);
  assert.equal(directives.length, 1, 'only the connect-src directive');
  const [name, ...sources] = directives[0].split(/\s+/);
  assert.equal(name, 'connect-src');
  // updated: the live link (phone as camera, building with friends) needs the wss: form of the same workers.dev rule; https: does not cover it in Chrome
  // updated: the free assets from Poly Haven add the two hosts their bytes are read from (src/polyhaven.mjs)
  assert.deepEqual([...sources].sort(), ["'self'", ROUTER, WORKERS, WORKERS_WS, ...[...Object.values(HOSTS), ...ASSET_HOSTS, ...H3_CLIP_HOSTS, ...SKETCHFAB_HOSTS].map((h) => 'https://' + h)].sort());
  assert.ok(read('index.html').indexOf('Content-Security-Policy') < read('index.html').indexOf('<script'), 'policy comes before any script');
  // updated: a finished MiniMax H3 video is read from the file host of fal.ai or Magic Hour (the H3_CLIP_HOSTS above, src/filmsend-h3.mjs)
  assert.equal(new Set(sources).size, sources.length, 'no duplicate source');
  assert.ok(!Object.values(HOSTS).some((h) => /geonames/.test(h)), 'the city list is a site file, not a host');
  assert.match(read('bridge.js'), new RegExp(ROUTER.replace(/\./g, '\\.')), 'the router in the policy is the router bridge.js calls');
});
test('the phone page carries its own connect-src policy: itself, the router and workers.dev, nothing else', () => {
  const h = read('editor/phone.html'), m = CSP_META.exec(h);
  assert.ok(m, 'CSP meta tag present');
  assert.equal(/content="([^"]*)"/.exec(m[0])[1], `connect-src 'self' ${ROUTER} ${WORKERS} ${WORKERS_WS}`);
  assert.ok(h.indexOf('Content-Security-Policy') < h.indexOf('<script'), 'policy comes before any script');
});
test('a lasting connection is opened in one place only: the bridge', () => {
  for (const f of ours.filter((x) => /\.(js|mjs)$/.test(x))) assert.equal(/\bWebSocket\b/.test(read(f)), f === 'bridge.js', f);
});
test('the Area panel is mounted in the page, loads only from its button, and the loader is never called on page load', () => {
  const h = read('index.html'), panel = read('editor/area-panel.js'), ed = read('editor/editor.js');
  assert.match(h, /id="area-panel"/);
  assert.match(ed, /mountAreaPanel\(\{ app, say \}\)/);
  assert.ok(!/mapload/.test(ed) && !/loadArea/.test(ed), 'editor.js does not touch the loader');
  assert.match(panel, /textContent: 'Load this area'/);
  const click = panel.indexOf("addEventListener('click'");
  assert.ok(click > 0);
  assert.equal((panel.match(/\bloadArea\(/g) || []).length, 1);
  assert.ok(panel.indexOf('loadArea(') > click, 'loadArea( is only inside the click handler');
  for (const s of [...panel.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])) assert.ok(s === './mapload.js' || s.startsWith('./src/'), s);
  for (const id of new Set([...panel.matchAll(/getElementById\('([\w-]+)'\)/g)].map((m) => m[1]))) assert.ok(new RegExp(`id="${id}"`).test(h), 'missing #' + id);
  assert.match(panel, /EXAMPLE = Object\.freeze\(\{ lat: '3\.1390', lon: '101\.6869', side: '500'/);
  assert.ok(!/\bAI\b/.test(panel));
  // module scope of mapload.js only declares things: no call that starts a download when the file is imported
  const top = read('editor/mapload.js').split('\n').filter((l) => /^[A-Za-z]/.test(l) && !/^(import|export|const|let|async function|function|\/\/)/.test(l));
  assert.deepEqual(top, [], 'no top-level statement other than declarations');
});
test('the Film panel is wired in: mount point, editor.js mounts it, it imports only the site copy of film.mjs, no network, Send is disabled', () => {
  const h = read('index.html'), js = read('editor/film-panel.js');
  assert.match(h, /id="film-panel"/);
  assert.match(read('editor/editor.js'), /mountFilmPanel\(\{ app, say \}\)/);
  assert.match(js, /getElementById\('film-panel'\)/);
  const specs = [...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(specs, ['./src/film.mjs', './src/filmsend.mjs', './src/shotchecks.mjs', './src/clipcheck.mjs', './src/longshot.mjs', './clip-reader.js', './src/clipupload.mjs', './src/engines.mjs', './src/filmsend-depth.mjs', './src/filmjob.mjs', './film-depth.js', './film-sheets.js', './film-library.js', './src/filmsend-modal.mjs', './film-frames.js', './clip-keeper.js', './ai-mark.js', './spend-gate.js', './src/aimark.mjs', './src/filmsend-h3.mjs', './film-h3.js']); // updated: the Film panel also imports the engine registry, the Modal and depth-guided limits, the two picker boxes, the kept-job record and the Library's clip keeper; updated: and the MiniMax H3 routes and box; updated: film-sheets.js hands a reference sheet to an engine that takes a picture
  assert.ok(existsSync(new URL('editor/src/film.mjs', dir)));
  assert.match(js, /btn\('film-real', 'Make it real', \{ className: 'primary', disabled: true \}\)/); // updated: one button (estimate and tick, then a second press sends) replaces the separate Send to engine button
  assert.doesNotMatch(js, /'film-send'|'Send to engine'/);
  assert.match(js, /btn\('film-stop', 'Stop waiting', \{ hidden: true \}\)/);
  assert.match(js, /\$\{ESTIMATE_EXPLAIN\}/); assert.match(js, /taskLine\(t\)/);
  assert.ok(existsSync(new URL('editor/src/filmsend.mjs', dir)) && existsSync(new URL('editor/src/filmsend-alibaba.mjs', dir)) && existsSync(new URL('editor/src/videoedit.mjs', dir)));
  assert.ok(!/three|fetch|XMLHttpRequest|WebSocket|import\s*\(/.test(js.replace(/\/\/.*$/gm, '')), 'film-panel.js: no three.js, no network');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|importScripts|sendBeacon)\b|import\s*\(/.test(read('editor/src/film.mjs')));
  for (const f of ['editor/film-frames.js', 'editor/film-depth.js', 'editor/film-library.js', 'editor/src/filmsend-depth.mjs', 'editor/src/filmjob.mjs', 'editor/src/engines.mjs', 'editor/src/filmsend-modal.mjs']) assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|importScripts|sendBeacon|SyokOpenWorldBridge|localStorage|sessionStorage)\b|import\s*\(/.test(read(f).replace(/\/\/.*$/gm, '')), f + ': no network, no bridge, nothing stored');
});
test('Film send: the panel reaches the router only through the page bridge, stores no key or token, and the router contract sits in one adapter file', () => {
  const js = read('editor/film-panel.js').replace(/\/\/.*$/gm, '');
  assert.equal((js.match(/window\.SyokOpenWorldBridge/g) || []).length, 1, 'one bridge reference');
  assert.equal((js.match(/\bbridge\(\)\.api\(|\bb\.api\(/g) || []).length, 3, 'exactly three bridge calls: start, poll and the clip upload');
  assert.ok(!/localStorage|document\.cookie|Authorization|authHeader|accessToken|Bearer/.test(js), 'no token handling in the panel');
  assert.deepEqual([...js.matchAll(/(?:sessionStorage)\.(\w+)\(([^,)]*)/g)].map((m) => m[1] + ' ' + m[2]), ['getItem USED_KEY', 'setItem USED_KEY']);
  for (const f of ['editor/src/filmsend.mjs', 'editor/src/filmsend-alibaba.mjs', 'editor/src/videoedit.mjs']) assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|localStorage|sessionStorage)\b|import\s*\(/.test(read(f).replace(/\/\/.*$/gm, '')), f);
  // the draft contract (route paths) appears in the adapter only
  for (const f of ['editor/film-panel.js', 'editor/src/filmsend.mjs']) assert.ok(!/\/v1\//.test(read(f)), f + ' must not name a router path');
  assert.match(read('editor/src/filmsend-alibaba.mjs'), /START_PATH = '\/v1\/qwen\/repaint'/);
  // the policy is unchanged: the router host the bridge already uses is the only connect-src addition ever needed, and none was added
  assert.ok(/id="film-panel"/.test(read('index.html')));
});
test('Clip upload: the router path lives only in clipupload.mjs, the panel uses the bridge only, the recorder keeps the clip in memory and never uploads', () => {
  const js = read('editor/film-panel.js').replace(/\/\/.*$/gm, ''), rec = read('editor/recorder.js').replace(/\/\/.*$/gm, '');
  assert.match(read('editor/src/clipupload.mjs'), /UPLOAD_PATH = '\/v1\/store\/files'/);
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|localStorage|sessionStorage)\b|import\s*\(/.test(read('editor/src/clipupload.mjs').replace(/\/\/.*$/gm, '')));
  assert.ok(!/\bhttps?:\/\//.test(read('editor/src/clipupload.mjs').replace(/\/\/.*$/gm, '')));
  assert.match(js, /id: ?'film-upload'|btn\('film-upload', 'Upload clip'/);
  assert.match(rec, /dispatchEvent\(new CustomEvent\('syok-clip-ready'/);
  assert.ok(!/bridge|\.api\(/i.test(rec), 'the recorder never talks to the router');
  assert.ok(!/localStorage|sessionStorage|indexedDB/.test(js.replace(/sessionStorage\.(get|set)Item\(USED_KEY/g, '')), 'the clip is never stored by the panel');
});

test('Film Upload clip stages the clip in Alibaba storage: oss:// text everywhere, no leftover "anyone can see" wording, route path only in clipupload.mjs', () => {
  const js = read('editor/film-panel.js'), cu = read('editor/src/clipupload.mjs').replace(/\/\/.*$/gm, '');
  assert.match(cu, /STAGE_PATH = '\/v1\/qwen\/stage'/);
  assert.ok(!/\/v1\//.test(js), 'the panel names no router path');
  assert.match(js, /buildStageCall\(\{ blob: lastClip\.blob \}\)/);
  assert.ok(!/buildUploadCall|parseUpload|uploadErrorMessage|checkUpload/.test(js), 'the panel no longer uses the store upload');
  assert.match(js, /Alibaba\\'s temporary storage \(kept for 48 hours, under your own Alibaba key\)/);
  assert.match(js, /saves it in Alibaba\\'s temporary storage for 48 hours under your own Alibaba key/);
  assert.match(js, /temporary storage for \$\{staged\.expiresHours\} hours under your own Alibaba key/);
  assert.ok(!/your own storage|Storage, My files/.test(js), 'no old "your own storage" wording');
  assert.match(js, /anyone with such a link can see the clip/, 'the warning is kept, but only for a pasted https link');
  assert.match(js, /this page cannot read its real length/, 'the clip-length warning stays');
  assert.match(read('editor/src/filmsend.mjs'), /Alibaba's temporary storage for 48 hours under your own Alibaba key/);
  assert.ok(!/\bhttps?:\/\//.test(cu));
});

test('the bridge only sends the session to an address shaped like a person\'s own Worker, which the connect-src policy allows', () => {
  const b = read('bridge.js');
  assert.match(b, /function safeWorkerUrl\(v\)/);
  assert.match(b, /personalWorkerUrl = safeWorkerUrl\(me && me\.personalWorkerUrl\)/);
  const fn = new Function(b.match(/function safeWorkerUrl\(v\) \{[^\n]*\}/)[0] + '; return safeWorkerUrl;')();
  for (const ok of ['https://syok-ai-router-personal-e89c5e54.syok-e94acbe4.workers.dev']) assert.equal(fn(ok), ok);
  for (const bad of ['http://a.b.workers.dev', 'https://a.b.workers.dev/x', 'https://a.b.workers.dev:8443', 'https://evil.com', 'https://a.b.workers.dev.evil.com', 'https://workers.dev', 'https://a.workers.dev', 'https://a.b.c.workers.dev', 'https://A.b.workers.dev', 'https://a.b.workers.dev?x=1', null, undefined, 5, {}]) assert.equal(fn(bad), null, String(bad));
});
test('the Sound panel is wired in: mount point, editor.js mounts it, it imports only site copies, no network of its own, no route names, nothing plays by itself, and it says what is and is not verified', () => {
  const js = read('editor/sound-panel.js');
  assert.match(read('index.html'), /id="sound-panel"/);
  assert.match(read('editor/editor.js'), /mountSoundPanel\(\{ app, say \}\)/);
  assert.match(js, /getElementById\('sound-panel'\)/);
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/soundshots.mjs', './src/soundplan.mjs', './src/soundgen.mjs', './audio-length.js']);
  assert.ok(existsSync(new URL('editor/src/soundshots.mjs', dir)) && existsSync(new URL('editor/src/soundgen.mjs', dir)));
  assert.ok(!/three|fetch|XMLHttpRequest|WebSocket|sendBeacon|import\s*\(/.test(js.replace(/\/\/.*$/gm, '')), 'sound-panel.js: no three.js, no network');
  assert.match(js, /only when you press Make sound, read the estimate and press Confirm/);
  assert.match(js, /not verified/);
  assert.ok(!/\/v1\//.test(js) && !/new Audio|AudioContext|speechSynthesis|\.play\(|autoplay/.test(js), 'the panel names no route and starts no sound by itself (it only shows audio controls for the owner to press)');
  // the sound is sent only from the Confirm click handler
  assert.equal((js.match(/runSound\(/g) || []).length, 1);
  assert.match(js, /confirmBtn\.addEventListener\('click', async \(\) => \{[\s\S]*?runSound\(/);
  // the decoder is a measure-only offline decoder: no live context, no device, no network
  const al = read('editor/audio-length.js').replace(/\/\/.*$/gm, '');
  assert.match(al, /OfflineAudioContext/);
  assert.ok(!/new\s+AudioContext|createMediaElementSource|getUserMedia|fetch|XMLHttpRequest|WebSocket|import\s*\(|\bimport\b/.test(al.replace(/globalThis\.OfflineAudioContext \|\| globalThis\.webkitOfflineAudioContext/, '')), 'audio-length.js: decode only');
});
test('soundgen.mjs reaches the router only through the injected bridge: the shipped copy equals the source, uses no network API, and names exactly the four free-list paths', () => {
  const src = read('editor/src/soundgen.mjs');
  assert.equal(src, readFileSync(new URL('../src/soundgen.mjs', import.meta.url), 'utf8'));
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|localStorage|sessionStorage)\b|import\s*\(/.test(src.replace(/\/\/.*$/gm, '')));
  assert.deepEqual([...new Set(src.replace(/^\s*\/\/.*$/gm, '').match(/\/v1\/[a-z/]+/g))].sort(), ['/v1/aws', '/v1/fish/speak', '/v1/fish/status', '/v1/voice/speak']);
});

test('interiors-panel.js: mounted from editor.js, one pure import, no three.js, no network', () => {
  const js = read('editor/interiors-panel.js');
  assert.match(read('index.html'), /id="interiors-panel"/);
  assert.match(read('editor/editor.js'), /mountInteriorsPanel\(\{ app, say \}\)/);
  assert.match(js, /getElementById\('interiors-panel'\)/);
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/interiors.mjs']);
  assert.ok(existsSync(new URL('editor/src/interiors.mjs', dir)));
  assert.ok(!/three|fetch|XMLHttpRequest|WebSocket|sendBeacon|import\s*\(/.test(js.replace(/\/\/.*$/gm, '')), 'interiors-panel.js: no three.js, no network');
});
test('the Bible panel is wired in: mount point, editor.js mounts it, it imports only its site copy, no network', () => {
  const js = read('editor/bible-panel.js');
  assert.match(read('index.html'), /id="bible-panel"/);
  assert.match(read('editor/editor.js'), /mountBiblePanel\(\{ app, say \}\)/);
  assert.match(js, /getElementById\('bible-panel'\)/);
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/bibleref.mjs', './docread.js', './ocr.js', './src/bible.mjs']);
  assert.ok(existsSync(new URL('editor/src/bible.mjs', dir)));
  assert.ok(!/three|fetch|XMLHttpRequest|WebSocket|sendBeacon|import\s*\(/.test(js.replace(/\/\/.*$/gm, '')), 'bible-panel.js: no three.js, no network');
});

test('the guided tour is wired in: Help button and start button in the page, editor.js mounts it, it imports only site copies, no network, every target exists, no AGPL tour library', () => {
  const h = read('index.html'), js = read('editor/tour.js'), steps = read('editor/src/tour.mjs');
  for (const id of ['tour-help', 'tour-start']) assert.ok(new RegExp(`id="${id}"`).test(h), id);
  assert.match(h, />Help: guided tour<\/button>/);
  assert.match(h, /id="tour-start" type="button" hidden>/, 'the first-run offer starts hidden until the script decides');
  assert.match(read('editor/editor.js'), /mountTour\(\{ adapter, say \}\)/);
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/editor/shell.mjs', './src/editor/app.mjs', './src/tour.mjs']);   // updated: shell.mjs gives a switched-off Back its reason; still only site copies
  assert.ok(!FORBIDDEN_API.test(js) && !FORBIDDEN_API.test(steps), 'no network call');
  assert.ok(!/localStorage|sessionStorage|document\.cookie/.test(js), 'storage only through the adapter');
  assert.ok(!/\bAI\b/.test(js) && !/\bAI\b/.test(steps));
  assert.ok(!/shepherd|intro\.js|driver\.js/i.test(js + steps.replace(/^\/\/.*$/gm, '')), 'no third-party tour code');
  // every step points at an element that is in the page markup or mounted into it by an editor file
  const mounted = new Set([...h.matchAll(/id="([\w-]+)"/g)].map((m) => m[1]));
  for (const m of steps.matchAll(/target: '([\w-]+)'/g)) assert.ok(mounted.has(m[1]), 'tour target missing from the page: #' + m[1]);
  for (const id of new Set([...js.matchAll(/getElementById\('([\w-]+)'\)/g)].map((m) => m[1]))) assert.ok(id === 'syhTut' || new RegExp(`id="${id}"`).test(h), 'missing #' + id);
  // the one element that is not this page's own: the shared Syok header's Tutorial button, which may be absent (a self-hosted copy)
  assert.ok(readFileSync(new URL('test/fixtures/syok-header.standin.js', repo), 'utf8').includes('syhTut'), 'the shared header has that button');
  assert.match(js, /headerTutorial\(\) \? \{ \.\.\.step|&& headerTutorial\(\) \?/, 'the last step moves only when the header is there');
  assert.match(js, /header \?\? help/, 'and without the header focus goes back to Help');
  assert.match(js, /e\.key === 'Tab'/); assert.match(js, /role|setAttribute\('role', 'dialog'\)/);
  assert.match(read('site.css'), /\.tour-spot\{[^}]*pointer-events:none/, 'the spotlight never blocks clicks');
});
test('Bible reference files: the panel reads the chosen file in the page only (File API, no network), imports the site copy, and the file input accepts only the listed types', () => {
  const js = read('editor/bible-panel.js');
  assert.ok(!FORBIDDEN_API.test(js) && !FORBIDDEN_API.test(read('editor/src/bibleref.mjs')));
  assert.ok(!/FileReader|URL\.createObjectURL/.test(js), 'bytes come from file.arrayBuffer() only');
  assert.match(js, /from '\.\/src\/bibleref\.mjs'/);
  assert.match(js, /accept: REF_ACCEPT/);
  assert.ok(existsSync(new URL('editor/src/bibleref.mjs', dir)));
});
test('Bible PDF and Word files: pdf.js and mammoth are exact pinned vendored copies with their licence texts, loaded lazily by docread.js only, the panel never loads them at page start, and the policy needs no change', () => {
  const { entries } = JSON.parse(readFileSync(new URL('policy/vendor.json', repo)));
  const pdf = entries.filter((e) => e.component === 'pdfjs-dist'), mam = entries.filter((e) => e.component === 'mammoth');
  assert.deepEqual(pdf.map((e) => e.path).sort(), ['site/vendor/pdfjs/LICENSE', 'site/vendor/pdfjs/pdf.min.mjs', 'site/vendor/pdfjs/pdf.worker.min.mjs']);
  assert.deepEqual(mam.map((e) => e.path).sort(), ['site/vendor/mammoth/LICENSE', 'site/vendor/mammoth/mammoth.browser.min.js']);
  for (const e of pdf) { assert.equal(e.version, '6.5.438'); assert.equal(e.licence, 'Apache-2.0'); }
  for (const e of mam) { assert.equal(e.version, '1.13.1'); assert.equal(e.licence, 'BSD-2-Clause'); }
  const sha = (f) => createHash('sha256').update(readFileSync(new URL('site/' + f, repo))).digest('hex');
  assert.equal(sha('vendor/pdfjs/pdf.min.mjs'), '3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440');
  assert.equal(sha('vendor/pdfjs/pdf.worker.min.mjs'), '1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa');
  assert.equal(sha('vendor/mammoth/mammoth.browser.min.js'), '766d130ab1feed41391ca340ac880f04452688d435d696859b9e2f5c8bbbc10e');
  assert.match(read('vendor/pdfjs/LICENSE'), /Apache License\s+Version 2\.0/);
  assert.match(read('vendor/mammoth/LICENSE'), /Redistribution and use in source and binary forms/);
  const notice = readFileSync(new URL('NOTICE', repo), 'utf8');
  assert.match(notice, /pdfjs-dist 6\.5\.438/); assert.match(notice, /Mammoth 1\.13\.1/); assert.match(notice, /JSZip 3\.7\.1/);
  const comps = JSON.parse(readFileSync(new URL('policy/components.json', repo))).components;
  assert.ok(comps.some((c) => c.name === 'pdfjs-dist' && c.licence === 'Apache-2.0' && c.version === '6.5.438'));
  assert.ok(comps.some((c) => c.name === 'mammoth' && c.licence === 'BSD-2-Clause' && c.version === '1.13.1'));
  // lazy: nothing but docread.js names the libraries, and it only imports them inside functions
  for (const f of ours.filter((x) => x.endsWith('.js') || x.endsWith('.html'))) if (f !== 'editor/docread.js') assert.ok(!/vendor\/(pdfjs|mammoth)/.test(read(f)), f + ': only docread.js names the document libraries');
  const dr = read('editor/docread.js');
  assert.ok(!/^\s*import\b[^(\n]*['"]\.\.\/vendor/m.test(dr), 'no static import of a vendored library');
  assert.deepEqual([...dr.matchAll(/^import .* from\s+'([^']+)'/gm)].map((m) => m[1]), ['./src/bibleref.mjs']);
  assert.ok(!/<script[^>]*(pdf|mammoth)/i.test(read('index.html')));
});
test('the Content-Security-Policy is unchanged by PDF and Word reading: pdf.js runs from a same-origin module worker, and no script-src, worker-src or default-src is added', () => {
  const content = /content="([^"]*)"/.exec(CSP_META.exec(read('index.html'))[0])[1];
  assert.ok(!/script-src|worker-src|default-src|child-src/.test(content));
});
test('Bible OCR: tesseract.js, its WebAssembly core and ONE English language file are exact pinned vendored copies with their licence texts, loaded lazily by ocr.js only, every path is a local constant, and the policy needs no change', () => {
  const { entries } = JSON.parse(readFileSync(new URL('policy/vendor.json', repo)));
  const mine = entries.filter((e) => e.path.startsWith('site/vendor/tesseract/'));
  assert.deepEqual(mine.map((e) => e.path).sort(), ['site/vendor/tesseract/LICENSE', 'site/vendor/tesseract/LICENSE-CORE', 'site/vendor/tesseract/LICENSE-TESSDATA', 'site/vendor/tesseract/chi_sim.traineddata', 'site/vendor/tesseract/eng.traineddata', 'site/vendor/tesseract/tesseract-core-simd-lstm.wasm.js', 'site/vendor/tesseract/tesseract.esm.min.js', 'site/vendor/tesseract/worker.min.js']);
  for (const e of mine) assert.equal(e.licence, 'Apache-2.0', e.path);
  const sha = (f) => createHash('sha256').update(readFileSync(new URL('site/' + f, repo))).digest('hex');
  assert.equal(sha('vendor/tesseract/tesseract.esm.min.js'), '64871d76c75609fd5413b88a8171e2ef40deedd77d5875ba23df104b2d05eb29');
  assert.equal(sha('vendor/tesseract/worker.min.js'), '576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d');
  assert.equal(sha('vendor/tesseract/tesseract-core-simd-lstm.wasm.js'), 'c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38');
  assert.equal(sha('vendor/tesseract/eng.traineddata'), '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2');
  assert.equal(sha('vendor/tesseract/chi_sim.traineddata'), 'a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730');
  assert.equal(statSync(new URL('site/vendor/tesseract/chi_sim.traineddata', repo)).size, 2469156);
  assert.ok(statSync(new URL('site/vendor/tesseract/eng.traineddata', repo)).size < 12000000, 'the one language file is the small official fast model, well under 12 MB');
  for (const f of ['LICENSE', 'LICENSE-CORE', 'LICENSE-TESSDATA']) assert.match(read('vendor/tesseract/' + f), /Apache License\s+Version 2\.0/, f);
  const notice = readFileSync(new URL('NOTICE', repo), 'utf8');
  assert.match(notice, /Tesseract\.js 7\.0\.0/); assert.match(notice, /Tesseract\.js-core 7\.0\.0/); assert.match(notice, /tessdata_fast/);
  const comps = JSON.parse(readFileSync(new URL('policy/components.json', repo))).components;
  for (const [name, version] of [['tesseract.js', '7.0.0'], ['tesseract.js-core', '7.0.0'], ['tessdata-fast-eng', '4.0.0-fast@87416418'], ['tessdata-fast-chi-sim', '4.0.0-fast@87416418']]) assert.ok(comps.some((c) => c.name === name && c.licence === 'Apache-2.0' && c.version === version), name);
  // lazy: nothing but ocr.js names the engine folder, and ocr.js only imports it inside a function, by constants
  for (const f of ours.filter((x) => x.endsWith('.js') || x.endsWith('.html'))) if (f !== 'editor/ocr.js') assert.ok(!/vendor\/tesseract/.test(read(f)), f + ': only ocr.js names the OCR engine');
  const o = read('editor/ocr.js');
  assert.ok(!/^\s*import\b[^(\n]*['"]\.\.\/vendor/m.test(o), 'no static import of the engine');
  assert.deepEqual([...o.matchAll(/^import .* from\s+'([^']+)'/gm)].map((m) => m[1]), ['./src/bibleref.mjs']);
  assert.ok(!/<script[^>]*tesseract/i.test(read('index.html')));
  // every path is set to our own folder, the engine's own cache is off, and the worker is a same-origin file (not a blob)
  assert.ok(o.includes("const FOLDER = new URL('../vendor/tesseract/', import.meta.url).href;"));
  assert.ok(o.includes("const WORKER = FOLDER + 'worker.min.js';") && o.includes("const CORE = FOLDER + 'tesseract-core-simd-lstm.wasm.js';"));
  assert.ok(o.includes("const LANGS = { eng: 'eng', chi_sim: 'chi_sim+eng' };") && o.includes('createWorker(LANGS[lang], 1,'), 'languages come from a fixed two-entry table');
  assert.match(o, /workerPath: WORKER, corePath: CORE, langPath: FOLDER, workerBlobURL: false, cacheMethod: 'none', gzip: false/);
  // the engine only starts from the button: the panel calls recognizeText inside the button's click handler and nowhere else
  const panel = read('editor/bible-panel.js');
  assert.equal((panel.match(/recognizeText\(/g) || []).length, 1);
  assert.ok(panel.indexOf("ocrRun.addEventListener('click'") < panel.indexOf('recognizeText('), 'recognizeText is called inside the button handler');
  assert.match(panel, /Read text from picture \(OCR\)/); assert.match(panel, /OCR can make mistakes/);
});
test('the Content-Security-Policy is unchanged by OCR: the engine runs from a same-origin worker file with its WebAssembly core, and no script-src, worker-src, child-src, default-src, unsafe-eval or wasm-unsafe-eval is added', () => {
  const content = /content="([^"]*)"/.exec(CSP_META.exec(read('index.html'))[0])[1];
  assert.ok(!/script-src|worker-src|default-src|child-src|unsafe-eval|wasm-unsafe-eval|blob:/.test(content));
});
test('Outside-agent control: part of Settings > Advanced, off by default, sees only the editor app (no bridge, no saved endpoints), replies only to the origin that asked', () => {
  const js = read('editor/agent-panel.js').replace(/\/\/.*$/gm, ''), ed = read('editor/editor.js');
  assert.match(ed, /mountSettingsPanel\(\{ say \}\);\s*mountAgentPanel\(\{ app, say \}\);/, 'mounted right after the Advanced box exists');
  assert.deepEqual([...js.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/agentapi.mjs', './ai-changes.js']);   // updated: ai-changes.js writes the logbook row (it has no bridge and no network, checked below)
  assert.ok(!/SyokOpenWorldBridge|\.apiRaw|\bapi\(\s*['"`]\/|advsettings|bridge|Authorization|Bearer|accessToken|cookie/i.test(js), 'no bridge, no sign-in, no saved endpoints');
  assert.ok(!/sessionStorage|indexedDB/.test(js));
  assert.deepEqual([...js.matchAll(/store\.(\w+)\(/g)].map((m) => m[1]).sort(), [], 'storage goes only through the pure module (the origin list)');
  assert.equal((js.match(/Object\.defineProperty\(window, OBJECT_NAME/g) || []).length, 1, 'the page object is made in one place only');
  assert.match(js, /const OBJECT_NAME = 'SyokOpenWorldAgent';/);
  assert.match(js, /ev\.source\.postMessage\(r\.message, r\.origin\)/);
  assert.equal((js.match(/postMessage\(/g) || []).length, 1, 'one postMessage call, aimed at the asking origin');
  assert.ok(!/['"`]\*['"`]/.test(js) && !/['"`]\*['"`]/.test(read('editor/src/agentapi.mjs')), 'no wildcard target or origin');
  assert.match(js, /let applied = \{ enabled: false, config: loadAgentConfig\(store\) \};/, 'the on switch is never read from storage');
  assert.match(js, /textContent: 'Outside-agent control \(off\)'/);
  assert.match(js, /id: 'agent-apply', type: 'button', textContent: 'Apply', disabled: true/);
  assert.match(js, /AGENT_CONSENT_TEXT/);
  assert.ok(!/window\.SyokOpenWorldAgent\s*=|SyokOpenWorldAgent'\]\s*=/.test(read('editor/editor.js') + read('site.js') + read('bridge.js')), 'nothing outside the panel makes the page object');
  assert.ok(existsSync(new URL('docs/agent-api.md', repo)));
  assert.ok(!/SyokOpenWorldBridge|fetch\(|XMLHttpRequest|\.api\(|sessionStorage|localStorage/.test(read('editor/ai-changes.js')), 'the change line and logbook have no bridge and no network');
});
test('Clip check: the Film panel reads clips through clip-reader.js, shows advice only, and never touches the send gate or the upload guard', () => {
  const fp = read('editor/film-panel.js'), cr = read('editor/clip-reader.js').replace(/\/\/.*$/gm, '');
  assert.deepEqual([...cr.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/clipcheck.mjs']);
  assert.ok(!/localStorage|sessionStorage|indexedDB|\.api\(|bridge/i.test(cr), 'the clip is read on this device and kept nowhere');
  assert.equal((cr.match(/URL\.createObjectURL\(/g) || []).length, 1); assert.equal((cr.match(/URL\.revokeObjectURL\(/g) || []).length, 1);
  const a = fp.indexOf('function drawClipChecks'), b = fp.indexOf("clipPick.addEventListener('change'");
  assert.ok(a > 0 && b > a);
  assert.ok(!/gate\.|checkBlocked|overrideCheck|unstage|staged|send\.disabled|buildSendRequest/.test(fp.slice(a, b)), 'the clip check does not touch the send gate');
  assert.match(fp, /buildStageCall\(\{ blob: lastClip\.blob \}\)/, 'the upload still goes through the guarded builder');
  assert.match(read('editor/src/clipcheck.mjs'), /import \{ checkStage \} from '\.\/clipupload\.mjs';/);
  for (const id of ['film-clipcheck-recorded', 'film-clipcheck-file', 'film-clipcheck-summary', 'film-clipcheck']) assert.ok(fp.includes(`'${id}'`), id);
});
test('Clip check sound level: clip-reader measures a small MP4 with an OfflineAudioContext only (no device, no network, no new import), the level rule is advice and the page rules are unchanged', () => {
  const cr = read('editor/clip-reader.js').replace(/\/\/.*$/gm, ''), h = read('index.html');
  assert.match(cr, /OfflineAudioContext/); assert.match(cr, /decodeAudioData/); assert.match(cr, /levelOfSamples/);
  assert.ok(!/new\s+(webkit)?AudioContext|createMediaElementSource|getUserMedia|fetch\s*\(|XMLHttpRequest/.test(cr), 'a live AudioContext opens a sound device; the level is measured offline');
  assert.match(cr, /MAX_AUDIO_DECODE_BYTES = 16 \* 1024 \* 1024/);   // small files only
  assert.match(cr, /out\.hasAudio === true && blob\.size <= MAX_AUDIO_DECODE_BYTES/);   // only a clip that has a sound track is decoded
  assert.deepEqual([...cr.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/clipcheck.mjs']);
  assert.match(h, /<meta http-equiv="Content-Security-Policy" content="connect-src 'self' https:\/\/syok-ai-router\.hosehmanagement\.workers\.dev [^"]*">/);   // the page's content rules did not change for this
  assert.ok(!/default-src|script-src|media-src/.test(h.match(/Content-Security-Policy" content="([^"]*)"/)[1]));
  const fp = read('editor/film-panel.js'), a = fp.indexOf('function drawClipChecks'), b = fp.indexOf("clipPick.addEventListener('change'");
  assert.ok(!/clip_silent/.test(fp.slice(a, b)), 'the panel shows whatever rows checkClip returns; it has no special case for the silent advice');
});
test('the clarifying question is wired into the page: its box is in index.html, editor.js asks before sending, the panel imports only site copies and the question never reaches the network by itself', () => {
  const h = read('index.html'), ed = read('editor/editor.js'), cp = read('editor/clarify-panel.js');
  for (const id of ['nl-clarify', 'nl-clarify-question', 'nl-clarify-choices', 'nl-clarify-skip']) assert.match(h, new RegExp(`id="${id}"`));
  assert.match(h, /id="nl-clarify"[^>]*\bhidden\b/);
  assert.match(ed, /mountClarify\(\{ root: \$\('nl-clarify'\), nlCtl, input: nlInput \}\)/);
  assert.match(ed, /clarifier\.go\(nlInput\.value\)/); assert.match(ed, /clarifier\.go\(r\.text\)/);
  assert.ok(!/nlCtl\.submit\(nlInput\.value\)/.test(ed), 'the words box must go through the question first');
  assert.deepEqual([...cp.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./src/clarify.mjs']);
  assert.ok(existsSync(new URL('editor/src/clarify.mjs', dir)));
});
test('the viewport loop does not draw while the recorder draws the shoot (two renderers on one scene made the recording time depend on machine load)', () => {
  const ed = read('editor/editor.js');
  // updated: the loop now draws only when something changed. It still leaves before drawing while the recorder runs, and it has one draw call.
  assert.equal((ed.match(/renderer\.render\(/g) ?? []).length, 1);
  const guard = ed.indexOf('if (scene.userData.recording) { invalidate(); return; }');
  assert.ok(guard > 0 && guard < ed.indexOf('renderer.render(scene, camera)'));
  assert.match(read('editor/recorder.js'), /scene\.userData\.recording = true;/);
  assert.match(read('editor/recorder.js'), /scene\.userData\.recording = false;/);
});
test('the Interiors panel offers the four walls for the door and for the window, built from the pure openingsFor', () => {
  const js = read('editor/interiors-panel.js');
  assert.match(js, /id: 'room-door-wall'|wallSelect\('room-door-wall'/); assert.match(js, /wallSelect\('room-window-wall'/);
  assert.match(js, /for \(const w of WALLS\) sel\.append/);
  assert.match(js, /openingsFor\(room, \{ doorWall: doorWall\.value, windowWall: windowWall\.value \}\)/);
  assert.ok(!/defaultOpenings/.test(js));
});
test('later fixes: top-bar Tutorial button starts the guided tour (never by itself); Settings panel is mounted with and without WebGL', () => {
  const h = read('index.html'), js = read('editor/tour.js'), ed = read('editor/editor.js');
  assert.match(h, /<header class="top">[\s\S]*?<button id="top-tutorial" type="button"[^>]*>Tutorial<\/button>[\s\S]*?<\/header>/);
  assert.match(js, /getElementById\('top-tutorial'\)[\s\S]*addEventListener\('click', open\)/);
  assert.ok(!/\bopen\(\);?\s*$/m.test(js.replace(/\/\/.*$/gm, '')), 'the tour is never opened by a bare call');
  assert.equal((ed.match(/mountSettingsPanel\(\{ say \}\)/g) ?? []).length, 2, 'once in the no-WebGL branch, once in the WebGL branch');
  const noGl = ed.slice(ed.indexOf('if (!renderer) {'), ed.indexOf('} else {', ed.indexOf('if (!renderer) {')));
  assert.match(noGl, /mountSettingsPanel\(\{ say \}\)/);
});

test('Captured panel: Spark is our own pinned MIT copy, loaded only when a file is picked, and the page rules and Content-Security-Policy do not change', () => {
  const { entries } = JSON.parse(readFileSync(new URL('policy/vendor.json', repo)));
  const sp = entries.filter((e) => e.component === 'spark');
  assert.deepEqual(sp.map((e) => e.path).sort(), ['site/vendor/spark/LICENSE', 'site/vendor/spark/spark.module.min.js']);
  assert.ok(sp.every((e) => e.licence === 'MIT' && e.version === '2.4.0'));
  assert.match(read('vendor/spark/LICENSE'), /The MIT License/); assert.match(read('vendor/spark/LICENSE'), /WORLD LABS TECHNOLOGIES/);
  assert.match(sp.find((e) => e.path.endsWith('.js')).source, /tarball sha256 1d566126a4cd13400d3f2f4bc0dd79fca75224b25d1dbb4b465d2c16bc7798e7/);
  const notice = readFileSync(new URL('NOTICE', repo), 'utf8');
  assert.match(notice, /Spark 2\.4\.0 by World Labs Technologies/); assert.match(notice, /fflate/); assert.match(notice, /zlib-rs/); assert.match(notice, /tiny-keccak/);
  // the importmap already maps three and three/addons/ (Spark imports three/addons/postprocessing/Pass.js): it is unchanged, and that file is vendored
  assert.ok(existsSync(new URL('vendor/three/addons/postprocessing/Pass.js', dir)));
  const panel = read('editor/captured-panel.js'), ed = read('editor/editor.js');
  assert.equal((panel.match(/await import\(SPARK\)/g) || []).length, 1);
  assert.equal((panel.match(/ensureSpark\(\)/g) || []).length, 2, 'defined once, called once (inside makeMesh)');
  // updated: why - a scan the browser kept now comes back after a reload, so the one place that loads Spark (makeMesh) has two callers:
  // the file-picked handler, and bringBack, which gets there only after it has found the kept file. A page with no scan still loads nothing.
  const make = panel.indexOf('async function makeMesh('), back = panel.indexOf('async function bringBack('), picked = panel.indexOf("file.addEventListener('change'");
  assert.equal((panel.match(/makeMesh\(/g) || []).length, 3, 'defined once, two callers');
  assert.ok(panel.indexOf("await ensureSpark();") > make && panel.indexOf("await ensureSpark();") < back);
  const kept = panel.indexOf('if (!blob ||', back);
  assert.ok(kept > back && panel.indexOf('await makeMesh(', back) > kept && panel.indexOf('await makeMesh(', back) < picked);
  assert.ok(panel.indexOf('await makeMesh(', picked) > picked);
  for (const f of ['editor/editor.js', 'site.js', 'index.html']) assert.ok(!/vendor\/spark/.test(read(f)), f + ': only captured-panel.js names the Spark path');
  assert.match(ed, /mountCapturedPanel\(\{ app, scene, camera, controls, renderer, host, say \}\)/);
  assert.match(read('index.html'), /<div id="captured-panel" class="panels"><\/div>/);
  const content = /content="([^"]*)"/.exec(CSP_META.exec(read('index.html'))[0])[1];
  assert.ok(!/script-src|worker-src|default-src|child-src|unsafe-eval|wasm-unsafe-eval/.test(content));
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/.test(panel.replace(/\/\/.*$/gm, '')), 'no network API in the panel');
  assert.match(panel, /NOT the splat itself/); assert.match(panel, /Untested on real phone captures/);
});
test('Kept clips: only clipstore.js touches the browser database, nothing about them reaches the network, and the recorder hands over both passes', () => {
  const code = (f) => read(f).replace(/^\s*\/\/.*$/gm, '');
  for (const f of ours.filter((x) => x.endsWith('.js') && x !== 'editor/clipstore.js')) assert.ok(!/indexedDB/.test(code(f)), f);
  assert.match(code('editor/clipstore.js'), /indexedDB\.open\(DB, 1\)/);
  for (const f of ['editor/clipstore.js', 'editor/clip-keeper.js', 'editor/media-probe.js']) assert.ok(!/bridge|\.api\(|https?:/i.test(code(f)), f);
  assert.match(code('editor/recorder.js'), /'syok-depth-ready'/);
});
test('Film Editor: preview and export share one drawing and one mixing function, nothing reaches the network, and the export loads only the pinned Mediabunny', () => {
  const code = (f) => read(f).replace(/^\s*\/\/.*$/gm, ''), net = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b|import\s*\(/;
  const ex = code('editor/film-export.js');
  assert.ok(ex.includes("const MEDIABUNNY = '../vendor/mediabunny/mediabunny.min.mjs';")); assert.equal(ex.match(/import\s*\(/g).length, 1);
  assert.ok(!net.test(ex.replace('await import(MEDIABUNNY)', '')));
  for (const f of ['page-film-editor', 'film-draw', 'film-sound', 'film-player']) assert.ok(!net.test(code(`editor/${f}.js`)), f);
  for (const f of ['page-film-editor', 'film-draw', 'film-sound', 'film-player', 'film-export']) assert.ok(!/bridge|\.api\(|https?:/i.test(code(`editor/${f}.js`)), f);
  for (const f of ['film-player', 'film-export']) { assert.match(code(`editor/${f}.js`), /import \{ drawFrame,/); assert.match(code(`editor/${f}.js`), /from '\.\/film-sound\.js'/); }
});

test('vendored Recast (walking routes) is the pinned npm files, MIT and Zlib, with both licence texts, loaded only on demand', () => {
  const { entries } = JSON.parse(readFileSync(new URL('policy/vendor.json', repo)));
  const rc = entries.filter((e) => e.component.startsWith('recast'));
  assert.deepEqual(rc.map((e) => e.path).sort(), ['site/vendor/recast/LICENSE', 'site/vendor/recast/LICENSE-RECAST', 'site/vendor/recast/recast-core.mjs', 'site/vendor/recast/recast-navigation.wasm-compat.js']);
  for (const e of rc) assert.equal(e.version, '0.44.0');
  assert.match(read('vendor/recast/LICENSE'), /The MIT License/);
  assert.match(read('vendor/recast/LICENSE-RECAST'), /Mikko Mononen[\s\S]*'as-is'/);
  const notice = readFileSync(new URL('NOTICE', repo), 'utf8');
  assert.match(notice, /recast-navigation-js 0\.44\.0/);
  assert.match(notice, /Mikko Mononen/);
  assert.ok(!/vendor\/recast/.test(read('index.html')), 'the page does not load it at start');
  assert.ok(!/^\s*import\s[^;]*vendor\/recast/m.test(read('editor/walking.js')));
});

/* The header every Syok tool shares lives on Syok's own site. A copy of this page anywhere else must not ask for it. */
test('the shared header is asked for only on Syok\'s own site (or when a test names it)', () => {
  assert.match(read('index.html'), /<script src="syok-header-adapter\.js"><\/script>/);
  const asked = (hostname, named) => {
    const added = [], classes = new Set();
    const window = {
      SYOK_HEADER_URL: named, location: { hostname }, setTimeout: () => 0,
      document: { documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } }, head: { appendChild: (n) => added.push(n) }, createElement: () => ({}), addEventListener() {}, getElementById: () => null },
    };
    new Function('window', 'setTimeout', 'clearTimeout', read('syok-header-adapter.js'))(window, () => 0, () => {});
    return { src: added.map((n) => n.src), waits: classes.has('syh-wait') };
  };
  for (const host of ['syok-ai.com', 'www.syok-ai.com', 'world.syok-ai.pages.dev']) assert.deepEqual(asked(host), { src: ['/syok-header.js'], waits: true }, host);
  for (const host of ['localhost', '127.0.0.1', 'example.org', 'notsyok-ai.com', 'syok-ai.com.example.org', 'my.github.io']) assert.deepEqual(asked(host), { src: [], waits: false }, host);
  assert.deepEqual(asked('localhost', '/test-header.js'), { src: ['/test-header.js'], waits: true });
});
