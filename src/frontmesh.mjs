// The mesh of one map building with a front (src/fronts.mjs): its walls, a parapet or a pitched roof with eaves, and a ledge along the top. Every
// corner also says where it is on its wall, in metres, so that the material (src/frontpaint.mjs) can paint the windows. Pure.
//   frontMesh(front, at) -> { positions, normals, uv, ref, wall, indices, roofFrom }     relative to the item's position, as extrusionMesh gives it
//     uv   [u, v]                      metres along the wall from its left end, and above the ground floor
//     ref  [building, bays, count, part]   where the building's and the wall's rows start in the data (packFronts), how many bays, and PART
//     wall [bay, margin, length, ground]   ground: how high the ground stands there above the ground floor
//     roofFrom: the first index that belongs to the roof
import { roofBox, triangulate } from './mapitems.mjs';

export const PART = Object.freeze({ wall: 0, flat: 1, tiled: 2, trim: 3, under: 4 });
const LEDGE = Object.freeze({ shophouse: 0.16, flats: 0.09, hotel: 0.22, office: 0, house: 0.28, hall: 0.12, public: 0.32, terrace: 0.24 });
const PARAPET_THICK = 0.2;

// The outline moved inwards (d > 0) by d metres, corner by corner, or null when it does not survive that.
export function insetRing(ring, d) {   // ring counter-clockwise in x-z
  const n = ring.length, out = [];
  const dir = ring.map((p, i) => { const q = ring[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; });
  for (let i = 0; i < n; i++) {
    const e = dir[(i + n - 1) % n], f = dir[i], c = e[0] * f[0] + e[1] * f[1];
    if (c < -0.94) return null;   // a needle, or the way in to a courtyard
    // the inside of a counter-clockwise outline is on the left of its way: (-dz, dx)
    const mx = -e[1] - f[1], mz = e[0] + f[0], k = d / (1 + c);
    out.push([ring[i][0] + mx * k, ring[i][1] + mz * k]);
  }
  for (let i = 0; i < n; i++) {
    const p = out[i], q = out[(i + 1) % n];
    if ((q[0] - p[0]) * dir[i][0] + (q[1] - p[1]) * dir[i][1] <= 0.02) return null;
  }
  return out;
}

export function frontMesh(front, { building = 0, bays = [] } = {}) {
  const [ox, , oz] = front.at, P = [], N = [], U = [], R = [], W = [], I = [];
  const vertex = (x, y, z, n, u, v, ref, wall) => { P.push(x - ox, y, z - oz); N.push(...n); U.push(u, v); R.push(...ref); W.push(...wall); return P.length / 3 - 1; };
  const plain = [0, 0, 0, 0];
  // corners counter-clockwise as seen from the side that is drawn
  const quad = (pts, n, uvs, ref, wall) => { const k = pts.map((p, i) => vertex(p[0], p[1], p[2], n, uvs[i][0], uvs[i][1], ref, wall)); I.push(k[0], k[1], k[2], k[0], k[2], k[3]); };
  const { base, top, y0 } = front, v = (y) => y - base;

  // ---- walls ----
  front.walls.forEach((w, i) => {
    const ref = [building, bays[i] ?? 0, w.bays.length, PART.wall];
    for (const e of w.edges) {
      const n = [e.n[0], 0, e.n[1]], u0 = e.u0, u1 = e.u0 + e.len, foot = (h) => [w.bay, w.margin, w.len, h];
      const k = [[e.a, y0, u0, e.ga], [e.b, y0, u1, e.gb], [e.b, top, u1, e.gb], [e.a, top, u0, e.ga]].map(([p, y, u, h]) => vertex(p[0], y, p[1], n, u, v(y), ref, foot(h)));
      I.push(k[0], k[1], k[2], k[0], k[2], k[3]);
    }
  });

  // ---- the ledge along the top, on walls that can be seen ----
  const out = LEDGE[front.style] ?? 0.1, trim = [building, 0, 0, PART.trim];
  if (out > 0 && !front.roofed && top - base > 2.4) {
    const hi = top - 0.03, lo = hi - Math.min(0.3, (top - base) * 0.08);
    for (const w of front.walls) {
      if (w.hidden) continue;
      const first = w.edges[0], last = w.edges.at(-1);
      for (const e of w.edges) {
        if (e.len < 0.3) continue;
        const tx = (e.b[0] - e.a[0]) / e.len, tz = (e.b[1] - e.a[1]) / e.len, [nx, nz] = e.n;
        const a0 = e === first ? out : 0, b0 = e === last ? out : 0;   // round the corners
        const a = [e.a[0] - tx * a0, e.a[1] - tz * a0], b = [e.b[0] + tx * b0, e.b[1] + tz * b0], A = [a[0] + nx * out, a[1] + nz * out], B = [b[0] + nx * out, b[1] + nz * out];
        const L = e.len + a0 + b0, face = (pts, n, h) => quad(pts, n, [[0, 0], [L, 0], [L, h], [0, h]], trim, plain);
        face([[A[0], lo, A[1]], [B[0], lo, B[1]], [B[0], hi, B[1]], [A[0], hi, A[1]]], [nx, 0, nz], hi - lo);
        face([[A[0], hi, A[1]], [B[0], hi, B[1]], [b[0], hi, b[1]], [a[0], hi, a[1]]], [0, 1, 0], out);
        face([[a[0], lo, a[1]], [b[0], lo, b[1]], [B[0], lo, B[1]], [A[0], lo, A[1]]], [0, -1, 0], out);
        if (e === first) quad([[a[0], lo, a[1]], [A[0], lo, A[1]], [A[0], hi, A[1]], [a[0], hi, a[1]]], [-tx, 0, -tz], [[0, 0], [out, 0], [out, hi - lo], [0, hi - lo]], trim, plain);
        if (e === last) quad([[B[0], lo, B[1]], [b[0], lo, b[1]], [b[0], hi, b[1]], [B[0], hi, B[1]]], [tx, 0, tz], [[0, 0], [out, 0], [out, hi - lo], [0, hi - lo]], trim, plain);
      }
    }
  }

  // ---- roof ----
  const ring = front.ring;
  const cap = (pts, y, part, up) => {
    const tris = triangulate(pts);
    if (!tris) return;
    const ref = [building, 0, 0, part], first = P.length / 3;
    for (const p of pts) vertex(p[0], y, p[1], [0, up, 0], p[0], p[1], ref, plain);
    for (const [a, c, d] of tris) I.push(first + a, first + (up > 0 ? d : c), first + (up > 0 ? c : d));
  };
  const box = front.roofed ? roofBox(ring.map(([x, z]) => [x - ox, z - oz])) : null;
  let roofFrom = I.length;
  if (box) {
    const across = front.ridge === 'across', rise = front.y1 - top;
    const u = across ? [-box.u[1], box.u[0]] : box.u, hl = across ? box.hw : box.hl, hw = across ? box.hl : box.hw, c = [box.c[0] + ox, box.c[1] + oz];
    const eave = Math.min(0.45, hw * 0.15), over = across || front.walls.some((w) => w.hidden) ? 0 : Math.min(0.3, hl * 0.1);   // a roof in a row ends at the neighbour's
    const drop = (rise * eave) / hw, HL = hl + over, HW = hw + eave, low = top - drop, ridge = front.y1, slope = Math.hypot(HW, ridge - low);
    const at = (s, t, y) => [c[0] + u[0] * s - u[1] * t, y, c[1] + u[1] * s + u[0] * t];
    const tiles = [building, 0, 0, PART.tiled], under = [building, 0, 0, PART.under], wallRef = [building, 0, 0, PART.wall];
    // the gable ends, as walls
    for (const side of [-1, 1]) {
      const a = at(side * hl, -side * hw, top), b = at(side * hl, side * hw, top), d = at(side * hl, 0, ridge), n = [u[0] * side, 0, u[1] * side];
      const k = [vertex(...a, n, 0, v(top), wallRef, plain), vertex(...b, n, hw * 2, v(top), wallRef, plain), vertex(...d, n, hw, v(ridge), wallRef, plain)];
      // (b - a) x up points out of the wall when the corners run left to right as seen from outside
      const cross = (b[0] - a[0]) * n[2] - (b[2] - a[2]) * n[0];
      I.push(k[0], ...(cross > 0 ? [k[1], k[2]] : [k[2], k[1]]));
    }
    roofFrom = I.length;
    for (const side of [-1, 1]) {
      const l = Math.hypot(HW, ridge - low), n = [(-u[1] * side * (ridge - low)) / l, HW / l, (u[0] * side * (ridge - low)) / l];
      const pts = [at(-side * HL, side * HW, low), at(side * HL, side * HW, low), at(side * HL, 0, ridge), at(-side * HL, 0, ridge)];
      const facing = (q) => { const [a, b, d] = q, x = [0, 1, 2].map((k) => b[k] - a[k]), y = [0, 1, 2].map((k) => d[k] - a[k]); return (x[1] * y[2] - x[2] * y[1]) * n[0] + (x[2] * y[0] - x[0] * y[2]) * n[1] + (x[0] * y[1] - x[1] * y[0]) * n[2] > 0; };
      const uv = [[0, 0], [2 * HL, 0], [2 * HL, slope], [0, slope]], good = facing(pts);
      quad(good ? pts : pts.slice().reverse(), n, good ? uv : uv.slice().reverse(), tiles, plain);
      const down = n.map((x) => -x), lower = pts.map(([x, y, z]) => [x, y - 0.09, z]);
      quad(good ? lower.slice().reverse() : lower, down, good ? uv.slice().reverse() : uv, under, plain);
      // the edge of the roof along the eave
      const e = good ? [lower[0], lower[1], pts[1], pts[0]] : [lower[1], lower[0], pts[0], pts[1]], en = [-u[1] * side, 0, u[0] * side];
      quad(e, en, [[0, 0], [2 * HL, 0], [2 * HL, 0.09], [0, 0.09]], [building, 0, 0, PART.trim], plain);
    }
    cap(ring, top - 0.02, PART.under, -1);
  } else {
    const moved = front.parapet > 0.15 ? insetRing(ring, PARAPET_THICK) : null, inner = moved && triangulate(moved) ? moved : null, deck = inner ? top - front.parapet : top;
    if (inner) {
      const m = ring.length;
      for (let i = 0; i < m; i++) {
        const p = ring[i], q = ring[(i + 1) % m], a = inner[i], b = inner[(i + 1) % m], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 1e-6) continue;
        const nx = (q[1] - p[1]) / len, nz = -(q[0] - p[0]) / len;
        quad([[q[0], top, q[1]], [p[0], top, p[1]], [a[0], top, a[1]], [b[0], top, b[1]]], [0, 1, 0], [[len, 0], [0, 0], [0, PARAPET_THICK], [len, PARAPET_THICK]], trim, plain);
        quad([[a[0], deck, a[1]], [b[0], deck, b[1]], [b[0], top, b[1]], [a[0], top, a[1]]], [-nx, 0, -nz], [[0, 0], [len, 0], [len, top - deck], [0, top - deck]], trim, plain);
      }
    }
    cap(inner ?? ring, deck, PART.flat, 1);
  }
  if (front.lifted) cap(ring, y0, PART.under, -1);
  return { positions: new Float32Array(P), normals: new Float32Array(N), uv: new Float32Array(U), ref: new Float32Array(R), wall: new Float32Array(W), indices: new Uint32Array(I), roofFrom };
}
