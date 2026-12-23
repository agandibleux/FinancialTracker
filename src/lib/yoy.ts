import type { MonthSummary } from './types';

/** % change from `was` to `now`; null when there is nothing to measure against. */
export const pctChange = (now: number, was: number) => (was ? ((now - was) / Math.abs(was)) * 100 : null);

/** A year against another (the one before, unless told otherwise), using only the months both have, so a part year is never set against a full one. */
export function compareYears(months: MonthSummary[], year: number, get: (m: MonthSummary) => number, against = year - 1) {
  const rows = months.filter(m => m.year === year).sort((a, b) => a.month - b.month).flatMap(m => {
    const p = months.find(x => x.year === against && x.month === m.month);
    if (!p) return [];
    const now = get(m), was = get(p);
    return [{ month: m.month, now, was, diff: now - was, pct: pctChange(now, was) }];
  });
  const total = rows.reduce((t, r) => t + r.now, 0), totalWas = rows.reduce((t, r) => t + r.was, 0);
  const n = rows.length || 1;
  const byDiff = [...rows].sort((a, b) => b.diff - a.diff);
  return {
    rows, total, totalWas, avg: total / n, avgWas: totalWas / n, pct: pctChange(total, totalWas),
    up: rows.filter(r => r.diff > 0.005).length, down: rows.filter(r => r.diff < -0.005).length,
    rise: byDiff[0] && byDiff[0].diff > 0.005 ? byDiff[0] : undefined,
    drop: byDiff.length && byDiff[byDiff.length - 1].diff < -0.005 ? byDiff[byDiff.length - 1] : undefined,
  };
}
