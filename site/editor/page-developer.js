/* Developer pages (#/developer, /docs, /api-keys, /operations, /playground). The playground only calls window.SyokOpenWorldAgent, which exists while the
   owner has outside-agent control switched on; this page itself makes no network call and holds no key. */
import { offTip } from './src/editor/shell.mjs';
import { DEVELOPER_PAGES, DOCS, AGENT_PROMPT, REPO_URL, subRoute, agentRows, parseRequest, replyText, dateText } from './src/workspace.mjs';
import { ACTIVITY_KEY, parseLog } from './src/activity.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const p = (...kids) => el('p', {}, ...kids);
const link = (href, textContent, tip) => el('a', { href, textContent, tip, ...(href.startsWith('#') ? {} : { target: '_blank', rel: 'noopener' }) });
const head = (title, sub) => el('header', { className: 'ws-head' }, el('h1', { textContent: title }), el('p', { className: 'ws-sub', textContent: sub }));
const TURN_ON = '#/settings/advanced';

export function mountPage({ root, frame }) {
  const pages = new Map(), redraw = {};
  const page = (id, ...kids) => { const s = el('section', { id: `developer-${id}` }, ...kids); s.dataset.developerPage = id; s.hidden = true; pages.set(id, s); return s; };

  /* ---- Quickstart ---- */
  const copied = el('span', { id: 'dev-copy-status', className: 'ws-note', role: 'status' });
  const prompt = el('p', { id: 'dev-prompt', textContent: AGENT_PROMPT });
  const copy = el('button', {
    tip: 'Copies the text to give your coding helper.', id: 'dev-copy', type: 'button', className: 'ws-btn', textContent: 'Copy prompt',
    onclick: async () => {
      try { await navigator.clipboard.writeText(AGENT_PROMPT); copied.textContent = 'Copied.'; }
      catch { getSelection().selectAllChildren(prompt); copied.textContent = 'Copying is blocked here. The prompt is selected: press Ctrl+C or Cmd+C.'; }
    },
  });
  const agents = el('div', { id: 'dev-agents' }, el('h2', { textContent: 'Get started with your agent' }), el('p', { className: 'ws-sub', textContent: 'Paste this prompt into your coding agent.' }),
    el('div', { className: 'ws-code' }, prompt, el('div', { className: 'ws-code-foot' }, copied, el('span', { className: 'ws-space' }), copy)),
    p('There is no API key to set up. Switch on outside-agent control first (', link(TURN_ON, 'Settings, Advanced settings', 'Opens where outside control is switched on.'), '); your agent walks you through the first request.'),
    p(link(REPO_URL, 'Read the agent instructions', 'Opens the instructions for outside helpers.'), ' (the file docs/agent-api.md in the repository).'),
    p('For choosing tasks and scene data, read ', link(REPO_URL, 'How to use Syok Open World', 'Opens the guide to using this editor.'), ' (the README).'));
  const humans = el('div', { id: 'dev-humans' }, el('h2', { textContent: 'Three steps' }), el('ol', { className: 'ws-steps' },
    el('li', {}, 'Open ', link(TURN_ON, 'Settings, Advanced settings', 'Opens where outside control is switched on.'), ', then Advanced, and find Outside-agent control.'),
    el('li', { textContent: 'Add the origin of the page or program that will talk to this page, tick "Allow outside agents", tick the risk box and press Apply.' }),
    el('li', {}, 'Send a request: from the ', link('#/developer/playground', 'Playground', 'Opens the page where you try requests.'), ', from a script on this page, or by postMessage from your allowed origin.')));
  humans.hidden = true;
  const seg = ['For agents', 'For humans'].map((t, i) => el('button', { id: i ? 'dev-for-humans' : 'dev-for-agents', tip: i ? 'Shows the steps written for people.' : 'Shows the text written for coding helpers.', type: 'button', textContent: t, onclick: () => pick(i === 1) }));
  const pick = (h) => { agents.hidden = h; humans.hidden = !h; seg[0].setAttribute('aria-pressed', String(!h)); seg[1].setAttribute('aria-pressed', String(h)); };
  pick(false);
  const segBox = el('div', { className: 'ws-seg', role: 'group' }, ...seg); segBox.setAttribute('aria-label', 'Who is reading');
  page('quickstart', head('Quickstart', 'Build with the Syok Open World agent API.'), segBox, agents, humans);

  /* ---- Docs ---- */
  page('docs', head('Docs', 'The documents in the repository\'s docs folder. Open the repository and pick the file by name.'),
    p(link(REPO_URL, 'Open the repository', 'Opens the source code in a new tab.')),
    el('ul', { id: 'dev-docs', className: 'ws-box' }, ...DOCS.map(([file, about]) => el('li', { className: 'ws-row' }, el('div', {}, el('b', { textContent: about }), el('small', { textContent: `docs/${file}` }))))));

  /* ---- API keys ---- */
  page('api-keys', head('API keys', 'There are no API keys for this page.'),
    p('The agent interface is the page itself: while it is on, a script on this page uses the object window.SyokOpenWorldAgent, and another page or program talks to it by postMessage from an origin you listed.'),
    p('You switch it on and list the origins in ', link(TURN_ON, 'Settings, Advanced settings', 'Opens where outside control is switched on.'), '. It is off again every time the page opens. It never sees your sign-in or your provider keys.'));

  /* ---- Operations ---- */
  const ops = el('tbody', { id: 'dev-ops' }), opsEmpty = el('p', { id: 'dev-ops-empty', className: 'ws-empty', textContent: 'No agent operations yet. Changes made through the agent interface show up here.' });
  const opsTable = el('div', { className: 'ws-table' }, el('table', {}, el('thead', {}, el('tr', {}, ...['Task', 'Status', 'Operation', 'Created'].map((t) => el('th', { scope: 'col', textContent: t })))), ops));
  redraw.operations = async () => {
    const rows = agentRows(parseLog(await frame.keep.get(ACTIVITY_KEY)));
    ops.replaceChildren(...rows.map((r) => el('tr', { title: r.detail }, el('td', { className: 'ws-task', textContent: r.task }), el('td', {}, el('span', { className: `ws-pill ${r.status === 'Failed' ? 'bad' : 'ok'}`, textContent: r.status })), el('td', { className: 'ws-mono', textContent: r.id }), el('td', { textContent: dateText(r.at) }))));
    opsTable.hidden = !rows.length; opsEmpty.hidden = !!rows.length;
  };
  page('operations', head('Operations', 'What agents did to the world from this browser, newest first.'), opsTable, opsEmpty);

  /* ---- Playground ---- */
  const input = el('textarea', { id: 'dev-request', tip: 'Type the request you want to try.', rows: 7, spellcheck: false, value: '{"method": "summary"}' }); input.setAttribute('aria-label', 'Request');
  const send = el('button', { id: 'dev-send', tip: 'Runs your request and shows the reply.', type: 'button', className: 'ws-btn primary', textContent: 'Send' });
  const why = el('p', { id: 'dev-why', className: 'ws-note', role: 'status' });
  const out = el('pre', { id: 'dev-reply', tip: 'The answer to your request.', tabIndex: 0 }); out.setAttribute('aria-label', 'Reply'); out.setAttribute('aria-live', 'polite');
  redraw.playground = () => {
    const on = !!window.SyokOpenWorldAgent;
    offTip(send, !on, 'Switch outside-agent control on first, in Settings.');
    why.replaceChildren(...(on ? ['Outside-agent control is on. A request that changes the world is a real change (Undo brings it back).']
      : ['Send is off because outside-agent control is off. Switch it on in ', link(TURN_ON, 'Settings, Advanced settings', 'Opens where outside control is switched on.'), '.']));
  };
  send.addEventListener('click', () => {
    const agent = window.SyokOpenWorldAgent;
    if (!agent) { redraw.playground(); return; }
    const r = parseRequest(input.value);
    out.textContent = replyText(r.ok ? agent.call(r.method, r.params) : { ok: false, error: r.error });
  });
  page('playground', head('Playground', 'Send one request to the agent interface and read the reply.'), input, el('div', { className: 'ws-bar' }, send), why, out);

  root.append(...DEVELOPER_PAGES.map((id) => pages.get(id)));
  let current = '';
  function show() {
    const id = subRoute(location.hash, 'developer', DEVELOPER_PAGES);
    if (!id) return;
    current = id;
    for (const [k, s] of pages) s.hidden = k !== id;
    redraw[id]?.();
  }
  window.addEventListener('hashchange', show);
  document.addEventListener('syok:activity', () => { if (current === 'operations') redraw.operations(); });
  show();
  if (!current) pages.get('quickstart').hidden = false;
}
