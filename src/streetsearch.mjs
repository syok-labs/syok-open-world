// Find a street in the area that is already loaded. Pure: no network, no DOM, no dependencies.
// The street names come from the OpenFreeMap "transportation_name" layer of the tiles the Area panel has already downloaded,
// so searching asks no server for anything. mapbuild.mjs feeds every named road piece into a collector; the page searches the list.
export const MIN_QUERY = 2;               // characters, after trimming; a single letter would match most streets
export const MAX_STREETS = 5000;          // names kept per loaded area (a 1 km box holds far fewer)
export const MAX_NAME_CHARS = 120;
export const DEFAULT_LIMIT = 8;
export const MAX_STREET_PIECES = 300;     // pieces of one name kept for "Walk the camera down a street"
export const MAX_PIECE_POINTS = 60000;    // corners kept in all of them together

// Lower case, accents removed ("Jalan Pudu" = "JALAN  pudú"), runs of spaces folded to one.
export function normalizeName(text) {
  return String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const polyLength = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
// The point half way along a polyline, measured along the line (so it lies ON the street, unlike a plain average of the corners).
export function midpointAlong(pts) {
  const total = polyLength(pts);
  if (pts.length === 0) return null;
  if (total === 0) return [pts[0][0], pts[0][1]];
  let left = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (seg >= left && seg > 0) { const t = left / seg; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; }
    left -= seg;
  }
  return [pts[pts.length - 1][0], pts[pts.length - 1][1]];
}

// Collects named road pieces while the tiles are walked. add(names, cls, pts): names = display name first, then optional other
// spellings (English, Latin) that also match; pts = [[x, z], ...] in scene metres. Pieces of one name (any case or accents) merge into
// one street whose point, name spelling and class are those of its longest piece. list() gives the streets, longest first, then by name.
// Each street also carries its pieces (rounded to a centimetre, bounded), unless add is told { keep: false } (a tunnel).
export function createStreetCollector() {
  const byKey = new Map();
  let dropped = 0, points = 0;
  return {
    add(names, cls, pts, { keep = true } = {}) {
      const list = (Array.isArray(names) ? names : [names]).filter((n) => typeof n === 'string' && n.trim() !== '' && n.length <= MAX_NAME_CHARS);
      if (list.length === 0 || !Array.isArray(pts) || pts.length < 2) return;
      const key = normalizeName(list[0]);
      if (key === '') return;
      const len = polyLength(pts);
      let s = byKey.get(key);
      if (!s) {
        if (byKey.size >= MAX_STREETS) { dropped++; return; }
        s = { name: list[0].trim(), class: typeof cls === 'string' ? cls : '', length: 0, best: 0, pts: null, pieces: [], keys: new Set([key]) };
        byKey.set(key, s);
      }
      for (const n of list.slice(1)) { const k = normalizeName(n); if (k) s.keys.add(k); }
      s.length += len;
      if (keep && s.pieces.length < MAX_STREET_PIECES && points + pts.length <= MAX_PIECE_POINTS) { points += pts.length; s.pieces.push(pts.map((c) => [Math.round(c[0] * 100) / 100, Math.round(c[1] * 100) / 100])); }
      if (len > s.best || s.pts === null) { s.best = len; s.pts = pts; s.name = list[0].trim(); if (typeof cls === 'string' && cls) s.class = cls; }
    },
    get dropped() { return dropped; },
    list() {
      return [...byKey.values()].map((s) => { const m = midpointAlong(s.pts); return { name: s.name, class: s.class, length: Math.round(s.length), keys: [...s.keys], x: m[0], z: m[1], pieces: s.pieces }; })
        .sort((a, b) => b.length - a.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
  };
}

// streets: the list from the collector (each may also carry y, the ground height). Returns up to `limit` matches:
// rank 0 = the whole name equals the text, 1 = the name starts with it, 2 = the text appears inside the name. Ties: longer street first.
export function searchStreets(streets, text, { limit = DEFAULT_LIMIT } = {}) {
  const q = normalizeName(text);
  if (q.length < MIN_QUERY || !Array.isArray(streets)) return [];
  const hits = [];
  for (const s of streets) {
    const keys = Array.isArray(s.keys) && s.keys.length ? s.keys : [normalizeName(s.name)];
    let rank = 3;
    for (const k of keys) { const r = k === q ? 0 : k.startsWith(q) ? 1 : k.includes(q) ? 2 : 3; if (r < rank) rank = r; }
    if (rank < 3) hits.push({ street: s, rank });
  }
  hits.sort((a, b) => a.rank - b.rank || (b.street.length ?? 0) - (a.street.length ?? 0) || (a.street.name < b.street.name ? -1 : a.street.name > b.street.name ? 1 : 0));
  const n = Math.max(0, Math.floor(limit));
  return hits.slice(0, n).map(({ street, rank }) => ({ ...street, rank }));
}

// Where the camera goes to look at a street point. cam and target are {x, y, z}; the view direction and height angle are kept,
// only the distance is held between `min` and `max` metres so the street is neither a speck nor behind the lens. Pure.
export function flyTo(cam, target, point, { min = 40, max = 150 } = {}) {
  const ok = (p) => p && [p.x, p.y, p.z].every(Number.isFinite);
  if (!ok(cam) || !ok(target) || !ok(point)) throw new Error('camera, target and street point need numbers');
  let dx = cam.x - target.x, dy = cam.y - target.y, dz = cam.z - target.z;
  let d = Math.hypot(dx, dy, dz);
  if (d < 1e-6) { dx = 0.6; dy = 0.5; dz = 0.62; d = Math.hypot(dx, dy, dz); }
  const want = Math.min(max, Math.max(min, d)), k = want / d;
  return { target: { x: point.x, y: point.y, z: point.z }, position: { x: point.x + dx * k, y: point.y + dy * k, z: point.z + dz * k } };
}
