# LTX send: why it is not built, the two real options, and the one to take

Written 24 Dec 2026. **Design only.** No code for sending was written, nothing was run, no key or account was used, and nothing was sent to any LTX endpoint. This is the follow-up to `docs/film-successor.md`, section 7c ("Sending: not built").

Everything marked READ was read in the named file on 24 Dec 2026. Everything marked TESTED was run on the build machine (headless Chrome on a local server, no outside traffic). Anything else is my reasoning and says so.

## 1. Why LTX cannot be sent today

The Film panel's "Send to engine" is built for the Alibaba route only. LTX stops at "show the request, send nothing". Three separate reasons, in the order they bite:

1. **The page may not talk to the owner's Modal address.** READ `site/index.html`: the page's one content rule is `connect-src 'self'` plus the Syok router, `https://*.workers.dev` and three map hosts (and, since 26 Dec 2026, two Poly Haven hosts). There is no Modal address in it, and a test (`test/site.test.mjs`) pins that exact list.
2. **A page cannot add to its own rule afterwards.** TESTED: a page with `connect-src 'self'` that appended a second `<meta http-equiv="Content-Security-Policy">` allowing another local address was still blocked for that address (`blocked: Failed to fetch`, before and after). A later policy can only narrow, never widen. So "widen it per user at run time" is not possible with a `<meta>` rule; it would need a different rule for every visitor served from the server.
3. **The example endpoint cannot be reached through any relay as it stands.** READ `deploy/modal-ltx/app.py`: `generate` is one blocking POST that runs the whole clip and answers with the mp4 bytes. READ (Modal docs, `modal.com/docs/guide/webhook-timeouts`, through a page reader): one web request is capped at 150 seconds, after which Modal answers a 303 redirect; the page's own advice for long jobs is to start the work (`spawn`) and poll by call id, with 202 until it is ready. READ `syok-ai-router/src/modalcommon.ts`: the router's `modalFetch` sets `redirect: "manual"` and a 45 second timeout, and `modalh3.ts` turns any 3xx into "Modal took too long to answer". A cold start loads about 66 GiB of weights (README of the example), so a first clip will exceed 150 seconds. The example would have to become start-then-poll first.

## 2. How the page talks to the owner's side today (READ)

- `site/bridge.js`: every call goes through `SyokOpenWorldBridge.api(path, init)`. Paths whose prefix is in `PERSONAL_ROUTE_PREFIXES` go to the owner's own Worker (`personalWorkerUrl`, an address of exactly the shape `https://<a>.<b>.workers.dev`), others to the shared router. The prefixes include `/v1/effects`, `/v1/cloud`, `/v1/qwen`, `/v1/store`, `/v1/jobs`. The session header is added by the bridge; the page never holds a key.
- `src/filmsend-alibaba.mjs` is the only file that knows the Alibaba paths (`POST /v1/qwen/repaint`, `GET /v1/qwen/video/:id`, `POST /v1/qwen/stage`). `site/editor/film-panel.js` sends them only through the bridge, and `test/site.test.mjs` forbids a router path in the panel.
- Router, private repository `hosehmanagement/syok-ai-router` (READ, read-only): `src/modalcommon.ts` defines the pattern for "an app in the owner's own Modal account": the credential is one encrypted string `<origin>|wk-….ws-…` (origin must be `https://*.modal.run`), kept in an effect slot and used only server-side; `modalFetch` adds the `Modal-Key` and `Modal-Secret` headers. `src/modalh3.ts` is a worked example of the whole shape: routes under `/v1/effects/modal/h3/` (`health`, `setup`, a start call that returns a job id, `status/{job}`, a `save/{job}` step that copies the finished clip into the owner's own R2 for 3 days, `DELETE job/{job}`). `src/effects.ts` lists the slots in `EFFECT_PROVIDERS` (`modalh3` among them).

## 3. The two real options

### Option A: relay through the owner's own Worker (recommended)

The page calls the owner's Worker with the bridge as it does today. The Worker calls the owner's Modal app with the proxy token it already holds server-side. Nothing in the page's content rule changes.

What it needs:

1. **A router change: a separate pull request in the private router repository.** Not this repository. Nothing for it exists yet; the contract below is a proposal, not something that was read.
2. **A change to the Modal example** (`deploy/modal-ltx/app.py`, this repository): start-then-poll instead of one blocking call.
3. **A credential slot** for the LTX endpoint and proxy token, set where the owner already sets such keys (their Syok account). The Open World page must never ask for it.
4. **A small client** in this repository (section 5).

Proposed router contract (all under `/v1/effects/modal/ltx/`, which the bridge already sends to the owner's Worker, so `bridge.js` and the page's content rule stay unchanged):

| Call | Body or answer | Notes |
|---|---|---|
| `GET health` | `{ ok: true, app: "syok-ltx-example", version: n }` | Free check used when the owner saves the connection, as `modalH3Verify` does. Runs no GPU. |
| `POST generate` | Request: exactly what `buildLtxJob` makes: `{ pipeline: "distilled", prompt, width, height, num_frames, frame_rate: 24, seed }`. Answer: `{ jobId }` | The router checks the body again with the same limits as `src/ltx.mjs` (multiple of 64, 8k+1 frames, 121 frames at most, 200 words), refuses anything else with 400 and **starts no GPU work**, then forwards to Modal's start endpoint. Never retried (a retry would bill twice). |
| `GET status/{job}` | `{ state: "working" \| "done" \| "failed", videoUrl: null, error: null }` | Same spelling the existing `parsePoll` already reads (`working`, `done`, `failed`). |
| `POST save/{job}` | `{ state: "done", videoUrl: "https://…mp4" }` | Copies the finished mp4 from Modal into the owner's own R2 for 3 days (the `makePutFile` step used for H3), because Modal's result is not a public link. |
| `DELETE job/{job}` | `{ ok: true }` | Frees the result on Modal. |

Guards the router should own (they cannot live in the page, because the page can be bypassed):

- One running LTX job per owner at a time, and a per-day count, because the owner pays Modal per GPU second and the cost per clip is **unmeasured** (`ltxEstimate` returns "unknown").
- The request body size limit (tiny: seven fields) and the 3-day expiry.
- The country check is **not** needed for LTX (only H3 has a territory rule). The weights licence (US$10M revenue test, `docs/film-successor.md` section 7a) is the owner's to confirm; the router cannot.

Proposed change to the Modal example (separate small change, untested like the rest of it): `generate` becomes `.spawn()` and returns a call id; a second endpoint `status` reads `modal.FunctionCall.from_id(id).get(timeout=0)` and answers 202 while running; a third returns the mp4 bytes for the router's `save` step. All three keep `requires_proxy_auth=True`.

Trade-offs of A:
- Good: no new place the page can send data to; the proxy token never reaches the browser; the same pattern as H3 that is already in the router; the router can refuse before any GPU second is spent.
- Bad: needs a router pull request and a Modal example change, both separate tracks; more moving parts (a job id, a save step); the Film gate must learn "cost unknown" (section 5).

### Option B: widen the page's content rule

Allow the page itself to call the owner's Modal address.

- **Per user is not possible.** The rule is one static `<meta>` (TESTED, section 1, item 2). Per-user would mean serving a different page head to each visitor from a server that knows their address, which this static site is not. What is possible is a **wildcard**: add `https://*.modal.run` to `connect-src`, for everyone, whether or not they use LTX.
- **The page would have to hold the Modal proxy token** (`Modal-Key`, `Modal-Secret`), because the example endpoint refuses calls without it and the call would come from the browser. That breaks the project rule that no key is ever typed into or stored by this page, and a token in browser storage is readable by any script on the page.
- **Cross-origin rules.** The browser would send a preflight for the custom headers; the Modal app would have to answer with the right CORS headers (not in the example; not checked).
- **Security trade-off in plain words.** The page already allows `https://*.workers.dev` (anyone can host a Worker there), so a wildcard for `*.modal.run` is the same class of opening: a script injected into the page could send data to any attacker-owned Modal app. It would not be a brand new kind of hole, but it would be a second wide one, in a page that is otherwise tied to a short list, and it would sit beside a stored token.
- Good: no router change. Bad: all of the above, plus the 150 second limit still applies (section 1, item 3) so the Modal example must change anyway.

## 4. Recommendation: take A

Take **A**, in this order of work:

1. Router pull request: `modalltx` slot, `health`, `generate`, `status`, `save`, `delete`, with tests that use a fake Modal (no GPU). Reviewed in the router repository.
2. Modal example: start-then-poll. Still labelled untested until the owner runs it once on their own account.
3. Then the client in this repository (section 5). Until 1 and 2 exist, a client would be built against a contract that nobody can run.

Do not take B: it puts a secret in the page and widens the one thing the page's safety story rests on, to avoid a router change that is small next to what B itself still needs.

## 5. The client half: not built, and why

The rule for this task was: build the client only if option A's client needs nothing new beyond the existing Film Send plumbing. It does need something new, so this is **docs only**:

1. **The plumbing is Alibaba-shaped.** `sendProblems` insists on the Alibaba engine, a chosen clip file and an `.mp4` or `oss://` clip link; `buildSendRequest` insists on `pkg.engine === SEND_ENGINE`; `film-panel.js` shows the whole send box only for that engine. The LTX request is text only (no clip, no link, no file), so most of those checks do not apply and the rest need a second branch.
2. **The estimate is "unknown".** `sendEstimate` and `confirmSummary` print `US$x to US$y`. For LTX `lowUsd` is `null` (`ltxEstimate`), and that formatting would fail. The confirm step needs a way to say "cost unknown, billed by your Modal account" and a hard stop that does not depend on a number (the per-session send cap of 2 is not enough on its own for a path whose price is unmeasured).
3. **The result is not an Alibaba link.** It is a link into the owner's R2 after the `save` step; `applyPoll` checks the finished link with `checkLink`, and the saved name and link shape would have to be confirmed against the router once it exists.
4. **There is no real contract to code against yet.** The routes in section 3 are my proposal. Writing an adapter for them now would repeat what `docs/film-successor.md` warned about for the Alibaba draft contract: guessing.

What the client will look like when the time comes: one adapter file beside `src/filmsend-alibaba.mjs` (path, body, parse; the only file that names a router path), reuse of `createGate`, `createTask`, `applyPoll`, `cancelTask`, `taskLine`, `STOP_WARNING` unchanged, and a new "cost unknown" confirm line. It would be switched on by the same `ltxOn` flag plus an endpoint named `LTX`, and would stay off otherwise.

## 6. What was not verified

- Nothing in sections 3 and 5 was run or tested against a router or Modal. The proposed contract is a design.
- The router files were read in part only (`modalcommon.ts`, `modalh3.ts`, `qwen.ts`, `effects.ts` head); the router's own routing table and its test suite were not read or run.
- The Modal 150 second rule was read through a page reader, not tried.
- That a meta rule cannot be widened was tried in Chrome only (headless); the standard says the same for every browser, which I did not test.
- Whether the example's `fastapi_endpoint` and proxy-auth lines run at all (they never have).
- How many GPU seconds one LTX clip takes, so what one send costs the owner.
