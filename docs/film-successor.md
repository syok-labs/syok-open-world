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
