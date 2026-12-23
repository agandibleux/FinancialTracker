import { describe, expect, it } from 'vitest';
import type { MonthSummary } from './types';
import { compareYears } from './yoy';

const m = (year: number, month: number, expenses: number) => ({ year, month, expenses }) as MonthSummary;

describe('compareYears', () => {
  const months = [m(2025, 1, 100), m(2025, 2, 200), m(2025, 3, 999), m(2026, 1, 150), m(2026, 2, 100)];
  it('compares only the months both years have', () => {
    const c = compareYears(months, 2026, x => x.expenses);
    expect(c.rows.map(r => r.month)).toEqual([1, 2]);
    expect([c.total, c.totalWas, c.avg, c.avgWas]).toEqual([250, 300, 125, 150]);
    expect(c.pct).toBeCloseTo(-16.67, 2);
    expect([c.up, c.down, c.rise?.month, c.drop?.month]).toEqual([1, 1, 1, 2]);
  });
  it('compares any two years', () => {
    const c = compareYears([...months, m(2023, 1, 50)], 2026, x => x.expenses, 2023);
    expect([c.total, c.totalWas, c.pct]).toEqual([150, 50, 200]);
  });
  it('has no percentage without an earlier year', () => {
    expect(compareYears(months, 2025, x => x.expenses)).toMatchObject({ rows: [], pct: null, rise: undefined, drop: undefined });
  });
});
