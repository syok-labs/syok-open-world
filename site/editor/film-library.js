// What the Film step may pick from the Library (browser layer): videos, pictures and their files, as kept by clip-keeper.js. Reading never creates
// the browser's clip database. Nothing is sent from here.
import { loadLibrary } from './src/library.mjs';
import { listClips, getClipFile } from './clipstore.js';

// -> { videos: [{ id, title, tags, clip }], pictures: [...] }, newest first. id is the Library record id; clip is the clip record.
export async function libraryChoices(store) {
  const [lib, files] = await Promise.all([loadLibrary(store).catch(() => ({ items: [] })), listClips().catch(() => [])]);
  const byId = new Map(files.map((f) => [f.id, f]));
  const all = lib.items.filter((i) => byId.has(i.clip)).map((i) => ({ id: i.id, title: i.title, tags: i.tags ?? [], clip: byId.get(i.clip) })).reverse();
  return { videos: all.filter((c) => c.clip.kind === 'video' && !c.tags.includes('depth')), pictures: all.filter((c) => c.clip.kind === 'image') };
}
export const libraryFile = (clipId) => getClipFile(clipId);
