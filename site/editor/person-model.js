// An imported 3D person as a three.js object that can be posed: with the file's own bones when it has a human skeleton (./src/personbones.mjs),
// otherwise with the 17-joint skeleton made for it (./src/personrig.mjs, worked out in a worker). Not wired into the cast yet.
// The object stands on y = 0 at its own origin, faces +z, its left is +x, and is measured in metres.
//   const p = await loadPerson(hash, { from });   // { ok:false, message, needFacing? } or { ok:true, object, pose, dispose, rig, ... }
//   p.pose({ rot, root });                        // the movement core's bodyAt(): 17 local turns, hips in metres; p.pose(null) = at rest
// `from` = { joints:[{pos,end}] } is the rest those turns are measured from (the movement core's restOf(look)). Leave it out when the movement
// was fitted to this person's own skeleton, p.rig. It may also be given per pose: p.pose({ rot, root, from }).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getModelFile } from './clipstore.js';
import { modelClipId } from './src/glbimport.mjs';
import { JOINTS, PARENT, rigPerson } from './src/personrig.mjs';
import { mapBones, restOfBones, poseBones, worldTurns, hipsFor } from './src/personbones.mjs';

const FIT = [0.3, 3], USUAL = 1.7;   // a model outside these heights (metres) is taken to be in other units and made the usual height
const rigs = new Map();              // model hash + facing -> Promise of the made skeleton and weights (numbers only, kept while the page is open)

async function parse(glb) {
  const loader = new GLTFLoader();
  loader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return { name: 'syok_textures' }; });
  return loader.parseAsync(glb.slice().buffer, '');
}

let worker = null, sent = 0;
const waiting = new Map();
function inWorker(meshes, options) {
  if (!worker) {
    worker = new Worker(new URL('./person-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { waiting.get(e.data.id)?.resolve(e.data.made); waiting.delete(e.data.id); };
    worker.onerror = () => { for (const w of waiting.values()) w.reject(new Error('the worker stopped')); waiting.clear(); worker.terminate(); worker = null; };
  }
  return new Promise((resolve, reject) => { const id = ++sent; waiting.set(id, { resolve, reject }); worker.postMessage({ id, meshes, options }); });
}
async function makeRig(key, meshes, options) {
  if (key && rigs.has(key)) return { made: await rigs.get(key), cached: true };
  // without a worker (an old browser) the same sums run here: the page waits, the result is the same
  const job = (async () => { try { return await inWorker(meshes, options); } catch { return rigPerson(meshes, options); } })();
  if (key) rigs.set(key, job);
  return { made: await job, cached: false };
}

function disposeAll(object) {
  object.traverse((o) => {
    o.geometry?.dispose(); o.skeleton?.dispose();
    for (const m of [o.material].flat().filter(Boolean)) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); }
  });
}
const unitsPerMetre = (tall, height) => (height ? tall / height : tall >= FIT[0] && tall <= FIT[1] ? 1 : tall / USUAL);
// every joint filled in, so a movement can be fitted to it
function filled(joints) {
  const out = [];
  for (const [j, a] of joints.entries()) {
    const up = out[PARENT[j]], pos = a.pos ?? up?.end ?? [0, 0, 0];
    const away = /^ankle/.test(a.name) ? [0, -0.05, 0.14] : /^wrist/.test(a.name) ? up.end.map((v, k) => (v - up.pos[k]) * 0.4) : [0, 0.12, 0];
    out.push({ name: a.name, parent: PARENT[j], pos: [...pos], end: a.end ?? pos.map((v, k) => v + away[k]) });
  }
  // a bone ends where the next one of its chain begins
  for (const [a, b] of [['hips', 'spine'], ['spine', 'chest'], ['chest', 'neck'], ['neck', 'head']]) out[JOINTS.indexOf(a)].end = [...out[JOINTS.indexOf(b)].pos];
  return out;
}

// ---- the file's own bones ----
function ownBones(gltf, height) {
  const json = gltf.parser.json, nodes = json.nodes ?? [];
  const found = mapBones(nodes, { bones: [...new Set((json.skins ?? []).flatMap((s) => s.joints))], extensions: json.extensions });
  if (!found.ok) return null;
  const root = gltf.scene, objects = [];
  root.traverse((o) => { const i = gltf.parser.associations.get(o)?.nodes; if (i !== undefined) objects[i] = o; });
  const bones = new Set(Object.values(found.map).map((i) => objects[i]));
  if (bones.has(undefined)) return null;
  // every part must move with the bones: skinned to them, or hung on one of them
  let loose = 0, any = 0;
  root.traverse((o) => { if (!o.isMesh) return; any++; if (o.isSkinnedMesh) { o.frustumCulled = false; return; } let k = o; while (k && !bones.has(k)) k = k.parent; if (!k) loose++; });
  if (!any || loose) return null;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  const scale = unitsPerMetre(box.max.y - box.min.y, height);
  const rest = restOfBones(nodes, found.map, { floor: box.min.y, scale });
  const object = new THREE.Group(), inner = new THREE.Group();
  inner.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -rest.facing);
  inner.scale.setScalar(1 / scale);
  inner.position.set(...rest.origin).applyQuaternion(inner.quaternion).multiplyScalar(-1 / scale);
  inner.add(root); object.add(inner);
  const atRest = Object.values(found.map).map((i) => ({ o: objects[i], q: objects[i].quaternion.clone(), p: objects[i].position.clone() }));
  const reset = () => { for (const b of atRest) { b.o.quaternion.copy(b.q); b.o.position.copy(b.p); } };
  return {
    object, how: 'own bones', message: found.message, missing: found.missing, rig: { joints: filled(rest.joints) }, height: (box.max.y - box.min.y) / scale,
    apply(body, from) {
      if (!body?.rot) return reset();
      const { rotations, translations } = poseBones(found.map, { ...rest, from }, body.rot, body.root);
      for (const [i, q] of Object.entries(rotations)) objects[i].quaternion.fromArray(q);
      for (const [i, p] of Object.entries(translations)) objects[i].position.fromArray(p);
    },
    joint: (name, out) => (found.map[name] === undefined ? null : objects[found.map[name]].getWorldPosition(out)),
  };
}

// ---- a skeleton of our own ----
async function newBones(gltf, { height, facing, key }) {
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const found = [], v = new THREE.Vector3();
  root.traverse((o) => { if (o.isMesh && o.geometry.attributes.position) found.push(o); });
  // every part where it stands in the file, in one space
  const parts = found.map((m) => {
    m.skeleton?.update();
    const at = m.geometry.attributes.position, positions = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld).toArray(positions, i * 3); }
    const indices = m.geometry.index ? Uint32Array.from(m.geometry.index.array) : null;
    return { positions, indices };
  });
  const { made, cached } = await makeRig(key, parts, facing === undefined ? {} : { facing });
  if (!made.ok) return { ok: false, message: made.message, needFacing: !!made.needFacing };

  let low = Infinity;
  for (const p of parts) for (let i = 1; i < p.positions.length; i += 3) if (p.positions[i] < low) low = p.positions[i];
  const scale = unitsPerMetre(made.height, height), hips = made.joints[0].pos;
  // model space -> character frame: stand on y = 0 under the hips, turn the front to +z, measure in metres
  const toPerson = new THREE.Matrix4().makeRotationY((-made.facing * Math.PI) / 180)
    .premultiply(new THREE.Matrix4().makeScale(1 / scale, 1 / scale, 1 / scale))
    .multiply(new THREE.Matrix4().makeTranslation(-hips[0], -low, -hips[2]));
  const here = (p) => v.set(...p).applyMatrix4(toPerson).toArray().map((n) => Math.round(n * 1e6) / 1e6);
  const joints = made.joints.map((j) => ({ name: j.name, parent: j.parent, pos: here(j.pos), end: here(j.end) }));

  const object = new THREE.Group();
  const bones = joints.map((j) => { const b = new THREE.Bone(); b.name = j.name; return b; });
  joints.forEach((j, i) => { const up = j.parent < 0 ? [0, 0, 0] : joints[j.parent].pos; bones[i].position.set(j.pos[0] - up[0], j.pos[1] - up[1], j.pos[2] - up[2]); (j.parent < 0 ? object : bones[j.parent]).add(bones[i]); });
  object.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones), outlineSkins = [];
  found.forEach((m, k) => {
    const geometry = m.geometry.clone();
    geometry.morphAttributes = {};
    geometry.setAttribute('position', new THREE.BufferAttribute(parts[k].positions.slice(), 3));
    if (m.isSkinnedMesh || m.morphTargetInfluences?.some((w) => w)) { geometry.deleteAttribute('tangent'); geometry.computeVertexNormals(); }
    else { geometry.deleteAttribute('tangent'); if (geometry.attributes.normal) geometry.attributes.normal.applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(m.matrixWorld)); else geometry.computeVertexNormals(); }
    geometry.applyMatrix4(toPerson);
    if (m.matrixWorld.determinant() < 0) { // a mirrored part: turn its triangles the right way round again
      const index = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: geometry.attributes.position.count }, (_, i) => i);
      for (let i = 0; i + 2 < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
      geometry.setIndex(index);
    }
    geometry.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(made.skins[k].joints, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(made.skins[k].weights, 4));
    geometry.boundingBox = geometry.boundingSphere = null;
    const mesh = new THREE.SkinnedMesh(geometry, m.material);
    mesh.name = m.name; mesh.frustumCulled = false;
    object.add(mesh); mesh.bind(skeleton, new THREE.Matrix4());
    outlineSkins.push({ rest: geometry.attributes.position.array, idx: made.skins[k].joints, w: made.skins[k].weights });
  });
  // the file's own parts are replaced; their geometry is not needed again
  for (const m of found) { m.geometry.dispose(); m.skeleton?.dispose(); }

  const atRest = bones.map((b) => ({ q: b.quaternion.clone(), p: b.position.clone() }));
  const reset = () => bones.forEach((b, i) => { b.quaternion.copy(atRest[i].q); b.position.copy(atRest[i].p); });
  const inverse = new THREE.Quaternion(), turn = new THREE.Quaternion();
  return {
    object, how: 'new skeleton', message: 'A skeleton was made for this model.', missing: [], rig: { joints }, outlineSkins, cached, height: made.height / scale, facing: made.facing,
    apply(body, from) {
      if (!body?.rot) return reset();
      const turns = worldTurns(body.rot, joints, from);
      for (let j = 0; j < bones.length; j++) {
        turn.fromArray(turns[j]);
        if (PARENT[j] >= 0) turn.premultiply(inverse.fromArray(turns[PARENT[j]]).invert());
        bones[j].quaternion.copy(turn).normalize();
      }
      bones[0].position.fromArray(hipsFor(joints, from, body.root));
    },
    joint: (name, out) => bones[JOINTS.indexOf(name)]?.getWorldPosition(out) ?? null,
  };
}

/** glb = the bytes of a self-contained GLB. opts: hash (to keep the worked-out skeleton), from, height (metres), facing (0 | 90 | 180 | 270). */
export async function buildPerson(glb, { hash, from = null, height, facing } = {}) {
  let gltf;
  try { gltf = await parse(glb); } catch { return { ok: false, message: 'That model file could not be opened.' }; }
  let built;
  try {
    built = (facing === undefined ? ownBones(gltf, height) : null)
      ?? await newBones(gltf, { height, facing, key: hash ? `${hash}:${facing ?? ''}` : null });
  } catch { built = { ok: false, message: "The skeleton could not be worked out for this model." }; }
  if (built.ok === false) { disposeAll(gltf.scene); return built; }
  const { apply, ...person } = built;
  return {
    ...person, ok: true,
    pose(body) { apply(body, body?.from ?? from); person.object.updateMatrixWorld(true); },
    dispose() { person.object.removeFromParent(); disposeAll(person.object); },
  };
}

/** The imported model the page already keeps, by its hash. */
export async function loadPerson(hash, opts = {}) {
  const blob = await getModelFile(modelClipId(hash));
  if (!blob) return { ok: false, message: 'That model file is not in this browser. Pick the file again.' };
  return buildPerson(new Uint8Array(await blob.arrayBuffer()), { ...opts, hash });
}
