# Phase 3: how the page loads real map data

Status: design and feasibility. Docs and pure code only (`src/mapplan.mjs`, `test/mapplan.test.mjs`). No site file is changed and the page still makes no network request.
Checked on 22 Dec 2026. "Verified" means I ran it or read it on that date; "unverified" means I could not, and it is listed again at the end.

Masterplan scope (verbatim): "Pick an area on a map, or jump to a city by name, and load buildings, roads and terrain from open map data as the ground layer, with every source's credit line saved in the world file." Proof: "A chosen real neighbourhood loads in metres with its credit line, and a scene built on it exports as GLB."

## Summary of recommendations

| Question | RECOMMENDED |
|---|---|
| (a) Terrain tiles | **Mapterhorn** (`tiles.mapterhorn.com`), with AWS Terrain Tiles kept in the code as a fallback provider. Both send `Access-Control-Allow-Origin: *` on GET (verified). |
| (b) Buildings and roads | **OpenFreeMap vector tiles at z14** (`tiles.openfreemap.org`), decoded in the browser. Not Overture (too heavy for a browser box query) and not Overpass (its owners discourage use from apps). |
| (c) Safe fetching | One small module, `site/editor/mapload.js`, that is the only file allowed to call `fetch`, fed only by plans from `src/mapplan.mjs`. A browser-enforced `connect-src` in the page as the backstop. Site test extended by additions only. |
| (d) Street search | **Decision 24 Dec 2026: no search service is used, none of the options is clearly allowed (section (d2)). Built instead: "Find a street in this area", which searches the names in the tiles already loaded (no new host).** Earlier note: do **not** wire Nominatim as the search box. Allowed: a "find this address" button that sends one request per click, behind the app's own cache and rate cap, or the user's own key. City jump needs no service. |
| (e) GeoNames | **Host `cities15000` (about 3.4 MB zipped) as a site file.** Fetching from geonames.org does not work from a browser: no CORS header (verified). |

---

## (a) Terrain tile source

### Exact addresses

| | Mapterhorn | AWS Terrain Tiles |
|---|---|---|
| Pattern | `https://tiles.mapterhorn.com/{z}/{x}/{y}.webp` | `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png` (also works as `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`) |
| Encoding | Terrarium; 512 px; lossless webp | Terrarium; 256 px; PNG |
| Zoom | z0 to z12 everywhere; higher only where local data exists | z0 to z15 |
| Key | none | none |

Sources: Mapterhorn "Data Access" page https://mapterhorn.com/data-access: "Mapterhorn Terrain distributes Terrarium-encoded terrain rgb tiles as lossless webp images with 512 pixel width." and "Mapterhorn Terrain tile zxy endpoint: https://tiles.mapterhorn.com/{z}/{x}/{y}.webp". TileJSON https://tiles.mapterhorn.com/tilejson.json says `"encoding":"terrarium","tileSize":512`. AWS: registry entry https://registry.opendata.aws/terrain-tiles/ ("A global dataset providing bare-earth terrain heights, tiled for easy usage and provided on S3"; bucket `arn:aws:s3:::elevation-tiles-prod`, us-east-1; EU copy `elevation-tiles-prod-eu`).

### CORS (verified with curl through the allowed proxy, 22 Dec 2026, `Origin: https://syok-ai.com`)

- Mapterhorn tile GET and TileJSON: `access-control-allow-origin: *`, `access-control-allow-methods: GET`.
- AWS GET on both host spellings: `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET`.
- Trap found: a HEAD request to `s3.amazonaws.com/elevation-tiles-prod/...` returned no CORS header. Only GET was checked as GET; browsers use GET for `fetch`, so this does not block, but do not test with HEAD.
- Not tested from a real browser (only curl). Marked unverified below.

### Two things found by checking that the plan must handle

1. **Mapterhorn answers 404 above the zoom of the local data.** For Kuala Lumpur (3.139 N, 101.687 E): `/12/3204/2012.webp` returns 200 (100,698 bytes); `/13/6409/4024.webp` and `/14/...` return `404` (a 17-byte `text/plain` body). Interlaken `/15/...` returns 200 (91,532 bytes). So the planner defaults to z12 for Mapterhorn and `coarserPlan()` exists for the 404 retry.
2. **Terrarium decoding works on both.** I decoded the KL z12 tile of each source with Pillow using `R*256 + G + B/256 - 32768` (the formula in `src/elevation.mjs`): Mapterhorn min 16.0, max 258.0, centre 48.0 m; AWS min 14.0, max 255.0, centre 44.0 m. Plausible for Kuala Lumpur, and the two agree to a few metres.

### What resolution to expect

Global Mapterhorn data is 30 m: the home page says "Global, 30 m". A 500 m box is about 17 heights across at 30 m. That is real data but coarse; buildings sit on a gently interpolated surface. Higher resolution exists only where the "Resolutions" list names the country (Switzerland, Germany, Denmark, much of Europe and Japan, partial USA). AWS tiles are older mixed data (the tile I fetched is dated 19 Nov 2017) and are not finer than 30 m in Kuala Lumpur either, even at z14.

### Sizes measured (one tile each)

Mapterhorn z12: 100,698 B. AWS at KL: 36,488 B at z13 and 97,341 B at z14. The caps in `mapplan.mjs` are 512 KiB per terrain tile (five times the largest measured).

### Licence, attribution and terms

- Mapterhorn FAQ https://mapterhorn.com/faq: "Can I use Mapterhorn tiles for commercial purposes? Our goal is that you can use Mapterhorn tiles for commercial and non-commercial purposes. We aim to only include source datasets that are licensed similar to CC-BY or are less restrictive, i.e., we aim to exclude sources that have non-commercial or share-alike clauses." Caching: "Yes, offline storage and caching is in accordance with the source data licenses to the best of our knowledge." Attribution: "Many sources require attribution. You can link to https://mapterhorn.com/attribution for a full list of used sources." and "Do I have to attribute Mapterhorn? No, but ... So please add an attribution to Mapterhorn, but you are not required to do it." Rate: "Currently it does not have rate-limiting. For bulk downloads we recommend using the PMTiles archives".
- The TileJSON attribution string is `<a href='https://mapterhorn.com/attribution'>© Mapterhorn</a>`.
- **Wording used in the code (`CREDIT_SOURCES.terrain_mapterhorn`):** "Terrain: © Mapterhorn (mapterhorn.com/attribution), built from the open elevation sources listed there."
- AWS attribution is per source, from https://github.com/tilezen/joerd/blob/master/docs/attribution.md: "SRTM data courtesy of the U.S. Geological Survey.", "GMTED2010 data courtesy of the U.S. Geological Survey", "3DEP data courtesy of the U.S. Geological Survey." and ETOPO1 "DOC/NOAA/NESDIS/NCEI > National Centers for Environmental Information, NESDIS, NOAA, U.S. Department of Commerce." The registry asks for the citation "Terrain Tiles was accessed on `DATE` from https://registry.opendata.aws/terrain-tiles." I found no stated rate limit or usage terms for the AWS bucket. **Wording in code:** `CREDIT_SOURCES.terrain_aws`.
- **Licence gate:** these are data sources, not code, so no entry in `policy/approved.json` is needed. They belong in the credits and in a data-sources list in the docs. Owner to decide whether `policy/components.json` should list data sources; the existing gate lists code and models only.

### RECOMMENDED

Mapterhorn as the one provider the page uses at launch: newer, higher resolution where it exists, no stated rate limit, no own licence, and an attribution that is a single link. Keep `provider: 'aws'` in `planTerrain` as the fallback (only enable it in the site if the live proof shows Mapterhorn failing). Credit lines are saved per source, never merged into a generic "map data".

Browser decoding to check in the live proof: draw the image with `createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })` on an `OffscreenCanvas` so no colour management touches the channel values. Unverified (no browser here).

---

## (b) Buildings and roads without a key

| | OpenFreeMap vector tiles | Overture Maps (Parquet in S3) | Overpass API |
|---|---|---|---|
| Browsable from a browser | **Yes.** `access-control-allow-origin: *` on the TileJSON (https://tiles.openfreemap.org/planet) and on a z14 tile (verified). | **Yes for the bytes.** The bucket answers with `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, HEAD`, and exposes `Content-Range` (verified on the listing). The STAC catalog https://stac.overturemaps.org/catalog.json also has CORS `*`. | Not verified: a plain GET to `overpass-api.de` returned nothing through this proxy. Policy says no (below). |
| Format | Mapbox vector tile (protobuf), OpenMapTiles schema | GeoParquet, zstd | JSON / XML |
| Heights | layer `building` has `render_height`, `render_min_height`, `colour`, `hide_3d` (read from the TileJSON), z13 to z14 only | `height`, `num_floors` fields (not checked, see below) | tags as in OSM |
| Roads | layer `transportation`, field `class`, z4 to z14 | `theme=transportation` | any |

### Size for a 500 m box

- **OpenFreeMap:** a 500 m box is 1 to 4 z14 tiles (a z14 tile at 3 N is about 2.4 km wide). One real tile, Kuala Lumpur z14 `12819/8049`: **311,519 bytes**, measured. Plan cap is 3 MiB per tile and 9 tiles by default (16 hard); it was 1 MiB until January 2027, when the tile with the middle of Paris (`8299/5636`, 1,104,955 bytes unpacked) showed that the centre of a big city could not be loaded. Worst case about 3 MiB x 4 for a corner box, so under 12 MiB. Decoded size is more than transferred size; not measured.
- Tile geometry is clipped at tile edges and simplified at z14, so a building that crosses a tile edge arrives as two pieces and shapes are slightly generalised. The importer has to merge or accept split buildings. Not tested.
- **Overture:** the 22 Dec 2026 release `2026-12-16.0` holds `theme=buildings/type=building` as **512 files, 277.7 GB** (I summed object sizes from the bucket listing; each file is about 500 MB). A bounding-box query needs the Parquet footers (metadata) of the files that might hold the box, then the matching row groups. Overture's docs give the query form, `bbox.xmin BETWEEN ... ` with DuckDB `read_parquet(..., filename=true, hive_partitioning=1)`, but **do not say** whether DuckDB-WASM pushes it down over HTTP range requests (https://docs.overturemaps.org/getting-data/). I did not run it: I was told not to download large data. Treat the real size as **unverified**; it is plausibly several MB of range requests plus a 6 to 30 MB DuckDB-WASM download.
- **Overpass:** a 500 m box in a dense city would be a few hundred KB of JSON. Not run.

### Licence and credit lines

- OpenStreetMap data is ODbL. https://www.openstreetmap.org/copyright: "Provide credit to OpenStreetMap by displaying our attribution notice." and "If you alter or build upon our data, you may distribute the result only under the same license."
- ODbL 1.0 text, https://opendatacommons.org/licenses/odbl/1-0/: **4.3** "Creating and using a Produced Work does not require the 4.2 notice. However, if you publicly use a Produced Work, you must include a notice that would make anyone exposed to it aware that the content came from the database and is available under this License" (example opens "Contains information from DATABASE NAME, which is made available"). **4.4** "Any Derivative Database that You Publicly Use must be only under the terms of" ODbL, a later version, or a compatible licence. **4.6** if you publicly use a Derivative Database, or a Produced Work from one, you must offer the Derivative Database or a file of the alterations. Collective Database: "this Database in unmodified form as part of a collection of independent databases" is not a Derivative Database.
- OSMF Produced Work guideline https://osmfoundation.org/wiki/Licence/Community_Guidelines/Produced_Work_-_Guideline: "Database dumps are usually not Produced Works." Images and printed maps are "USUALLY Produced Works".
- **What this means for Syok (my reading, not legal advice):** a GLB scene is more likely a Produced Work (notice needed, 4.3). A world file that stores the extruded footprints and roads as editable data is closer to a database. The masterplan's rule, "The map layer stays separate from the user's own work, and exports carry the credit", is the right shape: keep OSM-derived items in their own `map_data` layer (already enforced by `checkMapCredits` in `src/geo.mjs`), keep the credit on that layer, and put the credit in the GLB `asset.extras`/`copyright` (already done in `src/glb.mjs`, see its credit test). **Owner decision needed:** whether the world-file layer must be offered under ODbL (4.4/4.6) when a user shares a world publicly. Ask a lawyer; the Phase 3 gate does not need the answer to build, but the first public release does.
- Exact credit lines:
  - OpenFreeMap (its own page, https://openfreemap.org/quick_start/): "OpenFreeMap © OpenMapTiles Data from OpenStreetMap", each name linking to its site. TileJSON attribution (verified): `OpenFreeMap © OpenMapTiles Data from OpenStreetMap` with links to openfreemap.org, openmaptiles.org and openstreetmap.org/copyright. **Wording in code (`osm_ofm`):** `© OpenStreetMap contributors. Data under the Open Database Licence (ODbL 1.0): www.openstreetmap.org/copyright Tiles: OpenFreeMap (openfreemap.org), © OpenMapTiles.` (the first sentence is `osmCreditLine()` already in `src/geo.mjs`).
  - Overture (https://docs.overturemaps.org/attribution/): Buildings and Transportation are "License for theme: ODbL"; the page gives "© OpenStreetMap contributors, Overture Maps Foundation" for OSM-derived themes, and "Overture Maps Foundation, overturemaps.org." as the optional citation. Places sources are mostly CDLA Permissive 2.0, but Phase 3 does not use Places.
- OpenFreeMap terms, https://openfreemap.org/tos/: bulk downloads must be "at most 3,000 tiles and at most 50 MB," "made with at most 4 parallel requests". Home page: "there are no limits on the number of map views or requests. There's no registration, no user database, no API keys, and no cookies." and "Is commercial usage allowed? Yes." The plan fetches at most 16 tiles, with the wrapper allowed at most 4 in flight (rule for the wrapper below). A unique User-Agent is asked for offline downloads; a browser cannot set User-Agent, so the plan stays far below the bulk limit instead.
- Overpass (https://wiki.openstreetmap.org/wiki/Overpass_API): overpass-api.de "is for use by the OSM community only" and "Usage in websites and apps that only use OpenStreetMap data is 'strongly discouraged.'" **Not recommended.**

### The tile path rotates

The tile address contains a version (`/planet/20261220_080001_pt/{z}/{x}/{y}.pbf`), published in the TileJSON at `/planet`. So an import is two steps: fetch the TileJSON (cap 64 KiB; it is about 19 KB), take only the version token (`versionFromTileJson` ignores the host in the JSON, so a changed TileJSON cannot send the page elsewhere), then plan the tiles. Both are in `mapplan.mjs`.

### Decoder (new code the page needs)

Vector tiles need a protobuf reader. Candidates `pbf` and `@mapbox/vector-tile` are, as far as I remember, BSD-3-Clause, which is on the approved list; **unverified**: check the licence files and pin the versions in `policy/vendor.json` before use.

### RECOMMENDED

OpenFreeMap z14 tiles for buildings and roads. Smallest and simplest, key-free, CORS verified, height fields present. Overture stays a later option for heights it holds that OSM lacks; it needs a measured spike (DuckDB-WASM range-request size) before anyone commits to it.

---

### What the map says about a building, and what we guess (src/mapshops.mjs)

Read only when the page asks for detail. Two more layers of the same tiles: `poi` (points) and `landuse` (polygons). No new host, no new request.

- **Shops** (`shops: [[dx, dz, type]]`, at most 60 a building). A shop-like point goes to the building it is in, else to the nearest wall within 6 m,
  else it is dropped and counted. Upstairs and basement points (`level` not 0) are left out. Two points closer than 1.5 m on one building count once.
  Only where the place is and what sort it is are kept, never its name. Gates, parking, bus stops, artwork, toilets, cash machines and bollards are not shops.
- **Use** (`use`), the first that fits: a place of worship inside: `worship`; over 400 m2 with a hotel inside: `hotel`; school, hospital, museum, town
  hall, library, station or police (point inside, or school or hospital land under the middle): `public`; industrial land: `factory`; retail or
  commercial land, or 2 or more shops on a building under 2000 m2: `shops`; residential land: `home`; an office inside: `office`. Else left out.
- **Heights** (`guess: true`). OpenMapTiles writes 5 m when the map has neither a height nor a number of floors, so exactly 5 m (starting on the ground)
  is replaced by our guess. A real 5 m building is guessed too: the tile does not say which it is. Buildings closer than 0.4 m form a row with one
  number of floors. Rows with shops, on shop land or with 3 or more houses up to 8 m wide: 2 or 3 floors (mostly 2). A lone house under 200 m2: 1 or 2.
  Other rows: 2. Under 30 m2: 1. Over 1200 m2: 2 floors of 4.5 m. Floors are 3.6 m (ground) and 3.1 m, plus 0.7 m of wall round a flat roof. The
  choice comes from a hash of the place's position, so the same place always gets the same answer.
- **Roofs** (`ridge: 'across'`). A house with a pitched roof and a neighbour against a long side has its ridge along the shorter side, as on shop rows.

## (c) Letting a page that makes zero requests fetch map data safely

Today `test/site.test.mjs` pins: every shipped file we wrote has no URL except the router URL in `bridge.js` and the repo link; the editor files contain none of `fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts` nor `import(`, except `recorder.js` which may have one dynamic import of the pinned Mediabunny file; the directory listings are exact.

### Proposal

1. **`src/mapplan.mjs` (this PR)** is the allowlist: `HOSTS` (bare host names, no scheme), `METHOD = 'GET'`, size caps (`MAX_TERRAIN_TILE_BYTES` 512 KiB, `MAX_VECTOR_TILE_BYTES` 3 MiB, `MAX_TILEJSON_BYTES` 64 KiB, `MAX_TILES` 16, `MAX_TOTAL_BYTES` 32 MiB), `FETCH_TIMEOUT_MS` 15 s, request plans `{ hostKey, path, maxBytes }` and nothing else, `checkRequest`, `checkPlan`, `checkResponse`, `makeByteLimiter`, and the credit guard. It contains no `fetch`, no scheme, and is copied to `site/editor/src/` by the existing build, so the existing "no network calls" test already covers it unchanged.
2. **One new file, `site/editor/mapload.js`** (a later PR), is the only file allowed to call `fetch`. Its shape (this exact text is tested in `test/mapplan.test.mjs` as the model that passes the proposed rules):
   - the one scheme constant `const SCHEME = 'https://';`, joined as `SCHEME + hostFor(req.hostKey) + req.path`;
   - `checkRequest(req)` before, and `checkResponse(req, { status, contentType, contentLength })` on the headers, then `makeByteLimiter(req.maxBytes)` while reading the stream, then `checkResponse` again with the real byte count;
   - `fetch(url, { method: 'GET', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal })`, with an `AbortController` timeout of `FETCH_TIMEOUT_MS` and at most 4 requests in flight;
   - the plan is made only by `planTerrain`, `planTileJson`, `planVectorTiles`; the wrapper accepts no URL string from anywhere else;
   - it runs only on a user click ("Load this neighbourhood"), never on page load, so the page still opens with zero requests.
3. **Browser-enforced backstop:** add to `index.html` a `<meta http-equiv="Content-Security-Policy" content="... connect-src 'self' https://tiles.mapterhorn.com https://tiles.openfreemap.org">` (plus the router host the bridge already uses). Even a bug in the wrapper then cannot reach another host. Note: `bridge.js` already calls the router, so `connect-src` must include `https://syok-ai-router.hosehmanagement.workers.dev`. There is no CSP in `site/index.html` today (grep checked).

### Exactly how `test/site.test.mjs` is extended (additions only; no existing assertion changes except one list)

Existing tests stay as they are and keep passing: the URL test only matches `//` followed by a character other than a quote, so `'https://'` as a lone string constant does not match it (checked with the same regex: no match). The "no network calls" file list does not include `editor/mapload.js`, so that test is untouched.

Changes:

1. The exact-listing assertion `assert.deepEqual(readdirSync(new URL('editor/', dir)).sort(), [...])` gains one name, `'mapload.js'`. That is a deliberate, reviewed addition to an exact list, not a loosening.
2. New test "mapload.js is the only file that fetches": for every file in `ours` except `editor/mapload.js`, the forbidden pattern (the same regex as today) must still not match, with the existing `recorder.js` carve-out unchanged. For `editor/mapload.js`: exactly one `fetch(` call; none of `XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import(`; exactly one quoted `https://` and no `http://`; contains `method: 'GET'`, `redirect: 'error'`, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`; imports `checkRequest`, `checkResponse`, `makeByteLimiter` from `./src/mapplan.mjs`; `fetch(` is called with the single built `url` variable. (Rules coded and checked against a good and eight bad samples in `test/mapplan.test.mjs`.)
3. New test "the CSP names exactly the allowed hosts": parse `connect-src` from the meta tag; its hosts must equal `['self', router, ...Object.values(HOSTS).map(h => 'https://' + h)]` as a set. Adding a host to `HOSTS` without the CSP, or the reverse, fails the build.
4. New test "no allowlisted host is geonames": `Object.values(HOSTS)` must not include `geonames.org` (the city file is a site file, see (e)).
5. New test "the page still makes zero requests on load": in the existing headless-Chrome check (scripts/e2e), assert zero network requests before any click, and that the loader is only reachable from the button's handler.

Nothing is loosened: no URL exemption beyond one constant, no extra file in the "no network" list, and every new host needs a code change in `HOSTS`, the CSP and the test together.

---

## (d) Street-level search

Policy, https://operations.osmfoundation.org/policies/nominatim/ (read 22 Dec 2026; the page is long, so these are my paraphrases of it, not quotes):

- The absolute maximum is 1 request per second, and for a website or app the limit covers all users together.
- Autocomplete is not supported: do not build search-as-you-type on the client side.
- A valid HTTP Referer or an identifying User-Agent is required; default library agents do not count.
- Requests triggered directly by end users, such as a search, are fine if the number of users is moderate; apps should cache; and the app must be able to switch the service off without a software update when the OSMF asks. Attribution must be shown (ODbL).
- Periodic or bulk requests are treated as bulk geocoding and only tolerated with few users and caching.

I checked that the endpoint sends `access-control-allow-origin: *`, so it is technically reachable from a browser. That does not make it allowed to power the search box, which matches the masterplan: "its policy allows one request a second for the whole app, forbids search-as-you-type, and bars platforms from wiring it in as a general search without a deliberate decision by the developer."

### What is allowed and free

- **City jump: GeoNames list in the page (see (e)). No service, no key, no limit.**
- **Pick on the map:** the user drags a box on the map. No search service.
- **Street or address search:** only as an explicit "Find" button, one request per click, never on keystroke; the app's own cap (for example 1 per 5 seconds per page) and a cache of past answers in the user's storage; a per-app kill switch that is a setting, not a code release. This still shares the 1 per second across all Syok users, so at scale it fails. It is acceptable for a first public release with few users, with the Nominatim host added to `HOSTS` and the CSP only when that decision is made.
- **The masterplan's own answer:** "Street-level search needs a search service on the user's own key." That is **RECOMMENDED** for anything beyond a demo: a provider the user pastes a key for (the Syok BYOK pattern), or a self-hosted Nominatim/Photon. I did not verify any specific provider's free tier, and none is added to `HOSTS` here.

Nominatim is **not** added to `HOSTS` in `src/mapplan.mjs`.

### (d3) Find a place by name: the owner's decision of 27 Dec 2026

The owner approved a search by name on **Photon** (`photon.komoot.io`), whose owner says project use is welcome while requests stay reasonable and that extensive use is throttled or banned. This replaces the "no search service" decision below for Photon only; **Nominatim stays unused** (its policy forbids this kind of use). One request per press of Search or Enter, never while typing; at least 1 second between requests; up to 100 answers kept in the browser for 30 days; no automatic retry. The request goes through `getBytes` of `mapload.js`. `checkRequest` allows a query string for this one host, in one exact shape. Code: `src/placesearch.mjs`, `site/editor/place-box.js`. The service's CORS header could not be checked from the build machine. To switch the search off for everyone, remove the box and the host.

### (d2) Street search: decision of 24 Dec 2026 (re-read at the primary sources): no search service; "Find a street in this area" built from the loaded tiles

**What was built (24 Dec 2026, after the decision below).** Not a geocoder: a box in the Area panel, "Find a street in this area", that searches the street names of the area the person has already loaded. It adds **no host, no key, no CSP change and no request**.

- **Where the names come from.** The OpenFreeMap tiles the Area panel already downloads hold a layer `transportation_name`. `src/mapbuild.mjs` (`buildFeatures`) now decodes it together with `building` and `transportation`; each line feature with a text `name` (and `class`; `name_en` and `name:latin` count as other spellings that also match) is cut to its own tile and to the box exactly as the roads are, and handed to a collector. Checked on the real tile 14/12820/8048 (320 features in that layer, 244 with a name, for example Jalan Tun Razak) and on 14/12819/8048 with a 1000 m box (7 names, for example Jalan Perdana). The recorded test tiles in `test/fixtures/map/` were cut down to `building` and `transportation`, so they have **no** name layer; the e2e adds one at run time and a unit test checks that these tiles give an empty list.
- **The pure module** `src/streetsearch.mjs` (copied by `npm run build:site`, listed in `ENTRY` of `scripts/build-site.mjs`): `normalizeName` (case and accents ignored, spaces folded), `createStreetCollector` (pieces of one name merge into one street; the point is the middle, measured along the line, of its longest piece, so it lies ON the street; at most 5,000 names), `searchStreets` (at least 2 letters; rank 0 = whole name equals the text, 1 = starts with it, 2 = contains it; ties: longer street first; default 8 results) and `flyTo` (keeps the camera's viewing direction, holds the distance between 40 and 150 m). Positions are scene metres, the same coordinates as the map items; `y` is the ground height there (0 on flat ground).
- **The UI.** `site/editor/area-panel.js` draws the box inside the Area panel (a combobox with a list, arrow keys, Enter, Escape; switched off until an area has loaded). `loadArea` returns the street list beside the operation; the operation and the saved world do not contain it. Picking a street dispatches `syok:fly-to`; `site/editor/editor.js` glides the camera there (instantly when the person prefers reduced motion).
- **What it does not do.** It finds only streets inside the loaded box that have a name in the map data; it is not an address or place search and finds nothing outside the area. A new load replaces the list. Undo of a load takes the list and the credit line away with it, and Redo brings them back. **Known gaps, not fixed:** names come in the map's own language, with the English and Latin spellings also matched where the tile has them.
- **Tests.** `test/streetsearch.test.mjs` (unit, including the shipped copies) and `test/e2e/streetsearch.mjs` (zero requests while searching, ranking, accents, camera target, 390 px width).

**The decision about a search *service* (below) is unchanged.** It still stands for anything beyond the loaded area.


Task: pick, if one is clearly allowed for an in-browser app with no key and no bulk use, and build a "Find a street" box; if none is clearly allowed, build nothing and write why. Result: **none is clearly allowed, so no search service was built.** No CSP entry and no map-host table entry for any service (the later "Find a street in this area" box above needs neither).

What I read, and when:

- **Nominatim usage policy**, https://operations.osmfoundation.org/policies/nominatim/ , fetched and read in full on 24 Dec 2026 (the earlier section above worked from a summary). It says, in its own words: "No heavy uses (an absolute maximum of 1 request per second)"; "Provide a valid HTTP Referer or User-Agent identifying the application (stock User-Agents as set by http libraries will not do)"; for websites and apps "Use that is directly triggered by the end-user (for example, user searches for something) is ok, provided that your number of users is moderate", with "the usage limits above apply per website/application : the sum of traffic by all your users should not exceed the limits"; "Apps must make sure that they can switch the service at our request at any time (in particular, switching should be possible without requiring a software update)"; "Auto-complete search ... you must not implement such a service on the client side using the API"; and a section on LLMs and "vibe-coding platforms": "The public Nominatim API must not be built into, offered through, suggested by, or automatically generated by no-code, low-code, or vibe-coding platforms as a generic geocoding, address lookup, place search, or map search service. Use of the public API is only permitted where the application developer has made a deliberate, informed decision to use it and is directly responsible for complying with this policy." The page also says the policy "may change without notice".
- **Photon (komoot)**: the public demo server's own page, https://photon.komoot.io/ , could not be opened from here (the page fetch tool was refused by its robots.txt; a direct request through the proxy was reset), so its terms, rate limit and CORS headers are **not verified**. What I could read is the project README at https://raw.githubusercontent.com/komoot/photon/master/README.md (Apache-2.0 code): "It is okay to also use this server in projects where you have very occasional searches to make. For anything else, please set up your own instance of photon." and "There are no guarantees for availability of the demo server and we reserve the right to implement changes and experimental features without notice." Its data is built from OpenStreetMap through Nominatim, so ODbL credit applies.
- **GeoNames (the data already used for city search)**: `cities15000` holds populated places with more than 15,000 people (see `docs/cities-data.md`). It has no streets, so it cannot answer a street search. I did not check whether GeoNames' own search web service allows keyless browser use, and did not consider it further because it would still need a new host, key or user name.

Why neither is "clearly allowed" for this page:

1. **Nominatim, one shared limit.** One request a second is for the whole app, all users together. A static page has no server in front of it that could enforce that across visitors; a per-tab pause (for example 1 request per 5 seconds) does not keep the sum under the limit once there are many visitors.
2. **Nominatim, switch-off without an update.** The policy asks that the app can be switched off on request without a new release. The Settings connection switch is per visitor and cannot do that. It would need a small flag file on the site's own origin that the page reads before each search (buildable, but it is a design decision and a new request on every search).
3. **Nominatim, Referer or User-Agent.** A browser cannot set User-Agent. The map loader built in Phase 3 sends `referrerPolicy: 'no-referrer'` (a deliberate privacy choice, tested in `test/e2e/mapload.mjs`), so a search wrapper would have to differ from it and send the page's origin as the Referer.
4. **Nominatim, the "deliberate, informed decision" rule.** Syok Open World is built with AI help and is a tool for non-programmers, so the clause on vibe-coding platforms points at exactly this case. Only the owner can make that decision. I did not make it.
5. **Photon demo, "very occasional searches".** A search box in the Area panel is a feature every visitor would use. That is not "very occasional", and its page of terms could not be read.

What stays allowed and free today: jump to a city from the GeoNames list; type the area's latitude, longitude and size in the Area panel; the map-loading steps in Phase 3 are unchanged.

Owner options if street search is wanted (each needs a decision; none was started):

- (A) Wire Nominatim as a **button-only "Find"** (one request per click, never on keystroke), with a per-tab pause, a cache in the visitor's storage, a flag file for switch-off, the Referer sent, the host added to `HOSTS` in `src/mapplan.mjs`, to the CSP in `site/index.html` and to the map-host list that `test/frontdoor.test.mjs` reads (all three must change together or `test/frontdoor.test.mjs` and `test/site.test.mjs` fail), and the OSM credit shown. This accepts the shared 1 per second and the policy's "moderate number of users".
- (B) Run your own Photon or Nominatim server (Photon is Apache-2.0; its database is built from OSM data under ODbL). That costs server money and upkeep and is outside the free Cloudflare setup; a Worker cannot hold the index.
- (C) Search with a provider the visitor pastes a key for (the Syok BYOK pattern, as the masterplan says). I did not check any provider's free tier or CORS.

---

## (e) GeoNames cities file

- Licence (https://download.geonames.org/export/dump/readme.txt, line 6): "This work is licensed under a Creative Commons Attribution 4.0 License, see https://creativecommons.org/licenses/by/4.0/". https://www.geonames.org/export/: "You should give credit to GeoNames when using data or web services with a link or another reference to GeoNames." and "commercial usage is allowed". Credit line already in `src/cities.mjs` (`GEONAMES_CREDIT`), reused in `mapplan.mjs` as source `geonames`.
- Sizes (Content-Length, 22 Dec 2026): cities500.zip 13,961,153 B; cities1000.zip 11,121,776; cities5000.zip 5,739,912; **cities15000.zip 3,373,041** (about 34,300 places; unzipped 8,565,522 B, gzip of that 3,363,405 B). The masterplan's "3 to 14 MB" is correct.
- **CORS (verified): `download.geonames.org` sends no `Access-Control-Allow-Origin` header.** A browser page cannot fetch it directly. It also is not on the allowlist, so it must not be.
- A trimmed copy (id, name, ascii name, lat, lon, country, admin1, population, timezone; dropping the long alternate-names column) is about 2.5 MB raw and 0.9 MB gzipped (measured by `cut` on the real file). But dropping alternate names loses searches by native-script and translated names; keep `alternatenames` for cities15000 only if 3.4 MB is acceptable.

### RECOMMENDED

Host `cities15000.txt` as a static site file (text, served gzipped by Cloudflare), fetched by the page from its own origin only when the user opens "Jump to a city" (`connect-src 'self'` already covers it). Refresh with a monthly Action that downloads the zip, checks the column count with `parseGeonames` and commits the file, saving the build date next to the credit. If 3.4 MB is too much on first use, ship the trimmed 0.9 MB form and offer cities1000 on demand. Owner decisions: the file adds a shipped file, so `test/site.test.mjs`'s exact listing needs one more name; and CC BY 4.0 requires the credit to be visible wherever the city list is used.

---

## What `src/mapplan.mjs` does (this PR)

Pure functions only, no network, no DOM, no dependencies; built on `src/geo.mjs`, `src/elevation.mjs`, `src/cities.mjs`.

| Function | Purpose |
|---|---|
| `planTerrain(bbox, { provider, cell, zoom, maxTiles, maxAreaKm2 })` | Validates the box with `validateBbox`, picks the zoom (Mapterhorn is one zoom coarser than AWS for the same cell, because its tiles are 512 px; defaults capped at 12 for Mapterhorn), lists tiles with `tilesForBounds`, returns frozen requests `{ hostKey, path, maxBytes }`. |
| `coarserPlan(plan)` | The same plan one zoom lower, for a Mapterhorn 404. |
| `planTileJson()`, `versionFromTileJson(json)`, `planVectorTiles(bbox, version, opts)` | The two-step OpenFreeMap plan at z14, version checked against `^\d{8}_\d{6}_pt$`. |
| `checkRequest`, `checkPlan` | Exact keys, allowlisted host key (`Object.hasOwn`, so `constructor` fails), path only `[A-Za-z0-9_\-./]` with no `..`, `//`, `?`, `#`, byte cap range, total 32 MiB cap. |
| `checkResponse(req, meta)`, `makeByteLimiter(n)`, `expectedTypes(req)` | Status 200 only, content type per kind, declared and received size against `maxBytes`, empty body refused, stream limiter that throws at the limit. |
| `CREDIT_SOURCES`, `creditFor(sources)`, `checkCreditCovers(credit, sources)`, `checkPlanCredit(plan, credit)` | Credit text per source, with required tokens; a result may be saved only if the layer credit covers every source in its plan. Works with `checkMapCredits` in `src/geo.mjs`. |
| `HOSTS`, `hostFor(key)`, `METHOD` | The allowlist, bare host names. |

Credit lines (`CREDIT_SOURCES`): the OSM line reuses `osmCreditLine()`; the Mapterhorn and AWS lines are written from the sources quoted above; the GeoNames line is `GEONAMES_CREDIT` from `src/cities.mjs`.

Tests: `test/mapplan.test.mjs`, 21 tests, strict equality on real values (the live-checked tile numbers 3204/2012 at z12 and 12819/8049 at z14 for Kuala Lumpur).

## Not verified (everything I could not confirm)

1. **CORS from a real browser.** Only curl with an `Origin` header; preflight (OPTIONS) not tested for any host. `fetch` with no custom headers is a simple request and needs no preflight, but I did not test it in Chrome.
2. **Decoding in a browser.** Webp/PNG decode with exact channel values (`colorSpaceConversion: 'none'`) is untested; I decoded with Pillow only.
3. **Vector tile decode and geometry.** No tile was decoded in JS; the building/road extraction from OpenFreeMap tiles (clipped, simplified at z14, split across tile edges) is untested. Decoder library licences unchecked.
4. **Overture size.** Not run. The 277.7 GB and 512-file figures are from the bucket listing; the bytes needed for a 500 m box and whether DuckDB-WASM prunes over range requests are unknown.
5. **Overpass.** A plain GET returned nothing through this proxy, so its CORS and speed are unknown. The wiki page was read only up to 100,000 of 146,182 characters; I did not see per-day limits.
6. **Mapterhorn zoom coverage elsewhere.** z12 works everywhere I tried (KL); the 404 above local data was seen only at KL z13/z14. The "z12 is guaranteed" claim rests on their home page ("Global, 30 m") and the `planet.pmtiles (z0-z12)` note on the Data Access page, not a global test.
7. **Mapterhorn longevity and terms.** "Currently it does not have rate-limiting" can change; the FAQ gives no service guarantee. AWS has no published rate limit that I found, and its bucket tile I fetched dates from 2017.
8. **ODbL fit.** Whether a world file or a GLB is a Produced Work or a Derivative Database is a legal question I did not settle. Nothing here is legal advice.
9. **Nominatim policy**: first read as a summary, then read in full on 24 Dec 2026 (section (d2)). It may change without notice; re-read the live page before anyone wires it. **Photon's own usage page** (photon.komoot.io) could not be opened from here, so its terms, rate limit and CORS headers are unverified.
10. **No real-browser load of any of this**: the Phase 3 live proof ("A chosen real neighbourhood loads in metres with its credit line, and a scene built on it exports as GLB") is not attempted by this PR.
11. **Rotating OpenFreeMap version:** the pattern was seen once (`20261220_080001_pt`); if its format changes, `versionFromTileJson` will refuse it (fail closed) and the plan needs a code change.
12. The 4-in-flight and 15 s timeout rules are written for the future wrapper and are not enforced by anything yet.

## (f) Dutch aerial photo on the ground (trial, 28 December 2026)

For a place in the Netherlands the ground can show the official aerial photo. Code: `src/groundphoto.mjs` (pure), `site/editor/aerial.js` (tick box and download through `mapload.js`).

| What | Value | Read at the source on 28 Dec 2026 |
| --- | --- | --- |
| Service | `https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0` (WMTS) | https://www.pdok.nl/introductie/-/article/pdok-luchtfoto-rgb-open- and its GetCapabilities (`request=GetCapabilities&service=WMTS`) |
| Layer | `Actueel_orthoHR` ("Luchtfoto Actueel Ortho 8cm RGB", always the newest nationwide year) | GetCapabilities |
| Tile grid | `EPSG:3857`, 256 px JPEG, `.../Actueel_orthoHR/EPSG:3857/{z}/{col}/{row}.jpeg`, up to zoom 21 | GetCapabilities |
| Licence | CC BY 4.0; commercial use is allowed with credit | PDOK page above ("CC-BY"); https://www.beeldmateriaal.nl/veelgestelde-vragen ("CC BY 4.0"); https://www.nationaalgeoregister.nl/geonetwork/srv/api/records/7b424340-25c5-4c95-8dbf-bf1d87888566 ("Naamsvermelding verplicht, Beeldmateriaal.nl", 25 cm record); https://data.overheid.nl/en/dataset/80812-luchtfoto-beeldmateriaal-2025-5cm---8cm-rgb-open-data (CC-BY 4.0, 8 cm) |
| Credit used | "Aerial photo: Beeldmateriaal.nl, served by PDOK. Licence CC BY 4.0 (creativecommons.org/licenses/by/4.0). Tiles joined and laid over the ground height." The name `Beeldmateriaal.nl` is the one the register asks for; no fuller wording was found on the pages read. | register record above |
| Usage limits | Free for everyone and every use; shared "fair use" capacity, no number published; PDOK may block an address that loads it too heavily, without warning; no key | https://mijn.pdok.nl/nl/hoe/veelgestelde-vragen |
| CORS | `Access-Control-Allow-Origin: *` on GetCapabilities and on a tile (asked with an `Origin` header) | the service itself |
| Outside the Netherlands | a 1,651 byte all-white tile (Antwerp, Brussels, North Sea) | the service itself |

Limits in the page: at most 64 tiles and 8 MB for one place, 256 KB a tile, 2 at a time, 15 s a tile and 60 s in all, only tile numbers in the address, no cookies, no referrer. Nothing is asked before the person has pressed something on the page. Only the setting is saved (`aerialPhoto: false` when off); the pictures stay in memory.

"Is this place in the Netherlands?" uses the land border from Kadaster, "bestuurlijke gebieden", collection `landgebied` (https://api.pdok.nl/kadaster/brk-bestuurlijke-gebieden/ogc/v1/collections/landgebied, licence CC BY 4.0), outer rings simplified to 572 corners (about 200 m).

White parts along the border: a tile partly outside the pictures comes back part photo, part pure white (seen on real tiles near Antwerp and Aachen, 29 Dec 2026). For tiles within 300 m of the border or beyond it, white patches that reach the tile's edge and are mostly pure white are made see-through, so the painted ground shows (`clearNoData` in `src/groundphoto.mjs`). Inland tiles are not touched.

The credit travels with what leaves the page, only while the photo is on the ground: Record saves it in `Credits.txt` beside the clips and inside the frames zip (the video itself carries no burnt-in text), and GLB and Godot downloads hold it in `asset.copyright` and `asset.extras.credits`. The photo itself is not written into GLB, Godot or level exports.

## Fronts

Buildings loaded from the map are plain blocks in the map data. The page gives them fronts: floors, windows, doors, balconies, and shops where the map has shops. **Every front is our guess, never the real building**, and the page says so under the tick box and in "About this place".

- On by default. The Area panel box "Windows, doors and shops on buildings" (`#fronts-on`) is the choice for the next load; with a loaded place in the world it also switches that world at once. One Undo step.
- Only the switched-off setting is saved (`world.fronts: false`, and `load_map` may carry `fronts: false`). A world without the field has fronts on, so older worlds get them too. Operation `set_fronts` (internal, never offered to a model).
- Typed or spoken with no model (`src/frontswords.mjs`): "add windows to the buildings", "hide the windows on the buildings", "make the map buildings plain", "remove the shopfronts" and the like.
- "About this place" and its "Copy credits" say what is a guess, including building heights where the map has none (`guess: true` on a building).

### How a front is made

Three ideas are put together: a grammar that divides a wall (as Blender's Buildify and the older CGA tools do), rules that read the map, and painted windows with a room behind them (as games do for a whole city).

1. **Layout** (`src/fronts.mjs`, pure). `planFronts` walks each outline, joins edges that hardly bend into walls, and finds for each wall whether a neighbour hides it and which street it faces. `layFront` then divides it into floors and bays (one window or shop wide) and chooses what stands in every bay. The kind of building comes from the map's use, its height, its size and its neighbours: a row of shop houses, flats, a hotel, an office block, a house, a hall, a public building, a brick terrace (outside Asia), or a roof over a covered street. Where the map has shops (`shops`), a shop of that sort stands there, with a sign for the sort of shop ("RESTORAN", "FARMASI", "BAKERY"); real shop names are never read or shown. In Malaysia and Singapore a shop row gets the covered walk at its foot. Everything is worked out from the outline alone, so the same building always looks the same, also after it was moved.
2. **Kept between edits** (`src/frontscene.mjs`). The plan is made once for the buildings and roads; a change to the ground lays out only the buildings that stand on it. `forecourts` paves the ground between a shop and its street (only when the world has pavements). `buildScene` hands the result on as `scene.fronts`, and each building's mesh says which front is its own.
3. **Shape** (`src/frontmesh.mjs`). One mesh for each building, so that it can still be clicked and moved: walls, a ledge, a parapet or a tiled roof, and plain boxes for what sticks out (balconies, air conditioners, awnings, sun shades). They give the right shadows and outline at any distance. About 60 to 130 triangles a building.
4. **Painting** (`src/frontpaint.mjs`). One material for the whole town. What each wall and bay holds is read from one small table of numbers (a float texture read with `texelFetch`), and the openings, frames, shutters, curtains, rooms, shops, signs, doors, dirt and roof tiles are worked out for each pixel: the look goes into the opening and ends on its side, on the pane, or on a wall of the room behind. No pictures are downloaded; the signs are written once into one picture. At level `plain` the same windows are drawn flat and without rooms.
5. **Real parts near the camera** (`src/frontrig.mjs`). Within 55 metres (110 at level `best`) the plain boxes give way to ready-made 3D parts, and window cages, washing, plants, rain pipes, things on the roofs and things in front of the shops are added: 58 shapes in `site/editor/fronts/` (1.2 MB, fetched once from this site the first time a town is drawn with the Look; made by `tools/fronts/make-kit.mjs` from an MIT-licensed kit, see `NOTICE`). There is a fixed limit of triangles (90,000; 320,000 at `best`), nearest buildings first. A building shows its real parts only if all of them fit, so nothing is ever missing.

**Limits** (`LIMITS` in `src/fronts.mjs`). A world file or a link may hold "buildings" and "roads" of any size up to 40 km, and this work grows with size. So a building wider or higher than 1.5 km, or with more wall or windows than any real one, keeps its plain block; what a town may hold in all is limited too; and the search for neighbours and streets ends after a fixed number of steps. The numbers are five to fifteen times what 1 km of Hong Kong, London, Paris, New York, Singapore or Kuala Lumpur needs. In the very largest places (half of a 1 km box of Hong Kong) the last buildings get windows but no balconies or air conditioners.

A roof over a covered street (Petaling Street's market, Kasturi Walk) is in the map as an ordinary building. An outline without a height that is long and thin and has a street running through it from end to end is drawn as a roof on posts instead, in pieces of about 16 metres that step down with the street (`isStreetRoof` and `roofPieces` in `src/mapshops.mjs`).

**Speed**, measured on 2 January 2027 on a small graphics chip (Intel UHD 620, view of 780 x 601 pixels, level `good`), milliseconds for one picture with the fronts off and on:

| Place (500 m box) | At eye height | From above |
|---|---|---|
| George Town, 735 buildings | 20 off, 21 on | 41 off, 37 on |
| Petaling Street, 473 buildings | 20 to 28 off, 23 to 26 on | 27 off, 32 on |
| Tiong Bahru, 101 buildings | 15 to 17 off, 22 to 24 on | 19 off, 28 on |

An edit redraws the place in 140 to 180 ms with the fronts on, 115 to 145 ms with them off. `SyokOpenWorldFinishTest.time(n, [width, height])` (with `?finish-test=1`) measures this again.

**Photo picture** draws the fronts too. Its path tracer knows solid surfaces only, not our painting, so `src/frontsolid.mjs` builds them: the walls cut out round every opening, panes, doors, shop rooms, signs and shutters, nearest buildings first and in full detail within 60 metres, while the picture's limit of triangles allows. Walls come out smoother than on the page (no stains), and a shop is seen through its open door, not through the glass.

**Not in the exports yet:** the GLB, level and share pictures made from the plain shapes still show plain blocks with our roofs. Real shop names, signs in other languages and town houses in the style of each country are on the later list.

