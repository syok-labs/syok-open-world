// The small builder the detailed buildings and street things are made with (src/build-*.mjs). Pure: no DOM, no clock, no random.
// It collects triangles into one mesh per surface and hands back the RichObject shape of the drawing seam (src/richdraw.mjs):
//   { meshes: [{ positions, normals, indices, uvs, colors?, instances?, sway?, surface, castShadow? }] }
// Coordinates are the item's own: origin on the ground, +Y up, before its turn and scale. Texture coordinates are in metres.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };
export const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// The same numbers in the same order for the same seed (mulberry32).
export function rng(seed) {
  let s = (Number(seed) || 0) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A colour made darker or lighter: f < 1 darkens, f > 1 lightens. '#rrggbb' in and out.
export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  return '#' + [16, 8, 0].map((s) => clamp(Math.round(((n >> s) & 255) * f), 0, 255).toString(16).padStart(2, '0')).join('');
}

const uvOf = (p, n) => {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
  if (ay >= ax && ay >= az) return [p[0], p[2]];
  return ax >= az ? [p[2], p[1]] : [p[0], p[1]];
};

class Part {
  constructor(surface, opts = {}) { this.surface = surface; this.opts = opts; this.pos = []; this.nor = []; this.uv = []; this.idx = []; this.sw = []; }
  vertex(p, n, uv = null, sway = 0) {
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); const t = uv ?? uvOf(p, n); this.uv.push(t[0], t[1]); this.sw.push(sway);
    return this.pos.length / 3 - 1;
  }
  // Corners counter-clockwise as seen from the side that is to be drawn.
  tri(a, b, c) {
    const n = unit(cross(sub(b, a), sub(c, a)));
    const i = this.vertex(a, n); this.vertex(b, n); this.vertex(c, n);
    this.idx.push(i, i + 1, i + 2);
    return this;
  }
  quad(a, b, c, d) {
    const n = unit(cross(sub(c, a), sub(d, b)));
    const i = this.vertex(a, n); this.vertex(b, n); this.vertex(c, n); this.vertex(d, n);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }
  // An upright box from its two corners. skip: letters of faces left out: x X y Y z Z (small letter = the low side).
  box(x0, x1, y0, y1, z0, z1, skip = '') {
    if (!(x1 > x0 && y1 > y0 && z1 > z0)) return this;
    const v = (i, j, k) => [i ? x1 : x0, j ? y1 : y0, k ? z1 : z0];
    if (!skip.includes('z')) this.quad(v(1, 0, 0), v(0, 0, 0), v(0, 1, 0), v(1, 1, 0));
    if (!skip.includes('Z')) this.quad(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1));
    if (!skip.includes('x')) this.quad(v(0, 0, 0), v(0, 0, 1), v(0, 1, 1), v(0, 1, 0));
    if (!skip.includes('X')) this.quad(v(1, 0, 1), v(1, 0, 0), v(1, 1, 0), v(1, 1, 1));
    if (!skip.includes('y')) this.quad(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1));
    if (!skip.includes('Y')) this.quad(v(0, 1, 1), v(1, 1, 1), v(1, 1, 0), v(0, 1, 0));
    return this;
  }
  // A square-cut beam from point a to point b: `wide` across, `tall` in the upright direction.
  beam(a, b, wide, tall, ends = true) {
    const dir = unit(sub(b, a));
    let side = cross(dir, [0, 1, 0]);
    if (Math.hypot(...side) < 1e-6) side = [1, 0, 0];
    side = unit(side);
    const up = unit(cross(side, dir)), s = mul(side, wide / 2), u = mul(up, tall / 2);
    const ring = (p) => [sub(sub(p, s), u), sub(add(p, s), u), add(add(p, s), u), add(sub(p, s), u)];
    const A = ring(a), B = ring(b);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(A[i], B[i], B[j], A[j]); }
    if (ends) { this.quad(A[0], A[1], A[2], A[3]); this.quad(B[1], B[0], B[3], B[2]); }
    return this;
  }
  // A shape turned about an upright axis. profile: [[radius, y], ...] from the bottom centre, out, up and back in to the top centre.
  // Angle 0 faces +z. flat: each side is a flat face (for square and six-sided things). wave(angle, k) scales the radius (fluting).
  lathe(profile, seg, { x = 0, z = 0, flat = false, from = 0, wave = null } = {}) {
    for (let k = 0; k + 1 < profile.length; k++) {
      const [r0, y0] = profile[k], [r1, y1] = profile[k + 1];
      const len = Math.hypot(r1 - r0, y1 - y0);
      if (len < 1e-9 || (r0 < 1e-9 && r1 < 1e-9)) continue;
      const nr = (y1 - y0) / len, ny = -(r1 - r0) / len;
      for (let j = 0; j < seg; j++) {
        const a0 = from + (j / seg) * Math.PI * 2, a1 = from + ((j + 1) / seg) * Math.PI * 2;
        const w0 = wave ? wave(a0, k) : 1, w1 = wave ? wave(a1, k) : 1;
        const p = (a, r, y) => [x + Math.sin(a) * r, y, z + Math.cos(a) * r];
        const A = p(a0, r0 * w0, y0), B = p(a1, r0 * w1, y0), C = p(a1, r1 * w1, y1), D = p(a0, r1 * w0, y1);
        if (flat) { if (r0 < 1e-9) this.tri(A, C, D); else if (r1 < 1e-9) this.tri(A, B, D); else this.quad(A, B, C, D); continue; }
        const n = (a) => [Math.sin(a) * nr, ny, Math.cos(a) * nr];
        const va = (q, a, u, y) => this.vertex(q, n(a), [u, y]);
        const u0 = a0 * Math.max(r0, r1), u1 = a1 * Math.max(r0, r1);
        const v0 = nr ? y0 : r0, v1 = nr ? y1 : r1;
        const i = va(A, a0, u0, v0); va(B, a1, u1, v0); va(C, a1, u1, v1); va(D, a0, u0, v1);
        if (r0 < 1e-9) this.idx.push(i, i + 2, i + 3);
        else if (r1 < 1e-9) this.idx.push(i, i + 1, i + 3);
        else this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
      }
    }
    return this;
  }
}

export class Kit {
  constructor() { this.parts = new Map(); this.units = []; }
  // All triangles of one surface go into one mesh.
  on(surface, opts = {}) {
    const key = JSON.stringify(surface) + (opts.castShadow === false ? '-' : '') + (opts.sway ? '~' : '');
    let p = this.parts.get(key);
    if (!p) { p = new Part(surface, opts); this.parts.set(key, p); }
    return p;
  }
  // The same small thing (a window, a baluster, a plank) drawn once and copied to each matrix (place()).
  copies(matrices, make) {
    if (!matrices.length) return this;
    const kit = new Kit(); make(kit);
    this.units.push({ kit, instances: new Float32Array(matrices.flat()) });
    return this;
  }
  finish() {
    const out = (p, instances) => {
      const m = { positions: new Float32Array(p.pos), normals: new Float32Array(p.nor), indices: new Uint32Array(p.idx), uvs: new Float32Array(p.uv), surface: p.surface };
      if (instances) m.instances = instances;
      if (p.opts.sway) m.sway = new Float32Array(p.sw);
      m.castShadow = p.opts.castShadow !== false;
      return m;
    };
    const meshes = [];
    for (const p of this.parts.values()) if (p.idx.length) meshes.push(out(p));
    for (const u of this.units) for (const p of u.kit.parts.values()) if (p.idx.length) meshes.push(out(p, u.instances));
    return meshes.length ? { meshes } : null;
  }
}

// A column-major 4x4: a copy moved to (x, y, z), turned ry radians about +Y, stretched by s.
export function place(x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) {
  const c = Math.cos(ry), s = Math.sin(ry);
  return [c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1];
}

// Triangles a RichObject draws, counting every copy.
export const triangleCount = (rich) => (rich ? rich.meshes.reduce((n, m) => n + (m.indices.length / 3) * (m.instances ? m.instances.length / 16 : 1), 0) : 0);

// One roof slope with rows of tiles that overlap like steps. Corners as seen from outside: eave left, eave right, top right, top left.
// Each row is a tilted strip whose lower edge stands `lip` proud of the slope, and the small face under that edge.
export function tiledSlope(part, e0, e1, t1, t0, rows, lip, soffit = null) {
  const n = unit(cross(sub(t1, e0), sub(t0, e1))), up = mul(n, lip);
  for (let i = 0; i < rows; i++) {
    const a = lerp3(e0, t0, i / rows), b = lerp3(e1, t1, i / rows), c = lerp3(e1, t1, (i + 1) / rows), d = lerp3(e0, t0, (i + 1) / rows);
    const a2 = add(a, up), b2 = add(b, up);
    if (Math.hypot(...sub(c, d)) < 1e-6) part.tri(a2, b2, c); else part.quad(a2, b2, c, d);
    part.quad(a, b, b2, a2);
  }
  if (soffit) { if (Math.hypot(...sub(t1, t0)) < 1e-6) soffit.tri(e0, t0, e1); else soffit.quad(e0, t0, t1, e1); }
}
