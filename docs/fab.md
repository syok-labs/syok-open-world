# Free Megascans scans from Fab

A tab, "Fab", in the Free assets shelf: how to get a free [Quixel Megascans](https://www.fab.com) scan and bring it into a world. It is always there.

**This page never asks Fab for anything.** Fab has no public API and no sign-in for other apps. The tab holds a words box, an ordinary link that opens a Fab search in a new tab, four short steps, and a button that opens the downloaded file with the normal file picker (a file can also be dropped on the panel). No Fab, Epic or Quixel logo, picture or styling is used; the names appear as text only.

## Checked on fab.com when this was built (2026-12-29)
- This search address works: `https://www.fab.com/search?q=WORDS&seller=Quixel%20Megascans&is_free=1&listing_types=3d-model`.
- A listing's Download offers, under "Converted files", a ready `.glb` in several sizes (`..._raw.glb` 156 MB, `..._high.glb` 36 MB, `..._mid.glb` smaller), plus `..._gltf_high.zip` and `.usdz`; and FBX as `..._raw.zip` 365 MB, `_high.zip` 88 MB, `_mid.zip` 24 MB, `_low.zip` 7 MB.
- A free Epic account is needed to download.

## The terms, as we read them
This is our reading of the Fab EULA (Standard License), **not legal advice**.
- Pictures and films made with the content may be shared freely (section 4). Credit is not required.
- The 3D content itself may not be passed on by itself, nor made available in world or level editing tools that allow export (6a, General Restrictions iii), except to collaborators working on the same project (5a). A finished project may include it only if the people who get it cannot take it out.

## The guard: `src/leaving.mjs`
Every way a model **file** leaves this browser asks this one place. A way it does not know is refused.

| Way out | Fab model |
|---|---|
| Download world file (also from Share and Versions), GLB, far copies, Godot, the Library's Download | Stays in (it goes to the person's own computer), with: "Fab lets you share films and pictures freely, but not the 3D file itself." |
| "Save a copy to my storage", and the copy made with Save world | Stays in. |
| "Make a link that carries everything" | Left out, unless "These people work on this project with me" is ticked. The tick is asked again for each link. |
| Build with friends, live | Not sent, unless the same tick is set. The tick ends with the session; taking it back stops files still waiting to be sent. |
| Short share link | Never carries model files. Its notice names the Fab models. |
| Room chat, phone camera, level file, outside agents' export | Carry no model file (agents get plain boxes). |

A left-out model shows as a plain box with a sentence telling the other person to get it from Fab themselves.

**How a model is known to be from Fab.** The world keeps `origin: { from: 'fab', name }` on the item, and the same mark is written inside the model file (`asset.extras.syokFab`), so a file taken from the Library, or a downloaded scene, is still known when it is brought in again. The mark travels with the item to whoever receives the world.

**What the guard cannot know.** A file is marked when it is opened in the Fab tab, already carries the mark, or has the kind of name Fab gives its downloads (words, the scan's code, the size: `looksLikeFab`), also when it is dropped on the 3D view. A Fab file that was renamed and brought in outside the Fab tab is treated as the person's own. Anybody can also edit a file outside this page. The guard is there to stop mistakes, not somebody who sets out to get round it.

A copy kept in the person's own storage is served by their own Worker at an address that needs no sign-in (`src/cloudworlds.mjs`). The page shows that address only for links, which leave Fab models out; do not hand a saved copy's address to anybody.

## Files that could not be opened before (any model, not only Fab)
- **A `.zip`** holding one `.glb`, one `.gltf` with its `.bin` and pictures, or one `.fbx` / `.obj` with its pictures (`src/modelzip.mjs`). At most 1,000 entries and 800 MB; only the needed files are unpacked, each stopped at the size it said; a path that leads outside, a password or ZIP64 sizes are refused. More than one model: the person is told. EXR, TIFF and other unreadable pictures are left out with a sentence.
- **A `.glb` or `.gltf` over 50 MB** (`src/modelshrink.mjs`, `site/editor/model-shrink.js`): its pictures are made at most 2048, then 1024, pixels wide until it fits in 50 MB. Never made bigger. Normal and roughness pictures are read without colour changes, and normals are straightened again. The shape is not touched.
- How large a file is opened depends on `navigator.deviceMemory`: 100 MB at 2 GB or less, 200 MB at 4 GB or when the browser does not say, 300 MB at 8 GB.
- Over 1,000,000 triangles is refused as before; choose the mid or low version.

Names lose Fab's `_raw`, `_high`, `_mid` or `_low` ending. A zip opened in the Fab tab gives the model the zip's name.

## Not verified
- What is inside Fab's zips, and whether its real `.glb` files are compressed (a compressed one is refused with a sentence).
- The real file names Fab gives.
- That the search address keeps working: it is Fab's, not ours.
- A real Fab file on a real phone or low-memory computer.

## Tests
`test/fab.test.mjs` and `test/e2e/fab.mjs` use files made in code and never reach fab.com.
