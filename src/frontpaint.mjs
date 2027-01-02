// Paints the fronts of the map's buildings (src/fronts.mjs) on their walls: windows with a depth you can look into, balconies, doors, shops with their
// signs, ledges, roof tiles, dirt. It is an addition to a standard material: no pictures are loaded, and one material serves every building, so a whole
// town costs about as much as its plain blocks did. What each wall and bay holds is read from one small table (packFronts).
// THREE is handed in, as in worlddraw.mjs; nothing here touches the page, a clock or the network.
//   frontShared(THREE, { region }) -> what the materials of one town share: { uniforms, fill(list, { asia }) -> rows, setNear(places), sky(dark, env), dispose }
//     fill writes the table and gives back Map(front id -> { building, bays: [] }): where each front's rows start. A front keeps its rows as long as
//     they are long enough, so a change to one building leaves the meshes of the others alone.
//   paintFronts(THREE, material, shared, { plain, own })   adds the painting; own: the wall keeps the material's own colour (a free material's pictures)
import { STYLES, GROUND } from './fronts.mjs';
import { SIGNS, signWords, SIGN_COLUMNS, SIGN_ROWS } from './frontsigns.mjs';

export const TEXELS_WIDE = 1024;
export const PER_BUILDING = 6, PER_BAY = 2;     // texels (four numbers each)
const light = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const lightOf = (hex) => [1, 3, 5].map((i) => light(parseInt(hex.slice(i, i + 2), 16) / 255));
const ARCADE_DEEP = 1.9;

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
    put(building + 2, [f.win.reveal, f.parapet, (f.seed % 9973) / 9973, (f.arcade ? 1 : 0) + (f.roofed ? 2 : 0) + (f.lifted ? 4 : 0) + (asia ? 8 : 0)]);
    put(building + 3, [...lightOf(f.trim), f.unit]);
    put(building + 4, [...lightOf(f.roof), i]);
    put(building + 5, [...lightOf(f.colour), f.arcade ? ARCADE_DEEP : 0.35]);
    let next = building + PER_BUILDING;
    for (const w of f.walls) {
      bays.push(next);
      for (const b of w.bays) {
        put(next, [b.kind + (b.balcony ? 8 : 0) + 16 * b.win, b.sign, b.seed, b.blind]);
        put(next + 1, [...lightOf(b.colour), b.unit]);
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
    // places (in the list handed to fill) of the buildings whose real parts stand in front of the camera
    setNear(places) {
      nearBytes.fill(0);
      for (const i of places) nearBytes[i] = 255;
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
// A bar of width b at every step s.
float fBars(float x, float s, float b, float w) { return fSpan(mod(x + s * 0.5, s) - s * 0.5, b * 0.5, w); }

// What a look ends on: a colour that the light falls on, a glow that it does not, and which way the surface faces (wall space: right, up, out).
vec3 fCol, fGlow, fFace;
float fRough;

// The sky and the town as a pane mirrors them. r: world direction.
vec3 fMirror(vec3 r) {
  float up = r.y, town = 0.10 + 0.16 * fNoise(vec2(atan(r.x, r.z) * 9.0, 3.0));
  vec3 day = mix(vec3(0.62, 0.70, 0.78), vec3(0.20, 0.36, 0.66), smoothstep(0.0, 0.75, up));
  vec3 low = mix(vec3(0.20, 0.19, 0.18), vec3(0.34, 0.33, 0.31), fNoise(vec2(atan(r.x, r.z) * 26.0, up * 14.0)));
  vec3 c = mix(low, day, smoothstep(town - 0.01, town + 0.015, up)) * (0.35 + 0.65 * max(uFrontSunColour, vec3(0.0)));
  return mix(c, vec3(0.016, 0.022, 0.04), uFrontNight);
}

// A furnished room behind a pane. p: where the look goes through the pane, from the middle of the room's floor line (x) and above its floor (y);
// d: the way it goes (right, up, in); room: width, height, depth. Returns what is seen, lit as by its window or its lamp.
vec3 fRoom(vec2 p, vec3 d, vec3 room, float seed, float lamp) {
  vec3 s = vec3(d.x >= 0.0 ? 1.0 : -1.0, d.y >= 0.0 ? 1.0 : 0.0, 1.0);
  float tx = (s.x * room.x * 0.5 - p.x) / (abs(d.x) < 1e-4 ? 1e-4 * s.x : d.x);
  float ty = (s.y * room.y - p.y) / (abs(d.y) < 1e-4 ? (s.y > 0.5 ? 1e-4 : -1e-4) : d.y);
  float tz = room.z / max(d.z, 1e-3);
  float t = min(tx, min(ty, tz));
  vec3 h = vec3(p, 0.0) + d * t;
  float a = fract(seed * 7.13), b = fract(seed * 13.7), c = fract(seed * 29.3);
  vec3 paint = mix(vec3(0.62, 0.58, 0.50), mix(vec3(0.50, 0.58, 0.60), vec3(0.66, 0.60, 0.44), a), b), col;
  if (t == tz) {   // the back wall: a door or a cupboard, and a picture
    col = paint * 0.9;
    float piece = step(abs(h.x - (a - 0.5) * room.x * 0.6), 0.42 + 0.3 * b) * step(h.y, 1.1 + 0.95 * c);
    col = mix(col, mix(vec3(0.16, 0.10, 0.06), vec3(0.30, 0.28, 0.26), c), piece);
    float frame = step(abs(h.x + (b - 0.5) * room.x * 0.5), 0.28) * step(abs(h.y - 1.65), 0.2) * (1.0 - piece);
    col = mix(col, mix(vec3(0.25, 0.12, 0.10), vec3(0.12, 0.2, 0.3), a), frame);
  } else if (t == ty) col = d.y > 0.0 ? vec3(0.72, 0.71, 0.68) : mix(vec3(0.30, 0.20, 0.12), vec3(0.42, 0.40, 0.37), c);
  else col = paint * 0.78;
  // low things near the window: a sofa's back, a table, pots
  float block = step(h.y, 0.75) * step(0.35, fHash(vec2(floor(h.x * 2.2), floor(h.z * 1.6) + seed * 91.0))) * step(0.5, h.z);
  col = mix(col, mix(vec3(0.20, 0.12, 0.10), vec3(0.24, 0.27, 0.32), b), block * step(0.02, h.y));
  float day = 0.5 * exp(-h.z * 0.42) + 0.05;                       // light that came in by the window
  vec3 warm = mix(vec3(1.0, 0.72, 0.42), vec3(0.86, 0.93, 1.0), step(0.7, c));
  vec3 night = warm * lamp * (0.55 + 0.45 * smoothstep(0.0, room.y, h.y));
  return col * (day * (1.0 - uFrontNight) * (0.35 + 0.65 * uFrontSunColour) + night);
}

// A shop seen through its front: shelves full of things, a counter, strip lights.
vec3 fShop(vec2 p, vec3 d, vec3 room, float seed) {
  vec3 s = vec3(d.x >= 0.0 ? 1.0 : -1.0, d.y >= 0.0 ? 1.0 : 0.0, 1.0);
  float tx = (s.x * room.x * 0.5 - p.x) / (abs(d.x) < 1e-4 ? 1e-4 * s.x : d.x);
  float ty = (s.y * room.y - p.y) / (abs(d.y) < 1e-4 ? (s.y > 0.5 ? 1e-4 : -1e-4) : d.y);
  float tz = room.z / max(d.z, 1e-3), t = min(tx, min(ty, tz));
  vec3 h = vec3(p, 0.0) + d * t;
  float glow = 1.0, a = fract(seed * 5.1);
  vec3 col;
  bool counter = false;
  // a counter or a table stands 1.6 m in, up to hip height
  float tc = 1.6 / max(d.z, 1e-3);
  vec3 hc = vec3(p, 0.0) + d * tc;
  if (tc < t && hc.y < 0.95 && hc.y > 0.0 && abs(hc.x - (a - 0.5) * room.x * 0.5) < room.x * 0.22) { h = hc; t = tc; counter = true; }
  if (counter) col = mix(mix(vec3(0.34, 0.20, 0.11), vec3(0.62, 0.60, 0.56), a), vec3(0.7), step(0.88, h.y));
  else if (t == ty && d.y < 0.0) col = mix(vec3(0.48, 0.45, 0.40), vec3(0.34, 0.31, 0.28), step(0.03, fract(h.x * 2.5)) * step(0.03, fract(h.z * 2.5)) * 0.25);
  else if (t == ty) { col = vec3(0.7); glow = 1.0 + 5.0 * step(abs(h.x - sign(h.x) * room.x * 0.22), 0.07) * step(0.25, fract(h.z * 0.55)); }
  else {
    vec2 w = t == tz ? h.xy : h.zy;                              // shelves on the back and side walls
    float row = floor(w.y / 0.42), item = floor(w.x / (0.16 + 0.12 * fHash(vec2(row, seed * 17.0)))), k = fHash(vec2(item, row + seed * 53.0));
    vec3 goods = 0.16 + 0.5 * vec3(fHash(vec2(k, 1.3)), fHash(vec2(k, 7.7)), fHash(vec2(k, 3.1)));
    float shelf = step(fract(w.y / 0.42), 0.1), tall = step(fract(w.y / 0.42), 0.3 + 0.62 * k);
    col = mix(vec3(0.55, 0.53, 0.49), goods, tall * step(w.y, 2.1)); col = mix(col, vec3(0.46), shelf * step(w.y, 2.15));
  }
  vec3 lampColour = mix(vec3(1.0, 0.95, 0.86), vec3(1.0, 0.82, 0.58), step(0.62, a));
  return col * lampColour * glow * mix(0.34, 0.85, uFrontNight) * (0.62 + 0.38 * exp(-h.z * 0.22));
}

// What is behind a pane, with what it mirrors. at: on the pane, as fRoom takes it.
void fPane(vec2 at, vec3 d, vec3 N, vec3 T, vec3 inside, float clean) {
  float face = clamp(d.z, 0.0, 1.0), mirror = 0.055 + 0.945 * pow(1.0 - face, 5.0);
  vec3 r = T * d.x + vec3(0.0, d.y, 0.0) + N * d.z;
  // panes never hang quite straight, so each mirrors another bit of sky
  r = normalize(r + T * (fHash(floor(at * 1.3) + 3.0) - 0.5) * 0.03 + vec3(0.0, (fHash(floor(at * 1.3) + 9.0) - 0.5) * 0.03, 0.0));
  fCol = vec3(0.012); fRough = 0.08; fFace = vec3(0.0, 0.0, 1.0);
  fGlow = inside * (1.0 - mirror) * vec3(0.86, 0.93, 0.90) * clean + fMirror(r) * min(1.0, mirror * 1.7);
}

// In an opening of half size h whose ground lies deep metres behind the wall: does the look reach the ground (true, at: where), or end on a side?
bool fDeep(vec2 q, vec2 h, vec3 d, float deep, out vec2 at, out float along) {
  float t = deep / max(d.z, 1e-3);
  at = q + d.xy * t;
  if (abs(at.x) <= h.x && abs(at.y) <= h.y) { along = 1.0; return true; }
  float tx = (sign(d.x) * h.x - q.x) / (abs(d.x) < 1e-5 ? 1e-5 : d.x), ty = (sign(d.y) * h.y - q.y) / (abs(d.y) < 1e-5 ? 1e-5 : d.y);
  tx = abs(d.x) < 1e-5 ? 1e6 : tx; ty = abs(d.y) < 1e-5 ? 1e6 : ty;
  fFace = tx < ty ? vec3(-sign(d.x), 0.0, 0.0) : vec3(0.0, -sign(d.y), 0.0);
  t = min(tx, ty); at = q + d.xy * t; along = clamp(t * d.z / deep, 0.0, 1.0);
  return false;
}
// Is a point that lies deep metres inside an opening reached by the sun? 1 yes, 0 no. s: the way to the sun in wall space.
float fSunlit(vec2 at, vec2 h, vec3 s, float deep) {
  if (s.z < 0.02) return 1.0;                                      // the wall itself is turned away
  vec2 q = abs(at + s.xy * (deep / s.z)) - h;
  return 1.0 - smoothstep(-0.03, 0.03, max(q.x, q.y));
}
// Cloth or blinds just behind a pane: how much of the pane is covered, and its colour.
float fCurtain(vec2 at, vec2 h, float seed, out vec3 cloth) {
  float kind = fract(seed * 17.3), tone = fract(seed * 41.7);
  cloth = mix(mix(vec3(0.66, 0.62, 0.54), vec3(0.55, 0.60, 0.62), tone), mix(vec3(0.50, 0.24, 0.20), vec3(0.24, 0.34, 0.46), fract(tone * 9.0)), step(0.72, tone));
  float fold = 0.72 + 0.28 * sin(at.x * 46.0 + seed * 40.0) * sin(at.x * 17.0);
  cloth *= fold;
  if (kind < 0.30) return 0.0;
  if (kind < 0.62) return step(h.x * (0.42 + 0.4 * fract(seed * 77.0)), abs(at.x));          // drawn to the sides
  if (kind < 0.78) { cloth = mix(vec3(0.60, 0.58, 0.53), vec3(0.3), step(0.72, fract(at.y * 18.0))); return step(h.y * (1.0 - 1.7 * fract(seed * 31.0)), at.y); }   // blinds, let down part of the way
  return 1.0;                                                       // closed
}
`;

// The part that runs for each point of a building: reads the table, decides what is painted there.
const FRAGMENT_MAIN = /* glsl */`
vec3 frontGlow = vec3(0.0), frontFace = vec3(0.0);
{
  float part = floor(vFrontRef.w + 0.5);
  vec3 N = normalize(vFrontN), T = normalize(vec3(N.z, 0.0, -N.x) + vec3(1e-6, 0.0, 0.0));
  vec3 V = isOrthographic ? -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : normalize(vFrontAt - cameraPosition);
  float u = vFrontUv.x, v = vFrontUv.y;
  vec2 px = max(vec2(length(vec2(dFdx(u), dFdy(u))), length(vec2(dFdx(v), dFdy(v)))), vec2(1e-4));
  float blur = max(px.x, px.y);
  vec4 B0 = frontTexel(vFrontRef.x), B2 = frontTexel(vFrontRef.x + 2.0), B3 = frontTexel(vFrontRef.x + 3.0), B5 = frontTexel(vFrontRef.x + 5.0);
  float seed = B2.z;
  vec3 grain = diffuseColor.rgb;
  float stain = fNoise(vec2(u, v) * 0.55 + seed * 60.0), fine = blur < 0.25 ? fNoise(vec2(u * 7.0, v * 7.0) + seed * 20.0) : 0.5;
  fFace = vec3(0.0, 0.0, 1.0); fGlow = vec3(0.0); fRough = roughness; fCol = vec3(0.5);

  if (part == 1.0) {                                                // a flat roof: screed gone grey, darker where the water stands
    vec3 c = frontTexel(vFrontRef.x + 4.0).rgb;
    fCol = c * (0.78 + 0.3 * stain + 0.1 * fine); fCol *= mix(1.0, 0.72, smoothstep(0.58, 0.72, fNoise(vec2(u, v) * 0.16 + seed * 30.0)));
    float seam = max(fBars(u, 4.0, 0.03, px.x), fBars(v, 4.0, 0.03, px.y)); fCol *= 1.0 - 0.22 * seam;
  } else if (part == 2.0) {                                         // tiles: rows that overlap, each tile a little different
    vec3 c = frontTexel(vFrontRef.x + 4.0).rgb;
    float row = floor(v / 0.34), col = floor(u / 0.24 + 0.5 * mod(row, 2.0)), k = fHash(vec2(col, row + seed * 77.0)), f = fract(v / 0.34);
    float near = 1.0 - smoothstep(0.1, 0.34, blur);
    fCol = c * mix(1.0, 0.74 + 0.46 * k, near) * (0.78 + 0.4 * stain);
    fCol *= 1.0 - near * 0.45 * (1.0 - smoothstep(0.0, 0.16, f));
    fCol *= 1.0 - near * 0.2 * (1.0 - smoothstep(0.0, 0.1, abs(fract(u / 0.24 + 0.5 * mod(row, 2.0)) - 0.5) * 2.0));
    fCol = mix(fCol, vec3(0.10, 0.11, 0.07), 0.35 * smoothstep(0.55, 0.8, stain * 0.7 + fine * 0.3));
    fRough = 0.9;
  } else if (part >= 3.0) {
    fCol = B3.rgb * (0.82 + 0.26 * stain); if (part == 4.0) fCol = B3.rgb * 0.5;
    fCol *= 1.0 - 0.25 * smoothstep(0.6, 0.8, fNoise(vec2(u * 3.0, v * 0.6) + seed * 9.0));
  } else {
    // ---- a wall ----
    float ground = B0.x, storey = B0.y, floors = B0.z, high = B0.w;
    vec4 B1 = frontTexel(vFrontRef.x + 1.0);
    float style = B1.x, flags = B2.w;
    bool asia = flags >= 8.0, arcade = mod(flags, 2.0) >= 1.0;
    float count = floor(vFrontRef.z + 0.5), bay = vFrontWall.x, margin = vFrontWall.y, len = vFrontWall.z, soil = vFrontWall.w;
    vec3 d = vec3(dot(V, T), V.y, max(-dot(V, N), 1e-3));
    vec3 s = vec3(dot(uFrontSun, T), uFrontSun.y, dot(uFrontSun, N));
    float nearby = texelFetch(uFrontNear, ivec2(int(frontTexel(vFrontRef.x + 4.0).w + 0.5) % 256, int(frontTexel(vFrontRef.x + 4.0).w + 0.5) / 256), 0).r;
    vec3 paint = B5.rgb;
    float i = 0.0; vec4 C0 = vec4(0.0), C1 = vec4(paint, 0.0);
    if (count > 0.5) { i = clamp(floor((u - margin) / bay), 0.0, count - 1.0); C0 = frontTexel(vFrontRef.y + i * 2.0); C1 = frontTexel(vFrontRef.y + i * 2.0 + 1.0); paint = C1.rgb; }
    float code = floor(C0.x + 0.5), win = floor(code / 16.0), balcony = mod(floor(code / 8.0), 2.0), foot = mod(code, 8.0), sign = C0.y, cell = C0.z, blind = C0.w;
    float unit = B3.w;
    FRONT_BASE
    // the painted wall: uneven, washed by rain from the top, splashed at the foot
    vec3 wall = paint * (0.86 + 0.2 * stain + 0.07 * (fine - 0.5)) * grain;
    float rain = fNoise(vec2(u * 2.3, v * 0.18) + seed * 40.0), under = smoothstep(3.2, 0.0, high - v);
    wall *= 1.0 - 0.24 * under * smoothstep(0.45, 0.8, rain);
    float splash = smoothstep(0.75, 0.0, v - soil + (fine - 0.5) * 0.4); wall = mix(wall, wall * vec3(0.60, 0.53, 0.44), 0.55 * splash);
    fCol = wall; fRough = max(roughness, 0.55);

    float j = v < ground ? 0.0 : 1.0 + floor((v - ground) / storey), y = v < ground ? v : mod(v - ground, storey);
    float x = count > 0.5 ? u - margin - (i + 0.5) * bay : 0.0;
    bool grid = count > 0.5 && u > margin && u < len - margin && v > 0.0;
    vec2 half_ = B1.yz * 0.5; float sill = B1.w, deep = B2.x;
    bool upper = j > 0.5 && j < floors + 0.5 && j > blind - 0.5;
    vec3 trim = B3.rgb;
    bool rows = style == 0.0 || style == 7.0;                       // shop rows: each owner's share is marked off
    float share = bay * unit, inShare = rows && count > 0.5 ? mod(u - margin, share) - share * 0.5 : 0.0, edge = share * 0.5 - abs(inShare);

    // ---- lines across the wall ----
    if (floors > 0.5 && v > ground - 0.6) {
      float at = v < ground + 0.3 ? v - ground : mod(v - ground + 0.3, storey) - 0.3;   // metres above the nearest floor line
      float thick = style == 1.0 ? 0.16 : style == 3.0 ? 0.0 : 0.2;
      if (thick > 0.0 && v < ground + floors * storey + 0.3) {
        float band = smoothstep(-px.y, px.y, at + thick) * (1.0 - smoothstep(-px.y, px.y, at - 0.02));
        fCol = mix(fCol, (style == 1.0 ? wall * 0.92 : trim * grain * (0.84 + 0.2 * stain)), band * (rows ? 0.55 : 0.8));
        fCol *= 1.0 - 0.28 * smoothstep(-thick - 0.3, -thick, at) * (1.0 - smoothstep(-thick, -thick + 2.0 * px.y, at));   // its shade
      }
    }
    if (rows && count > 1.5 && v > ground * 0.2) {
      float post = 1.0 - smoothstep(0.15 - px.x, 0.15 + px.x, edge);
      fCol = mix(fCol, wall * 1.06, post); fCol *= 1.0 - 0.22 * (smoothstep(0.13, 0.16, edge) * (1.0 - smoothstep(0.16, 0.24, edge)));
    }

    // ---- windows of the upper floors ----
    if (grid && upper) {
      float cellSeed = fHash(vec2(i * 3.7 + cell * 97.0, j * 11.3 + seed * 131.0));
      float lamp = uFrontNight * step(0.48, fract(cellSeed * 3.77)) * (0.45 + 0.55 * fract(cellSeed * 9.1));
      vec2 h = half_; float bottom = sill, groupAt = x;
      if (balcony > 0.5) { h = vec2(min(1.15, bay * 0.38), min(1.16, storey * 0.5 - 0.22)); bottom = 0.06; }
      bottom = min(bottom, storey - h.y * 2.0 - 0.25);
      if (style == 0.0 && win == 2.0) { h.x = min(0.5, bay * 0.18); groupAt = x - (x < 0.0 ? -0.25 : 0.25) * bay; }     // two narrow windows in place of a wide one
      vec2 q = vec2(groupAt, y - bottom - h.y);
      // the sill and its streak
      float below = bottom - y;
      if (balcony < 0.5 && style != 3.0) {
        float sillBox = fBox(vec2(q.x, y - bottom + 0.05), vec2(h.x + 0.1, 0.05), px);
        fCol = mix(fCol, trim * grain * 0.95, sillBox * (style == 1.0 ? 0.5 : 0.9));
        fCol *= 1.0 - 0.3 * fSpan(q.x, h.x + 0.1, px.x) * smoothstep(0.24, 0.1, below) * step(0.1, below);
        float streak = smoothstep(0.52, 0.85, fNoise(vec2(u * 9.0, v * 0.35 + cellSeed * 50.0))) * fSpan(q.x, h.x, px.x) * smoothstep(1.3, 0.1, below) * step(0.1, below);
        fCol *= 1.0 - 0.32 * streak * (asia ? 1.0 : 0.6);
      }
      if (style == 7.0) {                                           // a stone or brick head over the window
        float head = fBox(vec2(q.x, y - bottom - 2.0 * h.y - 0.1), vec2(h.x + 0.1, 0.1), px); fCol = mix(fCol, trim * grain, head);
      }
      float inside = fBox(q, h, px);
      if (inside > 0.0) {
        vec3 keep = fCol; float keepRough = fRough;
        vec3 metal = style == 0.0 || style == 7.0 ? trim : mix(vec3(0.62, 0.63, 0.63), vec3(0.16, 0.15, 0.14), step(0.62, fract(seed * 5.7)));
        #ifdef FRONT_PLAIN
          float bar = max(1.0 - fBox(q, h - 0.06, px), fBars(q.x, h.x, 0.05, px.x) * step(0.3, h.x));
          fGlow = mix(fMirror(reflect(V, N)) * 0.42 + vec3(0.02, 0.03, 0.035), vec3(1.0, 0.74, 0.42) * 0.9, lamp > 0.0 ? lamp : 0.0) * (1.0 - bar);
          fCol = mix(vec3(0.02), metal, bar); fRough = 0.35;
        #else
        vec2 at; float along; float far = smoothstep(0.10, 0.30, blur);
        if (!fDeep(q, h, d, deep, at, along)) { fCol = (style == 0.0 ? paint : mix(paint, trim, 0.4)) * 0.86 * (1.0 - 0.35 * along) * mix(0.55, 1.0, fSunlit(at, h, s, deep * along)); fRough = 0.85; }
        else {
          float sun = mix(0.5, 1.0, fSunlit(at, h, s, deep));
          // the frame and its bars, for each kind of window
          float w = max(px.x, px.y) * 1.2, outer = 1.0 - fBox(at, h - 0.055, vec2(w)), bars = outer, slat = 0.0;
          vec2 e = at + h;
          if (balcony > 0.5) bars = max(bars, max(fSpan(at.x, 0.035, w), fSpan(at.y - h.y + 0.42, 0.025, w)));
          else if (style == 0.0 && win < 1.5) {                     // wooden shutters with slats; win 0: one leaf stands open
            float leaf = h.x * 2.0 / 3.0, n = floor(e.x / leaf), lx = mod(e.x, leaf) - leaf * 0.5;
            bars = max(bars, 1.0 - fSpan(lx, leaf * 0.5 - 0.045, w)); bars = max(bars, fSpan(at.y - h.y * 0.42, 0.04, w));
            slat = at.y < h.y * 0.42 && !(win < 0.5 && n == floor(cellSeed * 3.0)) ? 1.0 : 0.0;
          } else if (style == 0.0) bars = max(bars, max(fSpan(at.x, 0.03, w), fBars(at.y, h.y * 0.5, 0.03, w)));
          else if (style == 7.0) bars = max(bars, max(fSpan(at.x, 0.016, w), max(fSpan(at.y, 0.035, w), 0.0)));
          else if (style == 6.0) bars = max(bars, max(fBars(at.x, h.x, 0.03, w), fBars(at.y, h.y * 0.5, 0.03, w)));
          else if (style == 5.0) bars = max(bars, fBars(at.x, h.x * 0.4, 0.05, w));
          else if (style == 3.0) bars = max(bars, max(fBars(e.x, h.x * 2.0 / 3.0, 0.05, w), fSpan(at.y - h.y * 0.45, 0.03, w)));
          else bars = max(bars, fSpan(at.x, 0.035, w));
          if (slat > 0.5) {
            float k = fract(at.y / 0.065), lit = 0.55 + 0.45 * smoothstep(0.1, 0.8, k);
            fCol = trim * mix(lit, 0.8, smoothstep(0.02, 0.06, blur)) * (0.85 + 0.2 * fine) * sun; fRough = 0.7;
          } else {
            vec3 cloth; float c = fCurtain(at, h, cellSeed, cloth);
            vec3 look = far < 1.0 ? fRoom(vec2(at.x + x - q.x, at.y + bottom + h.y), d, vec3(bay, storey, 3.8), cellSeed, lamp) : vec3(0.045) * (1.0 - uFrontNight) + vec3(1.0, 0.72, 0.42) * lamp * 0.42;
            vec3 hung = cloth * ((0.30 + 0.28 * sun) * (1.0 - uFrontNight) * (0.35 + 0.65 * uFrontSunColour) + vec3(1.0, 0.72, 0.42) * lamp * 0.55);
            look = mix(look, hung, c);
            fPane(at, d, N, T, look, style == 3.0 ? 0.6 : 0.85);
          }
          vec3 frameCol = metal * sun * (0.9 + 0.15 * fine);
          fCol = mix(fCol, frameCol, bars); fGlow *= 1.0 - bars; fRough = mix(fRough, 0.5, bars);
          if (slat > 0.5) fGlow = vec3(0.0);
        }
        #endif
        fCol = mix(keep, fCol, inside); fRough = mix(keepRough, fRough, inside); fGlow *= inside; if (inside < 0.5) fFace = vec3(0.0, 0.0, 1.0);
        // from a distance a balcony shows as its solid front
        if (balcony > 0.5 && nearby < 0.5) {
          float rail = fBox(vec2(x, y - 0.5), vec2(min(1.33, bay * 0.45), 0.5), px);
          fCol = mix(fCol, mix(wall, trim * grain, 0.35) * 1.03, rail); fGlow *= 1.0 - rail; if (rail > 0.5) { fFace = vec3(0.0, 0.0, 1.0); fRough = 0.85; }
          fCol *= 1.0 - 0.4 * fBox(vec2(x, y + 0.12), vec2(min(1.33, bay * 0.45), 0.12), px);
        }
      }
    }

    // ---- the ground floor ----
    if (grid && j < 0.5 && foot != 5.0) {
      float cellSeed = fHash(vec2(i * 5.1 + cell * 71.0, seed * 77.0));
      bool shop = foot >= 1.0 && foot <= 3.0;
      float top = shop ? max(ground - 1.0, ground * 0.7) : foot == 7.0 ? ground - 0.55 : foot == 6.0 ? ground - 0.35 : foot == 4.0 ? min(2.5, ground - 0.3) : min(sill + half_.y * 2.0, ground - 0.3);
      float from = foot == 0.0 ? top - min(half_.y * 2.0, top - 0.3) : 0.0;
      bool wide = shop && arcade;                                   // along a covered walk the opening runs over the owner's whole share
      vec2 h = vec2(wide ? share * 0.5 - 0.2 : shop ? bay * 0.5 - 0.14 : foot == 7.0 ? bay * 0.5 - 0.04 : foot == 6.0 ? bay * 0.5 - 0.22 : foot == 4.0 ? min(0.95, bay * 0.36) : half_.x, (top - from) * 0.5);
      float cx = wide ? inShare : x, away = foot == 6.0 ? 5.5 : shop ? B5.w : foot == 4.0 ? 0.3 : foot == 7.0 ? 0.25 : deep;
      vec2 q = vec2(cx, v - from - h.y);
      float inside = fBox(q, h, px);
      if (shop && nearby > 0.5 && inside > 0.5) discard;            // the real shop stands in this opening
      if (inside > 0.0) {
        vec3 keep = fCol; float keepRough = fRough;
        #ifdef FRONT_PLAIN
          if (foot == 2.0) fCol = vec3(0.42, 0.43, 0.43) * (0.82 + 0.18 * step(0.5, fract(v * 9.0)));
          else if (foot == 4.0) { fCol = vec3(0.16, 0.10, 0.07); }
          else if (foot == 6.0) { fCol = vec3(0.13, 0.13, 0.12); }
          else { float bar = max(1.0 - fBox(q, h - 0.07, px), fBars(q.x + h.x, h.x, 0.06, px.x)); fCol = mix(vec3(0.03), vec3(0.45), bar);
            fGlow = (shop ? vec3(0.34, 0.30, 0.24) * mix(0.55, 1.4, uFrontNight) * (0.5 + 0.5 * fHash(floor(vec2(q.x * 3.0, v * 2.6)) + cell * 9.0)) : fMirror(reflect(V, N)) * 0.4) * (1.0 - bar); }
          fCol *= 1.0 - 0.45 * smoothstep(h.y - 0.7, h.y, q.y);
        #else
        vec2 at; float along;
        if (!fDeep(q, h, d, away, at, along)) {
          float dusk = 1.0 - 0.45 * along;
          if (fFace.y > 0.5) { vec2 tile = vec2(at.x, along * away); float g = max(fBars(tile.x, 0.3, 0.012, px.x), fBars(tile.y, 0.3, 0.012, px.x)); fCol = mix(vec3(0.30, 0.17, 0.12), vec3(0.36, 0.35, 0.33), step(0.5, fract(seed * 9.0))) * (0.85 + 0.25 * fine) * (1.0 - 0.3 * g); }
          else if (fFace.y < -0.5) { fCol = vec3(0.50, 0.49, 0.46) * dusk; fGlow = vec3(0.9, 0.92, 1.0) * uFrontNight * 0.35; }
          else fCol = paint * 0.85 * dusk;
          float sun = fSunlit(at, h, s, away * along); fCol *= mix(0.42, 1.0, sun); fRough = 0.8;
        } else {
          float w = max(px.x, px.y) * 1.3, sun = mix(0.45, 1.0, fSunlit(at, h, s, away));
          float lx = wide ? mod(at.x + share * 0.5, bay) - bay * 0.5 : at.x, yy = at.y + h.y;    // along the walk each bay has its own front again
          float hw = bay * 0.5 - (wide ? 0.05 : 0.14);
          if (foot == 2.0) {                                        // a roller shutter
            float k = fract(yy / 0.085), rust = smoothstep(0.62, 0.8, fNoise(vec2(at.x * 2.0, yy * 0.8) + cell * 30.0));
            fCol = mix(vec3(0.44, 0.46, 0.46), vec3(0.30, 0.36, 0.40), step(0.66, cell)) * mix(0.62 + 0.42 * k, 0.83, smoothstep(0.03, 0.08, blur)) * sun;
            fCol = mix(fCol, vec3(0.26, 0.15, 0.09), rust * 0.35); fRough = 0.55;
          } else if (foot == 4.0) {                                 // a door with a light over it
            float leafBar = max(1.0 - fBox(at, h - 0.05, vec2(w)), fSpan(at.x, 0.012, w)), head = step(h.y - 0.42, at.y);
            vec3 wood = mix(mix(vec3(0.19, 0.10, 0.06), vec3(0.10, 0.16, 0.15), step(0.5, cell)), vec3(0.34, 0.34, 0.33), step(0.8, cell));
            float panel = fBox(vec2(abs(at.x) - h.x * 0.5, mod(yy, 0.78) - 0.39), vec2(h.x * 0.34, 0.29), vec2(w));
            fCol = wood * (1.0 - 0.25 * panel) * sun * (0.9 + 0.2 * fine); fRough = 0.5;
            if (head > 0.5) { fPane(at, d, N, T, vec3(0.05) * (1.0 - uFrontNight) + vec3(1.0, 0.75, 0.45) * uFrontNight * 0.5, 0.8); }
            fCol = mix(fCol, trim * 0.8 * sun, leafBar); fGlow *= 1.0 - leafBar;
          } else if (foot == 6.0) { fCol = vec3(0.34, 0.34, 0.32) * 0.35 * (0.8 + 0.3 * fine); fGlow = vec3(0.8, 0.9, 1.0) * uFrontNight * 0.12; }
          else {
            bool stall = foot == 3.0;
            vec3 look = shop ? fShop(vec2(lx, yy), d, vec3(bay, max(top, 2.6), 5.0), fract(cell + i * 0.37)) : fRoom(vec2(lx, yy), d, vec3(bay * 1.5, ground, 6.0), cellSeed, uFrontNight * 0.8);
            if (stall) { fCol = vec3(0.02); fGlow = look; fRough = 0.9; }
            else fPane(at, d, N, T, look, 0.92);
            float bar = stall ? 0.0 : max(1.0 - fBox(vec2(lx, yy - top * 0.5), vec2(hw, top * 0.5) - 0.05, vec2(w)), max(fSpan(yy - 2.25, 0.035, w), shop ? fSpan(abs(lx) - hw * 0.34, 0.03, w) * step(yy, 2.25) : fSpan(lx, 0.03, w)));
            if (!shop && foot == 0.0) { bar = max(1.0 - fBox(at, h - 0.05, vec2(w)), fSpan(at.x, 0.03, w)); if (asia) bar = max(bar, 0.8 * fBars(at.x, 0.13, 0.014, w)); }
            vec3 alu = mix(vec3(0.55, 0.56, 0.56), vec3(0.14), step(0.55, cell)) * sun;
            fCol = mix(fCol, alu, bar); fGlow *= 1.0 - bar; fRough = mix(fRough, 0.45, bar);
          }
          fCol *= wide ? 0.62 : 1.0;                                // it is darker under the floor above
        }
        #endif
        fCol = mix(keep, fCol, inside); fRough = mix(keepRough, fRough, inside); fGlow *= inside; if (inside < 0.5) fFace = vec3(0.0, 0.0, 1.0);
      }
      // the board over the shop
      if (shop && sign > -0.5) {
        float tall = min(0.8, ground - top - 0.12), mid = top + 0.06 + tall * 0.5, wideBy = rows ? share * 0.5 - 0.22 : bay * 0.5 - 0.1, sx = rows ? inShare : x;
        float board = fBox(vec2(sx, v - mid), vec2(wideBy, tall * 0.5), px);
        if (board > 0.0) {
          vec2 a = vec2(sx / (2.0 * wideBy) + 0.5, (v - mid) / tall + 0.5);
          float stretch = (2.0 * wideBy) / tall / 4.0;              // letters keep their shape on a long board: the plain ends of the board grow
          a.x = clamp((a.x - 0.5) * max(stretch, 1.0) + 0.5, 0.012, 0.988);
          vec2 at = (vec2(mod(sign, ${SIGN_COLUMNS}.0), ${SIGN_ROWS - 1}.0 - floor(sign / ${SIGN_COLUMNS}.0)) + clamp(a, 0.012, 0.988)) / vec2(${SIGN_COLUMNS}.0, ${SIGN_ROWS}.0);
          vec2 gx = vec2(dFdx(u) / (2.0 * wideBy) * max(stretch, 1.0) / ${SIGN_COLUMNS}.0, dFdx(v) / tall / ${SIGN_ROWS}.0), gy = vec2(dFdy(u) / (2.0 * wideBy) * max(stretch, 1.0) / ${SIGN_COLUMNS}.0, dFdy(v) / tall / ${SIGN_ROWS}.0);
          vec3 words = textureGrad(uFrontSigns, at, gx, gy).rgb;
          fCol = mix(fCol, words * (0.86 + 0.14 * stain), board); fGlow = mix(fGlow, words * uFrontNight * 0.9 * step(0.25, cell), board); fRough = mix(fRough, 0.42, board); if (board > 0.5) fFace = vec3(0.0, 0.0, 1.0);
        }
        fCol *= 1.0 - 0.35 * fSpan(sx, wideBy, px.x) * smoothstep(-0.18, 0.0, v - (mid - tall * 0.5)) * step(v, mid - tall * 0.5);
      }
    }
  }
  diffuseColor.rgb = fCol; frontGlow = fGlow; frontFace = fFace;
}
`;
// the chosen surface's roughness, direction and glow go in where the standard material works them out
const ROUGH = 'roughnessFactor = fRough; metalnessFactor = 0.0;';
const TURN = /* glsl */`
if (frontFace.z < 0.5) {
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
  material.userData.fronts = shared;
  return material;
}
