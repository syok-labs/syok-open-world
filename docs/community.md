# Things from the Syok Community

"Add a wooden boat": the page finds an approved shared work in the Syok Community, places it, and keeps the maker's credit with it. No sign-in is needed. The server is built separately; this page only asks it.

## Parts
| Part | Where |
|---|---|
| The sentences | `src/community-words.mjs` |
| Asking, checking the file, counting a use, error sentences | `src/community.mjs` (pure: no page, storage or network of its own) |
| Saved fields | `src/community-refs.mjs` |
| Credit lines of Sketchfab and the Community, the one place | `src/model-credits.mjs`, `src/model-stamp.mjs` (inside the file) |
| The page: words, placing, downloading again | `site/editor/community-things.js`, `site/editor/glbimport-panel.js` |

The server is asked through `window.SyokOpenWorldBridge.apiRaw`, so the address and the sign-in are the bridge's. Under `/v1/community3d`: `GET /find?q=&kind=thing`, `GET /m/<id>`, `GET /m/<id>/file`, `POST /m/<id>/use`.

## What it does
- **Asked for by name** ("add a boat from the community", "add a shared boat", "find a wooden boat in the community"): only the community. No good match: it says so and names the closest one. Closed: "The Syok Community is not open yet."
- **Plain** ("add a wooden boat"): the community is asked first and only a `good` match is placed. Otherwise the sentence goes on as before (Poly Haven, then the words box). It waits at most 3 seconds for the search.
  - Never asked when the person said "real" or Poly Haven, or when the director or the tool picker takes the sentence.
  - With no describing word, never asked for a drawn kind (`src/kinds.mjs`) or for what `NOT_OURS` in `src/thingwords.mjs` lists: "add a boat", "add a sofa".
  - With a describing word (wooden, rusty, old ...; the drawn kinds cannot show it), drawn kinds no longer count: "add a wooden boat", "add a leather sofa". `NOT_OURS` still does (buildings, roads, water, people, animals, cameras ...), except boats and vehicles.
  - Never asked when the page's own readers of effects, weather, trees, water, digging or ground take the sentence ("add a campfire", "add a cave").
- After the server answers "not open", plain sentences do not ask again until the page is loaded again.
- **The file** is used only when it is at most 30 MB, its SHA-256 is the card's, and it is one self-contained GLB the page can draw. Otherwise a sentence says why and nothing is placed.
- **Placing**: in front of the camera, on the ground, one Undo step, with a logbook line. A longest side under 0.05 m or over 50 m is sized to 1 m and the sentence says so.
- **Downloading again** (a world opened where the file is not kept): the stamped file must have the same fingerprint as the world names, else a plain box and a sentence.
- **The connection switch** (Settings > Advanced): while off, nothing is asked.
- Words from the server are cleaned to one short line and shown as text only. Only cards with the licence "CC BY 4.0" are used; the card's own `credit` text is not used.

## Credit
The world keeps `origin: { from: 'syok', id, author, licence: 'by', name }`. The line is `NAME by AUTHOR, CC BY 4.0, https://syok-ai.com/3d/ID`.

| Where the model goes | How the credit goes with it |
|---|---|
| The model's detail, and Check my world | Shown; the detail has a link. |
| GLB export, far copies, Godot export, level file | With the map credits: `asset.extras.credits`, `asset.copyright`, the manifest's `credits`. |
| World file (`.world.zip`, also Versions, Share, My Syok storage) | In the world text, inside the model file, and in `credits.txt`. |
| Share link | In the link's notice. |
| The model file itself (Library, live friends) | `asset.copyright` and `asset.extras.syokCredit`. |
| Recording (MP4) and PNG frames | `Credits.txt` beside the clips or inside the zip, and the status line. |
| View Maker picture | Drawn on the picture, as map credits are. |

**Not covered:** a film joined or exported in the Film Editor, a video made by a film engine, and screenshots (the same as for Sketchfab).

## Not verified
- Nothing was tried against the real server: `test/community.test.mjs` and `test/e2e/community.mjs` use stand-ins that follow the agreed answers. Its CORS answer for a page's request is not tried.
- A person drawn as a community model is credited, but its file is not downloaded again (the same as for Sketchfab).
