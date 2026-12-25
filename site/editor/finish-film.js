// The Look's own picture passes: glow around bright things (order 50, `best`), film colours (order 60) and the last step that turns light into the
// colours of the screen (order 100). Both of the first two work on light before that step.
import { registerPass } from './finish.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

registerPass({
  id: 'glow', order: 50, levels: ['best'],
  make(THREE, { width, height }) { return { pass: new UnrealBloomPass(new THREE.Vector2(width, height), 0.35, 0.45, 1.6) }; }, // strength, spread, brightness it starts at
});

// Warm highlights, cool shadows, a little contrast around middle grey and soft dark corners. The style 'natural' leaves this out.
const FILM = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
void main() {
  vec4 t = texture2D(tDiffuse, vUv);
  float light = dot(t.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 c = t.rgb * mix(vec3(0.90, 0.98, 1.12), vec3(1.07, 1.0, 0.91), smoothstep(0.04, 0.55, light));
  c = 0.18 * pow(max(c, 0.0) / 0.18, vec3(1.08));
  vec2 d = vUv - 0.5;
  c *= 1.0 - 0.28 * smoothstep(0.4, 0.75, length(d));
  gl_FragColor = vec4(c, t.a);
}`,
};
registerPass({
  id: 'film-colours', order: 60, levels: ['good', 'best'],
  make() { const pass = new ShaderPass(FILM); return { pass, update(scene, camera, env) { pass.enabled = env.style === 'film'; } }; },
});

registerPass({ id: 'output', order: 100, levels: ['good', 'best'], make() { return { pass: new OutputPass() }; } });
