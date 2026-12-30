# Map fixtures (recorded 22 Dec 2026)

Recorded from the real servers through the session proxy, with `curl`, from the exact addresses `src/mapplan.mjs` plans for a 500 m box around
3.139 N, 101.6869 E (central Kuala Lumpur):

| File here | Recorded from | Changed? |
|---|---|---|
| `t12-3204-2012.webp` | `https://tiles.mapterhorn.com/12/3204/2012.webp` (100,698 bytes, `image/webp`) | No, byte for byte |
| `v14-12819-8048.mvt`, `v14-12819-8049.mvt` | `https://tiles.openfreemap.org/planet/20261220_080001_pt/14/12819/8048.pbf` (210,913 bytes) and `.../8049.pbf` (311,519 bytes) | Cut down: only the layers `building` and `transportation`, only features near the box, written again by `test/helpers/mvt-encode.mjs`. `make-fixtures.mjs` checks that the cut-down tiles build exactly the same 43 buildings and 185 road pieces as the full tiles. |
| `tilejson.json` | `https://tiles.openfreemap.org/planet` (19,254 bytes) | Cut down to the keys the loader reads or shows (the `vector_layers` list is dropped) |
| `terrain-expected.json` | made from the webp, decoded outside the browser with Pillow | The terrain the page must produce from that webp, to compare with what Chrome decodes |

Credit lines, as the page saves them: OpenStreetMap data is (c) OpenStreetMap contributors under the ODbL 1.0 (openstreetmap.org/copyright);
tiles by OpenFreeMap (openfreemap.org), (c) OpenMapTiles; terrain (c) Mapterhorn (mapterhorn.com/attribution). The cut-down vector tiles are a small
extract of OpenStreetMap data kept as test input. They are not shipped on the site. Whether a test extract in this repository needs anything more
under the ODbL is an open question for the owner (docs/phase3-map-loading.md, "ODbL fit").

`rich14-12819-8048.mvt` and `rich14-12819-8049.mvt` are cut from the same two recorded `.pbf` tiles by `make-rich-fixtures.mjs`: they keep the
`water`, `waterway`, `landcover`, `landuse` and `park` layers as well (for water, green areas, trees and pavements), and are checked to build the
same things as the full tiles.

`make-fixtures.mjs` and `make-rich-fixtures.mjs` are run by hand, not by the tests.
