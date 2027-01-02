// Puts the fronts of the map's buildings into a drawing (src/worlddraw.mjs): one mesh for each building, all with the same few materials and one small
// table of what every wall holds. The layout is src/fronts.mjs, the shape src/frontmesh.mjs, the painting src/frontpaint.mjs.
// THREE is handed in; nothing here touches the page, a clock or the network.
import { frontMesh } from './frontmesh.mjs';
import { frontShared, paintFronts } from './frontpaint.mjs';
import { surfaceMaterial } from './surfaces.mjs';
import { dressWithPictures } from './assetsurfaces.mjs';
import { nightTick } from './surfacedraw.mjs';
import { createFrontRig } from './frontrig.mjs';

const WALLS = Object.freeze({ terrace: 'brick' });   // the wall pattern under the paint; all others are plastered

export function createFrontDraw(THREE) {
  let set = null, shared = null, region = null, rows = null, materials = new Map();
  const shapes = new Map();   // front id -> { front, building, geometry }
  const rig = createFrontRig(THREE);
  function shapeOf(front) {
    const row = rows.get(front.id), had = shapes.get(front.id);
    if (had && had.front === front && had.building === row.building) return had.geometry;
    had?.geometry.dispose();
    const m = frontMesh(front, row), g = new THREE.BufferGeometry();
    for (const [name, data, n] of [['position', m.positions, 3], ['normal', m.normals, 3], ['frontUv', m.uv, 2], ['frontRef', m.ref, 4], ['frontWall', m.wall, 4]]) g.setAttribute(name, new THREE.BufferAttribute(data, n));
    g.setIndex(new THREE.BufferAttribute(m.indices, 1));
    g.userData.roofFrom = m.roofFrom;
    g.computeBoundingSphere();
    shapes.set(front.id, { front, building: row.building, geometry: g });
    return g;
  }
  return {
    // Call before a drawing, with scene.fronts (src/frontscene.mjs). Materials are made anew each time, because the page lets the last drawing's go.
    begin(next) {
      materials = new Map();
      if (!next || next === set) return;
      if (region !== next.region) { shared?.dispose(); shared = frontShared(THREE, { region: region = next.region }); }
      rows = shared.fill(next.list, { asia: next.asia });
      for (const [id, s] of shapes) if (next.index[id] === undefined) { s.geometry.dispose(); shapes.delete(id); }
      set = next;
    },
    // The mesh of the building of scene mesh m. look: { level, style, wear }, or null at level 'plain'. pictures: { main?, roof? }, sets of free materials.
    mesh(m, look, pictures = null) {
      const front = set.list[m.front], roughness = m.material?.roughness ?? 0.9, pattern = WALLS[front.style] ?? 'plaster';
      const make = () => (look
        ? surfaceMaterial(THREE, { colour: '#ffffff', texture: pattern, roughness, weather: 0.5 }, { ...look, seed: 0, vertexColors: false, instanced: false, sway: false }).material
        : new THREE.MeshStandardMaterial({ color: '#ffffff', roughness, metalness: 0 }));
      const paint = (material, own = false) => paintFronts(THREE, material, shared, { plain: !look, own });
      let material;
      if (pictures) {   // a free material on the walls, the roof or both: this building has materials of its own
        const walls = make(), roof = make();
        if (pictures.main) dressWithPictures(THREE, walls, pictures.main, { origin: m.position });
        if (pictures.roof) dressWithPictures(THREE, roof, pictures.roof, { origin: m.position });
        material = [paint(walls, !!pictures.main), pictures.roof ? roof : paint(roof)];
      } else {
        const key = `${look ? pattern : ''}|${roughness}`;
        material = materials.get(key);
        if (!material) materials.set(key, material = paint(make()));
      }
      const g = shapeOf(front);
      g.clearGroups();
      if (pictures) { g.addGroup(0, g.userData.roofFrom, 0); g.addGroup(g.userData.roofFrom, g.index.count - g.userData.roofFrom, 1); }
      return new THREE.Mesh(g, material);
    },
    // A tick (worlddraw.mjs) that keeps the painting in step with the sky. It moves nothing.
    sky: () => { const here = shared; return nightTick((dark, env) => here.sky(dark, env)); },
    // the real parts near the camera, or null. kit: decodeKit (src/frontkit.mjs), or null while it is not there.
    parts: (look, kit) => rig.object(set.list, shared, look, kit),
  };
}
