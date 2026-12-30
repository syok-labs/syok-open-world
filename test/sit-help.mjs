// Shared by the seat tests: what is really drawn under a sitting spot, and where the posed body of a person is in the world.
import { buildKind } from '../src/kinds.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { bodyAt } from '../src/acts.mjs';
import { buildCastPlan, poseAt } from '../src/editor/shoot-panel.mjs';
import { thingBoxes } from '../src/director.mjs';
import { sitOps, SETTLED } from '../src/sit.mjs';
import { qRot } from '../src/movements.mjs';
import { JOINT } from '../src/skeleton.mjs';
import { fk } from './movements-help.mjs';

export const SEAT_KINDS = ['bench', 'chair', 'sofa', 'stool', 'barber_chair', 'toilet', 'seat_row', 'picnic_table', 'bus_stop', 'tram_stop', 'bed'];
// The same turn as the drawing uses for rotationY (degrees).
export const turn = ([x, z], deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };
// The drawn parts of a thing that lie under/over a world point [x, z], as [bottom, top] above the thing's foot, measured on the parts of its kind.
export function partsOver(item, [x, z]) {
  const [lx, lz] = turn([x - item.position[0], z - item.position[2]], -(item.rotationY ?? 0));
  return buildKind(item.kind, item.params).filter((p) => Math.abs(lx - p.offset[0]) <= p.size[0] / 2 + 1e-6 && Math.abs(lz - p.offset[2]) <= p.size[2] / 2 + 1e-6)
    .map((p) => [p.offset[1] - p.size[1] / 2, p.offset[1] + p.size[1] / 2]);
}
// World height of the top of what somebody sits on there: the highest drawn part under the hips, roofs (above 1.2 m) left out.
// A bed's mattress gives: the design sits people 9 cm into it (seats.mjs), so that is the surface the body is measured against.
export const GIVES = { bed: 0.09 };
export function drawnTop(item, xz) {
  const tops = partsOver(item, xz).map((p) => p[1]).filter((t) => t < 1.2);
  return tops.length ? item.position[1] + Math.max(...tops) - (GIVES[item.kind] ?? 0) : null;
}

export const room = (things, { at = [0, 0, 3], heading = 0, height = 1.7, scale = 1 } = {}) => applyOperations(applyOperations(createWorld('w'), [
  { op: 'add_cast', id: 'p', kind: 'person', name: 'Mei', position: at, heading, scale }, ...things,
]), [{ op: 'set_look', id: 'p', height, build: 'average', bottom: 'trousers' }], { internal: true });
export const thing = (kind, id = `${kind}-1`, position = [0, 0, 0], rotationY = 0, params) => ({ op: 'add_item', layer: 'build', id, kind, position, rotationY, ...(params ? { params } : {}) });
export const apply = (w, ops) => applyOperations(w, ops, { internal: true });
export const entryOf = (w, id = 'p') => buildCastPlan(w).find((e) => e.id === id);
export const itemOf = (w, id) => w.layers.build.items.find((i) => i.id === id);
export function sit(w, options = {}) {
  const plan = sitOps(w, 'p', { from: 0, boxes: thingBoxes, ...options });
  if (!plan || plan.problem) return { plan, world: w };
  const world = apply(w, plan.ops);
  return { plan, world, settled: plan.at + SETTLED + 1 };
}
// The posed body in world metres at time t (what worlddraw.mjs draws: the pose, turned by the heading, scaled, at the pose's position).
export function bodyInWorld(e, t) {
  const p = poseAt(e, t), pose = bodyAt(e, t), k = e.scale * (e.look.height / 1.7), f = fk(e.look, pose);
  const at = (v) => { const [x, z] = turn([v[0] * k, v[2] * k], p.heading); return [p.position[0] + x, p.position[1] + v[1] * k, p.position[2] + z]; };
  const joint = (n) => at(f.P[JOINT[n]]);
  const soles = ['L', 'R'].map((s) => Math.min(...[[0, -0.08, -0.085], [0, -0.08, 0.165]].map((q) => { const j = JOINT[`ankle_${s}`], o = qRot(f.R[j], q); return at(f.P[j].map((v, i) => v + o[i]))[1]; })));
  return { size: k, position: p.position, heading: p.heading, hips: joint('hips'), head: joint('head'), hip: [joint('hip_L'), joint('hip_R')], ankle: [joint('ankle_L'), joint('ankle_R')], soles };
}
