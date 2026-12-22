# Phase 7: game level export (first step)

Written 23 December 2026. Everything below was read from the master plan and the code in this repo, or from the official pages named in "Facts read from the specs". Anything not read is listed under "Not checked".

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
- It does not write colliders, spawn points, cameras or any scene-level `extras`.
- Tests: structural checks (header, chunk alignment, accessors), colours, transforms, determinism, refusal of bad input, and the official `gltf-validator` reporting no errors and no warnings.

## Facts read from the specs

| Item | What the official page says | Source |
|---|---|---|
| glTF 2.0 coordinates and units | Right-handed, +Y up, +Z forward (front of an asset faces +Z), linear units are metres. | Khronos glTF 2.0 spec page, section on coordinate system |
| glTF `extras` | "Any glTF object MAY have an `extras` property to store arbitrary application-specific data. The type of that property is intentionally unspecified; however, it is RECOMMENDED to use JSON objects." | Khronos spec source, Specification.adoc (line 3718) |
| glTF spec licence | Copyright Khronos Group. A "conditional copyright license to use and reproduce the unmodified Specification for any purpose, without fee or royalty", with no patent or trademark rights granted. Reading and writing the format needs no payment. | Khronos spec source, legal notice |
| Godot import names | A mesh node name ending `-col` gets a child static triangle-mesh collision shape; `-convcol` a convex one; `-colonly` / `-convcolonly` keep only the collision and drop the visible mesh; `-navmesh` turns a mesh node into a navigation mesh. | Godot docs, node type customisation page (source file in godot-docs) |
| Godot docs licence | Docs are CC BY 3.0, attributed to "Juan Linietsky, Ariel Manzur and the Godot community". The engine itself is MIT (plan). | godot-docs README |
| `OMI_physics_shape` | Open Metaverse Interoperability proposal, "Stage 1". Shapes: box, sphere, capsule, cylinder, convex, trimesh. A box has `size` (3 numbers, metres). A node points at a shape through `extensions`. The page I read states no licence of its own; the repository's reports are under the W3C Software and Document License. | OMI gltf-extensions repo |

## Which formats first, for the cheapest broad reach

1. **GLB (already done) is the geometry carrier.** glTF is an open Khronos format that needs no fee to read or write (see the licence row). The plan names Godot and PlayCanvas as targets; Godot's own page above covers its glTF import names. Other engines were not checked.
2. **A small JSON level manifest beside it (this PR).** It holds the things glTF has no standard slot for yet: spawn points with heading and routes, camera views, a short list of solid boxes, a walkable-area outline with the footprints to cut out, and events. Any engine can read JSON with no plug-in. The format is ours and is versioned (`syok-level`, version 1).
3. **Next, not built here: the same data as glTF `extras`** on the scene node, so one file carries both. This is allowed by the spec text above and breaks no validator. It needs a small additive change to `sceneToGlb` (an optional `scene.extras`).
4. **Next, not built here: Godot naming.** Writing node names with `-col` or `-colonly` and a `-navmesh` mesh would let Godot build collisions on import with no plug-in. It changes node names in the GLB, so it should be an opt-in "Godot" export choice, not the default.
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

## Tests

- `test/levelexport.test.mjs`: 14 unit tests (shape, spawns and routes, cameras, box maths including rotation, outline direction, terrain, damaged terrain, loaded buildings, events, all ten templates, caps, no mutation and determinism, never throws on junk and on a world that throws when read, file text).
- `test/e2e/level.mjs`: the Export level button on the real page downloads a `.level.json` for the Seaside town, and the Starter 3-camera shoot shows three cameras. Software GL in headless Chrome, no network.

## Not checked

- The manifest has never been loaded into a real engine. The "character walking the level" proof is still to do.
- Box colliders are one box per object. Houses use a box around walls and roof, so a pitched roof is solid up to its peak; objects such as the pier, stairs, arch and bridge rails are boxes around their whole extent, so an arch is a solid block, not a doorway. A later step should use several boxes per kind.
- Slopes are not in `walkable`.
- Unity and Unreal import behaviour and licences were not read.
- Only the first height grid is used when a world has more than one.
