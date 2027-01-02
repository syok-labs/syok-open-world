// How a world is turned into three.js objects. One copy, used by the Scene Builder view (editor.js, panels.js, shoot-panel.js) and by View Maker,
// so a world looks the same in both. The caller hands in its own THREE; nothing here touches the page, a renderer or the network.
//  - scene meshes come from buildScene (editor/scene.mjs): items (itemsInto), the height grid (terrainObject), sun and fog (applySky).
//  - the Look (finish.mjs): with `finish` = { style, level, wear? } above 'plain', detailed shapes (richdraw.mjs) and surfaces (surfaces.mjs) are used.
//    With no `finish`, or level 'plain', everything is drawn exactly as before.
//  - cast comes from buildCastPlan (editor/shoot-panel.mjs): castObject makes one member, poseCast places it at a time.
import { isPanelItem, poseAt } from './editor/shoot-panel.mjs';
import { terrainMesh, paintedMesh, MATERIAL_COLOURS } from './terrain.mjs';
import { heldPhoto, photoUV } from './groundphoto.mjs';
import { buildKind } from './kinds.mjs';
import { figureParts, figureScale, strideOf, castLooks } from './look.mjs';
import { jointedParts, restOf, wrapPoints, wrapIndex, JOINT, JOINTS, PARENT } from './skeleton.mjs';
import { bodyAt } from './acts.mjs';
import { animatePose, poseAngles, phaseOf } from './animate.mjs';
import { BODY_HEIGHT, NECK_Y, HEAD_CENTRE, DEFAULT_SKIN } from './face.mjs';
import { createSway, animalChains, personChains, scaleChains, phaseOf as windPhase, angleOf, SWAY_DEFAULT } from './sway.mjs';
import { isAnimalKind } from './kinds-animals.mjs';
import { gaitOf, gaitAngles, wriggleAt } from './gait.mjs';
import { richFor, seedOf } from './richdraw.mjs';
import { surfaceMaterial, partGeometry, partSurface } from './surfaces.mjs';
import { DEFAULT_STYLE, DEFAULT_WEAR, castsShadow } from './finish.mjs';
import { lampRig } from './surfacedraw.mjs';
import './richkinds.mjs';
import { Kit } from './buildkit.mjs';
import { car, CAR_COLOURS } from './build-car.mjs';
import { createFrontDraw } from './frontdraw.mjs';
import { pictureSet, claimPictures, dressWithPictures, chooseParts, areaOf, wallsAndRoof, hideWhenDrawn } from './assetsurfaces.mjs';

export const CAST_COLOURS = Object.freeze({ vehicle: 0xffb000, selected: 0xff2d55 });
// The look of each person of a crowd: from their place in it, so the same crowd is always dressed the same, and neighbours differ.
export const crowdLooks = (id, count) => [...castLooks(Array.from({ length: count }, (_, i) => ({ id: `${id}:${i}`, kind: 'person' }))).values()];

export function createWorldDraw(THREE) {
  const deg = Math.PI / 180;
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const GEO = {
    box: boxGeo,
    cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
    cone: new THREE.ConeGeometry(0.5, 1, 24),
    sphere: new THREE.SphereGeometry(0.5, 24, 16),
    plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    ceiling: new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2),
  };
  // ---- items ----
  // One BufferGeometry per distinct mesh: the scene gives the same arrays back while an item is unchanged, so edits elsewhere do not rebuild them.
  const trimeshGeos = new WeakMap();
  function trimeshGeometry(t) {
    let g = trimeshGeos.get(t.positions);
    if (!g) {
      g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(t.positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(t.normals, 3));
      if (t.uvs) g.setAttribute('uv', new THREE.Float32BufferAttribute(t.uvs, 2));
      if (t.tint) g.setAttribute('color', new THREE.Float32BufferAttribute(t.tint, 3));
      g.setIndex(t.indices);
      g.computeBoundingSphere();
      trimeshGeos.set(t.positions, g);
    }
    return g;
  }
  const AREA_SURFACES = {
    water: { kind: 'water', texture: 'pond', roughness: 0.12 }, grass: { kind: 'groundpatch', texture: 'lawn' },
    wood: { kind: 'groundpatch', texture: 'soil' }, pavement: { kind: 'groundpatch', texture: 'paving' },
  };
  // ---- the Look: detailed shapes ----
  const isRich = (finish) => !!finish && !!finish.level && finish.level !== 'plain';
  const lookOf = (finish) => ({ level: finish.level, style: finish.style ?? DEFAULT_STYLE, wear: finish.wear ?? DEFAULT_WEAR });
  // The height grid's params are two long arrays, and the store hands out fresh copies of them on every read: stringifying them on each brush move is
  // slow. A version number stands in for them, raised only when a number in them differs from the last drawing.
  const grids = new Map(); // "layer/id" -> { heights, materials, version }
  const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  function keyOfParams(item) {
    if (item.kind !== 'heightgrid') return item.params;
    // everything else in the params stays in the key as it is (size, cell, and what stands on the ground: grass is worked out again when a thing moves)
    const { heights, materials, ...rest } = item.params, at = `${item.layer}/${item.id}`;
    let last = grids.get(at);
    if (!last || !sameList(last.heights, heights) || !sameList(last.materials, materials)) grids.set(at, (last = { heights, materials, version: (last?.version ?? 0) + 1 }));
    return [rest, last.version];
  }
  // What the drawer of an item made, as geometries. Kept while the item's id, kind, params, material and the look stay the same.
  function builder() {
    let kept = new Map(), used = new Map(), copies = [];
    return {
      made(item, finish) {
        const drawer = richFor(item.kind);
        if (!drawer) return null;
        // the up to 200 trees of a loaded map: always the lighter detail, so a whole wood stays quick to draw
        const mapTree = item.kind === 'tree' && /^map-t-\d+$/.test(item.id);
        const look = mapTree ? { ...lookOf(finish), level: 'good' } : lookOf(finish), key = JSON.stringify([item.layer, item.id, item.kind, keyOfParams(item), item.material ?? null, item.pictures ?? null, look]);
        let entry = used.get(key) ?? kept.get(key);
        if (!entry || entry.drawer !== drawer) {
          const out = drawer.build(item, { ...look, seed: seedOf(mapTree ? `map-tree-${Number(item.id.slice(6)) % 5}` : item.id) });
          entry = { drawer, look, meshes: out ? out.meshes.map((r) => ({ ...r, geometry: richGeometry(r) })) : null };
        }
        used.set(key, entry);
        return entry.meshes ? entry : null;
      },
      // one three.js object for one mesh of a RichObject
      object(r, look, userData, selected) {
        const made = selected // a selected thing turns the selection colour, as its plain parts do
          ? { material: new THREE.MeshStandardMaterial({ color: CAST_COLOURS.selected, side: r.surface.doubleSide ? THREE.DoubleSide : THREE.FrontSide }) }
          : surfaceMaterial(THREE, r.surface, { ...look, vertexColors: !!r.colors, instanced: !!r.instances, sway: !!r.sway });
        let obj;
        if (r.instances) {
          obj = new THREE.InstancedMesh(r.geometry, made.material, r.instances.length / 16);
          obj.instanceMatrix.array.set(r.instances);
          copies.push(obj);
        } else obj = new THREE.Mesh(r.geometry, made.material);
        obj.castShadow = r.castShadow !== false && !r.finishOnly && castsShadow(made.material); obj.receiveShadow = true; // no effect at 'plain'
        if (made.depthMaterial) obj.customDepthMaterial = made.depthMaterial;   // a surface that moves its points: its shadow moves with them
        if (made.bounds) r.geometry.boundingSphere = made.bounds(r.geometry);   // a surface that moves its points far says how far, so the thing is not left out at the edge of the view
        obj.userData = { ...userData, rich: true, ...(r.finishOnly ? { finishOnly: true } : {}), ...(made.tick ? { tick: made.tick } : {}) };
        return obj;
      },
      // drops what the last drawing no longer uses; call before drawing again
      begin() { for (const c of copies) c.dispose(); copies = []; used = new Map(); },
      end() {
        for (const [key, entry] of kept) if (used.get(key) !== entry) for (const r of entry.meshes ?? []) r.geometry.dispose();
        kept = used;
      },
    };
  }
  function richGeometry(r) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(r.normals, 3));
    if (r.colors) g.setAttribute('color', new THREE.BufferAttribute(r.colors, 3));
    if (r.uvs) g.setAttribute('uv', new THREE.BufferAttribute(r.uvs, 2));
    if (r.sway) g.setAttribute('sway', new THREE.BufferAttribute(r.sway, 1));
    g.setIndex(new THREE.BufferAttribute(r.indices, 1));
    g.computeBoundingSphere();
    return g;
  }
  const items = builder(), extras = builder(), fronts = createFrontDraw(THREE);
  const place = (obj, item) => { obj.position.set(...item.position); obj.rotation.set(0, item.rotationY * deg, 0); obj.scale.setScalar(item.scale); };

  // Every item of the scene into `group`. The height grid and the cast, cameras and routes are drawn separately.
  // Every object added is a direct child of `group` with userData { layer, id }, so picking, moving and falling work on it.
  // town: scene.fronts, the fronts of the map's buildings (frontdraw.mjs); without it they are plain blocks. kit: the ready-made parts for them
  // (frontkit.mjs), or null while they are not loaded.
  function itemsInto(group, meshes, { finish, fronts: town = null, kit = null } = {}) {
    const rich = isRich(finish), done = new Map(); // "layer/id" -> drawn as one detailed shape
    const takers = new Map(), used = new Set(); // things that name a free material (drawn with it above 'plain' only)
    const taker = (m, part) => {
      if (!rich || !m.pictures || m.selected) return;
      const key = `${m.layer}/${m.id}`;
      if (!takers.has(key)) takers.set(key, { pictures: m.pictures, kind: m.kind, origin: m.item?.position ?? m.position, parts: [] });
      takers.get(key).parts.push(part);
    };
    items.begin(); fronts.begin(town);
    let sky = town ? fronts.sky() : null;   // one tick for the whole town
    for (const m of meshes) {
      if (m.type === 'terrain') continue;
      if (isPanelItem(m.layer, m)) continue;
      if (m.type === 'trimesh') { // a loaded building or road
        if (town && m.front !== undefined && !m.selected) {   // a building with windows, doors and shops
          const own = rich && m.pictures ? { ...(m.pictures.main ? { main: picturesFor(m.pictures.main, used) } : {}), ...(m.pictures.roof ? { roof: picturesFor(m.pictures.roof, used) } : {}) } : null;
          const b = fronts.mesh(m, rich ? lookOf(finish) : null, own);
          b.position.set(...m.position);
          b.userData = { layer: m.layer, id: m.id, footing: true, ...(sky ? { tick: sky } : {}) }; sky = null;
          // for Photo picture (site/editor/photo-copy.js), which cannot run the painting: not listed, so that nothing copies it
          Object.defineProperty(b.userData, 'front', { value: town.list[m.front] });
          b.castShadow = b.receiveShadow = true;
          group.add(b);
          continue;
        }
        const road = m.kind === 'ribbon' || m.kind === 'area';
        // water, lawns, wood floors and pavements take the Look's own surfaces above 'plain'
        const made = rich && m.kind === 'area' && !m.selected ? surfaceMaterial(THREE, { colour: m.colour, ...AREA_SURFACES[m.cover] }, { ...lookOf(finish), seed: seedOf(m.id), vertexColors: false, instanced: false, sway: false }) : null;
        const material = made?.material ?? new THREE.MeshStandardMaterial({ color: m.colour, roughness: m.material?.roughness ?? 0.9, metalness: Math.min(m.material?.metalness ?? 0, 0.35), flatShading: !!m.flat, vertexColors: !!m.trimesh.tint });
        const front = m.cover === 'water' || m.cover === 'pavement' ? -3 : -1;   // water and pavements win over the lawn they lie on
        if (road) Object.assign(material, { polygonOffset: true, polygonOffsetFactor: front, polygonOffsetUnits: front });
        const tm = new THREE.Mesh(trimeshGeometry(m.trimesh), material);
        tm.position.set(...m.position);
        if (m.rotation) tm.rotation.set(m.rotation[0] * Math.PI / 180, m.rotation[1] * Math.PI / 180, m.rotation[2] * Math.PI / 180);
        tm.userData = { layer: m.layer, id: m.id, ...(m.kind === 'extrusion' ? { footing: true } : {}), ...(made?.tick ? { tick: made.tick } : {}) };
        tm.receiveShadow = true;
        tm.castShadow = m.kind !== 'area';
        if (m.kind === 'area' && m.photo && heldPhoto(m.photo)) Object.assign(tm, { visible: false, raycast: () => {} });   // the aerial photo already shows what lies there, and what is hidden is not clicked
        group.add(tm);
        if (rich && m.pictures && !m.selected) pictureTrimesh(tm, m, used);
        continue;
      }
      if (rich && m.item) {
        const key = `${m.layer}/${m.id}`;
        if (!done.has(key)) {
          const entry = items.made(m.item, finish);
          done.set(key, !!entry);
          for (const r of entry?.meshes ?? []) {
            const obj = items.object(r, entry.look, { layer: m.layer, id: m.id }, m.selected); place(obj, m.item); group.add(obj);
            taker(m, { object: obj, name: r.surface.texture, kind: r.surface.kind, colour: r.surface.colour, cover: !!r.finishOnly });
          }
        }
        if (done.get(key)) continue;
      }
      let geometry = GEO[m.type] ?? GEO.box, made, spec = null;
      if (m.ceiling) {   // one face that looks down: seen from inside the room, not from above it
        geometry = GEO.ceiling;
        made = { material: new THREE.MeshStandardMaterial({ color: m.colour, roughness: 0.95, emissive: m.colour, emissiveIntensity: 0.25, side: THREE.FrontSide }) };
      } else if (rich) {
        const ctx = { ...lookOf(finish), seed: seedOf(m.id) };
        geometry = partGeometry(THREE, m, ctx) ?? geometry;
        spec = partSurface(m, ctx);
        made = surfaceMaterial(THREE, spec, { ...ctx, vertexColors: false, instanced: false, sway: false });
      } else made = { material: new THREE.MeshStandardMaterial({ color: m.colour, side: m.type === 'plane' ? THREE.DoubleSide : THREE.FrontSide, ...(m.material ? { roughness: m.material.roughness, metalness: m.material.metalness } : {}) }) };
      const mesh = new THREE.Mesh(geometry, made.material);
      mesh.position.set(...m.position);
      mesh.rotation.set(m.rotation[0] * deg, m.rotation[1] * deg, m.rotation[2] * deg);
      mesh.scale.set(m.size[0] || 1, m.type === 'plane' ? 1 : m.size[1], m.size[2] || 1);
      mesh.receiveShadow = true; mesh.castShadow = !m.ceiling && castsShadow(made.material); // only drawn with shadows above 'plain'; a ceiling must not black out the room
      mesh.userData = { layer: m.layer, id: m.id, ...(m.ceiling ? { ceiling: true } : {}), ...(made.tick ? { tick: made.tick } : {}) };
      group.add(mesh);
      taker(m, { object: mesh, name: spec?.texture, kind: spec?.kind, colour: spec?.colour, round: !!spec?.round });
    }
    items.end();
    for (const t of takers.values()) pictureThing(t, used);
    claimPictures(itemsChannel, used);
    const parts = town ? fronts.parts(rich ? lookOf(finish) : null, kit) : null;
    if (parts) group.add(parts);
    // the Look: a few small real lights under the nearest lamps at night (surfacedraw.mjs)
    const rig = rich ? lampRig(THREE, group.children, lookOf(finish)) : null;
    if (rig) group.add(rig);
  }

  // ---- free materials (assetsurfaces.mjs) ----
  const itemsChannel = {}, groundChannel = {};   // what this view's things and its ground use
  const picturesFor = (id, used) => { used.add(id); return pictureSet(THREE, id); };
  function pictureThing({ pictures, kind, origin, parts }, used) {
    const solid = parts.filter((p) => !p.cover);
    const chosen = chooseParts(solid.map((p) => ({ name: p.name === 'tiles' ? 'rooftile' : p.name, kind: p.kind, colour: p.colour, area: areaOf(p.object.geometry, p.object.scale) })), kind);
    for (const where of ['main', 'roof']) {
      if (!pictures[where] || !chosen[where].length) continue;
      const set = picturesFor(pictures[where], used);
      for (const i of chosen[where]) {
        const { object, round, kind: surface } = solid[i];
        dressWithPictures(THREE, object.material, set, { origin: round ? object.position.toArray() : origin, round });
        if (surface === 'groundpatch') for (const c of parts) if (c.cover) hideWhenDrawn(c.object, set);
      }
    }
  }
  // a loaded road takes it all over; a loaded building on its walls and, if named, its roof
  function pictureTrimesh(mesh, m, used) {
    const origin = m.position;
    if (m.kind !== 'extrusion') { if (m.pictures.main) dressWithPictures(THREE, mesh.material, picturesFor(m.pictures.main, used), { origin }); return; }
    const both = [mesh.material, mesh.material.clone()];
    [m.pictures.main, m.pictures.roof].forEach((id, i) => { if (id) dressWithPictures(THREE, both[i], picturesFor(id, used), { origin }); });
    mesh.geometry = wallsAndRoof(THREE, mesh.geometry);
    mesh.material = both;
  }

  // ---- the Dutch aerial photo (./groundphoto.mjs): a second skin over the ground, following its height, under the roads and buildings ----
  const photoSkins = new WeakMap();   // picture -> its one material, kept across redraws
  function photoLayer(ground, m, photo) {
    let material = photoSkins.get(photo.image);
    if (!material) {
      const map = new THREE.CanvasTexture(photo.image);
      map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
      // pushed back less than the ground (so it wins over it) and more than a road (so the road wins over it)
      material = new THREE.MeshStandardMaterial({ map, color: '#c4c4c4' /* the photo already holds real sunlight, so the scene adds less */, roughness: 0.95, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 0.5 });
      photoSkins.set(photo.image, material);
    }
    const at = ground.getAttribute('position'), uv = new Float32Array(at.count * 2), where = photoUV(photo.place, photo.plan);
    for (let k = 0; k < at.count; k++) uv.set(where(at.getX(k) + m.position[0], at.getZ(k) + m.position[2]), k * 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', at); g.setAttribute('normal', ground.getAttribute('normal'));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ground.getIndex());
    ground.addEventListener('dispose', () => g.dispose());
    const skin = new THREE.Mesh(g, material);
    skin.name = 'aerial-photo'; skin.receiveShadow = true;
    skin.raycast = () => {};   // the ground underneath is what is picked and brushed
    return skin;
  }

  // ---- the height grid ----
  const colours = MATERIAL_COLOURS.map((h) => new THREE.Color(h));
  // m is the scene mesh of type 'terrain'. Above level 'plain' its material is the surface of kind 'ground' (vertex colours).
  function terrainObject(m, { finish } = {}) {
    // the paint's borders are drawn smoothly (a wire proxy of a scan keeps its plain squares)
    const mesh = (m.label === 'captured' ? terrainMesh : paintedMesh)({ kind: 'heightgrid', ...m.terrain }), paint = mesh.paint ?? m.terrain.materials;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
    const col = new Float32Array(paint.length * 3);
    paint.forEach((mi, k) => { col[k * 3] = colours[mi].r; col[k * 3 + 1] = colours[mi].g; col[k * 3 + 2] = colours[mi].b; });
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(mesh.indices);
    g.computeBoundingSphere();
    g.userData.gridPoints = m.terrain.materials.length;   // the grid's own points come first
    const made = isRich(finish)
      ? surfaceMaterial(THREE, { colour: '#ffffff', roughness: 0.95, kind: 'ground' }, { ...lookOf(finish), vertexColors: true, instanced: false, sway: false })
      : { material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }) };
    // polygonOffset pushes the terrain back a little so flat roads and ponds of a template draw over flat ground.
    Object.assign(made.material, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, wireframe: m.label === 'captured' }); // a captured collision proxy is drawn as a wire so the splat stays visible
    const obj = new THREE.Mesh(g, made.material);
    obj.castShadow = obj.receiveShadow = true;
    obj.userData.ground = true;   // weather-view.js darkens or whitens it in rain and snow
    if (made.tick) obj.userData.tick = made.tick;
    obj.position.set(...m.position);
    const photo = m.photo ? heldPhoto(m.photo) : null;
    if (photo) obj.add(photoLayer(g, m, photo));
    if (isRich(finish) && m.pictures?.main && m.label !== 'captured') dressWithPictures(THREE, made.material, picturesFor(m.pictures.main, new Set()), { ground: true });
    return obj;
  }
  // What the drawer registered for 'heightgrid' adds on top of the ground (grass tufts, pebbles): an Object3D, or null. It is not picked or brushed.
  function terrainExtras(m, { finish } = {}) {
    extras.begin();
    const entry = isRich(finish) && m?.item && !(m.photo && heldPhoto(m.photo)) ? extras.made(m.item, finish) : null;
    let holder = null;
    if (entry) {
      holder = new THREE.Group();
      place(holder, m.item);
      for (const r of entry.meshes) holder.add(extras.object(r, entry.look, { layer: m.layer, id: m.id, ground: true }, false));
    }
    extras.end();
    // grass and pebbles do not grow through a free material
    const used = new Set();
    if (isRich(finish) && m?.pictures?.main && m.label !== 'captured') { const set = picturesFor(m.pictures.main, used); if (holder) hideWhenDrawn(holder, set); }
    claimPictures(groundChannel, used);
    return holder;
  }

  // The things in `group` that move by themselves. A view that draws often keeps this list from one rebuild to the next instead of walking the tree.
  function tickers(group) {
    const list = [];
    group.traverse((o) => { if (o.userData.tick) list.push(o); });
    return list;
  }
  // Runs the ticks of everything in `group` (or in a list from tickers) for this time. Returns how many ran (0 = nothing moves).
  function tick(group, time, env) {
    const list = Array.isArray(group) ? group : tickers(group);
    let n = 0;
    for (const o of list) { o.userData.tick(time, env); if (!o.userData.tick.still) n++; }   // a `still` tick only follows the sky
    return n;
  }

  // ---- sun, sky colour and fog ----
  function makeLights() {
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 2.2); // colours and strength follow the sky
    const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(30, 50, 40);
    return { hemi, sun };
  }
  // s is scene.sky from buildScene; centre is the point the sun is aimed at.
  function applySky(s, { scene, sun, hemi, centre }) {
    scene.userData.sky = s; // the Look's sky, sky light and night are worked out from it (finish-scene.js)
    scene.background = new THREE.Color(s.backgroundHex);
    scene.fog = new THREE.FogExp2(new THREE.Color(s.backgroundHex), s.fogDensity);
    sun.color.setRGB(...s.sunColor);
    sun.intensity = 3 * s.sunIntensity;
    sun.position.set(centre.x + s.direction[0] * 80, centre.y + s.direction[1] * 80, centre.z + s.direction[2] * 80);
    sun.target.position.copy(centre); sun.target.updateMatrixWorld();
    hemi.color.setRGB(...s.ambient.map((v) => Math.min(1, v * 1.6)));
    hemi.groundColor.setRGB(...s.ambient.map((v) => v * 0.6));
    hemi.intensity = 2.2;
  }

  // ---- cast ----
  const PART_GEO = { box: boxGeo, cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 16), cone: new THREE.ConeGeometry(0.5, 1, 20), sphere: new THREE.SphereGeometry(0.5, 16, 12) };
  const lambert = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 });
  // ---- the real head of a person with a face, from the GNM model: a box until the model is loaded. Loading it (faces.ensure) is the caller's choice ----
  const headGeos = new Map(); // JSON of the face -> [{ name, colour, roughness, geometry }]; kept between redraws, oldest dropped past 16
  function headGroup(face, faces, own) {
    const g = new THREE.Group(); g.position.y = BODY_HEIGHT - NECK_Y;
    const skin = face.skin ?? DEFAULT_SKIN;
    if (faces.state() !== 'ready') {
      const box = new THREE.Mesh(boxGeo, own(lambert(skin))); box.scale.set(0.26, 0.34, 0.3); box.position.set(...HEAD_CENTRE); g.add(box);
      return g;
    }
    const key = JSON.stringify(face);
    let geos = headGeos.get(key);
    if (!geos) {
      geos = faces.pieces(face).map((p) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(p.positions, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3)); geometry.setIndex(new THREE.BufferAttribute(p.indices, 1));
        geometry.computeBoundingSphere();
        return { name: p.name, colour: p.colour, roughness: p.roughness, geometry };
      });
      headGeos.set(key, geos);
      while (headGeos.size > 16) { const k = headGeos.keys().next().value; headGeos.get(k).forEach((x) => x.geometry.dispose()); headGeos.delete(k); }
    }
    for (const p of geos) g.add(new THREE.Mesh(p.geometry, own(new THREE.MeshStandardMaterial({ color: p.name === 'skin' ? skin : p.colour, roughness: p.roughness, metalness: 0 }))));
    return g;
  }
  // A vehicle of the cast is the same car as the shelf's detailed one (src/build-car.mjs), turned so its front is +z (heading 0).
  let carMeshes = null;
  function vehicle(colour, own) {
    if (!carMeshes) {
      const K = new Kit();
      car(K, { length: 4.2, width: 1.8, bodyColour: 0 }, { best: false });
      carMeshes = K.finish().meshes.map((m) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(m.positions, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3)); geometry.setIndex(new THREE.BufferAttribute(m.indices, 1));
        geometry.rotateY(-Math.PI / 2); geometry.computeBoundingSphere();
        return { geometry, colour: m.surface.colour, painted: m.surface.colour === CAR_COLOURS[0] };
      });
    }
    const g = new THREE.Group(), mats = new Map();
    for (const m of carMeshes) {
      const c = m.painted ? colour : m.colour;
      if (!mats.has(c)) mats.set(c, own(lambert(c)));
      g.add(new THREE.Mesh(m.geometry, mats.get(c)));
    }
    return g;
  }
  // Loose parts (sway.mjs): each segment's meshes go into a group that turns about its joint. At rest the groups do nothing at all.
  function hang(object, meshes, chains, from = [0, 0, 0]) {
    return chains.map((c) => {
      let parent = object, at = from;
      return c.segments.map((s) => {
        const g = new THREE.Group(); g.position.set(s.pivot[0] - at[0], s.pivot[1] - at[1], s.pivot[2] - at[2]); parent.add(g);
        for (const i of s.parts) { const m = meshes[i]; m.position.set(m.position.x - s.pivot[0], m.position.y - s.pivot[1], m.position.z - s.pivot[2]); g.add(m); }
        parent = g; at = s.pivot;
        return g;
      });
    });
  }
  // ---- people ----
  // A figure's parts hang from its joints (skeleton.mjs), so it can bend; in the rest pose it is the figure of look.mjs, the one Export GLB writes.
  const JOINT_GEO = new THREE.SphereGeometry(0.5, 10, 6);   // the round joints are small and mostly inside their neighbours
  const geoOf = (p) => (p.small ? JOINT_GEO : PART_GEO[p.shape]);
  const restPlaces = (look) => restOf(look).joints.map((j) => j.pos);
  const local = new THREE.Matrix4(), lq = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1);
  const localMatrix = (p, rest) => local.compose(new THREE.Vector3(p.offset[0] - rest[0], p.offset[1] - rest[1], p.offset[2] - rest[2]), lq.setFromAxisAngle(zAxis, p.tilt * deg), new THREE.Vector3(...p.size));
  // All the parts of one colour on one joint are one mesh, so a jointed figure draws no more pieces than the stiff one did.
  const merged = new Map();
  function mergedGeometry(parts, rest) {
    const key = JSON.stringify([rest, parts.map((p) => [p.shape, p.small, p.size, p.offset, p.tilt])]);
    let g = merged.get(key);
    if (g) return g;
    const position = [], normal = [], uv = [], index = [];
    for (const p of parts) {
      const one = geoOf(p).clone().applyMatrix4(localMatrix(p, rest)), from = position.length / 3;
      for (const v of one.getAttribute('position').array) position.push(v);
      for (const v of one.getAttribute('normal').array) normal.push(v);
      for (const v of one.getAttribute('uv').array) uv.push(v);
      for (const i of one.getIndex().array) index.push(i + from);
      one.dispose();
    }
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index); g.computeBoundingSphere();
    merged.set(key, g);
    while (merged.size > 1500) { const k = merged.keys().next().value; merged.get(k).dispose(); merged.delete(k); }
    return g;
  }
  // The part of a skirt or sarong below the hips: one geometry whose points are moved with the legs (skeleton.mjs wrapPoints).
  function wrapGeometry(points, index) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((points.length / 3) * 2), 2));
    g.setIndex(index); g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
  function moveWrap(g, points, from = 0) { g.getAttribute('position').array.set(points, from); }
  function wrapMoved(g) { g.getAttribute('position').needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); }
  // The long hair, scarf, skirt and sarong that sway (sway.mjs): where each turns, worked out from the figure's own parts.
  function personLoose(list, look, realHead) {
    const whole = personChains(figureParts(look, { realHead })), below = personChains(list.filter((p) => p.shape === 'wrap'));
    return whole.map((c) => {
      const index = list.findIndex((p) => p.part === c.name && (p.shape === 'wrap' || c.type !== 'skirt'));
      // a skirt's point stays on the hips, so what swings turns about the hips; a sarong keeps the turning point it had
      const from = c.name === 'skirt' ? below[0] : c;
      return { ...from, segments: from.segments.map((s) => ({ ...s, parts: [index] })) };
    });
  }
  function person(e, faces, own) {
    const object = new THREE.Group(), realHead = !!(e.face && faces), mats = new Map();
    const list = jointedParts(e.look, { realHead }), rest = restPlaces(e.look), stand = rest.map(() => STRAIGHT);
    const material = (colour) => { if (!mats.has(colour)) mats.set(colour, own(lambert(colour))); return mats.get(colour); };
    const joints = rest.map((at, j) => {
      const g = new THREE.Group(), up = PARENT[j];
      g.position.set(at[0] - (up < 0 ? 0 : rest[up][0]), at[1] - (up < 0 ? 0 : rest[up][1]), at[2] - (up < 0 ? 0 : rest[up][2]));
      return g;
    });
    joints.forEach((g, j) => (PARENT[j] < 0 ? object : joints[PARENT[j]]).add(g));
    const rig = { stride: strideOf(e.look), look: e.look, joints, rest, wrap: null };
    const chains = personLoose(list, e.look, realHead), loose = new Set(chains.flatMap((c) => c.segments.flatMap((s) => s.parts)));
    const meshes = [], together = new Map();
    list.forEach((p, i) => {
      if (p.shape === 'wrap') {
        const m = meshes[i] = new THREE.Mesh(own(wrapGeometry(wrapPoints(p, e.look, stand, rest[0]), wrapIndex(p))), material(p.colour));
        m.material = own(lambert(p.colour)); m.material.side = THREE.DoubleSide;   // one can see up into it when the wearer sits
        object.add(m); rig.wrap = { part: p, mesh: m, key: '' };
        return;
      }
      if (loose.has(i)) {
        const m = meshes[i] = new THREE.Mesh(PART_GEO[p.shape], material(p.colour));
        m.scale.set(...p.size); m.position.set(...p.offset); m.rotation.z = p.tilt * deg;
        return;
      }
      const key = `${p.joint}|${p.colour}`;
      if (!together.has(key)) together.set(key, []);
      together.get(key).push(p);
    });
    for (const parts of together.values()) {
      const { joint, colour } = parts[0];
      joints[joint].add(new THREE.Mesh(mergedGeometry(parts, rest[joint]), material(colour)));
    }
    if (chains.length) {
      // a skirt or sarong hangs from the figure itself (its points are already where the legs are), the rest from its joint
      rig.loose = { chains, groups: chains.map((c) => { const p = list[c.segments[0].parts[0]]; return p.shape === 'wrap' ? hang(object, meshes, [c])[0] : hang(joints[p.joint], meshes, [c], rest[p.joint])[0]; }) };
    }
    if (realHead) {
      const head = headGroup(e.face, faces, own), at = rest[JOINT.head];
      head.position.set(head.position.x - at[0], head.position.y - at[1], head.position.z - at[2]); joints[JOINT.head].add(head);
    }
    object.scale.setScalar(e.scale * figureScale(e.look));
    return { object, rig };
  }
  // How every joint is turned and where the hips are. From a movement (acts.mjs bodyAt) when its data is there; otherwise the older walk and
  // idle of animate.mjs, which swings only the legs and arms.
  const STRAIGHT = [0, 0, 0, 1];
  const aboutX = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
  function figurePose(body, a, stride, rest) {
    if (body) return { turn: body.rot, hips: body.root };
    const turn = rest.map(() => STRAIGHT);
    // the figure's right is -x
    turn[JOINT.hip_R] = aboutX(-a.legL * stride); turn[JOINT.hip_L] = aboutX(-a.legR * stride); turn[JOINT.shoulder_R] = aboutX(-a.armL); turn[JOINT.shoulder_L] = aboutX(-a.armR);
    return { turn, hips: rest[0] };
  }
  // A cast member that is one object kind (not a person, vehicle or crowd): the parts of its kind, the same ones the scene and Export GLB use.
  function figure(e, own) {
    const object = new THREE.Group(), mats = new Map(), list = buildKind(e.kind) ?? [], meshes = [];
    for (const p of list) {
      if (!mats.has(p.colour)) mats.set(p.colour, own(lambert(p.colour)));
      const m = new THREE.Mesh(PART_GEO[p.shape] ?? boxGeo, mats.get(p.colour));
      m.scale.set(...p.size); m.position.set(...p.offset); object.add(m); meshes.push(m);
    }
    object.scale.setScalar(e.scale);
    const chains = isAnimalKind(e.kind) ? animalChains(list) : [], gait = isAnimalKind(e.kind) ? gaitOf(e.kind, list) : null;
    const rig = {};
    if (chains.length) rig.loose = { chains, groups: hang(object, meshes, chains) };
    if (gait) rig.gait = limbRig(object, meshes, list, gait, rig.loose);
    return { object, rig: rig.loose || rig.gait ? rig : null };
  }
  // An animal's moving parts (gait.mjs): each leg, arm or wing in a group at its joint, and a swimmer's tail in one more group at its hinge.
  function limbRig(object, meshes, list, gait, loose) {
    const groups = {};
    for (const l of gait.limbs) {
      const g = groups[l.name] = new THREE.Group(); g.position.set(...l.joint); object.add(g);
      for (const i of l.parts) { const m = meshes[i]; m.position.set(m.position.x - l.joint[0], m.position.y - l.joint[1], m.position.z - l.joint[2]); g.add(m); }
    }
    const tail = gait.style === 'swim' ? loose?.chains.findIndex((c) => c.name === 'tail') : -1;
    if (tail >= 0) {
      const first = loose.groups[tail][0], g = groups.tail = new THREE.Group();
      g.position.copy(first.position); object.add(g); g.add(first); first.position.set(0, 0, 0);
    }
    const body = gait.style === 'slither' ? meshes.map((m) => ({ mesh: m, x: m.position.x, z: m.position.z })) : null;
    return { ...gait, groups, body };
  }
  // Moves them for `time`; returns the angles by name, in degrees (and the snake's bend in centimetres at its head).
  function stepGait(e, gait, time) {
    const moving = animatePose(e, time).moving;
    const a = gaitAngles(gait, { moving, speed: e.route?.speed, t: time, phase: phaseOf(e.id), scale: e.scale });
    for (const [name, g] of Object.entries(gait.groups)) {
      if (name === 'tail') g.rotation[gait.tail === 'side' ? 'y' : 'x'] = a.tail;
      else g.rotation[name.startsWith('wing') ? 'z' : 'x'] = a[name];
    }
    let head = 0;
    for (const b of gait.body ?? []) { b.mesh.position.x = b.x + (moving ? wriggleAt(a.wriggle, b.z) : 0); if (Math.abs(b.mesh.position.x - b.x) > Math.abs(head)) head = b.mesh.position.x - b.x; }
    if (gait.body) return { bend: Math.round(head * 1000) / 10 };
    return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Math.round((v * 1800) / Math.PI) / 10]));
  }
  // One entry of buildCastPlan -> { object, rig }. own(material) lets the caller dispose it later.
  // models (site/editor/person-cast.js): the imported 3D models of people who are drawn as one. Without it, or until it is ready, the figure.
  function castObject(e, { own, faces = null, selected = false, models = null }) {
    const made = memberObject(e, { own, faces, selected });
    const got = e.kind === 'person' && e.model ? models?.get(e) : null;
    if (got?.state === 'ready') wear(e, made, got);
    made.object.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    return made;
  }
  // The person's own model inside the figure's group. The figure stays, hidden while the model is shown (it is drawn when no movement is loaded).
  function wear(e, made, { person: model, figure }) {
    const stand = [...made.object.children];
    model.object.scale.setScalar(1 / figureScale(e.look));   // the group is scaled for the figure; the model is already its real height
    model.object.traverse((o) => { o.visible = o.userData.shown ?? o.visible; });
    made.object.add(model.object);
    made.rig.own = { model, stand, entry: { ...e, own: figure } };
  }
  function memberObject(e, { own, faces, selected }) {
    if (e.kind === 'vehicle') { const object = vehicle(selected ? CAST_COLOURS.selected : CAST_COLOURS.vehicle, own); object.scale.setScalar(e.scale); return { object, rig: null }; }
    if (e.kind === 'person') return person(e, faces, own);
    if (e.kind !== 'crowd') return figure(e, own);
    return crowdObject(e, own, selected);
  }
  // A crowd: everyone is a figure like a cast person, drawn together: one instanced mesh for each shape, coloured piece by piece.
  function crowdObject(e, own, selected) {
    const object = new THREE.Group(), shapes = new Map(), colour = new THREE.Color();
    object.userData.people = e.people.length;
    const looks = crowdLooks(e.id, e.people.length);
    const people = looks.map((look, person) => {
      const rest = restPlaces(look), id = `${e.id}:${person}`;
      let wrap = null;
      for (const p of jointedParts(look)) {
        if (p.shape === 'wrap') { wrap = p; continue; }
        const geometry = geoOf(p), m = localMatrix(p, rest[p.joint]).clone();
        if (!shapes.has(geometry)) shapes.set(geometry, []);
        shapes.get(geometry).push({ person, joint: p.joint, local: m, colour: p.colour });
      }
      // one entry for standing and one for walking; each walker is a different way into their stride
      const speed = e.route?.speed ?? 1.2, start = -(phaseOf(id) * 1.4) / speed;
      return { look, rest, wrap, stands: { id, kind: 'person', look, scale: e.scale, route: null }, walks: { id, kind: 'person', look, scale: e.scale, route: { points: [[0, 0], [0, 1e5]], speed, start } }, places: rest.map(() => new THREE.Matrix4()) };
    });
    const material = own(lambert(selected ? CAST_COLOURS.selected : 0xffffff)), meshes = [];
    for (const [geometry, list] of shapes) {
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      mesh.frustumCulled = false; // instances move; the bounding sphere is not kept up to date
      if (!selected) list.forEach((q, i) => mesh.setColorAt(i, colour.set(q.colour)));
      object.add(mesh); meshes.push({ mesh, list });
    }
    // every skirt and sarong of the crowd in one geometry, a colour for each point: one more drawing for them all
    const points = [], index = [], tint = [], stand = JOINTS.map(() => STRAIGHT);
    for (const who of people) {
      if (!who.wrap) continue;
      const from = points.length / 3, own2 = wrapPoints(who.wrap, who.look, stand, who.rest[0]);
      who.wrapAt = points.length;
      for (const i of wrapIndex(who.wrap)) index.push(i + from);
      for (const v of own2) points.push(v);
      colour.set(who.wrap.colour);
      for (let i = 0; i < own2.length; i += 3) tint.push(colour.r, colour.g, colour.b);
    }
    let wraps = null;
    if (points.length) {
      const g = own(wrapGeometry(points, index));
      g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
      const cloth = own(lambert(selected ? CAST_COLOURS.selected : 0xffffff)); cloth.vertexColors = !selected; cloth.side = THREE.DoubleSide;
      wraps = new THREE.InstancedMesh(g, cloth, 1); wraps.setMatrixAt(0, new THREE.Matrix4());   // one copy: a crowd is drawn as instanced meshes only
      wraps.frustumCulled = false; object.add(wraps);
    }
    return { object, rig: { crowd: { people, meshes, wraps } } };
  }
  const jointM = new THREE.Matrix4(), partM = new THREE.Matrix4(), jq = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), lp = new THREE.Vector3(), head = new THREE.Vector3();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3();
  // Where the whole member is at time t: what its loose parts hang from.
  const rootOf = (e) => (t) => {
    const p = poseAt(e, t);
    const bob = e.kind === 'person' && bodyAt(e, t) ? 0 : animatePose(e, t).bob * e.scale;
    return { position: [p.position[0], p.position[1] + bob, p.position[2]], heading: p.heading };
  };
  // The plan entry is made again after every change to the world, so the worked-out sway goes with it.
  const sways = new WeakMap();
  // Turns the loose parts for `time`; returns how far each has turned from rest, in degrees, by name.
  function swing(e, rig, time) {
    const { chains, groups } = rig.loose;
    let made = sways.get(e);
    const moves = e.kind === 'person' && !!bodyAt(e, 0);   // the movement data arrived: work the sway out again
    if (!made || made.chains !== chains || made.moves !== moves) {
      const k = e.scale * (e.kind === 'person' ? figureScale(e.look) : 1);
      made = { chains, moves, sway: createSway(rootOf(e), scaleChains(chains, k), { sway: e.sway ?? SWAY_DEFAULT, wind: e.wind ?? 0, phase: windPhase(e.id) }) };
      sways.set(e, made);
    }
    const turns = made.sway?.at(time), out = {};
    chains.forEach((c, i) => { out[c.name] = groups[i].map((g, j) => { g.quaternion.fromArray(turns ? turns[i][j] : [0, 0, 0, 1]); return turns ? Math.round((angleOf(turns[i][j]) * 1800) / Math.PI) / 10 : 0; }); });
    return out;
  }
  // Places one member at `time`. Returns { position, anim, sway, head } (anim only for a person; sway only for a figure with loose parts; head,
  // where a person's head is, only while a movement poses them).
  function poseCast(e, object, rig, time) {
    const p = poseAt(e, time);
    if (e.kind === 'crowd') {
      const lead = animatePose(e, time); // procedural walk or idle (animate.mjs): same time, same pose, also while recording
      // e.walk (./crowdwalk.mjs, set by the page once the walking map is there): everyone's own place at this time. Without it the crowd moves as one block.
      const each = e.walk?.(time) ?? null, mid = [0, p.position[1], 0], { people, meshes, wraps } = rig.crowd;
      e.people.forEach((c, i) => {
        const own = each?.[i], who = people[i], { look, rest, places } = who;
        const moving = own ? own.moving : lead.moving;
        const body = bodyAt(moving ? who.walks : who.stands, time);
        const a = body ? null : poseAngles({ moving, speed: e.route?.speed, t: time, phase: phaseOf(`${e.id}:${i}`) });
        const x = own ? own.x : p.position[0] + c.dx, z = own ? own.z : p.position[2] + c.dz, k = e.scale * figureScale(look);
        q.setFromAxisAngle(up, (own ? own.heading : c.heading) * deg); pos.set(x, (e.ground ? e.ground(x, z) : p.position[1]) + (a ? a.bob * e.scale : 0), z); sc.setScalar(k);
        mid[0] += x / e.people.length; mid[2] += z / e.people.length;
        const bent = figurePose(body, a, strideOf(look), rest);
        m4.compose(pos, q, sc);
        for (let j = 0; j < rest.length; j++) {
          const above = PARENT[j];
          if (above < 0) lp.fromArray(bent.hips); else lp.set(rest[j][0] - rest[above][0], rest[j][1] - rest[above][1], rest[j][2] - rest[above][2]);
          places[j].multiplyMatrices(above < 0 ? m4 : places[above], jointM.compose(lp, jq.fromArray(bent.turn[j]), one));
        }
        if (who.wrap) {
          const own2 = wrapPoints(who.wrap, look, bent.turn, bent.hips);
          for (let k = 0; k < own2.length; k += 3) { lp.fromArray(own2, k).applyMatrix4(m4); lp.toArray(own2, k); }
          moveWrap(wraps.geometry, own2, who.wrapAt);
        }
      });
      if (wraps) wrapMoved(wraps.geometry);
      for (const { mesh, list } of meshes) {
        list.forEach((part, k) => mesh.setMatrixAt(k, partM.multiplyMatrices(people[part.person].places[part.joint], part.local)));
        mesh.instanceMatrix.needsUpdate = true;
      }
      return { position: each ? mid : p.position, anim: null };
    }
    if (e.kind === 'person') {
      const own = rig.own, worn = own ? bodyAt(own.entry, time) : null;   // their own 3D model, its feet fitted to the floor
      if (own) { own.model.object.visible = !!worn; for (const part of own.stand) part.visible = !worn; }
      if (worn) {
        object.rotation.order = 'YXZ'; object.position.set(...p.position); object.rotation.set(0, p.heading * deg, 0);
        own.model.pose(worn);
        object.updateMatrixWorld(true);
        const at = own.model.joint('head', head)?.toArray();
        const feet = ['ankle_L', 'ankle_R'].map((n) => own.model.joint(n, pos)?.y ?? null);
        return { position: p.position, anim: animatePose(e, time), feet, ...(at ? { head: at } : {}) };
      }
      // a movement (acts.mjs) when its data is there, else the procedural walk or idle of animate.mjs
      const a = animatePose(e, time), body = bodyAt(e, time), bent = figurePose(body, a, rig.stride, rig.rest);
      object.rotation.order = 'YXZ'; object.position.set(p.position[0], p.position[1] + (body ? 0 : a.bob * e.scale), p.position[2]);
      object.rotation.set(body ? 0 : a.lean, p.heading * deg, body ? 0 : a.sway);
      rig.joints.forEach((g, j) => g.quaternion.fromArray(bent.turn[j]));
      rig.joints[0].position.fromArray(bent.hips);
      if (rig.wrap) {   // made again only when the legs or hips have moved
        const key = [0, JOINT.hip_L, JOINT.knee_L, JOINT.hip_R, JOINT.knee_R].map((j) => bent.turn[j].join()).join() + bent.hips.join();
        if (key !== rig.wrap.key) { rig.wrap.key = key; moveWrap(rig.wrap.mesh.geometry, wrapPoints(rig.wrap.part, rig.look, bent.turn, bent.hips)); wrapMoved(rig.wrap.mesh.geometry); }
      }
      let at = null;
      if (body) { object.updateMatrixWorld(true); at = head.setFromMatrixPosition(rig.joints[JOINT.head].matrixWorld).toArray(); }
      return { position: p.position, anim: a, ...(at ? { head: at } : {}), ...(rig.loose ? { sway: swing(e, rig, time) } : {}) };
    }
    const bob = e.kind === 'vehicle' ? 0 : animatePose(e, time).bob * e.scale; // an animal walks its path with a small bob; its legs swing too (gait.mjs)
    object.position.set(p.position[0], p.position[1] + bob, p.position[2]); object.rotation.set(0, p.heading * deg, 0);
    return { position: p.position, anim: null, ...(rig?.loose ? { sway: swing(e, rig, time) } : {}), ...(rig?.gait ? { gait: stepGait(e, rig.gait, time) } : {}) };
  }
  return { itemsInto, terrainObject, terrainExtras, tickers, tick, makeLights, applySky, castObject, poseCast };
}
