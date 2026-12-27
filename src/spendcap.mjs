// The monthly spending limit: the person sets an amount, every dollar estimate that is sent is added up for the month in this browser, and a
// send that would go over is stopped with a plain line. It is an extra stop on top of the estimate, the tick and the press, never instead of
// them. It adds up ESTIMATES (the highest figure shown), not bills, and only in this browser. Pure: no DOM, no storage, no network.
export const CAP_KEY = 'syok-open-world:spend-cap';
export const MAX_CAP = 100000;
const cents = (v) => Math.round(v * 100) / 100;
const money = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const $ = (v) => `US$${v.toFixed(2)}`;
export const monthOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

// The stored text -> { cap: number or null, month, spent, damaged }. Nothing stored is an empty month with no limit. Damaged stops every send
// (we no longer know the limit) until the person sets it again.
export function readCap(text, month) {
  const empty = { cap: null, month, spent: 0, damaged: false };
  if (text === null || text === undefined || text === '') return empty;
  try {
    const s = JSON.parse(text);
    if (s?.v !== 1 || !(s.cap === null || money(s.cap)) || !money(s.spent) || typeof s.month !== 'string') throw new Error('shape');
    return { cap: s.cap, month, spent: s.month === month ? s.spent : 0, damaged: false };   // a new month starts at nothing; the limit stays
  } catch { return { ...empty, damaged: true }; }
}
export const capText = (s) => JSON.stringify({ v: 1, cap: s.cap, month: s.month, spent: s.spent });

// What a typed amount means: a number of dollars, null for "no limit" (empty), or a thrown plain sentence.
export function parseCap(typed) {
  const t = String(typed ?? '').trim().replace(/^(US)?\$\s*/i, '').replace(/,/g, '');
  if (t === '') return null;
  const n = Number(t);
  if (!money(n) || n > MAX_CAP) throw new Error(`Type an amount in US dollars from 0 to ${MAX_CAP}, or leave it empty for no limit.`);
  return cents(n);
}

export const addSpend = (s, usd) => ({ ...s, spent: money(usd) ? cents(s.spent + usd) : s.spent });
export const takeBack = (s, usd) => ({ ...s, spent: money(usd) ? Math.max(0, cents(s.spent - usd)) : s.spent });

// '' when this send may go, else the line that says why not. usd = null when no price is known: it cannot be added, and it is stopped only
// once the limit is already used up.
export function blockedBy(s, usd) {
  if (s.damaged) return 'Not sent: your saved monthly limit could not be read. Set it again under Settings, Usage.';
  if (s.cap === null) return '';
  if (money(usd) ? s.spent + usd > s.cap + 1e-9 : s.spent >= s.cap) {
    return money(usd)
      ? `Not sent: this could cost up to ${$(usd)}, and ${$(s.spent)} of your ${$(s.cap)} monthly limit is already used. You can change the limit under Settings, Usage.`
      : `Not sent: your ${$(s.cap)} monthly limit is used up (${$(s.spent)} added up). You can change the limit under Settings, Usage.`;
  }
  return '';
}
// The words added to an estimate. '' when no limit is set.
export function capNote(s, usd) {
  const line = blockedBy(s, usd);
  if (line) return line.replace('Not sent', 'This will not be sent');
  if (s.cap === null) return '';
  return money(usd) ? `Monthly limit: ${$(s.spent)} of ${$(s.cap)} used; this send adds up to ${$(usd)}.` : `Monthly limit: ${$(s.spent)} of ${$(s.cap)} used. This price is not known, so it is not added up.`;
}
export const monthLine = (s) => `${$(s.spent)} of estimates added up this month${s.cap === null ? '. No limit is set.' : `, out of your ${$(s.cap)} limit.`}`;
