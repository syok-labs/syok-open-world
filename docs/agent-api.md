# Outside-agent control (Phase 8)

An optional, documented way for another page or program (an "agent") to drive this editor: read a summary of the world, list the operations, check and apply operations, undo, redo and export. It is **off by default**, it is **off again every time the page opens**, and it cannot be turned on without the owner's say-so in **Settings > Advanced**.

Code: `src/agentapi.mjs` (pure logic, unit tested in `test/agentapi.test.mjs`) and `site/editor/agent-panel.js` (the switch and the two doors). End-to-end test: `test/e2e/agent.mjs`.

## What it can and cannot do

It can: read a short summary of the world (counts and names, no item bodies), list the allowed operations and their shapes, check operations without applying them, apply them, undo, redo, and export (`glb`, `level`, `world`).

It cannot, by construction:

- **Reach any key, token, sign-in, saved endpoint or the Syok connection.** The interface is handed the editor app only, never the page bridge or the Advanced endpoint list. Nothing it returns holds them (the unit test greps every answer).
- **Call the network.** The module has no network, DOM or storage code; the test suite checks the source for that.
- **Do more than the editor does.** `apply` goes through the same `store.apply` as the buttons and the typed-words feature, so every operation passes the same validation, a batch with one bad operation changes nothing, and the whole call is one undo step. Internal operations (`load_map`, `set_sound`, `set_bible`, `furnish_room`, `set_material`) are refused exactly as they are for typed words. The one exception is `act_person` (below), which `listOps` names.
- **Download the 32 MB head model.** An export writes people with faces as plain boxes unless the model is already loaded.

## Movements: `act_person`

`{ "op": "act_person", "id": "person-1", "acts": [{ "do": "walk", "at": 0 }, { "do": "sit down", "at": 6.5 }, { "do": "sit", "at": 7.8 }] }` gives a cast person ready movements at chosen seconds. It replaces their whole list; `"acts": []` takes it away.

- `do`: a movement id or plain name (`sit down`, `talk`, `pick up`, `dance` ...), or `my:KEY` for a movement kept in the world's `moves`. The ids are in `CATALOG` of `src/movements.mjs` and in the tool book entry `person-act`.
- `at`: seconds, 0 or more, at most 2 decimals, each different. At any time the person does the last movement that has started. Looping ones repeat; the others hold their last pose.
- `speed` (optional): 0.25 to 4.
- `on` (optional, only with `sit down`, `sit`, `sit and talk`): the id of the thing to sit on: a bench, chair, sofa, stool, bed, toilet, row of seats, picnic table, bus or tram stop, or an imported model named as a seat. They turn round in front of it and sit at its height.
- `spot` (optional, with `on`): which place on it, a whole number from 0 (a long bench has several).
- `on` does not make them walk: they are moved to the seat over 1.1 seconds, so from further off give them a walk there first. If the thing is deleted they sit where they stand; if it is moved they follow it.
- At most 20 per person. One call is one undo step.

It is not part of the typed-words operations (that prompt is at its size limit); in the page, "sits on the bench" in a person's card, or a director sentence such as "Mei walks to the bench and sits down", walks them to a free seat.

## Turning it on (the owner)

1. Open **Settings > Advanced**, find **Outside-agent control (off)**.
2. Add the origin of the page or program that will talk to this page, for example the https origin of your agent's page (scheme, host and port only, no path, no wildcard). `http` is accepted only for `localhost`, `127.0.0.1` and `[::1]`. Up to 8 origins.
3. Tick **Allow outside agents to control this page (this visit only)**.
4. Read the list under **What Apply will change**, tick the risk box, press **Apply**. Apply stays disabled until the box is ticked, and any change after the tick un-ticks it.

The origin list is saved on this device only (key `syok_open_world_agent`). **The on switch is never saved**: reload the page and it is off again. To turn it off sooner, untick, tick the risk box and Apply.

A script that already runs inside this page can use `window.SyokOpenWorldAgent` once it is on, without any origin listed (a script on the page already has the page's powers). The origin list guards the postMessage door.

## Door 1: the page object

While on, `window.SyokOpenWorldAgent` exists (frozen, not enumerable). While off it does not exist at all.

```js
const agent = window.SyokOpenWorldAgent;
agent.call('summary');                                   // { ok: true, summary: {...}, canUndo, canRedo }
agent.call('listOps');                                   // { ok: true, ops: [{ name, shape }, ...] }
agent.call('check', { ops });                            // { ok: true } or { ok: false, error, problems }
agent.call('apply', { ops });                            // { ok: true, canUndo, canRedo } or { ok: false, code, error }
agent.call('undo'); agent.call('redo');
agent.call('export', { format: 'glb' });                 // { ok: true, filename, bytes: Uint8Array }  (or text for 'level' and 'world')
agent.describe();
```

`describe()` also answers `tools`: the page's tool book, read only, one `{ name, tip, asks, effect }` per tool (its name, the sentence shown on hover, plain phrases a person might say, and whether it `reads`, `changes` or `removes`). Nothing else from the tool book is given out, and no method opens or runs a tool. See [tool-book.md](tool-book.md).

`apply`, `undo` and `redo` also answer with `changed` and `line`, worked out from the world before and after ("Developer: Added 1 tree." or "Developer: Nothing changed."), and the change is written in the logbook under Settings. `apply` and `check` answer with `warnings`, one for each field the validator does not know (that field is ignored). A refusal has a `type`: `unknown_op`, `unknown_field`, `bad_value`, `missing_field`, `not_found` or `too_many`.

Every answer is plain data: `{ ok: true, ... }` or `{ ok: false, code, error }` with `code` one of `bad_request`, `refused`, `unknown_method`, `nothing_to_do`, `export_failed`, `failed`. Nothing throws.

## Door 2: postMessage

Send a request to this page's window (for example `iframe.contentWindow` or the window you opened):

```js
page.postMessage({ syokAgent: 1, id: 'req-1', method: 'apply', params: { ops: [...] } }, pageOrigin);
```

The reply is posted back to the sender, to exactly the origin the request came from (never `*`):

```js
{ syokAgent: 1, id: 'req-1', ok: true, ... }      // or { ..., ok: false, code, error }
```

The rules, all in `handleMessage` of `src/agentapi.mjs`:

- The interface must be on. If it is off, nothing is answered.
- `event.origin` must be **exactly** one of the listed origins. The opaque origin `"null"`, a different port, scheme or sub-domain, or a different letter case never matches. Messages from any other origin are ignored without a reply.
- `data` must be an object with `syokAgent: 1` and a string `method`, and must not have an `ok` field (that is a reply, and replies are never answered, so two pages cannot loop); anything else is ignored. A request from a listed origin that is malformed (no `id`, id over 64 characters, params over 200000 characters, unknown method) gets an error reply and nothing runs.
- At most 50 operations per call.

Methods: `describe`, `summary`, `listOps`, `check`, `apply`, `undo`, `redo`, `export`.

## Limits and honest notes

- Anyone you list can change or export your world while it is on, and changes can use your work or credits. That is why the risk box is there.
- The origin check trusts the browser's `event.origin`. It does not tell you the listed site is itself safe.
- `export` of `world` returns the whole world as JSON text.
- Not verified: behaviour inside a cross-origin iframe on a real second host (the end-to-end test uses this page's own origin and a sandboxed frame, whose origin is `"null"`).
