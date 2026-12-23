import { describe, expect, it } from 'vitest';
import { chainedReturn, monthlyBalances, type YearStat } from './portfolio';

const y = (returnPct: number | null, profit: number | null) => ({ returnPct, profit }) as YearStat;

describe('account comparison', () => {
  it('chains only the years with a known return', () => {
    const c = chainedReturn([y(10, 100), y(null, null), y(-5, -20)]);
    expect(c.pct).toBeCloseTo(4.5, 6);
    expect([c.profit, c.years]).toEqual([80, 2]);
    expect(chainedReturn([y(null, null)])).toEqual({ pct: null, profit: null, years: 0 });
  });
  it('carries each balance forward month by month', () => {
    const rows = monthlyBalances([
      { account_id: 1, date: '2025-11-02', balance: 10 }, { account_id: 1, date: '2025-11-30', balance: 20 },
      { account_id: 2, date: '2026-01-15', balance: 5 },
    ], [1, 2]);
    expect(rows).toEqual([{ month: '2025-11', a1: 20 }, { month: '2025-12', a1: 20 }, { month: '2026-01', a1: 20, a2: 5 }]);
  });
});
