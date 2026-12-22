// Words become checked operations: ask a model for a JSON list of operations,
// check them with applyOperations, and feed any error back for a retry.
import { LAYERS, LABELS } from './world.mjs';
import { OP_NAMES, OP_SHAPES, applyOperations } from './ops.mjs';

export function buildPrompt(sentence, world) {
  const system = [
    'You edit a 3D world file by answering with operations.',
    'Answer with ONLY a JSON array of operations. No prose, no code fences.',
    `Allowed operations (and no others): ${OP_NAMES.join(', ')}.`,
    ...OP_NAMES.map((n) => `- ${n}: ${OP_SHAPES[n] ?? ''}`),
    `LAYER is one of: ${LAYERS.join(', ')}.`,
    `LABEL is one of: ${LABELS.join(', ')}.`,
    'Item ids must be unique within a layer. Only remove or move ids that exist.',
    'If the request cannot be done with these operations, answer [].',
  ].join('\n');
  const user = `Current world:\n${JSON.stringify(world)}\n\nRequest: ${sentence}`;
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

// Find the first balanced JSON array/object in text, tolerating fences and prose.
export function extractJson(text) {
  if (typeof text !== 'string') throw new Error('model reply is not text');
  const candidates = [];
  const fence = /```(?:json)?\s*([\s\S]*?)```/gi;
  let m;
  while ((m = fence.exec(text))) candidates.push(m[1]);
  candidates.push(text);
  for (const c of candidates) {
    const r = scan(c);
    if (r !== undefined) return r;
  }
  throw new Error('no valid JSON found in reply');
}

function scan(s) {
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '[' && s[i] !== '{') continue;
    const end = balanced(s, i);
    if (end < 0) continue;
    try { return JSON.parse(s.slice(i, end + 1)); } catch { /* keep looking */ }
  }
  return undefined;
}

function balanced(s, start) {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

export async function wordsToOps({ sentence, world, callModel, maxRetries = 2 }) {
  const messages = buildPrompt(sentence, world);
  const errors = [];
  let attempts = 0;
  for (let n = 0; n <= maxRetries; n++) {
    attempts++;
    let reply;
    try {
      reply = await callModel(messages);
      let ops = extractJson(reply);
      if (ops && !Array.isArray(ops) && Array.isArray(ops.operations)) ops = ops.operations;
      if (!Array.isArray(ops)) throw new Error('reply JSON must be an array of operations');
      const next = applyOperations(world, ops);
      return { ok: true, world: next, attempts, errors };
    } catch (e) {
      errors.push(e.message);
      if (typeof reply === 'string') messages.push({ role: 'assistant', content: reply });
      messages.push({ role: 'user', content: `That failed: ${e.message}\nAnswer again with ONLY the corrected JSON array of operations.` });
    }
  }
  return { ok: false, world: structuredClone(world), attempts, errors };
}
