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
export const storeOverrides = (o: Overrides) => { try { localStorage.setItem('yearly-overrides', JSON.stringify(o)); } catch { /* ignore */ } };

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
