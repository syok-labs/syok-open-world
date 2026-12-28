// The Look, browser side: one drawing pipeline per renderer. It decides the level to draw at (./src/finish.mjs) and draws the picture.
//   createFinish(THREE, renderer) -> { render(scene, camera, { time, recording, shot }), setSize(w, h), setFinish({ style, level }),
//                                      pace(ms), level(), recordLevel(), device(), dispose() }
//   registerPass({ id, order, levels: ['best'], make(THREE, ctx) -> { pass, update?(scene, camera, env) } })   picture passes; ./finish-passes.js lists them
//     ctx: { renderer, width, height, level, style, scene, camera }   env: { style, level, time, recording, shot, width, height, sunDir, sunColour }
//     A pass reads the picture as linear light (brighter than 1 is allowed) from its read buffer. Orders: ambient occlusion 20, sun rays 30,
//     depth of field 40, glow 50, film colours 60, output 100. The same registered list is used by every renderer (view, recording, View Maker).
// At level 'plain', render(scene, camera) is exactly renderer.render(scene, camera): no shadow map, tone mapping, sky or ground, and the renderer is as
// it was before any other level. Nothing here touches the network.
import { levelFor, isSoftwareRenderer, createPace, pixelRatioFor, DEFAULT_STYLE, LEVELS, QUALITIES, LEVEL_KEY, QUALITY_KEY } from './src/finish.mjs';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { createSceneLook } from './finish-scene.js';
import './finish-passes.js';

var passes; // `var`, so that a pass module imported above may register before this line has run
export function registerPass(pass) { (passes ||= new Map()).set(pass.id, pass); }
export const passList = () => [...(passes?.values() ?? [])].sort((a, b) => a.order - b.order);

const stored = (key) => { try { return window.localStorage.getItem(key); } catch (e) { return null; } };
// The test switch: a level forced by ?finish=good in the address, or in this browser's storage. Read once, when the page starts.
const forced = [new URLSearchParams(window.location.search).get('finish'), stored(LEVEL_KEY)].find((v) => LEVELS.includes(v)) ?? null;

function deviceOf(renderer) {
  let name = '';
  try {
    const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  } catch (e) { name = ''; }
  return { renderer: name, software: isSoftwareRenderer(name) };
}

// The first pass: the scene is drawn into its own buffer (smooth edges, and its depth kept), then copied into the chain.
class SceneCopyPass extends Pass {
  constructor(THREE) {
    super();
    this.needsSwap = false;
    this.material = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms), vertexShader: CopyShader.vertexShader, fragmentShader: CopyShader.fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.quad = new FullScreenQuad(this.material);
    this.source = null;
  }
  render(renderer, writeBuffer, readBuffer) {
    this.material.uniforms.tDiffuse.value = this.source.texture;
    renderer.setRenderTarget(readBuffer);
    this.quad.render(renderer);
  }
  dispose() { this.material.dispose(); this.quad.dispose(); }
}

// ownsRatio false: a second pipeline on a canvas another one already sizes (the Multicam tiles), which must leave its pixel ratio alone.
export function createFinish(THREE, renderer, { ownsRatio = true } = {}) {
  const device = deviceOf(renderer), pace = createPace();
  let baseRatio = renderer.getPixelRatio();
  let style = DEFAULT_STYLE, level = 'plain';
  const quality = () => { const q = stored(QUALITY_KEY); return QUALITIES.includes(q) ? q : 'auto'; };
  const decide = (recording) => {
    if (style === 'plain') return 'plain';
    if (forced) return forced;
    const q = quality();
    if (!recording && q === 'auto' && !device.software && pace.level()) return pace.level();
    return levelFor({ style, quality: q, software: device.software, recording });
  };
  // the Scene Builder view says on the page what it draws with (tests read it)
  const host = () => renderer.domElement.closest?.('#viewport');
  const show = () => { const h = host(); if (h) { h.dataset.finishLevel = level; h.dataset.finishStyle = style; if (level === 'plain') delete h.dataset.finishGround; } };
  const size = new THREE.Vector2();
  function applyRatio() {
    if (!ownsRatio) return;
    const want = pixelRatioFor(level, baseRatio);
    if (renderer.getPixelRatio() === want) return;
    renderer.getSize(size); renderer.setPixelRatio(want); renderer.setSize(size.x, size.y, false);
  }

  // ---- the chain of passes, made on first use and again when the level or the list changes ----
  let chain = null, look = null, grabbing = null;   // grabbing: what pipe.grab asked to run inside the next drawing
  function drop() {
    if (!chain) return;
    for (const m of chain.made) m.pass.dispose?.();
    chain.composer.dispose(); chain.target.dispose();
    chain = null;
  }
  function chainFor(scene, camera, samples, fixed = null) {   // fixed: [w, h] when only a part of the canvas is drawn
    const w = fixed?.[0] ?? renderer.domElement.width, h = fixed?.[1] ?? renderer.domElement.height;
    const key = `${level} ${style} ${samples} ${passList().map((p) => p.id).join(',')}`;
    if (chain && chain.key !== key) drop();
    if (!chain) {
      const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples });
      target.depthTexture = new THREE.DepthTexture(w, h);
      const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType }));
      composer.setPixelRatio(1);
      const copy = new SceneCopyPass(THREE);
      copy.source = target;
      composer.addPass(copy);
      const ctx = { renderer, width: w, height: h, level, style, scene, camera };
      const made = passList().filter((p) => !p.levels || p.levels.includes(level)).map((p) => p.make(THREE, ctx));
      for (const m of made) composer.addPass(m.pass);
      chain = { key, target, composer, made: [{ pass: copy }, ...made], width: w, height: h };
    }
    if (chain.width !== w || chain.height !== h) { chain.width = w; chain.height = h; chain.target.setSize(w, h); chain.composer.setSize(w, h); }
    return chain;
  }

  // Shaders that write screen colours themselves (rain, fire) are told to write light instead while the chain is in use.
  function linear(scene, on) {
    for (const o of scene.children) { const u = o.material?.uniforms?.uLinear; if (u) u.value = on; }
  }

  function draw(scene, camera, info) {
    look ||= createSceneLook(THREE, renderer);
    // effects drawn after the scene (scene.userData.drawsAfter) would be lost in a multisampled buffer
    const c = chainFor(scene, camera, scene.userData.drawsAfter ? 0 : level === 'best' ? 4 : 2, info.size);
    const before = { tone: renderer.toneMapping, exposure: renderer.toneMappingExposure, shadows: renderer.shadowMap.enabled, type: renderer.shadowMap.type, target: renderer.getRenderTarget() };
    let dressed = null;
    try {
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
      dressed = look.dress(scene, camera, { level });
      linear(scene, 1);
      renderer.toneMapping = style === 'natural' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = dressed.exposure;
      renderer.setRenderTarget(c.target);
      renderer.render(scene, camera);
      if (grabbing) { const fn = grabbing; grabbing = null; fn({ THREE, scene, camera, renderer }); }   // fn catches its own errors (grab)
      const env = { style, level, time: info.time ?? 0, recording: !!info.recording, shot: info.shot ?? null, width: c.width, height: c.height, sunDir: dressed.sunDir, sunColour: dressed.sunColour, depthTexture: c.target.depthTexture };
      for (const m of c.made) m.update?.(scene, camera, env);
      // the same buffers in the same roles every frame, whatever the number of passes did last time
      c.composer.readBuffer = c.composer.renderTarget2; c.composer.writeBuffer = c.composer.renderTarget1;
      renderer.setRenderTarget(before.target);
      c.composer.render(0);
    } finally {
      linear(scene, 0);
      dressed?.undo();
      renderer.shadowMap.enabled = before.shadows; renderer.shadowMap.type = before.type;
      renderer.toneMapping = before.tone; renderer.toneMappingExposure = before.exposure;
      renderer.setRenderTarget(before.target);
    }
    const h = host(); if (h) h.dataset.finishGround = dressed.ground;
  }

  return {
    setFinish(next = {}) {
      if (next.style) style = next.style;
      level = next.level ?? decide(false);
      applyRatio(); show();
      return level;
    },
    // How long the last drawn frame took. Returns the new level when "Auto" changes it (the caller then draws the scene again), 'check' when the
    // caller must leave one frame undrawn and report it to paceIdle, else null.
    pace(ms, now) {
      if (forced || device.software || quality() !== 'auto') return null;
      return pace.sample(ms, level, now);
    },
    // How long the frame after an undrawn one took to come. Returns the new, lower level, or null when the browser was holding the page back.
    paceIdle(ms, now) {
      if (forced || device.software || quality() !== 'auto') return null;
      return pace.idle(ms, now);
    },
    // Whether drawn frames are to be timed: with the Look, and also at plain when it was "Auto" that switched the Look off (for another try).
    watching: () => level !== 'plain' || (!forced && !device.software && quality() === 'auto' && pace.level() === 'plain'),
    // True while the view should draw although nothing changed: "Auto" switched the Look off and a try to switch it back on is due.
    probing: (now) => !forced && !device.software && quality() === 'auto' && level === 'plain' && pace.wantsFrames(now),
    // Builds, without drawing anything, the shader programs this scene needs once its lamps switch (on at dusk, off at dawn): three.js builds
    // a program for each count of lights, and building them only at that moment stopped the view for about a second on a small graphics chip.
    // The lamp lights are switched for the length of this call only. Returns how many lamp lights were switched (0: nothing to do).
    // What warm() depends on: the programs alive now and the count of lamp lights. While this has not changed since the last warm() there is
    // nothing new to build, and the view skips the call (it takes about as long as a frame, so it is not made after every edit).
    warmKey(scene) {
      let lamps = 0;
      scene.traverse((o) => { if (o.isPointLight && o.parent?.userData?.lampRig) lamps++; });
      return `${level}|${renderer.info.programs?.length ?? 0}|${lamps}`;
    },
    warm(scene, camera) {
      if (level === 'plain') return 0;
      const lamps = [];
      scene.traverse((o) => { if (o.isPointLight && o.parent?.userData?.lampRig) lamps.push(o); });
      if (!lamps.length) return 0;
      look ||= createSceneLook(THREE, renderer);
      const c = chainFor(scene, camera, scene.userData.drawsAfter ? 0 : level === 'best' ? 4 : 2);
      const before = { tone: renderer.toneMapping, exposure: renderer.toneMappingExposure, shadows: renderer.shadowMap.enabled, type: renderer.shadowMap.type, target: renderer.getRenderTarget() };
      const was = lamps.map((l) => l.visible), on = !was[0];
      let dressed = null;
      try {
        renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
        dressed = look.dress(scene, camera, { level });
        renderer.toneMapping = style === 'natural' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
        renderer.setRenderTarget(c.target);
        for (const l of lamps) l.visible = on;
        renderer.compile(scene, camera);
        // and once more as the scene really is: three.js remembers the lights of the last call, and the next frame's shadows would be drawn for
        // the switched lamps (building two more programs at a moment nobody chose). Every program for the real state exists, so this builds nothing.
        lamps.forEach((l, i) => { l.visible = was[i]; });
        renderer.compile(scene, camera);
      } finally {
        lamps.forEach((l, i) => { l.visible = was[i]; });
        dressed?.undo();
        renderer.shadowMap.enabled = before.shadows; renderer.shadowMap.type = before.type;
        renderer.toneMapping = before.tone; renderer.toneMappingExposure = before.exposure;
        renderer.setRenderTarget(before.target);
      }
      return lamps.length;
    },
    level: () => level,
    recordLevel: () => decide(true),
    device: () => ({ ...device }),
    setSize() {}, // the chain follows the canvas by itself
    // The screen's pixel ratio changed (the browser was zoomed, or the window moved to another screen).
    rebase(ratio) {
      if (ratio === baseRatio) return;
      baseRatio = ratio; applyRatio();
    },
    render(scene, camera, info = {}) {
      // a captured splat draws its own screen colours: it is shown as it is
      if (level === 'plain' || scene.userData.splatShown?.()) { renderer.render(scene, camera); return; }
      draw(scene, camera, info);
    },
    // Runs fn({ THREE, scene, camera, renderer }) once, inside one drawing with the Look: while the sky, the ground, the lamps and
    // the sun are as they are drawn. At level 'plain' that one drawing is made at 'good' and the level is put back. The drawing is
    // finished and undone as always; an error of fn is thrown afterwards. Returns what fn returned.
    grab(scene, camera, fn, info = {}) {
      const was = level, h = host(), marked = h?.dataset.finishGround;
      let result, failed = null, ran = false;
      if (was === 'plain') level = 'good';
      grabbing = (page) => { ran = true; try { result = fn(page); } catch (error) { failed = { error }; } };
      try { draw(scene, camera, info); } finally {
        grabbing = null; level = was;
        if (was === 'plain') {   // the buffers made for this one drawing go, and the page says what it said before
          drop();
          if (h) { if (marked === undefined) delete h.dataset.finishGround; else h.dataset.finishGround = marked; }
        }
      }
      if (failed) throw failed.error;
      if (!ran) throw new Error('the view was not drawn');
      return result;
    },
    dispose() { drop(); look?.dispose(); look = null; },
  };
}
