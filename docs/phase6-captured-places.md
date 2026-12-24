# Phase 6: Captured places (design and first module)

Status: design written; two modules built: `src/capturegate.mjs` (logic only) and, new, the browser-only **ground layer** (section 7: `src/splatlayer.mjs`, `site/editor/captured-panel.js`, Spark vendored). Nothing here has run on a GPU. A splat has been loaded only from a SYNTHETIC test file (a flat square of 3,969 points made by `test/helpers/synthetic-splat.mjs`); no real phone capture has been loaded or tested.

## 1. What the plan says
Quoted from the master plan (read 23 December 2026):
- Phase 6 is "Atlas's side, captured places": photos or video of a real place become a splat or scene the world can stand on, labelled `captured`.
- Chain: **sharp-frames** picks frames (no GPU) -> **capture gate** -> **MapAnything** (Apache checkpoint) gives cameras and 3D points -> **gsplat** trains the splat on a rented GPU (or **Brush** trains it in Chrome/Edge on the user's own graphics chip, no server) -> **splat-transform** cleans, converts (.spz), makes streamed multi-detail output and **collision output** -> **Spark** shows it in the browser. **SuperSplat** is the by-hand clean-up editor. Scale: MoGe-2 (manual scale tool stays). Levelling: GeoCalib + Open3D floor plane.
- Capture gate (plan wording): blur score per frame and people masked (MediaPipe) in the browser; overlap (LightGlue with DISK or ALIKED, not SuperPoint) and coverage from estimated cameras as the short first step of the rented job; then plain-language advice to re-shoot. "No ready-made tool was found; the parts exist and the gate is built from them."
- Open risks the plan names: one browser scene has to hold Spark (classic renderer) and the newer renderer together (Phase 0 test; three.js r186 has its own splat object as an alternative); the chain of models is "unproven" and each route has a trial with a stop rule; the gsplat-to-Open3D mesh code does not exist yet.
- Live proof is run once, after every phase is built (owner's rule, 24 December 2026), never on tests alone.

## 2. What the world file already supports (read from `src/world.mjs`)
- Five layers `ground, build, cast, shoot, events`, each with a `label` from `captured, map_data, generated, hand_made`; every item may carry its own `label`. So a captured ground layer needs **no format change**: set `layers.ground.label = 'captured'` (or label single items).
- `validateWorld` checks ids, labels, cast, shoot, map items, map credits (`checkMapCredits`), sky. Unknown item kinds are left alone, so a new kind passes today. The editor already colours `captured` blue (`LABEL_COLOURS` in `src/editor/scene.mjs`).
- Not yet supported: any check of a splat item's fields, credits for captured sources, or occlusion/collider data. Those are the additions in section 4.

## 3. First module built now: `src/capturegate.mjs`
`checkCapture({ frames: [{ name?, width, height, blur?, overlap?, people? }] })` returns `{ ok, problems: [{code, severity: 'stop'|'warn', message}], advice, stats }`; `summarise(result)` gives one sentence. Never throws, caps at 2000 frames, lists at most five file names per message, does not change its input.
It checks: count (stop under 30, warn under 80), size (720 px short side), blur (stop above 25% blurry), people (stop above 30% of frames), overlap (stop if above 20% of measured frames share under half their view; warn if average under 60%), mixed sizes, missing measurements (warned, not guessed).
**Honest limits:** the numbers are starting values from common capture advice, not measured on this project's own trials; they must be tuned in the Phase 6 trial, and tightened, never loosened to make a capture pass. The module does not measure blur, people or overlap: a later browser step (and the GPU job for overlap) must supply those numbers. Real-tested: logic on fixtures only.

## 4. Design: attaching a splat as the captured ground layer
**World file (additive, validated by a later module `src/splatlayer.mjs`):**
```
layers.ground = { label: 'captured', items: [ {
  id, kind: 'splat', label: 'captured',
  src: 'captured/<name>.spz',          // file the user stores (their storage, same as clips); never a URL in our code
  format: 'spz' | 'ply',
  position: [x,y,z], rotation: [rx,ry,rz] degrees, scale: number,   // set by levelling/scale step, manual override allowed
  bounds: [minx,miny,minz,maxx,maxy,maxz],
  count: <splats>,
  collision: 'captured/<name>.collision.glb' | null,   // from splat-transform
  voxel: 'captured/<name>.voxel.json' | null,
  credit: { source, licence, note }   // the capturer's own photos = 'own capture'; required, like map credits
} ] }
```
Rules the validator should enforce: finite numbers, bounds ordered, scale 0.01..1000, `src` is a relative path with no `..` and no `http`, credit present, at most N splat items (start with 1), `.spz` or `.ply` only. Plain error messages as elsewhere.
**Loading:** the page lets the user pick the file from their storage (the same route clips use) and hands bytes to Spark. Our own files stay free of network calls (site test); Spark itself is a vendored file with a pinned sha256 in `policy/vendor.json`, per the licence gate.
**Occlusion and colliders:** splats have no solid surface, so the world cannot test against them directly. Per the plan, splat-transform makes the collision data in the user's job (or in a build step): voxelise (`--voxel-size`, default 0.05 m; `--voxel-floor-fill` for outdoor scenes, `--voxel-external-fill` plus `--voxel-carve` for rooms) and `--collision-mesh` writes a `.collision.glb`. The editor loads that GLB **invisibly** as (a) the walk/camera collider (Rapier, Phase 3 plan) and (b) a depth-only occluder, so whitebox actors can stand behind captured walls. This is the same occlusion idea Phase 0 trial 1 proved on a whitebox. The splat draws the look; the collision GLB decides what blocks. If no collision file exists the layer still shows but actors cannot be occluded or walk on it, and the editor must say so in plain words.
**Order of work (each step its own trial, stop rule, live proof):** 1 capture gate (done, logic only) -> 2 blur/people measurement in the browser -> 3 splat item validator + loader with a fixture splat -> 4 collision-GLB occluder on the fixture -> 5 rented-job route (MapAnything, gsplat or Brush) -> 6 scale and levelling -> 7 live proof with a real capture.

## 5. Licences re-read directly (23 December 2026, files opened from each repo's default branch; not from the plan)
| Tool | File opened | Licence |
|---|---|---|
| Spark (sparkjsdev/spark) | LICENSE | MIT (World Labs Technologies, Inc.) |
| splat-transform (playcanvas) | LICENSE | MIT (PlayCanvas Ltd.) |
| SuperSplat (playcanvas) | LICENSE | MIT (PlayCanvas Ltd.) |
| gsplat (nerfstudio-project) | LICENSE | Apache-2.0 |
| Brush (ArthurBrussee) | LICENSE | Apache-2.0 |
| MapAnything code (facebookresearch/map-anything) | LICENSE | Apache-2.0 |
| MapAnything Apache checkpoint (facebook/map-anything-apache) | model card header | `license: apache-2.0` |
| sharp-frames (reflct/sharp-frames-python) | LICENSE on `master` | MIT (Reflct) |
Also read in the splat-transform README: it writes `.spz`, `.ply`, SOG, GLB (KHR_gaussian_splatting), streamed/LOD, and voxel output with `--collision-mesh`. **Not re-read in this task** (so still plan-only claims): MoGe-2, GeoCalib (weights CC BY 4.0, credit line needed per plan), Open3D, LightGlue/DISK/ALIKED, MediaPipe, SpotLessSplats, Rapier. Do not add any of them to `policy/components.json` before their licence files are opened.

## 6. Unknowns
Whether Spark and the newer three.js renderer share a scene on a weak laptop (Phase 0 test result must be checked); real GPU cost and time per capture; whether the gate's starting numbers separate good captures from bad ones; whether voxel collision is accurate enough for open outdoor scenes; Brush's browser route on the owner's own hardware.

## 7. Built: load a splat as the captured ground layer (browser only)
**What it does.** The Captured panel takes a `.ply`, `.splat` or `.spz` the person picks from their own device, checks its header (point count, format, size caps: at most 3,000,000 points and 500 MB; a plain point cloud, an ASCII or big-endian `.ply`, a cut-off file and a bad `.spz` header are refused with a reason), draws it with Spark as the ground layer with a visible **captured** label, and lets the person set the real scale: press *Pick two points*, click two points on the splat (a click that falls between two blobs looks in rings up to 16 pixels around it), type the real distance in metres, press *Set real scale*. The scale is `current x typed / measured`; distances outside 0.05 to 1000 m, two clicks on one spot, and any result outside scale 0.01 to 1000 are refused, never clamped. Add, scale, hide and remove are each one Undo step (`set_captured`, an internal operation the words feature cannot use).
**Renderer choice, with evidence (24 December 2026).** Spark 2.4.0 (`@sparkjsdev/spark`, tarball sha256 `1d566126...98e7`): licence MIT, "Copyright 2026 WORLD LABS TECHNOLOGIES, INC." (LICENSE file inside the tarball and `"license": "MIT"` in its package.json); `peerDependencies: three >=0.180.0`, the vendored three is 0.188.0, and it ran with it in headless Chrome on software GL (the e2e). `dependencies` is empty: the bundle holds the JavaScript library fflate (MIT) and a WebAssembly module built from Spark's Rust code; the crates named in the wasm and the source Cargo.lock were checked on crates.io (MIT, Apache-2.0, Zlib, CC0-1.0, Unlicense-or-MIT, BSD-3-Clause; none non-permissive among about 50 checked, the rest being native-only crates). Listed in NOTICE. Size: 2.85 MB minified, loaded only when a file is picked. The page makes no new request for the splat itself: the file bytes are handed to Spark, and the e2e fails on any request outside the page's own server. The plan's other candidate, three.js's own splat object, was not used.
**What the world file keeps.** `layers.ground.items[]` gets one item `{ id: 'captured-1', kind: 'splat', label: 'captured', fileName, format, count, position, scale, scaleSet, knownMetres?, hidden, credit: { source, licence } }`. **The splat itself is not stored.** After a reload the item is there (label, scale, file name) but nothing is drawn; the panel says "pick the file again", and picking the same file restores the drawing with the saved scale. A shared world link carries the same metadata only.
**Not done in this part (still open).** Levelling (floor plane), the collision GLB / depth occluder, MoGe-2 scale estimate, the rented-GPU training and cleaning chain, recording a shoot with a splat in the scene (not tested), Firefox (not run), and every real capture. The size of a splat stays a guess until the person sets the scale (the panel says so while `scaleSet` is false). A splat has no solid surface, so whitebox actors do not stand on it or hide behind it yet.
**Tests.** `test/splatlayer.test.mjs` (header parsing, hostile inputs, a gzip bomb, scale arithmetic, item validation, operation and undo, scene), site rules in `test/site.test.mjs`, and `test/e2e/captured.mjs` in headless Chrome on software GL with the synthetic splat.
