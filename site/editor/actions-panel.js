// Scene Builder package P1: people, roles and action rows.
// Seam stub: it marks its box as mounted and draws nothing.
import { actionRows } from './src/actions.mjs';

// mountActionsPanel({ app, say }): mounts into #actions-panel.
export function mountActionsPanel() {
  const root = document.getElementById('actions-panel');
  if (root) root.dataset.mounted = 'true';
  return { rows: actionRows };
}
