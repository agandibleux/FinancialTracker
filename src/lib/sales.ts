import { pushDiff } from './remote';

/** A recorded ETF sale. Stored in the synced database (a copy is kept in this browser). */
export interface Sale {
  id: string; date: string; account_id: number; ticker: string; shares: number; price: number;
  proceeds: number; cost: number; gain: number;
  /** where the money went */
  dest: { kind: 'same' } | { kind: 'account'; account_id: number } | { kind: 'out' };
}

const KEY = 'etf-sales';
export const loadSales = (): Sale[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };
const flatSales = (s: Sale[]) => Object.fromEntries(s.map(x => [`sale:${x.id}`, JSON.stringify(x)]));
/** Saves on this device and in the synced database. */
export const storeSales = (s: Sale[]) => {
  const prev = flatSales(loadSales());
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
  pushDiff(prev, flatSales(s));
};
/** Applies what the synced database holds. The first time, sales only recorded on this device are uploaded instead. */
export function applyRemoteSales(kv: Record<string, string>): Sale[] {
  const remote = Object.entries(kv).filter(([k]) => k.startsWith('sale:')).map(([, v]) => JSON.parse(v) as Sale);
  let out = remote;
  if (!localStorage.getItem('kv-migrated-sales')) {
    localStorage.setItem('kv-migrated-sales', '1');
    const ids = new Set(remote.map(x => x.id));
    out = [...remote, ...loadSales().filter(x => !ids.has(x.id))];
    pushDiff(flatSales(remote), flatSales(out));
  }
  try { localStorage.setItem(KEY, JSON.stringify(out)); } catch { /* ignore */ }
  return out;
}

/**
 * Net-deposit adjustments per account and year, so a sale that moves money out of (or into) an account
 * is not mistaken for a market loss (or gain) in the yearly stats.
 * Money that stays in the same account changes nothing.
 */
export function saleAdjustments(sales: Sale[], isInvestAccount: (id: number) => boolean): Record<number, Record<number, number>> {
  const out: Record<number, Record<number, number>> = {};
  const add = (id: number, y: number, v: number) => { (out[id] ??= {})[y] = ((out[id] ??= {})[y] ?? 0) + v; };
  for (const s of sales) {
    if (s.dest.kind === 'same') continue;
    const y = Number(s.date.slice(0, 4));
    add(s.account_id, y, -s.proceeds);
    if (s.dest.kind === 'account' && isInvestAccount(s.dest.account_id)) add(s.dest.account_id, y, s.proceeds);
  }
  return out;
}
