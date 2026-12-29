// Shared by the movement tests: loads the data files of the site, and works out where a figure's joints are for a pose.
import { readFileSync } from 'node:fs';
import { GROUP_BYTES, setMovementData, qMul, qNorm, qRot } from '../src/movements.mjs';
import { restOf, PARENT } from '../src/skeleton.mjs';

export const dataDir = new URL('../site/editor/movements/', import.meta.url);
export function loadAll() {
  for (const group of Object.keys(GROUP_BYTES)) { const b = readFileSync(new URL(`${group}.bin`, dataDir)); setMovementData(group, b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
}
export function fk(look, pose) {
  const rest = restOf(look).joints, R = [], P = [];
  for (let j = 0; j < rest.length; j++) {
    const p = PARENT[j];
    if (p < 0) { R.push(pose.rot[0]); P.push(pose.root); continue; }
    R.push(qNorm(qMul(R[p], pose.rot[j])));
    P.push(qRot(R[p], rest[j].pos.map((v, k) => v - rest[p].pos[k])).map((v, k) => v + P[p][k]));
  }
  return { R, P };
}
