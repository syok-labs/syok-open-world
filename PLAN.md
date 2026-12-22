# Plan list

One list, one status per item, with evidence. Status: done (proven), in progress, not started. "Done" needs a link or a command that shows it.

## Phase 0: Ground rules

| Item | Status | Evidence |
|---|---|---|
| Public repo, Apache-2.0, NOTICE with Blockout credit, README with the open line | done | github.com/syok-labs/syok-open-world, files LICENSE, NOTICE, README.md on main |
| Licence gate (fails on a model or library outside the approved list) | done | policy/approved.json, src/gate.mjs, test/gate.test.mjs (red on a non-commercial model, green once removed). Merged in PR #1, public run green on main bdf2dc5. |
| World file format, five layers, save and reload unchanged | done | src/world.mjs, test/world.test.mjs. Merged in PR #1, public run green on main bdf2dc5. |
| Operation schema (words become checked operations) | done | src/ops.mjs, test/ops.test.mjs. Merged in PR #1, public run green on main bdf2dc5. |
| Plan list in the repo | done | this file Merged in PR #1, public run green on main bdf2dc5. |
| Page shell at syok-ai.com/syok-open-world, sign-in bridge, sync check against the Syok website copy | done | Shell PR #3, bridge PR #15 (tests with a fake storage and fetch). Private copy hosehmanagement/syok-ai-web PR #581 and #584, byte-identical, sync test test/open-world-site-sync.test.cjs covers 4 files and ran green in CI. Opened in the built-in browser pane on 22 Dec 2026: page loads and shows the account state ('Signed in'). Limit: the editor itself is not on the page yet. |
| Trial job: Syok Code builds and tests a 3D scene (headless browser, screenshots) | feasible, not run through the agent (owner declined the full run, 22 Dec 2026; closed as is) | Syok Code's build job is a GitHub Actions workflow (code-agent/syok-code-agent.yml, ubuntu-latest, 30 min; the agent's shell commands are capped at 120 s and no network is guaranteed). The identical workload already passes on that runner type in scene.yml. NOT done: an agent run, which needs the owner's SYOK_BASE_URL and SYOK_API_KEY repo secrets (a syk_ key from Syok > Developer API). Risk: npm ci inside the 120 s command limit. The Daytona terminal-sandbox path is unproven for Chromium. |
| Hands-on comparison of open director stages (Blockout, 3D Director Desk, Director Stage), one choice | done | docs/director-stage-comparison.md. Choice: Blockout (Apache-2.0), narrowed to its engine, document model and operation layer, NOT its Electron shell (it is a desktop app, needs a browser port). Fallback: NTnewStudent/director-stage (MIT). Limits: editor not clicked through, no export run, "Director Stage" = NTnewStudent/director-stage, resolved from the project record. |
| Test: three.js generators and the splat viewer (Spark) share one scene on a weak laptop | done | PR #4 merged, test/scene/ and scene.yml green. three 0.188.0 (MIT) and Spark 2.4.0 (MIT) draw in one scene and camera, non-blank pixel check passes. three has no GaussianSplat object. Software render only: 55 ms per frame at 640x360 on 2 CPU cores, NOT a weak-laptop number. Depth occlusion between splats and meshes not tested. |
| Confirm the free built-in AI model needs no key, against current code | done | Checked in router code: chain gpt-oss-120b, llama-3.3-70b, gemma-4-26b on the user's own Cloudflare Workers AI (about 10,000 free units per day), needs a free Cloudflare account so it is not keyless; shared rescue 30 per user per day. Structured-output quality unproven: see the live JSON test item. |
| Size the browser port of Blockout (engine, document model, operations; drop Electron and ffmpeg) | done | docs/blockout-port-sizing.md (PR #7, green). Engine bundles for the browser with 0 errors and no Node APIs; 55 window.blockout calls in the renderer (26 trivial, 21 medium, 8 hard: ffmpeg export pipe and the local control server). Browser and Node give identical camera results at t=0 and t=1. Estimate (judgment): about 8 jobs for a first release, 13 to 14 for parity; video export is the least certain. Not proven: editor run in a browser, actor tracks, three 0.170 vs 0.188 merge. |
| Live JSON test: free built-in model returns valid operations for words, with validate-and-retry | done | Real runs on @cf/openai/gpt-oss-120b via the owner's Cloudflare Workers AI, in Actions (workflow trial1). Run 1 (20 sentences, bar 15/20 and mean attempts 1.5): 11/20 usable, mean 1.30 = FAIL as defined. Causes: 7 sentences could not score by design (edit/label/nonsense on an empty world) and 2 replies had no valid JSON (long answers, no output limit set). Fix by method, not by lowering the bar: max_tokens 4096, only build sentences scored, 12 unseen sentences added, same 75% ratio and 1.5 mean. Run 2 (25 build sentences): 24/25 usable, mean 1.00 = PASS. The one miss: 'Delete everything and rebuild it as a sci-fi city' returned []. Limits: checks that replies are valid operations, not that the scene looks good; one model, one run, temperature 0. |
| Splat and mesh depth occlusion | done | PR #12, test/scene/occlusion.mjs, runs in scene.yml on SwiftShader. Same camera, only depth order swapped: mesh in front hides the splat (green), splat in front hides the mesh (magenta). Red proof: a swapped expectation fails with exit 1. Limit: dense opaque splat sheet only; sparse or translucent splats are alpha-blended and not depth-written, so a mesh shows through them (not tested). |
| Frame time on a real weak laptop | not started | Needs a real weak laptop; software render numbers do not count. Frame time is tested on the owner's machine once Phase 1 has an editor to measure. |
| Trial 1: twenty varied sentences each give a usable scene (one week, stop rule) | in progress | One-day run above passes on valid operations. The week-long trial and judging scene quality by eye are still to do. |
| Trial 2: captured place stays recognisable after a video engine repaints a whitebox shot (one week, stop rule) | designed, not run | docs/trial-2.md: Wan 2.1 VACE default (LTX optional), 12 clips, edge/structure scores plus a blind by-eye table for Lau, numeric pass bar P1 to P6 fixed before any run, stop rules R1 to R6, US$5 hard ceiling (planned US$0 on Modal free credit). Nothing generated or paid. Open: the place, the whitebox, thresholds are proposals awaiting Lau's confirmation. |
| Trademark search by a professional before the name is fixed | dropped | Owner's decision (22 Dec 2026): not wanted. Not to be raised again. |

## Phase 1: Build from words

| Item | Status | Evidence |
|---|---|---|
| Save and export: world to GLB, save/load to the user's own storage | live on the page | src/glb.mjs, src/storage.mjs (PR #20) and Save/Load/Export GLB buttons (PR #25), live on syok-ai.com/syok-open-world. GLB checked by an in-test parser and the official gltf-validator (0 errors). Not yet: opened in Blender. |
| Phase 1: terrain brushes and sky/weather (pure modules) | live on the page | src/terrain.mjs, src/sky.mjs (PR #19) and terrain/sky panels (PR #27). Live look checked only once, soft render. Rain/snow have no particles yet. |
| 30+ parametric object kinds and 10 starting templates | live on the page | src/kinds.mjs, src/templates.mjs (PR #18), template picker (PR #25). Known issue: castle house sits inside the hill. |
| Typed and spoken commands | live (typed); voice untested | src/nl.mjs, ui-nl.mjs (PRs #22, #26, #28). Live: one sentence took 24.5 s for 2 changes (22 Dec 2026, one run). 60 s whole-town target not yet shown. Mic not tested with real speech. |
| Undo/redo, shortcuts, first-run tour | live | PR #25, PR #29, private mirror #594. Tour not checked with a screen reader. |
| Standalone page is a working editor (template picker, 3D view, undo/redo, save/load, GLB export) | live on syok-ai.com/syok-open-world (PRs #25-#29, private mirrors #588, #591, #594) | src/editor/app.mjs, src/editor/scene.mjs (meshes from kinds.mjs parts), scripts/build-site.mjs (copies src/ modules into site/editor/src, test fails on any difference), site/editor/editor.js, three 0.188.0 vendored unchanged in site/vendor/three and pinned in policy/vendor.json (licence gate checks it). Tests: test/app.test.mjs, test/site.test.mjs, test/editor.test.mjs. A scripted headless Chrome run (software render) loaded the page from a local server, started a template, selected and moved an object, saved, loaded, and downloaded a .glb with no external requests. Live-checked in the built-in browser pane (soft render). Not checked on a real weak laptop, other browsers or touch. |

## Phase 2: Shoot

| Item | Status | Evidence |
|---|---|---|
| Cast, routes, cameras, timeline, cut list, export package | modules merged and wired into the world format | src/cast.mjs, routes.mjs, shoot.mjs, package.mjs (PRs #31-#33, #36). Editor shows cast and cameras as plain boxes; no cast/camera editing panel yet. |
| 10-second, three-camera whitebox clip exports and plays | live | PR #38, private mirror #596. 22 Dec 2026, built-in browser pane: Starter shoot then Record gave Whitebox clip.mp4 (H.264, 10 s, 1280x720), Depth pass.mp4 and Camera path.json in 12 s; video element decoded frames across the cuts. Not checked: other browsers, weak laptop, by-eye quality. |

## Phase 3: Real neighbourhood

| Item | Status | Evidence |
|---|---|---|
| Geography maths, elevation decode, city search (pure modules) | merged, not wired | src/geo.mjs, elevation.mjs, cities.mjs (PRs #34, #35). No map loading yet; needs a tile host and credit line, the GeoNames file hosting, and a street-search service. |

Phases 1 to 9 follow the masterplan; items are added here when their phase starts.
