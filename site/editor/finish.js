// The Look, browser side: one drawing pipeline per renderer. It decides the level to draw at (./src/finish.mjs) and draws the picture.
//   createFinish(THREE, renderer) -> { render(scene, camera, { time, recording, shot }), setSize(w, h), setFinish({ style, level }),
//                                      level(), recordLevel(), device(), dispose() }
//   registerPass({ id, order, levels: ['best'], make(THREE, ctx) -> { pass, update?(scene, camera, env) } })   picture passes; ./finish-passes.js lists them
// At level 'plain', render(scene, camera) is exactly renderer.render(scene, camera). Nothing here touches the network.
import { levelFor, isSoftwareRenderer, DEFAULT_STYLE, LEVELS, QUALITIES, LEVEL_KEY, QUALITY_KEY } from './src/finish.mjs';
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

export function createFinish(THREE, renderer) {
  const device = deviceOf(renderer);
  let style = DEFAULT_STYLE, level = 'plain';
  const size = { width: 0, height: 0 };
  const decide = (recording) => {
    if (style === 'plain') return 'plain';
    if (forced) return forced;
    const q = stored(QUALITY_KEY);
    return levelFor({ style, quality: QUALITIES.includes(q) ? q : 'auto', software: device.software, recording });
  };
  // the Scene Builder view says on the page what it draws with (tests read it)
  const show = () => { const host = renderer.domElement.closest?.('#viewport'); if (host) { host.dataset.finishLevel = level; host.dataset.finishStyle = style; } };
  return {
    setFinish(next = {}) { if (next.style) style = next.style; level = next.level ?? decide(false); show(); return level; },
    level: () => level,
    recordLevel: () => decide(true),
    device: () => ({ ...device }),
    setSize(width, height) { size.width = width; size.height = height; },
    render(scene, camera) { renderer.render(scene, camera); },
    dispose() {},
  };
}
