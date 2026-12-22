import type { Overrides } from './overrides';
import { combineYears, statsByAccount } from './portfolio';
import { saleAdjustments, type Sale } from './sales';
import { isInvested, type AccountBalance, type DepositRow, type HoldingSnapshot, type Snapshot } from './types';

export interface InvestReturns {
  years: { year: number; returnPct: number; partial: boolean }[];
  /** return so far this year (null if unknown) */ ytd: number | null; ytdYear: number | null;
  /** simple average of the yearly returns */ avg: number | null;
  /** compound yearly rate over the same years */ cagr: number | null;
  best: number | null; worst: number | null; yearCount: number;
}

/** Your own investing results: the yearly returns of the ETF tab, across all investment accounts. */
export function investReturns(accounts: AccountBalance[], history: Snapshot[], snaps: HoldingSnapshot[], deposits: DepositRow[],
  overrides: Overrides = {}, sales: Sale[] = []): InvestReturns {
  const ids = accounts.filter(a => isInvested(a.type)).map(a => a.id);
  const per = statsByAccount(ids, history, snaps, deposits, overrides, saleAdjustments(sales, id => ids.includes(id)));
  const all = combineYears(ids.map(id => per[id]));
  const years = all.filter(y => y.returnPct !== null).map(y => ({ year: y.year, returnPct: y.returnPct as number, partial: y.partial }));
  const thisYear = new Date().getFullYear();
  const cur = years.find(y => y.year === thisYear) ?? null;
  const rs = years.map(y => y.returnPct); // every year the ETF tab shows a return for, the current one included
  const avg = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
  const cagr = rs.length ? (Math.pow(rs.reduce((p, r) => p * (1 + r / 100), 1), 1 / rs.length) - 1) * 100 : null;
  return { years, ytd: cur ? cur.returnPct : null, ytdYear: cur ? cur.year : null, avg, cagr, best: rs.length ? Math.max(...rs) : null, worst: rs.length ? Math.min(...rs) : null, yearCount: rs.length };
}
