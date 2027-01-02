// The Look's surroundings, added to a scene for ONE drawing and taken out again straight after: a sky dome, an endless ground when the world has none,
// sky light (a stand-in for bounced light), haze, a weak moon at night and soft shadows fitted around what the camera looks at. Nothing stays behind, so
// the plain view, the depth pass, picking, exports and Multicam never see any of it. No clock and no random numbers: the same sky gives the same picture.
import { gridPositions } from './src/terrain.mjs';
import { exposureFor, shadowRadiusFor, moonFor, castsShadow, surroundShape, nightShare, wetSnowShader } from './src/finish.mjs';
import { surfaceMaterial } from './src/surfaces.mjs';
import { MATERIALS, MATERIAL_COLOURS } from './src/terrain.mjs';
import { fallsFrom, amountOf } from './src/weather.mjs';

// The moonlit night: a cool light from the whole sky, so ground, roofs and walls can be made out with the sun gone.
const MOON_SKY = [0.42, 0.56, 1], MOON_GROUND = [0.2, 0.26, 0.42], MOON_FILL = 1.35;   // raised from 1.05 with the darker grass, so a night still reads as moonlit on a small screen

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

const DOME_VERTEX = `varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// Colours arrive and leave in linear light. The clouds are value noise on the direction looked at: no time, so they hold still.
const DOME_FRAGMENT = `uniform vec3 uHorizon, uZenith, uGround, uSunDir, uSunColour, uCloud;
uniform float uSun, uCover, uShift, uLow;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  vec3 colour = mix(uHorizon, uZenith, pow(up, 0.55));
  float toSun = max(dot(d, uSunDir), 0.0);
  float side = max(dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5)), 0.0);   // toward the sun's side of the sky
  colour = mix(colour, vec3(1.0, 0.27, 0.06), uLow * (0.25 + 0.65 * side * side) * pow(1.0 - min(up * 2.4, 1.0), 2.0));
  colour += uSunColour * uSun * (pow(toSun, 8.0) * 0.12 + pow(toSun, 160.0) * 0.5 + smoothstep(0.99925, 0.99965, toSun) * 9.0);
  if (d.y > 0.0 && uCover > 0.0) {
    vec2 p = d.xz / (d.y + 0.18) * 1.6 + uShift;
    float n = noise(p) * 0.55 + noise(p * 2.3 + 17.0) * 0.28 + noise(p * 5.1 + 41.0) * 0.17;
    float cloud = smoothstep(1.0 - uCover, 1.0 - uCover + 0.3, n) * smoothstep(0.0, 0.16, d.y);
    colour = mix(colour, uCloud + uSunColour * uSun * pow(toSun, 12.0) * 0.4, cloud * 0.85);
  }
  colour = mix(colour, uGround, smoothstep(0.0, -0.08, d.y));
  gl_FragColor = vec4(colour, 1.0);
}`;

// Every colour the dome, the sky light and the haze use, worked out from scene.sky (src/sky.mjs). Linear [r,g,b].
export function skyColours(THREE, sky) {
  const lin = (c) => new THREE.Color().setRGB(clamp(c[0], 0, 1), clamp(c[1], 0, 1), clamp(c[2], 0, 1), THREE.SRGBColorSpace).toArray();
  const base = sky.background ?? [0.42, 0.62, 0.92], day = clamp((sky.elevationDeg + 6) / 24, 0, 1);
  const bright = clamp((base[0] + base[1] + base[2]) / 1.96, 0.03, 1);
  const low = clamp(1 - Math.abs(sky.elevationDeg) / 22, 0, 1);                                // how much of a sunrise or sunset this is
  const night = 1 - clamp((sky.elevationDeg + 10) / 16, 0, 1);
  const horizon = mix(mix(base, [bright, bright, bright], 0.38 * day * (1 - low)), [0.07, 0.1, 0.18], night); // paler where the sky meets the land
  const zenith = mix([base[0] * 0.62, base[1] * 0.74, base[2] * 0.96], [0.025, 0.04, 0.11], night);
  const cover = { clear: 0.42, overcast: 0.82, rain: 0.9, snow: 0.86, fog: 0 }[sky.weather] ?? 0.4;
  const snowy = sky.weather === 'snow' ? clamp(sky.amount ?? 1, 0, 1) : 0;
  const land = mix([0.40, 0.46, 0.30], [0.86, 0.88, 0.92], snowy).map((v) => v * (0.3 + 0.7 * bright));
  const cloud = mix([0.34, 0.36, 0.44], [0.97, 0.97, 0.98], day).map((v) => v * (sky.weather === 'clear' ? 1 : 0.55 + 0.3 * bright) * (0.1 + 0.9 * bright));
  const clearSky = sky.weather === 'clear' ? 1 : Math.max(0, 1 - (sky.amount ?? 1) * 1.2);
  return {
    horizon: lin(horizon), zenith: lin(zenith), land: lin(land), cloud: lin(cloud), sunColour: lin(sky.sunColor ?? [1, 0.97, 0.9]),
    sun: sky.elevationDeg > -2 ? clearSky : 0, low: low * clearSky, cover, shift: Math.floor(sky.hour ?? 12) * 3.7,
  };
}

export function createSceneLook(THREE, renderer) {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({
    uniforms: { uHorizon: { value: new THREE.Vector3() }, uZenith: { value: new THREE.Vector3() }, uGround: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColour: { value: new THREE.Vector3() }, uCloud: { value: new THREE.Vector3() }, uSun: { value: 1 }, uCover: { value: 0.4 }, uShift: { value: 0 }, uLow: { value: 0 } },
    vertexShader: DOME_VERTEX, fragmentShader: DOME_FRAGMENT, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  }));
  dome.renderOrder = -1000; dome.frustumCulled = false; dome.raycast = () => {}; dome.userData.finishOnly = true; dome.name = 'finish-sky';
  // ---- the endless ground: the same ground as a height grid painted all grass, so mounds, lawns and a grid's surround blend into it ----
  // Its points are kept in world places (the mesh never moves across the land), so the pattern stays put when the camera moves.
  const disc = new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), unit = Float32Array.from(disc.attributes.position.array);
  const grass = new THREE.Color(MATERIAL_COLOURS[MATERIALS.indexOf('grass')]), paint = new Float32Array(unit.length);
  for (let i = 0; i < paint.length; i += 3) paint.set([grass.r, grass.g, grass.b], i);
  disc.setAttribute('color', new THREE.BufferAttribute(paint, 3));
  const land = new THREE.Mesh(disc);
  land.receiveShadow = true; land.raycast = () => {}; land.userData.finishOnly = true; land.name = 'finish-ground';
  const weather = { uWet: { value: 0 }, uSnow: { value: 0 } }, grounds = new Map();   // one material per level
  function groundMaterial(level) {
    let material = grounds.get(level);
    if (material) return material;
    material = surfaceMaterial(THREE, { colour: '#ffffff', roughness: 0.95, kind: 'ground' }, { level, vertexColors: true, instanced: false, sway: false }).material;
    const own = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material), ownKey = Object.hasOwn(material, 'customProgramCacheKey') ? key() : '';
    material.onBeforeCompile = (shader, r) => { own.call(material, shader, r); wetSnowShader(shader, weather); };
    material.customProgramCacheKey = () => `weather-ground|${ownKey}`;
    material.userData.weather = true;   // it has the rain and snow tint already
    Object.assign(material, { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
    grounds.set(level, material);
    return material;
  }
  let laid = '';
  function lay(x, z, radius) {
    const key = `${x} ${z} ${radius}`;
    if (key === laid) return;
    laid = key;
    const at = disc.attributes.position;
    for (let i = 0; i < at.count; i++) at.setXYZ(i, x + unit[i * 3] * radius, 0, z + unit[i * 3 + 2] * radius);
    at.needsUpdate = true;
    disc.computeBoundingSphere();
  }

  // the sky light: the dome's own colours, blurred once per change of sky
  let pmrem = null, envTarget = null, envKey = '';
  let photoTarget = null, photoFrom = null;   // the sky light made from a sky photo (./sky-photo.js): its picture, not the drawn dome's
  const envScene = new THREE.Scene(), envDome = new THREE.Mesh(dome.geometry, dome.material);
  envDome.frustumCulled = false; envScene.add(envDome);
  function environment(colours) {
    // greyer than the sky that is seen: pure sky blue would paint every shaded wall blue
    const soft = (c) => { const g = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15; return mix(c, [g * 1.06, g, g * 0.96], 0.55); };
    colours = { ...colours, horizon: soft(colours.horizon), zenith: soft(colours.zenith), cloud: soft(colours.cloud), land: colours.land.map((v) => v * 1.5) }; // light thrown back up from the ground
    const key = JSON.stringify([colours.horizon, colours.zenith, colours.land, colours.cover].map((v) => (Array.isArray(v) ? v.map((x) => Math.round(x * 200)) : v)));
    if (key === envKey && envTarget) return envTarget.texture;
    envKey = key;
    pmrem ||= new THREE.PMREMGenerator(renderer);
    envTarget?.dispose();
    setDome(colours, null, false);       // no sun disc in the sky light: the sun lamp already lights that side
    envDome.scale.setScalar(10);
    envTarget = pmrem.fromScene(envScene, 0, 0.1, 100);
    return envTarget.texture;
  }
  function photoEnvironment(texture) {
    if (texture !== photoFrom) {
      pmrem ||= new THREE.PMREMGenerator(renderer);
      photoTarget?.dispose();
      photoTarget = pmrem.fromEquirectangular(texture);   // the same size as the drawn sky's light, so no program is built again
      photoFrom = texture;
    }
    return photoTarget.texture;
  }
  function setDome(c, sunDir, disc) {
    const u = dome.material.uniforms;
    u.uHorizon.value.fromArray(c.horizon); u.uZenith.value.fromArray(c.zenith); u.uGround.value.fromArray(c.land); u.uCloud.value.fromArray(c.cloud); u.uSunColour.value.fromArray(c.sunColour);
    u.uCover.value = c.cover; u.uShift.value = c.shift; u.uLow.value = c.low; u.uSun.value = disc ? c.sun : 0;
    if (sunDir) u.uSunDir.value.fromArray(sunDir).normalize();
  }

  // The world's height grid if it has one, and how low its lowest thing reaches. Without a grid the endless ground lies under everything, under a wide
  // floor or a sea too: those end somewhere, and beyond their edge there would be nothing lit.
  const boxes = new WeakMap(), box = new THREE.Box3();
  function measure(object) {
    let m = boxes.get(object);
    if (!m) {
      let low = 0;
      const parts = [];   // where each thing stands and how low it reaches
      object.updateWorldMatrix(true, true);
      for (const child of object.children) {
        if (child.userData.footing) continue;   // the walls of a map building go on below the ground on purpose (worlddraw.mjs)
        box.setFromObject(child);
        if (box.isEmpty()) continue;
        low = Math.min(low, box.min.y);
        parts.push({ x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2, y: box.min.y });
      }
      boxes.set(object, (m = { low, parts }));
    }
    return m;
  }
  function groundOf(scene) {
    let grid = null, low = 0;
    for (const o of scene.children) {
      if (o.userData.ground) grid = o;
      else if (o.isGroup && !o.userData.helper && o.children.length) low = Math.min(low, measure(o).low);
    }
    return { grid, low: Math.max(-20, low) };
  }

  // ---- the land around a world's own height grid: the grid's own material (so pattern, rain and snow carry on over the edge), its main paint ----
  let around = null, aroundKey = '';
  const mainPaint = (colours) => {
    const count = new Map();
    let best = null;
    for (let i = 0; i < colours.length; i += 3) {
      const key = `${colours[i]},${colours[i + 1]},${colours[i + 2]}`, at = count.get(key) ?? { n: 0, i };
      at.n++; count.set(key, at);
      if (!best || at.n > best.n) best = at;
    }
    return [colours[best.i], colours[best.i + 1], colours[best.i + 2]];
  };
  // a little below the grid's lowest edge, and under anything that stands beside the grid
  function levelFor(scene, grid) {
    const points = gridPositions(grid.geometry), n = Math.round(Math.sqrt(points.length / 3));
    let low = Infinity;
    for (let i = 0; i < n; i++) for (const p of [i, (n - 1) * n + i, i * n, i * n + n - 1]) low = Math.min(low, points[p * 3 + 1]);
    low += grid.position.y;
    const x0 = points[0] + grid.position.x, z0 = points[2] + grid.position.z, x1 = points[(n * n - 1) * 3] + grid.position.x, z1 = points[(n * n - 1) * 3 + 2] + grid.position.z;
    for (const o of scene.children) {
      if (!o.isGroup || o.userData.helper) continue;
      for (const b of measure(o).parts) if (b.x < x0 || b.x > x1 || b.z < z0 || b.z > z1) low = Math.min(low, b.y);
    }
    return Math.max(low, -20) - 0.05;
  }
  function surround(scene, grid, far) {
    const colours = grid.geometry.attributes.color?.array;
    if (!colours || grid.material.wireframe) return null;   // a captured scan's stand-in ground is a wire: left as it is
    const level = levelFor(scene, grid), key = `${grid.geometry.uuid} ${level} ${far}`;
    if (!around || key !== aroundKey) {
      const shape = surroundShape(gridPositions(grid.geometry), level - grid.position.y, far);
      if (!shape) return null;
      around?.geometry.dispose();
      const paint = mainPaint(colours), col = new Float32Array(shape.positions.length);
      for (let i = 0; i < col.length; i += 3) col.set(paint, i);
      shape.edge.forEach((p, j) => col.set(colours.subarray(p * 3, p * 3 + 3), j * 3));
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(shape.positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geometry.setIndex(shape.indices);
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      if (!around) { around = new THREE.Mesh(geometry); around.receiveShadow = true; around.raycast = () => {}; around.userData.finishOnly = true; around.name = 'finish-surround'; }
      around.geometry = geometry;
      aroundKey = key;
    }
    around.material = grid.material;
    around.position.copy(grid.position);
    return around;
  }

  const focus = new THREE.Vector3(), forward = new THREE.Vector3(), toSun = new THREE.Vector3(), right = new THREE.Vector3(), upv = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  // the point of the ground the camera looks at (else a point ahead of it)
  function focusOf(camera) {
    camera.updateMatrixWorld();
    camera.getWorldDirection(forward);
    const t = forward.y < -0.02 ? Math.min(-camera.position.y / forward.y, 200) : 20;
    focus.copy(camera.position).addScaledVector(forward, Math.max(t, 2));
    return { point: focus, distance: camera.position.distanceTo(focus) };
  }
  // Puts the sun's shadow box around that point. Moving it in whole texels keeps shadow edges from crawling.
  function fitShadow(sun, camera, direction, mapSize) {
    const { point, distance } = focusOf(camera), r = shadowRadiusFor(distance), texel = (2 * r) / mapSize;
    toSun.set(direction[0], Math.max(direction[1], 0.14), direction[2]).normalize();
    right.crossVectors(Y, toSun).normalize(); upv.crossVectors(toSun, right);
    const a = point.dot(right), b = point.dot(upv);
    point.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(upv, Math.round(b / texel) * texel - b);
    sun.position.copy(point).addScaledVector(toSun, r * 2 + 40);
    sun.target.position.copy(point); sun.target.updateMatrixWorld();
    const s = sun.shadow, cam = s.camera;
    if (s.mapSize.x !== mapSize) { s.mapSize.set(mapSize, mapSize); s.map?.dispose(); s.map = null; }
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 1; cam.far = r * 4 + 80; cam.updateProjectionMatrix();
    s.bias = -0.0002; s.normalBias = Math.max(0.02, texel * 1.5); s.radius = 4; s.intensity = 1;   // what still reaches a shaded spot is the sky light
  }

  // Meshes other modules add (imported models, carved rock) cast and catch shadows too.
  function shadowMeshes(scene) {
    scene.traverse((o) => {
      if (!o.isMesh || o.userData.rich || o.userData.finishOnly || o.userData.helper) return;
      const m = o.material;
      // a ceiling throws no shadow: the room under it would be left in the dark, and it cannot be seen from above anyway
      if (m?.isMeshStandardMaterial) { o.receiveShadow = true; o.castShadow = !o.userData.ceiling && castsShadow(m); }
    });
  }

  // Dresses `scene` for one drawing. Returns { exposure, sunDir, sunColour, screen: undo() }.
  function dress(scene, camera, { level }) {
    const sky = scene.userData.sky ?? { background: [0.42, 0.62, 0.92], elevationDeg: 60, direction: [0.3, 0.8, 0.5], sunColor: [1, 0.97, 0.9], sunIntensity: 1, weather: 'clear', amount: 1, hour: 12, fogDensity: 0.0005, ambient: [0.45, 0.55, 0.7] };
    const photo = scene.userData.skyPhoto ?? null;   // a sky photo is the backdrop (its own mesh), the sky light and the sun
    const colours = skyColours(THREE, sky), night = !photo && sky.elevationDeg <= 0;
    const sun = scene.children.find((o) => o.isDirectionalLight), hemi = scene.children.find((o) => o.isHemisphereLight);
    const saved = {
      background: scene.background, environment: scene.environment, envI: scene.environmentIntensity, envTurn: scene.environmentRotation.y, fog: scene.fog,
      sun: sun && { position: sun.position.clone(), target: sun.target.position.clone(), intensity: sun.intensity, color: sun.color.clone(), cast: sun.castShadow },
      hemi: hemi && { intensity: hemi.intensity, color: hemi.color.clone(), ground: hemi.groundColor.clone() },
    };
    const env = photo ? photoEnvironment(photo.light) : environment(colours);   // before the dome is set for the picture: it shares the dome's material
    const moon = night ? moonFor(sky) : null, direction = moon ? moon.direction : sky.direction;
    // seen past the end of the ground, the far land is lost in the haze: a line of grass green there looked like a wall behind it
    setDome({ ...colours, land: colours.horizon }, night ? moon.direction : sky.direction, !night);
    const far = camera.far || 1000;
    dome.position.copy(camera.position); dome.scale.setScalar(far * 0.9);
    if (!photo) scene.add(dome);
    const ground = groundOf(scene);
    if (photo?.ground) { /* the ground is the photo's own: none is drawn around the world */ }
    else if (!ground.grid) {
      land.material = groundMaterial(level);
      const falls = fallsFrom(sky);
      weather.uWet.value = falls === 'rain' ? amountOf(sky) : 0; weather.uSnow.value = falls === 'snow' ? amountOf(sky) : 0;
      lay(camera.position.x, camera.position.z, far * 0.85);
      land.position.y = ground.low - 0.03;
      scene.add(land);
    }
    const beside = ground.grid && !photo?.ground ? surround(scene, ground.grid, Math.min(20000, 900 / (sky.air ?? 1))) : null;   // thinner haze: the land must reach further before it is lost in it
    if (beside) scene.add(beside);
    scene.background = null;
    scene.environment = env;
    scene.environmentIntensity = night ? 1.8 : photo ? 1 : 0.85;
    // the haze never touches the photo's mesh; on the photo's own ground only real weather hazes the things.
    // sky.air: thinner haze over ground with a long view (src/sky.mjs)
    const air = 0.0022 * (sky.air ?? 1);
    const haze = !photo ? Math.max(sky.fogDensity ?? 0, 0) + air : photo.ground ? (photo.clear ? 0 : sky.fogDensity) : (photo.clear ? 0 : sky.fogDensity) + air;
    scene.fog = new THREE.FogExp2(new THREE.Color().fromArray(photo ? photo.horizon : colours.horizon), haze);
    if (photo) scene.environmentRotation.y = photo.turn;
    if (hemi) {
      const dark = nightShare(sky.elevationDeg);
      hemi.intensity = photo ? 0 : saved.hemi.intensity * 0.5;   // the sky light above does much of its work (all of it, from a photo)
      if (dark > 0) {
        // the moon fill takes over from the day's ambient as the sun goes down; the weather and the Lighting page still dim it
        const fill = MOON_FILL * (sky.lightMultiplier ?? 1), total = hemi.intensity * (1 - dark) + fill * dark, share = (fill * dark) / total;
        hemi.color.lerp(new THREE.Color(...MOON_SKY), share); hemi.groundColor.lerp(new THREE.Color(...MOON_GROUND), share);
        hemi.intensity = total;
      }
    }
    if (sun) {
      if (moon) { sun.color.setRGB(...moon.colour); sun.intensity = moon.intensity; } else sun.intensity = saved.sun.intensity * 1.15;
      sun.castShadow = true;   // always: switching the shadow off in the half-dark changed the lights three.js builds shader programs for, and every lit program was built again there
      fitShadow(sun, camera, direction, level === 'best' ? 4096 : 2048);
    }
    shadowMeshes(scene);
    return {
      exposure: photo ? photo.exposure : exposureFor(sky.elevationDeg), sunDir: [...direction], sunColour: [...(sky.sunColor ?? [1, 1, 1])], ground: photo?.ground ? 'photo' : ground.grid ? 'own' : 'endless',
      undo() {
        scene.remove(dome); scene.remove(land); if (beside) scene.remove(beside);
        scene.background = saved.background; scene.environment = saved.environment; scene.environmentIntensity = saved.envI; scene.environmentRotation.y = saved.envTurn; scene.fog = saved.fog;
        if (hemi) { hemi.intensity = saved.hemi.intensity; hemi.color.copy(saved.hemi.color); hemi.groundColor.copy(saved.hemi.ground); }
        if (sun) {
          sun.position.copy(saved.sun.position); sun.target.position.copy(saved.sun.target); sun.target.updateMatrixWorld();
          sun.intensity = saved.sun.intensity; sun.color.copy(saved.sun.color); sun.castShadow = saved.sun.cast;
        }
      },
    };
  }
  return {
    dress,
    dispose() { around?.geometry.dispose(); around = null; envTarget?.dispose(); envTarget = null; envKey = ''; photoTarget?.dispose(); photoTarget = null; photoFrom = null; pmrem?.dispose(); pmrem = null; dome.geometry.dispose(); dome.material.dispose(); disc.dispose(); for (const m of grounds.values()) m.dispose(); grounds.clear(); },
  };
}
