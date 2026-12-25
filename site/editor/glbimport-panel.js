// Scene Builder package P5: import a GLB model and draw it in the scene.
// Seam stub: it marks its box as mounted and draws nothing.
import { isModelItem } from './src/glbimport.mjs';

// mountGlbimportPanel({ app, scene, camera, renderer, host, say, invalidate }): mounts into #glbimport-panel.
// pick(raycaster) returns { id, distance } of the nearest imported model under the pointer, or null.
export function mountGlbimportPanel() {
  const root = document.getElementById('glbimport-panel');
  if (root) root.dataset.mounted = 'true';
  return { pick: () => null, isModelItem };
}
