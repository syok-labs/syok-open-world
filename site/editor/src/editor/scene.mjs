// Scene builder: world -> plain scene description. No three.js import, no DOM.
// Output is JSON-safe and deterministic: layers in fixed order, items in world order, parts in kind order.
// Each world item becomes one mesh per part of its kind (src/kinds.mjs), placed at the item's
// position and turned by its rotationY (degrees, around the up axis; default 0).
// A cast person becomes one mesh per part of its figure (src/look.mjs), torso first. With a valid `face` (src/face.mjs) the simple head is
// left out and mesh #1 is a head of type 'head' ({ ..., size: fallback box, scale: [s,s,s], face: full settings }); the page fills the head in from the GNM model when it is loaded.
// A mesh is { key, layer, id, kind, type, size, position, rotation, scale, colour, label, selected }:
//   type is one of box|cylinder|cone|sphere|plane (or terrain, or trimesh for a loaded building or road, with a `trimesh` mesh), size is the full extent on each axis
//   (cylinder/cone/sphere: diameter, height, diameter; plane: [w,0,d]); rotation is Euler degrees.
// The meshes of a parametric kind and the height grid also carry `item` (the same object for all meshes of one item), for detailed drawing
// (richdraw.mjs): { id, layer, kind, params (clamped; height grid: { size, cell, heights, materials }), material?, position, rotationY, scale }.
import { shapedGround, standY } from '../walkgrid.mjs';
import { isDigItem, validateDigItem, digSurface, ROCK_COLOUR } from '../dig.mjs';
import { LAYERS } from '../world.mjs';
import { buildKind, clampParams } from '../kinds.mjs';
import { isAnimalKind } from '../kinds-animals.mjs';
import { validateTerrain, paintedMesh, heightRange, MATERIAL_COLOURS, MATERIALS, TERRAIN_KIND } from '../terrain.mjs';
import { photoWanted, photoKey } from '../groundphoto.mjs';
import { skyView, longViewAir } from '../sky.mjs';
import { ROUTE_POINT, ROUTE_SPEED, personLook } from './shoot-panel.mjs';
import { castLooks, figureParts, figureScale } from '../look.mjs';
import { validateFace, makeFace, headPlacement, headBoxCentre, headGlbParts } from '../face.mjs';
import { materialFor } from '../materials.mjs';
import { SPLAT_KIND } from '../splatlayer.mjs';
import { isMapItem, checkMapItem, mapItemMesh, decodeArea, DEFAULT_COLOURS, AREA_COLOURS, ROOF_COLOUR } from '../mapitems.mjs';
import { pavementRings, stripRing } from '../areamesh.mjs';
import { isActionRow } from '../actions.mjs';
import { isModelItem } from '../glbimport.mjs';
import { isEffectItem } from '../effects.mjs';
import { keepOut, blockerIndex } from '../groundcover.mjs';
import { picturesOf } from '../assetsurfaces.mjs';
import { isBuilding } from '../sitefit.mjs';
import { worldFronts, forecourts } from '../frontscene.mjs';

// Used only for items whose kind is not a parametric kind (for example the terrain grid or an unknown name).
function fallbackShape(item) {
  if (item.kind === 'ground') return { type: 'plane', size: [50, 0, 50] };
  if (item.kind === 'heightgrid' && Number.isFinite(item.size) && Number.isFinite(item.cell) && item.size > 0 && item.cell > 0) {
    const e = (item.size - 1) * item.cell;
    return { type: 'plane', size: [e, 0, e] };
  }
  return { type: 'box', size: [1, 1, 1] };
}

// Colour shows where a fallback item came from (its label). Parametric parts keep their own colours.
export const LABEL_COLOURS = { captured: '#3a86ff', map_data: '#2a9d8f', generated: '#f4a261', hand_made: '#b0b0b0' };
export const SELECTED_COLOUR = '#ff2d55';

// Loaded items do not change between redraws, so their meshes are kept (keyed by the item's exact content). The same arrays come back
// for an unchanged item, which lets the page keep its GPU geometry too.
const MESH_CACHE_LIMIT = 8000;
const meshCache = new Map();
function cachedMesh(item, context) {
  const key = context ? `${JSON.stringify(item)}|${context.stamp}` : JSON.stringify(item);
  let m = meshCache.get(key);
  if (!m) { m = mapItemMesh(item, context); if (meshCache.size >= MESH_CACHE_LIMIT) meshCache.delete(meshCache.keys().next().value); meshCache.set(key, m); }
  return m;
}
// What the loaded map's water, green and pavements are drawn from (they save only outlines): the ground as it is now, the water, and
// for pavements the roads and buildings. `stamp` changes when any of those do, so a built surface is kept only while it still fits.
const stampOf = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0; return `${text.length}:${h}`; };
function areaContext(world, fronts) {
  const list = (layer) => world.layers[layer].items;
  const terrain = list('ground').find((i) => i.kind === TERRAIN_KIND && !validateTerrain(i)) ?? null;
  const areas = list('ground').filter((i) => i.kind === 'area' && !checkMapItem(i));
  const minus = areas.filter((i) => i.cover === 'water').flatMap((i) => { const a = decodeArea(i); return [...a.rings, ...a.lines.map((l) => stripRing(l.pts, l.half))]; });
  let pavement = [], streets = '';
  if (areas.some((i) => i.cover === 'pavement')) {
    const at = (it, p) => [it.position[0] + p[0], it.position[2] + p[p.length - 1]];
    const roads = list('ground').filter((i) => i.kind === 'ribbon' && i.label === 'map_data' && !checkMapItem(i));
    const buildings = list('build').filter((i) => i.kind === 'extrusion' && !checkMapItem(i));
    const ways = roads.map((r) => ({ pts: r.path.map((p) => at(r, p)), width: r.width, roadClass: r.roadClass }));
    pavement = pavementRings(ways,
      { buildings: buildings.map((b) => b.ring.map((p) => at(b, p))), water: minus }, blockerIndex).rings;
    const courts = forecourts(fronts, ways);   // in front of the shops, off the roads
    pavement.push(...courts);
    streets = JSON.stringify([roads, buildings, courts]);
  }
  const stamp = stampOf(JSON.stringify([terrain && [terrain.position, terrain.cell, terrain.heights], minus]) + streets);
  return { terrain, minus, pavement, stamp };
}
// the material preset of a thing drawn as one triangle mesh (a rock block, a loaded building)
// a guessed pitched roof is its own colour: per corner, what the walls' colour is multiplied by to give it (in the light's own numbers)
const toLight = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), toScreen = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const lightOf = (hex) => [1, 3, 5].map((i) => toLight(parseInt(hex.slice(i, i + 2), 16) / 255));
function roofTint(mesh, walls) {
  if (!mesh.slopes || !/^#[0-9a-fA-F]{6}$/.test(walls)) return {};
  const w = lightOf(walls), k = lightOf(ROOF_COLOUR).map((v, i) => Math.min(1, v / Math.max(w[i], 1e-3)));
  const tint = new Array(mesh.positions.length).fill(1);
  for (const n of mesh.slopes) tint.splice(n * 3, 3, ...k);
  return { tint };
}
const surfaceOf = (item) => { const m = materialFor(item.material); return m ? { material: { name: m.name, roughness: m.roughness, metalness: m.metalness } } : {}; };
const PANE_COLOUR = '#9fd3e6', DARK_PANE = '#4d6f80';
const r6 = (n) => { const v = Math.round(n * 1e6) / 1e6; return v === 0 ? 0 : v; };

export function buildScene(world, selected = null) {
  const meshes = [];
  const looks = castLooks(world.layers.cast.items), ground = shapedGround(world);
  let under;  // what the map's areas are drawn from, worked out once when there is one
  let keep;   // what stands on the ground, in world places: the Look grows no grass there (../groundcover.mjs)
  let air = 1;
  const fronts = worldFronts(world);   // the windows, doors and shops of the map's buildings; a building's mesh says which front is its own
  for (const layerName of LAYERS) {
    const layer = world.layers[layerName];
    for (const item of layer.items) {
      if (layerName === 'ground' && item.kind === SPLAT_KIND) continue; // a captured splat is drawn by the Captured panel (Spark), not as a shape
      if (layerName === 'events' && (item.kind === ROUTE_POINT || item.kind === ROUTE_SPEED)) continue; // route data, not a shape (Shoot panel draws it)
      if (layerName === 'events' && typeof item.kind === 'string' && item.kind.startsWith('sound_')) continue; // a text cue (Sound panel), not a shape
      if (layerName === 'events' && isActionRow(item)) continue; // a written action (people rows), not a shape
      if (layerName === 'events' && isEffectItem(item)) continue; // particles, drawn by the page (effects-view.js), not a shape
      if (isModelItem(item)) continue; // an imported model is drawn by the GLB import panel
      const isSel = !!selected && selected.layer === layerName && selected.id === item.id;
      const label = item.label ?? layer.label;
      const stored = Array.isArray(item.position) && item.position.length === 3 && item.position.every(Number.isFinite) ? item.position : [0, 0, 0];
      const base = layerName === 'cast' ? [stored[0], standY(ground, stored), stored[2]] : stored;   // the cast stands on what is under it
      // an animal in the cast is turned by its heading and sized by its scale, like a person
      const animal = layerName === 'cast' && isAnimalKind(item.kind);
      const turn = animal ? item.heading : item.rotationY, k = animal && item.scale > 0 ? item.scale : 1;
      const rotY = Number.isFinite(turn) ? turn : 0;
      const rad = (rotY * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
      if (item.kind === TERRAIN_KIND && !validateTerrain(item)) {
        // A valid height grid is one displaced mesh; the page and the GLB export build it with terrainMesh().
        const e = (item.size - 1) * item.cell, range = heightRange(item);
        air = Math.min(air, longViewAir(e, range.max - range.min, label === 'map_data'));   // a mountain, a district or any place from map data is seen from far away: thinner haze (sky.mjs)
        meshes.push({
          key: `${layerName}/${item.id}#0`, layer: layerName, id: item.id, kind: item.kind, type: 'terrain', size: [e, 0, e],
          position: [r6(base[0]), r6(base[1]), r6(base[2])], rotation: [0, 0, 0], scale: [1, 1, 1], colour: MATERIAL_COLOURS[0], label, selected: isSel,
          terrain: { size: item.size, cell: item.cell, heights: item.heights, materials: item.materials },
          ...(label === 'map_data' && photoWanted(world) ? { photo: photoKey(world.place) } : {}),   // the Dutch aerial photo (../groundphoto.mjs)
          item: { id: item.id, layer: layerName, kind: item.kind, params: { size: item.size, cell: item.cell, heights: item.heights, materials: item.materials, keep: keep ??= keepOut(world) },
            position: [r6(base[0]), r6(base[1]), r6(base[2])], rotationY: 0, scale: 1 },
        });
        continue;
      }
      if (layerName === 'cast' && item.kind === 'person') {
        const faced = item.face !== undefined && !validateFace(item.face);
        const { look, face } = personLook(faced ? item : { ...item, face: undefined }, looks.get(item.id));
        const k = (Number.isFinite(item.scale) && item.scale > 0 ? item.scale : 1) * figureScale(look);
        const h = Number.isFinite(item.heading) ? ((item.heading % 360) + 360) % 360 : 0, hc = Math.cos((h * Math.PI) / 180), hs = Math.sin((h * Math.PI) / 180);
        const list = figureParts(look, { realHead: faced }).map(({ shape, size, offset: [x, y, z], tilt, colour }) => ({
          type: shape, size: size.map((v) => r6(v * k)), position: [r6(base[0] + (x * hc + z * hs) * k), r6(base[1] + y * k), r6(base[2] + (z * hc - x * hs) * k)],
          rotation: [0, r6(h), tilt], scale: [1, 1, 1], colour }));
        if (faced) {
          const hp = headPlacement({ ...item, position: base }), full = makeFace(face);
          list.splice(1, 0, { type: 'head', size: [0.26, 0.34, 0.3].map((v) => r6(v * hp.scale)), position: hp.position.map(r6), rotation: [0, r6(h), 0], scale: [hp.scale, hp.scale, hp.scale], colour: full.skin, face: full });
        }
        list.forEach((m, n) => meshes.push({ key: `${layerName}/${item.id}#${n}`, layer: layerName, id: item.id, kind: item.kind, ...m, colour: isSel ? SELECTED_COLOUR : m.colour, label, selected: isSel }));
        continue;
      }
      if (isDigItem(item) && !validateDigItem(item)) {
        // A rock block (src/dig.mjs): its surface as one triangle mesh, turned as the block is turned.
        const mesh = digSurface(item);
        if (mesh.indices.length) meshes.push({
          key: `${layerName}/${item.id}#0`, layer: layerName, id: item.id, kind: item.kind, type: 'trimesh', size: [...item.size],
          position: [r6(base[0]), r6(base[1]), r6(base[2])], rotation: [0, r6(item.rotationY ?? 0), 0], scale: [1, 1, 1],
          colour: isSel ? SELECTED_COLOUR : (materialFor(item.material)?.colour ?? ROCK_COLOUR), label, selected: isSel, flat: true, ...surfaceOf(item),
          trimesh: { positions: mesh.positions, normals: mesh.normals, indices: mesh.indices },
        });
        continue;
      }
      if (isMapItem(item) && !checkMapItem(item)) {
        // A loaded building or road: one triangle mesh, drawn by the page and written to the GLB as a trimesh.
        const mesh = cachedMesh(item, item.kind === 'area' ? (under ??= areaContext(world, fronts)) : null);
        if (!mesh.indices.length) continue;   // an outline that covers no ground
        const own = materialFor(item.material)?.colour ?? item.colour ?? (item.kind === 'area' ? AREA_COLOURS[item.cover] : DEFAULT_COLOURS[item.kind]);
        const front = item.kind === 'extrusion' ? fronts?.index[item.id] : undefined;
        meshes.push({
          key: `${layerName}/${item.id}#0`, layer: layerName, id: item.id, kind: item.kind, type: 'trimesh', size: [1, 1, 1],
          position: [r6(base[0]), r6(base[1]), r6(base[2])], rotation: [0, 0, 0], scale: [1, 1, 1],
          colour: isSel ? SELECTED_COLOUR : own, label, selected: isSel, ...surfaceOf(item), ...(item.kind === 'area' ? { cover: item.cover, ...(label === 'map_data' && photoWanted(world) ? { photo: photoKey(world.place) } : {}) } : {}), ...(front === undefined ? {} : { front }),
          trimesh: { positions: mesh.positions, normals: mesh.normals, indices: mesh.indices, ...(mesh.uvs ? { uvs: mesh.uvs } : {}), ...roofTint(mesh, own) },
        });
        continue;
      }
      let parts = null, whole = null;
      try { parts = buildKind(item.kind, item.params); } catch { parts = null; }
      if (parts) whole = { id: item.id, layer: layerName, kind: item.kind, params: clampParams(item.kind, item.params), ...(item.material ? { material: item.material } : {}),
        position: [r6(base[0]), r6(base[1]), r6(base[2])], rotationY: r6(rotY), scale: k };
      if (!parts) {
        const f = fallbackShape(item);
        parts = [{ shape: f.type, size: f.size, offset: [0, f.type === 'plane' ? 0 : f.size[1] / 2, 0], colour: LABEL_COLOURS[label] }];
      }
      // A preset replaces the colour and adds roughness and metalness. On a building it takes the walls and what is painted like them;
      // the roof, the door, the trim and the panes keep their own look, as in the film look (../buildsurfaces.mjs).
      const preset = materialFor(item.material), building = !!preset && isBuilding(item), walls = building ? parts[0]?.colour : null;
      parts.forEach((p, n) => {
        const mat = preset && (!building || p.colour === walls) ? preset : null;
        // glass walls: the panes are made darker, or they could not be told from the wall
        const own = building && preset.name === 'glass' && p.colour === PANE_COLOUR ? DARK_PANE : p.colour;
        const [ox, oy, oz] = p.offset.map((v) => v * k);
        meshes.push({
          key: `${layerName}/${item.id}#${n}`,
          layer: layerName,
          id: item.id,
          kind: item.kind,
          type: p.shape,
          size: k === 1 ? [...p.size] : p.size.map((v) => r6(v * k)),
          // three.js rotation about +Y: x' = x cos + z sin, z' = -x sin + z cos
          position: [r6(base[0] + ox * c + oz * s), r6(base[1] + oy), r6(base[2] - ox * s + oz * c)],
          rotation: [0, r6(rotY), 0],
          scale: [1, 1, 1],
          colour: isSel ? SELECTED_COLOUR : (mat ? mat.colour : own),
          ...(p.ceiling ? { ceiling: true } : {}),
          label,
          selected: isSel,
          ...(mat ? { material: { name: mat.name, roughness: mat.roughness, metalness: mat.metalness } } : {}),
          ...(whole ? { item: whole } : {}),
        });
      });
    }
  }
  // free materials (../assetsurfaces.mjs): every mesh of a thing that names one carries the names
  for (const layer of ['ground', 'build']) for (const item of world.layers[layer].items) {
    const pictures = picturesOf(item);
    if (pictures) for (const m of meshes) if (m.layer === layer && m.id === item.id) { m.pictures = pictures; if (m.item) m.item.pictures = pictures; }
  }
  const rays = world.finish?.rays;   // the Look's sun rays, only when the world sets their strength
  return { name: world.name, sky: { ...skyView(world.sky, air), ...(rays === undefined ? {} : { rays }) }, meshes, ...(fronts ? { fronts } : {}) };
}

// Scene -> parts for src/glb.mjs sceneToGlb. Round shapes use a unit shape (radius 0.5, height 1) stretched by size,
// so ellipsoids and cones come out the same as on screen.
// Head meshes need the model data, which the page loads on demand: pass `headPieces(face)` that returns the pieces from
// buildHeadMesh (src/face.mjs), or null when the model is not loaded; a head without pieces is exported as its plain box.
export function sceneToGlbParts(scene, headPieces = null) {
  return scene.meshes.flatMap((m) => {
    if (m.type === 'head') {
      const pieces = headPieces ? headPieces(m.face) : null;
      if (pieces) return headGlbParts(pieces, { id: m.key, position: m.position, rotationY: m.rotation[1], scale: m.scale[0] });
      return [{ id: m.key, kind: 'box', position: headBoxCentre({ position: m.position, rotationY: m.rotation[1], scale: m.scale[0] }), rotation: [...m.rotation], size: [...m.size], color: m.colour }];
    }
    if (m.type === 'terrain') {
      const t = m.terrain, mesh = paintedMesh({ kind: TERRAIN_KIND, ...t });
      return mesh.groups.map((g) => ({ id: `${m.key}/${MATERIALS[g.material]}`, kind: 'trimesh', position: [...m.position], positions: mesh.positions, normals: mesh.normals, indices: g.indices, color: MATERIAL_COLOURS[g.material], roughness: 0.95 }));
    }
    if (m.type === 'trimesh') return [{ id: m.key, kind: 'trimesh', position: [...m.position], ...(m.rotation?.some((v) => v) ? { rotation: [...m.rotation] } : {}), positions: m.trimesh.positions, normals: m.trimesh.normals, indices: m.trimesh.indices, ...(m.trimesh.tint ? { colours: m.trimesh.tint.map((v) => r6(toScreen(v))) } : {}), color: m.colour, roughness: 0.9 }];
    if (m.ceiling) {   // the same one face that looks down as on screen
      const a = (m.rotation[1] * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), hw = m.size[0] / 2, hd = m.size[2] / 2;
      const positions = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].flatMap(([x, z]) => [r6(x * c + z * s), 0, r6(-x * s + z * c)]);
      return [{ id: m.key, kind: 'trimesh', position: [...m.position], positions, normals: [0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0], indices: [0, 1, 2, 0, 2, 3], color: m.colour, roughness: 0.95 }];
    }
    const part = { id: m.key, kind: m.type, position: [...m.position], rotation: [...m.rotation], color: m.colour };
    if (m.material) { part.roughness = m.material.roughness; part.metallic = m.material.metalness; }
    if (m.type === 'box' || m.type === 'plane') part.size = [...m.size];
    else { part.radius = 0.5; part.height = 1; part.scale = [...m.size]; }
    return [part];
  });
}

// True when the scene has at least one head to draw (so the page knows it must load the model).
export const sceneHasHeads = (scene) => scene.meshes.some((m) => m.type === 'head');
