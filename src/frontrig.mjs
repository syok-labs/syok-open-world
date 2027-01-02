// The real parts on the fronts near the camera: balconies with rails, air conditioners, striped awnings, window cages, washing, plants, pipes, things on the
// roofs and in front of the shops. They come from a small kit of ready-made shapes (src/frontkit.mjs, site/editor/fronts/). Far away the plain boxes of
// the mesh (src/frontmesh.mjs) stand in the same places; a building that shows its real parts hides them (setNear in src/frontpaint.mjs).
//   partsOf(front) -> { must: [Place], extra: [Place] }      must: what takes the place of the plain boxes. Kept for each front.
//     Place = { part, at: [x, y, z], n: [x, z] (which way it faces), scale: [x, y, z], tint: [r, g, b] | null, floor }
//   chooseParts(list, eyes, { far, close, high, budget, triangles }) -> { near: [[place in the list, floors]], shown: [{ place, size }], triangles }
//   createFrontRig(THREE) -> { object(list, shared, look, kit) -> Object3D or null }
// THREE and the kit are handed in; nothing here touches the page, a clock or the network. The choice depends on where the cameras are, nothing else.
import { outworks, onWall, lightOf, SHOP_KINDS } from './fronts.mjs';
import { pointInShape } from './polygon.mjs';
import { hash32 } from './groundcover.mjs';
import { AREA_LIFT } from './areamesh.mjs';
import { nightTick } from './surfacedraw.mjs';

export const AWNING_PLAIN = 0.45;   // an awning's number below this: plain cloth (always the mesh's own); above: striped, in one of these
const AWNINGS = Object.freeze(['awning-blue', 'awning-red', 'awning-green', 'awning-orange']);
const PAINTED = [null, [0.10, 0.16, 0.34], [0.50, 0.06, 0.05], [0.09, 0.09, 0.10], [0.42, 0.45, 0.48], [0.12, 0.28, 0.22]];   // scooters
const PLASTER = [0.52, 0.47, 0.38];          // the kit's plaster, in the light's numbers: what a tint is measured against
// how far away real parts are shown, how near the finer shapes are used, how high above the camera (metres), and how many triangles at most
export const NEAR = Object.freeze({ good: { far: 55, close: 11, high: 22, budget: 90000 }, best: { far: 110, close: 20, high: 45, budget: 320000 } });

const kept = new WeakMap();
export function partsOf(front) {
  let made = kept.get(front);
  if (!made) kept.set(front, made = place(front));
  return made;
}
function place(front) {
  const must = [], extra = [], { base, ground, storey, floors, win, style, asia, region } = front, lift = front.at[1] ?? 0;
  const plaster = lightOf(front.colour).map((v, i) => Math.min(1.7, v / PLASTER[i])), roll = (a, b, c) => hash32(front.seed ^ (a * 7919 + 13), b, c);
  const put = (list, part, wall, u, y, { out = 0, scale = [1, 1, 1], tint = null, turn = 0, floor = 0 } = {}) => {
    const c = onWall(wall, u), n = turn ? [c.n[0] * Math.cos(turn) - c.n[1] * Math.sin(turn), c.n[0] * Math.sin(turn) + c.n[1] * Math.cos(turn)] : c.n;
    list.push({ part, at: [c.x + c.n[0] * out, lift + y, c.z + c.n[1] * out], n, scale, tint, floor });
  };
  const taken = new Set();   // "wall bay floor" that hold a balcony or an air conditioner
  for (const o of outworks(front)) {
    const wall = front.walls[o.wall], y = base + o.y, h = o.seed >>> 7, floor = o.floor ?? 0;
    if (o.floor) taken.add(`${o.wall} ${o.bay} ${o.floor}`);
    if (o.kind === 'balcony') {
      const kind = front.balconies === 'mixed' ? (h % 5 < 2 ? 'closed' : 'solid') : front.balconies;
      put(must, `balcony-${kind}`, wall, o.u, y + 0.1, { scale: [o.w / 2.66, 1, 1.05 / 1.34], tint: kind === 'open' ? null : plaster, floor });
      if (kind !== 'closed' && h % 11 < 4) put(extra, 'plant-balcony', wall, o.u + (h & 16 ? 0.62 : -0.66), y + 0.1, { out: 0.72, scale: [0.85, 0.85, 0.85] });
      if (asia && kind !== 'closed' && (h >>> 5) % 9 < 3) put(extra, 'laundry-balcony', wall, o.u, y + 0.1, { scale: [0.95, 1, 0.8] });
    } else if (o.kind === 'cooler') put(must, h % 6 === 0 ? 'ac-old' : h % 6 < 4 ? 'ac-std' : 'ac-big', wall, o.u, y, { floor });
    else if (o.kind === 'awning') {
      const tone = (o.seed % 1000) / 1000;
      if (tone < AWNING_PLAIN) continue;
      const part = AWNINGS[Math.floor(((tone - AWNING_PLAIN) / (1 - AWNING_PLAIN)) * 3.999)], n = Math.max(1, Math.round(o.w / 2.9));
      for (let i = 0; i < n; i++) put(must, part, wall, o.u + ((i + 0.5) / n - 0.5) * o.w, y + o.h - 0.06, { scale: [o.w / n / 2.9, 0.68, o.out / 1.13] });
    }
  }
  const cage = ['grille-steel', 'grille-black', 'grille-rust'][(front.seed >>> 4) % 3];
  front.walls.forEach((w, wi) => {
    if (w.hidden || !w.bays.length) return;
    // windows of the flats: cages, washing, plants
    if (style === 'flats' && asia) w.bays.forEach((b, i) => {
      const u = w.margin + (i + 0.5) * w.bay, size = [win.w / 1.5, win.h / 1.5, 1];
      for (let j = Math.max(1, b.blind); j <= floors && j < 14; j++) {
        if (taken.has(`${wi} ${i} ${j}`)) continue;
        const r = roll(wi, i, j), a = r % 100, c = (r >>> 9) % 100, y = base + ground + (j - 1) * storey + win.sill;
        if (a < 15) put(extra, cage, wall(w), u, y, { scale: [size[0] * 0.98, size[1], 0.8] });
        else if (a < 26) put(extra, 'grille-flat', wall(w), u, y, { out: 0.05, scale: size });
        else if (c < 9) put(extra, region === 'sg' || region === 'my' ? 'laundry-pole' : 'laundry-rack', wall(w), u, y);
        else if (c < 12) put(extra, 'laundry-sheets', wall(w), u, y);
        else if (c < 18) put(extra, 'plant-sill', wall(w), u, y, { out: 0.06 });
      }
    });
    // a rain pipe at the end of a wall
    if (['flats', 'shophouse', 'house', 'terrace'].includes(style) && w.len > 4.5 && roll(wi, 3, 3) % 3) put(extra, 'pipe', wall(w), 0.24, base, { out: 0.07, scale: [1, front.top - base, 1] });
    if (w.street && !front.lifted) street(w, wi);
  });
  function wall(w) { return w; }
  // what stands in front of the shops, where there is room between the wall and the road
  function street(w, wi) {
    if (w.free < 1.25) return;
    const stand = (u) => { const e = w.edges.find((q) => u <= q.u0 + q.len) ?? w.edges.at(-1), t = Math.min(1, Math.max(0, (u - e.u0) / e.len)); return base + e.ga + (e.gb - e.ga) * t + (w.court ? AREA_LIFT.pavement : 0.03); };
    const on = (part, u, more) => put(extra, part, w, u, stand(u), more);
    for (let first = 0; first < w.bays.length; first += front.unit) {
      const b = w.bays[first], n = Math.min(front.unit, w.bays.length - first), mid = w.margin + (first + n / 2) * w.bay, wide = n * w.bay, h = roll(wi, first, 31), side = h & 1 ? 1 : -1, r = (h >>> 3) % 100;
      if (SHOP_KINDS.includes(b.kind)) {
        const open = b.kind !== 2, t = b.shop;
        if (open && (t === 'f' || t === 'b') && r < 70) on('prop-stools', mid + side * wide * 0.2, { out: 0.8 });
        if (open && (t === 'c' || t === 'f') && r > 45) on('prop-board', mid - side * wide * 0.3, { out: 0.75, turn: 0.3 * side });
        if (open && t === 'g') on(r < 60 ? 'prop-fruit' : 'prop-boxes', mid + side * wide * 0.22, { out: 0.6 });
        if (open && t === 's' && r < 45) on('prop-boxes', mid + side * wide * 0.25, { out: 0.5 });
        if (open && ['w', 'm', 'r', 'c'].includes(t) && r < 40) on('prop-pots', mid + side * wide * 0.32, { out: 0.55, scale: [0.9, 0.9, 0.8] });
        if (['h', 'o'].includes(t) && r < 50) on('street-planter', mid + side * wide * 0.36, { out: 0.8, scale: [0.7, 0.8, 0.6] });
      }
      const s = (h >>> 12) % 100;
      if (w.free > 2.2 && asia && s < 24) { on('street-scooter', mid + side * wide * 0.3, { out: 1.5, turn: 0.22 * side, tint: PAINTED[(h >>> 19) % PAINTED.length] }); if (s < 9) on('street-scooter', mid + side * (wide * 0.3 - 0.8), { out: 1.52, turn: 0.17 * side, tint: PAINTED[(h >>> 22) % PAINTED.length] }); }
      else if (w.free > 1.8 && s > 94) on('street-bins', mid - side * wide * 0.42, { out: 0.55 });
    }
  }
  // on a flat roof
  if (!front.roofed && !front.lifted && front.area > 24 && style !== 'canopy') {
    const things = style === 'office' || style === 'hotel' || style === 'hall' || style === 'public' ? ['roof-exhaust', 'roof-vent', 'roof-exhaust', 'roof-vent', 'roof-antenna']
      : asia ? ['roof-tank-tall', 'roof-clothesline', 'roof-dish', 'roof-tank-flat', 'roof-vent', 'roof-antenna', 'roof-planters', 'roof-solar'] : ['roof-chimney', 'roof-vent', 'roof-antenna', 'roof-chimney', 'roof-solar'];
    const along = front.walls.find((w) => w.main)?.edges[0].n ?? [0, 1];
    spots(front, Math.min(7, Math.max(1, Math.round(front.area / 75)))).forEach(([x, z], i) => {
      const h = roll(5, i, 9), k = (h >>> 2) % 4, n = [[1, 0], [0, 1], [-1, 0], [0, -1]][k];
      extra.push({ part: things[(h >>> 5) % things.length], at: [x, lift + front.top - front.parapet, z], n: [along[0] * n[0] - along[1] * n[1], along[1] * n[0] + along[0] * n[1]], scale: [1, 1, 1], tint: null });
    });
  }
  return { must, extra };
}
// Up to n places on a roof, well away from its edges and from each other.
function spots(front, n) {
  const { ring } = front, out = [], step = 3.4;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const wide = Math.floor((x1 - x0) / step), deep = Math.floor((z1 - z0) / step), cells = (wide + 1) * (deep + 1), clear = (x, z) => ring.every((a, i) => {
    const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
    return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) > 1.7;
  });
  const used = new Set();
  for (let i = 0; i < n * 5 && out.length < n; i++) {
    const c = hash32(front.seed, i, 41) % cells;
    if (used.has(c)) continue;
    used.add(c);
    const x = x0 + ((c % (wide + 1)) + 0.5) * step, z = z0 + (Math.floor(c / (wide + 1)) + 0.5) * step;
    if (pointInShape(x, z, ring) && clear(x, z)) out.push([x, z]);
  }
  return out;
}

// ---- what to show ----
function distanceTo(front, eye) {
  let b = front.box;
  const dx = Math.max(b[0] - eye[0], 0, eye[0] - b[2]), dz = Math.max(b[1] - eye[2], 0, eye[2] - b[3]), dy = Math.max(0, eye[1] - (front.top + (front.at[1] ?? 0)));
  return Math.hypot(dx, dy, dz);
}
// eyes: where the cameras are. triangles(part, size) -> how many. The nearest buildings come first; one shows its real parts only if all that replace
// its plain boxes fit, so nothing is ever missing.
export function chooseParts(list, eyes, { far, close, high, budget, triangles }) {
  const order = [];
  list.forEach((f, i) => { const d = Math.min(...eyes.map((e) => distanceTo(f, e))); if (d <= far) order.push([d, i]); });
  order.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const near = [], shown = [], top = Math.max(...eyes.map((e) => e[1]));
  let sum = 0;
  const sizeOf = (p) => (eyes.some((e) => Math.hypot(p.at[0] - e[0], p.at[1] - e[1], p.at[2] - e[2]) < close) ? 'full' : 'light');
  for (const [, i] of order) {
    // up to which floor the real parts go: a tower's upper floors keep their plain boxes
    const f = list[i], foot = f.base + (f.at[1] ?? 0) + f.ground, floors = Math.min(f.floors, 250, Math.max(0, Math.floor((Math.max(top, foot) + high - foot) / f.storey)));
    const sized = partsOf(f).must.filter((p) => p.floor <= floors).map((place) => ({ place, size: sizeOf(place) })), cost = sized.reduce((n, s) => n + triangles(s.place.part, s.size), 0);
    if (sum + cost > budget) break;
    sum += cost; near.push([i, floors]); shown.push(...sized);
  }
  for (const [i] of near) for (const place of partsOf(list[i]).extra) {
    if (place.at[1] > top + high + 6 || eyes.every((e) => Math.hypot(place.at[0] - e[0], place.at[1] - e[1], place.at[2] - e[2]) > far)) continue;
    const size = sizeOf(place), cost = triangles(place.part, size);
    if (sum + cost > budget) return { near, shown, triangles: sum };
    sum += cost; shown.push({ place, size });
  }
  return { near, shown, triangles: sum };
}

// ---- drawing them ----
const MOVE = 2.5;          // metres a camera moves before the parts are chosen again
const MAX_EYES = 3;        // the view, a camera preview, a recording
export function createFrontRig(THREE) {
  let kit = null, rig = null, materials = null, list = null, shared = null, near = null, eyes = [], dirty = true;
  const shapes = new Map(), copies = new Map();   // "part size group" -> geometry; -> InstancedMesh
  const sizeOf = (part, size) => kit.get(part).sizes[size] ?? kit.get(part).sizes.full;
  const count = new Map(), triangles = (part, size) => {
    const key = `${part} ${size}`;
    if (!count.has(key)) count.set(key, Object.values(sizeOf(part, size)).reduce((n, g) => n + g.indices.length / 3, 0));
    return count.get(key);
  };
  function shape(part, size, group) {
    const g = sizeOf(part, size)[group];
    let made = shapes.get(g);
    if (!made) {
      made = new THREE.BufferGeometry();
      made.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
      made.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
      made.setAttribute('color', new THREE.BufferAttribute(g.colours, 4, true));
      made.setIndex(new THREE.BufferAttribute(g.indices, 1));
      shapes.set(g, made);
    }
    return made;
  }
  // the kit's fourth colour byte is not see-through-ness but how metallic (high half) and how rough (low half) the surface is
  const surfaced = (material) => {
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nfloat kitByte = floor(vColor.a * 255.0 + 0.5); roughnessFactor = max(0.08, mod(kitByte, 16.0) / 15.0);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (dot(normal, vec3(viewMatrix[1])) < -0.5) diffuseColor.rgb *= vec3(0.92, 0.74, 0.84);')   // as in frontpaint.mjs: the green light of the lawn would be wrong here
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = floor(kitByte / 16.0) / 15.0;');
    };
    material.customProgramCacheKey = () => 'front-kit';
    return material;
  };
  const makeMaterials = () => ({
    solid: surfaced(new THREE.MeshStandardMaterial({ vertexColors: true })),
    leaf: surfaced(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide })),
    glass: new THREE.MeshStandardMaterial({ color: '#9fb4b8', roughness: 0.1, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  });
  const m = new THREE.Matrix4(), tint = new THREE.Color(), eye = new THREE.Vector3();
  function fill() {
    const wanted = new Map(), chosen = chooseParts(list, eyes.map((e) => e.at), { ...near, triangles });
    for (const s of chosen.shown) for (const group of Object.keys(sizeOf(s.place.part, s.size))) {
      const key = `${s.place.part} ${s.size} ${group}`;
      if (!wanted.has(key)) wanted.set(key, { ...s, group, places: [] });
      wanted.get(key).places.push(s.place);
    }
    for (const [key, mesh] of copies) if (!wanted.has(key)) { mesh.count = 0; mesh.visible = false; }
    for (const [key, { place, size, group, places }] of wanted) {
      let mesh = copies.get(key);
      if (!mesh || mesh.instanceMatrix.count < places.length) {
        if (mesh) { rig.remove(mesh); mesh.dispose(); }
        mesh = new THREE.InstancedMesh(shape(place.part, size, group), materials[group], Math.ceil(places.length * 1.5) + 4);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3), 3);
        mesh.frustumCulled = false; mesh.receiveShadow = group !== 'glow'; mesh.raycast = () => {};
        mesh.userData = { finishOnly: true, frontPart: group };   // Photo picture reads the group
        copies.set(key, mesh); rig.add(mesh);
      }
      mesh.material = materials[group]; mesh.count = places.length; mesh.visible = true;
      places.forEach((p, i) => {
        // right, up and out of the wall, each as long as the part is stretched
        const [nx, nz] = p.n, [a, b, c] = p.scale;
        m.set(nz * a, 0, nx * c, p.at[0], 0, b, 0, p.at[1], -nx * a, 0, nz * c, p.at[2], 0, 0, 0, 1);
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, p.tint && group === 'solid' ? tint.setRGB(...p.tint) : tint.setRGB(1, 1, 1));
      });
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    }
    shared.setNear(chosen.near);
    rig.userData.frontParts = { buildings: chosen.near.length, parts: chosen.shown.length, triangles: chosen.triangles };
  }
  function make() {
    // a LOD is the one object three.js asks about the camera just before it gathers what is under it
    rig = new THREE.LOD();
    rig.update = (camera) => {
      eye.setFromMatrixPosition(camera.matrixWorld);
      const at = [eye.x, eye.y, eye.z], mine = eyes.find((e) => e.camera === camera);
      if (!mine) { eyes = [{ camera, at }, ...eyes].slice(0, MAX_EYES); dirty = true; }
      else if (Math.hypot(at[0] - mine.at[0], at[1] - mine.at[1], at[2] - mine.at[2]) > MOVE) { mine.at = at; eyes = [mine, ...eyes.filter((e) => e !== mine)]; dirty = true; }
      if (dirty && list) { dirty = false; fill(); }
    };
    rig.raycast = () => {};
    rig.userData = { finishOnly: true, footing: true, tick: nightTick((dark) => materials?.glow.color.setScalar(0.45 + 1.1 * dark)) };
  }
  return {
    // The one object that shows the parts of these fronts (the same object every time), or null without a kit or at a level that shows none.
    object(nextList, nextShared, look, nextKit) {
      near = NEAR[look?.level] ?? null;
      if (!nextKit || !near || !nextList?.length) { nextShared?.setNear([]); return null; }
      if (!rig) make();
      if (kit !== nextKit) { kit = nextKit; count.clear(); }
      materials ??= makeMaterials();
      list = nextList; shared = nextShared; dirty = true;
      return rig;
    },
  };
}
