// Scene Builder package P3: side by side camera views and the automatic cut.
// Seam stub: it marks its box as mounted and draws nothing.
import { MAX_VIEWS } from './src/multicam.mjs';

// mountMulticamPanel({ app, scene, camera, renderer, host, say, invalidate }): mounts into #multicam-panel.
// While active() is true the page calls draw() instead of drawing its own view; draw() never runs while a clip is being recorded.
export function mountMulticamPanel() {
  const root = document.getElementById('multicam-panel');
  if (root) root.dataset.mounted = 'true';
  return { active: () => false, draw() {}, views: MAX_VIEWS };
}
