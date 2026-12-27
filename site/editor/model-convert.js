// Turns an OBJ, STL or FBX file into a GLB, in this browser, so the rest of the page needs to know one format only. Loaded only when such a
// file is brought in. The readers are three.js's own (site/vendor/three/addons, MIT). Nothing is sent anywhere: a model that names a picture
// elsewhere gets only the file of that name picked with it, or nothing (./src/modelfiles.mjs resolveSide).
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { unzlibSync } from 'three/addons/libs/fflate.module.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { extOf, checkStl, checkFbx, resolveSide, unitScale, PICTURE_SIDE } from './src/modelfiles.mjs';
import { MAX_TRIANGLES } from './src/glbimport.mjs';

const NOTHING = 'data:image/png;base64,';   // an empty picture: it fails to load, so the surface keeps its plain colour
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif' };

// A manager that answers only with the picked files, and can say when every picture has arrived (or failed).
function gate(sides) {
  const manager = new THREE.LoadingManager(), missing = new Set();
  let open = 0, done = null;
  const start = manager.itemStart, end = manager.itemEnd;
  manager.itemStart = (u) => { open++; start(u); };
  manager.itemEnd = (u) => { open--; end(u); if (!open) done?.(); };
  manager.setURLModifier((url) => {
    const found = resolveSide(url, sides);
    if (found) return found;
    missing.add(String(url).split(/[\\/]/).pop().slice(0, 60));
    return NOTHING;
  });
  const settled = () => new Promise((resolve) => { if (!open) return resolve(); done = resolve; setTimeout(resolve, 20000); });
  return { manager, settled, missing };
}

const drawn = (t) => t?.image && (t.image.width ?? 0) > 0;
// Every surface as the one kind a GLB holds; a picture that did not arrive is left off.
function standard(m, hasColors) {
  const out = new THREE.MeshStandardMaterial({ name: m.name, roughness: 0.8, metalness: 0, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, side: m.side, vertexColors: m.vertexColors || hasColors });
  if (m.color) out.color.copy(m.color);
  if (drawn(m.map)) out.map = m.map;
  if (drawn(m.normalMap)) out.normalMap = m.normalMap;
  if (m.emissive) out.emissive.copy(m.emissive);
  if (drawn(m.emissiveMap)) out.emissiveMap = m.emissiveMap; else if (m.emissiveMap) out.emissive.setRGB(0, 0, 0);
  return out;
}

function tidy(root) {
  const drop = [];
  let triangles = 0;
  root.traverse((o) => {
    if (o.isLight || o.isCamera) drop.push(o);
    if (!o.isMesh) return;
    const g = o.geometry;
    triangles += (g.index?.count ?? g.attributes.position?.count ?? 0) / 3;
    if (!g.attributes.normal) g.computeVertexNormals();
    const colors = !!g.attributes.color;
    o.material = Array.isArray(o.material) ? o.material.map((m) => standard(m, colors)) : standard(o.material, colors);
  });
  for (const o of drop) o.removeFromParent();
  return Math.floor(triangles);
}

// The curves left empty by checkFbx become plain groups, which keep their name, place and children.
function emptyLines(root) {
  const lines = [];
  root.traverse((o) => { if (o.isLine && !o.geometry.attributes.position) lines.push(o); });
  for (const line of lines) {
    const group = new THREE.Group().copy(line, false);
    group.uuid = line.uuid;                                   // animations name what they move by it
    for (const child of [...line.children]) group.add(child);
    line.parent?.add(group);
    line.removeFromParent();
  }
}

// main: the model File; sides: the other Files picked with it. -> { bytes (a GLB), notes: [plain sentences] }; throws a plain message.
export async function toGlb(main, sides) {
  const ext = extOf(main.name), bytes = new Uint8Array(await main.arrayBuffer()), urls = new Map(), notes = [];
  for (const f of sides) { const e = extOf(f.name); if (MIME[e]) urls.set(f.name.toLowerCase(), URL.createObjectURL(new Blob([f], { type: MIME[e] }))); }
  try {
    const { manager, settled, missing } = gate(urls);
    let root, animations = [], fbxUnit;
    try {
      if (ext === 'stl') {
        const check = checkStl(bytes); if (!check.ok) throw new Error(check.message);
        const geometry = new STLLoader(manager).parse(bytes.buffer);
        geometry.rotateX(-Math.PI / 2);   // STL files are written with z pointing up
        if (!geometry.attributes.normal) geometry.computeVertexNormals();
        root = new THREE.Group();
        root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: geometry.hasColors ? 0xffffff : 0xb0aea4, vertexColors: !!geometry.hasColors })));
        notes.push('An STL has no colours of its own, and its up direction was taken as z.');
      } else if (ext === 'obj') {
        const loader = new OBJLoader(manager), text = new TextDecoder().decode(bytes);
        const mtls = sides.filter((f) => extOf(f.name) === 'mtl');
        const wanted = /^\s*mtllib\s+(.+?)\s*$/m.exec(text)?.[1].split(/[\\/]/).pop().toLowerCase();
        const mtl = mtls.find((f) => f.name.toLowerCase() === wanted) ?? mtls[0];
        if (mtl) { const materials = new MTLLoader(manager).parse(await mtl.text(), ''); materials.preload(); loader.setMaterials(materials); }
        else if (wanted) notes.push('Its .mtl file was not picked, so it has no colours: pick the .obj, the .mtl and the pictures together.');
        root = loader.parse(text);
        if (!mtl) root.traverse((o) => { if (o.isMesh) o.material = new THREE.MeshStandardMaterial({ color: 0xb0aea4 }); });
      } else {
        const inflate = (packed, size) => { const out = new Uint8Array(size); unzlibSync(packed, { out }); return out; };
        const check = checkFbx(bytes, { inflate }); if (!check.ok) throw new Error(check.message);
        root = new FBXLoader(manager).parse((check.bytes ?? bytes).buffer, '');
        if (check.curves) { emptyLines(root); notes.push('Its drawn curves were left out: only solid shapes are brought in.'); }
        animations = root.animations ?? [];
        fbxUnit = root.userData.unitScaleFactor;
      }
    } catch (e) {
      if (e instanceof RangeError || e instanceof TypeError || /^THREE\./.test(e.message)) throw new Error(`That ${ext.toUpperCase()} file is damaged or of a kind this page cannot read.`);
      throw e;
    }
    await settled();
    const triangles = tidy(root);
    if (!triangles) throw new Error('That model has nothing to show (no triangles).');
    if (triangles > MAX_TRIANGLES) throw new Error(`That model is too detailed (${triangles.toLocaleString('en-US')} triangles; the limit is ${MAX_TRIANGLES.toLocaleString('en-US')}). Make it simpler first, then import it.`);
    root.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    const unit = unitScale(ext, Math.max(size.x, size.y, size.z), fbxUnit);
    if (unit.note) notes.push(unit.note);
    if (missing.size) notes.push(`${missing.size === 1 ? 'A picture it names was' : `${missing.size} pictures it names were`} not picked with it: ${[...missing].slice(0, 4).join(', ')}.`);
    let out = root;
    if (unit.scale !== 1) { out = new THREE.Group(); out.name = 'unit'; out.scale.setScalar(unit.scale); out.add(root); }
    let glb;
    try { glb = await new GLTFExporter().parseAsync(out, { binary: true, animations, maxTextureSize: PICTURE_SIDE, onlyVisible: false }); }
    catch { throw new Error(`That ${ext.toUpperCase()} file could not be turned into a model this page can keep. Save it as .glb instead.`); }
    return { bytes: new Uint8Array(glb), notes };
  } finally {
    for (const u of urls.values()) URL.revokeObjectURL(u);
  }
}
