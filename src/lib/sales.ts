/** A recorded ETF sale. Kept in this browser (like the other yearly-stats corrections). */
export interface Sale {
  id: string; date: string; account_id: number; ticker: string; shares: number; price: number;
  proceeds: number; cost: number; gain: number;
  /** where the money went */
  dest: { kind: 'same' } | { kind: 'account'; account_id: number } | { kind: 'out' };
}

const KEY = 'etf-sales';
export const loadSales = (): Sale[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };
export const storeSales = (s: Sale[]) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } };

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
