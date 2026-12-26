// How a flag or pennant is drawn: plain cloth that moves with the wind. Takes THREE as an argument, like worlddraw.mjs. No DOM, no clock,
// no random. The pole is the item's own upright axis. As with the plain flag: with no wind it stands as built; in wind it streams away from it
// (+x is east), whatever way the item is turned, and flaps. The time and the wind are handed to tick(), so a time always gives the same picture.
// The attribute `sway` is 0 at the pole and 1 at the far edge. Shadows and the depth pass would draw it at rest, so it casts no shadow.

const HEAD = `
uniform float uFlagTime;
uniform float uFlagWind;
attribute float sway;
// how far the cloth is turned about the pole
float flagTurn() {
  if (uFlagWind == 0.0) return 0.0;
  float hard = abs(uFlagWind), rot = atan(-modelMatrix[0].z, modelMatrix[0].x), t = uFlagTime, phase = modelMatrix[3].x * 0.37 + modelMatrix[3].z * 0.21;
  float flap = sqrt(hard) * (0.2 * sin(6.2832 * ((1.0 + hard) * t + phase)) + 0.07 * sin(6.2832 * (2.7 * t + phase * 3.0)));
  return (uFlagWind > 0.0 ? 0.0 : 3.14159265) - rot + flap;
}
// the running wave along the cloth; position.x is the distance from the pole
float flagPhase() { return position.x * 4.2 - uFlagTime * (5.0 + 6.0 * abs(uFlagWind)); }
float flagDeep() { return sway * abs(uFlagWind) * 0.17; }
vec3 flagYaw(vec3 v, float a) { return vec3(cos(a) * v.x + sin(a) * v.z, v.y, -sin(a) * v.x + cos(a) * v.z); }
`;

function swap(text, chunk, by) {
  if (!text.includes(chunk)) throw new Error(`flag surface: this three.js has no ${chunk}`);
  return text.replace(chunk, by);
}

export function flagSurface(THREE, spec) {
  const material = new THREE.MeshStandardMaterial({ color: spec.colour, roughness: spec.roughness ?? 0.9, metalness: 0, side: THREE.DoubleSide });
  const uniforms = { uFlagTime: { value: 0 }, uFlagWind: { value: 0 } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    let v = swap(shader.vertexShader, '#include <common>', `#include <common>${HEAD}`);
    v = swap(v, '#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  objectNormal.x -= objectNormal.z * flagDeep() * 4.2 * cos(flagPhase());   // so the light shows the folds
  objectNormal = flagYaw(normalize(objectNormal), flagTurn());`);
    shader.vertexShader = swap(v, '#include <begin_vertex>', `#include <begin_vertex>
  transformed.z += flagDeep() * sin(flagPhase());
  transformed.y += flagDeep() * 0.45 * sin(flagPhase() * 0.7 + 1.3) - sway * sway * 0.12 * (1.0 - abs(uFlagWind)) * step(0.001, abs(uFlagWind));   // a light wind lets the far end hang; none: as built
  transformed = flagYaw(transformed, flagTurn());`);
  };
  material.customProgramCacheKey = () => 'look-flag';
  material.userData.flagUniforms = uniforms;
  const tick = (time, env = {}) => {
    uniforms.uFlagTime.value = Number.isFinite(time) ? time : 0;
    uniforms.uFlagWind.value = Number.isFinite(env.wind) ? Math.max(-1, Math.min(1, env.wind)) : 0;
    tick.still = uniforms.uFlagWind.value === 0;   // nothing moves without wind, so the view need not be drawn again and again
  };
  // a sphere around the upright axis that holds the cloth whichever way it flies
  const bounds = (g) => {
    g.computeBoundingBox();
    const { min, max } = g.boundingBox, reach = Math.max(Math.abs(min.x), Math.abs(max.x), Math.abs(min.z), Math.abs(max.z)) * 1.15;
    return new THREE.Sphere(new THREE.Vector3(0, (min.y + max.y) / 2, 0), Math.hypot(reach, (max.y - min.y) / 2));
  };
  return { material, tick, bounds };
}
