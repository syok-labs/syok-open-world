// The "Relief" view setting (browser layer): shades the ground by height and slope, draws contour lines and shows a small key. View only: what it
// draws is put into the scene just before the viewport is drawn and taken out again right after, so recordings, pictures, film frames, exports and
// the other views never meet it, and the world is never touched. The numbers are in ./src/relief.mjs.
import { gridPositions } from './src/terrain.mjs';
import * as THREE from 'three';
import { reliefStats, reliefColours, contourStep, contourSegments, reliefKeyText, STOPS } from './src/relief.mjs';

export function mountReliefView({ scene }) {
  const key = document.getElementById('relief-key'), words = document.getElementById('relief-key-text'), bar = document.getElementById('relief-key-bar');
  if (!key || !words || !bar) return null;
  bar.style.background = `linear-gradient(90deg, ${STOPS.map((c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`).join(', ')})`;
  // Two materials made once and never let go, so their shader programs are built once. No light, fog or time of day: the shade is in the colours.
  const paint = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });
  const ink = new THREE.LineBasicMaterial({ color: 0x4a3b2c, fog: false, toneMapped: false });
  const holder = [new THREE.Mesh(new THREE.BufferGeometry(), paint), new THREE.LineSegments(new THREE.BufferGeometry(), ink)];
  const [face, lines] = holder;
  face.renderOrder = -1;   // drawn before the things standing on the ground, so a road or pond lying level with it stays on top
  for (const o of holder) { o.userData.helper = true; o.userData.viewTool = true; o.raycast = () => {}; }
  let on = false, seen = null, stats = null, shown = '', lift = 0;

  const say = (ground, y) => {
    const g = ground && { ...ground, min: ground.min + y, max: ground.max + y };
    const text = reliefKeyText(g);
    if (text !== shown) { words.textContent = shown = text; }
    bar.hidden = !g || g.flat;
  };
  // Works the colours and lines out again only when the ground that is drawn has changed.
  function sync(ground) {
    if (seen === ground.geometry) return;
    seen = ground.geometry;
    const p = gridPositions(seen), size = Math.round(Math.sqrt(p.length / 3)), heights = new Array(size * size);
    for (let k = 0; k < heights.length; k++) heights[k] = p[k * 3 + 1];
    const grid = { size, cell: p[3] - p[0], heights };
    const found = reliefStats(heights);
    stats = { ...found, step: contourStep(found.max - found.min) };
    const colours = reliefColours(grid), c = new THREE.Color();
    for (let i = 0; i < colours.length; i += 3) { c.setRGB(colours[i], colours[i + 1], colours[i + 2], THREE.SRGBColorSpace); colours[i] = c.r; colours[i + 1] = c.g; colours[i + 2] = c.b; }
    face.geometry.dispose(); lines.geometry.dispose();
    face.geometry = new THREE.BufferGeometry();
    face.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3));
    face.geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    const index = [];   // the plain grid's two triangles a square (the drawn ground may have more along its paint borders)
    for (let j = 0; j < size - 1; j++) for (let i = 0; i < size - 1; i++) { const a = j * size + i; index.push(a, a + size, a + 1, a + 1, a + size, a + size + 1); }
    face.geometry.setIndex(index);
    lines.geometry = new THREE.BufferGeometry();
    lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(contourSegments(grid, stats.step), 3));
    lift = Math.max(0.03, grid.cell * 0.02);   // the lines lie just above the ground, so they are not lost in it
  }

  return {
    set(next) { on = !!next; key.hidden = !on; },
    // Draws one frame of the viewport through `draw`. With relief off (or `plain`, for "Show original") it only calls draw.
    around(draw, { plain = false } = {}) {
      key.hidden = !on || plain;
      if (!on || plain) return draw();
      const ground = scene.children.find((o) => o.isMesh && o.userData.ground);
      // a scanned place's stand-in ground is a wire net so the scan shows through: it is left alone
      if (!ground || ground.material.wireframe) { say(null, 0); return draw(); }
      sync(ground);
      const y = ground.position.y;
      say(stats, y);
      face.position.copy(ground.position);
      lines.position.set(ground.position.x, y + lift, ground.position.z);
      const grass = scene.children.filter((o) => o.userData.groundExtras && o.visible);   // tufts and pebbles would speckle the colours
      for (const o of grass) o.visible = false;
      scene.add(face, lines);
      try { return draw(); } finally { scene.remove(face, lines); for (const o of grass) o.visible = true; }
    },
  };
}
