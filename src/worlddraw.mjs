// How a world is turned into three.js objects. One copy, used by the Scene Builder view (editor.js, panels.js, shoot-panel.js) and by View Maker,
// so a world looks the same in both. The caller hands in its own THREE; nothing here touches the page, a renderer or the network.
//  - scene meshes come from buildScene (editor/scene.mjs): items (itemsInto), the height grid (terrainObject), sun and fog (applySky).
//  - cast comes from buildCastPlan (editor/shoot-panel.mjs): castObject makes one member, poseCast places it at a time.
import { isPanelItem, poseAt } from './editor/shoot-panel.mjs';
import { terrainMesh, MATERIAL_COLOURS } from './terrain.mjs';
import { buildKind } from './kinds.mjs';
import { figureParts, figureScale, limbPivots, strideOf, LIMBS } from './look.mjs';
import { animatePose, poseAngles, phaseOf } from './animate.mjs';
import { BODY_HEIGHT, NECK_Y, HEAD_CENTRE, DEFAULT_SKIN } from './face.mjs';
import { createSway, animalChains, personChains, scaleChains, phaseOf as windPhase, angleOf, SWAY_DEFAULT } from './sway.mjs';
import { isAnimalKind } from './kinds-animals.mjs';

export const CAST_COLOURS = Object.freeze({ vehicle: 0xffb000, crowd: 0x7cff4f, selected: 0xff2d55 });
const HEIGHT = 1.7, RADIUS = 0.25;   // one person of a crowd

export function createWorldDraw(THREE) {
  const deg = Math.PI / 180;
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const GEO = {
    box: boxGeo,
    cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
    cone: new THREE.ConeGeometry(0.5, 1, 24),
    sphere: new THREE.SphereGeometry(0.5, 24, 16),
    plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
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
      g.setIndex(t.indices);
      g.computeBoundingSphere();
      trimeshGeos.set(t.positions, g);
    }
    return g;
  }
  // Every item of the scene into `group`. The height grid and the cast, cameras and routes are drawn separately.
  function itemsInto(group, meshes) {
    for (const m of meshes) {
      if (m.type === 'terrain') continue;
      if (isPanelItem(m.layer, m)) continue;
      if (m.type === 'trimesh') { // a loaded building or road
        const road = m.kind === 'ribbon';
        const tm = new THREE.Mesh(trimeshGeometry(m.trimesh), new THREE.MeshStandardMaterial({ color: m.colour, roughness: 0.9, polygonOffset: road, polygonOffsetFactor: -1, polygonOffsetUnits: -1, flatShading: !!m.flat }));
        tm.position.set(...m.position);
        if (m.rotation) tm.rotation.set(m.rotation[0] * Math.PI / 180, m.rotation[1] * Math.PI / 180, m.rotation[2] * Math.PI / 180);
        tm.userData = { layer: m.layer, id: m.id };
        group.add(tm);
        continue;
      }
      const mat = new THREE.MeshStandardMaterial({ color: m.colour, side: m.type === 'plane' ? THREE.DoubleSide : THREE.FrontSide, ...(m.material ? { roughness: m.material.roughness, metalness: m.material.metalness } : {}) });
      const mesh = new THREE.Mesh(GEO[m.type] ?? GEO.box, mat);
      mesh.position.set(...m.position);
      mesh.rotation.set(m.rotation[0] * deg, m.rotation[1] * deg, m.rotation[2] * deg);
      mesh.scale.set(m.size[0] || 1, m.type === 'plane' ? 1 : m.size[1], m.size[2] || 1);
      mesh.userData = { layer: m.layer, id: m.id };
      group.add(mesh);
    }
  }

  // ---- the height grid ----
  const colours = MATERIAL_COLOURS.map((h) => new THREE.Color(h));
  // m is the scene mesh of type 'terrain'.
  function terrainObject(m) {
    const mesh = terrainMesh({ kind: 'heightgrid', ...m.terrain });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
    const col = new Float32Array(m.terrain.materials.length * 3);
    m.terrain.materials.forEach((mi, k) => { col[k * 3] = colours[mi].r; col[k * 3 + 1] = colours[mi].g; col[k * 3 + 2] = colours[mi].b; });
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(mesh.indices);
    g.computeBoundingSphere();
    // polygonOffset pushes the terrain back a little so flat roads and ponds of a template draw over flat ground.
    const obj = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, wireframe: m.label === 'captured' })); // a captured collision proxy is drawn as a wire so the splat stays visible
    obj.userData.ground = true;   // weather-view.js darkens or whitens it in rain and snow
    obj.position.set(...m.position);
    return obj;
  }

  // ---- sun, sky colour and fog ----
  function makeLights() {
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 2.2); // colours and strength follow the sky
    const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(30, 50, 40);
    return { hemi, sun };
  }
  // s is scene.sky from buildScene; centre is the point the sun is aimed at.
  function applySky(s, { scene, sun, hemi, centre }) {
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
  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.25, 14).rotateZ(Math.PI / 2);
  const capsule = new THREE.CapsuleGeometry(RADIUS, HEIGHT - 2 * RADIUS, 4, 10).translate(0, HEIGHT / 2, 0);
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
  function vehicle(colour, own) {
    const g = new THREE.Group(), body = own(lambert(colour)), dark = own(lambert(0x222222));
    const hull = new THREE.Mesh(boxGeo, body); hull.scale.set(1.8, 0.7, 4.2); hull.position.y = 0.35 + 0.35;
    const cabin = new THREE.Mesh(boxGeo, body); cabin.scale.set(1.6, 0.6, 2.0); cabin.position.set(0, 1.4 + 0.0, -0.2);
    g.add(hull, cabin);
    for (const [x, z] of [[-0.9, 1.4], [0.9, 1.4], [-0.9, -1.4], [0.9, -1.4]]) { const wh = new THREE.Mesh(wheelGeo, dark); wh.position.set(x, 0.35, z); g.add(wh); }
    return g;
  }
  // Loose parts (sway.mjs): each segment's meshes go into a group that turns about its joint. At rest the groups do nothing at all.
  function hang(object, meshes, chains) {
    return chains.map((c) => {
      let parent = object, at = [0, 0, 0];
      return c.segments.map((s) => {
        const g = new THREE.Group(); g.position.set(s.pivot[0] - at[0], s.pivot[1] - at[1], s.pivot[2] - at[2]); parent.add(g);
        for (const i of s.parts) { const m = meshes[i]; m.position.set(m.position.x - s.pivot[0], m.position.y - s.pivot[1], m.position.z - s.pivot[2]); g.add(m); }
        parent = g; at = s.pivot;
        return g;
      });
    });
  }
  // A person: the parts of look.mjs (the same ones Export GLB writes), arms and legs on pivots so they can swing.
  function person(e, faces, own) {
    const object = new THREE.Group(), pivots = limbPivots(e.look), realHead = !!(e.face && faces), mats = new Map();
    const rig = { stride: strideOf(e.look) };
    for (const l of LIMBS) { rig[l] = new THREE.Group(); rig[l].position.set(...pivots[l]); object.add(rig[l]); }
    const list = figureParts(e.look, { realHead }), meshes = [];
    for (const p of list) {
      if (!mats.has(p.colour)) mats.set(p.colour, own(lambert(p.colour)));
      const m = new THREE.Mesh(PART_GEO[p.shape], mats.get(p.colour)), at = p.limb === 'body' ? [0, 0, 0] : pivots[p.limb];
      m.scale.set(...p.size); m.position.set(p.offset[0] - at[0], p.offset[1] - at[1], p.offset[2] - at[2]); m.rotation.z = p.tilt * deg;
      (rig[p.limb] ?? object).add(m); meshes.push(m);
    }
    const chains = personChains(list);
    if (chains.length) rig.loose = { chains, groups: hang(object, meshes, chains) };
    if (realHead) object.add(headGroup(e.face, faces, own));
    object.scale.setScalar(e.scale * figureScale(e.look));
    return { object, rig };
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
    const chains = isAnimalKind(e.kind) ? animalChains(list) : [];
    return { object, rig: chains.length ? { loose: { chains, groups: hang(object, meshes, chains) } } : null };
  }
  // One entry of buildCastPlan -> { object, rig }. own(material) lets the caller dispose it later.
  function castObject(e, { own, faces = null, selected = false }) {
    if (e.kind === 'vehicle') { const object = vehicle(selected ? CAST_COLOURS.selected : CAST_COLOURS.vehicle, own); object.scale.setScalar(e.scale); return { object, rig: null }; }
    if (e.kind === 'person') return person(e, faces, own);
    if (e.kind !== 'crowd') return figure(e, own);
    const object = new THREE.InstancedMesh(capsule, own(lambert(selected ? CAST_COLOURS.selected : CAST_COLOURS.crowd)), e.people.length);
    object.frustumCulled = false; // instances move; the bounding sphere is not kept up to date
    return { object, rig: null };
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3();
  // Where the whole member is at time t: what its loose parts hang from.
  const rootOf = (e) => (t) => {
    const p = poseAt(e, t);
    return { position: [p.position[0], p.position[1] + animatePose(e, t).bob * e.scale, p.position[2]], heading: p.heading };
  };
  // The plan entry is made again after every change to the world, so the worked-out sway goes with it.
  const sways = new WeakMap();
  // Turns the loose parts for `time`; returns how far each has turned from rest, in degrees, by name.
  function swing(e, rig, time) {
    const { chains, groups } = rig.loose;
    let made = sways.get(e);
    if (!made || made.chains !== chains) {
      const k = e.scale * (e.kind === 'person' ? figureScale(e.look) : 1);
      made = { chains, sway: createSway(rootOf(e), scaleChains(chains, k), { sway: e.sway ?? SWAY_DEFAULT, wind: e.wind ?? 0, phase: windPhase(e.id) }) };
      sways.set(e, made);
    }
    const turns = made.sway?.at(time), out = {};
    chains.forEach((c, i) => { out[c.name] = groups[i].map((g, j) => { g.quaternion.fromArray(turns ? turns[i][j] : [0, 0, 0, 1]); return turns ? Math.round((angleOf(turns[i][j]) * 1800) / Math.PI) / 10 : 0; }); });
    return out;
  }
  // Places one member at `time`. Returns { position, anim, sway } (anim only for a person; sway only for a figure with loose parts).
  function poseCast(e, object, rig, time) {
    const p = poseAt(e, time);
    if (e.kind === 'crowd') {
      const lead = animatePose(e, time); // procedural walk or idle (animate.mjs): same time, same pose, also while recording
      // e.walk (./crowdwalk.mjs, set by the page once the walking map is there): everyone's own place at this time. Without it the crowd moves as one block.
      const each = e.walk?.(time) ?? null, mid = [0, p.position[1], 0];
      e.people.forEach((c, i) => {
        const own = each?.[i];
        const bob = poseAngles({ moving: own ? own.moving : lead.moving, speed: e.route?.speed, t: time, phase: phaseOf(`${e.id}:${i}`) }).bob;
        const x = own ? own.x : p.position[0] + c.dx, z = own ? own.z : p.position[2] + c.dz;
        q.setFromAxisAngle(up, (own ? own.heading : c.heading) * deg); pos.set(x, p.position[1] + bob * e.scale, z); sc.setScalar(e.scale);
        object.setMatrixAt(i, m4.compose(pos, q, sc));
        mid[0] += x / e.people.length; mid[2] += z / e.people.length;
      });
      object.instanceMatrix.needsUpdate = true;
      return { position: each ? mid : p.position, anim: null };
    }
    if (e.kind === 'person') {
      const a = animatePose(e, time); // procedural walk or idle (animate.mjs); legs and arms swing
      object.rotation.order = 'YXZ'; object.position.set(p.position[0], p.position[1] + a.bob * e.scale, p.position[2]); object.rotation.set(a.lean, p.heading * deg, a.sway);
      rig.legL.rotation.x = -a.legL * rig.stride; rig.legR.rotation.x = -a.legR * rig.stride; rig.armL.rotation.x = -a.armL; rig.armR.rotation.x = -a.armR;
      return { position: p.position, anim: a, ...(rig.loose ? { sway: swing(e, rig, time) } : {}) };
    }
    const bob = e.kind === 'vehicle' ? 0 : animatePose(e, time).bob * e.scale; // an animal walks its path with a small bob; its legs do not swing
    object.position.set(p.position[0], p.position[1] + bob, p.position[2]); object.rotation.set(0, p.heading * deg, 0);
    return { position: p.position, anim: null, ...(rig?.loose ? { sway: swing(e, rig, time) } : {}) };
  }
  return { itemsInto, terrainObject, makeLights, applySky, castObject, poseCast };
}
