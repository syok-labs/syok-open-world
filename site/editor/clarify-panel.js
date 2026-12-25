// The one short question before a words request is sent (rules in ./src/clarify.mjs: fixed rules, no model call, nothing sent anywhere).
// go(text) asks first when the sentence is too vague; otherwise, or after Skip or a pick, it hands the sentence to the words controller.
import { clarify, withChoice } from './src/clarify.mjs';

export function mountClarify({ root, nlCtl, input }) {
  const question = root.querySelector('#nl-clarify-question'), list = root.querySelector('#nl-clarify-choices'), skip = root.querySelector('#nl-clarify-skip');
  let pending = null;
  const close = () => { pending = null; root.hidden = true; list.textContent = ''; root.dataset.rule = ''; };
  const send = (text) => { close(); return nlCtl.submit(text); };
  skip.addEventListener('click', () => { if (pending) { const t = pending.text; send(t); } });
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b || !pending) return;
    const text = pending.text, picked = pending.q.choices[Number(b.dataset.i)];
    input.value = withChoice(text, picked);
    send(input.value);
  });
  return {
    go(sentence) {
      const text = typeof sentence === 'string' ? sentence.trim() : '';
      const q = text && !nlCtl.handles?.(text) ? clarify(text) : null;   // a director request is not asked the words box's question
      if (!q) return send(sentence);
      pending = { text, q };
      question.textContent = q.question;
      list.textContent = '';
      q.choices.forEach((c, i) => {
        const b = document.createElement('button');
        b.type = 'button'; b.dataset.i = String(i); b.textContent = c.label;
        b.dataset.tip = `Answers the question with: ${c.label}.`;
        list.append(b);
      });
      root.dataset.rule = q.rule; root.hidden = false;
      return Promise.resolve({ ok: false, asked: true });
    },
    cancel: close,
  };
}
