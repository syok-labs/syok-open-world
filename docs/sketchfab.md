# Free models from Sketchfab

A fourth tab, "Sketchfab", in the Free assets shelf: search models on [sketchfab.com](https://sketchfab.com) that can be downloaded and are shared under CC BY 4.0 or CC0, and place one in the world.

**It is switched off.** The one constant `CLIENT_ID` in `src/sketchfab.mjs` is empty, so there is no tab, no button and no line about Sketchfab on the page. The only things that still work are the ones the licence needs: a world that already names a Sketchfab model still shows and carries its credit.

## Switching it on
1. With a Sketchfab account, ask Sketchfab for an OAuth application of the **implicit** grant type (their developer pages or support). Give this redirect address, exactly: `https://syok-ai.com/syok-open-world/sketchfab-signin`
2. Put the client ID they give into `CLIENT_ID` in `src/sketchfab.mjs`, run `node scripts/build-site.mjs`, and commit both copies. A client ID is not a secret; a client secret is never needed and must never be in this repository.
3. Sign in once on the live site and add one model, to check the items under "Not verified".

## Parts
| Part | Where |
|---|---|
| Search, filtering, sign-in address and answer, download, error sentences, the credit inside the file | `src/sketchfab.mjs` (pure: no page, storage or network of its own) |
| Saved fields and credit lines | `src/sketchfab-refs.mjs` |
| The page's one service (storage helper, connection switch) | `site/editor/sketchfab-service.js` |
| The tab | `site/editor/sketchfab-panel.js` |
| Placing, and downloading again | `site/editor/sketchfab-things.js`, `site/editor/glbimport-panel.js` |
| Where Sketchfab sends the person back | `site/sketchfab-signin.html` and `.js` |

## What it does
- **Search** needs no sign-in. One licence is asked at a time (`license=by`, then `cc0`; a comma list answers nothing) and the two answers are taken in turn. Left out: age-restricted models, models tagged `noai` or `no-ai`, any other licence, models without a `.glb`, models with no author name. Models over 50 MB or 1,000,000 triangles are shown but cannot be picked. Only the first 24 of each licence are shown.
- **Sign-in** is OAuth implicit, in a small window. The answer comes back to the sign-in page, which wipes it from the address and hands it to the open tab over a `BroadcastChannel`. The state must match. A token lasts a month and cannot be renewed: after that the person signs in again.
- **The token** is kept in this browser through the page's storage helper (`syok-open-world:sketchfab-sign-in`) and sent only to `api.sketchfab.com`. It is never in a world file, link, message or logbook. Disconnect forgets it here; it does not cancel it at Sketchfab. Other pages on the same web origin could read this browser storage, as they can all of it.
- **Download** asks `api.sketchfab.com` for a short-lived address. The file is taken only from a host ending in `.sketchfab.com` or from `sketchfab-prod-media.s3.amazonaws.com`; any other host is refused and named.
- **The connection switch** (Settings > Advanced): while off, no request is made and the sign-in window is not opened.

## Credit
The world keeps `origin: { from: 'sketchfab', id, author, licence: 'by'|'cc0', name }` on the model. The line is `NAME by AUTHOR, CC BY 4.0, https://sketchfab.com/3d-models/ID`.

| Where the model goes | How the credit goes with it |
|---|---|
| The model's detail, and Check my world | Shown with a link. |
| GLB export, far copies, Godot export, level file | With the map credits: `asset.extras.credits`, `asset.copyright`, the manifest's `credits`. |
| World file (`.world.zip`, also Versions, Share, My Syok storage) | In the world text, inside the model file, and in `credits.txt`. |
| Share link | In the link's notice. |
| The model file itself (Library, live friends) | `asset.copyright` and `asset.extras.syokCredit`, so importing it again keeps the credit. |
| Recording (MP4) and PNG frames | `Credits.txt` beside the clips or inside the zip, and the status line. |
| View Maker picture | Drawn on the picture, as map credits are. |

**Not covered:** a film joined or exported in the Film Editor, a video made by a film engine, and screenshots. The person has to add the credit there themselves; the recording step tells them the line.

A model whose file is not in this browser is downloaded again when the person is connected; otherwise a plain box stands in its place with a sentence.

## Not verified
- No sign-in with a real account: the authorize page, what comes back, and whether the host serves `sketchfab-signin` without `.html`.
- The download answer and the file host. `sketchfab-prod-media.s3.amazonaws.com` is from memory, and whether that host lets a browser read the file (CORS) was not tried.
- That real `.glb` files from Sketchfab are not compressed (compressed ones are refused with a sentence).
- That `https://sketchfab.com/3d-models/ID` without the name part opens the model.

## Tests
`test/sketchfab.test.mjs` and `test/e2e/sketchfab.mjs` never touch Sketchfab; the browser test serves a copy of the module with a client ID filled in.
