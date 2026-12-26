// What the detailed buildings and street things are made of: SurfaceSpec objects for the drawing seam. Pure.
// Only the texture names are given here; the surfaces code turns a name into a real surface. An item's material preset
// (src/materials.mjs) replaces the MAIN body (walls, deck, pillars); trim, roofs and glass keep their own look.
import { materialFor } from './materials.mjs';

export const COL = Object.freeze({ wall: '#d9c9a8', roof: '#8b3a2f', wood: '#8a5a33', stone: '#8d9096', dark: '#3b3f45', white: '#f2f2f2', red: '#c0392b',
  yellow: '#e8c547', metal: '#6c7a89', glass: '#9fd3e6', brick: '#9c4a3a', room: '#2b3440', leaf: '#3f7d3a' });

const PRESET_TEXTURE = { brick: 'brick', concrete: 'concrete', wood: 'wood', glass: 'glass', metal: 'metal', grass: 'fabric', asphalt: 'asphalt', plaster: 'plaster' };

export const surf = (colour, texture, more = {}) => ({ colour, texture, roughness: 0.85, metalness: 0, ...more });
export const wood = (colour = COL.wood) => surf(colour, 'wood', { roughness: 0.75 });
export const stone = (colour = COL.stone) => surf(colour, 'stone', { roughness: 0.92 });
export const plaster = (colour = COL.wall) => surf(colour, 'plaster');
export const brick = (colour = COL.brick) => surf(colour, 'brick', { roughness: 0.9 });
export const tiles = (colour = COL.roof) => surf(colour, 'tiles', { roughness: 0.8 });
export const metal = (colour = COL.metal) => surf(colour, 'metal', { roughness: 0.45, metalness: 0.3 });   // little metalness: with no surroundings to mirror, a full metal draws black
export const paint = (colour) => surf(colour, 'plaster', { roughness: 0.6 });
export const fabric = (colour) => surf(colour, 'fabric', { roughness: 0.9, doubleSide: true });
// Clear glass you can see through (only where there is open air or a shop display behind it), a lamp that shines, and
// pane(): a shiny dark window with a solid wall behind it, lit after dark when `lit`.
export const glass = (colour = COL.glass) => ({ colour, texture: 'glass', kind: 'glass', roughness: 0.05, metalness: 0, opacity: 0.4 });
export const glow = (colour = '#ffe2a0') => ({ colour, texture: 'glow', kind: 'glow', emissive: colour, glow: 2.6, lamp: true, roughness: 0.4, metalness: 0 });
export const pane = (lit, colour = '#5d7f93') => ({ colour, texture: 'glow', kind: 'glow', emissive: '#ffc977', glow: lit ? 1.1 : 0, when: 'dark', roughness: 0.08, metalness: 0 });

// Cloth that flies from a pole at the item's own upright axis: it moves with the wind (src/flagsurface.mjs).
export const flagCloth = (colour) => ({ ...fabric(colour), kind: 'flag' });
// The main body's surface: the item's material preset when it has one, else `fallback`.
export function body(item, fallback) {
  const m = materialFor(item?.material);
  if (!m) return fallback;
  if (m.name === 'glass') return { ...glass(m.colour), opacity: 0.55 };
  return { colour: m.colour, texture: PRESET_TEXTURE[m.name], roughness: m.roughness, metalness: Math.min(m.metalness, 0.35) };
}
