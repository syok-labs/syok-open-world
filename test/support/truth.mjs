// Test support: the true solid of a kind (its parts, with real cylinder, cone and sphere shapes) tested against boxes, by voxels. Not shipped.
import { buildKind, KINDS, HIDDEN_KINDS } from '../../src/kinds.mjs';
import { localBoxes } from '../../src/colliderkinds.mjs';
export function inPart(p, x, y, z) {
  const [sx, sy, sz] = p.size, [ox, oy, oz] = p.offset, dx = x - ox, dy = y - oy, dz = z - oz;
  if (p.shape === 'box') return Math.abs(dx) <= sx / 2 && Math.abs(dy) <= sy / 2 && Math.abs(dz) <= sz / 2;
  if (p.shape === 'cylinder') return Math.abs(dy) <= sy / 2 && Math.hypot(dx, dz) <= sx / 2;
  if (p.shape === 'cone') { const t = (dy + sy / 2) / sy; return t >= 0 && t <= 1 && Math.hypot(dx, dz) <= (sx / 2) * (1 - t); }
  if (p.shape === 'sphere') return (dx / (sx / 2)) ** 2 + (dy / (sy / 2)) ** 2 + (dz / (sz / 2)) ** 2 <= 1;
  return false;
}
export function measure(kind, params, vox = 0.1, boxesOverride) {
  const parts = buildKind(kind, params).filter((p) => p.size[0] > 0 && p.size[1] > 0 && p.size[2] > 0);
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (const p of parts) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p.offset[k] - p.size[k] / 2); max[k] = Math.max(max[k], p.offset[k] + p.size[k] / 2); }
  const boxes = boxesOverride ?? localBoxes(kind, params);
  let truth = 0, single = 0, multi = 0, both1 = 0, bothM = 0;
  for (let x = min[0] + vox / 2; x < max[0]; x += vox) for (let y = min[1] + vox / 2; y < max[1]; y += vox) for (let z = min[2] + vox / 2; z < max[2]; z += vox) {
    const t = parts.some((p) => inPart(p, x, y, z));
    const m = boxes.some((b) => x >= b.min[0] && x <= b.max[0] && y >= b.min[1] && y <= b.max[1] && z >= b.min[2] && z <= b.max[2]);
    truth += t; single++; multi += m; both1 += t; bothM += t && m;
  }
  const v = vox ** 3;
  return { kind, boxes: boxes.length, truthVol: truth * v, singleVol: single * v, multiVol: multi * v, iouSingle: truth / single, iouMulti: bothM / (truth + multi - bothM), covered: bothM / truth };
}
