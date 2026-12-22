// Scene builder: world -> plain scene description. No three.js import, no DOM.
// Output is JSON-safe and deterministic: layers in fixed order, items in world order, parts in kind order.
// Each world item becomes one mesh per part of its kind (src/kinds.mjs), placed at the item's
// position and turned by its rotationY (degrees, around the up axis; default 0).
// A mesh is { key, layer, id, kind, type, size, position, rotation, scale, colour, label, selected }:
//   type is one of box|cylinder|cone|sphere|plane, size is the full extent on each axis
//   (cylinder/cone/sphere: diameter, height, diameter; plane: [w,0,d]); rotation is Euler degrees.
import { LAYERS } from '../world.mjs';
import { buildKind } from '../kinds.mjs';
import { validateTerrain, terrainMesh, MATERIAL_COLOURS, MATERIALS, TERRAIN_KIND } from '../terrain.mjs';
import { skyView } from '../sky.mjs';
import { ROUTE_POINT, ROUTE_SPEED } from './shoot-panel.mjs';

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

const r6 = (n) => { const v = Math.round(n * 1e6) / 1e6; return v === 0 ? 0 : v; };

export function buildScene(world, selected = null) {
  const meshes = [];
  for (const layerName of LAYERS) {
    const layer = world.layers[layerName];
    for (const item of layer.items) {
      if (layerName === 'events' && (item.kind === ROUTE_POINT || item.kind === ROUTE_SPEED)) continue; // route data, not a shape (Shoot panel draws it)
      const isSel = !!selected && selected.layer === layerName && selected.id === item.id;
      const label = item.label ?? layer.label;
      const base = Array.isArray(item.position) && item.position.length === 3 && item.position.every(Number.isFinite) ? item.position : [0, 0, 0];
      const rotY = Number.isFinite(item.rotationY) ? item.rotationY : 0;
      const rad = (rotY * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
      if (item.kind === TERRAIN_KIND && !validateTerrain(item)) {
        // A valid height grid is one displaced mesh; the page and the GLB export build it with terrainMesh().
        const e = (item.size - 1) * item.cell;
        meshes.push({
          key: `${layerName}/${item.id}#0`, layer: layerName, id: item.id, kind: item.kind, type: 'terrain', size: [e, 0, e],
          position: [r6(base[0]), r6(base[1]), r6(base[2])], rotation: [0, 0, 0], scale: [1, 1, 1], colour: MATERIAL_COLOURS[0], label, selected: isSel,
          terrain: { size: item.size, cell: item.cell, heights: item.heights, materials: item.materials },
        });
        continue;
      }
      let parts = null;
      try { parts = buildKind(item.kind, item.params); } catch { parts = null; }
      if (!parts) {
        const f = fallbackShape(item);
        parts = [{ shape: f.type, size: f.size, offset: [0, f.type === 'plane' ? 0 : f.size[1] / 2, 0], colour: LABEL_COLOURS[label] }];
      }
      parts.forEach((p, n) => {
        const [ox, oy, oz] = p.offset;
        meshes.push({
          key: `${layerName}/${item.id}#${n}`,
          layer: layerName,
          id: item.id,
          kind: item.kind,
          type: p.shape,
          size: [...p.size],
          // three.js rotation about +Y: x' = x cos + z sin, z' = -x sin + z cos
          position: [r6(base[0] + ox * c + oz * s), r6(base[1] + oy), r6(base[2] - ox * s + oz * c)],
          rotation: [0, r6(rotY), 0],
          scale: [1, 1, 1],
          colour: isSel ? SELECTED_COLOUR : p.colour,
          label,
          selected: isSel,
        });
      });
    }
  }
  return { name: world.name, sky: skyView(world.sky), meshes };
}

// Scene -> parts for src/glb.mjs sceneToGlb. Round shapes use a unit shape (radius 0.5, height 1) stretched by size,
// so ellipsoids and cones come out the same as on screen.
export function sceneToGlbParts(scene) {
  return scene.meshes.flatMap((m) => {
    if (m.type === 'terrain') {
      const t = m.terrain, mesh = terrainMesh({ kind: TERRAIN_KIND, ...t });
      return mesh.groups.map((g) => ({ id: `${m.key}/${MATERIALS[g.material]}`, kind: 'trimesh', position: [...m.position], positions: mesh.positions, normals: mesh.normals, indices: g.indices, color: MATERIAL_COLOURS[g.material], roughness: 0.95 }));
    }
    const part = { id: m.key, kind: m.type, position: [...m.position], rotation: [...m.rotation], color: m.colour };
    if (m.type === 'box' || m.type === 'plane') part.size = [...m.size];
    else { part.radius = 0.5; part.height = 1; part.scale = [...m.size]; }
    return [part];
  });
}
