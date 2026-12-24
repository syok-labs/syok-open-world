# Phase 7: game level export (first step)

Written 23 December 2026, extended 24 December 2026 (steps 3 and 4 below). Everything below was read from the master plan and the code in this repo, or from the official pages named in "Facts read from the specs". Anything not read is listed under "Not checked". The Godot suffix row was first taken from the design notes and then re-read from the godot-docs source on 24 December.

## What the plan says

- Game developers are the second audience. First job for them: "Block out a level by word and download it as GLB. Collision shapes and a walkable-area mesh follow in Phase 7." (master plan, audience table.)
- Their stated needs are "separate objects, standard files, collisions", and the plan says these "fall out of the editable layer". A Hacker News reader of Marble also feared that regeneration would break hand-placed gameplay points, and another called a splat "useless for level blockout without collisions".
- Tool list (map data, game export, planning): "glTF-Transform and meshoptimizer shrink and simplify; CoACD makes collision shapes; Godot can import and build a project with no window open". Licences given: MIT; Godot MIT. Rapier (Apache-2.0, browser) is the physics tool and recast-navigation-js (MIT, browser) is the walkable-area and routes tool.
- "Phase 7 and the on-demand packs use the export, scene-to-mesh, sun, area, traffic and labelling tools above." "Phase 7 adds the textured mesh chain" (gsplat, Open3D, manifold, meshoptimizer, xatlas) for captured places; that chain is separate from this first step.
- Phase 7's proof, from the Syok Code page notes, is "a character walking the level", "a separate script". The Godot check there needs the owner's own sandbox key and only reports the engine's errors.

This first step does not build the textured mesh chain, CoACD, glTF-Transform or Rapier. It writes the plain data a game needs from the world the owner already built.

## What `src/glb.mjs` already exports

Read from the file and `test/glb.test.mjs`:

- `sceneToGlb({ name, parts, credits })` writes a GLB (glTF 2.0 binary) with no dependencies: one node and one mesh per part, metres, Y up, right-handed. Parts are `box`, `cylinder`, `cone`, `sphere`, `plane` and `trimesh` (used for the terrain grid and for loaded buildings and roads).
- Node and mesh names come from the part id (for example `build/house-1`), so every object keeps a stable name.
- Credits travel in `asset.extras.credits` and `asset.copyright`.
- It writes no colliders, spawn points or cameras of its own. Scene-level `extras` are optional (see `scene.extras` below).
- Tests: structural checks (header, chunk alignment, accessors), colours, transforms, determinism, refusal of bad input, and the official `gltf-validator` reporting no errors and no warnings.

## Facts read from the specs

| Item | What the official page says | Source |
|---|---|---|
| glTF 2.0 coordinates and units | Right-handed, +Y up, +Z forward (front of an asset faces +Z), linear units are metres. | Khronos glTF 2.0 spec page, section on coordinate system |
| glTF `extras` | "Any glTF object MAY have an `extras` property to store arbitrary application-specific data. The type of that property is intentionally unspecified; however, it is RECOMMENDED to use JSON objects." | Khronos spec source, Specification.adoc (line 3718) |
| glTF spec licence | Copyright Khronos Group. A "conditional copyright license to use and reproduce the unmodified Specification for any purpose, without fee or royalty", with no patent or trademark rights granted. Reading and writing the format needs no payment. | Khronos spec source, legal notice |
| Godot import names | `-col`: for a Mesh node, "a child static collision node will be added, using the same geometry", a triangle mesh shape, "slow, but accurate", usually right for level geometry. `-convcol`: a convex shape instead. `-colonly`: "will remove the mesh upon importing and will create a StaticBody3D collision instead"; `-convcolonly` likewise with a convex shape. `-navmesh`: "A mesh node with the `-navmesh` suffix will be converted to a navigation mesh. The original Mesh object will be removed at import-time." Suffixes work with `-`, `$` and `_`, case-insensitive; the import option `nodes/use_node_type_suffixes` switches them off. | Godot docs, `tutorials/assets_pipeline/importing_3d_scenes/node_type_customization.rst`, read from the godot-docs repository (master) on 24 December 2026 |
| Godot docs licence | Docs are CC BY 3.0, attributed to "Juan Linietsky, Ariel Manzur and the Godot community". The engine itself is MIT (plan). | godot-docs README |
| `OMI_physics_shape` | Open Metaverse Interoperability proposal, "Stage 1". Shapes: box, sphere, capsule, cylinder, convex, trimesh. A box has `size` (3 numbers, metres). A node points at a shape through `extensions`. The page I read states no licence of its own; the repository's reports are under the W3C Software and Document License. | OMI gltf-extensions repo |

## Which formats first, for the cheapest broad reach

1. **GLB (already done) is the geometry carrier.** glTF is an open Khronos format that needs no fee to read or write (see the licence row). The plan names Godot and PlayCanvas as targets; Godot's own page above covers its glTF import names. Other engines were not checked.
2. **A small JSON level manifest beside it (this PR).** It holds the things glTF has no standard slot for yet: spawn points with heading and routes, camera views, a short list of solid boxes, a walkable-area outline with the footprints to cut out, and events. Any engine can read JSON with no plug-in. The format is ours and is versioned (`syok-level`, version 1).
3. **Built: the same data as glTF `extras`** on the scene, so one file carries both. `sceneToGlb` takes an optional `scene.extras` (a plain object, refused when JSON would not return it unchanged: NaN, undefined, functions, cycles, arrays) and writes it as `scenes[0].extras`. Without it the file is byte-identical to before (checked with a hash against `main`), and the official `gltf-validator` still reports no errors and no warnings with and without extras.
4. **Built: Godot naming, opt-in.** The **Export for Godot** button (`#export-godot`, next to Export level) writes `<name>.godot.glb` with `src/godotexport.mjs`. The normal Export GLB is unchanged (an e2e step checks that). What the Godot file changes:
   - every shape that belongs to a solid collider of the level manifest (a box, or the height grid) gets the name ending `-col`; nothing else is renamed. `-colonly` is not used because it removes the visible mesh;
   - one extra mesh per walkable area, named `walkable/<id>-navmesh`: a flat triangle mesh of the walkable outline with the footprints cut out (overlapping footprints are fine; the pieces are split so neighbours share whole edges);
   - the level manifest in `scenes[0].extras.syokLevel`.
   Names stay unique (a clash gets `_2`, `_3` before the suffix) and stable (same world, same names; tests compare two runs).
5. **Later and only if asked: `OMI_physics_shape`.** It is still a Stage 1 proposal, so it is not a safe first target.

Unity and Unreal pages were not read in this step, so nothing is claimed about them.

## What `src/levelexport.mjs` does

`levelManifest(world)` returns `{ ok: true, manifest, warnings }` or `{ ok: false, errors }`. `levelFile(world)` returns the JSON text and a file name (`<world-name>.level.json`). Neither throws, and neither changes the world (the tests freeze the world and compare).

| Manifest part | Taken from | Notes |
|---|---|---|
| `spawns` | cast layer (person, vehicle, crowd) | Position, heading (0 = +z, 90 = +x), scale, crowd count, and the walking route and speed when one exists. |
| `cameras` | shoot layer | Position and target of the first keyframe (a default view if none), lens, field of view, near and far. |
| `colliders` | build layer items and loaded buildings | Eight kinds get several oriented boxes (next section); every other kind keeps one box around its solid parts (planes ignored). Roads, ponds and hill markers are not solid. Loaded buildings get a box around their outline, marked `approximate`. A height grid gives a `heightfield` entry (size, cell, lowest and highest point); its heights stay in the GLB mesh. |
| `walkable` | height grid rectangle, or a flat box 5 m around everything when there is no grid | One counter-clockwise outline, `holes` (clockwise footprints of every box that blocks a walker on the ground, every loaded building outline and every pond), `flat`, `agent` (the walker the numbers assume) and, with a height grid, `slope` (see below). This is navmesh-ready input, not a finished navmesh. |
| `events` | events layer | Id, kind, position and a few plain parameters. Route points and library records are left out (routes live on their spawn). |

Stated caps: 500 spawns, 100 cameras, 2000 colliders, 50 walkable areas, 500 holes, 1000 events, 200 points per outline. When a cap is hit the list is cut, `truncated` names it and a warning says so.

Warnings the owner will see in plain words: no cast (no spawn points), no height grid (flat box used), hills or a hill marker (the walkable area is flat, build the real navmesh from the ground in the GLB), a damaged height grid left out, items not understood.

## What `src/godotexport.mjs` does

`godotLevel({ parts, manifest })` returns `{ ok, parts, extras, warnings, counts }` and never throws or changes its input. `triangulateArea(outline, holes, y)` is the navmesh builder: a vertical-slab sweep (cut at every corner and every crossing of two edges, sort the edges inside each slab, keep the gaps where a running winding number is 1), then two triangles per gap, gaps that continue across slabs kept as one piece, vertical sides split where neighbours have corners on them, corners snapped to 1 micrometre. Caps: 4000 outline and footprint points, 60000 triangles; past a cap, or when the area sanity check fails, the navmesh is left out with a warning and the `-col` names are still written. Slopes are not modelled: with hills the mesh is flat at the ground origin height and a warning says so.

## Tests

- `test/godotexport.test.mjs` (11): rectangle, overlapping footprints, diamonds, a footprint touching the edge or poking out, bad input; every template (all 18) gives one navmesh; coverage of sample points is exact (inside the walkable area covered once, anywhere else not at all); no corner lies inside another triangle's edge; names unique and stable; only the name changes; junk input; the file passes `gltf-validator` with zero errors and warnings and carries the manifest and the names.
- `test/glb.test.mjs`: `scene.extras` written, byte-identical without it, refused when not plain JSON, validator clean.
- `test/e2e/godot.mjs`: Export for Godot on the real page (software GL, no network): `-col` names, one `-navmesh`, manifest in the extras, and the normal Export GLB without Godot names or extras.

## Several boxes per kind (`src/colliderkinds.mjs`)

One box around everything is wrong for kinds you walk through or under. Eight kinds now give several boxes, in the object's own frame (the object's `rotationY` turns them). Ids are `col-<layer>/<id>#<n>` for objects with more than one box (single-box objects keep `col-<layer>/<id>`). A box made from a round part (post, column, roof cone) or a roof stand-in is marked `approximate: true`.

| Kind | Boxes | What they are |
|---|---|---|
| arch | 3 | two posts and the lintel; the doorway between the posts is open |
| stairs | steps (8 by default, 30 at most) | one box per step, each from the ground up to its own height |
| bridge | 5 | deck, two rails, two end piers; nothing solid under the span |
| pier | 11 | deck and ten posts |
| gazebo | 9 | floor, six columns, the roof cone as two stacked boxes |
| bus_stop | 7 | glass back, roof, two posts, bench, sign pole and plate |
| swing_set | 7 | top bar, four legs, two seats (the two 3 cm chains are left out) |
| house | 3 | walls box, plus the roof peak as exactly two boxes inside the wall footprint (marked approximate) |

A hole is cut in `walkable` only for a box that blocks a walker on the ground: its top is higher than `stepUp` (0.5 m) and its bottom is lower than the walker's height (1.8 m). So a roof, an arch lintel, or a bridge deck at 2 m or more gives no hole; the arch doorway and the ground under a bridge span stay walkable. Stairs never give a hole (they are climbed). A box that lies inside another blocking box of the same object (pier posts under the deck) adds no hole of its own. The rule uses the box's height above its own object's origin, so an object placed on a hill is judged against its own base.

### Measured against the real shapes

"Real" is the kind's own parts with true cylinder, cone and sphere shapes, tested on a 0.1 m grid of points (`test/support/truth.mjs`, run by `test/colliderkinds.test.mjs`). Volumes are in cubic metres at default parameters. IoU is overlap divided by union, 1.0 being a perfect fit. "Covered" is the share of the real solid that lies inside some box (what a bullet or a body could not pass through without the box knowing).

| Kind | Boxes | Real volume | One box (old) | Several boxes | IoU one box | IoU several | Covered |
|---|---|---|---|---|---|---|---|
| arch | 3 | 16.0 | 36.0 | 16.0 | 0.44 | 1.00 | 100% |
| stairs | 8 | 3.2 | 5.8 | 3.2 | 0.56 | 1.00 | 100% |
| bridge | 5 | 52.8 | 240.0 | 52.8 | 0.22 | 1.00 | 100% |
| pier | 11 | 18.5 | 78.0 | 19.0 | 0.24 | 0.98 | 100% |
| gazebo | 9 | 26.5 | 254.0 | 19.2 | 0.10 | 0.59 | 64% |
| bus_stop | 7 | 0.6 | 20.8 | 0.7 | 0.03 | 0.93 | 100% |
| swing_set | 7 | 0.2 | 9.4 | 0.1 | 0.02 | 0.77 | 77% |
| house | 3 | 196.4 | 500.0 | 199.7 | 0.39 | 0.89 | 95% |

Numbers chosen, and why:

- **House roof, two boxes** at 100% and 40% of the wall footprint, each half the roof's height. Swept 0.6 to 1.0 and 0.3 to 0.6 on the default house: this pair is within 0.001 IoU of the best and covers the most (95%). On a long low house (20 x 6 m, roof 4 m) the fit drops to IoU 0.68, because a round cone over a long house is a poor match for boxes. The roof is always at least 2 m up (the lowest wall is 2 m), so it never blocks a walker; it only matters for cameras and projectiles.
- **Gazebo and swing set are the weakest fits** (IoU 0.59 and 0.77). The gazebo's floor is a round disc and its roof a cone, both overhead or stepped on, and the walker-relevant parts (the six columns) fit. The swing set leaves out its chains.
- Every listed kind fits better with several boxes than with one at three parameter sets (defaults, smallest, large); `test/colliderkinds.test.mjs` fails otherwise and states a minimum coverage per kind.
- **Walker height 1.8 m** against the kinds: an arch lintel starts at 2 m or more (height 2 to 20), a house roof at 2 m or more, a gazebo roof at 2.7 m or more, a bus stop roof at 2.2 m or more, a bridge deck at its `height` (0.5 to 10 m, default 2 m, so a deck lower than 1.8 m blocks walking under it, as it should). A pier deck at its default 1 m blocks walking under it.
- **Radius 0.3 m**: an arch doorway is `width - thickness` wide (default 4 m). It is walkable when that is at least 0.6 m (twice the radius); with the largest thickness (4 m) on the smallest width (2 m) the posts overlap and the doorway is closed. Not measured further.
- **Step-up 0.5 m**: stairs use `stepHeight` 0.1 to 0.5 m, so every stair step in range can be climbed (0.5 m exactly is allowed). The same limit stops the walker dropping off a 1.6 m stair top.

## Slope-aware walkable data (`src/walkgrid.mjs`)

With a height grid, `walkable[0].slope` says which ground triangles can be walked. The triangles are the ones of the GLB ground mesh (`terrainMesh`: quad (i,j) is T0 = (i,j) (i,j+1) (i+1,j) and T1 = (i+1,j) (i,j+1) (i+1,j+1)).

- `maxDegrees`: **45** by default (stated in the manifest). This is my choice, not read from any engine page. `agent.maxSlopeDegrees` repeats it.
- `origin` [x, z] of grid vertex (0,0), `cell`, `cells` [n, n] (n = size - 1), `rows`: n strings of n characters, `'0'` to `'3'`: bit 0 set when T0 is walkable, bit 1 when T1 is. A triangle is walkable when its slope is at most `maxDegrees` and no hole touches it. The hole test is conservative: a triangle that any hole overlaps at all is cut, so the cut edge can sit up to one cell away from a footprint.
- `triangles`: `{ total, walkable, steep, cutByHoles }`. A triangle is counted in `steep` when too steep, and in `cutByHoles` when cut by a hole while otherwise walkable.
- Heights are not repeated: they stay in the GLB mesh and the height grid. `walkableTriangles(terrain, slope, originY)` turns the mask into world triangles (counter-clockwise from above) for a navmesh builder; `cellWalkable(slope, x, z)` answers a point.
- Size: at most 512 x 512 characters (the largest grid is 513 vertices), about 260 KB of JSON.
- Without a height grid there is no `slope` block and the area stays a flat outline with holes.

How the 45 degree limit sits against this editor's own ground (8 seeds, 33 x 33 grid, `createTerrain`): amplitude 2 m, cell 1 m: no triangle over 45 degrees (steepest 36.4); amplitude 5 m: 9.8% over 45 (steepest 61.5); amplitude 20 m: 83% (steepest 82.3). With cell 2 m and amplitude 5 m: none (steepest 42.6). Gentle terrain is fully walkable and hard terrain is mostly cut, which is the point of the limit. Stairs are boxes, not ground, so the limit does not apply to them (their slope runs from 5.7 degrees at 0.1 m by 1 m to 68 degrees at 0.5 m by 0.2 m; the walker climbs them by the 0.5 m step rule).

### Version

`syok-level` stays at **version 1**. Everything new is a new field (`walkable[].agent`, `walkable[].slope`, `approximate` on more boxes) or a finer list (several boxes, ids with `#n`). A version-1 reader that ignores fields it does not know keeps working; one that counted exactly one collider per object would now see more. If a later change removes or renames something, that is the time for version 2.

## "A character walks the level" (`src/levelwalk.mjs`, `test/levelwalk.test.mjs`)

This is the plan's Phase 7 proof shape, done without an engine. **It is a simulation over our exported data, not a real engine run.** It shows that the colliders and the walkable data agree with each other, and it does not show how Godot, Unity or any other engine would treat the same file.

The walker is a point with a radius (0.3 m) and a height (1.8 m), moved in steps of at most 0.15 m (never longer than the radius, so a 5 cm wall cannot be skipped). It reads the manifest and the height grid only. A move is refused as: `outside` (outside the outline), `wall` (the body would enter a collider box), `step` (the feet would rise or drop more than 0.5 m), `steep` (ground triangle over the limit), `hole` (ground triangle cut out). It climbs by standing on a box top no higher than 0.5 m above its feet (stairs), and walks under a box whose bottom is at or above its head.

The test builds a 41 x 41 m level (a 19.8 degree ramp, a plateau, a 59.5 degree ridge, a house, an arch, 8-step stairs, a bridge, a pond) and checks, with an independent verifier written in the test that does not use `levelwalk.mjs`:

- A route of 58.7 m (about 590 steps) crosses the ramp and plateau, goes through the arch doorway, up the stairs to 1.6 m and down, and under the bridge deck. Every recorded position has its body outside every collider box, is inside the outline, and is in a walkable cell (on the ground), and no single move changes the feet height by more than 0.5 m.
- The same route is refused at the arch when the arch is the old single box (the proof that the doorway was solid before).
- Refused at a wall (stops at one radius from the house wall), at a bridge pier, at an arch post (as `hole`, up to a cell early, see above), at the steep ridge (stops at its foot; the same ground with a 70 degree limit is walked), at the pond (`hole`), at a drop off the stair top (`step`), outside the level, and with a bad route or a start inside a box.
- Mutation check done by hand, once: with the wall test removed from the walker, the wall tests fail; with the slope and hole mask removed, the slope and pond tests fail.

## Tests

- `test/levelexport.test.mjs`: 14 unit tests (counts and the house test changed in this step: a house is three boxes now) (shape, spawns and routes, cameras, box maths including rotation, outline direction, terrain, damaged terrain, loaded buildings, events, all ten templates, caps, no mutation and determinism, never throws on junk and on a world that throws when read, file text).
- `test/e2e/level.mjs`: the Export level button on the real page downloads a `.level.json` for the Seaside town, and the Starter 3-camera shoot shows three cameras. Software GL in headless Chrome, no network.

## Not checked

Loaded into a real engine on 24 December 2026: the Godot files from the Seaside town and the Village square were imported with Godot 4.3-stable (official Linux x86_64 binary from the godotengine/godot GitHub release, headless, `--import`, no window, no GPU). Seaside town: 57 `StaticBody3D` with a `CollisionShape3D` holding a `ConcavePolygonShape3D` (one per `-col` shape, 57 written), the 61 visible meshes of the plain file all still there, and one `NavigationRegion3D` with 103 polygons (103 triangles written) in place of the `-navmesh` mesh. A path query (`NavigationServer3D.map_get_path`) from one corner to the opposite corner returned 52 points ending at the goal on the Seaside town and 48 on the Village square; sampled along every segment, no point was inside a footprint or outside the outline. The same query failed to reach the goal before the T-junction fix (2 points), which is why the sides are split.

- Only Godot 4.3 was tried. Other versions were not.
- Seen in 4.3: node names lose the `-col` ending after import, and `/` in a name becomes `_` (`build/house-1#0` became `build_house-1#0`). Not tested: whether two different names could collide after that change (a name with `/` and the same name with `_`).
- A character walking the level (the Phase 7 proof) was not done. Collisions were checked only by their presence and shape type, not by moving a body into them. The import produced no errors in the command output; the leaked-resource lines Godot prints at exit when a script quits were seen and are not about the files.
- Collision uses the visible mesh (`-col`), so a house is solid up to its roof peak and a bridge or arch is solid wherever its mesh is; the box-only limits of the manifest's `colliders` do not apply to the Godot file, but a mesh made only of planes (roads) is left without collision on purpose.
- When a world has a height grid, its collider is written as the ground mesh with `-col` (a triangle mesh), not as a Godot heightmap shape. The two imported test worlds have no height grid, so this was not seen in Godot.
- The navmesh is an outline-and-footprints mesh at one height. It was not baked by Godot's own tools, and agent size, slopes and steps are not considered.
- Every other limit of the level manifest (one box per object in the manifest, only the first height grid, slopes not in `walkable`) still stands.
- Unity and Unreal import behaviour and licences were not read. Godot's docs and engine licences were taken from the earlier notes above; this step re-read only the suffix page.

- The manifest has never been loaded into a real engine. The walk above is a simulation over our own data with my own rules (radius, height, step-up, 45 degrees); no engine page was read for its agent defaults, and no navmesh library was run on this data.
- Several boxes are still boxes: round things (gazebo floor, columns, house roof cone) are approximate, the swing set chains are missing, and the house roof is two boxes at most. Only the eight listed kinds were changed; shops, warehouses and the other kinds still use one box (a shop awning, for example, is inside its box).
- The hole cut is conservative by up to one cell, so a walker is refused a cell before some footprints. The slope mask uses the triangle planes of the GLB mesh; a navmesh built by an engine with its own agent radius will differ.
- Holes are in the ground plane only. An object placed on a hill uses its own origin as ground for the "blocks a walker" rule.
- The walkable mask exists for the first height grid only. Only the first height grid is used when a world has more than one.
- Stairs are climbable by the walker but are not part of the ground mask as a surface; a navmesh builder must read the step boxes. A bridge deck above 1.8 m is not reachable from the ground (the plan's road ramps are not modelled).
- Unity and Unreal import behaviour and licences were not read.
