# Blockout browser port: sizing (2026-12-22)

Question: can Syok Open World get a **browser** tool built on Blockout's engine, document model and operation layer, without the Electron shell and without GPL ffmpeg?

Evidence source: the Blockout clone at `/home/claude/w-compare/blockout` (origin `wassermanproductions/blockout`, v5.1.1, 58 commits, last commit 2026-08-04, includes the 12 Gumbii Digital Windows commits). Everything marked **[measured]** I ran or grepped; everything marked **[judgment]** is my estimate, not a measurement. No Blockout source is copied into this repo.

## 1. Result in one paragraph

The engine is pure and runs in a browser as is **[measured]**. The renderer has **zero** Node/Electron API uses. Its only coupling to the desktop shell is the `window.blockout` bridge: **55 call sites in 13 files**, all going through one 28-member interface (`BlockoutAPI` in `src/preload/index.ts`). 26 call sites are trivial, 21 medium, 8 hard. The hard ones are video export (native ffmpeg) and the agent control server. Recommendation: **port** (section 6), staged so the first release has no video export.

## 2. Measured facts

| Check | Result |
|---|---|
| Size | `src/engine` 19 files / 16,074 lines. `src/renderer` 27 files / 17,590 lines. `src/shared` 3 files / 76 lines. `src/main` 5 files / 993 lines. `src/preload` 1 file / 136 lines. |
| Node/Electron imports in `src/engine` | **0**. Only relative imports plus `../shared/portable-paths`, which is pure string code. Engine imports no `three` either. |
| Node/Electron imports in `src/renderer` | **0** (grep for `fs`, `path`, `child_process`, `os`, `crypto`, `http`, `electron`, `Buffer`, `process.*`, `__dirname`). |
| Node imports in `src/shared` | **1 file**: `config-paths.ts` (`os.homedir`, `path.posix/win32`, `process.platform/env`, 4 hits). Only `src/main` imports it. Not needed in a browser. |
| `window.blockout` in renderer / engine / shared | **55 / 0 / 0** call sites, 13 files. |
| esbuild, `platform=browser`, bundle `src/engine/*.ts` (all 19 files), no polyfills, no externals | **0 errors, 0 warnings**. |
| esbuild, browser bundle of the whole renderer `src/renderer/main.tsx` | **0 errors**, 4.95 MB unminified (includes three, React, splats lib). It bundles; it does not run without a `window.blockout` shim. Not run in a browser by me. |
| Engine minified + split (evaluate, schema, prompt, choreography) | about 34 KB gzip total across chunks. |
| `tsc --noEmit --strict` on `src/engine` + `portable-paths` alone | exit 0. |
| Blockout's own unit tests (`vitest run tests/unit`) | **886 passed, 14 files**. Most target the engine, so they stay valid for the port. |
| Browser proof (`test/port.test.mjs`) | Engine bundled for the browser, loaded into headless Chrome (`/usr/bin/google-chrome`, playwright-core 1.66.1), `ShotEvaluator.evaluate(t)` for a 2-mark camera path at t=0 and t=1: **JSON identical to the same engine in Node**. t=0: position (0,1.6,10), focal 35, vfov 0.3948082899999495. t=1: position (4,2.2,6), pan 0.5, tilt -0.1, focal 50, vfov 0.27820414266331156. The page has no `process`, `require` or `Buffer`. |

What the proof does **not** cover: the renderer in a browser, WebGL rendering, actor tracks, rig noise, mid-leg interpolation (t strictly between marks), export.

## 3. Every `window.blockout` use, classified

Counts are per call site (`grep -rn "window\.blockout"`). The "browser replacement" is my proposal **[judgment]**.

### Trivial: 26 sites (replace with a browser API or drop)

| File:line | API | Replacement |
|---|---|---|
| `App.tsx:20`, `Help.tsx:14,15`, `Timeline.tsx:292`, `Viewport.tsx:383`, `DeliverPanel.tsx:216` (6) | `platform.*` labels | `navigator.userAgent` |
| `App.tsx:28` | `openExternal` | `window.open(url, '_blank', 'noopener')` |
| `store.ts:1141,1147`, `Library.tsx:45,64`, `handler.ts:634` (5) | `presetSave/Load/List/Delete` | IndexedDB or localStorage |
| `ReferenceUnderlay.tsx:105`, `Library.tsx:694,702`, `populate.ts:18` (4) | `pickFile` | `<input type=file>` / `showOpenFilePicker` |
| `DeliverPanel.tsx:62,201,244,258,272` + `:214` (6) | `showFolder` | replace by "Download" / "Saved to" message |
| `exporter.ts:410,530`, `gltf.ts:124,125` (4) | `exportWriteFile` for a single PNG/GLB/blob | `Blob` + `<a download>` |
| | | Subtotal 6+1+5+4+6+4 = 26 |

### Medium: 21 sites (needs a storage design, but known browser APIs)

| File:line | API | Why medium |
|---|---|---|
| `App.tsx:77,82,86,88,144,172,222` (7) | `newProjectDialog`, `openProjectDialog`, `loadProject`, `saveProject`, `saveBackup` | A project is a **folder** on disk (JSON plus imported assets, scans, references). Browser needs OPFS or File System Access directory handle, plus a download/upload zip fallback for browsers without it. Autosave + backup logic stays. |
| `store.ts:1072` | `importScan` | Copy a splat/scan file into project storage. |
| `ReferenceUnderlay.tsx:33,109`, `handler.ts:620` (3) | `readProjectFile`, `importReference` | Same storage layer; also video reference playback from a blob URL. |
| `SceneManager.ts:474,564` (2) | `readProjectFile` | Same, returns `ArrayBuffer`. |
| `Library.tsx:711` | `importAsset` | Same. |
| `exporter.ts:323,331,337,338,341,343` (6) | `exportWriteFile` into a package folder (`prompt.txt`, `metadata.json`, ComfyUI workflow, stills) | Write many files: zip with fflate/JSZip, or directory handle. |
| `populate.ts:24` | `analyzeReference` (main process calls the Anthropic SDK with a key) | Needs a browser-safe path: user-supplied key (BYOK) through the Syok router, with CORS and key-storage decisions. |
| | | Subtotal 7+1+3+2+1+6+1 = 21 |

### Hard: 8 sites

| File:line | API | Why hard |
|---|---|---|
| `exporter.ts:94,122,135,143,148` | `onExportClosed`, `exportBegin`, `exportCancel`, `exportFrame`, `exportEnd` | The MP4 path renders each frame deterministically, sends PNG to a native **ffmpeg process** over stdin, and handles cancel by killing the process tree (`src/main/ffmpeg.ts`, 105 lines, spawns `child_process`). Browser needs a new encoder path: WebCodecs `VideoEncoder` plus an MP4 muxer, or ffmpeg.wasm. The reference, depth and normal passes and the vflip logic (`exporter.ts:141`) must be re-verified. H.264 encoder availability differs by browser and OS. |
| `exporter.ts:460` | `exportConcat` | Animatic/sequence concat uses ffmpeg concat. Needs a muxer-level concat or re-encode. |
| `handler.ts:659,668` | `onControlInvoke`, `controlResult` | This is the **control server on 127.0.0.1** (`src/main/control.ts`, 159 lines: random port, bearer token, descriptor file) plus `mcp/blockout-mcp.mjs` (611 lines, 34 renderer actions in `handler.ts`). A browser tab cannot listen on a port. Needs a relay (for example a Cloudflare Worker with WebSocket/SSE, or a local companion) and a changed MCP server. Security design needed (auth, origin). |

Totals: **26 + 21 + 8 = 55**. Files with call sites: `exporter.ts` 14, `App.tsx` 9, `DeliverPanel.tsx` 7, `Library.tsx` 5, `handler.ts` 4, `ReferenceUnderlay.tsx` 3, `store.ts` 3, `SceneManager.ts` 2, `Help.tsx` 2, `gltf.ts` 2, `populate.ts` 2, `Viewport.tsx` 1, `Timeline.tsx` 1.

Main-process code that is simply dropped or replaced (not in the scanned dirs): `src/main/index.ts` 386, `analyze.ts` 234, `control.ts` 159, `presets.ts` 109, `ffmpeg.ts` 105, `src/preload/index.ts` 136, `src/shared/config-paths.ts`.

## 4. Reuse vs rewrite

**Reusable unchanged** (no shell dependency found):
- All of `src/engine` (16,074 lines): types, schema/validation/serialize, `ShotEvaluator`, camera moves, gaits, motions, rigs, prompt generation, choreography, sequences.
- `src/shared/portable-paths.ts`.
- `src/renderer/viewport/builders.ts` (6,252 lines, procedural meshes), most of `Inspector.tsx` (2,135), `Timeline.tsx`, `ProjectRail.tsx`, `store.ts` (3 call sites), `export/comfy.ts`, most of `gltf.ts`, `SceneManager.ts` apart from 2 reads. The operation layer in `control/handler.ts` (34 actions on the zustand store) is reusable except 4 lines.
- The 886 unit tests.

**Must be rewritten or new:**
1. A browser implementation of the 28-member `BlockoutAPI` interface as one adapter file installed as `window.blockout`. This keeps the renderer diff tiny and makes pulling upstream fixes cheap.
2. Project storage (OPFS / File System Access / zip fallback).
3. Video export encoder (WebCodecs + muxer) and concat.
4. Agent control relay and the MCP server's transport.
5. `analyzeReference` over BYOK.
6. Web build config (Vite web target replacing electron-vite), CSP in `src/renderer/index.html` (Electron CSP currently allows `wasm-unsafe-eval` and `'self'` only; must be re-checked for hosting).

## 5. Estimate (all judgment)

A "job" is one focused piece of a few hours, finished with tests.

| # | Job | Jobs | Confidence |
|---|---|---|---|
| 1 | Web build + `window.blockout` browser shim skeleton, app boots, renderer unit tests in CI | 1 | High |
| 2 | Project storage: OPFS + directory-handle + zip import/export, autosave/backup, asset/scan/reference import | 2 | Medium |
| 3 | Presets, platform labels, `openExternal`, `showFolder` UI replacement, `pickFile` | 1 | High |
| 4 | Package export (prompt, metadata, ComfyUI JSON, stills, GLB) as a zip | 1 | High |
| 5 | Video export with WebCodecs + muxer (reference, depth, normal, animatic), cancel, determinism check vs Node | 3 | **Low** (encoder support varies; frame-exact parity with the ffmpeg path is unproven) |
| 6 | Agent control relay + MCP server change + auth | 2 to 3 | Medium-low |
| 7 | `analyzeReference` via BYOK/router | 1 | Medium |
| 8 | Syok integration: page shell, NOTICE/credit, licence gate, Chrome smoke test of the full editor (not yet done by me) | 2 | Medium |

Totals **[judgment]**: about **8 jobs** for a useful first release (jobs 1, 2, 3, 4, 8: editor, save/load, stills, packages, no video, no agent control); about **13 to 14 jobs** for parity with the desktop app including video and agent control. Not measured: runtime performance of the renderer in a browser, or WebGL differences between Electron's Chromium and users' browsers.

## 6. Risks

1. **ffmpeg is GPL in Blockout's releases** (`THIRD_PARTY_NOTICES.md`: Windows build bundles a BtbN GPL FFmpeg; macOS builds from patched sources, `third_party/ffmpeg/macos-gpl.patch`). The browser port must not ship or call it. WebCodecs uses the browser's own encoder and avoids that. ffmpeg.wasm only if built LGPL; I have not checked any specific build. Muxer library licences also need checking before adoption.
2. **Idle upstream**: last commit 2026-08-04, about 4.5 months before this check; 45 of 58 commits by the Wasserman accounts, 12 by Gumbii Digital, 1 other. Assume we fork and own it. Pulling upstream changes will be rare, so the shim design in section 4 matters less than a clean fork history.
3. **Windows patch set**: Gumbii's work (NSIS installer, ffmpeg discovery, SBOM, CI) is all desktop packaging. We should not take it, except `portable-paths.ts` which the engine imports. `MODIFICATIONS.md` says a stable or commercial distribution of that fork needs upstream/trademark permission and a GPL review. We should carry only the Apache-2.0 parts.
4. **Licence/credit**: Apache-2.0 requires keeping `LICENSE`/`NOTICE` and the "Sam Wasserman" credit (§4). Syok's licence gate (`npm run licence-gate`) should be run before any code is copied in. Nothing is copied yet.
5. **Dependency drift**: Blockout pins three 0.170 and `@mkkellogg/gaussian-splats-3d`; Syok's own scene test uses three 0.188 and Spark 2.4.0. Merging them is a real decision (one splat library, one three version) that I did not size.
6. **Unproven in a browser**: the full renderer has only been bundled, not run in a browser. Job 1 is where that risk resolves; if the editor needs more than the shim, estimates move up.
7. **Engine nondeterminism**: `createShot` seeds rig noise with `Math.random()` and ids use `Date.now()`; the proof sets none of this beyond the factory defaults and compares equal because the same JSON is fed to both. Cross-machine determinism of the evaluator was claimed by Blockout, but I only verified Chrome vs Node on one machine.

## 7. Recommendation

**Port Blockout, staged; do not switch to NTnewStudent/director-stage.**

Reasons, from the evidence above and `docs/director-stage-comparison.md`:
- The part that is hard to build (marks-based choreography, 39 camera moves, rigs, deterministic `state(t)`, schema validation, 886 tests) is already pure and now **proven to run unchanged in a browser**. director-stage (MIT) has no marks timeline in its feature list; building one is more work than the 8 jobs above.
- The shell coupling is narrow: one interface, 55 call sites, 8 hard ones, none in the engine.
- Stage the work so nothing hard blocks the first release: ship editor + save/load + stills + packages first (about 8 jobs), then video export (about 3), then agent control (about 2 to 3).

Fall back to director-stage if any of these happens: the licence/credit or trademark position on Blockout is unacceptable; job 1 shows the renderer needs much more than the shim; or video export proves impractical and the product needs it on day one.

## 8. Reproduce

```
cd test/port && npm ci
BLOCKOUT_DIR=/path/to/blockout node --test test/port.test.mjs   # from repo root
```
Needs `npm ci` done inside `$BLOCKOUT_DIR` (for esbuild) and Chrome at `/usr/bin/google-chrome` (or `CHROME_PATH`). Without `BLOCKOUT_DIR` the test prints a skip message and `npm test` still passes.
