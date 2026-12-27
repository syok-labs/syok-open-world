// Moving pictures for the sample effect tiles. Each sample is played once by the real effect player on a small canvas of its own, its
// frames are kept, and the tile then shows them in turn, so nothing extra is drawn in 3D while the box is open.
import * as THREE from 'three';

const W = 192, H = 144, FRAMES = 24;
// where each sample is seen from: [camera position, the point looked at]
const VIEWS = { efk_laser1: [[9, 4, 7], [0, 1, 0]], efk_laser2: [[9, 4, 7], [0, 1, 0]], efk_ring1: [[0, 3.2, 6], [0, 0.6, 0]] };

export function createSampleShots({ player }) {
  const kept = new Map();   // effect id -> [canvas]
  let loading = null;
  return {
    frames: (id) => kept.get(id) ?? null,
    load(defs) {
      loading ??= (async () => {
        await new Promise((r) => setTimeout(r, 0));   // the press that asked for the pictures finishes and shows first
        const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
        renderer.setSize(W, H, false);
        renderer.setClearColor(0x7b8aa6, 1);   // a soft sky tone, so that light effects can be seen
        const camera = new THREE.PerspectiveCamera(45, W / H, 0.1, 200);
        try {
          for (const def of defs) {
            const item = { id: `thumb-${def.id}`, effect: def.id, position: [0, def.lift, 0], size: 1, start: 0, length: def.length, loop: false };
            await player.prepare(renderer, [item]);
            const [from, at] = VIEWS[def.id] ?? VIEWS.efk_ring1;
            camera.position.set(...from); camera.lookAt(...at); camera.updateMatrixWorld();
            const frames = [];
            for (let i = 0; i < FRAMES; i++) {
              renderer.clear();
              player.draw(renderer, camera, [item], () => ((i + 0.5) / FRAMES) * def.length, { count: false });
              const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
              c.getContext('2d').drawImage(renderer.domElement, 0, 0);
              frames.push(c);
              if (i % 6 === 5) await new Promise((r) => setTimeout(r, 0));
            }
            kept.set(def.id, frames);
          }
        } finally {
          player.release(renderer);
          renderer.dispose(); renderer.forceContextLoss();
        }
      })().catch(() => { loading = null; });   // the plain mark stays on the tile
      return loading;
    },
  };
}
