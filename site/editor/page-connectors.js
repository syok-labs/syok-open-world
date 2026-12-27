/* Connectors page: web APIs, MCP servers and plugin connector packs, all kept in the person's own Syok router. Every call goes through the page
   bridge; the rules (what is sent, what an answer may look like) are in src/connectors.mjs. Keys are typed into password boxes, sent once and
   cleared; nothing here stores them. Text that comes back from a router, a connector or a tool is only ever put on screen as text. */
import { offTip } from './src/editor/shell.mjs';
import {
  AUTH_TYPES, MAX_PASTE, MAX_SHOWN, createConnectorClient, parseAdded, parseOk, parsePreview, parseOAuthStart, fieldsFromSchema, argsFromValues,
  redirectFor, parseSignInReturn, mayHaveRun, hideSecret, visible,
} from './src/connectors.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const attrs = (n, list) => { for (const [k, v] of Object.entries(list)) n.setAttribute(k, v); return n; };
const button = (textContent, tip, props = {}) => el('button', { type: 'button', textContent, tip, ...props });
const note = (textContent = '', props = {}) => el('p', { className: 'ws-note', textContent, ...props });
const status = (id) => attrs(el('p', { id, className: 'cx-status' }), { role: 'status', 'aria-live': 'polite' });
const tell = (node, message, bad = false) => { node.textContent = message; node.dataset.bad = String(bad); };
const field = (label, input, hint = '') => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input, ...(hint ? [el('small', { textContent: hint })] : []));
const textBox = (id, tip, props = {}) => el('input', { id, tip, type: 'text', autocomplete: 'off', spellcheck: false, ...props });
const secretBox = (id, tip, props = {}) => attrs(el('input', { id, tip, type: 'password', spellcheck: false, ...props }), { autocomplete: 'off' });
/* reads a key and empties its box at once */
const take = (box) => { const v = box.value.trim(); box.value = ''; return v; };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/* The sign-in result is taken out of the address before anything else reads the page, and held only in memory. */
let returned = null;
export function takeSignInReturn() {
  const r = parseSignInReturn(location.search);
  if (!r) return false;
  returned = r;
  history.replaceState(null, '', `${location.pathname}#/connectors`);
  return true;
}

export function mountPage({ root, frame }) {
  const bridge = frame.bridge;
  const signed = () => !!bridge?.signedIn?.();
  /* the editor first: by then a saved "connection to Syok off" is enforced on the bridge */
  const client = createConnectorClient(async (path, init) => { await frame.whenApp(); return bridge.api(path, init); });
  const log = (task, ok, detail) => frame.log({ task, status: ok ? 'Succeeded' : 'Failed', detail });
  let data = null, listing = false, loadSeq = 0, waitingSignIn = false, wasSigned = false;
  let noWebApi = ''; /* the router answered that it has no check-and-save for pasted text */

  /* ---- top ---- */
  const gate = status('cx-gate');
  const signIn = el('a', { id: 'cx-signin', tip: 'Sign in so you can connect services.', className: 'ws-btn primary', textContent: 'Sign in', hidden: true });
  const count = el('p', { id: 'cx-count', className: 'ws-note' });
  const refresh = button('Refresh', 'Loads your list of connections again.', { id: 'cx-refresh' });
  const yours = el('ul', { id: 'cx-yours', className: 'cx-list' });
  const yoursStatus = status('cx-yours-status');

  /* ---- Try a tool ---- */
  const tryTitle = el('h2', { id: 'cx-try-title', tabIndex: -1 });
  const toolSelect = el('select', { id: 'cx-try-tool', tip: 'Choose which tool of this service to try.' });
  const toolAbout = el('p', { id: 'cx-try-about', className: 'ws-note cx-pre' });
  const inputs = el('div', { id: 'cx-try-fields', className: 'cx-fields' });
  const confirmHead = el('p', { id: 'cx-confirm-head', className: 'cx-strong' });
  const confirmValues = attrs(el('pre', { id: 'cx-confirm-values', tip: 'The exact values that would be sent.', tabIndex: 0 }), { 'aria-label': 'Values that will be sent' });
  const confirmNote = note('', { id: 'cx-confirm-note' });
  const tick = el('input', { id: 'cx-tick', tip: 'Tick to agree before anything is sent.', type: 'checkbox' });
  const callBtn = button('Call tool', 'Runs the chosen tool with your values.', { id: 'cx-call', className: 'primary', disabled: true });
  const callStatus = status('cx-call-status');
  const answerHead = el('p', { id: 'cx-answer-head', className: 'cx-strong' });
  const answer = attrs(el('pre', { id: 'cx-answer', tip: 'What the tool sent back.', tabIndex: 0 }), { 'aria-label': 'Answer from the tool' });
  const answerNote = note('', { id: 'cx-answer-note' });
  const copyBtn = button('Copy answer', 'Copies what came back so you can paste it.', { id: 'cx-copy' });
  const answerBox = el('div', { id: 'cx-answer-box', hidden: true }, answerHead, answer, answerNote, el('div', { className: 'ws-bar' }, copyBtn));
  const tryBox = el('section', { id: 'cx-try', className: 'ws-box cx-pad', hidden: true },
    tryTitle, field('Tool', toolSelect), toolAbout, inputs,
    el('div', { className: 'cx-confirm' }, confirmHead, confirmValues, confirmNote,
      note('This may use credits or change things in that app, and this page cannot show a price.'),
      el('label', { className: 'cx-tick' }, tick, ' I have checked this and want to make the call'),
      el('div', { className: 'ws-bar' }, callBtn, button('Close', 'Closes this trial box.', { id: 'cx-try-close', onclick: () => closeTry() }))),
    callStatus, answerBox);
  let trying = null /* { server, tools, tool, form } */, pending = null /* the values that were ticked for */, calling = false, fullAnswer = '';

  function closeTry() { trying = null; tryBox.hidden = true; answerBox.hidden = true; tell(callStatus, ''); }
  function openTry(server, tools, name) {
    trying = { server, tools };
    tryTitle.textContent = `Try a tool: ${server.label}`;
    toolSelect.replaceChildren(...tools.map((t, i) => el('option', { value: String(i), textContent: t.name })));
    toolSelect.value = String(Math.max(0, tools.findIndex((t) => t.name === name)));
    tryBox.hidden = false;
    answerBox.hidden = true;
    tell(callStatus, '');
    pickTool();
    tryTitle.focus();
    tryTitle.scrollIntoView({ block: 'start' });
  }
  function control(f, id) {
    const tip = `Set the value called ${f.name}.`;
    if (f.kind === 'boolean') return el('select', { id, tip }, el('option', { value: '', textContent: '(not set)' }), el('option', { value: 'true', textContent: 'True' }), el('option', { value: 'false', textContent: 'False' }));
    if (f.kind === 'choice') return el('select', { id, tip }, el('option', { value: '', textContent: '(not set)' }), ...f.choices.map((c, i) => el('option', { value: String(i), textContent: String(c) })));
    if (f.kind === 'json') return el('textarea', { id, tip, rows: 3, spellcheck: false });
    if (f.kind === 'number') return textBox(id, tip, { inputMode: f.integer ? 'numeric' : 'decimal' });
    return el('textarea', { id, tip, rows: 1, spellcheck: false });
  }
  function pickTool() {
    const tool = trying.tools[Number(toolSelect.value)];
    trying.tool = tool;
    trying.form = fieldsFromSchema(tool.schema);
    toolAbout.textContent = tool.description || 'The connector gives no description for this tool.';
    const rows = trying.form.fields.map((f, i) => {
      const box = control(f, `cx-arg-${i}`);
      box.dataset.name = f.name;
      const kind = f.kind === 'json' ? 'JSON' : f.kind === 'boolean' ? 'true or false' : f.kind === 'number' ? (f.integer ? 'whole number' : 'number') : f.kind === 'choice' ? 'choose one' : 'text';
      const hint = [f.description, f.note, f.fallback ? `If left empty, your router or the service may use: ${f.fallback}` : ''].filter(Boolean).join(' ');
      return field(`${f.name} (${kind}${f.required ? ', required' : ''})`, box, hint);
    });
    if (trying.form.free) { const box = el('textarea', { id: 'cx-arg-free', tip: 'Type the inputs for this tool.', rows: 4, spellcheck: false }); box.dataset.name = ''; rows.push(field('Inputs as a JSON object (optional)', box, 'This tool does not list its inputs.')); }
    if (!rows.length) rows.push(note('This tool takes no inputs.'));
    inputs.replaceChildren(...rows, ...trying.form.notes.map((n) => note(n)));
    changed();
  }
  const values = () => new Map([...inputs.querySelectorAll('[data-name]')].map((n) => [n.dataset.name, n.value]));
  /* any change takes the tick back and redraws what would be sent */
  function changed() {
    tick.checked = false;
    pending = null;
    if (!trying) return;
    const r = argsFromValues(trying.form, values());
    confirmHead.textContent = `Connector: ${visible(trying.server.label)} (${trying.server.host}). Tool: ${visible(trying.tool.name)}.`;
    confirmValues.textContent = r.ok ? (Object.keys(r.args).length ? visible(JSON.stringify(r.args, null, 2)) : 'No values.') : 'Fix the inputs first.';
    confirmNote.textContent = r.ok ? (r.empty.length ? `Left empty, so a saved default may be used: ${r.empty.join(', ')}.` : '') : r.error;
    tick.disabled = !r.ok || calling;
    callBtn.disabled = true;
    if (r.ok) pending = { server: trying.server, tool: trying.tool.name, args: r.args };
  }
  inputs.addEventListener('input', changed);
  inputs.addEventListener('change', changed);
  toolSelect.addEventListener('change', () => { answerBox.hidden = true; tell(callStatus, ''); pickTool(); });
  tick.addEventListener('change', () => { callBtn.disabled = !(tick.checked && pending && !calling); });
  callBtn.addEventListener('click', async () => {
    if (calling || !tick.checked || !pending || !signed()) return;
    const job = pending;
    calling = true;
    tick.checked = false; tick.disabled = true; callBtn.disabled = true;
    answerBox.hidden = true;
    tell(callStatus, `Calling ${job.tool}…`);
    // a connection added again under the same name can point somewhere else: the address agreed to must still be the one behind it
    const now = await client.list();
    const there = now.ok ? now.value.servers.find((s) => s.id === job.server.id) : null;
    if (!there || there.host !== job.server.host) {
      calling = false;
      if (trying) tick.disabled = !pending;
      log('Connector tool called', false, `${job.server.label}: not sent, the connection changed or could not be checked`);
      tell(callStatus, !now.ok ? `${now.message} Nothing was sent.` : `Nothing was sent: ${job.server.label} no longer points to ${job.server.host}. Press Refresh, then open the tool again.`, true);
      return;
    }
    const r = await client.call(job.server.id, job.tool, job.args);
    calling = false;
    const here = trying && trying.server.id === job.server.id;
    if (trying) tick.disabled = !pending;
    log('Connector tool called', r.ok && !r.value.isError, `${job.server.label}: ${job.tool}`);
    if (!here) { tell(yoursStatus, r.ok ? `The call of ${job.tool} on ${job.server.label} was answered after its panel was closed, so the answer is not shown.` : `${job.tool} on ${job.server.label}: ${r.message}`, !r.ok); return; }
    if (!r.ok) { tell(callStatus, `${r.message}${mayHaveRun(r) ? ' The app may still have done the work: check there before calling again.' : ''} This page does not try again.`, true); return; }
    const v = r.value;
    fullAnswer = v.text;
    answerHead.textContent = `${v.isError ? 'The tool reported an error' : 'Answer'} (${job.server.label}, ${job.tool})`;
    answer.textContent = v.text ? v.text.slice(0, MAX_SHOWN) : 'The tool sent no text.';
    answerNote.textContent = [v.text.length > MAX_SHOWN ? `Only the first ${MAX_SHOWN} characters are drawn; Copy takes all that came.` : '', v.truncated ? 'Your router cut this answer because it was very long.' : '',
      v.images ? `${plural(v.images, 'picture or sound file')} came back too; this page shows text only.` : '', v.card ? 'The app also sent a card of its own; this page does not show it.' : ''].filter(Boolean).join(' ');
    copyBtn.disabled = !v.text;
    answerBox.hidden = false;
    tell(callStatus, v.isError ? 'The tool reported an error.' : 'Done. The call was made once.', v.isError);
  });
  copyBtn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(fullAnswer); tell(callStatus, 'Copied.'); }
    catch { getSelection().selectAllChildren(answer); tell(callStatus, 'Copying is blocked here. The shown text is selected: press Ctrl+C or Cmd+C.', true); }
  });

  /* ---- Yours ---- */
  function toolsView(server, value) {
    const items = value.tools.map((t) => {
      const form = fieldsFromSchema(t.schema);
      const list = form.fields.map((f) => `${f.name}${f.required ? ' (required)' : ''}`).join(', ');
      return el('li', {}, el('div', { className: 'cx-grow' }, el('b', { textContent: t.name }),
        ...(t.description ? [el('p', { className: 'cx-pre', textContent: t.description.length > 600 ? `${t.description.slice(0, 600)}…` : t.description })] : []),
        el('small', { textContent: form.free ? 'Inputs: not listed by the connector.' : list ? `Inputs: ${list}` : 'No inputs.' })),
        button('Try', `Opens a trial of the tool ${t.name}.`, { className: 'cx-try-one', onclick: () => openTry(server, value.tools, t.name) }));
    });
    return el('div', { className: 'cx-tools' }, note(value.tools.length ? `${plural(value.tools.length, 'tool')}.` : 'This connector offers no tools.'),
      ...(value.skipped ? [note(`${plural(value.skipped, 'entry')} could not be read and is left out.`)] : []), el('ul', { className: 'cx-sub' }, ...items));
  }
  function row(server) {
    const under = el('div', { className: 'cx-under' });
    const listTools = async (btn, thenTry) => {
      btn.disabled = true;
      under.replaceChildren(note(`Asking ${server.label} for its tools…`));
      const r = await client.tools(server.id);
      btn.disabled = false;
      log('Connector tools listed', r.ok, server.label);
      if (!r.ok) { under.replaceChildren(note(r.message, { className: 'ws-note cx-bad' })); return; }
      under.replaceChildren(toolsView(server, r.value));
      tell(yoursStatus, `${server.label}: ${plural(r.value.tools.length, 'tool')}.`);
      if (thenTry && r.value.tools.length) openTry(server, r.value.tools);
    };
    const tools = button('Tools', 'Lists what this service can do.', { className: 'cx-tools-btn', onclick: () => listTools(tools) });
    const test = button('Try a tool', 'Lets you run one of its tools once.', { className: 'cx-try-btn', onclick: () => listTools(test, true) });
    const acts = [tools, test];
    if (server.takesKey) {
      acts.push(button(server.hasKey ? 'Replace key' : 'Save key', 'Opens a box to enter your own key.', {
        className: 'cx-key-btn', onclick: () => {
          const box = secretBox(`cx-key-${server.id}`, `Paste your own key for ${server.label}.`);
          const save = button('Save', 'Sends the key to be stored for you.', { className: 'cx-key-save primary' });
          const msg = attrs(note(), { role: 'status' });
          const send = async () => {
            if (save.disabled) return;
            const key = take(box);
            if (!key) { msg.textContent = 'Type the key first.'; return; }
            save.disabled = true;
            const r = await client.send('saveKey', [server.id, key], parseOk);
            save.disabled = false;
            log('Connector key saved', r.ok, server.label);
            if (!r.ok) { msg.textContent = hideSecret(r.message, key); msg.className = 'ws-note cx-bad'; return; }
            await load(`Key saved for ${server.label}.`);
          };
          save.addEventListener('click', send);
          box.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
          under.replaceChildren(el('div', { className: 'ws-bar' }, field(`Key for ${server.label}`, box, server.keyHint), save, button('Cancel', 'Closes this without saving anything.', { onclick: () => under.replaceChildren() })),
            ...(server.api ? [note('The key is sent the way you chose when you added this API. If you chose “No key”, add the API again to change that.')] : []), msg);
          box.focus();
        },
      }));
      if (server.hasKey) acts.push(button('Remove key', 'Forgets the saved key after asking you.', {
        className: 'cx-key-remove', onclick: () => {
          const yes = button('Yes, remove the key', 'Removes the saved key for good.', { className: 'cx-key-remove-yes', onclick: async () => {
            yes.disabled = true;
            const r = await client.send('removeKey', [server.id], parseOk);
            log('Connector key removed', r.ok, server.label);
            if (r.ok) await load(`Key removed for ${server.label}.`); else { yes.disabled = false; tell(yoursStatus, r.message, true); }
          } });
          under.replaceChildren(el('div', { className: 'ws-bar cx-ask' }, el('span', { textContent: `Remove the key for ${server.label}? This cannot be undone: the key is never shown to this page, so you would paste it again.` }), yes, button('Keep it', 'Leaves the key as it is.', { onclick: () => under.replaceChildren() })));
          yes.focus();
        },
      }));
    }
    if (server.custom) acts.push(button('Remove', 'Takes this connection away after asking you.', {
      className: 'cx-remove', onclick: () => {
        const yes = button('Yes, remove it', 'Removes this connection for good.', { className: 'cx-remove-yes', onclick: async () => {
          yes.disabled = true;
          const r = await client.send('removeOwn', [server.id], parseOk);
          log('Connector removed', r.ok, server.label);
          if (!r.ok) { yes.disabled = false; tell(yoursStatus, r.message, true); return; }
          if (trying?.server.id === server.id) closeTry();
          await load(`Removed ${server.label}.`);
        } });
        under.replaceChildren(el('div', { className: 'ws-bar cx-ask' }, el('span', { textContent: `Remove ${server.label}? Its saved key or sign-in is removed too. This cannot be undone: you would add it again.` }), yes, button('Keep it', 'Leaves the connection as it is.', { onclick: () => under.replaceChildren() })));
        yes.focus();
      },
    }));
    const saved = server.oauth ? ['Sign-in saved', 'ok'] : server.hasKey ? ['Key saved', 'ok'] : ['No key saved', ''];
    const li = el('li', {},
      el('div', { className: 'cx-head' },
        el('div', { className: 'cx-grow' }, el('b', { textContent: server.label }), el('small', { textContent: server.host })),
        el('span', { className: 'ws-pill cx-kind', textContent: server.kind }), el('span', { className: `ws-pill cx-saved ${saved[1]}`, textContent: saved[0] })),
      el('div', { className: 'ws-bar' }, ...acts), under);
    li.dataset.id = server.id;
    for (const b of acts) b.setAttribute('aria-label', `${b.textContent}: ${server.label}`);
    return li;
  }

  /* ---- API tab ---- */
  const apiText = attrs(el('textarea', { id: 'cx-api-text', tip: 'Paste the description or address of a service.', rows: 8, spellcheck: false, placeholder: 'An OpenAPI or Swagger file, a cURL command, or a web address' }), { autocomplete: 'off', 'aria-label': 'OpenAPI file, cURL command or web address' });
  const apiBase = textBox('cx-api-base', 'Type the main web address if asked.', { placeholder: 'Only if the check asks for it' });
  const apiCheck = button('Check it', 'Reads what you pasted and lists the tools.', { id: 'cx-api-check' });
  const apiStatus = status('cx-api-status');
  const apiFound = el('div', { id: 'cx-api-found' });
  const apiName = textBox('cx-api-name', 'Type a short name for this service.', { maxLength: 60 });
  const apiKey = secretBox('cx-api-key', 'Paste your own key for this service.');
  const apiAuth = el('select', { id: 'cx-api-auth', tip: 'Choose how the service expects your key.' }, ...AUTH_TYPES.map(([value, textContent]) => el('option', { value, textContent })));
  const apiAuthName = textBox('cx-api-authname', 'Type the name the key is sent under.', { maxLength: 64 });
  const authNameField = field('Header or parameter name', apiAuthName, 'For example X-API-Key in a header, or api_key in the address.');
  const apiSave = button('Save', 'Adds this service to your connections.', { id: 'cx-api-save', className: 'primary', disabled: true });
  const saveBox = el('div', { id: 'cx-api-savebox', hidden: true }, el('h3', { textContent: 'Save it as a connector' }),
    el('div', { className: 'cx-fields' }, field('Name', apiName, 'A name you already used replaces that connector.'), field('Key or token (optional)', apiKey), field('How the key is sent', apiAuth), authNameField),
    el('div', { className: 'ws-bar' }, apiSave));
  let checked = null /* { text, base, preview } */, apiSeq = 0, apiBusy = false;
  const forget = () => { apiSeq++; checked = null; apiSave.disabled = true; saveBox.hidden = true; apiFound.replaceChildren(); apiKey.value = ''; };
  for (const n of [apiText, apiBase]) n.addEventListener('input', () => { const had = !!checked; forget(); if (had) tell(apiStatus, 'Changed. Press “Check it” again before saving.'); else tell(apiStatus, ''); });
  const showAuthName = () => { authNameField.hidden = !(apiAuth.value === 'header' || apiAuth.value === 'query'); };
  apiAuth.addEventListener('change', showAuthName);

  function previewView(p) {
    const how = { none: 'none found', bearer: 'Bearer token', header: `in the header ${p.auth?.name ?? ''}`, query: `in the address parameter ${p.auth?.name ?? ''}`, basic: 'user name and password' };
    return el('div', { className: 'ws-box cx-pad' },
      el('p', {}, el('b', { textContent: p.title })),
      el('p', { id: 'cx-api-baseurl', textContent: `API address: ${p.baseUrl}` }),
      el('p', { textContent: `Key: ${how[p.auth.type]}.${p.auth.tokenFound ? ' A key was found in your text; your router keeps it encrypted when you save.' : ''}` }),
      ...p.warnings.map((w) => el('p', { className: 'cx-warn', textContent: w })),
      el('p', { textContent: `${plural(p.tools.length, 'tool')} found. Nothing has been saved yet.` }),
      el('ul', { className: 'cx-sub' }, ...p.tools.map((t) => el('li', {}, el('div', { className: 'cx-grow' }, el('b', { textContent: t.name }), el('p', { className: 'cx-pre', textContent: t.description.slice(0, 300) }))))));
  }
  const pasteProblem = (text) => (!text.trim() ? 'Paste something first.' : text.length > MAX_PASTE ? 'That is over 1.5 MB. Paste only the part you need.' : '');
  apiCheck.addEventListener('click', async () => {
    if (apiBusy) return;
    forget();
    const text = apiText.value, base = apiBase.value.trim(), seq = apiSeq;
    const problem = pasteProblem(text);
    if (problem) { tell(apiStatus, problem, true); return; }
    apiBusy = true; apiCheck.disabled = true;
    tell(apiStatus, 'Checking…');
    const r = await client.send('preview', [text, base], parsePreview);
    apiBusy = false; apiCheck.disabled = false;
    log('Web API checked', r.ok, r.ok ? r.value.title : 'The check was refused.');
    if (!r.ok && r.kind === 'old-router') { noWebApi = r.message; block(apiSet, r.message); block(plugSet, r.message); tell(apiStatus, r.message, true); return; }
    if (seq !== apiSeq) return;
    if (!r.ok) { tell(apiStatus, r.message, true); return; }
    if (r.value.kind === 'mcp') { tell(apiStatus, 'That is an MCP config. Paste it in the Plugins tab to add its servers.', true); return; }
    checked = { text, base: r.value.baseUrl, preview: r.value };
    apiFound.replaceChildren(previewView(r.value));
    apiName.value = r.value.title.slice(0, 60);
    apiAuth.value = ''; apiAuthName.value = ''; showAuthName();
    saveBox.hidden = false;
    apiSave.disabled = !r.value.tools.length;
    tell(apiStatus, r.value.tools.length ? 'Checked. Look it over, then save.' : 'No tools were found, so there is nothing to save.', !r.value.tools.length);
  });
  apiSave.addEventListener('click', async () => {
    if (apiBusy || !checked || apiText.value !== checked.text) return;
    apiBusy = true; apiSave.disabled = true; apiCheck.disabled = true;
    const key = take(apiKey), label = apiName.value.trim(), authType = apiAuth.value;
    tell(apiStatus, 'Saving…');
    const r = await client.send('save', [{ label, text: checked.text, baseUrl: checked.base, token: key, authType, authName: authType === 'header' || authType === 'query' ? apiAuthName.value.trim() : '' }], parseAdded);
    apiBusy = false; apiCheck.disabled = false;
    log('Web API saved', r.ok, r.ok ? r.value.label : 'Saving was refused.');
    if (!r.ok) { apiSave.disabled = !checked; tell(apiStatus, hideSecret(r.message, key), true); return; }
    apiText.value = ''; apiBase.value = ''; forget();
    tell(apiStatus, `Saved ${r.value.label} with ${plural(r.value.tools, 'tool')}. It is in “Yours” above.`);
    await load();
  });

  /* ---- MCP tab ---- */
  const back = redirectFor(location);
  const mcpName = textBox('cx-mcp-name', 'Type a short name for this app.', { maxLength: 60 });
  const mcpUrl = textBox('cx-mcp-url', 'Paste the web address of the app server.', { inputMode: 'url', placeholder: 'Starts with https' });
  const mcpKey = secretBox('cx-mcp-key', 'Paste a key if the app needs one.');
  const clientId = textBox('cx-mcp-client', 'Type the client ID the app gave you.', { maxLength: 500 });
  const clientSecret = secretBox('cx-mcp-secret', 'Paste the client secret the app gave you.');
  const mcpAdd = button('Add', 'Connects this app server.', { id: 'cx-mcp-add', className: 'primary' });
  const mcpSign = button('Sign in instead', 'Signs in on the app page instead of a key.', { id: 'cx-mcp-oauth' });
  offTip(mcpSign, !back, 'Off here: sign-in cannot return to this address.');
  const mcpStatus = status('cx-mcp-status');
  const mcpLink = el('p', { id: 'cx-mcp-link' });
  const mcpLimit = note('', { id: 'cx-mcp-limit', hidden: true });
  const readyList = el('ul', { id: 'cx-ready', className: 'cx-list' });

  /* Adds one server by address. Returns after the router has connected to it. */
  async function addServer({ label, url, keyBox, statusNode, btn }) {
    if (btn.disabled) return false;
    if (!/^https:\/\/\S+$/i.test(url)) { tell(statusNode, 'Type the address first. It must start with https.', true); return false; }
    btn.disabled = true;
    const token = take(keyBox);
    tell(statusNode, 'Your router is connecting to it…');
    const r = await client.send('addMcp', [{ label, url, token }], parseAdded);
    btn.disabled = false;
    log('Connector added', r.ok, r.ok ? r.value.label : 'Adding was refused.');
    if (!r.ok) { tell(statusNode, hideSecret(r.message, token), true); return false; }
    tell(statusNode, `Saved ${r.value.label} with ${plural(r.value.tools, 'tool')}. It is in “Yours” above.`);
    await load();
    return true;
  }
  /* Starts a sign-in and shows the link to the app's own sign-in page. It opens in a new tab, so unsaved work on this page stays. */
  async function startSignIn({ label, url, statusNode, linkNode, btn, id = '', secretInput }) {
    if (btn.disabled || !back) return;
    if (!/^https:\/\/\S+$/i.test(url)) { tell(statusNode, 'Type the address first. It must start with https.', true); return; }
    btn.disabled = true;
    linkNode.replaceChildren();
    const secret = secretInput ? take(secretInput) : '';
    tell(statusNode, 'Asking the app how to sign in…');
    const r = await client.send('oauthStart', [{ label, url, redirectUri: back, clientId: id, clientSecret: secret }], parseOAuthStart);
    btn.disabled = false;
    log('Connector sign-in', r.ok, r.ok ? `Started for ${r.value.host}` : 'The sign-in could not be started.');
    if (!r.ok) { tell(statusNode, hideSecret(r.message, secret), true); return; }
    waitingSignIn = true;
    tell(statusNode, `Ready. Open the sign-in page at ${r.value.host} and allow the connection. It opens in a new tab.`);
    linkNode.replaceChildren(el('a', { tip: 'Opens the app sign-in page in a new tab.', className: 'ws-btn primary cx-auth', href: r.value.authUrl, target: '_blank', rel: 'noopener noreferrer', textContent: `Open the sign-in page at ${r.value.host}` }));
  }
  mcpAdd.addEventListener('click', async () => { if (await addServer({ label: mcpName.value.trim(), url: mcpUrl.value.trim(), keyBox: mcpKey, statusNode: mcpStatus, btn: mcpAdd })) { mcpName.value = ''; mcpUrl.value = ''; } });
  mcpSign.addEventListener('click', () => startSignIn({ label: mcpName.value.trim(), url: mcpUrl.value.trim(), statusNode: mcpStatus, linkNode: mcpLink, btn: mcpSign, id: clientId.value.trim(), secretInput: clientSecret }));

  /* ---- Plugins tab ---- */
  const plugText = attrs(el('textarea', { id: 'cx-plug-text', tip: 'Paste the settings text of a plugin.', rows: 7, spellcheck: false, placeholder: '{ "mcpServers": { … } }' }), { autocomplete: 'off', 'aria-label': 'MCP config of a plugin' });
  const plugCheck = button('Check it', 'Reads the settings and lists the servers found.', { id: 'cx-plug-check' });
  const plugStatus = status('cx-plug-status');
  const plugFound = el('div', { id: 'cx-plug-found' });
  let plugSeq = 0, plugBusy = false;
  plugText.addEventListener('input', () => { plugSeq++; plugFound.replaceChildren(); tell(plugStatus, ''); });
  function serverRow(s, i) {
    const key = secretBox(`cx-plug-key-${i}`, `Paste your own key for ${s.label}.`), msg = status(`cx-plug-msg-${i}`), link = el('p');
    const add = button('Add', 'Connects this server from the settings.', { className: 'cx-plug-add primary' });
    const sign = button('Sign in instead', 'Signs in on the app page instead of a key.', { className: 'cx-plug-oauth', disabled: !back });
    add.addEventListener('click', () => addServer({ label: s.label, url: s.url, keyBox: key, statusNode: msg, btn: add }));
    sign.addEventListener('click', () => startSignIn({ label: s.label, url: s.url, statusNode: msg, linkNode: link, btn: sign }));
    add.setAttribute('aria-label', `Add: ${s.label}`); sign.setAttribute('aria-label', `Sign in instead: ${s.label}`);
    return el('li', {}, el('div', { className: 'cx-head' }, el('div', { className: 'cx-grow' }, el('b', { textContent: s.label }), el('small', { textContent: s.host }))),
      el('div', { className: 'ws-bar' }, field(`Key for ${s.label} (optional)`, key, s.hasHeaders ? 'The config sends a header here, often a key. It is not copied: type the key yourself.' : ''), add, sign), msg, link);
  }
  plugCheck.addEventListener('click', async () => {
    if (plugBusy) return;
    plugSeq++;
    const text = plugText.value, seq = plugSeq;
    plugFound.replaceChildren();
    const problem = pasteProblem(text) || (/^<?https?:\S+$/i.test(text.trim()) ? 'Paste the text of the config itself, not a web address.' : '');
    if (problem) { tell(plugStatus, problem, true); return; }
    plugBusy = true; plugCheck.disabled = true;
    tell(plugStatus, 'Checking…');
    const r = await client.send('preview', [text, ''], parsePreview);
    plugBusy = false; plugCheck.disabled = false;
    log('Plugin config checked', r.ok, r.ok ? plural(r.value.servers.length, 'server') : 'The check was refused.');
    if (!r.ok && r.kind === 'old-router') { noWebApi = r.message; block(apiSet, r.message); block(plugSet, r.message); tell(plugStatus, r.message, true); return; }
    if (seq !== plugSeq) return;
    if (!r.ok) { tell(plugStatus, r.message, true); return; }
    if (r.value.kind !== 'mcp') { tell(plugStatus, 'That is not a plugin’s MCP config. Web APIs and cURL commands go in the API tab.', true); return; }
    const p = r.value;
    if (p.servers.some((s) => s.hasHeaders)) plugText.value = '';
    plugFound.replaceChildren(...p.warnings.map((w) => el('p', { className: 'cx-warn', textContent: w })), el('ul', { className: 'cx-list' }, ...p.servers.map(serverRow)));
    tell(plugStatus, `${plural(p.servers.length, 'server')} can be added. Nothing has been saved yet.`, !p.servers.length);
  });

  /* ---- layout ---- */
  const why = () => note('', { className: 'ws-note cx-why', hidden: true });
  const panel = (id, ...kids) => {
    const reason = why(), set = el('fieldset', { className: 'cx-set', disabled: true }, ...kids);
    const s = attrs(el('div', { id: `cx-panel-${id}`, hidden: true }, reason, set), { role: 'tabpanel', 'aria-labelledby': `cx-tab-${id}` });
    return { section: s, set, reason };
  };
  const apiSet = panel('api', el('h2', { textContent: 'Add a web API' }),
    note('“Check it” shows what your router found and saves nothing. For a web address, your router reads public pages there to find the API description.'),
    field('OpenAPI or Swagger file, cURL command, or web address', apiText), field('API address', apiBase), el('div', { className: 'ws-bar' }, apiCheck), apiStatus, apiFound, saveBox);
  const mcpSet = panel('mcp', el('h2', { textContent: 'Add an MCP server by address' }),
    note('Your router connects and reads the tool list before it saves anything. MCP is a common way for apps to offer tools.'),
    el('div', { className: 'cx-fields' }, field('Name', mcpName, 'A name you already used replaces that connector.'), field('Address', mcpUrl), field('Key or token (optional)', mcpKey)),
    el('details', { className: 'cx-adv' }, el('summary', { tip: 'Opens extra sign-in boxes some apps need.', textContent: 'Advanced sign-in' }), el('div', { className: 'cx-fields' }, field('Client ID (only if the app gave you one)', clientId), field('Client secret', clientSecret))),
    el('div', { className: 'ws-bar' }, mcpAdd, mcpSign),
    ...(back ? [] : [note('“Sign in instead” is off: your router only lets a sign-in return to a secure page on syok-ai.com, and this page is at another address.', { id: 'cx-oauth-why' })]),
    mcpLimit, mcpStatus, mcpLink, el('h2', { textContent: 'Ready-made' }), note('These need no adding. Their tools are in “Yours” above.'), readyList);
  const plugSet = panel('plugins', el('h2', { textContent: 'Add a plugin’s connectors' }),
    note('Paste the MCP config of a plugin (the text of its .mcp.json file, with "mcpServers" at the top). Each server with an https address can be added on its own.'),
    note('Here a plugin means its online tool servers only: those with an https address. Its commands, skills and programs stay out.'),
    field('MCP config', plugText), el('div', { className: 'ws-bar' }, plugCheck), plugStatus, plugFound);
  const panels = [apiSet, mcpSet, plugSet];
  function block(p, message) { p.set.disabled = !!message; p.reason.textContent = message; p.reason.hidden = !message; }

  const tabs = [['api', 'API'], ['mcp', 'MCP'], ['plugins', 'Plugins']].map(([id, label]) => attrs(button(label, `Shows how to add a ${label} connection.`, { id: `cx-tab-${id}` }), { role: 'tab', 'aria-controls': `cx-panel-${id}` }));
  function choose(i) { tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; panels[k].section.hidden = k !== i; }); }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => choose(i));
    t.addEventListener('keydown', (e) => {
      const to = { ArrowRight: (i + 1) % 3, ArrowLeft: (i + 2) % 3, Home: 0, End: 2 }[e.key];
      if (to === undefined) return;
      e.preventDefault(); choose(to); tabs[to].focus();
    });
  });
  choose(0);

  root.replaceChildren(
    el('header', { className: 'ws-head' }, el('h1', { textContent: 'Connectors' }),
      el('p', { className: 'ws-sub', textContent: 'A connector lets your Syok router use an outside app or web service, such as a search tool or your own API. Connectors, keys and sign-ins are kept in your own Syok router, not in this browser.' })),
    el('div', { className: 'ws-bar' }, gate, signIn),
    el('div', { className: 'ws-bar' }, el('h2', { textContent: 'Yours' }), el('span', { className: 'ws-space' }), refresh),
    count, yoursStatus, yours, tryBox,
    attrs(el('div', { className: 'ws-seg cx-tabs' }, ...tabs), { role: 'tablist', 'aria-label': 'Add connectors' }),
    ...panels.map((p) => p.section));

  /* ---- reading the list ---- */
  function off(message, withSignIn = false) {
    data = null;
    closeTry();
    yours.replaceChildren(); readyList.replaceChildren(); count.textContent = ''; apiFound.replaceChildren(); plugFound.replaceChildren(); forget();
    for (const p of panels) block(p, message);
    tell(gate, message, true);
    signIn.hidden = !withSignIn || typeof bridge?.signInUrl !== 'function';
    if (!signIn.hidden) signIn.href = bridge.signInUrl(`${location.pathname}#/connectors`);
  }
  async function load(done = '') {
    wasSigned = signed();
    if (!bridge) { off('This page cannot reach a Syok account here, so connectors are off.'); refresh.disabled = true; return false; }
    if (!wasSigned) { off('You are not signed in, so connectors are off.', true); offTip(refresh, true, 'Sign in first to load your connections.'); return false; }
    const seq = ++loadSeq;
    listing = true; offTip(refresh, false); refresh.disabled = true; signIn.hidden = true;
    if (!data) tell(gate, 'Reading your connectors…');
    const r = await client.list();
    if (seq !== loadSeq) return false;
    listing = false; refresh.disabled = false;
    if (!r.ok) { off(r.message, r.kind === 'signin'); return false; }
    data = r.value;
    block(mcpSet, '');
    for (const p of [apiSet, plugSet]) block(p, noWebApi);
    tell(gate, '');
    count.textContent = `${data.used} of ${data.maxCustom} of your own connectors used.${data.skipped ? ` ${plural(data.skipped, 'entry')} from your router could not be read and is left out.` : ''}`;
    mcpLimit.hidden = data.used < data.maxCustom;
    mcpLimit.textContent = `You have used all ${data.maxCustom}. Adding works only with a name you already use (it replaces that one); otherwise remove one first.`;
    const sorted = [...data.servers].sort((a, b) => Number(b.custom) - Number(a.custom));
    yours.replaceChildren(...sorted.map(row));
    readyList.replaceChildren(...data.servers.filter((s) => !s.custom).map((s) => el('li', {}, el('div', { className: 'cx-head' },
      el('div', { className: 'cx-grow' }, el('b', { textContent: s.label }), el('small', { textContent: s.host }), ...(s.about ? [el('p', { textContent: s.about })] : [])),
      ...(s.takesKey ? [el('span', { className: `ws-pill ${s.hasKey ? 'ok' : ''}`, textContent: s.hasKey ? 'Key saved' : 'Takes a key' })] : [])))));
    if (done) tell(yoursStatus, done);
    return true;
  }
  refresh.addEventListener('click', () => { tell(yoursStatus, ''); load(); });
  /* signing in or out, or finishing an app's sign-in in another tab, is noticed when the person comes back */
  window.addEventListener('focus', () => {
    if (root.hidden || listing) return;
    if (signed() !== wasSigned) load();
    else if (waitingSignIn) { waitingSignIn = false; load(); }
  });
  window.addEventListener('hashchange', () => { if (!root.hidden && !listing && signed() !== wasSigned) load(); });

  async function finishSignIn() {
    const r = returned;
    returned = null;
    if (!r) return;
    choose(1);
    if (r.error) { tell(mcpStatus, 'The app did not allow the sign-in, so nothing was saved.', true); log('Connector sign-in', false, 'The app did not allow it.'); return; }
    if (!signed()) { tell(mcpStatus, 'Sign in to Syok, then press “Sign in instead” again.', true); return; }
    tell(mcpStatus, 'Finishing the sign-in…');
    const done = await client.send('oauthFinish', [{ state: r.state, code: r.code }], parseAdded);
    log('Connector sign-in', done.ok, done.ok ? done.value.label : 'Finishing was refused.');
    await load();
    tell(mcpStatus, done.ok ? `Signed in. Saved ${done.value.label} with ${plural(done.value.tools, 'tool')}. You can close this tab.` : done.message, !done.ok);
    mcpStatus.scrollIntoView({ block: 'center' });
  }
  Promise.resolve(bridge?.ready?.()).catch(() => {}).then(() => load()).then(finishSignIn);
}
