// The "made with AI" mark for a file held by the page (browser layer). The bytes are worked on here; nothing is sent.
import { markAiBytes, readAiMark, MADE } from './src/aimark.mjs';

// The same file with the mark; the file itself, unchanged, when it cannot carry one.
export async function markAi(blob, kind = MADE) {
  try {
    const marked = markAiBytes(new Uint8Array(await blob.arrayBuffer()), kind);
    return marked ? new Blob([marked], { type: blob.type }) : blob;
  } catch { return blob; }
}
// The visible "Made with AI" line: one choice of this browser, used by the Film Editor and Picture Maker.
const LINE_KEY = 'syok-open-world:ai-line';
export const lineWanted = () => { try { return window.localStorage.getItem(LINE_KEY) === '1'; } catch { return false; } };
export const wantLine = (on) => { try { window.localStorage.setItem(LINE_KEY, on ? '1' : '0'); } catch { /* not remembered */ } };

export const aiMarkOf = async (blob) => { try { return readAiMark(new Uint8Array(await blob.arrayBuffer())); } catch { return ''; } };
