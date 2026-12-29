// What the movement core needs to know about the body of an imported 3D person, read from its mesh at rest: the outline that may touch the
// floor and the sole of each foot. With these a movement is fitted to the model's own skeleton and its own feet, not the simple figure's. PURE.
import { JOINTS } from './skeleton.mjs';

const ANKLES = ['ankle_L', 'ankle_R'].map((n) => JOINTS.indexOf(n));
const SOLE = 0.025;   // metres: how far above the lowest point of a foot still counts as its sole
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** joints = 17 x { pos, end } (metres, standing on y = 0, facing +z); parts = [{ positions: flat xyz at rest, owner: joint number per point }];
 *  key names this body. -> what acts.mjs bodyAt takes as entry.own. */
export function ownFigure(joints, parts, key) {
  // for each joint the points of its flesh that reach farthest each way
  const far = JOINTS.map(() => new Array(6).fill(null));
  for (const { positions: P, owner } of parts) for (let v = 0; v < owner.length; v++) {
    const list = far[owner[v]], x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    for (let k = 0; k < 3; k++) {
      const c = P[v * 3 + k];
      if (!list[k * 2] || c < list[k * 2][k]) list[k * 2] = [x, y, z];
      if (!list[k * 2 + 1] || c > list[k * 2 + 1][k]) list[k * 2 + 1] = [x, y, z];
    }
  }
  const soles = ANKLES.map((a) => {
    const at = joints[a].pos, low = far[a][2]?.[1];
    if (low === undefined) return [[0, -at[1], -0.085], [0, -at[1], 0.165]];
    let heel = Infinity, toe = -Infinity, hx = at[0], tx = at[0];
    for (const { positions: P, owner } of parts) for (let v = 0; v < owner.length; v++) {
      if (owner[v] !== a || P[v * 3 + 1] > low + SOLE) continue;
      const z = P[v * 3 + 2];
      if (z < heel) { heel = z; hx = P[v * 3]; }
      if (z > toe) { toe = z; tx = P[v * 3]; }
    }
    return [[hx - at[0], low - at[1], heel - at[2]], [tx - at[0], low - at[1], toe - at[2]]];
  });
  const pts = [];
  const put = (j, p) => pts.push({ j, by: [[j, 1, sub(p, joints[j].pos)]] });
  far.forEach((list, j) => { for (const p of list) if (p) put(j, p); });
  ANKLES.forEach((a, i) => { for (const s of soles[i]) put(a, s.map((v, k) => v + joints[a].pos[k])); });
  return { key, rig: { joints }, outline: { floor: 0, pts }, soles };
}
