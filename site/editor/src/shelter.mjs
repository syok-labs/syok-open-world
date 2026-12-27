// Where the sky is covered: a height map of the highest roof, awning or ceiling over each spot, so that rain and snow stop there and none
// falls indoors. Also the open-topped furnished rooms, which count as indoors up to the top of their walls. Pure: no DOM, no three.js.
export const NO_ROOF = -10000;
export const CELL = 0.4, MAX_SIDE = 512;

// An open-topped room: furniture or a floor with a wall of at least head height on all four sides of it (as "Furnish room" and the indoor
// templates make them). Walls are looked at as standing north-south or east-west, the only way those make them.
const INDOOR = new Set(['bed', 'sofa', 'table', 'chair', 'desk', 'shelf', 'counter', 'floor_slab']);
export function roomRects(world) {
  const along = [], across = [];   // walls running east-west (at z), and north-south (at x)
  for (const it of world?.layers?.build?.items ?? []) {
    if (it.kind !== 'wall' || !Array.isArray(it.position)) continue;
    const scale = it.scale ?? 1, half = ((it.params?.length ?? 10) * scale) / 2, height = (it.params?.height ?? 3) * scale;
    const turned = Math.abs(Math.sin(((it.rotationY ?? 0) * Math.PI) / 180));
    const [x, y, z] = it.position;
    if (height < 1.8) continue;
    if (turned < 0.1) along.push({ at: z, from: x - half, to: x + half, top: y + height });
    else if (turned > 0.9) across.push({ at: x, from: z - half, to: z + half, top: y + height });
  }
  if (along.length < 2 || across.length < 2) return [];
  const out = new Map();
  const things = [...(world.layers.ground?.items ?? []), ...(world.layers.build?.items ?? [])].filter((i) => INDOOR.has(i.kind) && Array.isArray(i.position));
  for (const { position: [x, , z] } of things) {
    // the nearest wall each way; 1.3 m of slack at a wall's end lets a door's gap still count as that side
    const near = (walls, here, there, side) => walls.filter((w) => (w.at - here) * side > 0 && Math.abs(w.at - here) <= 20 && there >= w.from - 1.3 && there <= w.to + 1.3).sort((a, b) => Math.abs(a.at - here) - Math.abs(b.at - here))[0];
    const n = near(along, z, x, -1), s = near(along, z, x, 1), w = near(across, x, z, -1), e = near(across, x, z, 1);
    if (n && s && w && e) out.set(`${w.at},${n.at},${e.at},${s.at}`, { x0: w.at, x1: e.at, z0: n.at, z1: s.at, y: Math.max(n.top, s.top, w.top, e.top) });
  }
  return [...out.values()];
}

// triangles: a flat list, nine numbers per triangle (three corners x, y, z) in world metres. rects: [{ x0, x1, z0, z1, y }].
// Returns { data, x0, z0, cell, nx, nz }: data[z * nx + x] is the highest covered height there, or NO_ROOF.
export function roofGrid(triangles, rects = []) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < triangles.length; i += 3) { const x = triangles[i], z = triangles[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  for (const r of rects) { x0 = Math.min(x0, r.x0); x1 = Math.max(x1, r.x1); z0 = Math.min(z0, r.z0); z1 = Math.max(z1, r.z1); }
  if (!(x1 >= x0)) return { data: new Float32Array(1).fill(NO_ROOF), x0: 0, z0: 0, cell: CELL, nx: 1, nz: 1 };
  const cell = Math.max(CELL, (x1 - x0) / MAX_SIDE, (z1 - z0) / MAX_SIDE);
  const nx = Math.max(1, Math.min(MAX_SIDE, Math.ceil((x1 - x0) / cell))), nz = Math.max(1, Math.min(MAX_SIDE, Math.ceil((z1 - z0) / cell)));
  const data = new Float32Array(nx * nz).fill(NO_ROOF);
  // the cells whose middle lies between lo and hi
  const span = (lo, hi, from, n) => [Math.max(0, Math.ceil((lo - from) / cell - 0.5 - 1e-6)), Math.min(n - 1, Math.floor((hi - from) / cell - 0.5 + 1e-6))];
  for (let t = 0; t + 8 < triangles.length; t += 9) {
    const ax = triangles[t], ay = triangles[t + 1], az = triangles[t + 2], bx = triangles[t + 3], by = triangles[t + 4], bz = triangles[t + 5], cx = triangles[t + 6], cy = triangles[t + 7], cz = triangles[t + 8];
    const area = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(area) < 1e-6) continue;   // a wall seen from above is a line: it covers nothing
    const [i0, i1] = span(Math.min(ax, bx, cx), Math.max(ax, bx, cx), x0, nx), [k0, k1] = span(Math.min(az, bz, cz), Math.max(az, bz, cz), z0, nz);
    for (let k = k0; k <= k1; k++) {
      const z = z0 + (k + 0.5) * cell;
      for (let i = i0; i <= i1; i++) {
        const x = x0 + (i + 0.5) * cell;
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / area, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / area, w = 1 - u - v;
        if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
        const y = u * ay + v * by + w * cy;
        if (y > data[k * nx + i]) data[k * nx + i] = y;
      }
    }
  }
  for (const r of rects) {
    const [i0, i1] = span(r.x0, r.x1, x0, nx), [k0, k1] = span(r.z0, r.z1, z0, nz);
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) if (r.y > data[k * nx + i]) data[k * nx + i] = r.y;
  }
  return { data, x0, z0, cell, nx, nz };
}
export function roofAt(grid, x, z) {
  const i = Math.floor((x - grid.x0) / grid.cell), k = Math.floor((z - grid.z0) / grid.cell);
  return i < 0 || k < 0 || i >= grid.nx || k >= grid.nz ? NO_ROOF : grid.data[k * grid.nx + i];
}
