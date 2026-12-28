# Free assets from Poly Haven

Sky photos, materials and 3D things from [polyhaven.com](https://polyhaven.com). All are CC0. The service needs no key.

| Part | Where | What it does now |
|---|---|---|
| The service | `src/polyhaven.mjs`, made once for the page in `site/editor/assets-service.js` | Asks Poly Haven, checks and keeps what arrives. |
| The "Free assets" shelf | `site/editor/assets-panel.js` | Lists and searches sky photos, materials and things. What a pick does is registered in `site/editor/assets-actions.js`. |
| Materials | `site/editor/assets-material.js` | Puts a material on the ground, roads, walls, roofs or the chosen thing, and fetches it again for a saved world. |
| Things | `site/editor/assets-things.js` | Places a thing from the shelf or from a sentence, and downloads it again for a world opened where its file is not kept. |
| Sky photos | `site/editor/sky-photo.js` | Sets a sky photo as the backdrop, the light and the reflections (set or cleared with `set_sky`), and can stand things on the ground in the photo. |

## The connection switch
"Turn off the connection" in Settings > Advanced stops free assets too. While it is off, no method of the page's service (`assetsService()`) reaches Poly Haven or reads a kept list: each answers `{ ok: false, message, code: 'connections_off' }` with `ASSETS_OFF_MESSAGE` (`assetsBlocked` in `src/advsettings.mjs`), and the request function refuses as well. The shelf shows that line and no pictures, and clears them at once when the switch is applied (the `syok:connections` event); Try again works once it is back on. A thing whose file is already kept in the browser still opens; one that has to be downloaded again shows as a box with the reason. A surface of a saved world with a material shows its plain colour, with the reason.

Anything new that asks Poly Haven must go through `assetsService()`, and anything that shows `entry.thumb` must take its entries from it, so the switch holds.

## Rules for every screen that uses it
- **Credit.** Anything that shows Poly Haven content shows the words `Free assets from Poly Haven` (`CREDIT`), without suggesting Poly Haven endorses us. Do not use their logo.
- **Pictures.** Thumbnails, logos and example renders are not CC0. Show a thumbnail straight from `entry.thumb`; never copy one into this repository.
- **Code.** Copy no code from Poly Haven's repositories (AGPL/GPL).
- **Load a model through the include map.** A `.gltf` names its parts by relative paths that do not exist next to it. The real address of each part is in the file list's `include` map. Use `thing()`, never a loader pointed at the `.gltf` address.
- **Sizes** are chosen for the person: materials and things `2k` (`1k` on a device with 4 GB of memory or less, for a thing too large at `2k`, and once a world holds 12 different sharp things); skies `2k`, or `4k` when Picture quality is High. Pass `onStart` and show the size first when it is over 10 MB.

## `src/polyhaven.mjs`
Pure: no page, storage or network of its own.

| Name | What it is |
|---|---|
| `HOSTS` | The three host names: `api`, `files`, `pictures`. |
| `CONNECT_HOSTS` | The two the page reads bytes from; on the `connect-src` list in `site/index.html`. |
| `CREDIT` | The credit sentence. |
| `TYPES` | Our kinds `sky`, `material`, `thing` to the service's `hdris`, `textures`, `models`. Functions taking a type accept either. |
| `LIST_AGE_MS` | How long a kept list is used without asking again (12 hours). |
| `allowedUrl(url)` | True only for an https address on one of `HOSTS`. |
| `listUrl(type)` | Address of a whole list. |
| `filesUrl(id)` | Address of one asset's file list. |
| `searchUrl(words, type, limit)` | Address of a search (limit 1 to 100, default 50). |
| `thumbUrl(id)` | Address of a small picture. |
| `shapeCatalogue(type, json)` | The service's list as entries sorted by name: `{ id, name, kind, group, tags, sizeMm?, triangles?, thumb }`. `sizeMm` is for materials and things. |
| `fitsImport(entry)` | False when a thing is over the import limits in `src/glbimport.mjs`. |
| `pickSkyFile(files, size)` | `{ ok, size, url, md5, totalBytes }` of the `.hdr`. |
| `pickMaterialFiles(files, size)` | `{ ok, size, colour, normal, arm, totalBytes }`, jpg, each `{ url, md5, size }`; `normal` and `arm` may be null. |
| `pickThingFiles(files, size)` | `{ ok, size, gltf, parts: [{ path, url, md5, size }], totalBytes }`. |
| `md5(bytes)` | MD5 as hex (the browser has none). |
| `checkMd5(bytes, hex)` | True when they match. |
| `packGlb(gltfJson, parts)` | One self-contained `.glb` from the description and a `Map` of path to bytes. Same input, same bytes. Throws a plain message. |
| `createPolyhaven({ fetch, keepGet, keepPut, now })` | The service, below. |
| `ASSET_ID`, `FROM`, `isAssetId`, `textureRef`, `textureId`, `checkSkyPicture`, `checkOrigin`, `SKY_SIZES` | Passed on from `src/polyhaven-refs.mjs`. |

The `pick` functions use the asked size, else the nearest smaller one, else the nearest larger. Their `size` is the one really picked.

### The service
```js
import { createPolyhaven } from './src/polyhaven.mjs';
import { getAsset, putAsset } from './clipstore.js';
const assets = createPolyhaven({ fetch: (url, init) => window.fetch(url, init), keepGet: getAsset, keepPut: putAsset });
```
Every method answers `{ ok: true, ... }` or `{ ok: false, message }` with a message in plain words. None of them throws.

| Method | Answer when ok |
|---|---|
| `catalogue(type)` | `{ entries }` |
| `search(words, type, limit?)` | `{ entries }` in the service's order; no words gives the whole list. The service allows 150 searches a minute, so wait for a pause in typing. |
| `sky(id, size = '2k', { onStart }?)` | `{ id, size, bytes, totalBytes }`: the `.hdr` file. |
| `material(id, size = '2k', { onStart }?)` | `{ id, size, colour, normal, arm, mimeType, totalBytes }`: jpg bytes; `normal` and `arm` may be null. |
| `thing(id, size = '2k', { onStart }?)` | `{ glb, name, triangles, totalBytes, origin }`: ready for the model import, `origin` for the saved item. |

`onStart(bytes)` is called once before a download, with the number of bytes still to fetch; it is not called when everything is kept. `totalBytes` is the size of the whole asset.

Every file is checked against the service's MD5 and kept under `ph-<md5>`. Lists are kept under `ph-list-<type>` and `ph-files-<id>` for 12 hours, and an older one is still used when the service cannot be reached, so a world reopens without downloading again.

**Use `getAsset` / `putAsset` (`site/editor/clipstore.js`, the browser's database).** `app.keepGet` / `app.keepPut` hold text only, in a small space: bytes must not go there.

## Saved fields
Names are checked by `src/polyhaven-refs.mjs`; a world holds only the name, never the bytes. Sharing, saving and loading keep all three.

| Field | Value |
|---|---|
| `world.sky.picture` | `{ from: 'polyhaven', id, size: '1k'\|'2k'\|'4k', turn?, ground? }`, `turn` in degrees from -180 to 180, `ground: true` = things stand on the photo's own ground. `set_sky` keeps it. |
| `texture` on a `ground` or `build` item | `'ph:<id>'`: the whole surface, or the walls of a building. Item kinds with a closed list of fields (dig blocks, captured places) refuse it. |
| `roofTexture` on the same items | `'ph:<id>'`: the roof of a building. |
| `origin` on an imported-model item | `{ from: 'polyhaven', id, size }`. `place_model` takes it (`origin: null` removes it); a different file without its own drops it. |

A world naming an asset that cannot be fetched must still open and draw with today's look (plain sky, plain colour), with one plain status line.

## Materials on surfaces
- Operation (internal): `{ op: 'set_texture', layer, id, texture: 'ph:<id>' | null, part?: 'roof' }`; one list of them is one Undo step. `set_material` takes a free material off again.
- What goes where (the chosen thing, or ground, roads, walls, roofs): `src/assettargets.mjs`. Which parts of a thing take it: `chooseParts` in `src/assetsurfaces.mjs`.
- Drawing (`src/assetsurfaces.mjs`): an addition to the material already made. The plain colour shows until the pictures arrive; then only values change, so nothing is rebuilt. Laid out in metres from world position at the list's `sizeMm`. One set of pictures for each material, let go when no drawing uses it. The `plain` Look keeps plain colours.
- Page: `site/editor/assets-material.js` hands the drawing its pictures and registers the `material` action.

## Tests
`test/polyhaven.test.mjs` and `test/assets-service.test.mjs` never touch the network. The first hands `createPolyhaven` a stand-in that answers with the trimmed recorded answers in `test/fixtures/polyhaven/`, and makes every picture, sky and model file as a few bytes in code (putting their MD5 into the list). Browser tests must do the same with a routed stand-in for all three hosts, as `test/e2e/mapload.mjs` does for the map hosts.
