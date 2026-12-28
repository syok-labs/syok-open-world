// "Photo picture": the sky of the drawing as two round pictures, the one that is seen and the one that gives light. Called by
// photo-copy.js inside one drawing of the page. The path tracer has no sky light of its own, so the soft sky-and-ground lamp
// (and the moon's fill at night) is added into the light picture.
const WIDE = 1024, HIGH = 512;

function roundPicture(T, kit, data, width, height, type) {
  const t = kit.keep(new T.DataTexture(data, width, height, T.RGBAFormat, type));
  t.mapping = T.EquirectangularReflectionMapping; t.colorSpace = T.LinearSRGBColorSpace; t.magFilter = t.minFilter = T.LinearFilter;
  t.wrapS = T.RepeatWrapping; t.needsUpdate = true;
  return t;
}

// a copy of a page's round picture with its rows the right way up for the path tracer, which does not turn them itself
function upright(T, kit, source) {
  const { data, width, height } = source.image, row = data.length / height;
  const out = new data.constructor(data.length);
  for (let y = 0; y < height; y++) out.set(data.subarray(y * row, (y + 1) * row), (source.flipY ? height - 1 - y : y) * row);
  return roundPicture(T, kit, out, width, height, source.type);
}

// The sky-and-ground lamp as light coming from each direction: what gives the same light on a surface as the page's own.
export function lampSky(lights) {
  const sum = { mid: [0, 0, 0], half: [0, 0, 0] };
  for (const l of lights) {
    const sky = l.color, ground = l.isHemisphereLight ? l.groundColor : l.isAmbientLight ? l.color : null;
    if (!ground) continue;
    ['r', 'g', 'b'].forEach((c, i) => { sum.mid[i] += (sky[c] + ground[c]) / 2 * l.intensity; sum.half[i] += (sky[c] - ground[c]) / 2 * l.intensity; });
  }
  return (up, i) => Math.max(0, sum.mid[i] + 1.5 * sum.half[i] * up) / Math.PI;
}

// the light picture: `from(u, v)` gives the colour there, `times` it, plus the lamp
function lightPicture(T, kit, lamp, from, times) {
  const w = 512, h = 256, out = new Float32Array(w * h * 4), rgb = [0, 0, 0];
  for (let j = 0; j < h; j++) {
    const up = Math.sin((j + 0.5) / h * Math.PI - Math.PI / 2);
    for (let i = 0; i < w; i++) {
      from((i + 0.5) / w, (j + 0.5) / h, rgb);
      const k = (j * w + i) * 4;
      for (let c = 0; c < 3; c++) out[k + c] = rgb[c] * times + lamp(up, c);
      out[k + 3] = 1;
    }
  }
  return roundPicture(T, kit, out, w, h, T.FloatType);
}

// A backdrop mesh of the page (its own shader), seen in all directions from the point `from`, as a round picture wide x wide/2.
function readAround(THREE, renderer, ball, from, wide) {
  const face = wide / 2, high = wide / 2, far = 1e5;
  const target = new THREE.WebGLRenderTarget(face, face, { type: THREE.FloatType }), scene = new THREE.Scene();
  ball.frustumCulled = false; scene.add(ball);
  const views = [[[1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, 1, 0]], [[0, 0, -1], [0, 1, 0]]];
  const was = { target: renderer.getRenderTarget(), tone: renderer.toneMapping }, faces = [];
  try {
    renderer.toneMapping = THREE.NoToneMapping;
    for (const [at, up] of views) {
      const camera = new THREE.PerspectiveCamera(90, 1, 0.1, far);
      camera.position.copy(from); camera.up.set(...up); camera.lookAt(from.x + at[0], from.y + at[1], from.z + at[2]); camera.updateMatrixWorld();
      renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera);
      const pixels = new Float32Array(face * face * 4);
      renderer.readRenderTargetPixels(target, 0, 0, face, face, pixels);
      faces.push({ pixels, inverse: new THREE.Matrix4().extractRotation(camera.matrixWorldInverse) });
    }
  } finally {
    renderer.setRenderTarget(was.target); renderer.toneMapping = was.tone; target.dispose();
  }
  const out = new Float32Array(wide * high * 4), v = new THREE.Vector3(), clamp = (n) => Math.min(face - 1, Math.max(0, Math.floor(n)));
  for (let j = 0; j < high; j++) {
    const th = (j + 0.5) / high * Math.PI - Math.PI / 2;
    for (let i = 0; i < wide; i++) {
      const phi = ((i + 0.5) / wide - 0.5) * 2 * Math.PI, x = Math.cos(th) * Math.cos(phi), y = Math.sin(th), z = Math.cos(th) * Math.sin(phi);
      const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z), side = faces[ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5)];
      v.set(x, y, z).applyMatrix4(side.inverse);
      const at = (clamp((v.y / -v.z * 0.5 + 0.5) * face) * face + clamp((v.x / -v.z * 0.5 + 0.5) * face)) * 4, k = (j * wide + i) * 4;
      for (let c = 0; c < 3; c++) out[k + c] = side.pixels[at + c];
      out[k + 3] = 1;
    }
  }
  return out;
}

// The light from the sky is greyer than the sky that is seen (as in finish-scene.js), and the sun's own disc is cut down: the
// sun lamp is that light.
const soften = (data) => (u, v, out) => {
  const k = (Math.floor(v * HIGH) * WIDE + Math.floor(u * WIDE)) * 4;
  const r = Math.min(data[k], 1.5), g = Math.min(data[k + 1], 1.5), b = Math.min(data[k + 2], 1.5), y = r * 0.3 + g * 0.55 + b * 0.15;
  out[0] = r + (y * 1.06 - r) * 0.55; out[1] = g + (y - g) * 0.55; out[2] = b + (y * 0.96 - b) * 0.55;
};

// { background, environment, intensity, turn (of the light), backTurn (of what is seen), groundPhoto }
export function copySky(T, { THREE, scene, camera, renderer, lights }, kit) {
  const lamp = lampSky(lights), intensity = scene.environmentIntensity ?? 1;
  const flat = (colour) => roundPicture(T, kit, Float32Array.from([colour.r, colour.g, colour.b, 1, colour.r, colour.g, colour.b, 1]), 2, 1, T.FloatType);
  const photo = scene.userData.skyPhoto, backdrop = scene.getObjectByName('sky-photo');
  if (photo && backdrop?.visible) {
    const light = photo.light, { data, width, height } = light.image;
    const at = (u, v, out) => {
      const row = Math.floor(v * height), k = ((light.flipY ? height - 1 - row : row) * width + Math.floor(u * width)) * 4;
      for (let c = 0; c < 3; c++) out[c] = data[k + c];
    };
    const environment = lightPicture(T, kit, lamp, at, intensity), groundPhoto = backdrop.material.uniforms.uDome.value > 0.5;
    if (!groundPhoto) return { background: upright(T, kit, backdrop.material.uniforms.uMap.value), environment, intensity: 1, turn: photo.turn, backTurn: photo.turn, groundPhoto };
    // the photo laid out as ground and sky (as the page draws it), as seen from where the picture is taken
    const ball = new THREE.Mesh(backdrop.geometry, backdrop.material);
    ball.position.copy(backdrop.position);
    const seen = readAround(THREE, renderer, ball, camera.getWorldPosition(new THREE.Vector3()), 2048);
    return { background: roundPicture(T, kit, seen, 2048, 1024, T.FloatType), environment, intensity: 1, turn: photo.turn, backTurn: 0, groundPhoto };
  }
  const plain = { intensity: 1, turn: 0, backTurn: 0, groundPhoto: false };
  const own = scene.background?.isTexture && scene.background.mapping === THREE.EquirectangularReflectionMapping && scene.background.image?.data ? scene.background : null;
  const dome = scene.getObjectByName('finish-sky');
  if (!own && dome?.visible) {
    const ball = new THREE.Mesh(dome.geometry, dome.material);   // the drawn sky dome, seen from its middle
    ball.scale.setScalar(10);
    const data = readAround(THREE, renderer, ball, new THREE.Vector3(), WIDE);
    return { ...plain, background: roundPicture(T, kit, data, WIDE, HIGH, T.FloatType), environment: lightPicture(T, kit, lamp, soften(data), intensity) };
  }
  const colour = scene.background?.isColor ? scene.background : { r: 0.5, g: 0.6, b: 0.75 };
  const background = own ? upright(T, kit, own) : flat(colour);
  const even = (u, v, out) => { out[0] = colour.r; out[1] = colour.g; out[2] = colour.b; };
  return { ...plain, background, environment: lightPicture(T, kit, lamp, even, scene.environment ? intensity : 0.3) };
}
