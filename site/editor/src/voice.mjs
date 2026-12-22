// Wrapper over the browser Web Speech API. `root` is injectable (window or a fake) for tests.
export function createVoice({ root = globalThis, lang = 'en-US' } = {}) {
  const Ctor = root && (root.SpeechRecognition || root.webkitSpeechRecognition);
  const supported = typeof Ctor === 'function';
  return {
    supported,
    // listen() resolves to {ok:true, text} or {ok:false, error} and never rejects.
    listen() {
      if (!supported) return Promise.resolve({ ok: false, error: 'Voice input is not supported in this browser. Please type instead.' });
      return new Promise((resolve) => {
        let done = false;
        const finish = (v) => { if (!done) { done = true; resolve(v); } };
        let rec;
        try {
          rec = new Ctor();
          rec.lang = lang; rec.interimResults = false; rec.continuous = false; rec.maxAlternatives = 1;
          rec.onresult = (ev) => {
            const t = Array.from(ev.results ?? []).map((r) => r[0]?.transcript ?? '').join(' ').trim();
            finish(t ? { ok: true, text: t } : { ok: false, error: 'I did not catch that. Please try again.' });
          };
          rec.onerror = (ev) => {
            const code = ev && ev.error;
            finish({ ok: false, error: code === 'not-allowed' || code === 'service-not-allowed' ? 'Microphone permission was denied.' : code === 'no-speech' ? 'I did not hear anything. Please try again.' : 'Voice input failed. Please try again or type.' });
          };
          rec.onend = () => finish({ ok: false, error: 'I did not catch that. Please try again.' });
          rec.start();
        } catch { finish({ ok: false, error: 'Voice input could not start. Please type instead.' }); }
      });
    },
  };
}
