// Shapes for the plain parts in the Film look: a box with small soft edges, and rounder cylinders, cones and balls, with texture positions
// measured in real metres so a pattern is never stretched. Pure: no DOM, no three.js, no clock, no random.
//
// partShape(type, size, level, tile, grainAlongLong) -> { positions, normals, uvs, indices } | null
// Coordinates are those of the unit shape the drawing already uses (box of side 1, radius 0.5, height 1): the mesh is then stretched by the
// part's size, so the outer size stays exactly that size. Normals are given for the UNSTRETCHED shape, so they come out right once stretched.
// null = keep the plain unit shape.

export const EDGE = Object.freeze({ max: 0.035, part: 0.2 });   // rounding radius: 35 mm, or a fifth of the thinnest side
export const MIN_EDGE_SIDE = 0.02;                             // thinner than this: a sharp box
export const SMALL = 0.12;                                     // a part no bigger than this is left as it is
export const SIDES = Object.freeze({
  good: { edge: 1, around: 24, ball: [20, 14], smallBall: [12, 8] },
  best: { edge: 2, around: 40, ball: [36, 24], smallBall: [20, 14] },
});
export const MAX_TRIANGLES = Object.freeze({ good: 600, best: 1800 });   // per part

export const edgeRadius = (size) => Math.min(EDGE.max, Math.min(...size) * EDGE.part);

const norm = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

function builder() {
  const positions = [], normals = [], uvs = [], indices = [];
  return {
    vertex(p, n, uv) { positions.push(...p); normals.push(...n); uvs.push(...uv); return positions.length / 3 - 1; },
    // a grid of (nu+1) by (nv+1) vertices; u then v run anticlockwise as seen from outside
    grid(nu, nv, at) {
      const first = positions.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const [p, n, uv] = at(i, j); this.vertex(p, n, uv); }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = first + j * (nu + 1) + i, b = a + 1, c = a + nu + 2, d = a + nu + 1;
        indices.push(a, b, c, a, c, d);
      }
    },
    triangle(a, b, c) { indices.push(a, b, c); },
    done: () => ({ positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs), indices: new Uint32Array(indices) }),
  };
}

// The six faces: [normal axis, its sign, u axis, u sign, v axis]. v is up (y) on every side face; u x v = normal.
const FACES = [[0, 1, 2, -1, 1], [0, -1, 2, 1, 1], [2, 1, 0, 1, 1], [2, -1, 0, -1, 1], [1, 1, 0, 1, 2], [1, -1, 0, 1, 2]];

function box(size, seg, radius, tile, along) {
  const half = size.map((s) => s / 2), r = radius, out = builder();
  // positions along one axis: the rounded bit at each end, the flat bit between
  const marks = (a) => {
    if (!r) return [-half[a], half[a]];
    const list = [];
    for (let i = 0; i <= seg; i++) list.push(-half[a] + (r * i) / seg);
    for (let i = 0; i <= seg; i++) list.push(half[a] - r + (r * i) / seg);
    return list;
  };
  for (const [n, sign, u, us, v0] of FACES) {
    const v = v0, vs = n === 1 ? -sign : 1;
    // grain (wood, brushed metal) runs along the longer side of the face
    const swap = along && size[v] > size[u];
    const U = marks(u), V = marks(v);
    out.grid(U.length - 1, V.length - 1, (i, j) => {
      const p = [0, 0, 0];
      p[n] = sign * half[n];
      p[u] = us > 0 ? U[i] : U[U.length - 1 - i];
      p[v] = vs > 0 ? V[j] : V[V.length - 1 - j];
      let normal = [0, 0, 0]; normal[n] = sign;
      if (r) {
        const inner = p.map((q, a) => Math.max(-(half[a] - r), Math.min(half[a] - r, q)));
        normal = norm(p[0] - inner[0], p[1] - inner[1], p[2] - inner[2]);
        for (let a = 0; a < 3; a++) p[a] = inner[a] + normal[a] * r;
      }
      const du = us * p[u] + half[u], dv = vs * p[v] + half[v];
      const uv = swap ? [dv / tile[0], du / tile[1]] : [du / tile[0], dv / tile[1]];
      return [p.map((q, a) => q / size[a]), norm(normal[0] * size[0], normal[1] * size[1], normal[2] * size[2]), uv];
    });
  }
  return out.done();
}

// A cylinder (top = 0.5) or cone (top = 0) of radius 0.5 and height 1. Around the side the pattern repeats a whole number of times.
function tube(size, sides, top, tile) {
  const out = builder(), [w, h, d] = size;
  const around = Math.PI * (w + d) / 2, reps = Math.max(1, Math.round(around / tile[0]));
  const slope = top === 0 ? Math.hypot((w + d) / 4, h) : h;
  const rings = top === 0 ? 4 : 1;
  out.grid(sides, rings, (i, j) => {
    const a = (i / sides) * Math.PI * 2, t = j / rings, r = 0.5 + (top - 0.5) * t, s = Math.sin(a), c = Math.cos(a);
    const n = norm(s, (0.5 - top), c);
    return [[s * r, t - 0.5, c * r], n, [(i / sides) * reps, (t * slope) / tile[1]]];
  });
  for (const [y, sign, radius] of [[0.5, 1, top], [-0.5, -1, 0.5]]) {
    if (!radius) continue;
    const centre = out.vertex([0, y, 0], [0, sign, 0], [(w / 2) / tile[0], (d / 2) / tile[1]]);
    let prev = -1;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, x = Math.sin(a) * radius, z = Math.cos(a) * radius;
      const k = out.vertex([x, y, z], [0, sign, 0], [(x * w + w / 2) / tile[0], (z * d + d / 2) / tile[1]]);
      if (i) { if (sign > 0) out.triangle(centre, prev, k); else out.triangle(centre, k, prev); }
      prev = k;
    }
  }
  return out.done();
}

function ball(size, [sides, rows], tile) {
  const out = builder(), [w, h, d] = size;
  const reps = Math.max(1, Math.round((Math.PI * (w + d)) / 2 / tile[0])), vreps = (Math.PI * h) / 2 / tile[1];
  out.grid(sides, rows, (i, j) => {
    const a = (i / sides) * Math.PI * 2, b = (j / rows) * Math.PI - Math.PI / 2;
    const n = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
    return [n.map((v) => v * 0.5), n, [(i / sides) * reps, (j / rows) * vreps]];
  });
  return out.done();
}

export function partShape(type, size, level, tile = [1, 1], along = false) {
  const lv = SIDES[level];
  if (!lv || !size.every((s, a) => Number.isFinite(s) && (s > 0 || (type === 'plane' && a === 1)))) return null;
  if (type === 'plane') {
    const out = builder(), [w, , d] = size;
    out.grid(1, 1, (i, j) => [[i - 0.5, 0, 0.5 - j], [0, 1, 0], [(i * w) / tile[0], (j * d) / tile[1]]]);
    return out.done();
  }
  const biggest = Math.max(...size);
  if (type === 'box') {
    if (biggest <= SMALL) return null;
    return box(size, lv.edge, Math.min(...size) < MIN_EDGE_SIDE ? 0 : edgeRadius(size), tile, along);
  }
  if (type === 'cylinder') return tube(size, biggest <= SMALL ? 12 : lv.around, 0.5, tile);
  if (type === 'cone') return tube(size, lv.around, 0, tile);
  if (type === 'sphere') return ball(size, biggest < 0.4 ? lv.smallBall : lv.ball, tile);
  return null;
}
