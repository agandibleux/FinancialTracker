import { combineYears, yearlyStats, type YearStat } from './portfolio';
import { isInvested, type AccountBalance, type DepositRow, type HoldingSnapshot, type Snapshot } from './types';

export interface InvestReturns {
  years: { year: number; returnPct: number; partial: boolean }[];
  /** return so far this year (null if unknown) */ ytd: number | null; ytdYear: number | null;
  /** simple average of the full years we know */ avg: number | null;
  /** compound yearly rate over the same full years */ cagr: number | null;
  best: number | null; worst: number | null; fullYears: number;
}

/** Your own investing results, from recorded balances, deposits and daily holdings (the same method as the ETF page, without hand corrections). */
export function investReturns(accounts: AccountBalance[], history: Snapshot[], snaps: HoldingSnapshot[], deposits: DepositRow[]): InvestReturns {
  const ids = accounts.filter(a => isInvested(a.type)).map(a => a.id);
  const per: YearStat[][] = ids.map(id => {
    const saved: Record<number, number> = {};
    for (const d of deposits) if (d.account_id === id) saved[d.year] = (saved[d.year] ?? 0) + d.amount;
    const yrs = history.filter(b => b.account_id === id).map(b => Number(b.date.slice(0, 4)));
    if (yrs.length) delete saved[Math.min(...yrs)]; // the first year also holds everything deposited before it
    return yearlyStats(history, snaps, new Set([id]), saved, {});
  }).filter(p => p.length);
  const all = per.length ? combineYears(per) : [];
  const years = all.filter(y => y.returnPct !== null).map(y => ({ year: y.year, returnPct: y.returnPct as number, partial: y.partial }));
  const thisYear = new Date().getFullYear();
  const cur = years.find(y => y.year === thisYear) ?? null;
  const full = years.filter(y => !y.partial && y.year < thisYear);
  const use = full.length ? full : years.filter(y => y.year < thisYear);
  const rs = use.map(y => y.returnPct);
  const avg = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
  const cagr = rs.length ? (Math.pow(rs.reduce((p, r) => p * (1 + r / 100), 1), 1 / rs.length) - 1) * 100 : null;
  return { years, ytd: cur ? cur.returnPct : null, ytdYear: cur ? cur.year : null, avg, cagr, best: rs.length ? Math.max(...rs) : null, worst: rs.length ? Math.min(...rs) : null, fullYears: rs.length };
}
