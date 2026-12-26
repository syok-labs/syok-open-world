# Syok Open World

An open-source, browser-based 3D world builder. Describe a place in words, get a checked and editable 3D world, shoot it with a virtual camera, and turn the approved shots into film.

**Browsers:** the editor is tested in headless Chrome in CI. A one-off check of the same e2e tests in Firefox 162 found 31 of 35 runs passing, with the 4 failures explained, and no WebGL in true headless Firefox; see [docs/browser-support.md](docs/browser-support.md). Safari and Edge were not tested.

Status: Phase 1 in progress. The page has a template-based editor (move, delete, undo, save, export .glb); building a world from words is not wired in yet. Nothing is released yet. The plan, with each item's status and evidence, will live in PLAN.md in this repository.

## What is open and what is Syok

- Open (this repository, Apache-2.0): the editor, the world file format, the operation schema, the licence gate and the tests.
- Syok (syok-ai.com): the hosted page at syok-ai.com/syok-open-world that runs this same code, the sign-in bridge, and the optional app inside Syok. The Syok website copy must match this repository, and a sync check fails when it does not.
- Your own accounts: heavy jobs run on a GPU you rent yourself, and paid video engines run only on your own key. Nothing is bundled.

## How cast people look

Every cast person is a small figure of simple shapes with their own height, build, clothes, hair or hat and skin tone, worked out from the person's id, so people in a shot can be told apart. Worlds saved earlier open unchanged and get the looks too. In the Shoot panel, select a person to change any of it (one change is one Undo step), give them a backpack or a guitar case, or go back to the automatic look. Names above people can be switched off; they are never in a recording. A crowd is still drawn as plain identical bodies.

## Human heads (GNM)

A cast person can have a real human head instead of the simple one. The head comes from Google's GNM Head, a free parametric 3D head model (Apache-2.0). You pick a few settings and the head is built from them in your browser:

- gender (female or male) and ethnicity (middle eastern, asian, white, black): these steer the shape of the face;
- a seed number: the same seed and settings always give the same head, on every computer;
- an expression (happy, surprise, wink and 17 more) and how strong it is (0 to 1);
- which way the head turns (yaw) and nods (pitch), and an optional skin colour.

How to try it: in the Shoot panel press **Add person with a face** (the camera moves to look at it), or type or say a change such as "give face-1 a happy expression" (this uses the same words feature as everything else, so it needs a signed-in Syok account). Heads are drawn in flat colours (skin, eyes, teeth, tongue): no hair, no textures, on the simple figure's body. The head turns and walks with the person along its route and shows in recorded clips. Export GLB includes the head as four meshes and writes the Google credit into the file.

What it costs: the model is about 32 MB. **It is downloaded only the first time a face is needed**, never when the page opens, and your browser keeps it afterwards. It comes from this site's own folder (`site/vendor/gnm`), not from Google or any other host. The page keeps working without it: heads then show as plain boxes.

How accurate it is (measured, see `test/gnm.test.mjs`): we ported Google's Python code to JavaScript and compared the meshes on four test heads. The port matches Google's code to 0.0001 mm when both use the same numbers. To keep the download small we rounded the stored numbers; against Google's original full-precision weights the largest difference we measured is 0.17 mm (on the most extreme test head), far below what you can see.

Licence: Apache-2.0, Copyright 2026 Google LLC, see NOTICE and `site/vendor/gnm/LICENSE-GNM`. Our `gnm.mjs` and the data files are changed copies, not Google's originals. The one-off tools that made them are in `tools/gnm/` (documented, not run by the site).

## Check this clip and outside-agent control (Phase 8)

- **Check this clip** (Film panel): choose a clip that came back from an engine, or press **Check the recorded clip**, and the page checks it on your device (nothing is uploaded): length against the shot, picture size and shape against the camera, mostly black or frozen frames, and a missing or silent sound track when the shot has sound cues (the sound of a small MP4 is measured on your device by the browser's own decoder; a silent track only gets a warning). The results are advice next to **Check this shot**; they never change what you can send, and the upload guard is untouched. Logic: `src/clipcheck.mjs` (tests: `test/clipcheck.test.mjs`, `test/e2e/clipcheck.mjs`).
- **Outside-agent control** (Settings > Advanced): an opt-in page API (`window.SyokOpenWorldAgent` and postMessage from an allow-list of origins) to read a world summary, check and apply operations through the editor's own validation, undo, redo and export. Off by default, off again on every page load, needs the risk box, never exposes keys or endpoints and makes no network calls. See [docs/agent-api.md](docs/agent-api.md).

## Mountains and world files

- **Ground as tall as a real mountain.** Ground heights may be anywhere from -500 m to 9000 m (it was -100 m to 100 m, which cut every hill taller than 100 m flat when an area was loaded). The view moves its far limit out to show a ground that is kilometres wide, and the haze of clear air thins in proportion for such a ground (`longViewAir` in `src/sky.mjs`); every world with a small ground is drawn exactly as before. Tests: `test/mountain.test.mjs`, `test/e2e/worldfile.mjs`.
- **A world as a file.** In Scene Builder, My worlds has **Open a world file** and **Download world file**: the file is the world text itself, read in the page and sent nowhere. This is how a world too big for the browser's own storage, or one made by a script, is kept and opened.

## Licence

Apache-2.0, see LICENSE. See NOTICE for credits. The planned base is Blockout by Sam Wasserman (Apache-2.0).

## Front door

A first-time visitor sees an entry screen above the editor: what this is, three ways in, what works today and what does not yet, and the privacy facts. Its text lives in one file, `src/frontdoor.mjs`, and a test checks its evidence paths. Closing it is remembered in this browser only; it never opens for someone with a saved project or a share link.
