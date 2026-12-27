# Film upscale: a plan and a recipe, nothing is run

**The tick box was removed on 28 Dec 2026:** the router has no upscale route, so the page offered a plan that nothing in Syok could carry out. `src/upscale.mjs` and its tests stay for when a route exists.

Written 24 Dec 2026. **Nothing was run.** No upscaler was installed or started, no clip was read, and no picture was judged by eye. This feature writes text only.

## What it is

Shots are made small first (a draft) and enlarged later (`PLAN.md`; owner decision: "upscale before export in later stages"). The Film panel has a box, off by default: **Write an upscale recipe into the edit files**. When ticked, the Edit export downloads (EDL, OTIO, Final Cut XML) carry the plan as comment lines. Nothing else changes in those files: clips, times and names are the same (tested: removing the notes gives the old file byte for byte; without a plan the files are byte for byte what they were).

The code is `src/upscale.mjs` (pure; no network, DOM, storage or process). `planUpscale` returns either a plan or a list of plain-words problems; it never throws for a bad input. Tests: `test/upscale.test.mjs`.

## Target sizes

| Id | Size | Notes |
|---|---|---|
| `hd-1088` (default) | 1920 by 1088 | Exactly twice the 960 by 544 draft (`DRAFT_SIZE`, `ENLARGED_SIZE` in `src/film.mjs`). A multiple of 16 and of 64. |
| `qhd-1440` | 2560 by 1440 | A multiple of 16, not of 64. |
| `uhd-2176` | 3840 by 2176 | A multiple of 16 and 64. Very large files. |

1080 is not a multiple of 16 (1080 = 67.5 x 16), so 1920 by 1080 is **not offered**: video models work in blocks of 16 pixels (`film.mjs`), and LTX's two-stage pipeline needs 64 (`ltx.mjs`). If you need exact 1080 for delivery, crop 8 rows in your editor.

The source size is the draft size of the shot's engine as the code knows it (960 by 544, Alibaba 1280 by 720, LTX 960 by 512). The plan stretches to the target and refuses a change of shape above 1 percent (1280 by 720 to 1920 by 1088 is 0.74 percent and says so; 960 by 512 to 1920 by 1088 is 6.3 percent and is refused, with the advice to crop or pad first). The frame rate is a field: Alibaba 30 (documented), LTX 24 (documented), other engines 24 and flagged "not known: check your clip".

## Methods and licences (read at the primary files, 24 Dec 2026)

Only Apache-2.0, MIT or BSD tools are offered (`APPROVED_UPSCALE_LICENCES`).

| Tool | Where read | Licence | Offered? |
|---|---|---|---|
| Real-ESRGAN (`xinntao/Real-ESRGAN`) | `LICENSE` file, master | BSD 3-Clause | **Yes** (Python video script) |
| Real-ESRGAN-ncnn-vulkan (`xinntao/Real-ESRGAN-ncnn-vulkan`) | `LICENSE` file, master; README badge | MIT | **Yes** (portable program, default) |
| SwinIR (`JingyunLiang/SwinIR`) | `LICENSE` file, main | Apache-2.0 | No: not studied for video use |
| Video2X (`k4yt3x/video2x`) | `LICENSE` file, master | GNU Affero General Public License v3 | **No** (outside the approved list) |
| ffmpeg | ffmpeg.org legal page | LGPL 2.1 or later by default; GPL 2 or later when built with GPL parts | **No.** Not bundled, linked or called by this page. Its command text appears in the recipes because every Real-ESRGAN video recipe needs a program to take a clip apart and put it back; the owner runs their own copy. |

Weights: the repository files read state no separate licence for the model files. That is **not** a finding that they are free for every use. The owner should read the project's release page before commercial use. This repository never ships them. The recipe's `libx264` is also GPL software, run by the owner; the same remark applies.

Not checked: Real-ESRGAN's training data terms, other open upscalers, and any hosted upscaler.

## The recipe (copied from the projects' own documents; not run)

Default (`realesrgan-ncnn`, 960 by 544 to 1920 by 1088, 24 frames a second):

```
mkdir frames out_frames
ffmpeg -i input.mp4 -qscale:v 1 -qmin 1 -qmax 1 -vsync 0 frames/frame%08d.png
realesrgan-ncnn-vulkan -i frames -o out_frames -n realesr-animevideov3 -s 2 -f png
ffmpeg -framerate 24 -i out_frames/frame%08d.png -i input.mp4 -map 0:v -map "1:a?" -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a copy output-1920x1088.mp4
```

Sources: the frame extraction and merge steps are from `docs/anime_video_model.md` of Real-ESRGAN; the flags `-i -o -n -s -f` and the model names are from the README of Real-ESRGAN-ncnn-vulkan; the Python route's flags (`-i -n -o -s --suffix`, output `results/<name>_<suffix>.mp4`) are from `inference_realesrgan_video.py`. The plan adds a final `scale=…:flags=lanczos` step when the model's output is not exactly the target. File names are fixed placeholders (`input.mp4`, `output-WxH.mp4`); no user text enters a command, and a test checks that no recipe contains shell chaining characters.

The notes also state the pixel ratio, the number of frames, an upper bound for the uncompressed size of the new frames (plain arithmetic), and "Cost in money: none from this page; your computer's time and power; how long it takes was not measured".

## Limits and what was not verified

- **Nothing was run.** No command above was executed; I did not check that `-vsync 0` is still accepted by every current ffmpeg (the Real-ESRGAN document uses it), that `-map "1:a?"` suits your clip, or that the Python script runs on your machine.
- **Quality is unknown.** The project describes `realesr-animevideov3` as made for anime video and `realesrgan-x4plus` for general pictures. How either looks on repainted live-action style shots was not tested; run a short test and judge by eye first.
- **Speed, memory and disk use were not measured.**
- The edit-file notes are comments: an editor may ignore them. In Final Cut XML they are one XML comment (two hyphens in a row are written with a space between, and the comment says so).
- The plan covers one engine and one frame rate per download (those of the shot selected when the box was ticked).
