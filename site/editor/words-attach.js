// The Attach button of the words box, and dropping or pasting a file into it. The file goes to the tool that already takes it: a picture to
// "Start from a picture", a document to the Story bible. One plain line says where it went. Nothing is sent: both read the file in this page.
import { attachRoute, linkNote } from './src/wordsinput.mjs';

export function mountWordsAttach() {
  const $ = (id) => document.getElementById(id);
  const form = $('nl-form'), input = $('nl-input'), button = $('nl-attach'), file = $('nl-file'), note = $('nl-attach-note');
  if (!form || !input || !button || !file || !note) return;
  const tell = (text) => { note.textContent = text; note.hidden = !text; };
  // the tool takes the file and calls done with the line to show; with nobody listening, say so
  function hand(event, f, otherwise) {
    const detail = { file: f, taken: false, done: tell };
    document.dispatchEvent(new CustomEvent(event, { detail }));
    if (!detail.taken) tell(otherwise);
  }
  function take(files) {
    const [f] = files;
    if (!f) return;
    const route = attachRoute(f);
    tell('');
    if (route.to === 'picture') hand('syok:picture-attach', f, 'Start from a picture is not available here, so the picture was not taken.');
    else if (route.to === 'bible') hand('syok:bible-attach', f, 'The Story bible needs 3D drawing, which is off here, so the document was not taken.');
    else tell(route.note);
    if (files.length > 1 && route.to) note.textContent += ' Attach one file at a time: only the first was taken.';
  }
  button.addEventListener('click', () => file.click());
  file.addEventListener('change', () => { const list = [...file.files]; file.value = ''; take(list); });
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  form.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  form.addEventListener('drop', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); take([...e.dataTransfer.files]); });
  input.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files ?? [])];
    if (files.length) { e.preventDefault(); take(files); return; }
    const link = linkNote(e.clipboardData?.getData('text') ?? '');   // a pasted link is explained at once, never opened
    if (link) tell(link);
  });
  input.addEventListener('input', () => { if (!linkNote(input.value)) tell(''); });
}
