// The mesh of one map building with a front (src/fronts.mjs): its walls, a parapet or a pitched roof with eaves, and a ledge along the top. Every
// corner also says where it is on its wall, in metres, so that the material (src/frontpaint.mjs) can paint the windows. Pure.
//   frontMesh(front, at) -> { positions, normals, uv, ref, wall, indices, roofFrom }     relative to the item's position, as extrusionMesh gives it
//     uv   [u, v]                      metres along the wall from its left end, and above the ground floor
//     ref  [building, bays, count, part]   where the building's and the wall's rows start in the table (frontpaint.mjs), how many bays (+ WALK), and PART
//     wall [bay, margin, length, ground], or for what sticks out of a wall [width, height, depth, 0]; ref is then [building, a number 0..1, the floor it is on (an awning: 0), part]   ground: how high the ground stands there above the ground floor
//     roofFrom: the first index that belongs to the roof
import { roofBox, triangulate, bridgeHoles } from './mapitems.mjs';
import { outworks, onWall } from './fronts.mjs';

export const PART = Object.freeze({ wall: 0, flat: 1, tiled: 2, trim: 3, under: 4, balcony: 5, cooler: 6, awning: 7 });
const LEDGE = Object.freeze({ shophouse: 0.16, flats: 0.09, hotel: 0.22, office: 0, house: 0.28, hall: 0.12, public: 0.32, terrace: 0.24, canopy: 0 });
const PARAPET_THICK = 0.2;
export const WALK = 4096;   // added to a wall's count of bays when the covered walk runs along its foot

// The outline moved inwards (d > 0) by d metres, corner by corner, or null when it does not survive that.
export function insetRing(ring, d) {   // ring counter-clockwise in x-z
  const n = ring.length, out = [];
  const dir = ring.map((p, i) => { const q = ring[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; });
  for (let i = 0; i < n; i++) {
    const e = dir[(i + n - 1) % n], f = dir[i], c = e[0] * f[0] + e[1] * f[1];
    if (c < -0.94) return null;   // a needle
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

// The loops of an outline: itself, or, when courtyards are joined into it (bridgeHoles), the outline and each yard apart, without the ways in.
function loopsOf(ring) {
  const n = ring.length, key = (p) => `${p[0]},${p[1]}`, edges = ring.map((p, i) => [p, ring[(i + 1) % n]]);
  const there = new Set(edges.map(([p, q]) => `${key(p)} ${key(q)}`)), open = edges.filter(([p, q]) => !there.has(`${key(q)} ${key(p)}`));
  if (open.length === n) return [ring];
  const loops = [];
  while (open.length) {
    const [first, next] = open.shift(), loop = [first];
    for (let at = next; key(at) !== key(first);) {
      const i = open.findIndex(([p]) => key(p) === key(at));
      if (i < 0) break;
      loop.push(at); [[, at]] = open.splice(i, 1);
    }
    loops.push(loop);
  }
  return loops;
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
    const ref = [building, bays[i] ?? 0, w.bays.length + (w.arcade ? WALK : 0), PART.wall];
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

  // ---- balconies, air conditioners, awnings, sun shades ----
  for (const o of outworks(front)) {
    const wall = front.walls[o.wall], c = onWall(wall, o.u), [nx, nz] = c.n, tx = nz, tz = -nx;   // (tx, tz): to the right as seen from outside
    const part = o.kind === 'shade' ? PART.trim : PART[o.kind], tone = (o.seed % 1000) / 1000, ref = [building, tone, o.floor ?? 0, part], size = [o.w, o.h, o.out, 0];
    const at = (r, out) => [c.x + tx * r + nx * out, c.z + tz * r + nz * out], hw = o.w / 2, y = base + o.y, deep = o.out;
    const face = (pts, n, w, h) => quad(pts, n, [[0, 0], [w, 0], [w, h], [0, h]], ref, size);
    const p = (r, d, h) => { const q = at(r, d); return [q[0], h, q[1]]; };
    if (o.kind === 'awning') {   // a sloping cloth with a hanging edge
      const hi = y + o.h, l = Math.hypot(deep, o.h * 0.64), low = y + o.h * 0.36, up = [(nx * o.h * 0.64) / l, deep / l, (nz * o.h * 0.64) / l];
      quad([p(-hw, deep, low), p(hw, deep, low), p(hw, 0.02, hi), p(-hw, 0.02, hi)], up, [[0, 0], [o.w, 0], [o.w, l], [0, l]], ref, size);
      quad([p(-hw, 0.02, hi - 0.02), p(hw, 0.02, hi - 0.02), p(hw, deep, low - 0.02), p(-hw, deep, low - 0.02)], up.map((v) => -v), [[0, l], [o.w, l], [o.w, 0], [0, 0]], ref, size);
      quad([p(-hw, deep, y), p(hw, deep, y), p(hw, deep, low), p(-hw, deep, low)], [nx, 0, nz], [[0, -o.h * 0.36], [o.w, -o.h * 0.36], [o.w, 0], [0, 0]], ref, size);
      continue;
    }
    face([p(-hw, deep, y), p(hw, deep, y), p(hw, deep, y + o.h), p(-hw, deep, y + o.h)], [nx, 0, nz], o.w, o.h);
    face([p(hw, deep, y), p(hw, 0, y), p(hw, 0, y + o.h), p(hw, deep, y + o.h)], [tx, 0, tz], deep, o.h);
    face([p(-hw, 0, y), p(-hw, deep, y), p(-hw, deep, y + o.h), p(-hw, 0, y + o.h)], [-tx, 0, -tz], deep, o.h);
    face([p(-hw, deep, y + o.h), p(hw, deep, y + o.h), p(hw, 0, y + o.h), p(-hw, 0, y + o.h)], [0, 1, 0], o.w, deep);
    face([p(-hw, 0, y), p(hw, 0, y), p(hw, deep, y), p(-hw, deep, y)], [0, -1, 0], o.w, deep);
  }
  // the posts of a roof over a street, down to the ground
  if (front.style === 'canopy') for (const w of front.walls) {
    if (w.len < 6) continue;
    const n = Math.max(1, Math.floor(w.len / 14));   // at the corners, and between them only on a long side: none in the middle of the street
    for (let i = 0; i <= n; i++) {
      const u = 0.5 + ((w.len - 1) * i) / n, c = onWall(w, u), e = w.edges.find((q) => u <= q.u0 + q.len) ?? w.edges.at(-1), t = (u - e.u0) / e.len;
      const x = c.x - c.n[0] * 0.5, z = c.z - c.n[1] * 0.5, foot = base + e.ga + (e.gb - e.ga) * t - 0.2, r = 0.09;
      for (const [nx, nz] of [[c.n[0], c.n[1]], [-c.n[1], c.n[0]], [-c.n[0], -c.n[1]], [c.n[1], -c.n[0]]]) {
        const a = [x + nx * r - nz * r, z + nz * r + nx * r], b = [x + nx * r + nz * r, z + nz * r - nx * r];
        quad([[a[0], foot, a[1]], [b[0], foot, b[1]], [b[0], y0 + 0.02, b[1]], [a[0], y0 + 0.02, a[1]]], [nx, 0, nz], [[0, 0], [2 * r, 0], [2 * r, y0 - foot], [0, y0 - foot]], trim, plain);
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
    const loops = loopsOf(ring), moved = front.parapet > 0.15 ? loops.map((loop) => insetRing(loop, PARAPET_THICK)) : [null];
    let inner = moved.every(Boolean) ? (moved.length > 1 ? bridgeHoles(moved[0], moved.slice(1)) : moved[0]) : null;
    if (inner && !triangulate(inner)) inner = null;
    const deck = inner ? top - front.parapet : top;
    if (inner) for (const [k, loop] of loops.entries()) {
      const m = loop.length;
      for (let i = 0; i < m; i++) {
        const p = loop[i], q = loop[(i + 1) % m], a = moved[k][i], b = moved[k][(i + 1) % m], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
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
