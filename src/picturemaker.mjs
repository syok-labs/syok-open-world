// Picture Maker: the pure rules. Builds the body for the router's /v1/qwen/image route, the cost estimate shown before anything is sent,
// reads the answer, and keeps the recent results list. Pure: no DOM, no network, no storage calls of its own.
import { addItem, MAX_TITLE, MAX_NOTE, MAX_SOURCE } from './library.mjs';

export const ROUTE = '/v1/qwen/image';
export const STATUS_ROUTE = '/v1/qwen/status';
export const MODEL = 'qwen-image-2.0';
// Alibaba Model Studio, Singapore (International), from the qwen-image-2.0 page on alibabacloud.com/help. Set to null if it cannot be confirmed.
export const PRICE = Object.freeze({ usd: 0.035, pageDate: '4 December 2026', checked: '25 December 2026' });
export const ASPECTS = Object.freeze({ '1:1': '1328*1328', '16:9': '1664*928', '9:16': '928*1664', '4:3': '1472*1104', '3:4': '1104*1472' });
export const DEFAULT_ASPECT = '16:9';
export const COUNTS = Object.freeze([1, 2, 3, 4]);
export const MAX_REFS = 3;
export const MAX_PROMPT = 3000;   // the route cuts anything longer
export const LIGHT_PHRASE = 'Cinematic film lighting, soft warm key light, gentle haze and deep shadows.';
export const promptLimit = (filmLight) => MAX_PROMPT - (filmLight ? LIGHT_PHRASE.length + 2 : 0);
export const RESULTS_KEY = 'picture-maker:results';
export const MAX_RESULTS = 40;
export const LINK_LIFE_MS = 24 * 60 * 60 * 1000;   // Alibaba keeps a result link for about a day

export const EXAMPLES = Object.freeze([
  { title: 'Night market by a river', text: 'Lantern-lit stalls along a stone quay, awnings, steam from food carts and boats tied up below' },
  { title: 'Hillside tea house', text: 'A small timber tea house on a terraced slope with sliding doors, a veranda and mist in the valley' },
  { title: 'Workshop in a lighthouse', text: 'A round workshop inside an old lighthouse: curved benches, tools on the wall and a stair up the middle' },
  { title: 'Rooftop garden in the rain', text: 'Raised beds and a glass shed on a city roof, wet paving, string lights and towers behind' },
]);

export function finalPrompt(text, filmLight) {
  const base = String(text ?? '').trim().slice(0, promptLimit(filmLight));
  if (!base) return '';
  return filmLight ? `${/[.!?]$/.test(base) ? base : `${base}.`} ${LIGHT_PHRASE}` : base;
}

const isRef = (x) => typeof x === 'string' && (x.startsWith('https:') || x.startsWith('data:image/'));

// One call makes one picture. With reference pictures the router edits them and ignores size and promptExtend, so they are not sent.
export function buildBody({ prompt, aspect = DEFAULT_ASPECT, improve = false, filmLight = false, refs = [] }) {
  const text = finalPrompt(prompt, filmLight);
  if (!text) throw new Error('Describe a place first.');
  const images = refs.filter(isRef).slice(0, MAX_REFS);
  if (images.length) return { prompt: text, model: MODEL, images };
  return { prompt: text, model: MODEL, size: ASPECTS[aspect] ?? ASPECTS[DEFAULT_ASPECT], promptExtend: improve === true };
}

const usd = (v) => `US$${v.toFixed(3).replace(/0$/, '')}`;
export function estimateText(count, price = PRICE) {
  const n = COUNTS.includes(count) ? count : 1;
  const what = `${n} picture${n > 1 ? 's' : ''}`;
  if (!price) return `${what}: price not confirmed. Alibaba charges your own account; look at its pricing page before you send.`;
  return `${what} x ${usd(price.usd)} = about ${usd(price.usd * n)} (estimate, not a bill). ${MODEL}, Singapore (International) price on Alibaba's page dated ${price.pageDate}, read ${price.checked}. A free allowance on your account may cover it.`;
}

// Answer of the route -> the picture's address (always https). Anything else is an error.
export function parseAnswer(answer) {
  let u = null;
  try { u = new URL(answer && typeof answer.url === 'string' ? answer.url : ''); } catch { u = null; }
  if (u && u.protocol === 'http:' && u.hostname.endsWith('.aliyuncs.com')) u.protocol = 'https:';
  if (!u || u.protocol !== 'https:') throw new Error('The router did not return a picture.');
  return u.href;
}

export function errorText(e) {
  const m = e && typeof e.message === 'string' ? e.message : '';
  if (m === 'no_key') return 'Add your Qwen (Alibaba Model Studio) key in your Syok account first.';
  return m || 'The router did not answer. Check your connection and try again.';
}

// ---- recent results, kept in this browser until their links run out ----
const goodRow = (r) => r && typeof r.url === 'string' && r.url.startsWith('https:') && typeof r.prompt === 'string' && typeof r.at === 'string' && !Number.isNaN(Date.parse(r.at));
export function parseResults(text, now = Date.now()) {
  let rows; try { rows = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  return rows.filter((r) => goodRow(r) && now - Date.parse(r.at) < LINK_LIFE_MS).slice(0, MAX_RESULTS);
}
export const addResult = (rows, row) => [row, ...rows].slice(0, MAX_RESULTS);
export const serializeResults = (rows) => JSON.stringify(rows);

export function fileName(row) {
  const slug = row.prompt.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return `${slug || 'picture'}.png`;
}

// A Library record holds text only: the name, the prompt and the link. Returns { library, id } like addItem.
export function libraryAdd(lib, row, now = new Date()) {
  const line = 'Picture Maker. The link works for about 24 hours.';
  const note = `${line} Prompt: ${row.prompt}`.slice(0, MAX_NOTE);
  const source = row.url.length <= MAX_SOURCE ? row.url : `Picture Maker, ${fileName(row)}`;
  return addItem(lib, { type: 'reference', title: row.prompt.trim().slice(0, MAX_TITLE).trim() || 'Picture', note, source, tags: ['picture'] }, now);
}
