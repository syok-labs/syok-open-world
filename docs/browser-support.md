# Browser support (what was actually tested)

This page says which editor features were run in which browser, what passed, what failed and the exact reason. It is a record of one test session, not a promise. Anything not listed here was **not tested**.

## What was tested

| | Browser | How it ran |
|---|---|---|
| Main target (CI) | Google Chrome for Testing 158.0.8127.107, headless, software GL | `node test/e2e/<test>.mjs` (as `.github/workflows/e2e.yml`) |
| Checked here | **Firefox 162.0.1** (Playwright build), Linux x86-64 | the same test files, `BROWSER=firefox`, **headed under Xvfb with Mesa llvmpipe software GL** |
| Checked here | Firefox 162.0.1, true headless | only `current-page`, `settings-nogl`, `nl-words`, `shoot` (to find out what headless Firefox cannot do) |

Not tested at all: Safari / WebKit, Edge, Firefox on Windows, macOS or Android, any real GPU, any phone. Firefox ESR and other Firefox versions were not tried. The e2e tests prove page logic, files and drawn pixels with software GL; they say nothing about speed on a real GPU.

No test, assertion or threshold was changed. The only code change for this check is in `test/e2e/page.mjs`: with `BROWSER=firefox` it starts Firefox instead of Chrome (Chrome stays the default).

### How to repeat it

```
cd test/e2e && npm ci
# Firefox needs WebGL, and headless Firefox has none here, so run it headed inside a virtual display:
BROWSER=firefox FIREFOX_PATH=/path/to/firefox FIREFOX_HEADED=1 \
  xvfb-run -a -s "-screen 0 1400x1000x24 +extension GLX" env LIBGL_ALWAYS_SOFTWARE=1 node shoot.mjs
```

The Playwright 1.66.1 pinned in `test/e2e` launched this Firefox 162.0.1 build with `executablePath`; the lockfile was not touched. `ffmpeg` and `ffprobe` were installed (several tests make or read MP4 files with them).

## Results: all 35 e2e runs from `e2e.yml`, Firefox 162.0.1 headed (llvmpipe)

31 pass, 4 fail. None of the 4 failures is a confirmed bug in the editor (see the notes below the table).

| Test (feature) | Firefox | Why / exact error |
|---|---|---|
| `current-page` (page files, theme, terrain brush, sky) | **FAIL** | `terrain was raised: 0`. See note A. The terrain and sky steps are one step, so the sky slider was **not** checked by the test in Firefox. |
| `nl-words` (typed commands) | pass | |
| `guide` (first-run tour) | pass | |
| `record` (Starter shoot, Record, MP4 checked with ffprobe) | pass | Page says `Wrote H.264 (avc) in an MP4`; 240 frames, 24 fps, 10.000 s. Firefox 162 here has no `VideoEncoder` (WebCodecs), so this is the page's own encoder path. |
| `record fallback` (PNG frames zip) | pass | |
| `shoot` (Shoot panel, route, keyframe, cut list, 240 frames) | pass | |
| `faces` (GNM head, 32 MB model) | pass | |
| `mapload` (Area panel, tiles, connection switch off) | **FAIL** | All 13 steps pass. The run fails only on console-message wording. See note B. |
| `film` (Film panel) | pass | |
| `sound` (Sound panel) | pass | |
| `interiors` | pass | |
| `filmsend` | pass | |
| `filmstop` | pass | |
| `filmvideoedit` | pass | |
| `shotchecks` | pass | |
| `clipupload` | **FAIL** | All steps pass. Fails only on console-message wording (`expected problem never appeared: /console error: Failed to load resource.*413/`). See note B. |
| `share` | pass | |
| `library` | pass | |
| `versions` | pass | |
| `shotcheck` | pass | |
| `level` | pass | |
| `editexport` | pass | |
| `settings` | pass | |
| `settings-nogl` | pass | |
| `materials` | pass | |
| `bible` | pass | |
| `tour` | pass | |
| `bible-ref` | pass | |
| `bible-docs` (PDF and Word read in the page) | pass | |
| `bible-ocr` (text read from PNG, WebP, scanned PDF) | pass | Accuracy printed by the test: png 100, webp 100, pdf 100, rough 99.3 (percent). |
| `clipcheck` (Check this clip) | **FAIL** | Step "a flat grey clip is not black but IS frozen; a moving clip is neither": `Warning: 5 of 7 neighbouring sampled frames are the same picture: part of the clip looks frozen.` See note C. The step with the page's own recorded MP4 passed. |
| `clipsilent` (silent sound track, real ffmpeg MP4 files) | pass | The browser's own AAC decode (`decodeAudioData`) worked. |
| `clipmethods` (frozen and black by method, ffmpeg MP4 files) | pass | |
| `agent` (outside-agent control) | pass | |
| `clarify` | pass | |

The same four failing test files were run in the Chrome build above and all four passed there.

### Notes on the 4 failures

**A. `current-page`, terrain brush.** After the test clicks Make terrain, Firefox's scroll leaves the 3D canvas partly above the top of the window, so the test's mouse drag lands outside it. I checked by hand (a throwaway script, not committed): with the canvas scrolled to the middle of the window, the same drag in the same Firefox raised the terrain to **0.99 m** (the test wants more than 0.3). So the brush works in Firefox; the test depends on the scroll position. I did not run the sky-hour check in Firefox.

**B. `mapload`, `clipupload`.** These tests list the console and network messages they expect, written as Chrome wording (`Failed to load resource: the server responded with a status of 404`, `net::ERR_ABORTED`, `Refusing to connect ... Content Security Policy`). Firefox words the same events differently (for example `Content-Security-Policy: The page's settings blocked the loading of a resource (connect-src) at https://example.com/ ...`), so the expected messages never appear and the Firefox message counts as an unexpected error. The behaviour under test (blocked, plain message shown, nothing sent) happened: every step passed. I did not add Firefox wording to the lists, because that changes the tests.

**C. `clipcheck`, a WebM made by the browser's own recorder.** The test makes a moving clip with `MediaRecorder`. Firefox writes that WebM without a seek index. I wrote the file out and checked it: all 34 frames are different (ffmpeg frame hashes, mean frame difference about 27 of 255). But when the page seeks into it (`site/editor/clip-reader.js`, `video.currentTime = t`), Firefox returns the same picture for every seek after the first useful one (identical pixel sums at 0.70 s, 0.98 s, 1.26 s, 1.54 s, 1.83 s, 2.11 s, and the first seek never fired `seeked`). A WebM from ffmpeg, and the same Firefox file re-muxed by ffmpeg (`-c copy`, which adds the index), seeked correctly in the same Firefox. So: "Check this clip" can wrongly say "part of the clip looks frozen" for a WebM that Firefox's own recorder wrote. It is a warning only and never blocks sending. Clips from video engines and the page's own recorded clips are MP4 and passed. This is on the "later" list, not fixed here.

## What headless Firefox cannot do (found with the same tests)

Firefox 162.0.1 in true headless mode on this machine has **no WebGL**: `getContext('webgl2')` and `getContext('webgl')` both return null (`Failed to create WebGL context ... FEATURE_FAILURE_WEBGL_EXHAUSTED_DRIVERS`). Headed under Xvfb with llvmpipe it works (renderer reported as `llvmpipe`). This is a property of this headless test setup, not a statement about Firefox on a normal desktop with a GPU, which I did not test.

Without WebGL, the editor does what it was built to do: `site/editor/editor.js` shows *"This browser cannot draw 3D (WebGL is off or missing). Templates, Save, Load and Export GLB still work."* and disables **Starter shoot** and **Record** with the tooltip *"Needs 3D drawing (WebGL), which is off here."* In headless Firefox:

| Test | Result | Why |
|---|---|---|
| `settings-nogl` | pass | Made for exactly this case. |
| `nl-words` | FAIL | Its steps pass, but three.js logs `THREE.WebGLRenderer: A WebGL context could not be created` and the harness counts any console error as a failure. |
| `current-page` | FAIL | Same console error, and the terrain step cannot work without 3D. |
| `shoot` | FAIL | All 3 steps fail: they need the 3D view and Record. |

## Browser capabilities found (Firefox 162.0.1, both modes)

| Capability | Result |
|---|---|
| WebAssembly, SIMD | present (SIMD test module validated) |
| `MediaRecorder` | present; WebM yes, `video/mp4` no |
| `VideoEncoder`, `VideoDecoder`, `AudioDecoder` (WebCodecs) | **absent** (`undefined`) |
| `SharedArrayBuffer` | **absent** (page is not cross-origin isolated) |
| `AudioContext`, `OffscreenCanvas`, `Worker` | present |
| `canPlayType` H.264 / VP9 | `probably` / `probably` |
| WebGL 2 | headed (llvmpipe): yes. Headless: no |

Features that use these were exercised by the tests above (Record, `bible-ocr`, `bible-docs`, `clipsilent`) and passed in Firefox despite no WebCodecs and no SharedArrayBuffer.

## Not testable here

- Real GPU speed, memory limits and long recordings in Firefox.
- Firefox on Windows, macOS, Android; Safari; Edge.
- Whether the `Record` clips play in every player (only ffprobe was used).
- The sky-hour slider in Firefox (see note A).

## Re-check of notes A, B and C on 24 Dec 2026 (same Firefox 162.0.1 build, headed under Xvfb with llvmpipe)

The table above is kept as it was measured (31 pass, 4 fail, on the build before these changes). Only the four affected tests were run again here, not all 35, so the "31 of 35" figure shown on the page's front door was **not** updated: it describes the earlier run.

- **C, `clipcheck`: fixed in the method, measured.** Before: the step "a flat grey clip is not black but IS frozen; a moving clip is neither" failed again (`5 of 7 neighbouring sampled frames are the same picture`). Reading the same Firefox-recorded WebM both ways in a throwaway page (the picture summed at 160 by 90, 7 times from 0.1 s to 1.9 s): by seeking (the old way) the sums were 9460278, 15795870, 18412585, then 18412585 four more times (only 3 different pictures of 7, although `seeked` fired every time and `currentTime` was correct); by playing the clip through and reading at the same times they were 9460278, 14951291, 18412585, 31823200, 25499161, 23373781, 10290546 (7 different pictures, 1.96 s of playing). The fix is in `site/editor/clip-reader.js` (`sampleByPlaying`): only for a WebM whose seeks gave two identical neighbouring pictures, the clip is played through (muted, at normal speed, at most 20 s) and the pictures are read at the same times; if playing gives at least 3 pictures they replace the seeked ones. A clip that really is frozen plays back identical too, so its answer is unchanged. After: `clipcheck` passes all 7 steps in Firefox in 3 of 3 runs and in Chrome (headless, 1 run). Costs: a WebM that triggers it takes as long as the clip plays; a hidden tab slows playback, and frames not reached in time are simply not sampled. Not tried: Firefox on a real GPU, other Firefox versions, a long Firefox-recorded WebM (the test clip is 2.2 s), a Firefox WebM with real content (not a synthetic canvas).
- **A, `current-page`: passes in Firefox now (5 of 5 steps).** The scroll step (`scrollIntoViewIfNeeded` on the canvas before the drag) is already in the test, so nothing was added. Because the same step runs the terrain and the sky slider, the sky slider is now covered in Firefox too.
- **B, `mapload` and `clipupload`: pass in Firefox now (13 of 13 and 7 of 7 steps).** The tests expected Chrome's console wording. `test/e2e/page.mjs` now lets an expected-problem entry be `{ re, browser, optional }`: an entry for the other engine is not expected to appear. Chrome's entries are unchanged and each is still required in Chrome (checked: a made-up entry that never appears still fails the run in Chrome, exit 1); one Firefox entry (Firefox's words for the blocked `example.com` request) is `optional` because in one of four Firefox runs that console message did not arrive (the step that provokes the block still asserted the behaviour and passed). No assertion about what the page does was changed.
- Not re-run in Firefox: the other 31 tests. Chrome (headless) re-runs of `clipcheck`, `current-page`, `mapload`, `clipupload`, `settings-nogl` and `record` all exited 0.

