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

### The one change: how a subject is found in frame (`src/shotchecks.mjs`)

Measured false alarm, **block** level: the check tested only the middle of the body (half its height). The Starter 3-camera shoot's own close-up camera (`cam-close`, 85 mm, 3.4 m away, aimed at the head)
is only 0.8 m tall in frame, so the middle of the body is below the picture: **18 of 18 templates** said "Nobody is ever in frame in this shot" and blocked the starter's own shot. A close-up on a face does the
same (18 of 18). After the change a subject counts as in frame when its head, middle or knees (0.9, 0.5, 0.25 of its height) is in frame: 0 of 18 fire, the bad shot "aimed away" still blocks (0% in frame, 18 of 18),
and every other row of the table is unchanged. The 50% number itself did not move. `test/threshold-measurements.test.mjs` fails on the old code (tests 2, 3 and 9) and passes on the new.

## Measured values against the limits

The tables are at the end of this page, under "Raw output": the first block is the shots, the second the clips. The notes on the clip table come first.


## Clip limits: reading the table

- **Normal moving clips** change by 3.9 to 12.3 between frames and are 126 to 143 bright: far from both limits (0.5 and 16).
- **A held frame** decodes to a change of exactly 0.00; **black** decodes to 0 to 6.6 (Chrome: 8.0). Both are far inside their limits, so the real failures a video model most often produces are caught with a wide margin.
- **A silent audio track is not caught.** `clip_audio` only asks whether a sound track exists (`audioInMp4`); a clip with a silent AAC track reads `hasAudio: true` and passes. That is a miss, but it is not a number: finding
  silence needs the sound decoded, which is a new feature, not a limit. Left on the later list.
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

- `cut_jump` takes the heading of a camera from its position and target on the ground. A camera straight above its target has no heading (it is read as 0 degrees), so a top-down shot cut next to a ground camera can warn
  "turns the view around" when nothing turned (measured: a camera exactly above the person, then a ground camera on the first side: warns, on the other three sides passes; 0.5 m off centre it warns for the ground camera on the fourth side instead: the answer depends on where the camera happens to sit). Fix: skip the
  heading when the camera looks more than about 75 degrees down.
- `src/shotcheck.mjs` (the older "Check shots") samples the middle of the body too; it did not flag the starter's close-up in the one check made (0 results), so it was left alone.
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

