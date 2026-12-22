// Words to applied operations, in the browser. The model call is injected (`complete(messages)`),
// so this is testable. Uses words.mjs for the prompt, the JSON reading and the validate-and-retry.
import { wordsToOps, extractJson } from './words.mjs';

export const DEFAULT_SUMMARY_CHARS = 6000;

// Compact world summary: counts, and per item id/kind/position. Large item data (terrain heights etc.) is never sent.
export function summarizeWorld(world, maxChars = DEFAULT_SUMMARY_CHARS) {
  const layers = {};
  const body = (itemCap) => {
    for (const [name, layer] of Object.entries(world.layers ?? {})) {
      const items = layer.items ?? [];
      layers[name] = {
        label: layer.label,
        count: items.length,
        items: items.slice(0, itemCap).map((it) => ({ id: it.id, kind: it.kind, position: it.position })),
        ...(items.length > itemCap ? { omitted: items.length - itemCap } : {}),
      };
    }
    return { name: world.name, layers };
  };
  let cap = 200;
  let s = body(cap);
  while (JSON.stringify(s).length > maxChars && cap > 0) {
    cap = Math.floor(cap / 2);
    s = body(cap);
  }
  return s;
}

export function createNl({ store, complete, maxAttempts = 3, summaryChars = DEFAULT_SUMMARY_CHARS }) {
  if (!store || typeof complete !== 'function') throw new Error('createNl needs a store and a complete function');
  return {
    async run(sentence) {
      if (typeof sentence !== 'string' || !sentence.trim()) return { ok: false, applied: 0, attempts: 0, error: 'Please type or say what you want to change.' };
      const world = store.getWorld();
      const summary = JSON.stringify(summarizeWorld(world, summaryChars));
      let lastReply = '';
      let lastError = null;
      const callModel = async (messages) => {
        const m = messages.map((x) => ({ ...x }));
        m[1].content = `Current world (summary):\n${summary}\n\nRequest: ${sentence}`;
        try { lastReply = await complete(m); } catch (e) { lastError = e; throw e; }
        return lastReply;
      };
      const r = await wordsToOps({ sentence, world, callModel, maxRetries: Math.max(0, maxAttempts - 1) });
      if (lastError && lastError.friendly) return { ok: false, applied: 0, attempts: r.attempts, error: lastError.message };
      if (!r.ok) return { ok: false, applied: 0, attempts: r.attempts, error: `Could not turn that into a valid change after ${r.attempts} tries. ${r.errors.at(-1) ?? ''}`.trim() };
      let ops = extractJson(lastReply);
      if (ops && !Array.isArray(ops) && Array.isArray(ops.operations)) ops = ops.operations;
      if (!ops.length) return { ok: false, applied: 0, attempts: r.attempts, error: 'That request cannot be done with the available operations.' };
      try { store.apply(ops); } catch (e) { return { ok: false, applied: 0, attempts: r.attempts, error: e.message }; }
      return { ok: true, applied: ops.length, attempts: r.attempts, error: null };
    },
  };
}
