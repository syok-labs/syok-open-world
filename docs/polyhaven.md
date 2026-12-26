# Free assets from Poly Haven

Sky photos, materials and 3D things from [polyhaven.com](https://polyhaven.com). All are CC0. The service needs no key.

This started as the foundation: the service code, and the fields a saved world may carry. The shelf, things, materials and sky photos (`site/editor/sky-photo.js`, set or cleared with `set_sky`) are built on it.

## Rules for every screen that uses it
- **Credit.** Anything that shows Poly Haven content shows the words `Free assets from Poly Haven` (`CREDIT`), without suggesting Poly Haven endorses us. Do not use their logo.
- **Pictures.** Thumbnails, logos and example renders are not CC0. Show a thumbnail straight from `entry.thumb`; never copy one into this repository.
- **Code.** Copy no code from Poly Haven's repositories (AGPL/GPL).
- **Load a model through the include map.** A `.gltf` names its parts by relative paths that do not exist next to it. The real address of each part is in the file list's `include` map. Use `thing()`, never a loader pointed at the `.gltf` address.
- **Sizes** are chosen for the person: materials and things `1k`; skies `2k`, or `4k` when Picture quality is High. Pass `onStart` and show the size first when it is over 10 MB.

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
| `material(id, size = '1k', { onStart }?)` | `{ id, size, colour, normal, arm, mimeType, totalBytes }`: jpg bytes; `normal` and `arm` may be null. |
| `thing(id, size = '1k', { onStart }?)` | `{ glb, name, triangles, totalBytes, origin }`: ready for the model import, `origin` for the saved item. |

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

## Still to do by the screens
- A link's notice for imported models (`src/share.mjs`) still says the file must be picked again; a model with `origin` can be downloaded instead.
- The privacy list in `src/frontdoor.mjs` must say that opening the shelf asks Poly Haven.
- The page file that hands in `window.fetch` becomes a new network caller: `test/site.test.mjs` lists those, so add it there with its own checks.

## Materials on surfaces
- Operation (internal): `{ op: 'set_texture', layer, id, texture: 'ph:<id>' | null, part?: 'roof' }`; one list of them is one Undo step. `set_material` takes a free material off again.
- What goes where (the chosen thing, or ground, roads, walls, roofs): `src/assettargets.mjs`. Which parts of a thing take it: `chooseParts` in `src/assetsurfaces.mjs`.
- Drawing (`src/assetsurfaces.mjs`): an addition to the material already made. The plain colour shows until the pictures arrive; then only values change, so nothing is rebuilt. Laid out in metres from world position at the list's `sizeMm`. One set of pictures for each material, let go when no drawing uses it. The `plain` Look keeps plain colours.
- Page: `site/editor/assets-material.js` hands the drawing its pictures and registers the `material` action.

## Tests
`test/polyhaven.test.mjs` never touches the network. It hands `createPolyhaven` a stand-in that answers with the trimmed recorded answers in `test/fixtures/polyhaven/`, and makes every picture, sky and model file as a few bytes in code (putting their MD5 into the list). Browser tests must do the same with a routed stand-in for all three hosts, as `test/e2e/mapload.mjs` does for the map hosts.
