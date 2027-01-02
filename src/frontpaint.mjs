// Paints the fronts of the map's buildings (src/fronts.mjs) on their walls: windows with a depth you can look into, balconies, doors, shops with their
// signs, ledges, roof tiles, dirt. It is an addition to a standard material: no pictures are loaded, and one material serves every building, so a whole
// town costs about as much as its plain blocks did. What each wall and bay holds is read from one small table (packFronts).
// THREE is handed in, as in worlddraw.mjs; nothing here touches the page, a clock or the network.
//   frontShared(THREE, { region }) -> what the materials of one town share: { uniforms, fill(list, { asia }) -> rows, setNear([[place, floors]]), sky(dark, env), dispose }
//     fill writes the table and gives back Map(front id -> { building, bays: [] }): where each front's rows start. A front keeps its rows as long as
//     they are long enough, so a change to one building leaves the meshes of the others alone.
//   paintFronts(THREE, material, shared, { plain, own })   adds the painting; own: the wall keeps the material's own colour (a free material's pictures)
import { STYLES, lightOf } from './fronts.mjs';
import { WALK } from './frontmesh.mjs';
import { AWNING_PLAIN } from './frontrig.mjs';
import { SHOP_TYPES } from './mapitems.mjs';
import { SIGNS, signWords, SIGN_COLUMNS, SIGN_ROWS } from './frontsigns.mjs';

export const TEXELS_WIDE = 1024;
export const PER_BUILDING = 7, PER_BAY = 2;     // texels (four numbers each)

// Where each front's rows are. place(list) -> Map(id -> { at, size }); `end`: one past the last texel in use.
export function createRows() {
  let rows = new Map(), end = 0;
  const sizeOf = (f) => PER_BUILDING + PER_BAY * f.walls.reduce((n, w) => n + w.bays.length, 0);
  const put = (list, old) => {
    const next = new Map();
    for (const f of list) {
      const size = sizeOf(f), had = old.get(f.id);
      if (had && had.size >= size) next.set(f.id, had); else { next.set(f.id, { at: end, size }); end += size; }
    }
    return next;
  };
  return {
    place(list) {
      const need = list.reduce((n, f) => n + sizeOf(f), 0);
      rows = put(list, rows);
      if (end > need * 2 + 2 * TEXELS_WIDE) { end = 0; rows = put(list, new Map()); }   // mostly holes: start again
      return rows;
    },
    get end() { return end; },
  };
}
// Writes the fronts into the table. Returns where each front's building row and each wall's first bay are.
export function writeFronts(data, list, rows, { asia = false } = {}) {
  const at = new Map(), put = (texel, four) => data.set(four, texel * 4);
  list.forEach((f, i) => {
    const building = rows.get(f.id).at, style = STYLES.indexOf(f.style), bays = [];
    put(building, [f.ground, f.storey, f.floors, f.top - f.base]);
    put(building + 1, [style, f.win.w, f.win.h, f.win.sill]);
    put(building + 2, [f.win.reveal, f.parapet, (f.seed % 9973) / 9973, (f.lifted ? 1 : 0) + (asia ? 2 : 0)]);
    put(building + 3, [...lightOf(f.trim), f.unit]);
    put(building + 4, [...lightOf(f.roof), i]);
    put(building + 5, [...lightOf(f.colour), 0]);
    put(building + 6, [...lightOf(f.wood), f.balconies === 'open' ? 1 : 0]);
    let next = building + PER_BUILDING;
    for (const w of f.walls) {
      bays.push(next);
      for (const b of w.bays) {
        put(next, [b.kind + (b.balcony ? 8 : 0) + 16 * b.win, b.sign, b.seed, b.blind]);
        put(next + 1, [...lightOf(b.colour), Math.max(0, SHOP_TYPES.indexOf(b.shop))]);
        next += PER_BAY;
      }
    }
    at.set(f.id, { building, bays });
  });
  return at;
}

// ---- the signs, drawn once as letters on coloured boards ----
function signPicture(THREE, region) {
  const w = 1024, h = 768, canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : null;
  const ctx = canvas?.getContext?.('2d');
  if (!ctx) return new THREE.DataTexture(new Uint8Array([180, 60, 40, 255]), 1, 1, THREE.RGBAFormat);
  const cw = w / SIGN_COLUMNS, ch = h / SIGN_ROWS, FACES = ['800 1px Arial, sans-serif', '700 1px Georgia, serif', '900 1px "Arial Black", Arial, sans-serif', '700 1px "Trebuchet MS", sans-serif', '700 1px Verdana, sans-serif'];
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i < SIGN_COLUMNS * SIGN_ROWS; i++) {
    const s = SIGNS[i % SIGNS.length], x = (i % SIGN_COLUMNS) * cw, y = Math.floor(i / SIGN_COLUMNS) * ch, text = signWords(i % SIGNS.length, region);
    ctx.fillStyle = s[3]; ctx.fillRect(x, y, cw, ch);
    // a printed board is never quite even
    const shine = ctx.createLinearGradient(0, y, 0, y + ch);
    shine.addColorStop(0, 'rgba(255,255,255,0.14)'); shine.addColorStop(0.5, 'rgba(255,255,255,0)'); shine.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = shine; ctx.fillRect(x, y, cw, ch);
    ctx.strokeStyle = s[4]; ctx.lineWidth = 2; if (i % 3 === 0) ctx.strokeRect(x + 6, y + 6, cw - 12, ch - 12);
    let px = ch * 0.56;
    const face = FACES[i % FACES.length];
    do { ctx.font = face.replace('1px', `${px}px`); px -= 1.5; } while (ctx.measureText(text).width > cw * 0.86 && px > 10);
    ctx.fillStyle = s[4]; ctx.fillText(text, x + cw / 2, y + ch * 0.53);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function frontShared(THREE, { region = 'other' } = {}) {
  const table = (data, wide, high, format, type) => {
    const t = new THREE.DataTexture(data, wide, high, format, type);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.unpackAlignment = 1; t.generateMipmaps = false; t.needsUpdate = true;
    return t;
  };
  const rows = createRows(), signs = signPicture(THREE, region);
  let nearBytes = new Uint8Array(256);
  const uniforms = {
    uFrontData: { value: table(new Float32Array(TEXELS_WIDE * 4), TEXELS_WIDE, 1, THREE.RGBAFormat, THREE.FloatType) },
    uFrontNear: { value: table(nearBytes, 256, 1, THREE.RedFormat, THREE.UnsignedByteType) }, uFrontSigns: { value: signs },
    uFrontSun: { value: new THREE.Vector3(0.4, 0.7, 0.5) }, uFrontSunColour: { value: new THREE.Vector3(1, 1, 1) }, uFrontNight: { value: 0 },
  };
  // a table that no longer fits is made anew, a little longer than it has to be
  const room = (uniform, wide, high, make) => { const old = uniform.value; if (old.image.height >= high) return; uniform.value = make(Math.ceil(high * 1.25)); old.dispose(); };
  return {
    uniforms,
    fill(list, { asia = false } = {}) {
      const placed = rows.place(list), high = Math.max(1, Math.ceil(rows.end / TEXELS_WIDE));
      room(uniforms.uFrontData, TEXELS_WIDE, high, (h) => table(new Float32Array(TEXELS_WIDE * h * 4), TEXELS_WIDE, h, THREE.RGBAFormat, THREE.FloatType));
      room(uniforms.uFrontNear, 256, Math.ceil(list.length / 256), (h) => table(nearBytes = new Uint8Array(256 * h), 256, h, THREE.RedFormat, THREE.UnsignedByteType));
      const at = writeFronts(uniforms.uFrontData.value.image.data, list, placed, { asia });
      uniforms.uFrontData.value.needsUpdate = true;
      return at;
    },
    // near: [[place in the list handed to fill, floors], ...]: the buildings whose real parts stand in front of the camera, up to that floor
    setNear(near) {
      nearBytes.fill(0);
      for (const [i, floors] of near) nearBytes[i] = Math.min(255, floors + 1);
      uniforms.uFrontNear.value.needsUpdate = true;
    },
    sky(dark, env) {
      uniforms.uFrontNight.value = dark;
      if (env?.sunDir) uniforms.uFrontSun.value.set(...env.sunDir);
      if (env?.sunColour) uniforms.uFrontSunColour.value.set(...env.sunColour);
    },
    dispose() { uniforms.uFrontData.value.dispose(); uniforms.uFrontNear.value.dispose(); signs.dispose(); },
  };
}

const VERTEX = /* glsl */`
attribute vec2 frontUv;
attribute vec4 frontRef;
attribute vec4 frontWall;
varying vec2 vFrontUv;
varying vec4 vFrontRef;
varying vec4 vFrontWall;
varying vec3 vFrontAt;
varying vec3 vFrontN;
`;
const VERTEX_MAIN = /* glsl */`
vFrontUv = frontUv; vFrontRef = frontRef; vFrontWall = frontWall;
vFrontAt = (modelMatrix * vec4(position, 1.0)).xyz;
vFrontN = normalize(mat3(modelMatrix) * normal);
`;

const FRAGMENT = /* glsl */`
uniform highp sampler2D uFrontData;
uniform sampler2D uFrontNear;
uniform sampler2D uFrontSigns;
uniform vec3 uFrontSun, uFrontSunColour;
uniform float uFrontNight;
varying vec2 vFrontUv;
varying vec4 vFrontRef;
varying vec4 vFrontWall;
varying vec3 vFrontAt;
varying vec3 vFrontN;

vec4 frontTexel(float i) { int n = int(i + 0.5); return texelFetch(uFrontData, ivec2(n % ${TEXELS_WIDE}, n / ${TEXELS_WIDE}), 0); }
float fHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float fNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fHash(i), fHash(i + vec2(1, 0)), f.x), mix(fHash(i + vec2(0, 1)), fHash(i + vec2(1, 1)), f.x), f.y);
}
// How much of a pixel lies inside a span of half width h round 0; w: the pixel's width in metres.
float fSpan(float x, float h, float w) { return clamp((h - abs(x)) / w + 0.5, 0.0, 1.0); }
float fBox(vec2 p, vec2 h, vec2 w) { return fSpan(p.x, h.x, w.x) * fSpan(p.y, h.y, w.y); }
// A bar of width b at every step s; far away, where the bars are finer than a pixel, their share of the surface.
float fBars(float x, float s, float b, float w) { return mix(fSpan(mod(x + s * 0.5, s) - s * 0.5, b * 0.5, w), b / s, smoothstep(s * 0.35, s * 0.9, w)); }

// What a look ends on: a colour that the light falls on, a glow that it does not, and which way the surface faces (wall space: right, up, out).
vec3 fCol, fGlow, fFace;
float fRough;
vec3 fDay;      // the light of the sky in the open, and none at night

// The sky and the town as a pane mirrors them. r: world direction.
vec3 fMirror(vec3 r) {
  float turn = atan(r.x, r.z), town = 0.10 + 0.16 * fNoise(vec2(turn * 9.0, 3.0));
  vec3 low = mix(vec3(0.17, 0.165, 0.155), vec3(0.32, 0.31, 0.29), fNoise(vec2(turn * 26.0, r.y * 14.0)));
  vec3 sky = mix(vec3(0.62, 0.70, 0.78), vec3(0.20, 0.36, 0.66), smoothstep(0.0, 0.75, r.y));
  return mix(low, sky, smoothstep(town - 0.01, town + 0.015, r.y)) * fDay + vec3(0.016, 0.022, 0.04) * uFrontNight;
}

// Where a look that starts at p (right, up; the floor is y = 0) going d ends in a box of this width, height and depth. side: 0 back, 1 floor or ceiling, 2 a side.
vec3 fInto(vec2 p, vec3 d, vec3 room, out float side) {
  vec2 s = vec2(d.x >= 0.0 ? 1.0 : -1.0, d.y >= 0.0 ? 1.0 : 0.0);
  float tx = (s.x * room.x * 0.5 - p.x) / (abs(d.x) < 1e-4 ? 1e-4 * s.x : d.x);
  float ty = (s.y * room.y - p.y) / (abs(d.y) < 1e-4 ? (s.y > 0.5 ? 1e-4 : -1e-4) : d.y);
  float tz = room.z / d.z, t = min(tx, min(ty, tz));
  side = t == tz ? 0.0 : t == ty ? 1.0 : 2.0;
  return vec3(p, 0.0) + d * t;
}
// A furnished room behind a pane. Returns what is seen, lit by its window or its lamp.
vec3 fRoom(vec2 p, vec3 d, vec3 room, float seed, float lamp) {
  float side; vec3 h = fInto(p, d, room, side), col;
  float a = fract(seed * 7.13), b = fract(seed * 13.7), c = fract(seed * 29.3);
  vec3 paint = mix(vec3(0.60, 0.57, 0.50), mix(vec3(0.50, 0.56, 0.57), vec3(0.62, 0.57, 0.45), a), b);
  if (side < 0.5) {                                                // the back wall: a door or a cupboard, and a picture
    float piece = step(abs(h.x - (a - 0.5) * room.x * 0.6), 0.42 + 0.3 * b) * step(h.y, 1.1 + 0.95 * c);
    float frame = step(abs(h.x + (b - 0.5) * room.x * 0.5), 0.28) * step(abs(h.y - 1.65), 0.2) * (1.0 - piece);
    col = mix(mix(paint * 0.9, mix(vec3(0.16, 0.10, 0.06), vec3(0.30, 0.28, 0.26), c), piece), mix(vec3(0.25, 0.12, 0.10), vec3(0.12, 0.2, 0.3), a), frame);
  } else if (side < 1.5) col = d.y > 0.0 ? vec3(0.72, 0.71, 0.68) : mix(vec3(0.30, 0.20, 0.12), vec3(0.42, 0.40, 0.37), c);
  else col = paint * 0.78;
  float low = step(h.y, 0.75) * step(0.35, fHash(vec2(floor(h.x * 2.2), floor(h.z * 1.6) + seed * 91.0))) * step(0.5, h.z);
  col = mix(col, mix(vec3(0.20, 0.12, 0.10), vec3(0.24, 0.27, 0.32), b), low * step(0.02, h.y));
  vec3 warm = mix(vec3(1.0, 0.72, 0.42), vec3(0.86, 0.93, 1.0), step(0.7, c));
  return col * ((0.5 * exp(-h.z * 0.42) + 0.05) * fDay + warm * lamp * (0.55 + 0.45 * smoothstep(0.0, room.y, h.y)));
}
// A shop seen through its front. type: the place in SHOP_TYPES (food, cafe, bar, groceries, clothes, chemist, hotel, office, hairdresser, other).
vec3 fShop(vec2 p, vec3 d, vec3 room, float seed, float type) {
  float side; vec3 h = fInto(p, d, room, side), col;
  float a = fract(seed * 5.1), b = fract(seed * 11.9), glow = 1.0;
  bool food = type < 2.5, clothes = type == 4.0, desk = type > 5.5 && type < 8.5;
  vec3 wood = mix(vec3(0.30, 0.18, 0.10), vec3(0.50, 0.47, 0.42), a), paint = mix(mix(vec3(0.58, 0.55, 0.47), vec3(0.47, 0.55, 0.52), b), vec3(0.60, 0.58, 0.55), a);
  // tables, or a counter, stand in the room up to hip height
  float tc = (food ? 1.1 : 1.7) / d.z; vec3 hc = vec3(p, 0.0) + d * tc;
  bool stands = hc.y > 0.0 && hc.y < (food ? 0.76 : 0.98) && hc.z < h.z && (food ? abs(mod(hc.x + 0.8, 1.6) - 0.8) < 0.5 : abs(hc.x - (a - 0.5) * room.x * 0.5) < room.x * 0.24);
  if (stands) {
    h = hc; col = food ? (hc.y > 0.70 ? vec3(0.56, 0.52, 0.46) : mix(vec3(0.05), vec3(0.50, 0.12, 0.09), step(abs(mod(hc.x + 0.4, 0.8) - 0.4), 0.15) * step(hc.y, 0.46))) : mix(wood, vec3(0.62), step(0.9, hc.y));
  } else if (side > 0.5 && side < 1.5) {
    if (d.y < 0.0) col = mix(vec3(0.46, 0.43, 0.38), vec3(0.34, 0.31, 0.28), step(0.5, b)) * (0.8 + 0.2 * step(0.04, fract(h.x * 2.5)) * step(0.04, fract(h.z * 2.5)));
    else { col = vec3(0.6); glow = 1.0 + 6.0 * step(abs(abs(h.x) - room.x * 0.22), 0.06) * step(0.25, fract(h.z * 0.55)); }   // strip lights
  } else {
    vec2 w = side < 0.5 ? h.xy : h.zy;
    if (food || desk) {                                            // a painted wall, tiles below, a board or a mirror on it
      float tiles = step(w.y, food ? 1.35 : 0.0), board = step(abs(mod(w.x + 20.0, 1.9) - 0.95), 0.62) * step(abs(w.y - 1.95), 0.36);
      col = mix(paint, vec3(0.66, 0.67, 0.64) * (0.86 + 0.14 * step(0.06, fract(w.x * 5.0)) * step(0.06, fract(w.y * 5.0))), tiles);
      col = mix(col, food ? mix(vec3(0.38, 0.09, 0.06), vec3(0.62, 0.52, 0.28), step(0.55, fract(w.y * 7.0)) * step(0.25, fract(w.x * 3.0))) : vec3(0.55, 0.60, 0.62), board);
    } else if (clothes) {                                          // two rails of clothes
      float rail = mod(w.y, 1.15), n = floor(w.x / 0.07), k = fHash(vec2(n, floor(w.y / 1.15) + seed * 53.0)), on = step(0.95 - 0.35 - 0.3 * k, rail) * step(rail, 0.98);
      vec3 cloth = mix(vec3(0.16 + 0.5 * fHash(vec2(k, 2.1))), vec3(fHash(vec2(k, 1.3)), fHash(vec2(k, 7.7)), fHash(vec2(k, 3.1))) * 0.7, 0.45);
      col = mix(paint * 0.75, cloth * (0.7 + 0.3 * fract(w.x / 0.07)), on * step(w.y, 2.3));
    } else {                                                       // shelves with goods
      float shelf = 0.38, row = floor(w.y / shelf), wide = 0.10 + 0.10 * fHash(vec2(row, seed * 17.0)), item = floor(w.x / wide), k = fHash(vec2(floor(item / 3.0), row + seed * 53.0)), up = fract(w.y / shelf);
      vec3 goods = mix(vec3(0.20 + 0.45 * fHash(vec2(k, 4.4))), vec3(fHash(vec2(k, 1.3)), fHash(vec2(k, 7.7)), fHash(vec2(k, 3.1))) * 0.75, type == 5.0 ? 0.15 : 0.5);
      float tall = step(up, 0.42 + 0.45 * k) * step(0.06, fract(w.x / wide));
      col = mix(vec3(0.13, 0.125, 0.12), goods * (0.75 + 0.25 * fHash(vec2(item, row))), tall); col = mix(col, vec3(0.42), step(up, 0.07)); col = mix(paint, col, step(w.y, 2.15));
    }
  }
  vec3 lampColour = mix(vec3(1.0, 0.95, 0.86), vec3(1.0, 0.82, 0.58), food ? step(0.4, a) : step(0.75, a));
  return col * lampColour * glow * (0.20 + 0.16 * fDay + 0.62 * uFrontNight) * (0.55 + 0.45 * exp(-h.z * 0.3));
}

// What is behind a pane, with what it mirrors. at: on the pane.
void fPane(vec2 at, vec3 d, vec3 N, vec3 T, vec3 inside, float clean) {
  float mirror = 0.055 + 0.945 * pow(1.0 - clamp(d.z, 0.0, 1.0), 5.0);
  vec2 cell = floor(at * 1.3) + 3.0;                               // panes never hang quite straight, so each mirrors another bit of sky
  vec3 r = normalize(T * (d.x + (fHash(cell) - 0.5) * 0.03) + vec3(0.0, d.y + (fHash(cell + 6.0) - 0.5) * 0.03, 0.0) + N * d.z);
  fCol = vec3(0.012); fRough = 0.08; fFace = vec3(0.0, 0.0, 1.0);
  fGlow = inside * (1.0 - mirror) * vec3(0.86, 0.93, 0.90) * clean + fMirror(r) * min(1.0, mirror * 1.7);
}
// In an opening of half size h whose ground lies deep metres behind the wall: does the look reach the ground (true, at: where), or end on a side?
bool fDeep(vec2 q, vec2 h, vec3 d, float deep, out vec2 at, out float along) {
  at = q + d.xy * (deep / d.z); along = 1.0;
  if (abs(at.x) <= h.x && abs(at.y) <= h.y) return true;
  float tx = abs(d.x) < 1e-5 ? 1e6 : (sign(d.x) * h.x - q.x) / d.x, ty = abs(d.y) < 1e-5 ? 1e6 : (sign(d.y) * h.y - q.y) / d.y, t = min(tx, ty);
  fFace = tx < ty ? vec3(-sign(d.x), 0.0, 0.0) : vec3(0.0, -sign(d.y), 0.0);
  at = q + d.xy * t; along = clamp(t * d.z / deep, 0.0, 1.0);
  return false;
}
// Does the sun reach a point that lies deep metres inside an opening? s: the way to the sun in wall space.
float fSunlit(vec2 at, vec2 h, vec3 s, float deep) {
  if (s.z < 0.03) return 0.0;
  vec2 q = abs(at + s.xy * (deep / s.z)) - h;
  return 1.0 - smoothstep(-0.03, 0.03, max(q.x, q.y));
}
// Cloth or blinds just behind a pane: how much of the pane is covered, and its colour.
float fCurtain(vec2 at, vec2 h, float seed, out vec3 cloth) {
  float kind = fract(seed * 17.3), tone = fract(seed * 41.7);
  cloth = mix(mix(vec3(0.66, 0.62, 0.54), vec3(0.55, 0.60, 0.62), tone), mix(vec3(0.46, 0.26, 0.22), vec3(0.26, 0.34, 0.43), fract(tone * 9.0)), step(0.76, tone));
  cloth *= 0.72 + 0.28 * sin(at.x * 46.0 + seed * 40.0) * sin(at.x * 17.0);
  if (kind < 0.30) return 0.0;
  if (kind < 0.62) return step(h.x * (0.42 + 0.4 * fract(seed * 77.0)), abs(at.x));          // drawn to the sides
  if (kind < 0.78) { cloth = mix(vec3(0.60, 0.58, 0.53), vec3(0.3), fBars(at.y, 0.056, 0.016, 0.004)); return step(h.y * (1.0 - 1.7 * fract(seed * 31.0)), at.y); }   // blinds, let down part of the way
  return 1.0;                                                       // closed
}
// A door with panels; at: from its middle, h: its half size. open: how much light is behind the pane over it.
void fDoor(vec2 at, vec2 h, vec3 d, vec3 N, vec3 T, vec3 wood, vec3 trim, float sun, float w) {
  float head = step(h.y - 0.42, at.y), yy = at.y + h.y;
  float bar = max(1.0 - fBox(at, h - 0.05, vec2(w)), max(fSpan(at.x, 0.012, w), fSpan(at.y - h.y + 0.42, 0.025, w)));
  float panel = fBox(vec2(abs(at.x) - h.x * 0.5, mod(yy, 0.78) - 0.39), vec2(h.x * 0.32, 0.29), vec2(w));
  fCol = wood * (1.0 - 0.28 * panel) * sun; fRough = 0.5;
  if (head > 0.5) fPane(at, d, N, T, vec3(0.05) * fDay + vec3(1.0, 0.75, 0.45) * uFrontNight * 0.5, 0.8);
  fCol = mix(fCol, trim * 0.85 * sun, bar); fGlow *= 1.0 - bar;
}
// The colour of an awning's cloth from a number 0..1. Above AWNING_PLAIN it has the stripes of the ready-made awnings (frontrig.mjs), four kinds in turn.
vec3 fCloth(float tone, float x) {
  if (tone < ${AWNING_PLAIN}) {
    float k = tone / ${AWNING_PLAIN};
    return k < 0.3 ? vec3(0.07, 0.17, 0.12) : k < 0.55 ? vec3(0.07, 0.12, 0.22) : k < 0.8 ? vec3(0.40, 0.36, 0.27) : vec3(0.26, 0.06, 0.05);
  }
  float k = floor((tone - ${AWNING_PLAIN}) / (1.0 - ${AWNING_PLAIN}) * 3.999);
  vec3 c = k < 0.5 ? vec3(0.094, 0.235, 0.565) : k < 1.5 ? vec3(0.565, 0.047, 0.047) : k < 2.5 ? vec3(0.047, 0.33, 0.14) : vec3(0.68, 0.33, 0.05);
  return mix(vec3(0.72), c, step(0.5, fract(x / 0.58)));
}
`;

// The part that runs for each point of a building: reads the table, decides what is painted there.
const FRAGMENT_MAIN = /* glsl */`
vec3 frontGlow = vec3(0.0), frontFace = vec3(0.0, 0.0, 1.0);
{
  float part = floor(vFrontRef.w + 0.5), me = vFrontRef.x;
  vec3 N = normalize(vFrontN), T = normalize(vec3(N.z, 0.0, -N.x) + vec3(1e-6, 0.0, 0.0));
  float u = vFrontUv.x, v = vFrontUv.y;
  vec2 px = max(vec2(length(vec2(dFdx(u), dFdy(u))), length(vec2(dFdx(v), dFdy(v)))), vec2(1e-4));
  float blur = max(px.x, px.y);
  vec4 B2 = frontTexel(me + 2.0), B3 = frontTexel(me + 3.0), B4 = frontTexel(me + 4.0), B5 = frontTexel(me + 5.0);
  float seed = B2.z;
  vec3 grain = diffuseColor.rgb;
  float stain = fNoise(vec2(u, v) * 0.55 + seed * 60.0), fine = blur < 0.25 ? fNoise(vec2(u, v) * 7.0 + seed * 20.0) : 0.5;
  fDay = (1.0 - uFrontNight) * (0.35 + 0.65 * uFrontSunColour);
  fFace = vec3(0.0, 0.0, 1.0); fGlow = vec3(0.0); fRough = 0.85; fCol = vec3(0.5);

  if (part == 1.0) {                                                // a flat roof: screed gone grey, darker where the water stands
    fCol = B4.rgb * (0.80 + 0.26 * stain + 0.08 * fine) * mix(1.0, 0.78, smoothstep(0.58, 0.72, fNoise(vec2(u, v) * 0.16 + seed * 30.0)));
    fCol *= 1.0 - 0.2 * max(fBars(u, 4.0, 0.03, px.x), fBars(v, 4.0, 0.03, px.y));
  } else if (part == 2.0) {                                         // tiles: rows that overlap, each tile a little different
    float row = floor(v / 0.34), slip = 0.5 * mod(row, 2.0), k = fHash(vec2(floor(u / 0.24 + slip), row + seed * 77.0)), near = 1.0 - smoothstep(0.1, 0.34, blur);
    fCol = B4.rgb * mix(1.0, 0.76 + 0.42 * k, near) * (0.80 + 0.36 * stain);
    fCol *= 1.0 - near * 0.45 * (1.0 - smoothstep(0.0, 0.16, fract(v / 0.34)));
    fCol *= 1.0 - near * 0.2 * (1.0 - smoothstep(0.0, 0.1, abs(fract(u / 0.24 + slip) - 0.5) * 2.0));
    fCol = mix(fCol, vec3(0.13, 0.125, 0.10), 0.5 * smoothstep(0.5, 0.85, stain * 0.7 + fine * 0.3));
    fRough = 0.9;
  } else if (part == 3.0 || part == 4.0) {
    fCol = (part == 4.0 ? vec3(0.20, 0.145, 0.13) : B3.rgb) * (0.84 + 0.22 * stain) * (1.0 - 0.22 * smoothstep(0.6, 0.8, fNoise(vec2(u * 3.0, v * 0.6) + seed * 9.0)));
    if (part == 4.0 && mod(B2.w, 2.0) >= 1.0) { fCol = B4.rgb * 0.5; fGlow = B4.rgb * fDay * 0.28 * (1.0 - 0.55 * max(fBars(u, 1.2, 0.07, px.x), fBars(v, 3.6, 0.14, px.y))); }   // daylight comes through the roof over a street
  } else if (part >= 5.0) {
    float tone = vFrontRef.y, index = floor(B4.w + 0.5), flat_ = step(0.5, abs(N.y));
    vec2 size = vFrontWall.xy;
    if ((part < 7.0 || tone >= ${AWNING_PLAIN}) && vFrontRef.z < texelFetch(uFrontNear, ivec2(int(index) % 256, int(index) / 256), 0).r * 255.0 - 0.5) discard;   // the real part stands here
    if (part == 5.0) {                                              // a balcony: a plastered front with a rail, its floor lies deeper than its edge
      float rim = flat_ > 0.5 && N.y > 0.0 ? fBox(vec2(u - size.x * 0.5, v - vFrontWall.z * 0.5), vec2(size.x * 0.5 - 0.09, vFrontWall.z * 0.5 - 0.09), px) : 0.0;
      fCol = mix(B5.rgb, B3.rgb, 0.35) * grain * (0.90 + 0.14 * stain);
      fCol *= 1.0 - 0.25 * (1.0 - flat_) * (fSpan(v - size.y + 0.1, 0.012, px.y) + fSpan(v - 0.12, 0.012, px.y));
      fCol *= 1.0 - 0.28 * (1.0 - flat_) * smoothstep(0.45, 0.85, fNoise(vec2(u * 6.0, v * 0.5) + tone * 90.0));
      fCol = mix(fCol, vec3(0.10, 0.095, 0.09) * (0.8 + 0.6 * tone), rim);
      if (flat_ < 0.5 && frontTexel(me + 6.0).w > 0.5 && v > 0.2) {   // rails: what shows between them is in the shade
        float rail = max(fBars(u, 0.11, 0.022, px.x), fSpan(v - size.y + 0.03, 0.03, px.y));
        fCol = mix(B5.rgb * 0.34, vec3(0.42, 0.43, 0.42), rail);
      }
    } else if (part == 6.0) {                                       // the outdoor part of an air conditioner
      vec2 c = vec2(u - size.x * 0.40, v - size.y * 0.5); float r = length(c);
      fCol = vec3(0.60, 0.60, 0.57) * (0.82 + 0.2 * tone);
      fCol = mix(fCol, vec3(0.06), (1.0 - flat_) * (1.0 - smoothstep(0.205 - blur, 0.205 + blur, r)) * step(0.5, u / max(size.x, 0.01) + 0.5) * (0.55 + 0.45 * fBars(r, 0.035, 0.018, blur)));
      fCol = mix(fCol, vec3(0.30, 0.18, 0.10), 0.3 * smoothstep(0.62, 0.8, fNoise(vec2(u, v) * 9.0 + tone * 50.0)));
    } else {
      fCol = fCloth(tone, u) * (0.84 + 0.2 * stain) * (N.y < -0.3 ? 0.4 : 1.0); fRough = 0.95;
      if (v < 0.0) fCol *= 0.9 - 0.25 * step(0.5, fract(u / 0.34));
    }
  } else {
    // ---- a wall ----
    vec4 B0 = frontTexel(me), B1 = frontTexel(me + 1.0), B6 = frontTexel(me + 6.0);
    float ground = B0.x, storey = B0.y, floors = B0.z, high = B0.w, style = B1.x, unit = B3.w;
    bool asia = B2.w >= 2.0, walk = vFrontRef.z > ${WALK - 1}.5;
    float count = mod(floor(vFrontRef.z + 0.5), ${WALK}.0), bay = vFrontWall.x, margin = vFrontWall.y, len = vFrontWall.z, soil = vFrontWall.w;
    vec3 V = isOrthographic ? -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : normalize(vFrontAt - cameraPosition);
    vec3 d = normalize(vec3(dot(V, T), V.y, max(-dot(V, N), 0.02))), s = vec3(dot(uFrontSun, T), uFrontSun.y, dot(uFrontSun, N));
    vec3 paint = B5.rgb, trim = B3.rgb, wood = B6.rgb;
    float i = 0.0; vec4 C0 = vec4(0.0), C1 = vec4(paint, 0.0);
    if (count > 0.5) { i = clamp(floor((u - margin) / bay), 0.0, count - 1.0); C0 = frontTexel(vFrontRef.y + i * 2.0); C1 = frontTexel(vFrontRef.y + i * 2.0 + 1.0); paint = C1.rgb; }
    float code = floor(C0.x + 0.5), win = floor(code / 16.0), balcony = mod(floor(code / 8.0), 2.0), foot = mod(code, 8.0), sign = C0.y, cell = C0.z, blind = C0.w, type = C1.w;
    // the share of the wall that belongs to this bay's owner
    float first = floor(i / unit) * unit, own = min(unit, count - first), share = own * bay, inShare = count > 0.5 ? u - margin - (first + own * 0.5) * bay : 0.0, edge = share * 0.5 - abs(inShare);
    float owner = fHash(vec2(first * 7.3 + 1.0, seed * 91.0 + vFrontRef.y * 0.013));   // the same for everything that one owner has done to the front
    FRONT_BASE
    // the painted wall: a little uneven, washed by rain from the top, splashed at the foot
    vec3 wall = paint * (0.90 + 0.13 * stain + 0.05 * (fine - 0.5)) * grain;
    wall *= 1.0 - 0.16 * smoothstep(2.6, 0.0, high - v) * smoothstep(0.45, 0.8, fNoise(vec2(u * 2.3, v * 0.18) + seed * 40.0));
    wall = mix(wall, wall * vec3(0.66, 0.60, 0.52), 0.45 * smoothstep(0.42, 0.0, v - soil + (fine - 0.5) * 0.3));
    fCol = wall;

    float j = v < ground ? 0.0 : 1.0 + floor((v - ground) / storey), y = v < ground ? v : mod(v - ground, storey);
    float x = count > 0.5 ? u - margin - (i + 0.5) * bay : 0.0;
    bool grid = count > 0.5 && u > margin && u < len - margin && v > 0.0;
    vec2 half_ = B1.yz * 0.5; float sill = B1.w, deep = B2.x;
    bool upper = j > 0.5 && j < floors + 0.5 && j > blind - 0.5;
    bool rows = (style == 0.0 || style == 7.0) && count > 0.5;      // shop rows: each owner's share is marked off

    // ---- lines across the wall ----
    if (floors > 0.5 && v > ground - 0.6 && v < ground + floors * storey + 0.3 && style != 3.0) {
      float at = v < ground + 0.3 ? v - ground : mod(v - ground + 0.3, storey) - 0.3, thick = style == 1.0 ? 0.16 : 0.2;   // metres above the nearest floor line
      float band = smoothstep(-px.y, px.y, at + thick) * (1.0 - smoothstep(-px.y, px.y, at - 0.02));
      fCol = mix(fCol, style == 1.0 ? wall * 0.92 : trim * grain * (0.86 + 0.16 * stain), band * (rows ? 0.55 : 0.8));
      fCol *= 1.0 - 0.28 * smoothstep(-thick - 0.3, -thick, at) * (1.0 - smoothstep(-thick, -thick + 2.0 * px.y, at));   // its shade
    }
    if (rows && count > 1.5 && v > 0.0) {
      fCol = mix(fCol, wall * 1.05, 1.0 - smoothstep(0.15 - px.x, 0.15 + px.x, edge));
      fCol *= 1.0 - 0.2 * smoothstep(0.13, 0.16, edge) * (1.0 - smoothstep(0.16, 0.24, edge));
    }

    // ---- windows of the upper floors ----
    if (grid && upper) {
      float cellSeed = fHash(vec2(i * 3.7 + cell * 97.0, j * 11.3 + seed * 131.0)), lamp = uFrontNight * step(0.48, fract(cellSeed * 3.77)) * (0.45 + 0.55 * fract(cellSeed * 9.1));
      vec2 h = half_; float bottom = sill, mid = 0.0;
      if (balcony > 0.5) { h = vec2(min(1.15, bay * 0.38), min(1.16, storey * 0.5 - 0.22)); bottom = 0.06; }
      bottom = min(bottom, storey - h.y * 2.0 - 0.25);
      if (style == 0.0 && win == 2.0) { h.x = min(0.5, bay * 0.18); mid = (x < 0.0 ? -0.25 : 0.25) * bay; }     // two narrow windows in place of a wide one
      vec2 q = vec2(x - mid, y - bottom - h.y);
      float below = bottom - y;
      if (balcony < 0.5 && style != 3.0) {                          // the sill, its shade and its streaks
        fCol = mix(fCol, trim * grain * 0.95, fBox(vec2(q.x, 0.05 - below), vec2(h.x + 0.1, 0.05), px) * (style == 1.0 ? 0.5 : 0.9));
        fCol *= 1.0 - 0.3 * fSpan(q.x, h.x + 0.1, px.x) * smoothstep(0.24, 0.1, below) * step(0.1, below);
        fCol *= 1.0 - (asia ? 0.26 : 0.16) * smoothstep(0.52, 0.85, fNoise(vec2(u * 9.0, v * 0.35 + cellSeed * 50.0))) * fSpan(q.x, h.x, px.x) * smoothstep(1.2, 0.1, below) * step(0.1, below);
      }
      if (style == 7.0) fCol = mix(fCol, trim * grain, fBox(vec2(q.x, y - bottom - 2.0 * h.y - 0.1), vec2(h.x + 0.1, 0.1), px));   // a stone over the window
      float inside = fBox(q, h, px);
      if (inside > 0.0) {
        vec3 keep = fCol; float keepRough = fRough;
        vec3 metal = style == 0.0 || style == 7.0 || style == 4.0 || style == 6.0 ? wood : mix(vec3(0.62, 0.63, 0.63), vec3(0.16, 0.15, 0.14), step(0.62, fract(seed * 5.7)));
        #ifdef FRONT_PLAIN
          float bar = max(1.0 - fBox(q, h - 0.06, px), fBars(q.x, h.x, 0.05, px.x) * step(0.3, h.x));
          fGlow = mix(fMirror(reflect(V, N)) * 0.40 + vec3(0.02, 0.03, 0.035), vec3(1.0, 0.74, 0.42) * 0.9, lamp) * (1.0 - bar);
          fCol = mix(vec3(0.02), metal, bar); fRough = 0.35;
          if (style == 0.0 && win < 1.5 && q.y < h.y * 0.42) { fCol = wood * 0.8; fGlow = vec3(0.0); }
        #else
        vec2 at; float along, far = smoothstep(0.10, 0.30, blur), w = blur * 1.2;
        if (!fDeep(q, h, d, deep, at, along)) { fCol = mix(paint, trim, style == 0.0 ? 0.0 : 0.4) * 0.86 * (1.0 - 0.35 * along) * mix(0.62, 1.0, fSunlit(at, h, s, deep * along)); }
        else {
          float sun = mix(0.55, 1.0, fSunlit(at, h, s, deep)), bars = 1.0 - fBox(at, h - 0.055, vec2(w)), slat = 0.0;
          if (balcony > 0.5) bars = max(bars, max(fSpan(at.x, 0.035, w), fSpan(at.y - h.y + 0.42, 0.025, w)));
          else if (style == 0.0 && win < 1.5) {                     // wooden shutters with slats; win 0: one leaf stands open
            float leaf = h.x * 2.0 / 3.0, n = floor((at.x + h.x) / leaf);
            bars = max(bars, max(1.0 - fSpan(mod(at.x + h.x, leaf) - leaf * 0.5, leaf * 0.5 - 0.045, w), fSpan(at.y - h.y * 0.42, 0.04, w)));
            slat = at.y < h.y * 0.42 && !(win < 0.5 && n == floor(cellSeed * 3.0)) ? 1.0 : 0.0;
          } else if (style == 0.0) bars = max(bars, max(fSpan(at.x, 0.03, w), fBars(at.y, h.y * 0.5, 0.03, w)));
          else if (style == 7.0) bars = max(bars, max(fSpan(at.x, 0.016, w), fSpan(at.y, 0.035, w)));
          else if (style == 6.0) bars = max(bars, max(fBars(at.x, h.x, 0.03, w), fBars(at.y, h.y * 0.5, 0.03, w)));
          else if (style == 5.0) bars = max(bars, fBars(at.x, h.x * 0.4, 0.05, w));
          else if (style == 3.0) bars = max(bars, max(fBars(at.x + h.x, h.x * 2.0 / 3.0, 0.05, w), fSpan(at.y - h.y * 0.45, 0.03, w)));
          else bars = max(bars, fSpan(at.x, 0.035, w));
          if (slat > 0.5) {
            fCol = wood * mix(0.5 + 0.5 * smoothstep(0.1, 0.8, fract(at.y / 0.065)), 0.78, smoothstep(0.02, 0.06, blur)) * sun; fRough = 0.7;
          } else {
            vec3 cloth; float c = fCurtain(at, h, cellSeed, cloth);
            vec3 look = far < 1.0 ? fRoom(vec2(at.x + mid, at.y + bottom + h.y), d, vec3(bay, storey, 3.8), cellSeed, lamp) : vec3(0.05) * fDay + vec3(1.0, 0.72, 0.42) * lamp * 0.42;
            look = mix(look, cloth * ((0.30 + 0.28 * sun) * fDay + vec3(1.0, 0.72, 0.42) * lamp * 0.55), c);
            fPane(at, d, N, T, look, style == 3.0 ? 0.6 : 0.85);
          }
          fCol = mix(fCol, metal * sun, bars); fGlow *= 1.0 - bars; fRough = mix(fRough, 0.5, bars);
        }
        #endif
        fCol = mix(keep, fCol, inside); fRough = mix(keepRough, fRough, inside); fGlow *= inside; if (inside < 0.5) fFace = vec3(0.0, 0.0, 1.0);
      }
    }

    // ---- the ground floor ----
    if (grid && j < 0.5 && foot != 5.0) {
      float cellSeed = fHash(vec2(i * 5.1 + cell * 71.0, seed * 77.0));
      bool shop = foot >= 1.0 && foot <= 3.0;
      float top = shop || walk ? max(ground - 1.0, ground * 0.7) : foot == 7.0 ? ground - 0.55 : foot == 6.0 ? ground - 0.35 : foot == 4.0 ? min(2.5, ground - 0.3) : min(sill + half_.y * 2.0, ground - 0.3);
      float from = foot == 0.0 && !walk ? top - min(half_.y * 2.0, top - 0.3) : 0.0;
      // along a covered walk the opening runs over the owner's whole share, and the house itself begins behind it
      vec2 h = vec2(walk ? share * 0.5 - 0.2 : shop ? bay * 0.5 - 0.14 : foot == 7.0 ? bay * 0.5 - 0.04 : foot == 6.0 ? bay * 0.5 - 0.22 : foot == 4.0 ? min(0.95, bay * 0.36) : half_.x, (top - from) * 0.5);
      float cx = walk ? inShare : x, away = walk ? 1.9 : foot == 6.0 ? 5.5 : foot == 4.0 ? 0.3 : foot == 7.0 ? 0.25 : foot == 0.0 ? deep : 0.35;
      vec2 q = vec2(cx, v - from - h.y);
      float inside = fBox(q, h, px);
      if (inside > 0.0) {
        vec3 keep = fCol; float keepRough = fRough;
        #ifdef FRONT_PLAIN
          if (foot == 2.0) fCol = vec3(0.40, 0.41, 0.41) * (1.0 - 0.18 * fBars(v, 0.11, 0.04, px.y));
          else if (foot == 4.0) fCol = wood * 0.8;
          else if (foot == 6.0) fCol = vec3(0.13, 0.13, 0.12);
          else {
            float bar = max(1.0 - fBox(q, h - 0.07, px), fBars(q.x + h.x, h.x, 0.06, px.x)); fCol = mix(vec3(0.03), vec3(0.45), bar);
            // shelves in the half dark, with the street mirrored over them
            vec3 goods = vec3(0.20, 0.185, 0.165) * (0.45 + 0.55 * step(0.16, fract(v * 2.4))) * (0.72 + 0.28 * fHash(floor(vec2(q.x * 6.0, v * 2.4)) + owner * 9.0));
            fGlow = (shop ? goods * (0.55 * fDay + 1.7 * uFrontNight) + fMirror(reflect(V, N)) * 0.10 : fMirror(reflect(V, N)) * 0.4) * (1.0 - bar);
          }
          float dusk = walk ? 0.45 : 1.0 - 0.4 * smoothstep(h.y - 0.7, h.y, q.y); fCol *= dusk; fGlow *= mix(dusk, 1.0, 0.6);
        #else
        vec2 at; float along, w = blur * 1.3;
        if (!fDeep(q, h, d, away, at, along)) {
          if (fFace.y > 0.5) {                                      // the floor: tiles along a walk, screed elsewhere
            vec2 tile = vec2(at.x, along * away) / (walk ? 0.3 : 0.6); float n = fHash(floor(tile) + seed * 31.0);
            fCol = (walk ? mix(vec3(0.33, 0.21, 0.16), vec3(0.37, 0.36, 0.34), step(0.45, fract(seed * 9.0 + first * 0.37))) * (0.86 + 0.2 * n) : vec3(0.33, 0.32, 0.30)) * (1.0 - 0.25 * max(fBars(tile.x, 1.0, 0.05, w * 3.0), fBars(tile.y, 1.0, 0.05, w * 3.0)));
          } else if (fFace.y < -0.5) { fCol = vec3(0.56, 0.55, 0.51); fGlow = vec3(0.9, 0.92, 1.0) * uFrontNight * 0.35 + fCol * 0.05 * fDay; }   // the ceiling, lit from the street below
          else fCol = paint * 0.85;
          fCol *= mix(walk ? 0.5 - 0.2 * along : 0.62, 1.0, fSunlit(at, h, s, away * along));
        } else {
          float sun = mix(walk ? 0.34 : 0.5, 1.0, fSunlit(at, h, s, away)), yy = at.y + h.y, lx = at.x, hw = h.x, n = 0.0;
          if (walk) { n = clamp(floor((at.x + share * 0.5) / bay), 0.0, own - 1.0); lx = at.x + share * 0.5 - (n + 0.5) * bay; hw = bay * 0.5 - 0.05; foot = mod(frontTexel(vFrontRef.y + (first + n) * 2.0).x, 8.0); foot = floor(foot + 0.5); shop = foot >= 1.0 && foot <= 3.0; }
          bool drawn = true;
          vec2 o = at;                                              // from the middle of the door or window, and its half size
          vec2 oh = h;
          if (walk && foot == 4.0) { oh = vec2(0.72, min(1.25, h.y)); o = vec2(lx, yy - oh.y); drawn = fBox(o, oh, vec2(w)) > 0.5; }
          else if (walk && foot == 0.0) { oh = vec2(min(half_.x, 0.85), min(half_.y, 0.75)); o = vec2(lx, yy - min(sill, 0.9) - oh.y); drawn = fBox(o, oh, vec2(w)) > 0.5; }
          else if (walk && foot == 5.0) drawn = false;
          if (!drawn) { fCol = paint * 0.95 * sun; fCol = mix(fCol, mix(wood, trim, 0.4) * sun * 0.9, step(yy, 0.9) * 0.6); }   // the wall behind the walk, its lower part painted darker
          else if (foot == 2.0) {                                   // a roller shutter
            fCol = mix(vec3(0.44, 0.46, 0.46), vec3(0.30, 0.36, 0.40), step(0.66, owner)) * mix(0.62 + 0.42 * fract(yy / 0.085), 0.83, smoothstep(0.03, 0.08, blur)) * sun;
            fCol = mix(fCol, vec3(0.26, 0.15, 0.09), 0.3 * smoothstep(0.62, 0.8, fNoise(vec2(at.x * 2.0, yy * 0.8) + cell * 30.0))); fRough = 0.55;
          } else if (foot == 4.0) fDoor(o, oh, d, N, T, wood, trim, sun, w);
          else if (foot == 6.0) { fCol = vec3(0.12) * (0.8 + 0.3 * fine); fGlow = vec3(0.8, 0.9, 1.0) * uFrontNight * 0.12; }
          else if (foot == 0.0) {
            vec3 cloth; float c = fCurtain(o, oh, cellSeed + n * 0.31, cloth);
            fPane(o, d, N, T, mix(fRoom(vec2(lx, yy), d, vec3(bay * 1.5, ground, 5.0), cellSeed, uFrontNight * 0.8), cloth * 0.4 * (fDay + 0.9 * uFrontNight), c), 0.8);
            float bar = max(1.0 - fBox(o, oh - 0.05, vec2(w)), fSpan(o.x, 0.03, w)); if (asia) bar = max(bar, 0.8 * fBars(o.x, 0.13, 0.014, w));
            fCol = mix(fCol, mix(wood, vec3(0.5), 0.3) * sun, bar); fGlow *= 1.0 - bar;
          } else {
            bool stall = foot == 3.0; float room = max(top, 2.6);
            vec3 look = shop ? fShop(vec2(lx, yy), d, vec3(bay, room, 5.0), fract(cell + n * 0.37), type) : fRoom(vec2(lx, yy), d, vec3(bay * 1.5, ground, 6.0), cellSeed, uFrontNight * 0.8);
            if (stall) {                                            // open to the street, its goods piled up at the front
              fCol = vec3(0.02); fGlow = look; fRough = 0.9;
              float crate = step(yy, 0.62 + 0.16 * fHash(vec2(floor(lx / 0.6), cell * 40.0))) * step(0.22, fHash(vec2(floor(lx / 0.6) + 7.0, cell * 23.0)));
              if (crate > 0.5) { vec2 g = vec2(lx / 0.6, yy / 0.3); float kk = fHash(floor(g) + cell * 70.0), top_ = step(0.6, fract(g.y));
                vec3 fruit = mix(mix(vec3(0.46, 0.20, 0.07), vec3(0.24, 0.32, 0.08), step(0.4, kk)), vec3(0.46, 0.38, 0.14), step(0.75, kk)) * (0.6 + 0.5 * fNoise(vec2(lx, yy) * 24.0));
                fCol = mix(mix(vec3(0.34, 0.25, 0.15), vec3(0.22, 0.30, 0.34), step(0.5, fract(kk * 7.0))) * (0.75 + 0.25 * step(0.08, fract(g.x))), fruit, top_) * sun; fGlow = fCol * 0.12 * (fDay + uFrontNight); }
            } else {
              fPane(at, d, N, T, look, 0.92);
              float bar = max(1.0 - fBox(vec2(lx, yy - top * 0.5), vec2(hw, top * 0.5) - 0.05, vec2(w)), max(fSpan(yy - 2.25, 0.035, w), shop ? fSpan(abs(lx) - hw * 0.34, 0.03, w) * step(yy, 2.25) : fSpan(lx, 0.03, w)));
              fCol = mix(fCol, mix(vec3(0.55, 0.56, 0.56), vec3(0.14), step(0.55, owner)) * sun, bar); fGlow *= 1.0 - bar; fRough = mix(fRough, 0.45, bar);
            }
          }
        }
        #endif
        fCol = mix(keep, fCol, inside); fRough = mix(keepRough, fRough, inside); fGlow *= inside; if (inside < 0.5) fFace = vec3(0.0, 0.0, 1.0);
      }
      // the board over the shop
      if (sign > -0.5) {
        float tall = min(0.78, ground - top - 0.12), mid = top + 0.06 + tall * 0.5, wide = (rows ? share * 0.5 - 0.22 : bay * 0.5 - 0.1), sx = rows ? inShare : x, long_ = max(1.0, wide * 0.5 / tall);
        float board = fBox(vec2(sx, v - mid), vec2(wide, tall * 0.5), px);
        if (board > 0.0) {                                          // letters keep their shape on a long board: its plain ends grow
          vec2 a = clamp(vec2(sx / (2.0 * wide) * long_ + 0.5, (v - mid) / tall + 0.5), 0.012, 0.988);
          vec2 tile = vec2(${SIGN_COLUMNS}.0, ${SIGN_ROWS}.0), at = (vec2(mod(sign, tile.x), tile.y - 1.0 - floor(sign / tile.x)) + a) / tile, k = vec2(long_ / (2.0 * wide), 1.0 / tall) / tile;
          vec3 words = textureGrad(uFrontSigns, at, vec2(dFdx(u), dFdx(v)) * k, vec2(dFdy(u), dFdy(v)) * k).rgb;
          fCol = mix(fCol, words * (0.86 + 0.14 * stain), board); fGlow = mix(fGlow, words * uFrontNight * 0.9 * step(0.25, owner), board); fRough = mix(fRough, 0.42, board); if (board > 0.5) fFace = vec3(0.0, 0.0, 1.0);
        }
        fCol *= 1.0 - 0.35 * fSpan(sx, wide, px.x) * smoothstep(-0.18, 0.0, v - (mid - tall * 0.5)) * step(v, mid - tall * 0.5) * (1.0 - inside);
      }
    }
    // The picture of the shadows is only sure where the sun falls well on the wall itself: with the sun nearly along the wall, or behind it, the sides
    // of an opening are lit like the wall, or they would sparkle with that picture's mistakes.
    fFace = mix(vec3(0.0, 0.0, 1.0), fFace, smoothstep(0.22, 0.5, s.z));
  }
  if (N.y < -0.5) fCol *= vec3(0.92, 0.74, 0.84);                   // what faces the ground is lit from a lawn: in a town that green would be wrong
  diffuseColor.rgb = fCol; frontGlow = fGlow; frontFace = fFace;
}
`;
// the chosen surface's roughness, direction and glow go in where the standard material works them out
const ROUGH = 'roughnessFactor = fRough; metalnessFactor = 0.0;';
const TURN = /* glsl */`
if (frontFace.z < 0.999) {
  vec3 wN = normalize(vFrontN), wT = normalize(vec3(wN.z, 0.0, -wN.x) + vec3(1e-6, 0.0, 0.0));
  normal = normalize((viewMatrix * vec4(wT * frontFace.x + vec3(0.0, frontFace.y, 0.0) + wN * frontFace.z, 0.0)).xyz);
}
`;

export function paintFronts(THREE, material, shared, { plain = false, own = false } = {}) {
  const before = material.onBeforeCompile, key = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey() : 'std';
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, shared.uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    // with a free material the wall keeps its pictures: the bay's paint is left out
    const main = FRAGMENT_MAIN.replace('FRONT_BASE', own ? 'paint = vec3(1.0);' : '');
    shader.fragmentShader = (plain ? '#define FRONT_PLAIN\n' : '') + shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT}`)
      .replace('#include <alphatest_fragment>', `${main}\n#include <alphatest_fragment>`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${ROUGH}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${TURN}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += frontGlow;');
  };
  material.customProgramCacheKey = () => `fronts${plain ? '-plain' : ''}${own ? '-own' : ''}|${key}`;
  Object.defineProperty(material.userData, 'fronts', { value: shared });   // for Photo picture; not listed, so that nothing copies it
  return material;
}
