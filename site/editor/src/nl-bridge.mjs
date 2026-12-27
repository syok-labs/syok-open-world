// A `complete(messages)` backed by the user's own router, through a window.SyokOpenWorldBridge-shaped object.
// Route and shape copied from the Syok app (app/files.js, app/mesh3d.js): POST /v1/chat with
// {bare:true, privateChat:true, temperature, messages}; the reply text is `.text`.
// Errors are thrown as Error with .friendly = true and a plain message; nothing raw escapes.
function friendly(message, code) { const e = new Error(message); e.friendly = true; e.code = code; return e; }

// Router facts (syok-ai-router src/customer-worker-entry.ts): /v1/chat has NO fast tier. It reads `maxTokens` and `model` from the body
// (handleChat ~4347 -> chatCore chatRequest ~5259), and X-Syok-Mode (manual|cost|smart|free|best, routingmode.ts routeOverrideFrom)
// as a per-request ordering header. `model` is sent to whichever provider is tried first, so a name one provider lacks fails over:
// `image` (a data: picture URL) is sent only by "Start from a picture", after the person presses Send.
// `model` and `mode` are therefore opt-in and unset by default; the default only caps the reply length.
export const DEFAULT_MAX_TOKENS = 2000;
export function createBridgeComplete(bridge, { temperature = 0, timeoutMs = 90000, maxTokens = DEFAULT_MAX_TOKENS, model, mode, image, stop } = {}) {
  const stopped = () => friendly('Stopped, so nothing was changed.', 'stopped');
  return async function complete(messages) {
    if (!bridge || typeof bridge.api !== 'function') throw friendly('The Syok connection is not available on this page.', 'no_bridge');
    if (typeof bridge.signedIn === 'function' && !bridge.signedIn()) throw friendly('Please sign in to Syok AI to use words and voice.', 'signed_out');
    if (typeof bridge.isPaid === 'function' && !bridge.isPaid()) throw friendly('Words and voice need a paid Syok AI plan.', 'not_paid');
    const signal = stop?.();   // Talk's Stop: the request is dropped and its answer is never used
    if (signal?.aborted) throw stopped();
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const abort = () => ctl?.abort();
    signal?.addEventListener('abort', abort);
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try {
      const r = await bridge.api('/v1/chat', { method: 'POST', ...(mode ? { headers: { 'X-Syok-Mode': mode } } : {}), ...(ctl ? { signal: ctl.signal } : {}), body: JSON.stringify({ bare: true, privateChat: true, temperature, ...(maxTokens ? { maxTokens } : {}), ...(model ? { model } : {}), messages, ...(image ? { image } : {}) }) });
      if (signal?.aborted) throw stopped();
      const text = r && (typeof r.text === 'string' ? r.text : r.reply);
      if (typeof text !== 'string' || !text.trim()) throw friendly('The AI sent an empty answer. Please try again.', 'empty');
      return text;
    } catch (e) {
      if (signal?.aborted) throw stopped();
      if (e && e.friendly) throw e;
      if (e && (e.status === 401)) throw friendly('Your Syok session ended. Please sign in again.', 'signed_out');
      if (e && (e.status === 402 || e.code === 'paid_feature')) throw friendly('Words and voice need a paid Syok AI plan.', 'not_paid');
      if (e && e.status === 429) throw friendly('Too many requests. Please wait a moment and try again.', 'rate_limited');
      if (e && e.status >= 500) throw friendly('Syok AI is busy right now. Please try again shortly.', 'server');
      if (e && e.name === 'AbortError') throw friendly('The AI took too long to answer. Please try again.', 'timeout');
      throw friendly('Could not reach Syok AI. Check your connection and try again.', 'network');
    } finally { if (timer) clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  };
}
