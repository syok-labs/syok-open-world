// Words to applied operations, in the browser. The model call is injected (`complete(messages)`),
// so this is testable. Uses words.mjs for the prompt, the JSON reading and the validate-and-retry.
import { wordsToOps, extractJson } from './words.mjs';
import { applyOperations, opWarnings, validNames } from './ops.mjs';
import { briefPromptText, guardKeep } from './brief.mjs';

export const DEFAULT_SUMMARY_CHARS = 2500;
export const RETRY_SUMMARY_CHARS = 600; // a retry never resends the whole world, only this much

const r1 = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10) / 10 : 0);

// Compact text form for the prompt: `layer (count): id kind x,z; ...` (y omitted: objects stand on the ground).
// Same information the model needs (ids to move/remove, kinds, where things are), a fraction of the JSON size.
export function summaryText(world, maxChars = DEFAULT_SUMMARY_CHARS) {
  const layers = Object.entries(world.layers ?? {});
  const render = (cap) => {
    const lines = [`world: ${world.name ?? ''}`];
    for (const [name, layer] of layers) {
      const items = layer.items ?? [];
      const shown = items.slice(0, cap).map((it) => `${it.id} ${it.kind} ${r1(it.position?.[0])},${r1(it.position?.[2])}`);
      lines.push(`${name} (${items.length}${items.length > cap ? `, first ${cap}` : ''}): ${shown.join('; ')}`);
    }
    return lines.join('\n');
  };
  let cap = 200;
  let t = render(cap);
  while (t.length > maxChars && cap > 0) { cap = Math.floor(cap / 2); t = render(cap); }
  return t.length > maxChars ? t.slice(0, maxChars) : t;
}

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

// What a retry adds after the error: the type of the refusal and the names that would have been accepted. The first prompt is never touched, and a
// retry that is already long (a big echoed reply and a long error) is left alone, so no prompt cap is raised.
export const RETRY_HINT_ROOM = 2300;
export function retryHint(reply, world) {
  let ops;
  try {
    ops = extractJson(reply);
    if (ops && !Array.isArray(ops) && Array.isArray(ops.operations)) ops = ops.operations;
    if (!Array.isArray(ops)) return 'Error type: bad_value.';
  } catch { return 'Error type: bad_value.'; }
  try { applyOperations(world, ops, { strictKinds: true }); return ''; } catch (e) {
    const names = validNames(e.type, e.op);
    return `Error type: ${e.type}.${names && !/allowed:/.test(e.message) ? ` Valid names: ${names}.` : ''}`;
  }
}

export function createNl({ store, complete, maxAttempts = 3, summaryChars = DEFAULT_SUMMARY_CHARS, now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) }) {
  if (!store || typeof complete !== 'function') throw new Error('createNl needs a store and a complete function');
  return {
    async run(sentence) {
      if (typeof sentence !== 'string' || !sentence.trim()) return { ok: false, applied: 0, attempts: 0, error: 'Please type or say what you want to change.' };
      const t0 = now();
      const world = store.getWorld();
      const summary = summaryText(world, summaryChars);
      const brief = briefPromptText(world);   // goes with the request, not in the fixed instructions (words.mjs is unchanged)
      const retrySummary = summaryText(world, RETRY_SUMMARY_CHARS);
      const timing = { attempts: [], totalMs: 0 };
      let lastReply = '';
      let lastError = null;
      const callModel = async (messages) => {
        const m = messages.map((x) => ({ ...x }));
        const first = m.length <= 2; // later calls carry the failed reply and the error; they get only a small world excerpt
        m[1].content = first ? `Current world (summary):\n${summary}${brief}\n\nRequest: ${sentence}` : `Request: ${sentence}${brief}\nWorld excerpt (partial):\n${retrySummary}`;
        if (!first) {
          const hint = retryHint(lastReply, world), last = m[m.length - 1];
          const extra = m.slice(2).reduce((n, x) => n + String(x.content).length, 0);
          if (hint && extra + hint.length + 1 <= RETRY_HINT_ROOM) last.content = last.content.replace('\nAnswer again', () => `\n${hint}\nAnswer again`);
        }
        const promptChars = m.reduce((n, x) => n + String(x.content).length, 0);
        const t = now();
        const rec = { n: timing.attempts.length + 1, ms: 0, promptChars, replyChars: 0, ok: false };
        timing.attempts.push(rec);
        try { lastReply = await complete(m); rec.ok = true; rec.replyChars = typeof lastReply === 'string' ? lastReply.length : 0; } catch (e) { lastError = e; throw e; } finally { rec.ms = Math.round(now() - t); }
        return lastReply;
      };
      const finish = (o) => { timing.totalMs = Math.round(now() - t0); timing.promptChars = timing.attempts.reduce((n, a) => n + a.promptChars, 0); return { ...o, elapsedMs: timing.totalMs, timing }; };
      const r = await wordsToOps({ sentence, world, callModel, maxRetries: Math.max(0, maxAttempts - 1) });
      if (lastError && lastError.friendly) return finish({ ok: false, applied: 0, attempts: r.attempts, error: lastError.message });
      if (!r.ok) return finish({ ok: false, applied: 0, attempts: r.attempts, error: `Could not turn that into a valid change after ${r.attempts} tries. ${r.errors.at(-1) ?? ''}`.trim() });
      let ops = extractJson(lastReply);
      if (ops && !Array.isArray(ops) && Array.isArray(ops.operations)) ops = ops.operations;
      if (!ops.length) return finish({ ok: false, applied: 0, attempts: r.attempts, error: 'That request cannot be done with the available operations.' });
      const guard = guardKeep(store.getWorld(), ops);   // the brief's Keep list: the AI may not remove or rename those
      if (!guard.ops.length) return finish({ ok: false, applied: 0, attempts: r.attempts, error: guard.line });
      try { store.apply(guard.ops); } catch (e) { return finish({ ok: false, applied: 0, attempts: r.attempts, error: e.message }); }
      return finish({ ok: true, applied: guard.ops.length, attempts: r.attempts, error: null, warnings: opWarnings(guard.ops), ...(guard.line ? { note: guard.line } : {}) });
    },
  };
}
