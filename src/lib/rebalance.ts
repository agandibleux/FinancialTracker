import type { Row } from './portfolio';

export interface BuyLine {
  id?: number; ticker: string; price: number;
  amount: number; shares: number;
  before: number; after: number; target: number;
}
export interface Suggestion {
  lines: BuyLine[];
  /** Cash that could not buy a whole share. */
  leftover: number;
  targetSum: number;
  /** Set when the targets can't be followed as given. */
  warning: string;
}

export const CASH_TICKER = 'CASH';
export const isCash = (h: { ticker: string }) => h.ticker.trim().toUpperCase() === CASH_TICKER;

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Contribution-only rebalancing (never sells): spend `amount` on whole shares so holdings move toward their Ideal %.
 * `rows` are the enriched holdings of ONE account; cash lines are ignored (add existing cash to `amount` yourself).
 */
export function suggestBuys(rows: Row[], amount: number): Suggestion {
  const held = rows.filter(r => !isCash(r));
  const targetSum = held.reduce((s, r) => s + r.target_pct, 0);
  const elig = held.filter(r => r.target_pct > 0 && r.price > 0);
  const total0 = held.reduce((s, r) => s + r.value, 0);
  const out: Suggestion = { lines: [], leftover: Math.max(0, r2(amount)), targetSum, warning: '' };
  if (amount <= 0 || !elig.length) {
    if (!elig.length) out.warning = 'No holding has an Ideal % and a price, so there is nothing to suggest.';
    return out;
  }
  if (Math.abs(targetSum - 100) > 0.5) out.warning = `Ideal % add up to ${targetSum.toFixed(1)}%, not 100%. Suggestions follow the targets as entered.`;

  // 1. dollar deficits against the post-contribution total
  const T = total0 + amount;
  const deficit = elig.map(r => Math.max(0, (T * r.target_pct) / 100 - r.value));
  const dSum = deficit.reduce((s, d) => s + d, 0);
  const tSum = elig.reduce((s, r) => s + r.target_pct, 0);
  const dollars = elig.map((r, i) => {
    if (dSum >= amount) return dSum ? (deficit[i] / dSum) * amount : 0;
    return deficit[i] + ((amount - dSum) * r.target_pct) / tSum; // all near target: spread the rest by target
  });

  // 2. whole shares only
  const shares = elig.map((r, i) => Math.floor(dollars[i] / r.price + 1e-9));
  let cash = amount - shares.reduce((s, n, i) => s + n * elig[i].price, 0);

  // 3. carry leftover cash to the most underweight holding it can still afford
  for (;;) {
    let best = -1, bestGap = -Infinity;
    elig.forEach((r, i) => {
      if (r.price > cash + 1e-9) return;
      const gap = (T * r.target_pct) / 100 - (r.value + shares[i] * r.price);
      if (gap > bestGap) { bestGap = gap; best = i; }
    });
    if (best < 0) break;
    shares[best]++; cash -= elig[best].price;
  }

  const spent = shares.reduce((s, n, i) => s + n * elig[i].price, 0);
  const totalAfter = total0 + spent;
  out.lines = elig.map((r, i) => {
    const amt = r2(shares[i] * r.price);
    return {
      id: r.id, ticker: r.ticker, price: r.price, amount: amt, shares: shares[i],
      before: r.weight, after: totalAfter ? ((r.value + amt) / totalAfter) * 100 : 0, target: r.target_pct,
    };
  }).filter(l => l.shares > 0).sort((a, b) => b.amount - a.amount);
  out.leftover = Math.max(0, r2(amount - spent));
  return out;
}

/** Weighted average cost after buying `bought` shares at `price`. */
export function newAvgPrice(oldShares: number, oldAvg: number, bought: number, price: number): number {
  const n = oldShares + bought;
  return n > 0 ? Math.round(((oldShares * oldAvg + bought * price) / n) * 10000) / 10000 : 0;
}
