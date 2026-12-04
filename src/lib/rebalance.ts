import type { Row } from './portfolio';

export interface BuyLine {
  id?: number; ticker: string; price: number;
  amount: number; shares: number;
  /** share of the WHOLE account (everything held, off-plan ETFs included, cash excluded) */
  before: number; after: number; target: number;
  /** share of the planned ETFs only (those with an Ideal %), after buying */
  planAfter: number;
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
  // Ideal % are shares of the PLAN only: ETFs you hold that have no Ideal % still count toward asset class and geography,
  // but they don't make the planned ETFs look under-weight.
  const total0 = elig.reduce((s, r) => s + r.value, 0);
  const out: Suggestion = { lines: [], leftover: Math.max(0, r2(amount)), targetSum, warning: '' };
  if (amount <= 0 || !elig.length) {
    if (!elig.length) out.warning = 'No holding has an Ideal % and a price, so there is nothing to suggest.';
    return out;
  }
  if (Math.abs(targetSum - 100) > 0.5) out.warning = `Ideal % add up to ${targetSum.toFixed(2)}%, not 100%. Suggestions follow the targets as entered.`;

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
  const acctTotal = held.reduce((t, r) => t + r.value, 0), acctAfter = acctTotal + spent; // whole account, off-plan ETFs included
  out.lines = elig.map((r, i) => {
    const amt = r2(shares[i] * r.price);
    return {
      id: r.id, ticker: r.ticker, price: r.price, amount: amt, shares: shares[i],
      before: acctTotal ? (r.value / acctTotal) * 100 : 0, after: acctAfter ? ((r.value + amt) / acctAfter) * 100 : 0, target: r.target_pct,
      planAfter: totalAfter ? ((r.value + amt) / totalAfter) * 100 : 0,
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

/* ---------- geography-aware buying across the whole portfolio ---------- */

export interface Geo { usa: number; can: number; other_geo: number }
export const GEO_KEYS = ['usa', 'can', 'other_geo'] as const;
export const GEO_LABEL: Record<typeof GEO_KEYS[number], string> = { usa: 'USA', can: 'Canada', other_geo: 'Other' };

/** Value-weighted geography (in %) of a set of holdings; cash is ignored. */
export function geoMix(rows: Row[]): Geo {
  const held = rows.filter(r => !isCash(r));
  const total = held.reduce((s, r) => s + r.value, 0);
  const out: Geo = { usa: 0, can: 0, other_geo: 0 };
  if (!total) return out;
  for (const k of GEO_KEYS) out[k] = held.reduce((s, r) => s + (r.value * (r[k] ?? 0)) / 100, 0) / total * 100;
  return out;
}

/** What a holding is worth for the portfolio mix: its market value, or its cost when no price has come in yet (so it is never silently left out). */
export const mixValue = (r: Row) => (r.value > 0 ? r.value : r.shares * r.avg_price);

export const CLS_KEYS = ['stocks', 'bonds', 'other_cls'] as const;
export const CLS_LABEL: Record<typeof CLS_KEYS[number], string> = { stocks: 'Stocks', bonds: 'Bonds', other_cls: 'Other (gold…)' };
export type Mix = Record<string, number>;
export interface MixDim { keys: readonly string[]; target: Mix; weight: number }

/** Value-weighted mix (in %) over any set of percentage columns of the holdings; cash is ignored. */
export function mixOf(rows: Row[], keys: readonly string[]): Mix {
  const held = rows.filter(r => !isCash(r));
  const total = held.reduce((s, r) => s + mixValue(r), 0);
  return Object.fromEntries(keys.map(k => [k, total ? held.reduce((s, r) => s + (mixValue(r) * (((r as any)[k] as number) ?? 0)) / 100, 0) / total * 100 : 0]));
}

export interface GeoAccount { id: number; rows: Row[]; budget: number }
export interface MixSuggestion { byAccount: Map<number, Suggestion>; before: Mix[]; after: Mix[] }
export interface GeoSuggestion { byAccount: Map<number, Suggestion>; before: Geo; after: Geo }

/**
 * Plans all accounts together so the WHOLE portfolio moves toward target mixes, in priority order.
 * Share by share it buys whatever lowers  Σ weight·(mix gap)² + λ·(gap to each ETF's Ideal %)².
 * Give the first dimension (asset class) the biggest weight, then geography; Ideal % only breaks ties.
 * Whole shares only, never sells.
 */
export function suggestBuysMix(accts: GeoAccount[], dims: MixDim[], lambda = 0.05): MixSuggestion {
  const held = accts.map(a => a.rows.filter(r => !isCash(r)));
  const elig = held.map(h => h.filter(r => r.target_pct > 0 && r.price > 0));
  const budgets = accts.map(a => Math.max(0, a.budget));
  const total0 = elig.map(e => e.reduce((s, r) => s + r.value, 0)); // the plan: ETFs with an Ideal %
  const V = held.flat().reduce((s, r) => s + mixValue(r), 0); // everything held, off-plan ETFs included (they count toward asset class and geography)
  const T = V + budgets.reduce((s, x) => s + x, 0);
  const Ta = total0.map((t, a) => t + budgets[a]);
  const col = (r: Row, k: string) => (((r as any)[k] as number) ?? 0) / 100;
  const G = dims.map(d => d.keys.map(k => held.flat().reduce((s, r) => s + mixValue(r) * col(r, k), 0)));
  const tgt = dims.map(d => d.keys.map(k => (T * (d.target[k] ?? 0)) / 100));
  const sh = elig.map(e => e.map(() => 0));
  const cash = [...budgets];
  const loss = (g: number[][]) => g.reduce((s, gd, di) => s + dims[di].weight * gd.reduce((t, x, ki) => t + ((x - tgt[di][ki]) / T) ** 2, 0), 0);
  const term = (a: number, add?: number) => Ta[a] ? elig[a].reduce((s, r, i) => {
    const v = r.value + (sh[a][i] + (add === i ? 1 : 0)) * r.price;
    const wt = v / Ta[a], ideal = r.target_pct / 100;
    // guard rail: asset class / geography may pull an ETF above its Ideal %, but never wildly above it
    const excess = Math.max(0, wt - (ideal * 1.5 + 0.03));
    return s + (wt - ideal) ** 2 + 400 * excess ** 2;
  }, 0) : 0;
  const w = Ta.map(t => (T ? t / T : 0));
  const terms = accts.map((_, a) => term(a));

  for (let guard = 0; guard < 20000 && T > 0; guard++) {
    const others = (a: number) => terms.reduce((s, t, b) => (b === a ? s : s + w[b] * t), 0);
    let best: { a: number; i: number; j: number; t: number } | null = null;
    for (let a = 0; a < accts.length; a++) elig[a].forEach((r, i) => {
      if (r.price > cash[a] + 1e-9) return;
      const g = G.map((gd, di) => gd.map((x, ki) => x + r.price * col(r, dims[di].keys[ki])));
      const ta = term(a, i);
      const j = loss(g) + lambda * (others(a) + w[a] * ta);
      if (!best || j < best.j) best = { a, i, j, t: ta };
    });
    if (!best) break;
    const { a, i, t } = best as { a: number; i: number; t: number };
    const r = elig[a][i];
    sh[a][i]++; cash[a] -= r.price; terms[a] = t;
    dims.forEach((d, di) => d.keys.forEach((k, ki) => { G[di][ki] += r.price * col(r, k); }));
  }

  const byAccount = new Map<number, Suggestion>();
  accts.forEach((acc, a) => {
    const spent = elig[a].reduce((s, r, i) => s + sh[a][i] * r.price, 0);
    const totalAfter = total0[a] + spent;
    const acctTotal = held[a].reduce((t, r) => t + r.value, 0), acctAfter = acctTotal + spent; // whole account, off-plan ETFs included
    const targetSum = held[a].reduce((s, r) => s + r.target_pct, 0);
    const lines = elig[a].map((r, i): BuyLine => {
      const amt = r2(sh[a][i] * r.price);
      return { id: r.id, ticker: r.ticker, price: r.price, amount: amt, shares: sh[a][i], before: acctTotal ? (r.value / acctTotal) * 100 : 0, after: acctAfter ? ((r.value + amt) / acctAfter) * 100 : 0, target: r.target_pct, planAfter: totalAfter ? ((r.value + amt) / totalAfter) * 100 : 0 };
    }).filter(l => l.shares > 0).sort((x, y) => y.amount - x.amount);
    byAccount.set(acc.id, {
      lines, leftover: Math.max(0, r2(budgets[a] - spent)), targetSum,
      warning: !elig[a].length ? 'No holding has an Ideal % and a price, so there is nothing to suggest.'
        : Math.abs(targetSum - 100) > 0.5 ? `Ideal % add up to ${targetSum.toFixed(2)}%, not 100%.` : '',
    });
  });
  const spentAll = budgets.reduce((s, b, a) => s + (b - cash[a]), 0);
  const all = accts.flatMap(a => a.rows);
  return {
    byAccount,
    before: dims.map(d => mixOf(all, d.keys)),
    after: dims.map((d, di) => Object.fromEntries(d.keys.map((k, ki) => [k, V + spentAll > 0 ? (G[di][ki] / (V + spentAll)) * 100 : 0]))),
  };
}

/** Geography only (kept for callers that don't use an asset-class target). */
export function suggestBuysGeo(accts: GeoAccount[], target: Geo, lambda = 0.25): GeoSuggestion {
  const r = suggestBuysMix(accts, [{ keys: GEO_KEYS, target: target as unknown as Mix, weight: 1 }], lambda);
  return { byAccount: r.byAccount, before: r.before[0] as unknown as Geo, after: r.after[0] as unknown as Geo };
}
