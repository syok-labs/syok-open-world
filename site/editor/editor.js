// Browser layer of the editor core. The only file that touches three.js and the DOM.
// Not linked from the live page yet: call mountEditor(el) from a page that has an
// import map for "three" and "three/addons/" (same style as test/scene/index.html).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createStore } from '../../src/editor/store.mjs';
import { createSelection } from '../../src/editor/selection.mjs';
import { buildScene } from '../../src/editor/scene.mjs';
import { createWorld } from '../../src/world.mjs';

const GEOMETRY = {
  box: (s) => new THREE.BoxGeometry(...s),
  cylinder: (s) => new THREE.CylinderGeometry(s[0], s[0], s[1], 24),
  cone: (s) => new THREE.ConeGeometry(s[0], s[1], 24),
  sphere: (s) => new THREE.SphereGeometry(s[0], 24, 16),
  plane: (s) => new THREE.BoxGeometry(s[0], s[1], s[2]),
};

export function mountEditor(host, world = createWorld('Untitled')) {
  host.hidden = true; // stays hidden until the page shows it
  const store = createStore(world);
  const selection = createSelection();

  const bar = document.createElement('div');
  const undoBtn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Undo' });
  const redoBtn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Redo' });
  bar.append(undoBtn, redoBtn);
  const canvasHost = document.createElement('div');
  host.append(bar, canvasHost);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const W = () => host.clientWidth || 640, H = () => host.clientHeight || 360;
  renderer.setSize(W(), H());
  canvasHost.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101018);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.2));
  const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(3, 5, 4); scene.add(dl);
  const camera = new THREE.PerspectiveCamera(50, W() / H(), 0.1, 500);
  camera.position.set(12, 10, 16);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1, 0);

  let group = new THREE.Group(); scene.add(group);
  function rebuild() {
    selection.reconcile(store.getWorld());
    scene.remove(group);
    group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    group = new THREE.Group();
    for (const m of buildScene(store.getWorld(), selection.get()).meshes) {
      const mesh = new THREE.Mesh((GEOMETRY[m.type] ?? GEOMETRY.box)(m.size), new THREE.MeshStandardMaterial({ color: m.colour }));
      mesh.position.set(...m.position);
      mesh.rotation.set(...m.rotation);
      mesh.scale.set(...m.scale);
      mesh.userData = { layer: m.layer, id: m.id };
      group.add(mesh);
    }
    scene.add(group);
    undoBtn.disabled = !store.canUndo();
    redoBtn.disabled = !store.canRedo();
  }
  store.subscribe(rebuild);
  selection.subscribe(rebuild);
  undoBtn.addEventListener('click', () => store.undo());
  redoBtn.addEventListener('click', () => store.redo());

  // Click-to-select (a drag is an orbit, not a click).
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(group.children, false)[0];
    if (hit) selection.select(hit.object.userData.layer, hit.object.userData.id); else selection.clear();
  });

  let running = true;
  (function loop() { if (!running) return; controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop); })();
  rebuild();

  return {
    store, selection,
    show() { host.hidden = false; renderer.setSize(W(), H()); camera.aspect = W() / H(); camera.updateProjectionMatrix(); },
    destroy() { running = false; renderer.dispose(); host.replaceChildren(); },
  };
}
