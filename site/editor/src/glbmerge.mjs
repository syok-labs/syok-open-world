// Scene Builder package P5: put imported models, WITH their own materials and pictures, into an exported GLB. Pure.
// mergeModels(baseGlb, list, drop) -> new GLB bytes. list: [{ key, glb, name, position, rotationY?, scale?, base? }]; key = the model's id
// (instances with the same key share meshes, materials and pictures). drop: node name prefixes to leave out of the scene (a replaced figure).
// An entry with `clip` keeps only that one of the model's movements (null = none: it stands still); without it every movement is kept.
import { shapedGround, standY } from './walkgrid.mjs';
import { parseGlb, writeGlb, sceneRoots, modelItems } from './glbimport.mjs';
import { sceneToGlb } from './glb.mjs';

const ARRAYS = ['accessors', 'bufferViews', 'images', 'samplers', 'textures', 'materials', 'meshes', 'nodes', 'skins', 'cameras', 'animations'];
const LIGHTS = 'KHR_lights_punctual';
const pad4 = (n) => (n + 3) & ~3;

// Every texture reference of a material, also inside its extensions, sits under a key ending in "Texture".
function shiftTextures(node, by) {
  if (!node || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    if (/Texture$/.test(k) && v && Number.isInteger(v.index)) v.index += by;
    if (k !== 'extras') shiftTextures(v, by);
  }
}

// Adds the parts that instances share. Returns where the model's own lists now start.
function addResources(out, binAt, json) {
  const at = Object.fromEntries(ARRAYS.map((k) => [k, out[k].length]));
  for (const v of json.bufferViews ?? []) out.bufferViews.push({ ...v, buffer: 0, byteOffset: (v.byteOffset ?? 0) + binAt });
  for (const a of structuredClone(json.accessors ?? [])) {
    if (a.bufferView !== undefined) a.bufferView += at.bufferViews;
    if (a.sparse) { a.sparse.indices.bufferView += at.bufferViews; a.sparse.values.bufferView += at.bufferViews; }
    out.accessors.push(a);
  }
  for (const i of structuredClone(json.images ?? [])) { if (i.bufferView !== undefined) i.bufferView += at.bufferViews; out.images.push(i); }
  out.samplers.push(...structuredClone(json.samplers ?? []));
  for (const t of structuredClone(json.textures ?? [])) {
    if (t.source !== undefined) t.source += at.images;
    if (t.sampler !== undefined) t.sampler += at.samplers;
    for (const e of Object.values(t.extensions ?? {})) if (Number.isInteger(e?.source)) e.source += at.images;
    out.textures.push(t);
  }
  for (const m of structuredClone(json.materials ?? [])) { shiftTextures(m, at.textures); out.materials.push(m); }
  for (const mesh of structuredClone(json.meshes ?? [])) {
    for (const p of mesh.primitives ?? []) {
      for (const k of Object.keys(p.attributes ?? {})) p.attributes[k] += at.accessors;
      for (const t of p.targets ?? []) for (const k of Object.keys(t)) t[k] += at.accessors;
      if (p.indices !== undefined) p.indices += at.accessors;
      if (p.material !== undefined) p.material += at.materials;
      if (p.extensions) delete p.extensions.KHR_materials_variants;
    }
    out.meshes.push(mesh);
  }
  out.cameras.push(...structuredClone(json.cameras ?? []));
  const lights = json.extensions?.[LIGHTS]?.lights ?? [];
  at.lights = out.lights.length;
  out.lights.push(...structuredClone(lights));
  return at;
}

// Adds one instance's own nodes (a node can have only one parent, so each instance gets copies). Returns the new root indexes.
function addNodes(out, json, at, clip, named) {
  const nodes = json.nodes ?? [], map = new Map();
  const visit = (i) => { if (map.has(i) || !nodes[i]) return; map.set(i, out.nodes.length + map.size); for (const c of nodes[i].children ?? []) visit(c); };
  const roots = sceneRoots(json);
  roots.forEach(visit);
  for (const n of [...map.keys()]) { const s = json.skins?.[nodes[n].skin]; if (s) [...s.joints, ...(s.skeleton === undefined ? [] : [s.skeleton])].forEach(visit); }
  const skinAt = out.skins.length;
  for (const s of structuredClone(json.skins ?? [])) {
    s.joints = s.joints.map((j) => map.get(j));
    if (s.skeleton !== undefined) s.skeleton = map.get(s.skeleton);
    if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices += at.accessors;
    if (s.joints.every((j) => j !== undefined)) out.skins.push(s);
  }
  for (const i of map.keys()) {
    const n = structuredClone(nodes[i]);
    if (n.children) n.children = n.children.map((c) => map.get(c)).filter((c) => c !== undefined);
    if (n.mesh !== undefined) n.mesh += at.meshes;
    if (n.skin !== undefined) n.skin += skinAt;
    if (n.camera !== undefined) n.camera += at.cameras;
    if (n.extensions?.[LIGHTS]) n.extensions[LIGHTS].light += at.lights;
    for (const k of Object.keys(n.extensions?.EXT_mesh_gpu_instancing?.attributes ?? {})) n.extensions.EXT_mesh_gpu_instancing.attributes[k] += at.accessors;
    out.nodes.push(n);
  }
  const all = json.animations ?? [], chosen = clip === undefined ? all : all[clip] ? [all[clip]] : [];
  for (const a of structuredClone(chosen)) {
    if (clip !== undefined) a.name = `${named}: ${a.name || `movement ${clip + 1}`}`;
    a.channels = a.channels.filter((c) => map.has(c.target.node)).map((c) => ({ ...c, target: { ...c.target, node: map.get(c.target.node) } }));
    for (const s of a.samplers) { s.input += at.accessors; s.output += at.accessors; }
    if (a.channels.length) out.animations.push(a);
  }
  return roots.map((r) => map.get(r)).filter((r) => r !== undefined);
}

export function mergeModels(baseGlb, list, drop = []) {
  const base = parseGlb(baseGlb), json = base.json;
  const out = Object.fromEntries(ARRAYS.map((k) => [k, json[k] ?? []]));
  out.lights = json.extensions?.[LIGHTS]?.lights ?? [];
  // whole blocks of bytes are kept and joined once at the end, each starting on a multiple of 4
  const blocks = [base.bin]; let size = pad4(base.bin.length);
  const scene = json.scenes[json.scene ?? 0];
  const roots = (scene.nodes ?? []).filter((i) => !drop.some((p) => out.nodes[i]?.name?.startsWith(p)));
  const used = new Set(json.extensionsUsed ?? []), required = new Set(json.extensionsRequired ?? []), shared = new Map();
  for (const item of list) {
    let entry = shared.get(item.key);
    if (!entry) {
      const m = parseGlb(item.glb);
      entry = { json: m.json, at: addResources(out, size, m.json) };
      blocks.push(m.bin); size += pad4(m.bin.length);
      shared.set(item.key, entry);
      for (const e of m.json.extensionsUsed ?? []) if (e !== 'KHR_materials_variants') used.add(e);
      for (const e of m.json.extensionsRequired ?? []) required.add(e);
    }
    const children = addNodes(out, entry.json, entry.at, item.clip, item.name);
    const inner = { name: `${item.name} (model)`, children };
    if (item.base?.some((v) => v)) inner.translation = item.base.map((v) => -v || 0);
    if (!children.length) delete inner.children;
    out.nodes.push(inner);
    const half = ((item.rotationY ?? 0) * Math.PI) / 360, s = item.scale ?? 1;
    out.nodes.push({ name: item.name, translation: [...item.position], rotation: [0, Math.sin(half), 0, Math.cos(half)], scale: [s, s, s], children: [out.nodes.length - 1] });
    roots.push(out.nodes.length - 1);
  }
  const bin = new Uint8Array(size);
  let at = 0;
  for (const b of blocks) { bin.set(b, at); at = pad4(at + b.length); }
  for (const k of ARRAYS) if (out[k].length) json[k] = out[k]; else delete json[k];
  if (out.lights.length) json.extensions = { ...json.extensions, [LIGHTS]: { lights: out.lights } };
  if (used.size) json.extensionsUsed = [...used];
  if (required.size) json.extensionsRequired = [...required];
  if (size) json.buffers = [{ byteLength: size }]; else delete json.buffers;
  if (roots.length) scene.nodes = roots; else delete scene.nodes;
  return writeGlb(json, bin);
}

// Every imported model as a plain box of its size, for an export that cannot read the model files. A stand-in takes its person's place, as
// in the page's own export. -> { bytes, count }
export function modelsAsBoxes(world, baseGlb) {
  const list = [], drop = [], ground = shapedGround(world);
  for (const it of modelItems(world)) {
    const person = it.stand && world.layers.cast.items.find((c) => c.id === it.stand);
    const [w, h, d] = (it.model.bounds ?? [1, 1, 1]).map((v) => Math.max(v, 0.01));
    if (person) drop.push(`cast/${person.id}#`);
    list.push({ name: `build/${it.id} (box)`, key: `box:${it.id}`, position: person ? [person.position[0], standY(ground, person.position), person.position[2]] : it.position, rotationY: person ? person.heading ?? 0 : it.rotationY ?? 0, scale: it.scale ?? 1,
      glb: sceneToGlb({ parts: [{ id: `${it.id}-box`, kind: 'box', size: [w, h, d], position: [0, h / 2, 0], color: '#b0aea4' }] }) });
  }
  return { bytes: list.length ? mergeModels(baseGlb, list, drop) : baseGlb, count: list.length };
}
