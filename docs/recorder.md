# Recorder spike: Mediabunny for the whitebox clip (2026-12-22)

Scope: Phase 2 recorder. Question: can we write the whitebox clip (H.264 MP4) in the browser with Mediabunny, under our Apache-2.0 repo and licence gate? Nothing is vendored by this PR. Everything marked **[measured]** I ran against the npm tarball; **[source]** is from the URL given; **[not tested]** is exactly that.

## 1. Licence verdict: compatible, with two conditions

- Mediabunny 1.66.8 is **MPL-2.0** **[measured]**: `package.json` says `"license": "MPL-2.0"`, the tarball `LICENSE` is the MPL-2.0 text (16,726 bytes), and the bundle's header says "This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0".
- Repository README (https://github.com/Vanilagy/mediabunny) **[source]**: released under MPL-2.0, "free to use for any purpose, including closed-source commercial use"; modifications you distribute must stay MPL-2.0; do not remove licence and copyright headers or claim the "Mediabunny" trademark.
- Our gate: `policy/approved.json` already lists `MPL-2.0` in `allowed_licences` **[measured]**, so `checkComponents` and `checkVendored` (src/gate.mjs) accept it. No gate code change is needed.
- Apache-2.0 compatibility: MPL-2.0 has file-level copyleft. Mozilla's FAQ (https://www.mozilla.org/en-US/MPL/2.0/FAQ/) **[source]** answers yes to combining MPL code with Apache code in one product, says new files with no MPL code are not Modifications, and that you "must inform the recipients where they can get the source" of the MPL code you distribute.
- **Condition 1: never edit the vendored files.** Our vendor.json rule already requires unchanged files pinned by sha256, so this is free. Any change would have to be published under MPL-2.0.
- **Condition 2: tell recipients where the source is.** The shipped file is minified. Put the pointer in NOTICE: https://github.com/Vanilagy/mediabunny at tag for 1.66.8 and `npm pack mediabunny@1.66.8` (the npm package contains `src/`) **[measured]**: `ls package/` shows `src`. Keep the header comment inside the vendored file (it is, byte for byte, because we do not touch it).
- Not a lawyer. Unknown: whether the owner wants a legal read of MPL §3.2 for a minified file. I think a NOTICE pointer meets it, but I have not had it reviewed.
- Verdict: **compatible; vendoring may proceed in a separate job.**

## 2. Encoding canvas frames to H.264 MP4 with WebCodecs

API, all present in the 1.66.8 type file `dist/mediabunny.d.ts` **[measured]**:
`Output`, `Mp4OutputFormat` (option `fastStart`: `false | 'in-memory' | 'reserve' | 'fragmented'`), `BufferTarget`, `StreamTarget`, `CanvasSource(canvas, encodingConfig)` with `add(timestamp, duration?, encodeOptions?)` in **seconds**, `canEncode(codec)`, `getFirstEncodableVideoCodec(codecs, {width,height,quality,bitrate,frameRate})`, `getEncodableVideoCodecs`, `registerEncoder`, `QUALITY_LOW..QUALITY_VERY_HIGH`. Docs: https://mediabunny.dev/guide/media-sources (CanvasSource, `add(timestamp, duration)`, optional `{ keyFrame: true }` to force a key frame), https://mediabunny.dev/guide/supported-formats-and-codecs (MP4 holds AVC, HEVC, VP8, VP9, AV1, ProRes; WebM holds VP8, VP9, AV1; codec availability depends on the browser; check with `canEncode` / `getFirstEncodableVideoCodec`).

Recorder loop (sketch, not run). The schedule comes from `recorderSchedule(shoot)` in `src/recorder-plan.mjs`:

```js
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, getFirstEncodableVideoCodec, QUALITY_HIGH } from './vendor/mediabunny/mediabunny.min.mjs';
const plan = recorderSchedule(shoot);                       // frames, t, camera, cut, keyFrame
const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height, frameRate: plan.fps });
if (!codec) throw new Error('This browser cannot encode video; use the image-sequence fallback');
const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
const source = new CanvasSource(canvas, { codec, bitrate: QUALITY_HIGH });
output.addVideoTrack(source, { frameRate: plan.fps });
await output.start();
for (const f of plan.schedule) {
  renderFrame(f);                                           // set camera f.camera at time f.t, hide helper lines, draw
  await source.add(f.t, f.duration, f.keyFrame ? { keyFrame: true } : undefined);   // await = backpressure
}
await source.close(); await output.finalize();
const mp4 = new Blob([output.target.buffer], { type: 'video/mp4' });
```

Points that matter:
- Render offline, one frame per loop turn, from the schedule. Do not record a live canvas in real time: the output would not be frame-exact and the depth pass could not match the colour pass.
- Same loop twice (colour, then depth with the depth material and `encodeDepth8` convention). One file each, same schedule, so frames line up.
- Force a key frame on frame 0 and each cut (`keyFrame: true` in the schedule) so a cut is a clean seek point.
- `fastStart: 'in-memory'` puts the index at the front so the file streams and plays in any player; a 10 s clip is small enough for memory. Check this at 1920x1080 on the target device **[not tested]**.
- The Blockout test in the plan (two 1920x1080 H.264 videos of 120 frames, 48 s, no graphics card) used Mediabunny in Chrome (PLAN.md / master plan quote). I did not reproduce it.

### Fallback when WebCodecs H.264 is not available

H.264 encode in WebCodecs depends on the browser and OS (some Chromium builds, Linux, and some Firefox/Android setups lack it) **[source: Mediabunny docs say availability cannot be guaranteed; the per-platform list is from my memory, not verified]**. Ladder, in order:
1. `getFirstEncodableVideoCodec(['avc','vp9','av1'])`. **MP4 can hold VP9 and AV1** (docs above), so the output stays an `.mp4`. Plays in Chrome and Firefox; QuickTime/older players may not play VP9 or AV1 **[not tested]**. Tell the user which codec was written and put it in the package manifest.
2. If `avc` is missing but the user needs H.264 for their video tool: `registerEncoder` with a `CustomVideoEncoder` subclass wrapping a WASM encoder (docs: custom encoders "can polyfill codecs that aren't supported in all browsers"). **Not chosen yet:** no candidate has been vetted. Whatever is picked must pass the licence gate (x264 is GPL, so not allowed; OpenH264 is BSD-2-Clause code but H.264 patent terms apply to anyone who builds it themselves, which is a decision for the owner). Unknown.
3. If no video codec is encodable: write a PNG image sequence plus the camera-path file and say so. Any video tool can import it. No new dependency.
4. `MediaRecorder` on `canvas.captureStream()` is **not** recommended: real-time, not frame-exact, container and codec vary.

## 3. Size of the vendored build (from `npm pack mediabunny@1.66.8`)

| File | Bytes | gzip -9 |
|---|---|---|
| `dist/bundles/mediabunny.min.mjs` (ESM, minified, single file, no imports) | 767,157 | 199,063 |
| `dist/bundles/mediabunny.mjs` (ESM, unminified) | 1,662,754 | 311,542 |
| `dist/bundles/mediabunny.worker.js` (optional) | 7,691 | 2,791 |
| `LICENSE` | 16,726 | n/a |
| whole tarball unpacked | 12,041,298 | n/a |

The README's "as small as 5 kB gzipped" **[source]** is for a tree-shaken build of a few functions. A vendored, unchanged prebuilt file cannot be tree-shaken, so our real cost is **about 767 KB raw, 199 KB gzip**. That is the whole library (readers, writers, many codecs). Loaded only on the Record button (dynamic `import()`), it does not touch first load. Making a smaller custom bundle is possible but then the file is built by us from MPL source, which breaks the "unchanged, sha256 from npm" rule; not recommended.

## 4. Vendoring plan (for a separate job; do not do it here)

Source: npm package `mediabunny@1.66.8` **[measured]**
- tarball `mediabunny-1.66.8.tgz`: sha256 `250b5175d647f969745d4eab351d39a3a0bd2039eac1c0444ebe87e4d301b2c2`
- registry integrity `sha512-/1FZuI/nWLOxvDSNTyTh5dYaVenQvAzfBm3c+jkVCiaPeuR1rSoEKS5plM8l8cJxp2TLD3BhNNtYVp4lHkh4Og==`

Exact files to copy (nothing else):

| Repo path | From the package | sha256 |
|---|---|---|
| `site/vendor/mediabunny/mediabunny.min.mjs` | `dist/bundles/mediabunny.min.mjs` | `e3792bdb58f6ea8de3d74a30b380057661a7621447a54df21090a0b3c8da8d8b` |
| `site/vendor/mediabunny/LICENSE` | `LICENSE` | `3f3d9e0024b1921b067d6f7f88deb4a60cbe7a78e76c64e3f1d7fc3b779b9d04` |

Steps:
1. `npm pack mediabunny@1.66.8`, check the tarball sha256 above, extract in an empty directory, copy the two files byte for byte.
2. Add two entries to `policy/vendor.json` in the same shape as three.js: `component: "mediabunny"`, `version: "1.66.8"`, `licence: "MPL-2.0"`, `licenceFile: "site/vendor/mediabunny/LICENSE"`, `source: "npm package mediabunny@1.66.8, dist/bundles/mediabunny.min.mjs"` (and `LICENSE`), with the sha256 values above. The LICENSE entry points at itself, as the three LICENSE entry does.
3. Add to `policy/components.json`: `{ "name": "mediabunny", "kind": "library", "licence": "MPL-2.0", "version": "1.66.8", "note": "vendored unchanged in site/vendor/mediabunny (policy/vendor.json)" }`. The gate fails without it (scripts/licence-gate.mjs checks every vendored entry has a matching component).
4. Add to `NOTICE`: the Mediabunny credit (Vanilagy and contributors), "MPL-2.0, files unmodified", and the source pointers from section 1.
5. Check `scripts/build-site.mjs` copies `site/vendor/` as it does for three (not read in this spike, **unknown**) and that `test/site.test.mjs` hash checks pass.
6. Run `npm test` and `npm run licence-gate`.
7. Load it with dynamic `import()` from the Record action only.

## 5. What this PR adds

`src/recorder-plan.mjs` and `test/recorder-plan.test.mjs`, new files only:
- `recorderSchedule(shoot, fps?)`: per frame `{ index, t, duration, camera, cutIndex, cut, keyFrame }`, plus `cuts[]` with `firstFrame` and `frameCount`. Frame boundaries use `Math.round(seconds * fps)`, the same rule as `stateAtFrame`, and a test checks they agree for every frame at 1, 24, 25, 30 and 60 fps. Frame 0 is a key frame but not a cut.
- Depth pass: `depthPassDescriptor(shoot, range?)`, `encodeDepth8`, `decodeDepth8`, `linearViewDepth`, `fitDepthRange`. Formula: `byte = round(255 * (1 - clamp((z - near) / (far - near), 0, 1)))`, near is white, z is distance along the viewing axis in metres. A single range for the whole clip, so depth does not flicker at cuts. The default range is the widest camera near/far (0.1 to 1000 m for the three-camera shoot), which gives 3.92 m per step; the descriptor warns and `fitDepthRange` gives a tight range. 8-bit depth over a fitted 3 to 35 m range is about 0.13 m per step.

## 6. Unknowns and decisions

- Real browser run of Mediabunny: **not done** (no vendored file, no headless Chrome run here). Whether H.264 encodes in the Chrome used in CI and on the owner's device is unproven; the live proof for Phase 2 needs it.
- Depth direction (near = white) and 8-bit are my choice; the owner or the target video tools may want far = white or 16-bit. Easy to flip in one place.
- OpenH264 or any WASM H.264 fallback: undecided and unvetted.
- Legal read of MPL §3.2 for a minified vendored file: not done.
- `scripts/build-site.mjs` handling of the new vendor directory: not read.

## 7. Status after the vendoring and Record button PR (2026-12-22)

- Vendored Mediabunny 1.66.8 unchanged (tarball and both file sha256 values from section 4 matched before copying). `policy/vendor.json`, `policy/components.json`, `NOTICE` updated; the licence gate passes. `test/site.test.mjs` exempts only pinned vendor files from the URL scan, and lets `site/editor/recorder.js` make exactly one dynamic import, of the vendored file by a constant path.
- Decisions applied: codec ladder avc, vp9, av1 inside MP4; no WASM H.264; if none is encodable, a PNG-sequence zip plus the camera path ("Download PNG frames"); depth near = white, 8-bit.
- Page: "Starter 3-camera shoot" (applies `threeCameraShoot` through `add_camera` and `set_cut_list`, one undo step) and "Record" (colour clip, depth clip, camera path). Pure parts are in `src/recorder-ui.mjs` and `src/zip.mjs`; the browser part is `site/editor/recorder.js`.
- Depth range is fitted per clip (cameras to the world's bounding box) and reported in the status line; depth video is 8-bit grey in a normal (limited-range) video, so decoded values are not guaranteed to be exactly the bytes drawn.
- Not covered: audio, per-camera aspect (every cut uses the first cut's aspect), 1920x1080 (the recorder writes 1280x720), real GPU speed.
