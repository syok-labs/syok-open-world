# Film repaint: what replaces `wan2.1-vace-plus` (retires 1 March 2027)

Written 23 Dec 2026. Research only: **no code was changed and nothing was run against Alibaba** (no key was used). Everything marked READ was read on the official Alibaba Cloud Model Studio docs (international site); everything marked INFERRED is my reading and must be proven with one real test before we switch.

## 1. The most important finding (read this first)

1. **Two of the "successor" candidates retire on the same day as VACE.** The official decommissioning page lists, in ONE row dated **1 March 2027 (UTC+8)**: `wan2.1-vace-plus`, `wanx2.1-vace-plus`, `wan2.7-videoedit`, `happyhorse-1.0-i2v`, `-r2v`, `-t2v` and `happyhorse-1.0-video-edit`. It names **no replacement** for any of them. (READ: https://www.alibabacloud.com/help/en/model-studio/model-depreciation , also https://help.aliyun.com/en/model-studio/product-updates/ . The individual model pages for happyhorse and wan2.7 show no retirement banner, so the banner is not enough: the table is the truth.)
2. The same row says these models **stop accepting new purchases on 30 Dec 2026**. (READ, same page.) The page says dates can change ("subject to the actual change time").
3. **`wan3.0-video-prime` and `wan3.0-video` are NOT on that list** (READ, same page: "no entry for wan3.0"). So the only real, non-retiring candidate on the international site is the **Wan 3.0 family**.
4. **None of the candidates accepts a depth / layout control video.** VACE is the only one with `control_condition` (depth, scribble, pose). The replacements take a `reference_video` and follow it by prompt and model behaviour. So "keeps the camera path / layout of our white-box clip" is **not guaranteed by any API field**; it is only a model behaviour we must test. (READ: no control field on any of the three request pages; INFERRED: the consequence.)

## 2. Comparison table (Singapore / International region)

| | wan2.1-vace-plus (today) | happyhorse-1.0-video-edit | wan2.7-videoedit | wan3.0-video (standard) | wan3.0-video-prime |
|---|---|---|---|---|---|
| Retires | 1 Mar 2027 | **1 Mar 2027** | **1 Mar 2027** | not listed | not listed |
| Exact `model` value | `wan2.1-vace-plus` | `happyhorse-1.0-video-edit` | `wan2.7-videoedit` | `wan3.0-video` | `wan3.0-video-prime` |
| Function / how chosen | `input.function = "video_repainting"` | no function field; model name only | no function field; model name only | no function field; editing = `reference_video` in `input.media` + an edit instruction in the prompt | same as standard (faster tier; may be silently downgraded to `wan3.0-video`, shown in `usage.served_model`) |
| Endpoint | `POST .../api/v1/services/aigc/video-generation/video-synthesis` (async header) | same | same | same | same |
| Control video (depth/layout) | **yes**: `parameters.control_condition` (depth, scribble, posebody, posebodyface), `strength` 0-1 | no | no | no | no |
| Reference image | `input.ref_images_url` (max 1) | `media[type=reference_image]`, 0-5 | `reference_image`, 0-4 | `reference_image`, up to 10 | same as standard |
| Input video URL | public http/https `.mp4`, no Chinese characters | public http/https, MP4 or MOV | public http/https, mp4 or mov | public http/https (or oss:// temporary URL); no base64 for video | same |
| Input video limits | MP4, >=16 fps, <=50 MB, max 5 s (longer is cut to 5 s), output <=720p | 3-60 s, <=100 MB, 8-60 fps, long side <=4096, short side >=360, ratio 1:2.5-2.5:1; **output cut to the first 15 s** | 2-10 s, <=100 MB, 240-4096 px, ratio 1:8-8:1 | up to 5 clips, **total <=15 s**, 1-15 s each, >=16 fps, 240-4096 px, ratio <=8:1, <=100 MB each | same |
| Output length | same as input (<=5 s) | same as input (<=15 s) | same as input; `duration` 2-10 optional | `duration` 2-30 or -1 (smart); **input + output must be <=30 s** | same |
| Output size | <=720p | 720P or 1080P | 720P or 1080P | 480P, 720P, 1080P | 480P, 720P, 1080P |
| Price per second | US$0.10 (720P); only output billed | US$0.14 (720P), US$0.24 (1080P) | US$0.10 (720P), US$0.15 (1080P); input + output both billed | US$0.05 (480P), 0.10 (720P), 0.20 (1080P); **input + output billed** | US$0.068 (480P), 0.14 (720P), 0.28 (1080P); **input + output billed** |
| Free quota | 50 s | 10 s | none | 30 s (input + output counted together) | none |
| Free quota terms | 90 days from activation / model release / approval, whichever is later (same for all) | same | - | same | - |
| Task/URL life | task id and video link valid 24 h | 24 h | 24 h | 24 h | 24 h |
| Keeps camera path / layout | yes, by depth control (that is why we used it) | page says "precisely preserving original motion dynamics"; layout not stated | page says it can replicate "motion, special effects, and camera movements"; not stated for layout | not stated | not stated |

Sources (all READ):
- VACE request body and limits: https://www.alibabacloud.com/help/en/model-studio/legacy-wanx-vace-api-reference
- HappyHorse request body and limits: https://www.alibabacloud.com/help/en/model-studio/happyhorse-video-edit-api-reference ; model page and prices: https://www.alibabacloud.com/help/en/model-studio/happyhorse-1-0-video-edit ; QwenCloud copy: https://docs.qwencloud.com/api-reference/video-generation/happyhorse-video-editing/create-task
- Wan 2.7 edit: https://www.alibabacloud.com/help/en/model-studio/wan-video-editing-api-reference and https://www.alibabacloud.com/help/en/model-studio/wan2-7-videoedit
- Wan 3.0 request body and limits: https://help.aliyun.com/en/model-studio/wan3-video-generation-api-reference ; model pages https://www.alibabacloud.com/help/en/model-studio/wan3-0-video and https://www.alibabacloud.com/help/en/model-studio/wan3-0-video-prime
- Prices and free quota: https://www.alibabacloud.com/help/en/model-studio/model-pricing (Singapore section; the page is huge and my reader only saw the part with video prices, so re-check the numbers in the console before spending).
- Retirement: https://www.alibabacloud.com/help/en/model-studio/model-depreciation

Not found or unclear (do not assume):
- The Alibaba Wan 3.0 pages do not say whether the Prime model is "video editing" capable under that exact name in the request body. The model page lists "video editing" as supported for Prime; the only worked request example I could read uses `wan3.0-video`. INFERRED: Prime takes the same body.
- The VACE reference page says nothing about the retirement; only the decommissioning table does.
- The "Free Tier" tag for happyhorse seen on the QwenCloud marketplace matches the 10 s free quota above; it is a tiny amount.
- Whether Alibaba gives a migration recommendation: the pages say only "test a replacement model yourself".

## 3. Recommendation

**Successor: `wan3.0-video` (standard) for tests and as the default, with `wan3.0-video-prime` as an optional "faster" switch.** Reasons:
1. It is the only candidate that does not retire on 1 March 2027 (READ).
2. It takes a reference video **and** up to 10 reference images in one request, so our "white-box clip + one look picture" flow still fits (READ).
3. It is cheaper than HappyHorse and has a 30 s free quota, which pays for about three 5-second tests at 480P (5 s in + 5 s out = 10 s each) (READ prices, my arithmetic).
4. Prime costs about 1.4x more and may be quietly downgraded to standard, so there is no quality reason to pay more until a test shows Prime is better (READ for price/downgrade; INFERRED for the advice).

**The risk to tell the owner plainly:** we lose the depth-controlled "keep the layout exactly" feature. After the switch the layout is held only by the model following the reference video and our prompt. **A real test is required before we switch: send one white-box clip, check the camera path and object positions are kept.** If it fails, the fallback options are (a) keep using VACE until it stops on 1 March 2027 and (b) look for another provider that still has a depth-controlled video model (not researched here).

## 4. Exact changes needed (not made yet)

### 4a. Router `src/qwen.ts` (`planRepaint` and the `/v1/qwen/repaint` handler)

Current (read from the router repo): model `wan2.1-vace-plus`; body `{ model, input: { function:"video_repainting", prompt, video_url, ref_images_url:[url] }, parameters: { prompt_extend:false, control_condition, strength } }`; video must end in `.mp4`; `seconds` max 5; prompt max 800.

New body for Wan 3.0 (built from the READ Alibaba rules; example body is the one on the Wan 3.0 API page with `wan3.0-video` as the model):

```json
{
  "model": "wan3.0-video",
  "input": {
    "prompt": "Edit Video 1: <new look>. Keep the same camera path and layout as Video 1. Use Image 1 for the style.",
    "media": [
      { "type": "reference_video", "url": "https://..." },
      { "type": "reference_image", "url": "https://..." }
    ]
  },
  "parameters": { "resolution": "720P", "ratio": "adaptive", "duration": -1, "prompt_extend": false, "watermark": false }
}
```
Headers unchanged: `X-DashScope-Async: enable`, bearer key. Poll route `GET /v1/qwen/video/:id` and result `output.video_url` are the same shape, so the poll handler needs no change.

Edits in `planRepaint`:
1. `REPAINT_MODEL = "wan3.0-video"`; accept an optional `model` from the page limited to `wan3.0-video` or `wan3.0-video-prime`.
2. Replace `input.function`, `video_url`, `ref_images_url` with `input.media` as above (video first, then the optional picture).
3. Drop `control_condition` and `strength` from the body. Keep accepting `control` and `strength` from old callers but ignore them, and return `controlIgnored: true` in the answer so the page can say so.
4. Video link: allow `.mp4` or `.mov` (today `.mp4` only). Keep the public-https and private-address checks.
5. `seconds`: limit changes from `<= 5` to `<= 15` (input is up to 15 s and input + output must stay within 30 s). Send it as `parameters.duration` only if given, else `-1`.
6. Prompt max 800 -> 20000 (READ); but keep our own cap of ~1500 so a page bug cannot send a huge prompt.
7. Set `prompt_extend: false` (we want our words used as written; INFERRED that false is allowed for plain video editing, the page says it is required `true` only for `file` or `link` inputs).
8. Add `resolution` (`480P` | `720P` | `1080P`, default `720P`) and `ratio` (default `adaptive`).
9. The handler answer should return `{ taskId, model, resolution }` (drop `control` and `strength`), and say the video link lasts 24 hours.
10. Tests: update the repaint tests to the new body; add tests for `.mov`, `seconds` 15 and 16, missing video, and ignored `control`.
11. Keep the old VACE body behind a flag (`legacy: true`) until 1 March 2027 so the fallback in section 3 is possible. After that date delete it.

### 4b. Adapter `src/filmsend-alibaba.mjs` (this repo)

The adapter only talks to the router, so most of it stays:
1. `buildStartCall`: still sends `videoUrl, prompt, control, strength, refImageUrl, seconds`. Add optional `resolution` and `model` fields; stop requiring `control` and `strength` (send them only if the caller sets them, so old routers still work).
2. Raise the seconds limit the page enforces from 5 to 15 (check where `seconds` is clamped in the film panel too, not in this file).
3. `parseStart` and `parsePoll` need no change (poll answer shape is the same).
4. Add the new `controlIgnored` flag to what the page shows: "The new model cannot lock the layout with depth; check the result."
5. Update the header comment: contract is no longer VACE-only.
6. Tests: extend `test/filmsend-alibaba.test.mjs` by additions only (new fields, no `control`), never loosening the old ones.

## 5. Proposed proof (needs the owner's go-ahead and a key, because it spends money)

One call, 5-second white-box clip at 480P with `wan3.0-video`: billed 10 s (5 in + 5 out) at US$0.05 = **US$0.50**, or free inside the 30 s quota. Then compare the result with the VACE output for the same clip (camera path, object positions). Do not switch the page default until this passes.

## 6. Deadlines

- 30 Dec 2026: VACE and the other models stop taking **new purchases** (READ). Existing users of the free 50 s quota should check whether it still works after this date.
- 1 Mar 2027 (UTC+8): VACE, HappyHorse, Wan 2.7 edit go offline (READ; date can move).

## 7. LTX, the optional engine (Phase 8): licence verdict and what is built

Written 24 Dec 2026. **Nothing was run on a GPU, and no key or account was used.** Everything marked READ was read in the primary files below on that day. Quotes are short on purpose; the licence text itself is the only thing that binds anyone.

### 7a. Licence verdict

**Verdict: LTX does not block commercial use for a small owner, and does not block this repository, because the weights are never bundled or redistributed here. It is NOT open source in the weights, so it stays outside `policy/approved.json` and optional. Whether it is free for the owner depends on a revenue test that nobody has checked.**

| Part | Licence | Evidence (READ) |
|---|---|---|
| LTX-2 code (the repository, including the inference pipelines) | **Apache-2.0** | Repository file `LICENSE` is the Apache 2.0 text. README: "The code in this repository is open source under the Apache License 2.0". Licence 1.12 and 2.3 name this "Apache Code" and say the agreement does not govern it. |
| LTX-2.5 weights (transformer, VAEs, text encoder, upscalers) | **LTX-2.x Community License Agreement**, dated 11 Aug 2026, "As amended: November 11, 2026" | Repository file `LICENSE-2_x`; the Hugging Face model card for `Lightricks/LTX-2.5` names it and links to that file. The README table lists LTX-2.5 under it and LTX-2.3 under the older "LTX-2 Community License" (`LICENSE-2`, dated 5 Jan 2026, same US$10M test). |
| Older LTX-Video v0.9.x | code Apache-2.0 (file `LICENSE` of that repository) | **Weights licence NOT verified.** The README's news line says only "New license for commercial use (OpenRail-M)". This builder does not target v0.9.x. |

What the weights licence says (LTX-2.x Community License, READ in full):

1. **Grant, section 2.1:** a royalty-free licence to use, copy, host and modify "for any purpose, subject to the restrictions set forth in Attachment A". **The revenue threshold:** entities "with annual revenues of at least $10,000,000" must obtain a paid Commercial Use Agreement for any use that is not solely non-commercial. Section 1.6 counts "subsidiaries, affiliates, and other companies under common Control" together when testing the threshold. Contact in the text: licensing@ltx.io. The model card says the same in its own words: no cost under US$10M, a paid agreement over it.
2. **Non-commercial carve-out, section 2.2:** a company over the threshold may still test, evaluate or research in a non-production setting, as long as it receives no payment from the use. Anything revenue-generating or facing end users is not covered.
3. **Hosting and redistribution, section 3:** you "may host for third parties remote access purposes" and may copy and distribute the weights, but only with a complete copy of the agreement, Attachment A passed down in your own terms, and notices kept; derivatives must stay under this same agreement. So the weights cannot be redistributed under Apache-2.0 or any more open licence. **This repository does not distribute them**: the deploy example downloads them from Hugging Face into the owner's own cloud account, after the owner accepts the terms there (the weights are gated).
4. **Output, section 5:** the licensor "claims no rights in the Output you generate"; the owner is accountable for inputs and for what is made and how it is used.
5. **Section 6 (new in 2026):** the owner must keep any safety, watermark, provenance or "latent disclosure" feature in place and is responsible for AI-labelling laws that apply to them (the text names the EU AI Act and the California AI Transparency Act). Removing such a feature lets the licensor revoke the licence. **The example script adds no flag that turns anything off; do not add one.**
6. **Attachment A (use list):** includes no impersonation without consent (deepfakes), saying content is machine generated where it is shown, no military use, and item 20: no use in a product "that directly competes with Licensor's commercial products". Item 18 (not training other models) applies to commercial use. A video tool that sells LTX output as a rival to Lightricks' own video products could fall under item 20: **not assessed.**
7. Termination: automatic on material breach, including unauthorised commercial use by an entity over the threshold; governing law New York, ICC arbitration (sections 12 to 14).

How this fits the project's rules:

- Decision 6 (LTX optional, never bundled) is kept: the repository has no weights, the engine is off by default, and `policy/approved.json` still does not list the LTX-2.x licence. The licence gate is unchanged and still passes.
- Commercial use by Syok's owner: allowed **if** the owner and everything under common control have annual revenue under US$10M. **Not verified**, and not for this document to decide. If the owner is at or over the line, they need Lightricks' paid agreement before using the output commercially.

### 7b. Not verified (so nobody relies on it)

- The owner's revenue position against the US$10M test, and whether affiliates change it.
- Whether the Gemma 4 text encoder inside the LTX-2.5 files has its own terms. The README says for LTX-2.3 that the Gemma encoder "stays under Google's license"; for 2.5 it says only that it is bundled.
- The weights licence of old LTX-Video v0.9.x (not used).
- Whether item 20 of Attachment A affects a Syok feature that offers LTX output to other people. As built, the engine is for the owner's own endpoint and this page sends nothing.
- That Hugging Face's gate text matches the licence file word for word (the card was read through a summariser, the licence files were read directly).
- Every number below that is not READ in a file: GPU seconds per clip, cold start, the smallest GPU that works, whether the Modal example installs or runs.

### 7c. What was built (no GPU, no key)

| Piece | Where | Notes |
|---|---|---|
| Engine entry `ltx` | `src/ltx.mjs` (`LTX_ENGINE`), reached through `src/film.mjs` | Not in `ENGINES` or `ENGINE_IDS` (those are unchanged). `availableEngineIds()` adds it only while the owner has switched it on. A shot cannot be given the engine while it is off; a stored shot that used it is not restored while it is off. |
| On / off | Settings > Advanced: tick "Turn on the optional LTX video engine", tick the existing risk box, Apply | Saved as `ltxOn: true` next to the existing settings; written only when on, so a saved text from before is unchanged. Needs a Cloud GPU endpoint named `LTX` (a shortcut button fills the name); the existing address checks apply (https, no login, no `?` part). No key is asked for or held. |
| States | `ltxStatus` | `off` (not in the Film list) / `no_endpoint` (listed, send off, says what is missing) / `ready` (listed, request shown, **send still off**). |
| Sending | **not built** | The page's content rules (connect-src) allow only the Syok router, `workers.dev` and the map hosts, not an owner's Modal address, and nothing was added. "Send to engine" for LTX is always off, with the reason in words. Zero network requests are made by any LTX code. |
| Request builder | `buildLtxJob` in `src/ltx.mjs` | Pure. Body: `pipeline`, `prompt`, `width`, `height`, `num_frames`, `frame_rate`, `seed`. Refuses anything outside the limits below with a plain sentence. Text only: the whitebox clip, depth pass and look picture are not part of it, so this engine does not keep the layout of a shot. |
| Cost | `ltxEstimate`, and the Film estimate line | Always labelled "estimate, not measured", and the number is **unknown**: GPU seconds per clip second were never measured. The only price READ is the GPU's own (Modal pricing page, 23 Dec 2026: H100 US$0.001192 a second, A100 80 GB US$0.000747, L40S US$0.000553; Starter plan US$30 of monthly credit). |
| Deploy example | `deploy/modal-ltx/app.py`, `README.md` | **Untested, marked so in both files.** Uses Modal's proxy auth tokens and a Modal Secret for the Hugging Face token; no key in the repository. A test compares its limits with `src/ltx.mjs`. |

**Limits and where each was READ** (all in `src/ltx.mjs`, constants named `LTX_*`):

- Size must be a multiple of **64** for the distilled pipeline (LTX-2 `ltx_pipelines/utils/helpers.py`, `assert_resolution`: two-stage needs 64, one-stage 32; `distilled.py` asserts the two-stage rule). The command-line help and the model card say 32: that is the one-stage rule, and the stricter code rule is used. Our own caps: 256 to 1920 wide, 256 to 1088 high.
- **540p default is 960 by 512, not 960 by 544.** 540 is not a multiple of 64 and neither is 544. Film's existing draft size 960 by 544 is valid only for a one-stage run, which this builder does not offer (the README's one-stage advice is unproven here). The enlarged size 1920 by 1088 is valid.
- Frames: `8 x k + 1` (`snap_frames_to_grid`; model card `num_frames % 8 == 1`). Our cap is **121 frames, 5 s at 24 fps**, because 121 is the only length the documents show; **no maximum is stated** in the files I read, so this is our own conservative cap.
- Frame rate 24 (the documented examples); prompt at most 200 words (README: "Keep within 200 words"; the 2000-character cap is ours); seed 0 to 2147483647 (ours).
- Weights: about 66 GiB for the five files the README Quick Start downloads; no VRAM figure is stated anywhere I read.

## 8. The successor route entry (built 24 Dec 2026): data only, never run

**What was built.** `src/successor.mjs` holds a test entry for `wan3.0-video` (the page also records the name `wan3.0-video-prime`, the faster tier, as data). `src/film.mjs` lists it in `OPTIONAL_ENGINES` beside LTX, never in `ENGINES` or `ENGINE_IDS`. It is absent from the Film engine list until Settings > Advanced has "Turn on the successor test entry" ticked, the risk box ticked and Apply pressed (saved as `successorOn: true`, written only when on, so an old saved text is unchanged). While it is off a shot cannot be given it and a saved shot that used it is not restored. Turning it off puts a waiting shot back on the default engine. LTX and this entry are independent switches.

**What it does not do (updated 24 Dec 2026).** Make draft still sends nothing, and the route is still **never run**: no real request has been made from this page to Alibaba, so the layout question below is unanswered and the cost is an estimate only. The Film panel shows a note under the engine box ("has not been tried ... cannot lock the layout with depth ... Send to engine is built for it ... the first run is a test"), the package carries the layout warning, and the estimate is labelled "estimate, not measured ... never been run". The older claim that sending is not built is gone: see section 9. Tests: `test/successor.test.mjs`, `test/wan30send.test.mjs`, `test/e2e/filmnext.mjs` and `test/e2e/filmwan30.mjs` (fake bridge and local fake router, zero real requests).

**Names and parameters re-read at the primary pages on 23 and 24 Dec 2026** (through a page reader, so wording is paraphrased; exact model strings were checked):

| Fact | Value | Page |
|---|---|---|
| Model strings | `wan3.0-video`, `wan3.0-video-prime` (prime "may run at the standard rate" and is then billed as standard). No other string is used or invented. | Wan 3.0 API reference; model pages |
| Not on the retirement list | The 1 March 2027 row lists `wan2.1-vace-plus`, `wan2.7-videoedit` and the happyhorse models; no row for wan3.0; no replacement is named for any of them. New purchases of the listed models stop on 30 December 2026. Dates are "subject to the actual change time". | Decommissioning page |
| Editing request | `input.prompt` (up to 20,000 characters; "Video 1", "Image 1" refer to media in order) and `input.media`: list of `{ type, url }`, type `reference_video` (up to 5 clips, 15 s in total or less), `reference_image` (up to 10), `first_frame`, `last_frame`, `reference_audio`, `file`, `link`. The page's editing example sends one `reference_video`. | API reference |
| Parameters | `resolution` 480P, 720P or 1080P, **default 1080P**; `ratio` default `adaptive`; `duration` integer, **default 5**, with a video input input plus output must be 30 s or less, `-1` lets the model choose; `seed`; `prompt_extend` default true (must be true with `file` or `link`); `watermark` default false; `audio` default true. | API reference |
| Video input | mp4 or mov, 1 to 15 s per clip, at least 16 fps, 240 to 4096 px a side, ratio up to 8:1, up to 100 MB. | API reference |
| Price (Singapore, International), US$ a second | `wan3.0-video` 0.05 (480P), 0.10 (720P), 0.20 (1080P); prime 0.068, 0.14, 0.28. Billed seconds = input + output. | Model pages |
| Free quota | **Neither model page mentions one.** Section 2 above recorded 30 s from a price page; the two readings disagree, so the entry promises nothing (`freeAllowance` is unverified, null). | Model pages vs earlier reading |
| Control | No depth, pose or layout field. The model can only follow the clip and the words. | API reference |

**Corrections to section 4a and 5 above, found on re-reading:**

1. **Send `resolution` and `duration` explicitly.** The page's defaults are 1080P (twice the price of 720P) and 5 s. Section 4a proposed 720P as the router's default; that is only true if the router sets it. A router that sent neither would bill 1080P and could return a 5 second clip for a longer shot. The page does not state the length of an edit's output, so the entry's price (input plus output, counted as twice the shot length at the 720P price) rests on an assumption that is marked unverified.
2. **The host is different.** The Singapore create-task address on the page is `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis` (query: `.../api/v1/tasks/{task_id}`), a per-workspace host. The router's `QWEN_NATIVE` today is `https://dashscope-intl.aliyuncs.com/api/v1`. The page does not say whether the older host also takes `wan3.0-video`. The router change must settle this against the owner's real account before anything is written; I did not test either host.
3. **Header and answer shape** match section 4a: `X-DashScope-Async: enable`, a bearer key, task states PENDING, RUNNING, SUCCEEDED, FAILED, CANCELED, UNKNOWN, a result link valid 24 hours, polling about every 15 seconds.

**Still not done (needs the owner or a separate change):** the router call (a pull request in the private router repository), one real test clip (US$0.50 at 480P by the section 5 arithmetic, or inside a free quota if one exists), the decision whether the layout survives without depth control, and the owner's check that the Singapore free quota (if any) is still available before 30 December 2026.

## 9. Send to engine for the successor route (built 24 Dec 2026): wired, never run

The router now has the engine `wan30` in `POST /v1/qwen/repaint` (private router repository, change 680, merged). The page's Film panel sends to it the same way it sends to `videoedit`, with every guard kept.

**What is sent** (`buildStartCall` in `src/filmsend-alibaba.mjs`, request built by `buildSendRequest` in `src/filmsend.mjs`), through the page's own bridge only, no new host:

- Body, exactly these keys in this order: `engine` (`wan30`), `videoUrl`, `prompt`, `resolution`, `seconds`, and `refImageUrl` only when the owner typed a reference picture link. **Never** `control`, `strength`, `seed` or `promptExtend` (the router ignores the first two, and the other two stay at the router's defaults).
- `resolution` is `480P`, `720P` or `1080P`; **480P is the default** (US$0.05 a billed second), so the first real test costs the least. `seconds` is a whole number from 2 to 15 (the router refuses anything else; the page refuses it first, with a sentence, before any paid call). The page always sends `seconds`: without it the router would send `duration -1` and the output length (and so the bill) would be unknown.
- Poll: the existing `GET /v1/qwen/video/:id`, unchanged. Clip staging: `POST /v1/qwen/stage?engine=wan30`. The staging step takes MP4 or WebM, and the engine needs an `.mp4` or `.mov` link, so **Upload clip for this route accepts an MP4 recording only**; a WebM recording says so in words and the owner pastes a link to an MP4 or MOV instead. A pasted link or a chosen clip file may be MP4 or MOV.

**Estimate** (`successorEstimate`, shown before Send and in the confirm step, labelled "estimate, not measured"): billed seconds are the clip in plus the clip out, counted as 2 x the shot length (x 2 again per expected retake in the Film estimate line), at US$0.05, 0.10 or 0.20 a second by resolution. Example: an 8 s shot at 480P is 16 billed seconds, US$0.80. No free part is counted (neither model page mentions one). The package's own estimate line (Make draft) still uses the 720P price of the engine entry, so it can differ from the send estimate; the send estimate is the one that follows the resolution picker.

**Gates kept.** The route is OFF by default: the engine is listed only while Settings > Advanced "Turn on the successor test entry" is on (risk box ticked, Apply). `sendProblems` and `buildSendRequest` refuse a send while the runtime is not exactly `on`, and refuse it for a shot that is not on the successor engine; the older two routes still need the Alibaba vace shot engine. Make draft first, a clip file name and size check, a clip link, Review before sending, the estimate in the confirm text, the confirm tick (any change drops it), the check-this-shot blockers, and at most 2 sends per session all apply as for the other routes.

**What stays unverified.** No real clip was ever sent: whether the output keeps your layout, the real charge, the real output length, whether a free quota exists, and the host question (the router uses the shared international host for `wan3.0-video` while Alibaba's page names a per-workspace host; that is flagged in the router change and not settled). The note, the warning and `neverRun` stay until a real run is recorded here.

**How to run one test send** (owner): Settings > Advanced, tick "Turn on the successor test entry (wan3.0-video, never run)", tick the risk box, Apply. In Film pick a shot, Engine = the Alibaba wan3.0-video entry, Make draft, record or paste a link to the clip, keep Resolution on 480P, Review before sending, read the estimate, tick the confirm box, Send to engine.
