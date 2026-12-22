// Scene builder: world -> plain scene description. No three.js import.
// Output is JSON-safe and deterministic: layers in fixed order, items in world order.
import { LAYERS } from '../world.mjs';

const KIND_TYPES = {
  building: { type: 'box', size: [4, 6, 4] },
  house: { type: 'box', size: [3, 3, 3] },
  tower: { type: 'cylinder', size: [1.5, 8, 1.5] },
  lighthouse: { type: 'cylinder', size: [1.2, 9, 1.2] },
  tree: { type: 'cone', size: [1.2, 3, 1.2] },
  rock: { type: 'sphere', size: [1, 1, 1] },
  boat: { type: 'box', size: [1.5, 0.6, 4] },
  ground: { type: 'plane', size: [50, 0.1, 50] },
};
const DEFAULT_SHAPE = { type: 'box', size: [1, 1, 1] };

// Colour shows where an item came from (its label).
export const LABEL_COLOURS = { captured: '#3a86ff', map_data: '#2a9d8f', generated: '#f4a261', hand_made: '#b0b0b0' };
export const SELECTED_COLOUR = '#ff2d55';

export function buildScene(world, selected = null) {
  const meshes = [];
  for (const layerName of LAYERS) {
    const layer = world.layers[layerName];
    for (const item of layer.items) {
      const shape = KIND_TYPES[item.kind] ?? DEFAULT_SHAPE;
      const isSel = !!selected && selected.layer === layerName && selected.id === item.id;
      const label = item.label ?? layer.label;
      meshes.push({
        key: `${layerName}/${item.id}`,
        layer: layerName,
        id: item.id,
        kind: item.kind,
        type: shape.type,
        size: [...shape.size],
        position: [...(item.position ?? [0, 0, 0])],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        colour: isSel ? SELECTED_COLOUR : LABEL_COLOURS[label],
        label,
        selected: isSel,
      });
    }
  }
  return { name: world.name, meshes };
}
