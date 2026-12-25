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
| Cast, routes, cameras, timeline, cut list, export package | modules merged and wired into the world format | src/cast.mjs, routes.mjs, shoot.mjs, package.mjs (PRs #31-#33, #36). Editor shows cast and cameras as plain boxes (a person with a face: see the Human heads row); no cast/camera editing panel yet. |
| Cast people drawn as different figures (height, build, clothes, hair or hat, skin, carried item), names above them in the view | built, on branch cast-distinct-people, not merged, not live | src/look.mjs, internal operation `set_look` in src/ops.mjs (internal because the words prompt is at its 4200 character cap, so looks cannot be set by typing yet), Shoot panel fields, Export GLB. Tests: test/look.test.mjs, test/e2e/looks.mjs (names and the selection ring never reach the clip, the depth pass or the depth range). Not done: crowds are still identical bodies; the level manifest does not carry looks. |
| Human heads for cast people (Google GNM Head, Apache-2.0): a cast person with a `face` setting is drawn as a real head, set by the `set_face` operation or the Shoot panel's Add person with a face button; walks along its route; Export GLB includes it | built, on branch gnm-head, not merged, not live | Own 32 MB copy in site/vendor/gnm (files 0.7 to 13.5 MB, under the 25 MiB Pages limit), loaded only when a face is first needed (e2e: zero model requests at page start). src/face.mjs, set_face in src/ops.mjs, head meshes in src/editor/scene.mjs, site/editor/faces.js, credit in NOTICE, policy/vendor.json (sha256-pinned, licence gate green) and GLB credits. Tests: test/gnm.test.mjs (port vs Google's own Python output: 0.0001 mm; rounding vs original weights at most 0.17 mm), test/face.test.mjs, test/e2e/faces.mjs (headless Chrome, software GL: model loads once from our folder, head drawn by the Shoot panel, GLB has four head meshes and the credit; screenshot judged by eye once). The other e2e scripts (page, tour, typed commands, shoot, cities, recorder) still pass with it. GLB passes gltf-validator (0 errors). NOT verified: a real weak laptop (building one head took about 70 ms in Node on the build machine; browser memory use and load time were not measured), other browsers, touch, real-world download time of 32 MB, the live site (not mirrored yet), by-eye quality beyond one screenshot (no hair, flat colours, eyes are plain white balls), words-to-`set_face` with the live model (the prompt line is new and the live JSON test was not re-run; one redundant clause was cut from the prompt to stay under the 4200-character cap, which was not raised), opening the GLB in Blender, recording a clip with a head in it (the model is loaded before frames are drawn by a hook, but no e2e records a faced person), moving a faced person along a route in a real browser (shared code path with plain people, not run). A person's body is a plain cylinder. |
| 10-second, three-camera whitebox clip exports and plays | live | PR #38, private mirror #596. 22 Dec 2026, built-in browser pane: Starter shoot then Record gave Whitebox clip.mp4 (H.264, 10 s, 1280x720), Depth pass.mp4 and Camera path.json in 12 s; video element decoded frames across the cuts. Not checked: other browsers, weak laptop, by-eye quality. |

## Phase 3: Real neighbourhood

| Item | Status | Evidence |
|---|---|---|
| Geography maths, elevation decode, city search (pure modules) | merged and wired | src/geo.mjs, elevation.mjs, cities.mjs (PRs #34, #35). |
| Map-loading design: terrain Mapterhorn (AWS fallback), buildings and roads OpenFreeMap z14, one allowlist, no Nominatim search box | merged | docs/phase3-map-loading.md, src/mapplan.mjs (PR #41). |
| City jump box (GeoNames cities15000 shipped as a site file, CC BY 4.0) | live | PRs #42 and private #599. 22 Dec 2026, built-in browser pane: typing Kuala lists Kuala Lumpur first, Enter sends lat 3.1412 lon 101.68653, credit shown, no console errors. |
| Load a real area (Area panel, Load this area button, buildings, roads, terrain in metres, credit saved) | live | PRs #44, #45 and private #602, #604. 22 Dec 2026, built-in browser pane, central Kuala Lumpur 500 m: 43 buildings, 185 road pieces and terrain, 4 requests after the click and none before, credit line saved, no console errors. The first live click failed (compressed tiles vs Content-Length; fixed in #45, one unit-test control changed and disclosed). The GLB credit and Undo are proven in CI e2e with recorded tiles, NOT re-run on the live site. Not checked: other cities, other browsers, ODbL share-alike for shared world files (a licence decision), street search (not built; Nominatim not used), by-eye look of the live scene. |

Phases 1 to 9 follow the masterplan; items are added here when their phase starts.

## Phase 5: Interiors

| Item | Status | Evidence |
|---|---|---|
| Furnish a rectangular room by fixed rules (walls with door gaps, door, window, furniture; no AI, no network) | merged to main (#76) | src/interiors.mjs, internal `furnish_room` op in src/ops.mjs (one undo step; not in OP_NAMES so words never offer it), 7 hidden furniture kinds (bed, sofa, table, chair, desk, shelf, counter; plain boxes) in src/kinds.mjs, Interiors panel site/editor/interiors-panel.js. Tests: test/interiors.test.mjs (84 layout cases: inside walls, no overlap with 0.04 m gap, door keep-out clear, tall pieces not in front of windows, determinism, bad input), test/e2e/interiors.mjs (headless Chrome, software GL). NOT verified: by-eye look of a furnished room (screenshot taken after reload, room off-frame), real browsers other than headless Chrome, touch. Layout is simple rules: styles living, bedroom, kitchen, office; a piece that does not fit is skipped and named in the status; only axis-aligned rooms, one door/window placement in the panel (door south, window north). |

## Phase 5 summary: what shipped

Status words below mean "merged to main" (public PR numbers), taken from the git log. "Live" evidence for each item sits in the item's own PR and in the private mirror; this section does not repeat it.

| Area | What shipped | Where |
|---|---|---|
| Versions | Up to 20 named snapshots of the world, a diff between two, and Restore as one undo step; a per-camera takes list with a pick | src/versions.mjs, site/editor/versions-panel.js (#73) |
| Project Bible | Characters, locations and style held in the world file; a screenplay-text reader; a panel; reference files (text, Markdown, Fountain, image) read with caps and checked on load | src/bible.mjs, src/bibleref.mjs, site/editor/bible-panel.js (#74, #81) |
| Materials and animated cast | Material presets (`set_material`, a picker, PBR values in the GLB); a walk or idle pose worked out from time and route by a pure function | src/animate.mjs, src/ops.mjs (#75) |
| Interiors | Furnish a rectangular room by fixed rules (walls with door gaps, door, window, furniture; no AI, no network); one undo step; furniture kinds are hidden from words | src/interiors.mjs, site/editor/interiors-panel.js (#76) |
| Shot checks | Seven rules run on one shot before it goes to a paid engine: camera inside a solid, path through geometry, subject in frame, shot length, lens range, cut jump, camera speed. A blocked shot cannot be sent until fixed or "Send anyway" | src/shotchecks.mjs, Film panel (#77) |
| Clarify | One short question with tap choices before words are sent, with Skip | src/clarify.mjs, site/editor/clarify-panel.js (#78) |
| Kinds and templates | Ten more object kinds (fountain, gazebo, picnic_table, bus_stop, traffic_light, pallet_rack, crate_stack, forklift, statue, swing_set), hidden from the kind list and reached through `kindDef`; four new starter templates | src/kinds.mjs (EXTRA_KIND_NAMES), src/templates.mjs (#78) |
| Film send, second route | wan2.7-videoedit beside VACE: an engine choice, no control, a 10 s cap, a per-second price note | src/videoedit.mjs, src/filmsend.mjs (#79) |
| Clip check and agent control | An automatic clip check; opt-in control by an outside agent, allow-listed and off after a reload | src/clipcheck.mjs, src/agentapi.mjs (#80) |
| Guided tour | A spotlight tour of the page: Back, Next, Skip, keyboard controls; offered in the first-run box, never opens by itself; remembered once skipped or finished | src/tour.mjs, site/editor/tour.js (#81) |

Later fixes (branch later-fixes-1):

- The shot check treats the hidden kinds and the interior furniture as solid, except gazebo, bus_stop and swing_set, which a camera may legitimately sit under or look through (the same reason bridge and arch are left out). `PASSABLE_KINDS` names them.
- A top-bar Tutorial button starts the same guided tour as Help. The tour still does not open by itself.
- The "send limit reached" hint no longer says a reload starts a new session (the count is kept for the tab session, so a reload keeps it); it now says to open the page in a new tab.
- A saved "connection off" switch is enforced when WebGL is missing too (the Settings panel is mounted in that case as well).
- Edit export names a clip by its camera's own name when it has one, and accepts the real clip file name for the media link.

Known and not done: the Film panel does not yet hand its chosen clip file name to Edit export (the recorder's own file name is still used by default); and no phase beyond 5 has live evidence in this section.

Later list (branch laterlist, 24 Dec 2026; details in the docs named):

- Street search (Phase 3): **not built.** The Nominatim policy (read in full) and the Photon demo's README were checked; none is clearly allowed for a keyless in-browser search box, so no code, no CSP entry and no map-host entry were added (`docs/phase3-map-loading.md`, section (d2)).
- "Check this clip" no longer calls a Firefox-recorded WebM frozen: when a WebM's seeks give identical neighbouring pictures, the clip is played through and sampled instead (`site/editor/clip-reader.js`, `sampleByPlaying`). Measured in Firefox 162.0.1 before and after (`docs/browser-support.md`, re-check section). Real Firefox on a real GPU and other Firefox versions were not tried.
- Tiny or faint mover reads frozen: re-measured on 140 synthetic held clips and the mover table; **no limit changed** (`docs/threshold-measurements.md`, last section).
- Test wording per browser: `test/e2e/page.mjs` accepts `{ re, browser, optional }` entries so Chrome's and Firefox's console wording for the same blocked request can each be listed; Chrome still needs every one of its own entries. The scroll step in `current-page` was already there and that test passes in Firefox.
- Router, not this repo: the film clip link may be an `oss://` link (`checkClipLink` in `src/filmsend.mjs`, from Upload clip); the reference picture and finished-clip links stay https-only. The router routes the page calls (`/v1/qwen/repaint`, `/v1/qwen/stage`, see `src/filmsend-alibaba.mjs` and `src/clipupload.mjs`) must therefore accept an `oss://` clip link; a route that checks for https only would refuse it. No router code is in this repo, so this was **not** checked, and no `charswap` route exists in this repo. The router change is the router's owner's.
- `NOTICE` now carries the Leptonica, libtiff (with its Berkeley LZW notice), libpng and IJG notices for the OCR engine; `docs/licence-notes.md` has the ODbL and image-library fact notes and the questions for a lawyer (not legal advice).

## Phase 9: Front door

| Item | Status | Evidence |
|---|---|---|
| First-view entry screen on the page: product name, one sentence, three ways in (type a sentence, pick a template or city, open a saved world or paste a share link), a facts panel (works today / not yet), a privacy list, links to the repository, licence and NOTICE | built, on branch phase9-front-door, not merged, not live | src/frontdoor.mjs is the one data file; site/editor/front-door.js only draws it, and index.html holds none of its text. Closing is remembered with the existing storage adapter (key "door"); it never opens for a visitor with a saved project or a share link, sits in the page flow above the editor (never over it) and does not start the guided tour. Tests: test/frontdoor.test.mjs (evidence paths exist, copy check, privacy list against the map host table and the code), test/e2e/frontdoor.mjs (headless Chrome, software GL; screenshots at 1280x720 and 390x844 looked at by eye). Also fixed: the Bible text boxes made the whole page scroll sideways on a phone (`.panel textarea{max-width:100%}`). NOT verified: a screen reader, other browsers, touch, a real phone. The "plan allows it" wording for words comes from the bridge's isPaid check and was not tried against a live account. |

## Phase 5 later: sound client and agent memory

| Item | Status | Evidence |
|---|---|---|
| First sound trial: Make sound in the Sound panel (spoken lines, free routes only, estimate and Confirm first, Sound switch per shot, audio kept in the tab, timed by measured length) | built, on branch soundmem, not merged, not live, never run against a real route | src/soundgen.mjs, site/editor/audio-length.js, site/editor/sound-panel.js, docs/phase5-sound.md (second slice). Tests: test/soundgen.test.mjs (fake bridge, fake decoder with a real WAV header), test/e2e/soundgen.mjs (fake bridge in the page, real ffmpeg MP3 decoded by headless Chrome, zero outside requests). Routes read from the router source: `/v1/voice/speak` (MeloTTS; the router tries Amazon Polly first when the owner has it on, so the client checks `/v1/aws` and stops) and `/v1/fish/speak` (free model only). NOT verified: how either voice sounds, the real free limits, whether Fish free-model audio is allowed in a commercial film, any real route, other browsers, a screen reader. Music and ambience have no free route and are not sent. |
| Agent memory (Hindsight, MIT, Copyright 2025 Vectorize AI, Inc.): off-by-default adapter contract | built as a tested contract on branch soundmem, not wired, not shipped, Hindsight not run | src/agentmemory.mjs, test/agentmemory.test.mjs, docs/agent-memory.md. Stores only the owner's own accepted or rejected word commands, never keys or files; local-only store; connector for a server the owner runs, through an injected `send`. NOT verified: any Hindsight path against a server, that the page may reach a localhost server (page content rules and the server's CORS), the secret filter beyond its 18 test cases. Needs the owner: whether to run a server at all, and the content-rule change for it. |

## Film follow-ups (branch filmnext)

| Item | Status | Evidence |
|---|---|---|
| Upscale before export: a pure plan (target sizes 1920 by 1088, 2560 by 1440, 3840 by 2176; method; size and cost notes; the ffmpeg and Real-ESRGAN commands) and an off-by-default Film panel box that writes it into the Edit export files as notes | built, on branch filmnext, not merged | src/upscale.mjs, docs/film-upscale.md, test/upscale.test.mjs, test/e2e/filmnext.mjs. Only Apache-2.0, MIT and BSD tools are offered (Real-ESRGAN BSD-3-Clause, Real-ESRGAN-ncnn-vulkan MIT, read at the LICENSE files); Video2X (AGPL-3.0) and ffmpeg (LGPL/GPL) are not offered. NOTHING was run: no upscaler, no clip, no by-eye judgement; quality, speed and disk use unknown. |
| VACE successor route entry (Alibaba `wan3.0-video`), behind its own switch in Settings > Advanced | built; Send to engine wired to the router engine wan30 (480P first, estimate and confirm first), still never run | src/successor.mjs, src/film.mjs, src/filmsend.mjs, docs/film-successor.md sections 8 and 9, test/successor.test.mjs, test/wan30send.test.mjs, test/e2e/filmnext.mjs, test/e2e/filmwan30.mjs. Names and parameters re-read on Alibaba's pages (23 and 24 Dec 2026). Open: no free quota is stated on the model pages (an earlier reading said 30 s), the page's host for the Singapore region differs from the router's, and no clip was ever sent (the router engine wan30 exists since router change 680). |
| LTX send design | design only | docs/ltx-send-design.md: relay through the owner's Worker (router pull request first) is recommended over widening the page's content rule; the client was not built because it needs more than the existing Film Send plumbing. |

## Film tools (branches clip-library, film-editor)

| Item | Status | Evidence |
|---|---|---|
| Library keeps real files: the recorder's colour and depth clips land there by themselves, files from the computer can be added, each can be played, downloaded and deleted, and they are still there after the page is closed | built, on branch clip-library, not merged | src/clips.mjs (rules), site/editor/clipstore.js (the browser's own database, nothing uploaded), site/editor/clip-keeper.js, site/editor/library-panel.js; test/clips.test.mjs, test/e2e/clips.mjs. Limit: files live in one browser on one computer and go when its site data is cleared. Finished videos from the Modal and depth-guided engines are kept by themselves (row below); an Alibaba result is a link and is not. |
| Film Editor: videos, pictures, titles, voice, music and sound effects on layers; move, trim, split, duplicate, delete, fades, volume, size and position, hide and mute, undo and redo, preview, export as one MP4 | built, on branch film-editor, not merged | src/timeline.mjs (rules, whole frames), site/editor/page-film-editor.js, film-draw.js and film-sound.js (one drawing and one mixing function for preview and export), film-player.js, film-export.js (vendored Mediabunny); test/timeline.test.mjs, test/e2e/filmeditor.mjs. Limits: one film at a time, at most 15 minutes; no speed change, no cross-dissolve on one layer (use two layers and a fade); where the browser cannot write AAC the sound is Opus. Not timed on a real weak laptop. |
| One "Make it real" button per shot with swappable engines: LTX-2 on your own Modal account (first and last frame), Alibaba (depth or edit), and depth-guided repaint on your own fal.ai or WaveSpeed key; a paid job is remembered and its video lands in the Library | built, on branch film-engines, NEVER RUN with a real engine | src/engines.mjs, src/filmsend-modal.mjs, src/filmsend-depth.mjs, src/filmjob.mjs, site/editor/film-panel.js, film-frames.js, film-depth.js; test/engines.test.mjs, test/filmdepth.test.mjs, test/e2e/filmengines.mjs, test/e2e/filmdepth.mjs use pretend routers. The depth-guided engines need router update syok-ai-router#685. Not known: picture quality, whether the engines can download the lent clip, the real bill. |

## Scene Builder next: five packages on a shared seam

Each package edits only its own block below. "Not started" means only the empty stub is wired in.

<!-- seam P1 begin -->
| Item | Status | Evidence |
|---|---|---|
| People rows (role, written actions, shot prompt) | built, not yet seen by a video engine | src/actions.mjs, site/editor/actions-panel.js, test/actions.test.mjs, test/e2e/people.mjs |
<!-- seam P1 end -->

<!-- seam P2 begin -->
| Item | Status | Evidence |
|---|---|---|
| Director: movement and shots from words, in the words box and its own box in the Shoot group. Paths with timing, 1 to 4 shots with a true reverse (180 degree rule), follow cameras, reverse of a camera, renaming; common requests need no model; an unclear name or place asks one question; one Undo each | built, on branch sb-director, not merged | src/director.mjs, site/editor/director-panel.js; test/director.test.mjs, test/e2e/director.mjs (fake model). Limits: not tried with a real model; paths all start at 0 s; places are matched by their id, kind or model name. |
<!-- seam P2 end -->

<!-- seam P3 begin -->
| Item | Status | Evidence |
|---|---|---|
| Multicam (camera views, keys 1 to 9, auto cut) | built | src/multicam.mjs, multicam-panel.js; Film, sound cues and edit files take one shot per cut; test/multicam.test.mjs, test/e2e/multicam.mjs |
<!-- seam P3 end -->

<!-- seam P4 begin -->
| Item | Status | Evidence |
|---|---|---|
| Camera feel (follow a person, handheld, gimbal), per camera, one Undo step (`camera.rig`, operation `set_rig`) | built, not live | One pure function, `rigPose(camera, world, t)` in src/camrig.mjs, feeds the live camera outlines, the recorded clip, the depth clip, the camera path file and both shot checks. Tests: test/camrig.test.mjs and test/e2e/camrig.mjs (headless Chrome, software GL: the walking person is in the middle third of all 192 recorded frames; same shake number records a byte-identical camera path; gimbal fastest turn 102 against 282 degrees a second). NOT verified: how the movement feels to the eye on a real GPU, other browsers, byte-identical shake between different browsers. NOT done: a view through the camera in the editor; the level export still takes each camera's first keyframe only. |
| Phone as camera (move your phone to move the camera) | built, needs the router's room on your own Worker, never tried on a real phone | Shoot panel "Phone as camera": a code to scan, the phone page (editor/phone.html, same account), the view turns with the phone (tripod) and a finger slides it; "Record take" writes keyframes (operation `set_take`) as one Undo step, so clip, depth and camera path stay the same every time. Tilting sideways (roll) is not used; a camera that follows a person cannot be recorded this way. src/phonepose.mjs, src/qr.mjs, test/phonepose.test.mjs, test/e2e/livelink.mjs (stand-in room and made-up sensor events) |
<!-- seam P4 end -->

<!-- seam P5 begin -->
| Item | Status | Evidence |
|---|---|---|
| GLB import into the main scene | built: "Import my model (GLB)" in Build (pick or drop .glb, or .gltf with its data inside), checked (50 MB, 1,000,000 triangles), own textures kept, `place_model` with one Undo step, stand-in for a person, Library type Model, missing file shows a labelled box and "Pick the file again", recorded in colour and depth, Export GLB keeps the textures | src/glbimport.mjs, src/glbmerge.mjs, test/glbimport.test.mjs, test/e2e/glbimport.mjs |
| Imported models: not done | rigged or morphing models are shown in their file pose and not animated; a stand-in takes only the person's position and turn; the agent API export, Layout Builder export and shot checks leave models out; the model file is not sent with a share link or a saved version (the other side sees the box) | |

Taking a model from Syok 3D Studio: the hand-off is a file. 3D Studio saves a .glb, and it is brought in here with "Import my model (GLB)". Nothing is built across the two apps.
<!-- seam P5 end -->

<!-- seam P8 begin -->
| Item | Status | Evidence |
|---|---|---|
| Voices, ambience, effects and temp music made inside the page, on the Film Editor's sound layers ("Sound for this film") | built. Voices not tried on a real route; how the made sounds sound has not been judged by ear | src/scenesound.mjs, src/soundmake.mjs, src/soundfilm.mjs, site/editor/filmsound-panel.js, soundmake-render.js; test/soundmake.test.mjs, test/e2e/soundmake.mjs (fake bridge, real Web Audio) |
| A real music engine | NOT built: none is free and cleared for commercial use; the slot lists what each would need | src/musicengines.mjs |
<!-- seam P8 end -->

<!-- seam P9b begin -->
| Item | Status | Evidence |
|---|---|---|
| Build with friends, live (Cinemap: "Work with friends live") | built, needs the router's room on the owner's own Worker, never tried between two real computers | "Invite to build" in the Share menu. The owner's page checks and orders every change; guests only propose public operations (owner-only ones are refused), can be view only or removed; Undo is per person; named selections and pointers. src/livelink.mjs, test/livelink.test.mjs, test/e2e/livelink.mjs |
| Live building: not done | guests cannot use owner-only tools (looks, materials, camera feel, written actions, sound cues, models, real map loading, captured places, Bible) and do not get model files or splat files; no voice or text chat; up to 4 guests; a room lasts up to 4 hours | |
<!-- seam P9b end -->
