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
| every `clip` limit (`blackLuma` 16, `frozenDiff` 0.5, the fractions, `lengthTolerance`, sizes) | kept | See "Clip limits" below. No clear false alarm or miss on the clips that were available. |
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

### Cases that look like false alarms and were NOT changed

No clip made by a real video model was available offline, and the rule is to change a limit only when the measurement clearly shows a fault. These are the cases to look at first when real clips exist:

1. **A still scene with a small moving thing is called frozen (block).** A bright thing covering 0.5% of the picture, moving across a still background, changes the picture by 0.36 to 0.45 on average, under the 0.5 limit, so
   `clip_frozen` says "Every sampled frame is the same picture" (block). At 1% it is 0.51 to 0.64 and passes. A truly held frame measures 0.00 exactly, so a limit near 0.1 would still catch it, but lowering it loosens the check
   and nothing here proves a real clip lives in that gap.
2. **A dark but visible scene is called black (block).** The 10% brightness scene (mean 10.7) and the night scene with 30 bright lights (mean 6.3) block as "black" because only the mean is used. The 15% and brighter scenes pass.
   A measure of the brightest part of the picture would separate a night scene from a failed black clip; that is a new measure, not a limit.

## Other findings, not thresholds (later list)

- `cut_jump` and a camera that looks straight down: **fixed**, see "Top-down cuts" below.
- A silent sound track: **done**, see "Silent sound tracks" below.
- `videoeditSecondsProblem` and fractional lengths: **fixed**, see "Whole seconds for wan2.7-videoedit" below.
- `src/shotcheck.mjs` (the older "Check shots") samples the middle of the body too; it did not flag the starter's close-up in the one check made (0 results), so it was left alone.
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
| still scene, small thing moving, 0.1% of the picture | 4.00 | false | 107.7..107.7 | 0.12 / 0.12 / 0.13 | frozen:block audio:warn |
| still scene, small thing moving, 0.25% of the picture | 4.00 | false | 107.8..107.8 | 0.26 / 0.26 / 0.26 | frozen:block audio:warn |
| still scene, small thing moving, 0.5% of the picture | 4.00 | false | 108.0..108.0 | 0.36 / 0.36 / 0.37 | frozen:block audio:warn |
| still scene, small thing moving, 1% of the picture | 4.00 | false | 108.3..108.3 | 0.51 / 0.51 / 0.51 | audio:warn |
| still scene, small thing moving, 2% of the picture | 4.00 | false | 108.9..108.9 | 0.72 / 0.72 / 0.72 | audio:warn |
| still scene, small thing moving, 5% of the picture | 4.00 | false | 110.7..110.7 | 1.12 / 1.13 / 1.13 | audio:warn |
| dark scene, texture at 10% brightness, a lit thing (5% of the picture) moving | 4.00 | false | 10.7..10.7 | 0.75 / 0.75 / 0.75 | black:block audio:warn |
| dark scene, texture at 15% brightness, a lit thing (5% of the picture) moving | 4.00 | false | 16.2..16.2 | 0.75 / 0.75 / 0.75 | audio:warn |
| dark scene, texture at 20% brightness, a lit thing (5% of the picture) moving | 4.00 | false | 21.6..21.6 | 0.75 / 0.75 / 0.76 | audio:warn |
| dark scene, texture at 30% brightness, a lit thing (5% of the picture) moving | 4.00 | false | 32.7..32.7 | 0.75 / 0.75 / 0.76 | audio:warn |
| night: 30 bright lights on a very dark picture, a lit thing (2%) moving | 4.00 | false | 6.3..6.3 | 1.19 / 1.19 / 1.19 | black:block audio:warn |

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
