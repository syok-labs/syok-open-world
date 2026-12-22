# Open director-stage comparison for Syok Open World (2026-12-22)

Method: every repo cloned into `/home/claude/w-compare/<owner>_<repo>` (Blockout in `/home/claude/w-compare/blockout`). Facts come from files in the clones. Test counts and screenshots come from my own runs in this sandbox. "Judgment" marks my opinion, not a fact from a repo.

## Which repos are "3D Director Desk" and "Director Stage"?

- **3D Director Desk** = `jiguang132/storyai-3d-director-desk`. The README title is "3D导演台", which translates to "3D director desk/stage". The launch is reported at <https://www.kucoin.com/news/flash/ai-short-film-creator-launches-open-source-3d-director-desk-tool>, which names the repo. I fetched that page and the repo itself.
- **Director Stage** has at least six same-named repos on GitHub (found with `gh search repos "director stage"`):
  - `NTnewStudent/director-stage`: MIT, npm package `@director-stage/core`. **Used as the "Director Stage" column below** because it is the only one that is both licensed and an embeddable code base.
  - `brockhuman/director-stage`: **no LICENSE file**, no `license` field in package.json. I treat it as not reusable.
  - `yzsp-studio/director-stage`: MIT, but it only holds a SKILL.md and reference markdown, 8 files, no application code (checked with `ls -R`).
  - Not examined: `sunnygirl-0106/canvasflow-3d-director-stage`, `376313133-boop/directors-stage-ui`, `w242686499-lgtm/magic-director-stage` (no licence reported by GitHub search).
- **Resolved (22 Dec 2026, from the project record):** the masterplan's line "Open director-stage projects already exist" lists four repos: blockout, 3d-director-desk, `NTnewStudent/director-stage` and storyai-3d-director-desk. The one literally named director-stage is NTnewStudent's, which is the column used below. No link check is needed.
- **CozyClay** (`NomaDamas/CozyClay`) is also a browser director stage. It is not one of the three requested, so it gets one row of context only (AGPL).

## Comparison table

Evidence tags: [L] licence file / package.json, [G] git log, [P] package.json, [R] README, [T] my test or run, [S] source file read.

| | **Blockout** | **3D Director Desk** | **Director Stage** (NTnewStudent) |
|---|---|---|---|
| Repo | <https://github.com/wassermanproductions/blockout> | <https://github.com/jiguang132/storyai-3d-director-desk> | <https://github.com/NTnewStudent/director-stage> |
| Licence | **Apache-2.0**. `LICENSE` is the Apache text; `package.json` says `"license": "Apache-2.0"`. `NOTICE` requires keeping the NOTICE and crediting "Sam Wasserman" (Apache §4(d)). Packaged app bundles GPL-3.0 FFmpeg (`THIRD_PARTY_NOTICES.md`). [L] | **MIT**. `LICENSE` header "MIT License, Copyright (c) 2026 YZ"; package.json `"license": "MIT"`. README says "Free to use, no restrictions". Licences of the bundled model-library assets were not checked. [L] | **MIT**. `LICENSE` "Copyright (c) 2026 Director Stage contributors"; package.json `"license": "MIT"`. [L] |
| Last commit / activity | 2026-08-04 (Linux install guide). 58 commits in full clone, v5.1.1. About 4.5 months idle at time of check. [G] | 2026-12-08. The 30-commit shallow clone holds only 4 commits, first 2026-07-06. Low commit count, but recent. [G] | 2026-09-07. 9 commits in a 30-deep shallow clone (2026-09-06 to 2026-09-07). Idle about 3.5 months. [G] |
| Stack | Electron 43 + electron-vite/Vite 8 + React 18 + three 0.170 + zustand + `@mkkellogg/gaussian-splats-3d`. TypeScript. [P] | Vite 6 + React 18 + three 0.184 + @react-three/fiber/drei + zustand + vitest. TypeScript. Pure browser. [P] | npm workspaces: `packages/core` (React component library) + `apps/playground` (Vite). three 0.185, R3F 9, React 19, i18next. Pure browser. [P] |
| Runs in a browser? | **No, as shipped.** Desktop Electron app. `src/preload/index.ts` exposes `window.blockout` through `contextBridge`. 13 renderer files reference `window.blockout`/`electron`. Export frame loop sends frames to ffmpeg in the main process (`src/renderer/export/exporter.ts` calls `window.blockout.exportWriteFile`). [S] | Yes. `npx vite` served it; screenshot taken. [T] | Yes. `npx vite` on the playground served it; screenshot taken. Ships as `<DirectorStage/>` for embedding. [T][R] |
| Size | Source ~2.1 MB. `src/engine` 16.1k lines, `src/renderer` 17.6k lines; 55 files under src. [S] | ~17.7k lines TS/TSX (including tests), 95 tracked non-asset files. [S] | ~6.8k lines TS/TSX, 89 tracked non-asset files. [S] |
| What the editor does | Previs for AI video. Scene → entities, **marks-based choreography** for camera and actors, shots own cameras, 39 camera moves, 194 character motions, rigs, real sensor/lens maths, Gaussian-splat scan import, lighting presets. [R] | Director view and camera view; 8 mannequin types and 20 poses; props and primitive shapes; crowd arrays; panorama backdrop; camera capture and screenshots; project JSON export/import; FBX/OBJ import. No timeline in the feature list. [R] | Characters, props, multiple cameras, focal length/roll, coverage presets, procedural camera moves, **path clips and keyframes**, timeline panel (`TimelinePanel.tsx`), poses, undo/redo (`history.ts`). [R][S] |
| Camera paths and timeline | Yes, first class. Camera marks plus actor marks on a shared timeline with easing, rigs, speed-sanity warnings. `src/engine/evaluate.ts` is a pure `state(t)` function. [R][S] | Not documented as a feature; "basic shot management" only. Not verified in code. [R] | Yes: keyframes and clips in the document, 5 s / 30 fps default. [S] |
| Export formats | MP4 reference, MP4 depth, MP4 normal, stills, prompt.txt, ComfyUI workflow JSON, metadata.json, animatic MP4, contact sheet, **glTF/GLB with animated camera + Blender import script**. [R][S] | PNG screenshots, project JSON. [R] | PNG still, WebM/MP4 preview clip through callbacks; scene JSON through a host adapter. [R] |
| Import | Gaussian-splat scans; reference video underlay (`ReferenceUnderlay.tsx`). **No STL import found**: `grep -i stl` in `src` returned nothing relevant. Image reference: not found in src beyond the video underlay. [S] | FBX, OBJ, glTF (`gltfImport.ts`), panorama images. No STL found in README. [R][S] | Not verified in detail. Props are a catalog (`catalog.ts`); README does not list model import. [R] |
| Tests | **886 unit tests pass** (`npx vitest run`, 14 files, 7 s). 15 Playwright e2e specs exist (`tests/e2e`); not run. [T] | 304 pass, **8 fail** of 312 in my sandbox (jsdom style/geometry assertions, e.g. `expected '57.5px' to be '92px'`). Could be environment-related; not investigated. [T] | **275 pass** (16 files, 26 s). [T] |
| Ran it? | Built (`npm run build` ok). Launched the built app under Xvfb with Electron 43: window opened, welcome screen captured, local control server came up on 127.0.0.1 (`~/.config/blockout/control.json` written). I did not click through the editor or export. [T] | Vite dev server, headless Chrome screenshot: editor UI with mannequin renders (`shots/jg.png`). [T] | Vite dev server, headless Chrome screenshot: workbench with timeline, camera preview (`shots/nt.png`). [T] |
| Extend: five-layer world file | Judgment: **medium**. Document is `ProjectDoc → Scene → {environment, entities, blocking takes (tracks), shots (camera marks), scans}`, versioned (`SCHEMA_VERSION`), validated in `src/engine/schema.ts`, stable-key JSON. Adding layers means extending `types.ts` and `schema.ts`; the engine is "no DOM, no three.js, no Electron imports" by project rule (`AGENTS.md`). [S] | Judgment: **hard**. Flat editor store with localStorage persistence; no timeline or operation layer to build on. [S] | Judgment: **medium**. Normalised document (`normalizeDirectorDocument`, version 2) with `objects`, `cameras`, `keyframes`, `clips`. Small and readable, but no environment/scan/shot layers. [S] |
| Extend: checked operation list | **Best of the three.** `src/renderer/control/handler.ts` has about 35 named operations (`add_entity`, `move_entity`, `add_actor_mark`, `add_camera_mark`, `apply_camera_move`, `set_time`, `screenshot`, `import_scan`…) exposed over a bearer-token HTTP server and an MCP bridge (`mcp/blockout-mcp.mjs`). Operations mutate through `store.mutate` (undo). They are not yet schema-validated as a closed list, but the shape exists. [S] | Judgment: **none**. Has a host-bridge (`hostBridge.ts`) for embedding only. [S] | Judgment: **low**. Pure functions in `editing.ts` and a host adapter (`DirectorHostFactory`); no named operation list. [S] |
| Extend: camera / shot / timeline layer | **Exists and tested** (see above): coverage model, rigs, 39 moves, deterministic evaluator shared by playback, export and glTF baking. [R][S] | Camera objects and capture only. [R] | Cameras plus keyframes/clips; simpler than Blockout. [S] |
| Extend: actors on routes | **Exists**: actor marks, gaits, speed warnings, path engine (`path.ts`, `gaits.ts`, `choreography.ts`), crowd/chase spawners. [S] | Not found. | Partial: path clips on objects. [R][S] |

Context row, not requested: **CozyClay** is `AGPL-3.0-or-later` (package.json, `LICENSING.md`). It is 174 MB on disk, last commit 2026-12-19, and has its own studio, MCP and workflow folders. AGPL's network-source clause (section 13) would apply to a hosted Syok Open World built on it. Not evaluated further.

## Recommendation

**Confirm Blockout as the base, but narrow decision 1 to "take Blockout's engine, document model and operation layer; do not take its Electron shell."**

Reasons:

1. **The hard parts already exist and pass tests.** Camera marks, actor routes, a deterministic `state(t)` evaluator, a versioned JSON document and a ~35-operation control surface are all in Blockout. 886 unit tests pass here. Neither alternative has the same depth (3D Director Desk has no timeline; Director Stage has a smaller keyframe model).
2. **Licence fits.** Apache-2.0 allows commercial use and forking. The cost is that the NOTICE and Sam Wasserman credit must stay.
3. **It is not a browser app today, and that matters for a "browser 3D world builder".** `src/engine` is pure TypeScript and can move as is. The renderer is React plus three.js and mostly portable, but 13 files call `window.blockout`, and export depends on native ffmpeg in the main process. Judgment: replace these with a browser adapter, and swap ffmpeg for WebCodecs or ffmpeg.wasm. That is real work I did not size.
4. **Fallback if the browser port proves too costly:** Director Stage (`NTnewStudent`, MIT) is browser-native and embeddable, but it is small and has been idle since 2026-09-07. It would be a UI reference rather than a base.
5. **Rejected:** 3D Director Desk (no timeline, no operation layer, 8 failing tests here); `brockhuman/director-stage` (no licence).

Risks to put in the plan: Blockout has had no commits since 2026-08-04. The repo carries a Windows-port patch set by a third party (`MODIFICATIONS.md`, frozen upstream base `6a85105…`). The packaged app includes GPL FFmpeg, so keep that out of a web build.

## What I could not verify

- Which "Director Stage" the masterplan meant (see top). Only NTnewStudent was examined in depth.
- Whether the three unlisted Director Stage repos are usable (not opened).
- Blockout editor behaviour beyond the welcome screen: I did not create a project, add marks or run an export. Export needs ffmpeg, which I did not install.
- Blockout Playwright e2e tests (not run), lint and typecheck (not run).
- STL, still-image and video reference import: Blockout has a video underlay and splat scans but I found no STL or image-reference import. 3D Director Desk and Director Stage import support is only as stated in their READMEs.
- Why 8 tests fail in 3D Director Desk (environment or real).
- Licences of the model assets and thumbnails bundled in 3D Director Desk and Director Stage.
- Full commit history for the Director Stage and Director Desk repos (30-commit shallow clones; counts are lower bounds for those two).
- How hard the browser port of Blockout really is (estimate only).
- Whether "five-layer world file" matches Blockout's model: I do not have the Syok five-layer spec, so the extension rows are judgments.

Files: screenshots in `/home/claude/w-compare/shots/` (`blockout.png`, `brock.png`, `jg.png`, `nt.png`). Test logs were in `/tmp/t_*.log`.
