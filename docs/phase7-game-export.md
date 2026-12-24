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
| `colliders` | build layer items and loaded buildings | One oriented box per object, from the solid parts of its kind (planes ignored). Roads, bridges, ponds and hill markers are not solid. Loaded buildings get a box around their outline, marked `approximate`. A height grid gives a `heightfield` entry (size, cell, lowest and highest point); its heights stay in the GLB mesh. |
| `walkable` | height grid rectangle, or a flat box 5 m around everything when there is no grid | One counter-clockwise outline, `holes` (clockwise footprints of every box, every loaded building outline and every pond) and `flat`. This is navmesh-ready input, not a finished navmesh. |
| `events` | events layer | Id, kind, position and a few plain parameters. Route points and library records are left out (routes live on their spawn). |

Stated caps: 500 spawns, 100 cameras, 2000 colliders, 50 walkable areas, 500 holes, 1000 events, 200 points per outline. When a cap is hit the list is cut, `truncated` names it and a warning says so.

Warnings the owner will see in plain words: no cast (no spawn points), no height grid (flat box used), hills or a hill marker (the walkable area is flat, build the real navmesh from the ground in the GLB), a damaged height grid left out, items not understood.

## What `src/godotexport.mjs` does

`godotLevel({ parts, manifest })` returns `{ ok, parts, extras, warnings, counts }` and never throws or changes its input. `triangulateArea(outline, holes, y)` is the navmesh builder: a vertical-slab sweep (cut at every corner and every crossing of two edges, sort the edges inside each slab, keep the gaps where a running winding number is 1), then two triangles per gap, gaps that continue across slabs kept as one piece, vertical sides split where neighbours have corners on them, corners snapped to 1 micrometre. Caps: 4000 outline and footprint points, 60000 triangles; past a cap, or when the area sanity check fails, the navmesh is left out with a warning and the `-col` names are still written. Slopes are not modelled: with hills the mesh is flat at the ground origin height and a warning says so.

## Tests

- `test/godotexport.test.mjs` (11): rectangle, overlapping footprints, diamonds, a footprint touching the edge or poking out, bad input; every template (all 18) gives one navmesh; coverage of sample points is exact (inside the walkable area covered once, anywhere else not at all); no corner lies inside another triangle's edge; names unique and stable; only the name changes; junk input; the file passes `gltf-validator` with zero errors and warnings and carries the manifest and the names.
- `test/glb.test.mjs`: `scene.extras` written, byte-identical without it, refused when not plain JSON, validator clean.
- `test/e2e/godot.mjs`: Export for Godot on the real page (software GL, no network): `-col` names, one `-navmesh`, manifest in the extras, and the normal Export GLB without Godot names or extras.
- `test/levelexport.test.mjs`: 14 unit tests (shape, spawns and routes, cameras, box maths including rotation, outline direction, terrain, damaged terrain, loaded buildings, events, all ten templates, caps, no mutation and determinism, never throws on junk and on a world that throws when read, file text).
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
