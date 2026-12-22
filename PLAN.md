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
| Page shell at syok-ai.com/syok-open-world, sign-in bridge, sync check against the Syok website copy | in progress | Static shell merged (PR #3, public run green): site/, test/site.test.mjs, scripts/site-hash.mjs. Still missing: sign-in bridge and the byte-identical private copy with its sync check. Not yet opened in a browser. |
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
| Trademark search by a professional before the name is fixed | not started | owner's call |

## Phase 1: Build from words

| Item | Status | Evidence |
|---|---|---|
| Phase 1: terrain brushes and sky/weather (pure modules) | in progress | src/terrain.mjs, src/sky.mjs, ops terrain_create and terrain_brush; test/terrain.test.mjs, test/sky.test.mjs (PR pending). Not wired to any editor or renderer yet. |

Phases 1 to 9 follow the masterplan; items are added here when their phase starts.

## Phase 1: Build from words

| Item | Status | Evidence |
|---|---|---|
| 30+ parametric object kinds and 10 starting templates | in progress (PR open, not merged) | src/kinds.mjs (30 kinds, pure functions, clamped params, stated bound), src/templates.mjs (10 templates), test/kinds.test.mjs. Parts are simple primitives; not yet rendered in a browser. |
