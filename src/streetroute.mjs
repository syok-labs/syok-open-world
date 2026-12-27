// Joins the pieces of ONE street name into ordered runs. Pure: no network, no DOM, no dependencies. Scene metres: [x, z].
// Map tiles cut a street into pieces (and a little of it can arrive twice). Pieces are joined only END TO END, within a small tolerance, so two
// pieces that merely cross are never joined, and pieces that do not touch stay separate runs. Only pieces of one name are ever given to this file.
export const JOIN_TOLERANCE = 2.5;   // metres between two ends that count as the same place (a map tile unit is about 0.6 m)
export const MAX_TURN = 135;         // degrees: a join that doubles back more than this (the other side of a two-way road) is not made
const STEP = 1;                      // metres: how finely a piece is cut up to find what another piece already covers
const PARALLEL = 0.95;               // cosine: only road running the same way counts as already covered, never a crossing

const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const lineLength = (pts) => pts.reduce((n, p, i) => (i ? n + dist(pts[i - 1], p) : 0), 0);

const clean = (piece) => {
  if (!Array.isArray(piece)) return [];
  const out = [];
  for (const p of piece) if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && (!out.length || dist(out[out.length - 1], p) >= 0.05)) out.push([p[0], p[1]]);
  return out.length >= 2 ? out : [];
};

// Is the short step a-b already drawn by one of the kept segments?
function covered(a, b, segments, tol) {
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, len = dist(a, b), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  return segments.some(([p, q]) => {
    const l = dist(p, q), vx = (q[0] - p[0]) / l, vz = (q[1] - p[1]) / l;
    if (Math.abs(ux * vx + uz * vz) < PARALLEL) return false;
    const along = (mx - p[0]) * vx + (mz - p[1]) * vz;
    return along >= -0.25 && along <= l + 0.25 && Math.abs((mx - p[0]) * vz - (mz - p[1]) * vx) <= tol;
  });
}

// Drops what a longer (or earlier) piece already covers: exact copies, reversed copies and the overlap of two tiles.
function withoutRepeats(pieces, tol) {
  const kept = [], segments = [];
  for (const piece of pieces) {
    const dense = [piece[0]];
    for (let i = 1; i < piece.length; i++) {
      const a = piece[i - 1], b = piece[i], n = Math.max(1, Math.ceil(dist(a, b) / STEP));
      for (let k = 1; k <= n; k++) dense.push(k === n ? b : [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    const drop = dense.slice(1).map((b, i) => covered(dense[i], b, segments, tol));
    const parts = [];
    if (!drop.some(Boolean)) parts.push(piece);
    else {
      let cur = null;
      drop.forEach((d, i) => { if (d) { cur = null; return; } if (!cur) parts.push((cur = [dense[i]])); cur.push(dense[i + 1]); });
    }
    for (const part of parts) {
      if (lineLength(part) < STEP) continue;
      kept.push(part);
      for (let i = 1; i < part.length; i++) segments.push([part[i - 1], part[i]]);
    }
  }
  return kept;
}

// The way a line is going over its last few metres, as a unit vector.
function endHeading(pts) {
  const end = pts[pts.length - 1];
  let i = pts.length - 2;
  while (i > 0 && dist(pts[i], end) < 6) i--;
  const d = dist(pts[i], end) || 1;
  return [(end[0] - pts[i][0]) / d, (end[1] - pts[i][1]) / d];
}

// Adds unused pieces to the end of the chain while one starts where it stops; the straightest one wins.
function grow(chain, unused, tol) {
  for (;;) {
    const tail = chain[chain.length - 1], way = endHeading(chain);
    let best = null;
    for (const piece of unused) for (const pts of [piece, [...piece].reverse()]) {
      const gap = dist(tail, pts[0]);
      if (gap > tol) continue;
      const back = endHeading([...pts].reverse()), turn = (Math.acos(Math.max(-1, Math.min(1, -(way[0] * back[0] + way[1] * back[1])))) * 180) / Math.PI;
      if (turn <= MAX_TURN && (!best || turn < best.turn - 1e-9 || (Math.abs(turn - best.turn) <= 1e-9 && gap < best.gap))) best = { piece, pts, turn, gap };
    }
    if (!best) return chain;
    unused.delete(best.piece);
    chain.push(...(best.gap < 0.5 ? best.pts.slice(1) : best.pts));
  }
}

// pieces: [[[x, z], ...], ...] of one street. Returns runs, longest first: [{ points, length }]. Each run starts at its western end (then northern),
// so the same street always gives the same "this way".
export function joinPieces(pieces, { tolerance = JOIN_TOLERANCE } = {}) {
  const usable = (Array.isArray(pieces) ? pieces : []).map(clean).filter((p) => p.length).sort((a, b) => lineLength(b) - lineLength(a));
  const unused = new Set(withoutRepeats(usable, tolerance).sort((a, b) => lineLength(b) - lineLength(a)));
  const runs = [];
  for (const seed of [...unused]) {
    if (!unused.delete(seed)) continue;
    let points = grow([...seed], unused, tolerance).reverse();
    points = grow(points, unused, tolerance).reverse();
    const a = points[0], b = points[points.length - 1];
    if (b[0] < a[0] - 0.5 || (Math.abs(b[0] - a[0]) <= 0.5 && b[1] < a[1])) points.reverse();
    runs.push({ points, length: lineLength(points) });
  }
  return runs.sort((a, b) => b.length - a.length);
}
