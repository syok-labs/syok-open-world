// The skeleton of an imported 3D person that has none: ported from Syok 3D Studio (app/mesh3d-rig.js, "Auto-rig and pose", MIT licence,
// Copyright (c) 2026 syok-labs; see NOTICE). Pure: plain arrays in, plain arrays out; no three.js, no DOM, no clock, no random numbers.
// 3D Studio works in millimetres, this page in METRES; every measure below is a share of the character's own height, so no number needed changing.
// Changed here: one call for several meshes (weights worked out once over all of them, so seams stay closed), characters facing any of the
// four sides (read from the feet), a point only shares bones that are near each other in the skeleton, plain-word refusals, and posing with the 17 local quaternions of the movement core instead of degrees.
// A character frame: y up, faces +z, its left is +x.
export const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'elbow_L', 'wrist_L', 'hip_L', 'knee_L', 'ankle_L', 'shoulder_R', 'elbow_R', 'wrist_R', 'hip_R', 'knee_R', 'ankle_R'];
export const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 0, 8, 9, 2, 11, 12, 0, 14, 15];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const gather = (input) => (Array.isArray(input) ? input : input ? [input] : []).filter((p) => p && p.pos && p.pos.length >= 9);
const refuse = (why) => { const e = new Error(`This does not look like a standing character: ${why}`); e.notHumanoid = true; return e; };

// ------------------------------------------------------------------ 1. landmarks
/** Finds the key points of a standing humanoid from its front silhouette. Throws a plain-English Error when the shape is not one. */
export function findLandmarks(input) {
  const parts = gather(input);
  if (!parts.length) throw refuse("there is no 3D shape to look at.");
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity, nv = 0;
  for (const p of parts) { const P = p.pos; for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2]; if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) throw refuse("the model contains broken numbers."); if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; } nv += P.length / 3; }
  const H = maxY - minY, W = maxX - minX, D = maxZ - minZ;
  if (!(H > 0) || nv < 12) throw refuse("the shape is flat or empty.");
  if (W > 1.7 * H) throw refuse("it is much wider than it is tall (a character must stand upright, with the head towards +y).");
  if (D > 0.8 * H) throw refuse("it is much deeper than it is tall (a character must stand upright, with the head towards +y).");

  // --- the silhouette seen from the front (x across, y up): 240 rows, square cells
  const NY = 240, s = H / NY, NX = Math.ceil(W / s) + 2, occ = new Uint8Array(NX * NY);
  const mark = (fx, fy) => { let c = Math.floor(fx), r = Math.floor(fy); if (c < 0) c = 0; else if (c >= NX) c = NX - 1; if (r < 0) r = 0; else if (r >= NY) r = NY - 1; occ[r * NX + c] = 1; };
  const edge = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 2) + 1; for (let k = 0; k <= n; k++) mark(ax + dx * k / n, ay + dy * k / n); };
  for (const p of parts) {
    const P = p.pos, I = p.idx, nt = I ? I.length / 3 : Math.floor(P.length / 9);
    for (let t = 0; t < nt; t++) {
      const i0 = (I ? I[t * 3] : t * 3) * 3, i1 = (I ? I[t * 3 + 1] : t * 3 + 1) * 3, i2 = (I ? I[t * 3 + 2] : t * 3 + 2) * 3;
      const ax = (P[i0] - minX) / s, ay = (P[i0 + 1] - minY) / s, bx = (P[i1] - minX) / s, by = (P[i1 + 1] - minY) / s, cx = (P[i2] - minX) / s, cy = (P[i2 + 1] - minY) / s;
      edge(ax, ay, bx, by); edge(bx, by, cx, cy); edge(cx, cy, ax, ay);
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(NX - 1, Math.floor(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(NY - 1, Math.floor(Math.max(ay, by, cy)));
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4) {
        const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(det) < 1e-9) continue;
        for (let r = y0; r <= y1; r++) for (let c = x0; c <= x1; c++) {
          const px = c + 0.5, py = r + 0.5, l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det, l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det, l3 = 1 - l1 - l2;
          if (l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6) occ[r * NX + c] = 1;
        }
      }
    }
  }
  const rowOfY = (y) => clamp(Math.floor((y - minY) / s), 0, NY - 1), yOfRow = (r) => minY + (r + 0.5) * s, xOfCell = (c) => minX + c * s;
  const rows = []; // runs of filled cells per row; a single empty cell between two filled ones is closed
  for (let r = 0; r < NY; r++) {
    const runs = []; let a = -1, last = -1;
    for (let c = 0; c < NX; c++) if (occ[r * NX + c]) { if (a < 0) a = c; else if (c - last > 2) { runs.push([a, last]); a = c; } last = c; }
    if (a >= 0) runs.push([a, last]); rows.push(runs);
  }
  const wid = rows.map((ru) => (ru.length ? (ru[ru.length - 1][1] + 1 - ru[0][0]) * s : 0));
  const ws = wid.map((_, r) => { const a = wid[Math.max(0, r - 1)], b = wid[r], c = wid[Math.min(NY - 1, r + 1)]; return (a + b + c) / 3; });

  // --- the middle line, from the head
  let hx0 = Infinity, hx1 = -Infinity; for (const p of parts) { const P = p.pos; for (let i = 0; i < P.length; i += 3) { const y = P[i + 1]; if (y >= minY + 0.9 * H && y <= minY + 0.97 * H) { if (P[i] < hx0) hx0 = P[i]; if (P[i] > hx1) hx1 = P[i]; } } }
  const cx = hx1 >= hx0 ? (hx0 + hx1) / 2 : (minX + maxX) / 2, cxCell = Math.floor((cx - minX) / s);

  // --- the neck: the narrowest place in the upper part, with a head above it and wider shoulders below it
  const ra = rowOfY(minY + 0.76 * H), rb = rowOfY(minY + 0.92 * H);
  let rn = -1, wmin = Infinity; for (let r = ra; r <= rb; r++) if (ws[r] > 0 && ws[r] < wmin - 1e-9) { wmin = ws[r]; rn = r; }
  if (rn < 0) throw refuse("I could not find a head, neck and shoulders.");
  const thr = wmin * 1.2 + s; let rTop = rn, rBot = rn;
  while (rTop + 1 <= rowOfY(minY + 0.95 * H) && ws[rTop + 1] <= thr) rTop++;
  while (rBot - 1 >= rowOfY(minY + 0.7 * H) && ws[rBot - 1] <= thr) rBot--;
  const neckTopY = minY + (rTop + 1) * s, neckBotY = minY + rBot * s;
  let headW = 0; for (let r = rTop + 1; r < NY; r++) headW = Math.max(headW, wid[r]);
  let shW = 0; for (let r = Math.max(0, rBot - Math.round(0.14 * H / s)); r < rBot; r++) shW = Math.max(shW, wid[r]);
  const headH = maxY - neckTopY;
  if (!(headW >= 1.3 * wmin) || !(shW >= 1.8 * wmin) || !(headH >= 0.05 * H && headH <= 0.3 * H) || wmin > 0.3 * H) throw refuse("I could not find a head on a narrower neck above wider shoulders" + (wmin > 0 && headW < 1.3 * wmin && shW < 1.8 * wmin ? " (the outline is about the same width from top to bottom)." : "."));
  const lowW = wid[rowOfY(minY + 0.25 * H)];
  if (!(lowW >= 0.05 * H && lowW <= 0.6 * H)) throw refuse("I could not find two legs under the body.");
  const guessed = [];

  // --- the crotch: the highest row, between 34% and 62% of the height, where the gap between the legs is still open
  let crotchY = -1;
  for (let r = rowOfY(minY + 0.62 * H); r >= rowOfY(minY + 0.34 * H); r--) { const ru = rows[r]; let gap = false; for (let i = 0; i + 1 < ru.length; i++) if (ru[i][1] < cxCell && ru[i + 1][0] > cxCell) { gap = true; break; } if (gap) { crotchY = minY + (r + 1) * s; break; } }
  if (crotchY < 0) { crotchY = minY + 0.47 * H; guessed.push("crotch (the legs touch, so 47% of the height was used)"); }

  // --- torso half-width (the run that holds the middle line, a third of the way up the torso)
  const rT = rowOfY(crotchY + 0.35 * (neckBotY - crotchY)); let torsoHalf = 0.12 * H;
  for (const ru of rows[rT]) if (ru[0] <= cxCell && ru[1] >= cxCell) torsoHalf = Math.max(cx - xOfCell(ru[0]), xOfCell(ru[1] + 1) - cx);
  torsoHalf = clamp(torsoHalf, 0.04 * H, 0.3 * H);

  // --- front outline extremes in the arm zone
  const rLo = rowOfY(crotchY - 0.1 * H), rHi = rowOfY(neckBotY + 0.02 * H);
  let extL = cx, extR = cx; { const yLo = minY + rLo * s, yHi = minY + (rHi + 1) * s; for (const p of parts) { const P = p.pos; for (let i = 0; i < P.length; i += 3) { const y = P[i + 1]; if (y >= yLo && y <= yHi) { if (P[i] > extR) extR = P[i]; if (P[i] < extL) extL = P[i]; } } } }
  const spreadL = extR - cx, spreadR = cx - extL; // L is +x
  const armsOut = Math.max(spreadL, spreadR) >= 0.24 * H;

  // --- points on the real surface, for the depth (z) of each landmark
  const zNear = (x, y, rad, fall) => { let sz = 0, n = 0; const r2 = rad * rad; for (const p of parts) { const P = p.pos; for (let i = 0; i < P.length; i += 3) { const dx = P[i] - x, dy = P[i + 1] - y; if (dx * dx + dy * dy <= r2) { sz += P[i + 2]; n++; } } } return n ? sz / n : fall; };
  const zBand = (y0, y1, xa, xb, fall) => { let sz = 0, n = 0; for (const p of parts) { const P = p.pos; for (let i = 0; i < P.length; i += 3) { const y = P[i + 1], x = P[i]; if (y >= y0 && y <= y1 && x >= xa && x <= xb) { sz += P[i + 2]; n++; } } } return n ? sz / n : fall; };
  const midZ = (minZ + maxZ) / 2;
  const torsoZ = zBand(crotchY, neckBotY, cx - torsoHalf * 0.9, cx + torsoHalf * 0.9, midZ);
  const neckBase = [cx, neckBotY, zBand(neckBotY, neckTopY, cx - wmin, cx + wmin, torsoZ)];
  const headBase = [cx, neckTopY, neckBase[2]];
  const headTop = [cx, maxY, zBand(maxY - 0.04 * H, maxY, cx - 0.1 * H, cx + 0.1 * H, torsoZ)];
  const shDefault = neckBotY - 0.05 * H;
  const arms = {};
  for (const side of ["L", "R"]) {
    const sg = side === "L" ? 1 : -1, ext = side === "L" ? spreadL : spreadR, extX = cx + sg * ext;
    const edgeOf = (r) => (rows[r].length ? (sg > 0 ? xOfCell(rows[r][rows[r].length - 1][1] + 1) : xOfCell(rows[r][0][0])) : cx);
    let hand, sh;
    if (armsOut) {
      let r0 = rLo; for (let r = rLo; r <= rHi; r++) if (Math.abs(edgeOf(r) - cx) > Math.abs(edgeOf(r0) - cx) + 1e-9) r0 = r;
      const ok = (r) => r >= rLo && r <= rHi && Math.abs(edgeOf(r) - cx) >= ext - 2.5 * s; let a = r0, b = r0; while (ok(a - 1)) a--; while (ok(b + 1)) b++;
      const hy = (yOfRow(a) + yOfRow(b)) / 2, hz = zNear(extX, hy, 0.05 * H, torsoZ);
      hand = [extX, hy, hz];
      const shy = Math.abs(hy - shDefault) <= 0.07 * H ? hy : shDefault;
      sh = [cx + sg * torsoHalf, shy, hz];
    } else {
      // arms hanging: the outermost edge is the arm; the lowest row that still reaches it is the fingertip
      const rS = rowOfY(shDefault - 0.08 * H); let thick = 0.05 * H;
      const ru = rows[rowOfY(shDefault - 0.15 * H)]; if (ru.length >= 2) { const o = sg > 0 ? ru[ru.length - 1] : ru[0], inner = sg > 0 ? xOfCell(o[0]) : xOfCell(o[1] + 1); if (Math.abs(inner - cx) >= torsoHalf * 0.9) thick = (o[1] + 1 - o[0]) * s; }
      thick = clamp(thick, 0.03 * H, 0.09 * H);
      const axisX = extX - sg * thick / 2, out = (r) => Math.abs(edgeOf(r) - cx);
      // Arms seldom hang perfectly upright: start at the row where the arm is farthest out (not at the shoulder) and follow its edge down. The edge may drift inwards a little; at the fingertip it jumps to the leg.
      let b = rS; for (let r = rS; r >= rLo; r--) if (out(r) > out(b) + 1e-9) b = r;
      while (b - 1 >= rLo && out(b - 1) >= ext - 0.05 * H && out(b) - out(b - 1) <= 2.5 * s) b--;
      const tipY = clamp(minY + b * s, shDefault - 0.5 * H, shDefault - 0.2 * H);
      const hz = zNear(axisX, tipY + 0.04 * H, 0.05 * H, torsoZ), sz = zNear(axisX, shDefault - 0.08 * H, 0.05 * H, torsoZ);
      hand = [axisX, tipY, hz]; sh = [cx + sg * clamp(out(rS) - thick / 2, Math.min(torsoHalf, ext - thick / 2), ext - thick / 2), shDefault, sz]; // the shoulder lies where the arm begins, not straight above the hand
      if (b >= rS) guessed.push("hand length (the arm was not visible away from the body)");
    }
    arms[side] = { hand, shoulder: sh };
  }
  const hipY = crotchY + 0.05 * H, legs = {};
  for (const side of ["L", "R"]) {
    const sg = side === "L" ? 1 : -1;
    const legAt = (y) => { const ru = rows[rowOfY(y)]; const cand = ru.filter((q) => sg * ((xOfCell(q[0]) + xOfCell(q[1] + 1)) / 2 - cx) > 0); if (!cand.length) return null; const q = sg > 0 ? cand[0] : cand[cand.length - 1]; const w = (q[1] + 1 - q[0]) * s, inner = sg > 0 ? xOfCell(q[0]) : xOfCell(q[1] + 1); let center = (xOfCell(q[0]) + xOfCell(q[1] + 1)) / 2; if (w > 0.22 * H) center = inner + sg * 0.07 * H; if (q[0] <= cxCell && q[1] >= cxCell) center = cx + sg * w / 4; return center; };
    const hx = legAt(crotchY - 0.06 * H), ax = legAt(minY + 0.06 * H);
    const hipX = hx === null ? cx + sg * 0.06 * H : hx, ankX = ax === null ? hipX : ax;
    const legZ = zBand(minY + 0.2 * H, minY + 0.35 * H, sg > 0 ? cx : -Infinity, sg > 0 ? Infinity : cx, torsoZ);
    let toeZ = -Infinity; for (const p of parts) { const P = p.pos; for (let i = 0; i < P.length; i += 3) if (P[i + 1] < minY + 0.08 * H && sg * (P[i] - cx) > 0 && P[i + 2] > toeZ) toeZ = P[i + 2]; }
    if (!(toeZ > legZ)) toeZ = legZ + 0.05 * H;
    legs[side] = { hip: [hipX, hipY, legZ], ankle: [ankX, minY + 0.045 * H, legZ], toe: [ankX, minY + 0.02 * H, toeZ] };
  }
  // a character is nearly always left/right symmetric: measuring noise of a few millimetres is averaged away when both sides agree
  const sym = (a, b) => { if (Math.hypot(a[0] - cx + (b[0] - cx), a[1] - b[1], a[2] - b[2]) > 0.03 * H) return; const dx = ((a[0] - cx) - (b[0] - cx)) / 2, y = (a[1] + b[1]) / 2, z = (a[2] + b[2]) / 2; a[0] = cx + dx; b[0] = cx - dx; a[1] = b[1] = y; a[2] = b[2] = z; };
  sym(arms.L.shoulder, arms.R.shoulder); sym(arms.L.hand, arms.R.hand); sym(legs.L.hip, legs.R.hip); sym(legs.L.ankle, legs.R.ankle); sym(legs.L.toe, legs.R.toe);
  const dropAngle = (a) => Math.atan2(Math.abs(a.shoulder[1] - a.hand[1]), Math.abs(a.hand[0] - a.shoulder[0])) * 180 / Math.PI;
  const pose = !armsOut ? "arms down" : dropAngle(arms.L) < 15 ? "T-pose" : "A-pose";
  return {
    height: H, width: W, depth: D, minY, maxY, cx, torsoZ, scale: s, pose, guessed, torsoHalf,
    headTop, headBase, neckBase, crotch: [cx, crotchY, torsoZ],
    shoulderL: arms.L.shoulder, shoulderR: arms.R.shoulder, handL: arms.L.hand, handR: arms.R.hand,
    hipL: legs.L.hip, hipR: legs.R.hip, ankleL: legs.L.ankle, ankleR: legs.R.ankle, toeL: legs.L.toe, toeR: legs.R.toe,
  };
}

// ------------------------------------------------------------------ 2. skeleton
export function buildSkeleton(lm) {
  const L = lm, hipsP = [L.cx, L.crotch[1] + 0.05 * L.height, L.torsoZ];
  const spine = lerp3(hipsP, L.neckBase, 0.35), chest = lerp3(hipsP, L.neckBase, 0.7);
  const side = (S) => {
    const sh = L["shoulder" + S], hand = L["hand" + S], wrist = lerp3(sh, hand, 0.82), elbow = lerp3(sh, wrist, 0.55);
    const hip = L["hip" + S], ank = L["ankle" + S], knee = lerp3(hip, ank, 0.5);
    return { sh, elbow, wrist, hand, hip, knee, ank, toe: L["toe" + S] };
  };
  const l = side("L"), r = side("R");
  const pos = [hipsP, spine, chest, L.neckBase, L.headBase, l.sh, l.elbow, l.wrist, l.hip, l.knee, l.ank, r.sh, r.elbow, r.wrist, r.hip, r.knee, r.ank];
  const end = [spine, chest, L.neckBase, L.headBase, L.headTop, l.elbow, l.wrist, l.hand, l.knee, l.ank, l.toe, r.elbow, r.wrist, r.hand, r.knee, r.ank, r.toe];
  const lengths = pos.map((p, i) => Math.hypot(end[i][0] - p[0], end[i][1] - p[1], end[i][2] - p[2]));
  return { names: JOINTS.slice(), parent: PARENT.slice(), pos: pos.map((p) => p.slice()), end: end.map((p) => p.slice()), lengths, height: L.height };
}

// ------------------------------------------------------------------ 3. skin weights
// Which bones may share a point with its closest bone: two steps along the skeleton, never across from one side to the other. Added here: by
// distance alone, a hand hanging beside a thigh follows the thigh a little and is pulled long when the arm is raised.
function neighbours(names, parent) {
  const hops = (a, b) => { const up = []; for (let k = a; k >= 0; k = parent[k]) up.push(k); let n = 0; for (let k = b; k >= 0; k = parent[k], n++) if (up.includes(k)) return n + up.indexOf(k); return 99; };
  const side = (n) => (/_L$/.test(n) ? 1 : /_R$/.test(n) ? -1 : 0);
  return names.map((n, a) => names.map((m, b) => hops(a, b) <= 2 && side(n) * side(m) >= 0));
}
/** Up to 4 bones per vertex. Returns { idx: Uint8Array(4n), w: Float32Array(4n), stats }. Bone j is the segment skeleton.pos[j] → skeleton.end[j]. */
export function skinWeights(part, sk) {
  const P = part.pos, n = P.length / 3, J = sk.names.length, I = part.idx;
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let a = 0; a < 3; a++) { const v = P[i + a]; if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v; }
  const ext = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2], 1e-9), cell = Math.max(ext, sk.height) * 2e-5;
  // vertices at the same place (hard edges are often stored twice) must move together: weld them for the maths
  const uid = new Int32Array(n), map = new Map(); let U = 0; const first = [];
  for (let i = 0; i < n; i++) {
    const k = Math.round((P[i * 3] - mn[0]) / cell) + Math.round((P[i * 3 + 1] - mn[1]) / cell) * 131072 + Math.round((P[i * 3 + 2] - mn[2]) / cell) * 17179869184;
    let u = map.get(k); if (u === undefined) { u = U++; map.set(k, u); first.push(i); } uid[i] = u;
  }
  const D = new Float32Array(U * J), nearest = new Uint8Array(U), rsum = new Float64Array(J), rcnt = new Float64Array(J);
  for (let u = 0; u < U; u++) {
    const q = first[u] * 3, x = P[q], y = P[q + 1], z = P[q + 2]; let best = Infinity, bj = 0;
    for (let j = 0; j < J; j++) {
      const a = sk.pos[j], b = sk.end[j], abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], l2 = abx * abx + aby * aby + abz * abz;
      const t = l2 > 0 ? clamp(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / l2, 0, 1) : 0;
      const dx = x - (a[0] + abx * t), dy = y - (a[1] + aby * t), dz = z - (a[2] + abz * t), d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      D[u * J + j] = d; if (d < best) { best = d; bj = j; }
    }
    nearest[u] = bj; rsum[bj] += best; rcnt[bj]++;
  }
  // each bone's own thickness: the average distance of the vertices that are nearest to it (so a thin arm is not out-voted by the wide torso)
  const floor = 0.01 * sk.height, rad = new Float64Array(J); let tot = 0, tn = 0; for (let j = 0; j < J; j++) { tot += rsum[j]; tn += rcnt[j]; }
  for (let j = 0; j < J; j++) rad[j] = Math.max(floor, rcnt[j] ? rsum[j] / rcnt[j] : tot / Math.max(1, tn));
  let W = new Float32Array(U * J);
  const near = neighbours(sk.names, sk.parent ?? PARENT);
  for (let u = 0; u < U; u++) {
    let smin = Infinity; for (let j = 0; j < J; j++) { const s = D[u * J + j] / rad[j]; if (s < smin) smin = s; }
    let best = 0; for (let j = 0; j < J; j++) if (D[u * J + j] / rad[j] === smin) { best = j; break; }
    let sum = 0; for (let j = 0; j < J; j++) { const s = D[u * J + j] / rad[j], e = near[best][j] ? Math.exp(-3 * (s - smin)) : 0; W[u * J + j] = e; sum += e; }
    for (let j = 0; j < J; j++) W[u * J + j] /= sum;
  }
  // smooth over the mesh neighbours (a few passes; fewer on a coarse mesh so the blend stays about 2% of the height wide)
  const deg = new Int32Array(U + 1); let edgeSum = 0, edgeN = 0;
  const tris = I ? I.length / 3 : Math.floor(n / 3), T = (t, c) => uid[I ? I[t * 3 + c] : t * 3 + c];
  for (let t = 0; t < tris; t++) for (let c = 0; c < 3; c++) { const a = T(t, c), b = T(t, (c + 1) % 3); if (a !== b) { deg[a + 1]++; deg[b + 1]++; } }
  for (let u = 0; u < U; u++) deg[u + 1] += deg[u];
  const adj = new Int32Array(deg[U]), fill = deg.slice(0, U);
  for (let t = 0; t < tris; t++) for (let c = 0; c < 3; c++) { const a = T(t, c), b = T(t, (c + 1) % 3); if (a !== b) { adj[fill[a]++] = b; adj[fill[b]++] = a; if (t % 7 === 0) { const f = first[a] * 3, g = first[b] * 3; edgeSum += Math.hypot(P[f] - P[g], P[f + 1] - P[g + 1], P[f + 2] - P[g + 2]); edgeN++; } } }
  const avgEdge = edgeN ? edgeSum / edgeN : sk.height / 50, passes = clamp(Math.round(0.02 * sk.height / Math.max(avgEdge, 1e-9)), 2, 8);
  let W2 = new Float32Array(U * J);
  for (let pass = 0; pass < passes; pass++) {
    for (let u = 0; u < U; u++) {
      const a = deg[u], b = deg[u + 1], o = u * J;
      if (a === b) { for (let j = 0; j < J; j++) W2[o + j] = W[o + j]; continue; }
      for (let j = 0; j < J; j++) W2[o + j] = 0;
      for (let k = a; k < b; k++) { const q = adj[k] * J; for (let j = 0; j < J; j++) W2[o + j] += W[q + j]; }
      const inv = 0.5 / (b - a); for (let j = 0; j < J; j++) W2[o + j] = 0.5 * W[o + j] + W2[o + j] * inv;
    }
    const tmp = W; W = W2; W2 = tmp;
  }
  // keep the 4 largest, renormalise
  const uI = new Uint8Array(U * 4), uW = new Float32Array(U * 4); let zero = 0;
  for (let u = 0; u < U; u++) {
    const o = u * J, pick = [];
    for (let k = 0; k < 4; k++) { let bj = -1, bw = 0; for (let j = 0; j < J; j++) if (W[o + j] > bw && !pick.includes(j)) { bw = W[o + j]; bj = j; } if (bj < 0) break; pick.push(bj); }
    let sum = 0; for (const j of pick) sum += W[o + j];
    if (!(sum > 0)) { uI[u * 4] = nearest[u]; uW[u * 4] = 1; zero++; continue; }
    pick.forEach((j, k) => { uI[u * 4 + k] = j; uW[u * 4 + k] = W[o + j] / sum; });
  }
  const idx = new Uint8Array(n * 4), w = new Float32Array(n * 4);
  let minSum = Infinity, maxSum = -Infinity, maxInf = 0;
  for (let i = 0; i < n; i++) {
    const u = uid[i]; let sum = 0, cnt = 0; for (let k = 0; k < 4; k++) { idx[i * 4 + k] = uI[u * 4 + k]; w[i * 4 + k] = uW[u * 4 + k]; sum += uW[u * 4 + k]; if (uW[u * 4 + k] > 0) cnt++; }
    if (sum < minSum) minSum = sum; if (sum > maxSum) maxSum = sum; if (cnt > maxInf) maxInf = cnt;
  }
  return { idx, w, stats: { vertices: n, welded: U, zeroWeight: zero, minSum, maxSum, maxInfluences: maxInf, smoothingPasses: passes } };
}

// ------------------------------------------------------------------ which way it faces
// A quarter turn or more about the upright axis. `toCharacter(f, ...)` brings a model whose front is at yaw f (degrees: 0 = +z, 90 = +x)
// into the character frame; `toModel` takes it back.
export const SIDES = [0, 90, 180, 270];
const turnXZ = (f, x, z) => (f === 90 ? [-z, x] : f === 180 ? [-x, -z] : f === 270 ? [z, -x] : [x, z]);
export const toCharacter = (f, p) => { const [x, z] = turnXZ(f, p[0], p[2]); return [x, p[1], z]; };
export const toModel = (f, p) => { const [x, z] = turnXZ((360 - f) % 360, p[0], p[2]); return [x, p[1], z]; };
function turned(P, f) {
  if (!f) return P;
  const out = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) { const [x, z] = turnXZ(f, P[i], P[i + 2]); out[i] = x; out[i + 1] = P[i + 1]; out[i + 2] = z; }
  return out;
}
// Do the feet reach further to +z or to -z than the shins? 1, -1, or 0 when neither clearly.
function feetSign(part, lm) {
  const P = part.pos, H = lm.height;
  let footHi = -Infinity, footLo = Infinity, shinHi = -Infinity, shinLo = Infinity;
  for (let i = 0; i < P.length; i += 3) {
    const y = (P[i + 1] - lm.minY) / H, z = P[i + 2];
    if (y < 0.07) { if (z > footHi) footHi = z; if (z < footLo) footLo = z; }
    else if (y > 0.11 && y < 0.3 && Math.abs(P[i] - lm.cx) < 0.2 * H) { if (z > shinHi) shinHi = z; if (z < shinLo) shinLo = z; }
  }
  const lean = ((footHi - shinHi) - (shinLo - footLo)) / H;
  return lean > 0.025 ? 1 : lean < -0.025 ? -1 : 0;
}
// The axis the body is wide along, from the two legs: 0 (x) or 90 (z), with the other as a second guess.
function sideGuesses(part) {
  const P = part.pos;
  let lo = Infinity, hi = -Infinity;
  for (let i = 1; i < P.length; i += 3) { if (P[i] < lo) lo = P[i]; if (P[i] > hi) hi = P[i]; }
  const H = hi - lo, box = (a, b) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i < P.length; i += 3) { const y = (P[i + 1] - lo) / H; if (y >= a && y <= b) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); } } return [x1 - x0, z1 - z0]; };
  const [lx, lz] = box(0.12, 0.34), [wx, wz] = box(0, 1);
  const alongX = lx > 1.3 * lz ? true : lz > 1.3 * lx ? false : wx >= wz;
  return alongX ? [0, 90] : [90, 0];
}

// ------------------------------------------------------------------ one call
/**
 * meshes = [{ positions, indices? }] (all of one character, in one shared space, y up). opts.facing = 0 | 90 | 180 | 270 when the person says
 * which way the model faces (the side its face is turned to). -> { ok:true, joints:[{name,parent,pos,end}] in the model's own space,
 * skins:[{ joints: Uint8Array(4n), weights: Float32Array(4n) }] one per mesh, facing, pose, height, guessed } or { ok:false, message }.
 */
export function rigPerson(meshes, opts = {}) {
  try {
    const list = (Array.isArray(meshes) ? meshes : []).filter((m) => m && m.positions && m.positions.length >= 9);
    if (!list.length) throw refuse('there is no 3D shape to look at.');
    let nv = 0, ni = 0;
    for (const m of list) { nv += m.positions.length / 3; ni += m.indices ? m.indices.length : m.positions.length / 3; }
    const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni);
    let v = 0, i = 0;
    for (const m of list) {
      const n = m.positions.length / 3;
      pos.set(m.positions, v * 3);
      if (m.indices) for (let k = 0; k < m.indices.length; k++) idx[i++] = m.indices[k] + v;
      else for (let k = 0; k < n; k++) idx[i++] = v + k;
      v += n;
    }
    const whole = { pos, idx };
    let facing = null, part = null, lm = null, first = null;
    if (opts.facing !== undefined && !SIDES.includes(opts.facing)) throw new Error('The side it faces must be 0, 90, 180 or 270 degrees.');
    for (const f of opts.facing !== undefined ? [opts.facing] : sideGuesses(whole)) {
      const tryPart = { pos: turned(pos, f), idx };
      try { lm = findLandmarks(tryPart); part = tryPart; facing = f; break; } catch (e) { first ??= e; }
    }
    if (!lm) throw first;
    if (opts.facing === undefined) {
      const sign = feetSign(part, lm);
      if (!sign) return { ok: false, needFacing: true, message: 'I could not tell which way this character faces, because its feet do not point clearly to one side. Say which side its face is turned to.' };
      if (sign < 0) { facing = (facing + 180) % 360; part = { pos: turned(pos, facing), idx }; lm = findLandmarks(part); }
    }
    const sk = buildSkeleton(lm), w = skinWeights(part, sk);
    const joints = JOINTS.map((name, j) => ({ name, parent: PARENT[j], pos: toModel(facing, sk.pos[j]), end: toModel(facing, sk.end[j]) }));
    let at = 0;
    const skins = list.map((m) => { const n = m.positions.length / 3, s = { joints: w.idx.slice(at * 4, (at + n) * 4), weights: w.w.slice(at * 4, (at + n) * 4) }; at += n; return s; });
    return { ok: true, joints, skins, facing, pose: lm.pose, height: lm.height, guessed: lm.guessed };
  } catch (e) {
    return { ok: false, message: e.notHumanoid || /^The side/.test(e.message) ? e.message : 'The skeleton could not be worked out for this model.' };
  }
}

// ------------------------------------------------------------------ posing without three.js (tests, checks)
export const qMul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qRot = (q, v) => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
/** rot = 17 local quaternions ([[x,y,z,w]] or a flat array of 68), relative to these joints' own rest, in the same space as the joints.
 *  root = where the hips go (same space), or nothing. -> { turns: 17 world turns, pos: 17 joint positions }. */
export function poseJoints(joints, rot, root) {
  const q = (j) => (!rot ? [0, 0, 0, 1] : typeof rot[0] === 'number' ? [rot[j * 4], rot[j * 4 + 1], rot[j * 4 + 2], rot[j * 4 + 3]] : rot[j]);
  const turns = [], pos = [];
  for (let j = 0; j < joints.length; j++) {
    const p = joints[j].parent ?? PARENT[j];
    if (p < 0) { turns.push(q(j)); pos.push(root ? [...root] : [...joints[j].pos]); continue; }
    turns.push(qMul(turns[p], q(j)));
    const off = qRot(turns[p], joints[j].pos.map((c, k) => c - joints[p].pos[k]));
    pos.push(pos[p].map((c, k) => c + off[k]));
  }
  return { turns, pos };
}
/** Linear blend skinning of one mesh into the pose from poseJoints. */
export function skinPositions(positions, skin, joints, posed) {
  const M = posed.turns.map((q, j) => { const x = qRot(q, [1, 0, 0]), y = qRot(q, [0, 1, 0]), z = qRot(q, [0, 0, 1]), t = qRot(q, joints[j].pos).map((c, k) => posed.pos[j][k] - c); return [x[0], y[0], z[0], t[0], x[1], y[1], z[1], t[1], x[2], y[2], z[2], t[2]]; });
  const out = new Float32Array(positions.length);
  for (let v = 0; v < positions.length / 3; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    for (let k = 0; k < 4; k++) {
      const w = skin.weights[v * 4 + k];
      if (!w) continue;
      const m = M[skin.joints[v * 4 + k]];
      out[v * 3] += w * (m[0] * x + m[1] * y + m[2] * z + m[3]);
      out[v * 3 + 1] += w * (m[4] * x + m[5] * y + m[6] * z + m[7]);
      out[v * 3 + 2] += w * (m[8] * x + m[9] * y + m[10] * z + m[11]);
    }
  }
  return out;
}

// ------------------------------------------------------------------ the bend test
/** How badly a pose bends the mesh: triangles that turned inside out and the largest edge stretch (posed length / rest length). */
export function poseQuality(restPos, posedPos, idx) {
  const nt = idx ? idx.length / 3 : Math.floor(restPos.length / 9); let flipped = 0, used = 0, maxStretch = 0, minRatio = Infinity;
  const at = (P, t, c) => (idx ? idx[t * 3 + c] : t * 3 + c) * 3;
  const nrm = (P, i0, i1, i2) => { const ux = P[i1] - P[i0], uy = P[i1 + 1] - P[i0 + 1], uz = P[i1 + 2] - P[i0 + 2], vx = P[i2] - P[i0], vy = P[i2 + 1] - P[i0 + 1], vz = P[i2 + 2] - P[i0 + 2]; return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; };
  for (let t = 0; t < nt; t++) {
    const a = at(restPos, t, 0), b = at(restPos, t, 1), c = at(restPos, t, 2), n0 = nrm(restPos, a, b, c), n1 = nrm(posedPos, a, b, c), l0 = Math.hypot(n0[0], n0[1], n0[2]), l1 = Math.hypot(n1[0], n1[1], n1[2]);
    if (l0 > 1e-9) { used++; if ((n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2]) < 0) flipped++; }
    for (const [p, q] of [[a, b], [b, c], [c, a]]) { const r = Math.hypot(restPos[p] - restPos[q], restPos[p + 1] - restPos[q + 1], restPos[p + 2] - restPos[q + 2]); if (r > 1e-9) { const k = Math.hypot(posedPos[p] - posedPos[q], posedPos[p + 1] - posedPos[q + 1], posedPos[p + 2] - posedPos[q + 2]) / r; if (k > maxStretch) maxStretch = k; if (k < minRatio) minRatio = k; } }
  }
  return { triangles: nt, measured: used, flipped, flippedFraction: used ? flipped / used : 0, maxEdgeStretch: maxStretch, minEdgeRatio: minRatio };
}
