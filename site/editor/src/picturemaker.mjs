// Picture Maker: the pure rules. Which engine makes the picture, the body sent to the router (/v1/media, or /v1/qwen/image for Alibaba),
// the cost estimate shown before anything that can spend is sent, the answer, and the recent results list.
// Pure: no DOM, no network, no storage calls of its own.
import { addItem, MAX_TITLE, MAX_NOTE, MAX_SOURCE } from './library.mjs';

export const ROUTE = '/v1/qwen/image';
export const STATUS_ROUTE = '/v1/qwen/status';
export const MODEL = 'qwen-image-2.0';
export const MEDIA_ROUTE = '/v1/media';
// Only a personal router that honours `freeOnly` answers this one. Any other router would ignore `freeOnly` and could use a paid key,
// so the free engine sends nothing until this has said yes.
export const FREE_ROUTE = '/v1/keys/free-only';
export const KEYS_ROUTE = '/v1/keys';

export const ENGINE_KEY = 'picture-maker:engine';
export const DEFAULT_ENGINE = 'free';
// spends: needs the estimate, the tick and a press. maxRefs: how many of the person's own pictures the router takes (0 = it cannot use any).
export const ENGINES = Object.freeze({
  free: Object.freeze({ label: 'Free picture maker (no key needed)', spends: false, maxRefs: 0,
    note: 'Nothing is charged and your picture provider keys are not used; a saved NVIDIA key may use its free credits. It needs a paid Syok plan or free trial. Not every maker follows the chosen shape.' }),
  providers: Object.freeze({ label: 'My connected providers', spends: true, maxRefs: 2,
    note: 'Tries the picture keys saved in your Syok account, in your saved order, and can cost money. You see a note and tick a box first. Not every maker follows the chosen shape.' }),
  alibaba: Object.freeze({ label: 'Alibaba qwen-image-2.0 (my own key)', spends: true, maxRefs: 3,
    note: 'Uses your own Alibaba key and can cost money. You see the price and tick a box first.' }),
});
export const engineOf = (id) => (Object.hasOwn(ENGINES, id) ? id : DEFAULT_ENGINE);
export const TICK_TEXT = Object.freeze({
  providers: 'I understand this may use my own provider keys and cost money',
  alibaba: 'I understand this uses my own Alibaba key and may cost money',
});
// The names the router uses, in plain words.
const LABELS = Object.freeze({ openrouter: 'OpenRouter', openai: 'OpenAI', grok: 'xAI Grok', builtin: 'Built-in Cloudflare AI', nvidia: 'NVIDIA (your NVIDIA key)', pollinations: 'Pollinations', gemini: 'Gemini', stability: 'Stability AI', leonardo: 'Leonardo', luma: 'Luma', byteplus: 'Seedream 4.0', byteplus45: 'Seedream 4.5', runware: 'Runware', viggle: 'Viggle', vercel: 'Vercel AI Gateway', fal: 'fal.ai', wavespeed: 'WaveSpeed AI', replicate: 'Replicate', alibaba: 'Alibaba' });
export const providerLabel = (id) => LABELS[id] ?? (String(id ?? '').slice(0, 40) || 'an unnamed provider');
const PICTURE_KEYS = ['gemini', 'pollinations', 'stability', 'leonardo', 'byteplus', 'byteplus45', 'runware', 'vercel', 'fal', 'wavespeed', 'replicate'];
// The answer of /v1/keys -> the names of the saved picture keys, in the router's order.
// `edit`: only the ones that can paint from the person's own picture, in the order the router asks them: the picture keys in the person's
// saved order, then the chat keys that can also do it (sent only with `chatKeys: true`, after the tick), cheapest first.
const EDIT_KEYS = ['gemini', 'byteplus', 'byteplus45', 'vercel'], EDIT_CHAT_KEYS = ['openrouter', 'openai', 'grok'];
export function pictureKeys(answer, { edit = false } = {}) {
  const rows = Array.isArray(answer?.providers) ? answer.providers : [];
  const names = (list) => rows.filter((r) => r && list.includes(r.provider) && !r.off && (r.status ?? 'active') === 'active').map((r) => r.provider);
  const chat = edit ? names(EDIT_CHAT_KEYS) : [];
  return (edit ? [...names(EDIT_KEYS), ...EDIT_CHAT_KEYS.filter((id) => chat.includes(id))] : names(PICTURE_KEYS)).map(providerLabel);
}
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
export const MAX_SEND_REF = 4_000_000;             // /v1/media refuses a longer picture
const DATA_PICTURE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;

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

// Why these pictures of the person cannot go to this engine, or '' when they can.
export function refProblem(engine, refs = []) {
  if (!refs.length) return '';
  const e = engineOf(engine), max = ENGINES[e].maxRefs;
  if (!max) return 'The free picture maker cannot use your own pictures. Your connected providers or Alibaba can.';
  if (refs.length > max) return `This engine takes at most ${max} reference pictures. Remove one.`;
  if (e === 'providers' && !refs.every((r) => DATA_PICTURE.test(r) && r.length <= MAX_SEND_REF)) return 'Your connected providers need the picture file itself, not a web link. Download it and add the file, or choose Alibaba.';
  return '';
}

// One call makes one picture. With reference pictures the router edits them and ignores size and the prompt improver, so they are not sent.
export function buildBody({ prompt, engine = 'alibaba', aspect = DEFAULT_ASPECT, improve = false, filmLight = false, refs = [] }) {
  const text = finalPrompt(prompt, filmLight);
  if (!text) throw new Error('Describe a place first.');
  const e = engineOf(engine), shape = Object.hasOwn(ASPECTS, aspect) ? aspect : DEFAULT_ASPECT;
  if (e === 'alibaba') {
    const images = refs.filter(isRef).slice(0, ENGINES.alibaba.maxRefs);
    if (images.length) return { prompt: text, model: MODEL, images };
    return { prompt: text, model: MODEL, size: ASPECTS[shape], promptExtend: improve === true };
  }
  const problem = refProblem(e, refs);
  if (problem) throw new Error(problem);
  if (refs.length) return { kind: 'image', prompt: text, images: [...refs] };
  return { kind: 'image', prompt: text, aspect: shape, raw: improve !== true, ...(e === 'free' ? { freeOnly: true } : {}) };
}
export const routeOf = (engine) => (engineOf(engine) === 'alibaba' ? ROUTE : MEDIA_ROUTE);

const usd = (v) => `US$${v.toFixed(3).replace(/0$/, '')}`;
export function estimateText(count, price = PRICE) {
  const n = COUNTS.includes(count) ? count : 1;
  const what = `${n} picture${n > 1 ? 's' : ''}`;
  if (!price) return `${what}: price not confirmed. Alibaba charges your own account; look at its pricing page before you send.`;
  return `${what} x ${usd(price.usd)} = about ${usd(price.usd * n)} (estimate, not a bill). ${MODEL}, Singapore (International) price on Alibaba's page dated ${price.pageDate}, read ${price.checked}. A free allowance on your account may cover it.`;
}

// The words shown before the tick for the connected providers. The page cannot know who will answer, so it does not guess a price.
// `edit`: the picture is painted from the person's own picture. The router falls back to its free photo editor only when it has one (`free`).
export function providersEstimateText(count, keys = null, { edit = false, free = false } = {}) {
  const n = COUNTS.includes(count) ? count : 1;
  const who = keys === null ? 'Your router tries your saved picture keys in your saved order' : keys.length ? `Your router tries your saved picture keys in ${edit ? 'this' : 'your saved'} order (${keys.join(', ')})` : 'No picture key is saved, so your router should use a free maker';
  const then = edit ? (free ? ', then the free photo editor if none of them can' : '') : keys !== null && !keys.length ? '' : ', then a free maker if none of them can';
  return `${n} picture${n > 1 ? 's' : ''}: price not known to this page. ${who}${then}. Each answer names who made it; that provider charges your own account.`;
}

// Answer of /v1/media -> the picture (https or a data address) and who made it.
export function parseMedia(answer) {
  const raw = typeof answer?.url === 'string' ? answer.url : '';
  const url = DATA_PICTURE.test(raw) ? raw : parseAnswer(answer);
  const word = (v) => (typeof v === 'string' ? v.slice(0, 80) : '');
  return { url, provider: word(answer.provider), model: word(answer.model) };
}
export const madeBy = (row) => (row.provider ? `${providerLabel(row.provider)}${row.model && row.model !== '-' ? ` (${row.model})` : ''}` : `Alibaba (${MODEL})`);
const fromAlibaba = (row) => !row.provider || row.provider === 'alibaba';
export const isData = (url) => typeof url === 'string' && url.startsWith('data:');
// What is true about how long this picture stays.
export function lifeNote(row) {
  if (row.key || isData(row.url)) return 'Kept in this browser. Download it or send it to the Library to keep it safe.';
  if (fromAlibaba(row)) return 'The link works for about 24 hours.';
  return `The link belongs to ${providerLabel(row.provider)} and may stop working at any time. Download it now.`;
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

// ---- recent results, kept in this browser. A link row goes after 24 hours; a picture kept as bytes (row.key) stays until newer ones push it out. ----
export const KEY_PREFIX = 'pm:';
const goodRow = (r, now) => !!r && typeof r.prompt === 'string' && typeof r.at === 'string' && !Number.isNaN(Date.parse(r.at))
  && (typeof r.key === 'string' && r.key.startsWith(KEY_PREFIX) ? true : typeof r.url === 'string' && r.url.startsWith('https:') && now - Date.parse(r.at) < LINK_LIFE_MS);
export function parseResults(text, now = Date.now()) {
  let rows; try { rows = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  return rows.filter((r) => goodRow(r, now)).slice(0, MAX_RESULTS);
}
export const addResult = (rows, row) => [row, ...rows].slice(0, MAX_RESULTS);
// The picture bytes are never written into the list: a kept picture is its key, and one that could not be kept is left out.
export const serializeResults = (rows) => JSON.stringify(rows.filter((r) => r?.key || !isData(r?.url)).map((r) => (r?.key ? { ...r, url: undefined } : r)));

export function fileName(row) {
  const slug = row.prompt.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  const type = /^data:image\/(png|jpeg|webp|gif)/.exec(row.url ?? '')?.[1];
  return `${slug || 'picture'}.${type === 'jpeg' ? 'jpg' : type ?? 'png'}`;
}

export const libraryTitle = (row) => row.prompt.trim().slice(0, MAX_TITLE).trim() || 'Picture';
export const libraryNote = (row) => `Picture Maker, made by ${madeBy(row)}. ${row.key || isData(row.url) ? 'The picture file is kept in this browser.' : lifeNote(row)} Prompt: ${row.prompt}`.slice(0, MAX_NOTE);

// A Library record for a linked picture holds text only: the name, the prompt and the link. Returns { library, id } like addItem.
export function libraryAdd(lib, row, now = new Date()) {
  const source = !isData(row.url) && row.url.length <= MAX_SOURCE ? row.url : `Picture Maker, ${fileName(row)}`;
  return addItem(lib, { type: 'reference', title: libraryTitle(row), note: libraryNote(row), source, tags: ['picture'] }, now);
}
