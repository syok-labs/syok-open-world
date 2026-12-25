// Scene Builder package P4: camera feel (follow, handheld, gimbal).
// Seam stub: it marks its box as mounted and draws nothing.
import { RIG_MODES } from './src/camrig.mjs';

// mountCamrigPanel({ app, say }): mounts into #camrig-panel.
export function mountCamrigPanel() {
  const root = document.getElementById('camrig-panel');
  if (root) root.dataset.mounted = 'true';
  return { modes: RIG_MODES };
}
