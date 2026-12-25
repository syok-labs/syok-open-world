// Scene Builder package P2: the director stage of the words box.
// Seam stub: it marks its box as mounted and draws nothing.
import { wants } from './src/director.mjs';

// mountDirectorPanel({ app, say, nlCtl }): mounts into #director-panel and returns the words controller the page uses.
// A later version wraps submit() so that sentences wants() accepts go to the director; it keeps subscribe, listen and voiceSupported.
export function mountDirectorPanel({ nlCtl }) {
  const root = document.getElementById('director-panel');
  if (root) root.dataset.mounted = 'true';
  void wants;
  return nlCtl;
}
