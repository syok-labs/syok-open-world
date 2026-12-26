# Agent memory (Hindsight lead): contract only

Written 24 December 2026. **Status: a tested contract. Nothing is wired into the page, Hindsight is not run, and it is not a dependency.** The code is `src/agentmemory.mjs` (pure) and `test/agentmemory.test.mjs`. It is not in the build list (`ENTRY`), so it is not shipped to the page yet.

## What Hindsight is, and its licence (read at the primary source)
- Repository: `github.com/hindsightai/hindsight`. Its README calls it "an agent memory system built to create smarter agents that learn over time". The README links its badges and issues to `vectorize-io/hindsight`, so the project may also live under that name; I did not check whether one redirects to the other.
- Licence, exactly: the sidebar says "MIT license", the README says "MIT — see LICENSE", and the `LICENSE` file on `main` begins "MIT License" and "Copyright (c) 2025 Vectorize AI, Inc." followed by the standard MIT grant. MIT is on our approved list for code. Limit: the tool I used to open these pages returned stored copies dated 1 to 24 December 2026 and a summary of the `LICENSE` text (its first lines, not a line-by-line diff), and GitHub's own API was not reachable from this session for that repository.
- What a "bank" is, per the README: "an isolated memory store — one 'brain' for one user, agent, or project". Server: Docker image on port 8888 (API) and 9999 (UI), or `pip install hindsight-api`, or Helm; there is also a vendor-hosted Cloud, which this contract refuses on purpose.
- The server needs an LLM provider to extract facts (`HINDSIGHT_API_LLM_API_KEY` in the README's Docker example, or a local model such as Ollama). So running it can cost money or send the remembered text to that provider. This is the owner's choice and cost, never ours.

## What would be remembered (and what never)
Only the owner's own word commands: the sentence typed or said (at most 300 characters), whether it was **accepted** (it worked and was kept) or **rejected** (it did not work, or the owner pressed Undo right after), how many changes it made, and a short plain reason when rejected.
Never: keys, tokens, passwords, uploaded or pasted files and their names, the world file, pictures. A sentence that looks like any of these is not remembered at all (best-effort filter, tested on 18 cases; it is a safety net, not a guarantee, which is why the owner can read exactly what would leave the browser with `preview` first).

## Three layers
1. **Local store (default, browser only).** `createLocalMemory(storage)`: OFF until the owner accepts a notice; while off it does not even write. Cap 200 records (oldest dropped), remove one, forget all, export as text. Records are re-checked every time they are read back.
2. **Connector to a server the owner runs.** `createHindsightConnector({ baseUrl, bank, send })`. The address must be `http://localhost` (this device) or the owner's own `https` host; the vendor's hosted service, logins in the address and paths are refused. The module never builds a network call: `send` is handed in. It never holds a key; if the owner's server needs one, the owner's own `send` adds it. Sending happens only when the owner presses Send (`syncPending`), never while recording.
3. **Recall.** Answers become short plain hints marked `untrusted`: shown to the owner, never run as instructions and never added to a prompt unseen.

Paths and fields used (from the API reference page, `hindsight.ai/oss/api-reference`, read as a stored copy on 24 December 2026): `POST /v1/default/banks/{bank}/memories` with `{ items: [{ content, context, document_id, timestamp }], async: true }`; `POST /v1/default/banks/{bank}/memories/recall` with `{ query, max_tokens }`; `DELETE /v1/default/banks/{bank}/memories`; `GET /health`. **UNVERIFIED: none of these was run against a server**; the retain page itself did not show the body, so field names come from the reference page only. Check them against the owner's own server (`/docs` on it, if it serves one) before anything is built on top.

## Trial steps for the owner (nothing here is needed to use the editor)
There is no Agent memory panel yet, so step 4 onward waits for a panel PR. Steps 1 to 3 need nothing from us.
1. Decide to try it. Local-only mode needs no server and no cost.
2. If you want a server: on your own machine follow the README's Docker command. Put your LLM provider key only in that command on your machine. Never in this repository, never in the page, never in chat. Prefer a local model if you want no provider to see the sentences. Cost and data flow are yours to judge.
3. Check `http://localhost:8888/health` answers.
4. (Later PR) The page's content rules (`connect-src` in `site/index.html`) allow only the Syok router, `*.workers.dev`, three map hosts and (since 26 Dec 2026) two Poly Haven hosts. `http://localhost:8888` is not allowed, and the Hindsight server's browser permission (CORS) setting is unknown. Both need an owner decision and a test.
5. (Later PR) Turn Agent memory on, accept the notice, give 20 word commands and Undo a few. Press Preview and read every line. Press Send. Recall for a similar sentence and judge by eye whether the hints help.
Stop rules: a key, token or file name shows up in the preview; the server asks for a card; the licence changes away from MIT; or the hints are noise after 20 commands.

## Not verified
Any path or field above against a running server; that a browser page can reach a localhost server (CSP and CORS); recall answer shape (the code accepts `results`, `memories` or `items` lists of text and ignores anything else); that the filter catches every secret; behaviour in other browsers or on a phone (no browser code exists yet).
