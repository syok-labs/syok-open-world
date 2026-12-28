# Phase 4 engines: which video-repaint route for the Film step can run today, and cheapest

Status: research only. Docs only, no code and no site change. Nothing paid was run. Read on 22 Dec 2026 (UTC).
"Verified" = I read it on that date in the named file or page. "Unverified" = I could not confirm it, listed again at the end.
Prices are paraphrased from the providers' own pages and can change.

## Recommendation (one route to build first)

**Alibaba Model Studio `wan2.1-vace-plus`, function `video_repainting`, through the existing Qwen key slot in the router.**
It is the only route that can cost US$0 for the proof: the masterplan records a free part of 50 seconds, once, which is about
10 clips of 5 seconds. The router already holds the owner's Alibaba (DashScope) key, so only the repaint call is new work.
Runner-up if Alibaba's free part is gone: WaveSpeed `wavespeed-ai/wan-2.1-14b-vace` at about US$0.30 for a 5 s 480p clip.

| Rank | Route | Cost of the proof clip (5 s) | Key already in router? | New work |
|---|---|---|---|---|
| 1 | Alibaba `wan2.1-vace-plus` | free (50 s, once) else about US$0.50 | yes, `/v1/qwen/*` | one new call in `src/qwen.ts` plus a Film button |
| 2 | WaveSpeed Wan 2.1 14B VACE | about US$0.30 (480p), US$0.40 (720p); new account gets US$1 trial | yes, slot `wavespeed` (effects) and media adapter | one new call (the media adapter is text-to-video only) |
| 3 | Replicate `prunaai/vace-14b` | about US$0.71 a run, up to about 8 min | yes, `replicate` media adapter | inputs unverified, new call |
| 4 | fal `fal-ai/wan-vace-14b` | about US$0.20 (480p) | slot exists, but the owner has no fal key (memory, 10 Dec) | `planFal` has no video input field; small change |
| 5 | Modal VACE room | free monthly credit by estimate, nothing measured | Modal slot exists, but only for H3 | a whole new Modal app; Modal may ask for a card |
| not VACE | Magic Hour `video-to-video` | about US$0.075 a second (estimate) | built (`mhCreateVideoToVideo`, "Mixed Media") | none, but it is a style filter, not whitebox-following |

## (a) Modal Studio: is there a Wan or VACE room?

**No.** Verified by reading `hosehmanagement/syok-swap` (public) and `hosehmanagement/syok-ai-router`:
- The only Modal app is `syok-swap-h3` (`h3_app.py`, ComfyUI, MiniMax H3 person swap). `docs/H3.md` says it is "the only engine in this repo (the old Wan2.2-Animate app was removed)". No file in either repo mentions VACE.
- `src/modalcommon.ts` says the older Wan-based swap app and its `modal` slot were removed. The masterplan (tail text) also says Wan 2.1 VACE "is not a room yet".
- Auth pattern (reusable for a VACE room): the key is saved as `<origin>|wk-….ws-…`, origin must be `https://*.modal.run`. Every call sends headers `Modal-Key` and `Modal-Secret` (Modal Proxy Token); the app is served with `@modal.asgi_app(requires_proxy_auth=True)`. Routes live under `/v1/effects/modal/h3/…` in the router, 45 s timeout, 96 MB upload cap.
- H3 is blocked in the US, EU, UK and South Korea (router checks the country, fails closed). The owner is in Malaysia, so fine. A VACE room is Apache-2.0 and has no such limit.
- What a VACE page would need: a new Modal app (image with ComfyUI-WanVideoWrapper or the diffusers VACE pipeline, a models Volume, a job Volume), a new credential slot (for example `modalvace`), a router file like `modalh3.ts`, and a page. L40S is quoted at US$0.000553 a second in the masterplan, so a 3 minute run is about US$0.10, but no VACE run time is measured. Treat as days of work, not today.
- "Modal Studio" itself: I found no page or file by that name in the web repo (`app/` has `swap.js`, `swaph3.js`, `cstudio.js`; the pages are syok-creative-studio, syok-motion-studio, syok-3d-studio). The Projects tool is not available to me, so I could not read the project docs that name it.

## (b) Hosted providers that already have key slots

Verified in the router (`src/fal.ts`, `src/falextra.ts`, `src/effects.ts`, `src/qwen.ts`, `src/providers/media.ts`, tests):
- **fal**: `/v1/fal/*`, own-key BYOK. `planFal` accepts any `fal-ai/...` endpoint typed in full, but for video it only sends `prompt`, `image_url`, `aspect_ratio`. It cannot send `video_url`, so VACE needs a small addition.
- **WaveSpeed**: two uses. Media adapter (`WAVESPEED_VIDEO_MODEL = alibaba/wan-3.0/text-to-video`): text to video only. Effects slot `wavespeed`: MoCha character replacement (`wavespeed-ai/wan-2.1/mocha`, video plus photo). Neither is VACE.
- **Replicate**: media adapter, image and video generation from text. Key pattern `r8_…`.
- **Together and Nebius**: chat providers only (`test/together-nebius-providers.test.ts`). **No video.** Ruled out.
- **Alibaba (`/v1/qwen/*`)**: DashScope international key, free-quota radar, image-to-video (`wan2.2-i2v-flash`, `wan2.6-i2v-flash`), and character swap (`wan2.2-animate-mix`, takes a public `videoUrl`). No repaint call yet.
- **Magic Hour**: key slot in effects; `/v1/video-to-video` is already wrapped.

Video-to-video / control-video endpoints and prices (provider pages, paraphrased):
| Provider | Endpoint | Control input | Price | Free tier | Source (read 22 Dec 2026) |
|---|---|---|---|---|---|
| Alibaba | `wan2.1-vace-plus`, `video_repainting` | video up to 50 MB and 5 s; `control_condition` posebodyface, posebody, depth or scribble; optional one reference image; `strength` 0 to 1 | about US$0.10 a second, Singapore; output MP4 720P max, 30 fps | masterplan: 50 s once (see (c)) | https://www.alibabacloud.com/help/en/model-studio/wan-vace-guide , https://www.alibabacloud.com/help/en/model-studio/wan2-1-vace-plus |
| WaveSpeed | `POST https://api.wavespeed.ai/api/v3/wavespeed-ai/wan-2.1-14b-vace` | `video`, `task` depth (default), pose, face, inpainting, none; `images` 0 to 5; `size`; `duration` 5 or 10 | per video: 480p about US$0.30 (5 s) or 0.45 (10 s); 720p about 0.40 or 0.60 | US$1 trial credit, no card to sign up (router comment says keys need a top-up first: unverified) | https://wavespeed.ai/docs/docs-api/wavespeed-ai/wan-2.1-14b-vace , https://wavespeed.ai/pricing |
| fal | `fal-ai/wan-vace-14b` (queue `https://queue.fal.run/fal-ai/wan-vace-14b`) | `video_url`, `task` depth, pose, inpainting, outpainting or reframe; `ref_image_urls`; `resolution` 240p to 720p | per video second at 16 fps: 480p about US$0.04, 580p 0.06, 720p 0.08 | none found | https://fal.ai/models/fal-ai/wan-vace-14b/llms.txt |
| Replicate | `prunaai/vace-14b` | inputs not readable from the page | about US$0.71 a run | none found | https://replicate.com/prunaai/vace-14b |
| Alibaba (newer) | `wan2.7-videoedit` | text, image, video; localized and global edit | 720P about US$0.10 a second, 1080P 0.15 | not stated | https://www.alibabacloud.com/help/en/model-studio/wan2-7-videoedit |
| Magic Hour | `/v1/video-to-video` | art style plus prompt; the clip is the reference | about US$0.075 a second (calculator estimate) | free credits on signup, amount not stated | https://magichour.ai/api/video-to-video |

## (c) Alibaba `wan2.1-vace-plus` free quota

- Masterplan (written 10 Dec after reading Alibaba's price table in a browser): 50 seconds, once, within 90 days of account activation, Singapore region only; clips 5 s or less, output fixed at 720P, US$0.10 a second after the free part.
- Alibaba's free-quota page (https://www.alibabacloud.com/help/en/model-studio/new-free-quota, read today): each model has its own free quota, Singapore models only, valid 90 days from the later of account activation or model release. It does not name `wan2.1-vace-plus` and gives no seconds. **So the 50 s figure is not re-confirmed today.** The model page also does not state a quota and shows two prices (US$0.10 a second in the table, a CNY figure in the meta text).
- "Free quota only" is off by default. When on, calls stop at 403 `AllocationQuota.FreeTierOnly` once the free part is used. Turn it on first so the proof cannot bill. The router already turns that error into a plain sentence (`src/qwen.ts`).
- Whether the owner's account is inside its 90 days, and has any seconds left, is unknown. It shows in the Model Studio console on the Free quota page.
- Endpoint in today's guide: `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis`, header `X-DashScope-Async: enable`, then `GET /api/v1/tasks/{task_id}` (task id valid 24 h), result link valid 24 h. The router uses `https://dashscope-intl.aliyuncs.com/api/v1` for its other Wan calls. Whether that host still serves `wan2.1-vace-plus` is **unverified**: it is the first thing the proof must check.

## (d) What one end-to-end live proof needs

Owner must do himself (typing a key or signing in, nothing the coordinator should do for him):
1. Alibaba Model Studio account, Singapore region, API key. Check the Free quota page for the VACE model and switch "Free quota only" on. Paste the key into Syok's existing Qwen connection (it may already be there: the masterplan says the Qwen and Wan connection exists; unverified for this account).
2. Only for the fallback: a WaveSpeed account (US$1 trial, no card to sign up) and its key in the effects `wavespeed` slot; a top-up if the key will not work without one.
3. His own Cloudflare R2 (for the public link that Alibaba must fetch): already part of Syok storage; check "Use my own Cloudflare R2" is on.

Coordinator can do alone: build the repaint call in the router and the Film button on the page (code, tests, PRs), build a short whitebox test clip from the Open World editor, call the router once the owner has saved the key, watch the result in the browser pane, and write the evidence into PLAN.md.

## (e) Cheapest real test: "whitebox clip in, repainted clip out", under US$1

Route: Alibaba (US$0 with free quota only on; worst case US$0.50 if the quota is wrong and the switch is off, still under US$1).
1. Record a whitebox clip in the Open World editor: 5 seconds or less, MP4, under 50 MB, 720P or smaller, a few simple boxes with a visible camera move. Save it to the owner's R2 and get a public https link.
2. Router (new, small): `POST /v1/qwen/repaint` with `{videoUrl, prompt, control: "depth", strength, refImageUrl?}`. It sends `model wan2.1-vace-plus`, `input.function = "video_repainting"`, `input.video_url`, `parameters.control_condition = "depth"`, `strength` 0.8 to 1.0, `prompt_extend` false, header `X-DashScope-Async: enable`. It returns the task id and the page polls the existing `GET /v1/qwen/video/:id`.
3. Expected: state `done` within a few minutes, a `video_url` MP4 (720P max). Download it through the router's existing link fetch (Alibaba links do not allow browser reads).
4. Pass tests: output is a different look from the input (colour, texture) and the box layout and camera move still match. Compare 3 frames side by side (first, middle, last). Record the task id, seconds billed, and the free quota seconds left before and after (from the console).
5. If step 2 gets a 4xx about the host or model, retry once with the `maas.aliyuncs.com` workspace host from section (c), then fall back to WaveSpeed (one call, about US$0.30, same steps with `video`, `task: depth`, `size: 832*480`, `duration: 5`).
6. Do not run more than 2 paid calls in the proof. Stop the proof if any bill appears that the console did not predict.

## Unverified, listed again
- 50 s free for `wan2.1-vace-plus` (masterplan only; today's Alibaba pages do not state it) and the owner's account status.
- Which Alibaba host serves VACE for this key (`dashscope-intl` or the workspace `maas` host).
- Whether an Alibaba key for the owner is already saved in Syok.
- WaveSpeed: whether a key works on the US$1 trial without a top-up.
- Replicate `prunaai/vace-14b` input fields; the page did not show them.
- fal prices were read from a stored copy of the page; fal free credit is not documented there.
- Magic Hour per-second price is a calculator estimate; free credit amount unknown.
- Modal VACE run time and cost: nothing measured.
- The project docs (Dec 22 router PRs, Modal Studio build record) could not be read: the Projects tool was not available. The router and web repos and the syok-swap repo were read directly instead.

## Film "Send to engine" (Alibaba route only): how the clip gets a public link, and what is built

Alibaba downloads the clip itself, so it needs a PUBLIC https link to a finished .mp4 (5 s or less, 50 MB or less). The recorded clip lives in the
browser, and the recorder only saves it as a download. What already exists (read in `hosehmanagement/syok-ai-router` `src/mediastore.ts` and
`syok-ai-web` `app/store.js`, read-only): the signed-in page can `PUT /v1/store/files?name=...` with the file as the body and gets back
`{ file: { url } }`, a public link of the form `<router>/m/<id>.<ext>` on the owner's own storage (up to 90 MB). `GET /v1/cloud/share` makes a
temporary presigned link when the owner uses their own cloud instead.

Smallest honest design (built): the owner saves the clip to Storage, My files (their own R2) and pastes the link into the Film panel. The panel checks
the link (https, public host, ends in .mp4) and the chosen file's name and size (MP4, 50 MB or less; the file is not read or uploaded), then shows the
estimate, then needs a ticked confirm box, then sends through the page's own bridge: `window.SyokOpenWorldBridge.api`. The bridge adds the sign-in
header and picks the owner's own Worker; the panel never sees or stores a key or token. Updated 25 Dec 2026: the old "2 sends per session" cap is
gone. Every send needs its own estimate, a tick and a second press of Make it real; the tab keeps a count only, and a failed send is not counted.

Not built (the next step, needs a decision): uploading the clip from the page. It needs the recorder to keep the clip bytes (today it only
downloads them) and one more bridge call to `PUT /v1/store/files`. The page would then ask for the link itself. The router call is a draft and lives
only in `src/filmsend-alibaba.mjs` (`POST /v1/qwen/repaint`, poll `GET /v1/qwen/video/:id`; both spellings of the poll answer are read).

## Update 24 Dec 2026: what changed since this research

- `wan2.1-vace-plus` and `wan2.7-videoedit` both retire 1 March 2027 and stop taking new purchases on 30 December 2026 (`docs/film-successor.md`, sections 1 and 8). The recommendation above holds only until then.
- The successor `wan3.0-video` has a **data-only test entry** in the Film engine list, behind its own switch in Settings > Advanced, never run, sending not built (`docs/film-successor.md`, section 8).
- LTX sending: design and recommendation in `docs/ltx-send-design.md` (relay through the owner's Worker; needs a router change first).
- Upscaling: the draft is made small and enlarged later; the plan and the commands (nothing run) are in `docs/film-upscale.md`.

## Update 25 Dec 2026: swappable engines and one "Make it real" button

- `src/engines.mjs` is the engine registry. Each adapter says what it needs, its limits, why it cannot send, its estimate, how it builds a request and how it reads an answer. To add or swap an engine, add one adapter and one entry in `ENGINES` / `ENGINE_IDS` (`src/film.mjs`).
- (Changed 27 Dec 2026) The default for a new shot is **MiniMax H3 on your own Modal account** (`src/filmsend-h3.mjs`). If MiniMax H3 is refused for the person's country (451 / territory), a shot whose engine the page chose moves to **Wan 2.2 on your own Modal account** (`wan-i2v`, start picture only; `H3_FALLBACK_ENGINE` in `src/engines.mjs`), nothing is sent by itself, and new shots in that browser start on Wan 2.2. For a few hours on 27 Dec 2026 the fallback was Wan 2.2 A14B (`wanhd-i2v`), because Wan 2.2 smeared people in its one test run; the owner then chose the cheaper, quicker Wan 2.2. Wan 2.2 A14B is picked by hand. A hand-picked engine is never changed. The page asks the router alone (`GET /v1/effects/modal/h3/mask/where`, which never reaches Modal) at the first press.
- **LTX-2 on your own Modal account, first and last frame** (`src/filmsend-modal.mjs`, the default before 27 Dec 2026): a realistic start picture, a realistic end picture and one sentence go to `POST /v1/gen/run` (`ltx-i2v`) on the person's own Worker, then `GET /v1/gen/job`. The camera move between the two pictures is not guaranteed. The plain clip is NOT sent: that model keeps input frames as finished frames, so it would hand the grey clip back.
- **Depth-guided repaint** (`src/filmsend-depth.mjs`, `site/editor/film-depth.js`): LTX-2 on fal.ai, LTX-2 on WaveSpeed and Wan 2.1 VACE on WaveSpeed, on the person's own key through their router. These need router update `syok-ai-router#685`; until the router offers them, the page says so and Send stays off. The clip is this shot (recorded by the page) or a video from the Library. The clip is lent for one hour, the finished video is fetched through the router and kept in the Library. The first press lends the clip and asks the router for the price of the file it measured (`/v1/effects/depth/estimate`; the price holds for ten minutes, 20 videos a day). The second press starts with the same body, one request id and the confirm token. A router without the price route is told to update and is never sent a start.
- A paid Modal or depth-guided job is remembered in this browser until its video is in the Library (`src/filmjob.mjs`), and only one is kept at a time. A start that may have gone through is never sent again by itself. A depth-guided start is written down with its request id before it is posted; if no answer arrives, "Check again" posts the same request id, which the router answers without sending a second time (if it never got the first post, that one video starts then, while the ten-minute token holds).
- Depth guidance on the person's own Modal account is not offered: it needs new work there (the old switched-off list entry was removed on 29 Dec 2026).
- The Alibaba routes record the one shot being sent, not the whole shoot.
- The words sent are the person's sentence first, then who is in frame (name, role, look) and any written action or line, within the engine's character limit (`castPromptFor` in `src/actions.mjs`).
- Nothing was run against a real engine: every test uses fakes. Timings and cost are estimates.
