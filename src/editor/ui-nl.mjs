// Controller for the typed-command box. Pure: no DOM. `nl` is createNl(...) (or a fake), `voice` is createVoice(...) (or a fake).
// State is one of idle / working / done / error, with a message the page shows as-is.
export const READY_MESSAGE = 'Type what to change, then press Build.';

export function createNlController({ nl, voice } = {}) {
  if (!nl || typeof nl.run !== 'function') throw new Error('createNlController needs nl.run');
  let state = { phase: 'idle', message: READY_MESSAGE, applied: 0 };
  const listeners = new Set();
  const set = (next) => { state = next; for (const f of listeners) f({ ...state }); };
  let busy = false;
  return {
    voiceSupported: !!(voice && voice.supported),
    state: () => ({ ...state }),
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
    // Runs one sentence. Never throws; a second call while one is running is ignored.
    async submit(sentence) {
      if (busy) return { ok: false, ignored: true };
      const text = typeof sentence === 'string' ? sentence.trim() : '';
      if (!text) { set({ phase: 'error', message: 'Please type or say what you want to change.', applied: 0 }); return { ok: false }; }
      busy = true;
      set({ phase: 'working', message: 'Working on it…', applied: 0 });
      try {
        const r = await nl.run(text);
        if (r && r.ok) {
          const took = typeof r.elapsedMs === 'number' && r.elapsedMs >= 0 ? ` in ${(r.elapsedMs / 1000).toFixed(1)} s` : '';
          set({ phase: 'done', message: `Done: ${r.applied} ${r.applied === 1 ? 'change' : 'changes'}${took}. Undo reverses it.${r.note ? ` ${r.note}` : ''}`, applied: r.applied, ...(r.note ? { note: r.note } : {}) });
          return { ok: true, applied: r.applied };
        }
        set({ phase: 'error', message: (r && r.error) || 'That did not work. Please try again.', applied: 0 });
        return { ok: false };
      } catch (e) {
        set({ phase: 'error', message: 'Something went wrong. Please try again.', applied: 0 });
        return { ok: false };
      } finally { busy = false; }
    },
    // Listens once. Resolves {ok:true,text} or {ok:false,error}; failures also show in the status line.
    async listen() {
      if (busy) return { ok: false, error: 'Please wait until the current change is finished.' };
      if (!voice || !voice.supported) { set({ phase: 'error', message: 'Voice input is not supported in this browser. Please type instead.', applied: 0 }); return { ok: false }; }
      set({ phase: 'working', message: 'Listening…', applied: 0 });
      let r;
      try { r = await voice.listen(); } catch { r = { ok: false, error: 'Voice input failed. Please try again or type.' }; }
      if (r && r.ok) { set({ phase: 'idle', message: `Heard: “${r.text}”`, applied: 0 }); return r; }
      set({ phase: 'error', message: (r && r.error) || 'Voice input failed. Please try again or type.', applied: 0 });
      return { ok: false, error: state.message };
    },
  };
}
