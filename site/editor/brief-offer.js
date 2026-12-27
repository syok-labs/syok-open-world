// When the first sentence typed into an empty brief describes what the person wants, one button offers to keep it as the brief's "In your words".
// Nothing else is filled in and nothing is guessed: only a press saves it, as one Undo step.
import { describesWanted, briefOf } from './src/brief.mjs';
import { normalizeBible } from './src/bible.mjs';

export function mountBriefOffer({ app, say }) {
  const form = document.getElementById('nl-form'), input = document.getElementById('nl-input');
  const offer = document.getElementById('brief-offer'), use = document.getElementById('brief-use');
  if (!form || !input || !offer || !use) return;
  let seen = false, words = '';
  const hide = () => { offer.hidden = true; words = ''; };
  form.addEventListener('submit', () => {
    if (seen || briefOf(app.nlStore().getWorld()) || !input.value.trim()) return;
    seen = true;
    if (!describesWanted(input.value)) return;
    words = input.value;
    offer.hidden = false;
  }, true);
  use.addEventListener('click', () => {
    const bible = structuredClone(app.bible());
    bible.brief = { ...bible.brief, words };
    const done = app.setBible({ op: 'set_bible', bible: normalizeBible(bible) });
    if (done.ok) document.dispatchEvent(new CustomEvent('syok:brief-words', { detail: words }));
    say(done.ok ? { ok: true, message: 'Saved as your brief, in your words. Undo takes it back.' } : done);
    hide();
  });
  app.subscribe((ev) => { if (ev?.reframe) { seen = false; hide(); } else if (words && briefOf(app.nlStore().getWorld())) hide(); });
}
