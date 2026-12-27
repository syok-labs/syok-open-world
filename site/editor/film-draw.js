// Film picture (browser layer): draws one frame of the film onto a canvas. The preview and the export both use this one function, so what is seen is what is saved.
// The one difference: guide notes (timeline.mjs) are drawn only when the preview asks for them, with a dashed outline. Anything saved leaves `guides` off.
import { picturesAt, fitBox, wrapText } from './src/timeline.mjs';
import { AI_LINE } from './src/aimark.mjs';

function drawTitle(g, film, it, guide) {
  const size = film.height * it.size / 100, gap = size * 1.25;
  g.font = `600 ${size}px ${it.font}, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const lines = wrapText(it.text, film.width * 0.9, (t) => g.measureText(t).width);
  const x = film.width * it.x / 100, top = film.height * it.y / 100 - gap * (lines.length - 1) / 2;
  const w = Math.max(...lines.map((t) => g.measureText(t).width)) + size, h = gap * lines.length + size * 0.4, boxTop = top - gap / 2 - size * 0.2;
  if (it.backing) { g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x - w / 2, boxTop, w, h); }
  g.fillStyle = it.color;
  lines.forEach((t, i) => g.fillText(t, x, top + i * gap));
  if (!guide) return;
  g.save(); g.strokeStyle = GUIDE_COLOUR; g.lineWidth = Math.max(2, film.height / 180); g.setLineDash([film.height / 40, film.height / 60]); g.strokeRect(x - w / 2, boxTop, w, h); g.restore();
}

const GUIDE_COLOUR = '#ffd400';

// pictureOf(item, time) gives { source, width, height } for a video or a picture, or null when there is nothing to show yet.
export function drawFrame(g, film, frame, pictureOf, { guides = false, line = false } = {}) {
  g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, film.width, film.height);
  for (const { item, opacity, time, guide } of picturesAt(film, frame, { guides })) {
    g.globalAlpha = opacity;
    if (item.kind === 'title') { drawTitle(g, film, item, guide); continue; }
    const p = pictureOf(item, time); if (!p) continue;
    const b = fitBox(film, item, p.width, p.height);
    g.drawImage(p.source, b.x, b.y, b.width, b.height);
  }
  g.globalAlpha = 1;
  if (line) drawAiLine(g, film.width, film.height);
}
// "Made with AI" in the bottom right corner, when the person asked for it.
export function drawAiLine(g, width, height) {
  const size = Math.max(12, Math.round(height / 32)), pad = Math.round(size / 2);
  g.save(); g.font = `600 ${size}px Inter, sans-serif`; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
  const w = g.measureText(AI_LINE).width;
  g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(width - w - pad * 3, height - size - pad * 3, w + pad * 2, size + pad * 2);
  g.fillStyle = '#fff'; g.fillText(AI_LINE, width - pad * 2, height - pad * 2);
  g.restore();
}
export const loadFonts = (film) => Promise.all([...new Set(film.items.filter((i) => i.kind === 'title').map((i) => i.font))].map((f) => document.fonts.load(`600 40px ${f}`).catch(() => {})));
