# Threshold measurements (shot checks and clip checks)

The limits in `src/shotchecks.mjs` (`LIMITS`) and `src/clipcheck.mjs` (`LIMITS`) were written as starting values from common practice. This page records what happened when they were run against real
data made on this machine: no paid call and no network beyond `npm`. The numbers below come from `node scripts/measure-thresholds.mjs` (run it again to refresh them) and the cases that matter are
pinned by `test/threshold-measurements.test.mjs`.

## What was run

- **Shots.** All 18 templates in `src/templates.mjs`, each with one person standing on the free ground spot nearest the origin (the app's own `addCastOps`; walkers use `addWaypointOps` and `setSpeedOps`).
  Cameras are made with the same operations as the Shoot panel (`add_camera` with keyframes, `ease` or `linear`) and with the Starter 3-camera shoot (`starterShootOps`). Sensible shots: static medium and wide,
  close-ups on the chest and on the face (85 mm), dolly in, 90 degree orbit, crane up, zoom, a camera that follows a walker, a runner, a bike and a car, and a still camera that watches them pass. Bad shots: aimed
  away from everybody, 0.5 s long, 14 mm, 200 mm, a 30 m/s fly-past, cuts 45 to 180 degrees apart. The geometry rules (camera inside a solid, path through a wall) have no number to measure and are not in the tables
  (they correctly fire when a camera is placed inside a building, which happens on many templates).
- **Clips.** Real H.264 MP4 files made with the system `ffmpeg 6.1` (and `ffprobe`): a normal moving clip, an almost black one, a black one, a held frame, no sound track, a silent AAC track, and clips of 1, 0.5, 0.3 and 0.2 s.
  Extra clips were encoded from frames built in code (a still textured scene with a small bright thing moving, a dark scene, a night scene with 30 bright lights) to find where the black and frozen limits sit.
  Each clip is read like `site/editor/clip-reader.js` reads it (frames at `sampleTimes()`, drawn at `sampleSize()`, sound track from the MP4 boxes) and judged by `checkClip`.
- **Real browser cross-check.** The real `site/editor/clip-reader.js` was run in headless Google Chrome on the same files. Verdicts were identical for every clip tried (moving, black, almost black, frozen, silent track,
  0.3 s, 0.2 s, still scene with a small thing moving, dark, night, black with noise). Chrome and ffmpeg scale a frame slightly differently: mean brightness of the 8,8,8 clip is 6.6 in the ffmpeg read and 8.0 in Chrome,
  and the change between frames of the small-thing clips is about 25% larger in Chrome (0.64 against 0.51 for the 1% clip), so differences under about 0.2 should not be trusted to the second decimal.

## Result: what changed and what did not

| limit | now | verdict |
|---|---|---|
| `maxCameraSpeed` 15 m/s | kept | Walking (1.4), running (4), bike (8) and a car at 50 km/h (14) do not warn; a car followed at 80 km/h (22) and a 30 m/s fly-past warn. A move with `ease` peaks at exactly 1.5 times its average speed (measured 15.0 for 40 m in 4 s), so the warning is about the peak, as its message says. |
| `minHfov` 15 / `maxHfov` 90 | kept | The app's own lenses (24, 35, 50, 85, 100 mm on the 36 mm sensor = 73.7, 54.4, 39.6, 23.9, 20.4 degrees) all pass; 14 mm (104.3) and 200 mm (10.3) warn. Edges: 18 mm (90.0) passes, 17 mm warns, 135 mm (15.2) passes, 150 mm warns. |
| `minShotSeconds` 1 | kept | 1.0 s passes, 0.9 s warns, 0.5 s warns; the starter shots (3 and 4 s) pass. |
| `flipDegrees` 120 / `samePlaceMetres` 10 | kept | 45, 90, 110, 119 degrees pass; 121, 150, 180 warn. |
| `minInFrameFraction` 0.5 | **number kept, rule fixed** | See below. A runner passing a still camera is in frame 82% of the time and a car passing 87%, so 50% was not too strict for any sensible shot measured. |
| every `clip` limit (`blackLuma` 16, `frozenDiff` 0.5, the fractions, `lengthTolerance`, sizes) | kept | See "Clip limits" below. The two false alarms found were fixed by the method, not the numbers: `FROZEN_LOCAL_DIFF` 1.5 and `BLACK_BRIGHT_LUMA` 32 (new, see "Frozen and black: the method"). |
| `SILENT_PEAK_DB` -60 / `SILENT_RMS_DB` -70 (new, advice `clip_silent`) | **added** | Measured on 15 real AAC sound tracks, in ffmpeg and in Chrome with the same result: a silent track is -120, very quiet speech-like sound (-51 peak) passes, -61 peak and a -71 average hiss warn. See "Silent sound tracks". |
| `TOP_DOWN_DEGREES` 75 (new, `cut_jump`) | **added** | A camera that looks more than 75 degrees up or down has no heading to compare; 20 top-down cases that warned 5 times by accident now never warn; real 121 to 180 degree flips still warn. See "Top-down cuts". |

### The one change: how a subject is found in frame (`src/shotchecks.mjs`)

Measured false alarm, **block** level: the check tested only the middle of the body (half its height). The Starter 3-camera shoot's own close-up camera (`cam-close`, 85 mm, 3.4 m away, aimed at the head)
is only 0.8 m tall in frame, so the middle of the body is below the picture: **18 of 18 templates** said "Nobody is ever in frame in this shot" and blocked the starter's own shot. A close-up on a face does the
same (18 of 18). After the change a subject counts as in frame when its head, middle or knees (0.9, 0.5, 0.25 of its height) is in frame: 0 of 18 fire, the bad shot "aimed away" still blocks (0% in frame, 18 of 18),
and every other row of the table is unchanged. The 50% number itself did not move. `test/threshold-measurements.test.mjs` fails on the old code (tests 2, 3 and 9) and passes on the new.

## Measured values against the limits

The tables are at the end of this page, under "Raw output": the first block is the shots, the second the clips, the third the sound tracks. The notes on the clip table come first.


## Clip limits: reading the table

- **Normal moving clips** change by 3.9 to 12.3 between frames and are 126 to 143 bright: far from both limits (0.5 and 16).
- **A held frame** decodes to a change of exactly 0.00; **black** decodes to 0 to 6.6 (Chrome: 8.0). Both are far inside their limits, so the real failures a video model most often produces are caught with a wide margin.
- **A silent audio track.** `clip_audio` only asks whether a sound track exists (`audioInMp4`), so a clip with a silent AAC track still reads `hasAudio: true` and passes that row (table B: "silent audio track", `none`).
  That row is unchanged. The miss is now covered by a separate advice row, `clip_silent`, see "Silent sound tracks" below.
- **Very short clips** are not called frozen until the 8 sample times fall on the same decoded frame: 0.3 s passes, 0.21 s (3 of 7 pairs the same) passes, 0.17 s warns, 0.1 s warns, one frame blocks. Clips that short are
  also under the 1 s shot minimum and blocked or warned by `clip_length`, so nothing needs to change.
- **Quantised fractions.** There are 8 samples and 7 pairs, so "black: 90% blocks" means all 8 frames (7 of 8 is 0.875 and only warns) and "frozen: block at 1" means all 7 pairs.
- **Length.** Frame counts a video model produces (8n+1 or 4n+1 frames at 24 or 16 fps) land within the 0.25 s or 10% tolerance of every whole-second shot from 2 to 10 s (pinned by a test; derived from the frame
  arithmetic, no model was run).

### Cases that looked like false alarms (both now fixed, see "Frozen and black: the method")

1. **A still scene with a small moving thing was called frozen (block).** A bright thing covering 0.5% of the picture, moving across a still background, changed the picture by 0.36 to 0.45 on average, under the 0.5 limit. Fixed by also looking at the largest change in any one region.
2. **A dark but visible scene was called black (block).** The 10% brightness scene (mean 10.7) and the night scene with 30 bright lights (mean 6.3) blocked as "black" because only the mean was used. Fixed by also looking at the brightest 0.1% of the picture.

## Other findings, not thresholds (later list)

- `cut_jump` and a camera that looks straight down: **fixed**, see "Top-down cuts" below.
- A silent sound track: **done**, see "Silent sound tracks" below.
- `videoeditSecondsProblem` and fractional lengths: **fixed**, see "Whole seconds for wan2.7-videoedit" below.
- `src/shotcheck.mjs` (the older "Check shots") sampled only the middle of the body: **fixed**, see "Older Check shots: the body points" below.
- Still open (not a threshold): heavy noise on a black clip (ffmpeg `noise=alls=80` at 960 by 544: mean 13, brightest 0.1% 33 to 35) and a thing under about 0.1% of the picture on a dark scene are not told apart from a lit scene / still read black. See the notes under the tables of the method section.
## Later fixes (this page's earlier later-list)

### Whole seconds for wan2.7-videoedit (`src/videoedit.mjs`)

The router needs a whole number of seconds for `wan2.7-videoedit`, but the page only checked the range 2 to 10. A shot of 4.5 s went to the "Send" step and was refused there, after the owner had read the checks.
`videoeditSecondsProblem` now also refuses a fractional length, in plain words that say how to fix it: "This shot is 4.5 s; wan2.7-videoedit only takes a whole number of seconds. Change the shot length to a whole number of seconds (for example 5 s) by moving its start or end time."
No tolerance is used: shot lengths are rounded to 3 decimals in `src/film.mjs`, so float noise (3.9999999999999996) cannot reach the rule, and 4.0001 is refused like 4.5. Whole numbers, and the request body for them, are exactly as before (pinned in `test/videoedit.test.mjs`);
the default `vace` route (which takes fractional lengths up to 5 s) is untouched. This is a rule, not a measured limit.

### Silent sound tracks (`clip_silent`, advice only)

**Can the page measure it safely? Yes, for small MP4 files.** `site/editor/clip-reader.js` already reads the whole file (up to 40 MB) to look for a sound track in the MP4 boxes. For an MP4 that has one and is 16 MB or smaller it now also decodes the sound with the
browser's own decoder, `new OfflineAudioContext(1, 1, 44100).decodeAudioData(...)`, and computes the loudest point (peak) and the average (rms) in dBFS with `levelOfSamples` (`src/clipcheck.mjs`). An OfflineAudioContext plays nothing, opens no sound device and needs no click, no new permission and
no change to the page's content rule (`connect-src` only); nothing is fetched and nothing leaves the page. A bigger file, a browser that cannot decode it, or a decode that takes over 8 s gives no level, and then no `clip_silent` row is shown (the page does not guess). The
Mediabunny parts were not needed. Real Chrome cost: about 0.6 to 0.9 s per 4 s clip including the frame reads (the whole `readClip`).

**The rule.** `clip_silent` is added to the results only when all of these hold: the shot has sound cues, the MP4 has a sound track, and a level was measured. It is `warn` only (never `block`), it is not in `RULES` (so a clip that was not measured shows exactly the rows it showed before)
and the send gate, the upload guard and every existing row are untouched. A track counts as silent when its loudest point (peak) is at or under `SILENT_PEAK_DB = -60` dBFS **or** its average level (rms) is at or under `SILENT_RMS_DB = -70` dBFS. Both are separate constants on purpose (`LIMITS` is pinned by a test).

**Measurements** (`node scripts/measure-thresholds.mjs`, part C; real AAC clips made with ffmpeg 6.1, 4 s, sound decoded to float with the file's own channel count; "speech-like" = 220 and 440 Hz with a 3.5 Hz syllable swell, stereo, "room tone" = steady white noise, mono). The same files were read by the real
`clip-reader.js` in headless Google Chrome (`node scripts/measure-chrome-audio.mjs <list file>`): Chrome and ffmpeg gave the same peak and rms to 0.1 dB for every clip. (An earlier version of the test helper mixed mono files up to stereo, which reads 3 dB quiet; that was a fault in the helper, found by this comparison, and is fixed.)

| sound track | peak dBFS | rms dBFS | clip_silent |
|---|---|---|---|
| speech-like, loudest point -6 dB before encoding | -7.2 | -15.3 | passes |
| speech-like, -20 | -21.2 | -29.3 | passes |
| speech-like, -35 | -36.2 | -44.3 | passes |
| speech-like, -45 | -46.2 | -54.3 | passes |
| speech-like, -50 (very quiet) | -51.2 | -59.3 | passes |
| speech-like, -55 | -56.1 | -64.3 | passes |
| speech-like, -60 | -61.2 | -69.3 | **warns** (peak) |
| speech-like, -65 | -66.1 | -74.4 | warns |
| speech-like, -70 | -71.2 | -79.3 | warns |
| speech-like, -80 | -81.2 | -89.3 | warns |
| speech-like, -90 | -91.1 | -99.2 | warns |
| room tone only, white noise at -50 | -43.5 | -55.9 | passes |
| room tone only, white noise at -65 | -58.7 | -70.9 | **warns** (average only) |
| room tone only, white noise at -80 | -73.9 | -85.3 | warns |
| silent AAC track (anullsrc) | -120.0 | -120.0 | **warns** |
| normal tone (ffmpeg sine, 440 Hz) | about -19 | about -22 | passes |

(Noise peaks move by a few tenths of a dB from run to run; the speech-like and silent rows are repeatable.)

**Why these two numbers.** The real failure, a track of digital zeros (what a model that returns a silent AAC track gives), decodes to exactly -120. Speech-like sound that is very quiet but still there (-50 before encoding: -51 peak, -59 average) passes with 9 dB to spare on the peak, and anything
whose loudest point is under -60 dBFS cannot be heard at a normal playback level, so it is the same as silence for a shot that asked for sound. The limit sits between two measured rows (-56 passes, -61 warns, 5 dB apart), not on a guess. The peak alone had one hole: steady hiss has a peak about 12 dB over its average, so
a faint room tone at -65 (average -70.9, which nobody can hear) had a peak of -58.7 and passed. The second limit, an average at or under -70, closes it, and cannot hurt speech: the speech-like clip with a peak of -56 has an average of -64, and a short word in a quiet clip raises the average less than it raises the peak, so for
the average to be -70 the clip would have to be silent apart from a click.
Not measured: clips from a real video model (none was available offline), music, and 5.1 or very long tracks. A decode of the sound costs about 0.6 to 0.9 s in Chrome for a 4 s clip, including the frame reads.

### Top-down cuts (`cut_jump` in `src/shotchecks.mjs`)

**Before** (measured on `empty_field`, ground camera 8 m from the person, then a camera 9.2 m up looking at them; 4 sides of ground camera x 5 positions of the top camera): a camera exactly above its target warned "turns the view around by about 180 degrees" next to the ground camera on 1 side of 4 and passed on the other 3;
0.5 m off centre it warned on exactly 1 side of 4 each time, and the side depended on which way it was off (20 cases: 5 warned, 15 passed, none of the 5 a real flip).

**Rule now.** When either camera of a cut looks more than `TOP_DOWN_DEGREES = 75` degrees up or down, its heading is not compared (the pair is skipped, like a pair at different places). It is a separate exported constant, not a `LIMITS` entry, because `LIMITS` is pinned by a test. After the change none of the 20 cases warns, from either camera's shot.

**Why 75.** Table (cut from a ground camera on the opposite side, so a real flip would be 180 degrees; top camera 8 m above the target; last column = how much the top camera's heading turns when it moves 0.5 m sideways):

| camera looks down at (deg) | sideways from straight above (m) | cut warns? | heading turn for a 0.5 m shift (deg) |
|---|---|---|---|
| 30 | 13.86 | warns | 2 |
| 45 | 8.00 | warns | 4 |
| 60 | 4.62 | warns | 6 |
| 70 | 2.91 | warns | 10 |
| 74 | 2.29 | warns | 12 |
| 76 | 1.99 | passes (heading not compared) | 14 |
| 80 | 1.41 | passes | 20 |
| 85 | 0.70 | passes | 36 |
| 89 | 0.14 | passes | 74 |
| exactly above | 0 | passes | 180 (the heading is the arbitrary 0) |

Up to 74 degrees a camera that moves half a metre turns its heading by 12 degrees or less, a tenth of the 120 degree rule, so its heading is a real direction; above 75 it grows quickly and the direction is mostly an accident of where the camera happens to sit.
The angle itself is exactly 75 only in theory (floating point puts a camera at "75 degrees" on either side), so the tests use 74 and 76. Real flips still warn: two ground cameras 121, 150 and 180 degrees apart warn, 45, 90 and 119 do not (unchanged); the 150 degree message still says "about 150 degrees". Steeply UP counts the same as steeply down.
This only skips the cut rule; a camera that looks down is still checked for everything else (subject in frame, lens, speed). If real top-down cuts still warn, lower the number; never raise it to hide a warning.

### Frozen and black: the method (`src/clipcheck.mjs`)

No `LIMITS` number moved (`LIMITS` is pinned by a test; the old tests pass unchanged). Two checks were added to the rules, each with its own constant, and each can only turn a "block" into a pass for the cases measured below. Every clip below is a real H.264 file from ffmpeg 6.1 read the way `clip-reader.js` reads it (8 frames at 160 px); part D of `node scripts/measure-thresholds.mjs` prints the tables again (the raw table is at the end of this page).
The real `site/editor/clip-reader.js` was also run in headless Chrome on ffmpeg clips (`test/e2e/clipmethods.mjs`): same verdicts for a still scene with a 0.11% moving thing (not frozen), the same scene held (frozen, block), a dark scene with a lit thing (not black), black and a dim 3% scene (black, block).

**Frozen: the largest change in any one block.** A pair of sampled frames is "the same picture" only when the mean change is at or under `frozenDiff` (0.5, unchanged) **and** no block of the picture, in an 8 by 8 grid, changed by more than `FROZEN_LOCAL_DIFF = 1.5` on average (`frameLocalDiff`). The mean dilutes a small thing across the whole picture; a block it crosses does not.

| scene | mean change | largest block change | frozen |
|---|---|---|---|
| held frame, nothing moving (several clips) | 0.00 | 0.00 | block (as before) |
| still scene with sensor noise of +-1, +-2, +-4 levels, nothing moving | 0.00 to 0.04 | 0.01 to 0.16 | block (as before) |
| still scene with noise of +-8 levels (the mean alone already says it moves) | 0.65 to 0.68 | 0.83 to 0.99 | passes (as before) |
| small bright thing moving over 0.1% of the picture | 0.12 | 3.15 to 5.06 | was block, passes |
| 0.25%, 0.5% | 0.26, 0.36 | 5.87 to 13.40 | was block, passes |
| 0.5% but only 20 levels brighter than its surroundings (the faintest tried) | 0.12 | 2.21 to 4.48 | was block, passes |
| 1% to 5% (already passed on the mean) | 0.51 to 1.13 | 8.93 to 17.83 | passes |
| normal moving clips | 3.87 to 12.28 | 29.96 to 45.76 | passes |

**Why 1.5.** The still scenes that really are held (even with +-4 levels of noise) top out at 0.16; the faintest moving thing measured sits at 2.21. 1.5 is between them (about 9 times the noise, 0.7 times the faintest thing), and above the 1.0 that a one-level change everywhere gives, so the existing "45% of pixels move by half a level" test is still frozen.
Not measured: clips from a real video model (none offline). A thing under about 0.1% of the picture (a few pixels at the 160 px read size) or fainter than about 20 levels would still read frozen; a pair needs at least half of the 7 pairs to be same to warn, and all 7 to block.

**Black: the brightest 0.1% of the picture.** A frame is black only when its mean is at or under `blackLuma` (16, unchanged) **and** the brightest 0.1% of its pixels is at or under `BLACK_BRIGHT_LUMA = 32`, twice the mean limit (`lumaPercentile(frame, 0.999)`). A dark scene with a lit thing or lights has a few bright pixels; a failed black clip does not.

| scene | mean brightness | brightest 0.1% | black |
|---|---|---|---|
| black, almost black (8,8,8) | 0 and 6.6 | 0 and 7 | block (as before) |
| dark texture only, 5%, 10%, 15% brightness, nothing lit | 3.0, 8.7, 14.2 | 7, 15, 23 | block (as before) |
| black with ffmpeg noise 20 and 40 at 960 by 544 | 0.9 and 3.9 | 6 and 15 | block (as before) |
| black with noise 20 and 25 at 320 by 180 | 3.5 and 4.7 | 19 to 25 | block (as before) |
| dark scene, 10% brightness, a lit thing over 5% | 10.7 | 53 to 54 | was block, passes |
| same, thing over 0.5% | 8.9 | 47 to 54 | was block, passes |
| night, 1, 5 and 30 bright lights, a lit thing | 5.0 to 6.3 | 105 to 227 | was block, passes |
| same dark scene, thing over 0.1% (14 pixels) | 8.7 | 25 to 32 | block (the thing is too small to tell from noise) |
| black with ffmpeg noise 80 at 960 by 544 (a picture of static) | 13.1 | 33 to 35 | passes (was block) |
| black with ffmpeg noise 40 at 320 by 180 | 9.0 | 39 to 42 | passes (was block) |

**Why 32.** Black and noisy black sit at 25 or less (heavier noise at a smaller picture is brighter, because less of it is averaged away when the frame is drawn at 160 px); a lit thing over 0.5% of the picture or any light is 47 or more. 32 is between them, and it is twice the mean limit, so no number was tuned to one clip.
Honest limits: (1) a black clip with a bright logo, timestamp or watermark over 0.1% or more of the picture is no longer called black, but it is still caught by the frozen rule when it does not move; (2) very heavy noise on black (a picture of static) now passes the black rule: it is a visible picture and is not frozen, so nothing blocks it; (3) the measures use the picture as drawn by the page at 160 px, and Chrome scales slightly differently from ffmpeg (see the cross-check at the top), so the 32 has less room to the 47 of the faintest lit thing than the tables suggest.
Not measured: clips from a real video model.

### Frozen: how small or faint a mover can be before the check misses it (measured, no code changed)

Question: the known gap says a mover under about 0.1% of the picture, or fainter than about 20 levels, still reads frozen. Would a finer grid (or a smaller cell) close it without letting held, noisy or flickering clips read as moving? Every clip is a real H.264 file made with ffmpeg (480 by 272, 24 fps, 3 s, crf 23 unless stated), read the way `site/editor/clip-reader.js` reads it (8 frames drawn at 160 by 90). A mover is a square of the stated share of the picture, N levels brighter than a textured still scene, sliding sideways at 30 px/s (or 10 px/s, slow). A pair of sampled frames counts as moving when the mean change is over 0.5 or the largest block change is over the limit; a clip is "not frozen" when 4 or more of its 7 pairs move. Helper scripts were throwaway and are not committed.

**What the current method (8 by 8 blocks, limit 1.5) catches** (pairs moving out of 7; "ok" means the clip passes as moving):

| mover size | +10 levels | +20 | +30 | +40 | +80 |
|---|---|---|---|---|---|
| 0.03% (about 4 px at 160 by 90) | 0/7 | 0/7 | 0/7 | 0/7 | 5/7 ok |
| 0.05% | 0/7 | 0/7 | 4/7 ok | 5/7 ok | 7/7 ok |
| 0.1% | 0/7 | 4/7 ok | 6/7 ok | 7/7 ok | 7/7 ok |
| 0.2% | 0/7 | 5/7 ok | 7/7 ok | 7/7 ok | 7/7 ok |
| 0.5% | 2/7 | 7/7 ok | 7/7 ok | 7/7 ok | 7/7 ok |

The mean change alone is 0.01 to 0.38 for all of these (under the 0.5 limit): only the block rule sees them. The slow mover (10 px/s, so the thing overlaps its own last position) is caught less: 0.1% needs +80, 0.2% needs +80 (+40 gives 1/7), 0.5% needs +80 (+40 gives 2/7). So the honest miss line is: a mover under about 0.1% of the picture, or one fainter than about +20 levels (about +30 to +40 when it is slow), still reads frozen.

**The finer grids see much smaller movers, but they also see the noise.** The largest block change on held clips (nothing moving) that the mean alone calls frozen, worst of all pairs:

| held clip | grid 8 | grid 16 | grid 32 | grid 64 |
|---|---|---|---|---|
| held frame (testsrc2 or textured), nothing moving | 0.00 | 0.00 | 0.00 | 0.00 |
| ffmpeg temporal noise 5 on a textured still (mean change 0.18) | 0.76 | 0.97 | 1.65 | 2.75 |
| noise 5 or 6 at crf 23, textured, dark, flat or bright scenes (worst per grid) | 0.94 | 1.32 | 2.17 | not measured |
| noise 10 at crf 30 (mean change 0.04), worst of 4 scenes | 0.65 | 1.57 | 3.22 | not measured |

Camera noise of 7 or more levels at crf 23 already reads "moving" on the mean alone (noise 7 has a mean change of 0.65 to 0.93, noise 10 has 1.9, noise 20 has 4.5, and noise 20 still has 2.0 to 2.7 at crf 30): this is an old gap, not made worse here, and it stays: a held clip with that much noise is not caught as frozen. Heavy compression flicker is the same: held clips at crf 40 with a keyframe every 2 frames have a mean change of 2.4, crf 51 every 3 frames has 6.0 (reads moving on the mean). Plain crf 35 and crf 45 on a held frame have 0.00.

Over the 125 held clips the mean calls frozen, comparing candidates (a clip "loses Fix first" when one or more of its 7 pairs is over the limit, so it warns instead of blocks; it "slips through" when 4 or more pairs are over, so the check says not frozen):

| method | clips that lose Fix first | clips that slip through |
|---|---|---|
| 8 by 8, limit 1.5 (kept) | 1 of 125 | 0 |
| 16 by 16, limit 1.5 (same number, finer grid) | 12 of 125 | 0 (most pairs over in one clip: 3) |
| 16 by 16, limit 2.0 | 4 of 125 | 0 |
| 16 by 16, limit 2.5 | 2 of 125 | 0 |
| 16 by 16, limit 3.0 | 1 of 125 | 0 |
| 32 by 32, limit 3.0 | 11 of 125 | 0 |

What a finer grid would catch (same scenes as the first table, pairs moving out of 7; fast mover unless noted): 16 by 16 at limit 3.0 catches 0.1% at +20 (the smallest pair change is 3.18) and 0.05% at +40 (4.15); 0.03% at +40 has a smallest pair change of 2.77, which is under 3.0 and was not counted. 16 by 16 at 2.5 also catches 0.05% at +30 and 0.5% at +10 (7/7), and the slow mover at 0.2% to 0.5% with +30. Nothing finer catches +10 on a mover under 0.1%: its largest block change is 0.14 to 1.62 at 16 by 16.

**Decision: no code change.** A finer grid does catch a mover about two times fainter or smaller (0.1% at +20 instead of +40), but only with a higher limit, because the noise grows with finer cells: at limit 1.5 a 16 by 16 grid makes 12 of 125 held clips lose Fix first and a 32 by 32 grid reads the noise-5 clip as moving. The limit that keeps the held-clip result of the current method (16 by 16 at 3.0, 1 of 125 losing Fix first) gains one step in contrast and about two in area, on 125 clips with 1 to 2 events deciding it, from synthetic scenes only. That is not enough evidence to move the pinned limit (`FROZEN_LOCAL_DIFF` and `FROZEN_GRID` stay 1.5 and 8, and no limit was loosened), and a real video model's "frozen" clips (slow shimmer, lighting drift) were not available. If a real model clip shows a thing this small being missed, the measured candidate is 16 by 16 blocks at 3.0, and it must be re-checked against held clips with noise 5 to 10 at crf 23 to 35 first. Raise or lower nothing without those clips.

Not measured: clips from a real video model, other frame sizes than the 160 px read size, other frame rates, a mover that changes brightness only (a fade) and one that leaves the picture between two sampled frames.

### Older Check shots: the body points (`src/shotcheck.mjs`)

`src/shotcheck.mjs` (the older "Check shots": `subject_too_small` and `action_not_covered`) tested only the middle of the body (half its height), like `src/shotchecks.mjs` did before its fix. A close-up on the head (85 mm, 3.4 m away, aimed at 1.55 m) puts the middle (0.85 m) and the knees (0.43 m) below the picture, so a person walking across that shot read "no camera ever sees it". It now tests the same head, middle and knees (0.9, 0.5 and 0.25 of the height) as the new rules: `BODY_POINTS` is one exported list in `src/shotcheck.mjs`, imported by `src/shotchecks.mjs`, and `bodyInFrame` finds the first of them in frame.
Measured with `test/shotcheck.test.mjs`: the head close-up gives no result for a walker or a still person (the old code said `action_not_covered` for the walker: the new head and knees tests fail on it and pass on the new code), a close-up on the knees likewise, a camera aimed away (or at the sky) still reports `action_not_covered` ("no camera ever sees it"). Nothing else in the older check changed. The block-level rule `subject_in_frame` of `src/shotchecks.mjs` is unchanged (still 0 of 18 templates fire on the starter close-up; aimed away still blocks on 18 of 18).

## Raw output of `node scripts/measure-thresholds.mjs`

## A. Shot checks: numbers measured on 18 templates x each shot

Limits now: speed > 15 m/s, lens 15..90 deg across, shot >= 1 s, subject in frame >= 50%, cut flip >= 120 deg within 10 m

| shot | kind | camera m/s | lens deg across | subject in frame % | numeric rules that fired (of 18 templates) |
|---|---|---|---|---|---|
| static_medium | sensible | 0.0 | 54.4 to 54.4 | 100 | none |
| static_wide | sensible | 0.0 | 73.7 to 73.7 | 100 | none |
| close_up_chest | sensible | 0.0 | 23.9 to 23.9 | 100 | none |
| close_up_face | sensible | 0.0 | 23.9 to 23.9 | 100 | none |
| dolly_in | sensible | 2.6..2.6 | 54.4 to 54.4 | 100 | none |
| orbit_90 | sensible | 2.6..2.6 | 54.4 to 54.4 | 100 | none |
| crane_up | sensible | 3.6 | 54.4 to 54.4 | 100 | none |
| zoom_in_only | sensible | 0.0 | 20.4 to 73.7 | 100 | none |
| walk_track_1.4 | sensible | 1.4..1.4 | 54.4 to 54.4 | 100 | none |
| walk_static_1.4 | sensible | 0.0 | 54.4 to 54.4 | 100 | none |
| run_track_4 | sensible | 4.0 | 54.4 to 54.4 | 100 | none |
| run_static_4 | sensible | 0.0 | 54.4 to 54.4 | 82 | none |
| bike_track_8 | sensible | 8.0 | 54.4 to 54.4 | 100 | none |
| car_track_14 (50 km/h) | sensible | 14.0 | 54.4 to 54.4 | 100 | none |
| car_track_22 (80 km/h) | sensible | 22.0 | 54.4 to 54.4 | 100 | camera_speed(warn) x18 |
| car_pass_static_14 | sensible | 0.0 | 54.4 to 54.4 | 87 | none |
| ease_dolly_40m_4s | sensible | 15.0 | 54.4 to 54.4 | 100 | none |
| aimed_away | bad | 0.0 | 54.4 to 54.4 | - | subject_in_frame(block) x18 |
| shot_0.5s | bad | 0.0 | 54.4 to 54.4 | 100 | shot_length(warn) x18 |
| lens_14mm | bad | 0.0 | 104.3 to 104.3 | 100 | lens_range(warn) x18 |
| lens_200mm | bad | 0.0 | 10.3 to 10.3 | 100 | lens_range(warn) x18 |
| fly_past_30ms | bad | 30.0 | 54.4 to 54.4 | 100 | camera_speed(warn) x18 |

Starter 3-camera shoot (src/recorder-ui.mjs), person at the origin, numeric rules per camera across 18 templates:

| camera | templates | numeric rules fired |
|---|---|---|
| cam-wide | 18 | none |
| cam-mid | 18 | none |
| cam-close | 18 | none |

Cut flip: two cameras 8 m from the same person, second one moved round by this many degrees:

| degrees | cut_jump |
|---|---|
| 45 | passes |
| 90 | passes |
| 110 | passes |
| 119 | passes |
| 121 | warns |
| 150 | warns |
| 180 | warns |

Cut with a camera that looks (almost) straight down: ground camera 8 m from the person on the side shown, then the top camera 8 m above them; first column is how far the top camera sits sideways from straight above:

| top camera | ground camera south | east | north | west |
|---|---|---|---|---|
| exactly above | passes | passes | passes | passes |
| 0.5 m east | passes | passes | passes | passes |
| 0.5 m north | passes | passes | passes | passes |
| 0.5 m west | passes | passes | passes | passes |
| 0.5 m south | passes | passes | passes | passes |

Steepness (TOP_DOWN_DEGREES = 75 deg): top camera 8 m above the target, ground camera 8 m south, top camera on the opposite (north) side so a real flip would be 180 deg; the last column is how far the heading turns when that camera moves 0.5 m sideways:

| looks down at (deg) | sideways from above (m) | cut to it from the ground camera on the opposite side | heading turn for a 0.5 m shift (deg) |
|---|---|---|---|
| 30 | 13.86 | warns | 2 |
| 45 | 8.00 | warns | 4 |
| 60 | 4.62 | warns | 6 |
| 70 | 2.91 | warns | 10 |
| 74 | 2.29 | warns | 12 |
| 76 | 1.99 | passes (heading not compared) | 14 |
| 80 | 1.41 | passes (heading not compared) | 20 |
| 85 | 0.70 | passes (heading not compared) | 36 |
| 89 | 0.14 | passes (heading not compared) | 74 |

## B. Clip checks: real H.264 clips made with ffmpeg, read like site/editor/clip-reader.js

Limits now: black luma <= 16 (warn at 50% of frames, block at 90%), same picture when mean change <= 0.5 (warn at 50% of pairs, block at all), length tolerance 10% or 0.25 s

| clip | seconds | audio track | mean brightness (limit black <= 16) | change between frames min / mean / max (limit same <= 0.5) | rules failed (length compared with its own length) |
|---|---|---|---|---|---|
| moving (testsrc2) | 4.00 | true | 126.2..128.1 | 3.87 / 4.64 / 6.36 | none |
| moving, slow zoom (mandelbrot) | 4.00 | true | 133.7..142.6 | 7.69 / 9.80 / 12.28 | none |
| almost black (colour 8,8,8) | 4.00 | true | 6.6..6.6 | 0.00 / 0.00 / 0.00 | black:block frozen:block |
| black (colour 0,0,0) | 4.00 | true | 0.0..0.0 | 0.00 / 0.00 / 0.00 | black:block frozen:block |
| frozen (one frame held) | 4.00 | true | 128.1..128.1 | 0.00 / 0.00 / 0.00 | frozen:block |
| no audio track | 4.00 | false | 126.2..128.1 | 3.87 / 4.64 / 6.36 | audio:warn |
| silent audio track | 4.00 | true | 126.2..128.1 | 3.87 / 4.64 / 6.36 | none |
| short 1.0 s | 1.00 | true | 128.1..128.2 | 4.13 / 4.29 / 4.46 | none |
| short 0.5 s | 0.50 | true | 128.0..128.2 | 2.96 / 3.74 / 4.37 | none |
| short 0.3 s | 0.29 | true | 128.1..128.2 | 0.00 / 2.57 / 3.05 | none |
| short 0.2 s | 0.17 | true | 128.1..128.2 | 0.00 / 1.28 / 3.08 | frozen:warn |
| still scene, small thing moving, 0.1% of the picture | 4.00 | false | 107.7..107.7 | 0.12 / 0.12 / 0.13 | audio:warn |
| still scene, small thing moving, 0.25% of the picture | 4.00 | false | 107.8..107.8 | 0.26 / 0.26 / 0.26 | audio:warn |
| still scene, small thing moving, 0.5% of the picture | 4.00 | false | 108.0..108.0 | 0.36 / 0.36 / 0.37 | audio:warn |
| still scene, small thing moving, 1% of the picture | 4.00 | false | 108.3..108.3 | 0.51 / 0.51 / 0.51 | audio:warn |
| still scene, small thing moving, 2% of the picture | 4.00 | false | 108.9..108.9 | 0.72 / 0.72 / 0.72 | audio:warn |
| still scene, small thing moving, 5% of the picture | 4.00 | false | 110.7..110.7 | 1.12 / 1.13 / 1.13 | audio:warn |
| dark scene, texture at 10% brightness, a lit thing (5% of the picture) moving | 4.00 | false | 10.7..10.7 | 0.75 / 0.75 / 0.75 | audio:warn |
| dark scene, texture at 15% brightness, a lit thing (5% of the picture) moving | 4.00 | false | 16.2..16.2 | 0.75 / 0.75 / 0.75 | audio:warn |
| dark scene, texture at 20% brightness, a lit thing (5% of the picture) moving | 4.00 | false | 21.6..21.6 | 0.75 / 0.75 / 0.76 | audio:warn |
| dark scene, texture at 30% brightness, a lit thing (5% of the picture) moving | 4.00 | false | 32.7..32.7 | 0.75 / 0.75 / 0.76 | audio:warn |
| night: 30 bright lights on a very dark picture, a lit thing (2%) moving | 4.00 | false | 6.3..6.3 | 1.19 / 1.19 / 1.19 | audio:warn |

## D. Frozen and black: the method. Per clip: the three numbers the rules look at and the verdict

Frozen: a pair of sampled frames is "the same picture" when the mean change is <= 0.5 AND the largest change of any one block (the frame cut 8 by 8) is <= 1.5. Black: a frame is black when its mean is <= 16 AND its brightest 0.1% is <= 32.

| clip | mean brightness (black needs <= 16) | brightest 0.1% (black needs <= 32) | mean change between frames (same needs <= 0.5) | largest block change (same needs <= 1.5) | black / frozen rules failed |
|---|---|---|---|---|---|
| still scene, small bright thing (0.1% of the picture) moving | 107.74..107.74 | 165.00..177.00 | 0.12..0.13 | 3.15..5.06 | none |
| still scene, small bright thing (0.25% of the picture) moving | 107.84..107.84 | 165.00..208.00 | 0.26..0.26 | 5.87..9.71 | none |
| still scene, small bright thing (0.5% of the picture) moving | 107.99..108.00 | 165.00..217.00 | 0.36..0.37 | 6.66..13.40 | none |
| still scene, small bright thing (1% of the picture) moving | 108.29..108.30 | 166.00..217.00 | 0.51..0.51 | 8.93..17.43 | none |
| still scene, small bright thing (2% of the picture) moving | 108.90..108.91 | 183.00..217.00 | 0.72..0.72 | 12.38..17.83 | none |
| still scene, small bright thing (5% of the picture) moving | 110.70..110.71 | 212.00..218.00 | 1.12..1.13 | 15.06..15.23 | none |
| still scene, small thing (0.5%) moving, only 20 levels brighter than its surroundings | 107.79..107.79 | 165.00..177.00 | 0.12..0.12 | 2.21..4.48 | none |
| still scene, small thing (0.5%) moving, only 30 levels brighter than its surroundings | 107.84..107.85 | 165.00..186.00 | 0.18..0.19 | 3.33..6.81 | none |
| still scene, small thing (0.5%) moving, only 40 levels brighter than its surroundings | 107.89..107.89 | 165.00..197.00 | 0.24..0.25 | 4.48..9.03 | none |
| still scene, nothing moving (made in code) | 107.68 | 165.00 | 0.00 | 0.00 | frozen:block |
| still scene with sensor noise of plus or minus 1 levels, nothing moving | 107.68..107.69 | 165.00 | 0.00..0.00 | 0.01..0.04 | frozen:block |
| still scene with sensor noise of plus or minus 2 levels, nothing moving | 107.68..107.69 | 165.00 | 0.00..0.01 | 0.03..0.07 | frozen:block |
| still scene with sensor noise of plus or minus 4 levels, nothing moving | 107.70..107.71 | 166.00 | 0.01..0.04 | 0.05..0.16 | frozen:block |
| still scene with sensor noise of plus or minus 8 levels, nothing moving | 107.99..108.12 | 166.00..167.00 | 0.65..0.68 | 0.83..0.99 | none |
| frozen (one frame held) | 128.06 | 235.00 | 0.00 | 0.00 | frozen:block |
| moving (testsrc2) | 126.23..128.14 | 235.00..236.00 | 3.87..6.36 | 29.96..45.76 | none |
| moving, slow zoom (mandelbrot) | 133.69..142.60 | 211.00..213.00 | 7.69..12.28 | 31.80..42.41 | none |
| black (colour 0,0,0) | 0.00 | 0.00 | 0.00 | 0.00 | black:block frozen:block |
| almost black (colour 8,8,8) | 6.56 | 7.00 | 0.00 | 0.00 | black:block frozen:block |
| black with noise (ffmpeg noise 20) | 0.93..0.96 | 6.00 | 1.00..1.02 | 1.15..1.23 | black:block |
| black with heavy noise (ffmpeg noise 40) | 3.88..3.96 | 14.00..15.00 | 2.79..2.85 | 3.16..3.26 | black:block |
| black with heavy noise (ffmpeg noise 80) | 13.01..13.18 | 33.00..35.00 | 6.35..6.49 | 7.13..7.47 | none |
| dark texture only, 5% brightness, nothing lit | 2.97..2.97 | 7.00 | 0.00..0.00 | 0.00..0.01 | black:block frozen:block |
| dark texture only, 10% brightness, nothing lit | 8.65..8.65 | 15.00 | 0.00..0.00 | 0.00..0.01 | black:block frozen:block |
| dark texture only, 15% brightness, nothing lit | 14.16..14.16 | 23.00 | 0.00..0.00 | 0.00..0.03 | black:block frozen:block |
| dark scene, 10% brightness, a lit thing (5%) moving | 10.66..10.66 | 53.00..54.00 | 0.75..0.75 | 10.04..10.14 | none |
| dark scene, 10% brightness, a lit thing (0.5%) moving | 8.85..8.86 | 47.00..54.00 | 0.24..0.24 | 4.49..8.95 | none |
| dark scene, 10% brightness, a lit thing (0.1%) moving | 8.68..8.69 | 25.00..32.00 | 0.08..0.08 | 2.11..3.29 | black:block |
| night: 1 bright light on a very dark picture, a lit thing (2%) moving | 5.04..5.05 | 105.00..106.00 | 1.19..1.19 | 20.60..29.53 | none |
| night: 5 bright lights on a very dark picture, a lit thing (2%) moving | 5.21..5.22 | 105.00..107.00 | 1.19..1.19 | 20.60..29.52 | none |
| night: 30 bright lights on a very dark picture, a lit thing (2%) moving | 6.29..6.30 | 227.00 | 1.19..1.19 | 20.60..29.52 | none |

## C. Sound level of the sound track: AAC clips made with ffmpeg, decoded to 32-bit float, judged by checkClip (advice clip_silent)

Limits now: the loudest point (peak) at or under -60 dBFS, or the average level (rms) at or under -70 dBFS, counts as silent. To read the same files with the real site/editor/clip-reader.js in Chrome: node scripts/measure-chrome-audio.mjs <the audio-list.json written to the temp folder /tmp/...>

| sound track | peak dBFS (ffmpeg decode) | rms dBFS | clip_silent |
|---|---|---|---|
| speech-like sound, loudest point -6 dB before encoding | -7.2 | -15.3 | passes |
| speech-like sound, loudest point -20 dB before encoding | -21.2 | -29.3 | passes |
| speech-like sound, loudest point -35 dB before encoding | -36.2 | -44.3 | passes |
| speech-like sound, loudest point -45 dB before encoding | -46.2 | -54.3 | passes |
| speech-like sound, loudest point -50 dB before encoding | -51.2 | -59.3 | passes |
| speech-like sound, loudest point -55 dB before encoding | -56.1 | -64.3 | passes |
| speech-like sound, loudest point -60 dB before encoding | -61.2 | -69.3 | warns: silent |
| speech-like sound, loudest point -65 dB before encoding | -66.1 | -74.4 | warns: silent |
| speech-like sound, loudest point -70 dB before encoding | -71.2 | -79.3 | warns: silent |
| speech-like sound, loudest point -80 dB before encoding | -81.2 | -89.3 | warns: silent |
| speech-like sound, loudest point -90 dB before encoding | -91.1 | -99.2 | warns: silent |
| room tone only, white noise at -50 dB | -43.8 | -55.8 | passes |
| room tone only, white noise at -65 dB | -58.9 | -70.9 | warns: silent |
| room tone only, white noise at -80 dB | -74.3 | -85.3 | warns: silent |
| silent AAC track (anullsrc) | -120.0 | -120.0 | warns: silent |

### Frozen: tiny or faint mover, re-measured 24 Dec 2026 (no code changed)

Why again: the "later" list asked whether the candidate in the section above (16 by 16 blocks at limit 3.0) is justified. The decision rule written there was: change it only if a real video model's clip shows a thing this small being missed, and only after the candidate is re-checked on held clips with noise 5 to 10 at crf 23 to 35. No real model clip exists here, so the trigger is **not met** and `FROZEN_LOCAL_DIFF` (1.5) and `FROZEN_GRID` (8) stay. What was done is the second half: a wider held-clip check, and a repeat of the mover table to see that the numbers reproduce.

Method (the same as above, on this branch's `src/clipcheck.mjs` and `test/helpers/clips.mjs`; the helper scripts were throwaway and are not committed): the four held scenes (textured, flat, bright, dark) at 480 by 272, 24 fps, 3 s, H.264, with ffmpeg temporal noise of 0, 2, 4, 6, 8, 10 and 14 levels and crf 18, 23, 28, 33 and 38 (140 clips). Only clips whose every pair has a mean change of 0.5 or less can be changed by the block rule, and 103 of the 140 are such clips; those 103 are the held set. "Loses Fix first" = one or more of its 7 pairs is over the limit (it would warn instead of block); "slips through" = 4 or more pairs over (the check would say not frozen).

| grid and limit | held clips losing Fix first (of 103) | slipping through as moving (of 103) | most pairs over in one clip |
|---|---|---|---|
| 8 by 8 at 1.5 (the current method) | 2 | 0 | 2 |
| 16 by 16 at 1.5 | 7 | 0 | 3 |
| 16 by 16 at 2.0 | 3 | 0 | 2 |
| 16 by 16 at 2.5 | 3 | 0 | 2 |
| **16 by 16 at 3.0 (the candidate)** | **1** | 0 | 1 |
| 16 by 16 at 3.5 | 0 | 0 | 0 |
| 32 by 32 at 3.0 | 8 | 0 | 3 |

Mover table repeated (fast 30 px/s and slow 10 px/s movers, 0.03% to 0.5% of the picture, +10 to +80 levels, 72 frames, crf 23): every cell I compared with the table above came out the same (for example 8 by 8 at 1.5: 0.1% at +20 is 4/7, 0.05% at +30 is 4/7, 0.03% at +80 is 5/7; 16 by 16 at 3.0: 0.1% at +20 is 7/7, 0.05% at +30 is 7/7, 0.03% at +30 is 4/7). The gain of the candidate over the current method is still about one step in contrast and about two in area, and still needs more than +10 levels for anything under 0.5% of the picture.

What this adds: on a wider held set the candidate loses Fix first in 1 of 103 clips and the current method in 2 of 103, and neither lets any held clip through. So the candidate is not worse on synthetic held clips. That is still too little to move a pinned limit: one clip decides the difference, all clips are synthetic textured scenes, and nothing here tests a real model's slow shimmer or lighting drift. **Decision: no change.** If a real model clip with a small mover is missed, start from 16 by 16 at 3.0 and repeat this table with that clip in it.


## Buildings and rock hide a subject (later list)

Until now only imported models could hide somebody. Houses, shops, warehouses, towers, lighthouses, walls, containers, drawn map buildings and rock now do too, in "Check shots" and in the new rules, and a moving crowd is judged person by person. No limit changed.
A house is tested part by part, each part a little smaller than drawn (5 cm off each side; a round part as the box 70% as wide, a pointed one as its lower half, 50% as wide), so somebody beside a wall or under the eaves is not called hidden.
Re-measured on the 18 templates: the starter 3-camera shoot fires on none of them. A new person goes to the nearest clear spot, so on `farm` and `castle_ground` nobody is put inside a house any more (on `city_block` the starter cameras are moved round the warehouse). The hand-placed shots measure their heights from the ground the person stands on, so they also work on the castle's hill.
Of the hand-placed cameras, 16 template scenes have a building or a wall between the camera and the person; they are listed one by one in `test/threshold-measurements.test.mjs`.
