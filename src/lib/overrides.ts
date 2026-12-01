import { pushDiff } from './remote';

/** Known totals invested per year, keyed by account id: the Non-registered ETF account's 2025 (opened with $0, $29,050 put in, ended at $34,601.28). */
const SEED_DEPOSITS: Record<string, Record<number, number>> = { '1': { 2025: 29050 } };
/** Hand-corrected figures per account and year: opening balance and top-ups (money put in). */
export type Override = { start?: number; deposit?: number };
export type Overrides = Record<string, Record<number, Override>>;

export function loadOverrides(): Overrides {
  try {
    const saved = localStorage.getItem('yearly-overrides');
    if (saved) return JSON.parse(saved);
    const old: Record<string, Record<number, number>> = JSON.parse(localStorage.getItem('yearly-deposits') ?? JSON.stringify(SEED_DEPOSITS)), out: Overrides = {};
    for (const [id, years] of Object.entries(old)) if (/^\d+$/.test(id)) out[id] = Object.fromEntries(Object.entries(years).map(([y, v]) => [y, { deposit: v }]));
    return out;
  } catch { return {}; }
}
const flat = (o: Overrides) => {
  const m: Record<string, string> = {};
  for (const [id, years] of Object.entries(o)) for (const [y, v] of Object.entries(years)) if (Object.keys(v).length) m[`yo:${id}:${y}`] = JSON.stringify(v);
  return m;
};
/** Saves on this device and in the synced database (only the account-years that changed). */
export const storeOverrides = (o: Overrides) => {
  const prev = flat(loadOverrides());
  try { localStorage.setItem('yearly-overrides', JSON.stringify(o)); } catch { /* ignore */ }
  pushDiff(prev, flat(o));
};
/** Applies what the synced database holds. The first time, figures only typed on this device are uploaded instead. */
export function applyRemoteOverrides(kv: Record<string, string>): Overrides {
  const remote: Overrides = {};
  for (const [k, v] of Object.entries(kv)) if (k.startsWith('yo:')) { const [, id, y] = k.split(':'); (remote[id] ??= {})[Number(y)] = JSON.parse(v); }
  if (!localStorage.getItem('kv-migrated-overrides')) {
    localStorage.setItem('kv-migrated-overrides', '1');
    const local = loadOverrides(), merged: Overrides = { ...remote };
    for (const [id, years] of Object.entries(local)) merged[id] = { ...years, ...(remote[id] ?? {}) };
    pushDiff(flat(remote), flat(merged));
    try { localStorage.setItem('yearly-overrides', JSON.stringify(merged)); } catch { /* ignore */ }
    return merged;
  }
  try { localStorage.setItem('yearly-overrides', JSON.stringify(remote)); } catch { /* ignore */ }
  return remote;
}

/**
 * Adds money put into accounts (closing a month on Monthly entry) to the top-ups of that year.
 * Only years where you typed a top-up number are touched: the amount is ADDED to it, never replaces it.
 * Years without a typed number already include every closed month automatically.
 * Returns true if anything changed.
 */
export function addTopups(year: number, deltas: Record<number, number>): boolean {
  const all = loadOverrides();
  let changed = false;
  for (const [id, d] of Object.entries(deltas)) {
    const cur = all[id]?.[year];
    if (!d || cur?.deposit === undefined) continue;
    all[id] = { ...all[id], [year]: { ...cur, deposit: Math.round((cur.deposit + d) * 100) / 100 } };
    changed = true;
  }
  if (changed) storeOverrides(all);
  return changed;
}
