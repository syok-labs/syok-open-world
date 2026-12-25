// Film picture (browser layer): draws one frame of the film onto a canvas. The preview and the export both use this one function, so what is seen is what is saved.
import { picturesAt, fitBox, wrapText } from './src/timeline.mjs';

function drawTitle(g, film, it) {
  const size = film.height * it.size / 100, gap = size * 1.25;
  g.font = `600 ${size}px ${it.font}, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const lines = wrapText(it.text, film.width * 0.9, (t) => g.measureText(t).width);
  const x = film.width * it.x / 100, top = film.height * it.y / 100 - gap * (lines.length - 1) / 2;
  if (it.backing) {
    const w = Math.max(...lines.map((t) => g.measureText(t).width)) + size, h = gap * lines.length + size * 0.4;
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x - w / 2, top - gap / 2 - size * 0.2, w, h);
  }
  g.fillStyle = it.color;
  lines.forEach((t, i) => g.fillText(t, x, top + i * gap));
}

// pictureOf(item, time) gives { source, width, height } for a video or a picture, or null when there is nothing to show yet.
export function drawFrame(g, film, frame, pictureOf) {
  g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, film.width, film.height);
  for (const { item, opacity, time } of picturesAt(film, frame)) {
    g.globalAlpha = opacity;
    if (item.kind === 'title') { drawTitle(g, film, item); continue; }
    const p = pictureOf(item, time); if (!p) continue;
    const b = fitBox(film, item, p.width, p.height);
    g.drawImage(p.source, b.x, b.y, b.width, b.height);
  }
  g.globalAlpha = 1;
}
export const loadFonts = (film) => Promise.all([...new Set(film.items.filter((i) => i.kind === 'title').map((i) => i.font))].map((f) => document.fonts.load(`600 40px ${f}`).catch(() => {})));
