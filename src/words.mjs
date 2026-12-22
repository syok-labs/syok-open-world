// Words become checked operations: ask a model for a JSON list of operations,
// check them with applyOperations, and feed any error back for a retry.
import { LAYERS, LABELS } from './world.mjs';
import { KINDS, ALIASES } from './kinds.mjs';
import { OP_NAMES, OP_SHAPES, applyOperations } from './ops.mjs';

// One line per kind: name and every parameter with its range and default. Descriptions are left out on purpose:
// the kind names are plain words and the prompt is sent on every request (see test/latency.test.mjs for the size cap).
export const kindLines = () => Object.values(KINDS).map((k) => `- ${k.name}: ${k.params.map((p) => `${p.name} ${p.min}..${p.max} (default ${p.default})`).join(', ')}`);

// Terse operation shapes, same fields as OP_SHAPES in ops.mjs. Any op missing here falls back to its long OP_SHAPES line,
// and test/latency.test.mjs fails if a new op appears without a compact line.
export const COMPACT_SHAPES = {
  add_item: '{"op":"add_item","layer":LAYER,"id":str,"kind":KIND,"label"?:LABEL,"position"?:[x,y,z],"params"?:{name:number},"rotationY"?:deg}',
  remove_item: '{"op":"remove_item","layer":LAYER,"id":existing}',
  set_label: '{"op":"set_label","layer":LAYER,"label":LABEL}',
  move_item: '{"op":"move_item","layer":LAYER,"id":existing,"position":[x,y,z]}',
  rotate_item: '{"op":"rotate_item","layer":LAYER,"id":existing,"rotationY":deg}',
  set_params: '{"op":"set_params","layer":LAYER,"id":existing,"params":{name:number}}',
  set_sky: '{"op":"set_sky","hour"?:0..24,"weather"?:"clear"|"overcast"|"rain"|"snow"|"fog","amount"?:0..1}',
  add_cast: '{"op":"add_cast","id":str,"kind":"person"|"vehicle"|"crowd","position":[x,y,z],"heading"?:deg}',
  remove_cast: '{"op":"remove_cast","id":existing}',
  set_cast: '{"op":"set_cast","id":existing,"position"?:[x,y,z],"heading"?:deg}',
  set_face: '{"op":"set_face","id":existing,"gender"?:str,"expression"?:str,"seed"?:n}',
  add_camera: '{"op":"add_camera","id":str,"focalLength"?:mm}',
  set_camera: '{"op":"set_camera","id":existing,"focalLength"?:mm}',
  add_keyframe: '{"op":"add_keyframe","camera":id,"t":s,"position":[x,y,z],"target":[x,y,z]}',
  set_cut_list: '{"op":"set_cut_list","cuts":[{"camera":id,"start":s,"end":s}]}',
  terrain_create: '{"op":"terrain_create","size"?:2..513,"cell"?:m,"seed"?:n,"amplitude"?:0..100}',
  terrain_brush: '{"op":"terrain_brush","tool":"raise"|"lower"|"smooth"|"flatten"|"paint","x":n,"z":n,"radius":n>0,"strength"?:n,"material"?:"grass"|"dirt"|"sand"|"rock"|"snow" (paint),"height"?:n (flatten)}',
};

export function buildPrompt(sentence, world) {
  const system = [
    'Edit a 3D world. Reply with ONLY a JSON array of operations: no prose, no code fences. If impossible, reply [].',
    'Operations (no others):',
    ...OP_NAMES.map((n) => `- ${COMPACT_SHAPES[n] ?? OP_SHAPES[n] ?? n}`),
    `LAYER: ${LAYERS.join(', ')}. LABEL: ${LABELS.join(', ')}.`,
    `KIND must be exactly one of these ${Object.keys(KINDS).length} (alias: ${Object.entries(ALIASES).map(([a, b]) => `${a}=${b}`).join(', ')}); any other spelling is refused:`,
    ...kindLines(),
    'Params are numbers, clamped to range; unknown names refused. Objects stand on the ground at [x,0,z]; rotationY in degrees. Ids unique within a layer; only remove or move ids that exist. terrain_create before terrain_brush.',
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

// A failed reply is echoed back on retry; very long ones are cut so the retry stays small.
const MAX_ECHO = 1500;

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
      const next = applyOperations(world, ops, { strictKinds: true });
      return { ok: true, world: next, attempts, errors };
    } catch (e) {
      errors.push(e.message);
      if (e && e.friendly) break; // sign-in, plan, timeout or network problems: asking again at once cannot fix them and would multiply the wait
      if (typeof reply === 'string') messages.push({ role: 'assistant', content: reply.length > MAX_ECHO ? reply.slice(0, MAX_ECHO) : reply });
      messages.push({ role: 'user', content: `That failed: ${e.message}\nAnswer again with ONLY the corrected JSON array of operations.` });
    }
  }
  return { ok: false, world: structuredClone(world), attempts, errors };
}
