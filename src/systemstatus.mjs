// System status: turns what was just checked into one plain row each. Pure: no DOM, no network.
// A row says "Working" only for something that was checked and answered. What could not be checked says "Not checked" and why.
import { providerLabel } from './picturemaker.mjs';

export const STATES = Object.freeze({ ok: 'Working', problem: 'Needs attention', unknown: 'Not checked', none: 'Nothing to save yet' });
const row = (id, label, state, text) => ({ id, label, state, text });
const NAMES = { openai: 'OpenAI', anthropic: 'Anthropic', xai: 'xAI', openrouter: 'OpenRouter', groq: 'Groq' };
const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0, Math.round(n / 1e6))} MB`);

// The calls that only read which keys are saved. None of them starts anything or costs anything.
export const ENGINE_CALLS = Object.freeze({ keys: '/v1/keys', effects: '/v1/effects/keys', fal: '/v1/fal/status' });

// answers: { keys, effects, fal } as the router sent them; a missing one means that question got no answer.
export function engineRow(answers) {
  const found = [], silent = [];
  const rows = Array.isArray(answers?.keys?.providers) ? answers.keys.providers : null;
  if (rows) for (const r of rows) if (r && typeof r.provider === 'string' && !r.off && (r.status ?? 'active') === 'active') found.push(NAMES[r.provider] ?? providerLabel(r.provider));
  if (!rows) silent.push('your provider keys');
  const video = { modalh3: 'MiniMax H3 on your Modal', magichour: 'Magic Hour' };
  const services = Array.isArray(answers?.effects?.services) ? answers.effects.services : null;
  if (services) for (const s of services) if (s?.connected === true && Object.hasOwn(video, s.provider)) found.push(video[s.provider]);
  if (!services) silent.push('video service keys');
  if (answers?.fal) { if (answers.fal.connected === true) found.push('fal.ai'); } else silent.push('fal.ai');
  const names = [...new Set(found)].slice(0, 12).join(', ');
  const missed = silent.length ? ` No answer about ${silent.join(' or ')}.` : '';
  if (names) return row('engines', 'Connected engines', 'ok', `A saved key was found for: ${names}. The keys were not tried out.${missed}`);
  if (silent.length) return row('engines', 'Connected engines', 'unknown', `Could not find out.${missed}`);
  return row('engines', 'Connected engines', 'problem', 'No engine is connected yet. Add a key in Settings, under Your keys.');
}

// facts: { signedIn, switchOff, answer: {ok, message}|null, engines: {keys,effects,fal}|null, storage: {lasting, usage, quota}, webgl: bool,
//          save: {savedAt, same} | null | 'unreadable', fresh: bool }
// fresh: the world on screen is a new one that nobody has changed, so having no save is no fault (state 'none' is not counted).
export function statusRows(facts) {
  const { signedIn, switchOff, answer, engines, storage = {}, webgl, save, fresh = false } = facts;
  const why = switchOff ? 'the connection to Syok is switched off' : !signedIn ? 'you are not signed in' : '';
  const rows = [
    signedIn ? row('signin', 'Sign-in', 'ok', 'This browser holds a Syok sign-in.') : row('signin', 'Sign-in', 'problem', 'Not signed in. Building by hand works; words, voice and film sending need a sign-in.'),
    why ? row('syok', 'Syok connection', 'unknown', `Not asked, because ${why}.`)
      : !answer ? row('syok', 'Syok connection', 'unknown', 'Not asked yet.')
        : answer.ok ? row('syok', 'Syok connection', 'ok', 'Syok answered just now.') : row('syok', 'Syok connection', 'problem', `Syok did not answer: ${String(answer.message || 'no reason given').slice(0, 160)}`),
    switchOff ? row('switch', 'Connection switch', 'problem', 'Off. The page makes no calls to Syok and loads no maps or free assets. It is in Settings, under Advanced settings.')
      : row('switch', 'Connection switch', 'ok', 'On.'),
    why || !engines ? row('engines', 'Connected engines', 'unknown', `Not asked, because ${why || 'Syok did not answer'}.`) : engineRow(engines),
    storage.lasting === false ? row('storage', 'Browser storage', 'problem', 'This browser blocks storage, so saves last only until you close the page.')
      : Number.isFinite(storage.usage) && Number.isFinite(storage.quota) && storage.quota > 0
        ? row('storage', 'Browser storage', storage.quota - storage.usage < 50e6 ? 'problem' : 'ok', `About ${size(storage.quota - storage.usage)} left. This site uses ${size(storage.usage)}.`)
        : row('storage', 'Browser storage', 'unknown', 'This browser does not say how much room is left.'),
    webgl ? row('webgl', '3D drawing', 'ok', 'This browser can draw 3D.') : row('webgl', '3D drawing', 'problem', 'This browser cannot draw 3D (WebGL is off or missing).'),
    save === 'unreadable' ? row('save', 'Last save', 'problem', 'The saved world in this browser cannot be read.')
      : !save ? fresh ? row('save', 'Last save', 'none', 'This is a new world with no changes. Press Save once you have made some.')
        : row('save', 'Last save', 'problem', 'Nothing is saved in this browser yet. Press Save to keep your world.')
        : row('save', 'Last save', save.same ? 'ok' : 'problem', `Saved ${save.savedAt}. ${save.same ? 'The world on screen is the saved one.' : 'The world on screen has changes that are not saved.'}`),
  ];
  return rows;
}

export function statusSummary(rows) {
  const n = (s) => rows.filter((r) => r.state === s).length;
  return `${n('ok')} working, ${n('problem')} need${n('problem') === 1 ? 's' : ''} attention, ${n('unknown')} not checked.`;
}
