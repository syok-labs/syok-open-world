// Sway for imported models (browser layer, three.js). Pieces whose names say they hang loose (tail, ear, hair, cape ... see ./src/sway.mjs)
// swing; nothing else in the model is ever moved. The page draws a model's surfaces frozen in the file's pose and plays none of the file's
// own animations, so a swinging piece is turned here: a named piece turns with everything under it, and a surface that the file ties to it
// is bent by the same weights. At rest every number is the file's own again.
import * as THREE from 'three';
import { looseNodes, createSway, phaseOf, swayOf, angleOf } from './src/sway.mjs';
import { poseAt } from './src/editor/shoot-panel.mjs';
import { animatePose } from './src/animate.mjs';

const nameOf = (o) => o.userData?.name ?? o.name;   // the loader tidies names; the file's own is kept here
const treeOf = (o) => ({ name: nameOf(o), object: o, children: o.children.map(treeOf) });
const under = (o) => { const set = new Set(); o.traverse((n) => set.add(n)); return set; };

// Called while a model is being frozen, for each surface that bends with named pieces: how much each segment holds each corner.
export function looseFinder(root) {
  root.updateMatrixWorld(true);
  const found = looseNodes(treeOf(root));
  const segments = found.flatMap((c) => c.nodes.map((n) => under(n.object)));
  return {
    found,
    weights(mesh) {
      if (!mesh.isSkinnedMesh || !segments.length) return null;
      const index = mesh.geometry.attributes.skinIndex, weight = mesh.geometry.attributes.skinWeight;
      if (!index || !weight) return null;
      const out = segments.map((set) => {
        const inside = mesh.skeleton.bones.map((b) => set.has(b)), w = new Float32Array(index.count);
        let any = false;
        for (let i = 0; i < index.count; i++) {
          for (let k = 0; k < 4; k++) if (inside[index.getComponent(i, k)]) w[i] += weight.getComponent(i, k);
          if (w[i] > 0.001) any = true;
        }
        return any ? w : null;
      });
      return out.some(Boolean) ? out : null;
    },
  };
}

// The chains of a frozen model: where each segment joins and where it ends, in the model's own space. `bent` = [{ mesh, weights }].
export function looseChains(root, finder, bent) {
  if (!finder.found.length) return [];
  root.updateMatrixWorld(true);
  const all = new THREE.Box3().setFromObject(root, true), middle = all.getCenter(new THREE.Vector3()), v = new THREE.Vector3();
  const order = []; root.traverse((o) => order.push(o));
  let s = 0;
  const chains = [];
  for (const { type, nodes } of finder.found) {
    const segments = [];
    for (const { object } of nodes) {
      const at = s++;
      const box = new THREE.Box3();
      object.traverse((o) => { if (o.isMesh) box.expandByObject(o, true); });
      for (const b of bent) { const w = b.weights[at]; if (!w) continue; const p = b.mesh.geometry.attributes.position; for (let i = 0; i < p.count; i++) if (w[i] > 0.5) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(b.mesh.matrixWorld)); }
      if (box.isEmpty()) continue;   // a named piece with nothing to show does not move
      const size = box.getSize(new THREE.Vector3()), longest = Math.max(size.x, size.y, size.z);
      const pivot = object.getWorldPosition(new THREE.Vector3()), tip = box.getCenter(new THREE.Vector3());
      if (pivot.distanceTo(tip) < longest * 0.2) {
        // the piece's own point is in its middle: hang it by the end nearest the middle of the model
        const axis = size.x === longest ? 'x' : size.y === longest ? 'y' : 'z', near = Math.abs(box.min[axis] - middle[axis]) <= Math.abs(box.max[axis] - middle[axis]);
        pivot.copy(tip); pivot[axis] = near ? box.min[axis] : box.max[axis]; tip[axis] = near ? box.max[axis] : box.min[axis];
      }
      segments.push({ pivot: pivot.toArray(), tip: tip.toArray(), node: order.indexOf(object), weights: at });
    }
    if (segments.length) chains.push({ name: nameOf(nodes[0].object), type, segments });
  }
  return chains;
}

// One placed copy of a model. `inner` holds the copy of the model's root; `chains` are in model space; `bent` names surfaces by their place
// in the copy. Returns { pose(time, world, item, person), dispose() } or null when nothing in it hangs loose.
export function swayingCopy(copy, model) {
  if (!model.chains?.length) return null;
  const order = []; copy.traverse((o) => order.push(o));
  copy.updateMatrixWorld(true);
  const toModel = copy.matrixWorld.clone().invert(), rootWorld = (o) => new THREE.Matrix4().multiplyMatrices(toModel, o.matrixWorld);
  const nodes = model.chains.map((c) => c.segments.map((seg) => {
    const o = order[seg.node];
    return { o, pivot: new THREE.Vector3(...seg.pivot), rest: o.matrix.clone(), parent: rootWorld(o.parent), world: rootWorld(o), weights: seg.weights };
  }));
  const bent = model.bent.map(({ node, weights }) => {
    const mesh = order[node], geometry = mesh.geometry.clone();
    mesh.geometry = geometry;
    geometry.computeBoundingSphere(); geometry.boundingSphere.radius *= 1.6;   // a swung piece may reach a little further
    const m = rootWorld(mesh);
    return { geometry, weights, m, back: m.clone().invert(), n: new THREE.Matrix3().getNormalMatrix(m), rest: geometry.attributes.position.array.slice(), normals: geometry.attributes.normal?.array.slice() };
  });
  const q = new THREE.Quaternion(), T = new THREE.Matrix4(), D = new THREE.Matrix4(), p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), R = new THREE.Matrix3(), back = new THREE.Matrix3();
  let sway = null, key = null;
  return {
    geometries: bent.map((x) => x.geometry),
    // item: the world's model item; person: the cast plan entry it stands in for, or undefined; wind: -1..1. Returns degrees by piece name.
    pose(time, item, person, wind) {
      const wanted = JSON.stringify([item.position, item.rotationY, item.scale, item.sway, item.model.base, person, wind]);
      if (wanted !== key) {
        key = wanted;
        const k = item.scale ?? 1, base = item.model.base ?? model.base;
        const rootAt = person
          ? (t) => { const at = poseAt(person, t); return { position: [at.position[0], at.position[1] + animatePose(person, t).bob * person.scale, at.position[2]], heading: at.heading }; }
          : () => ({ position: item.position, heading: item.rotationY ?? 0 });
        const chains = model.chains.map((c) => ({ ...c, segments: c.segments.map((s) => ({ pivot: s.pivot.map((v, i) => (v - base[i]) * k), tip: s.tip.map((v, i) => (v - base[i]) * k) })) }));
        sway = createSway(rootAt, chains, { sway: swayOf(item), wind, phase: phaseOf(item.id) });
      }
      const turns = sway?.at(time), out = {};
      // each segment's turn about its own joint, on top of the ones before it (all in the model's rest space)
      const moves = nodes.map((chain, i) => {
        const total = new THREE.Matrix4();
        out[model.chains[i].name] = chain.map((n, j) => {
          const turn = turns ? turns[i][j] : [0, 0, 0, 1];
          q.fromArray(turn);
          D.makeTranslation(n.pivot).multiply(T.makeRotationFromQuaternion(q)).multiply(T.makeTranslation(p.copy(n.pivot).negate()));
          total.multiply(D);
          if (turns) {
            n.o.matrixAutoUpdate = false;
            n.o.matrix.copy(n.parent).invert().multiply(D).multiply(n.world);
          } else { n.o.matrix.copy(n.rest); n.o.matrixAutoUpdate = true; }
          n.o.matrixWorldNeedsUpdate = true;
          return Math.round(angleOf(turn) * 1800 / Math.PI) / 10;
        });
        return chain.map((n, j) => ({ weights: n.weights, D: new THREE.Matrix4().makeTranslation(n.pivot).multiply(T.makeRotationFromQuaternion(q.fromArray(turns ? turns[i][j] : [0, 0, 0, 1]))).multiply(T.makeTranslation(p.copy(n.pivot).negate())) }));
      }).flat();
      for (const s of bent) {
        const position = s.geometry.attributes.position, normal = s.geometry.attributes.normal;
        position.array.set(s.rest); if (normal) normal.array.set(s.normals);
        // the piece furthest down a chain turns first, then the ones it hangs from
        for (let k = moves.length - 1; turns && k >= 0; k--) {
          const w = s.weights[moves[k].weights];
          if (!w) continue;
          const M = new THREE.Matrix4().multiplyMatrices(s.back, moves[k].D).multiply(s.m);
          R.setFromMatrix4(M); back.copy(R);
          for (let i = 0; i < position.count; i++) {
            if (!(w[i] > 0.001)) continue;
            a.fromBufferAttribute(position, i); b.copy(a).applyMatrix4(M); a.lerp(b, w[i]); position.setXYZ(i, a.x, a.y, a.z);
            if (normal) { a.fromBufferAttribute(normal, i); b.copy(a).applyMatrix3(back); a.lerp(b, w[i]).normalize(); normal.setXYZ(i, a.x, a.y, a.z); }
          }
        }
        position.needsUpdate = true; if (normal) normal.needsUpdate = true;
      }
      return out;
    },
  };
}
