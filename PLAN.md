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
| Trial job: Syok Code builds and tests a 3D scene (headless browser, screenshots) | not started | unproven on record |
| Hands-on comparison of open director stages (Blockout, 3D Director Desk, Director Stage), one choice | done | docs/director-stage-comparison.md. Choice: Blockout (Apache-2.0), narrowed to its engine, document model and operation layer, NOT its Electron shell (it is a desktop app, needs a browser port). Fallback: NTnewStudent/director-stage (MIT). Limits: editor not clicked through, no export run, "Director Stage" = NTnewStudent/director-stage, resolved from the project record. |
| Test: three.js generators and the splat viewer (Spark) share one scene on a weak laptop | done | PR #4 merged, test/scene/ and scene.yml green. three 0.188.0 (MIT) and Spark 2.4.0 (MIT) draw in one scene and camera, non-blank pixel check passes. three has no GaussianSplat object. Software render only: 55 ms per frame at 640x360 on 2 CPU cores, NOT a weak-laptop number. Depth occlusion between splats and meshes not tested. |
| Confirm the free built-in AI model needs no key, against current code | done | Checked in router code: chain gpt-oss-120b, llama-3.3-70b, gemma-4-26b on the user's own Cloudflare Workers AI (about 10,000 free units per day), needs a free Cloudflare account so it is not keyless; shared rescue 30 per user per day. Structured-output quality unproven: see the live JSON test item. |
| Size the browser port of Blockout (engine, document model, operations; drop Electron and ffmpeg) | done | docs/blockout-port-sizing.md (PR #7, green). Engine bundles for the browser with 0 errors and no Node APIs; 55 window.blockout calls in the renderer (26 trivial, 21 medium, 8 hard: ffmpeg export pipe and the local control server). Browser and Node give identical camera results at t=0 and t=1. Estimate (judgment): about 8 jobs for a first release, 13 to 14 for parity; video export is the least certain. Not proven: editor run in a browser, actor tracks, three 0.170 vs 0.188 merge. |
| Live JSON test: free built-in model returns valid operations for words, with validate-and-retry | in progress | Harness merged (PR #6, 24 tests green with a scripted mock model): src/words.mjs, 20 sentences, scripts/run-trial1.mjs. The real run needs a model endpoint URL, token and model name from the owner. No pass bar set yet (suggested 15 of 20 usable, mean attempts 1.5 or less). |
| Frame time on a real weak laptop; splat and mesh depth occlusion | not started | scene test only proves both draw |
| Trial 1: twenty varied sentences each give a usable scene (one week, stop rule) | not started | |
| Trial 2: captured place stays recognisable after a video engine repaints a whitebox shot (one week, stop rule) | not started | |
| Trademark search by a professional before the name is fixed | not started | owner's call |

Phases 1 to 9 follow the masterplan; items are added here when their phase starts.
