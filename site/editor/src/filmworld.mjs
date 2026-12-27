// Director defaults for four kinds of film world. Which kind a world is, is read from what stands in it; when it is not clearly one of the four,
// nothing changes. Each default is written as: what, why, and when to change it. What the person says always wins.
// Pure: no DOM, no network, no model.
import { FURNITURE_KINDS } from './interiors.mjs';

const INDOOR = new Set([...FURNITURE_KINDS, 'floor_slab', 'wall_board', 'screen', 'goods_shelf', 'stool', 'hospital_bed', 'server_rack', 'barber_chair', 'bathtub', 'plant_pot']);
const BUILDINGS = new Set(['house', 'shop', 'warehouse', 'extrusion']);
const STREETS = new Set(['road', 'ribbon', 'traffic_light', 'bus_stop']);
const WATERSIDE = new Set(['pier', 'boat', 'lighthouse']);
const WILD = new Set(['tree', 'rock', 'bush', 'hill_marker', 'tent']);

const d = (what, why, change) => Object.freeze({ what, why, change });
export const FILM_WORLDS = Object.freeze({
  indoor: Object.freeze({
    name: 'Indoors', lens: Object.freeze({ wide: 24, two: 35 }), feel: 'gimbal',
    rows: Object.freeze([
      d('Wide shots use a 24 mm lens.', 'Rooms are small, and a wide lens fits people in without backing through a wall.', 'The room is large: say “35 mm”.'),
      d('Shots of two people use a 35 mm lens.', 'The camera can stand closer and stay inside the room.', 'Faces look stretched: say “50 mm”.'),
      d('A camera that follows someone moves smoothly.', 'Shake looks strong when walls are close.', 'You want it tense: say “make camera 1 handheld”.'),
    ]),
  }),
  town: Object.freeze({
    name: 'Town street', lens: Object.freeze({ wide: 35 }), feel: 'handheld',
    rows: Object.freeze([
      d('Wide shots use a 35 mm lens.', 'Walls and lamp posts stay straight, and the street looks as your eye sees it.', 'You want the whole street: say “24 mm”.'),
      d('A camera that follows someone is hand held.', 'A little shake makes a street feel busy and alive.', 'It should feel calm: say “make camera 1 gimbal”.'),
    ]),
  }),
  country: Object.freeze({
    name: 'Countryside', lens: Object.freeze({ wide: 24 }), feel: 'gimbal',
    rows: Object.freeze([
      d('Wide shots use a 24 mm lens.', 'The land and the sky are part of the story, so show plenty of them.', 'The person gets lost in it: say “35 mm”.'),
      d('A camera that follows someone glides.', 'Open ground is quiet, and a smooth move keeps it so.', 'Someone is running or hiding: say “make camera 1 handheld”.'),
    ]),
  }),
  water: Object.freeze({
    name: 'By the water', lens: Object.freeze({ wide: 24, two: 50 }), feel: 'tripod',
    rows: Object.freeze([
      d('Wide shots use a 24 mm lens.', 'A wide view holds the boats, the shore and the sky together.', 'The far shore looks tiny: say “35 mm”.'),
      d('Shots of two people use a 50 mm lens.', 'The water behind them goes softer and closer.', 'You want the harbour around them: say “35 mm”.'),
      d('A camera that follows someone stays level.', 'A shaking horizon on water makes viewers uneasy.', 'They are on a moving deck: say “make camera 1 handheld”.'),
    ]),
  }),
});

// 'indoor' | 'town' | 'country' | 'water' | null.
export function filmWorldId(world) {
  let inside = 0, buildings = 0, streets = 0, water = 0, wild = 0;
  for (const layer of Object.values(world?.layers ?? {})) for (const it of layer.items ?? []) {
    if (INDOOR.has(it.kind)) inside++;
    else if (BUILDINGS.has(it.kind)) buildings++;
    else if (STREETS.has(it.kind)) streets++;
    else if (WATERSIDE.has(it.kind)) water++;
    else if (WILD.has(it.kind)) wild++;
  }
  if (inside >= 4 && inside > buildings * 2) return 'indoor';
  if (water >= 2) return 'water';
  if (buildings >= 4 || (buildings >= 2 && streets >= 1)) return 'town';
  if (wild >= 6) return 'country';
  return null;
}
export const filmWorld = (world) => FILM_WORLDS[filmWorldId(world)] ?? null;
