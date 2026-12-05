import { sum } from './calc';
import { completeMonths } from './freedom';
import type { FcPoint } from './lens';
import type { AnyExpense, Category, MonthSummary } from './types';

const key = (m: { year: number; month: number }) => m.year * 12 + m.month;

/** Where this month is heading: what is spent plus the expected cost of the days that are left. */
export function monthPace(expectedSpend: number, expectedIncome: number, spent: number, now = new Date()) {
  const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const frac = Math.min(1, now.getDate() / dim);
  const projected = spent + (1 - frac) * expectedSpend;
  const planned = frac * expectedSpend; // what a normal month would have spent by now
  return { dim, day: now.getDate(), frac, projected, planned, ahead: spent - planned, saving: expectedIncome - projected,
    rate: expectedIncome > 0 ? (expectedIncome - projected) / expectedIncome : 0 };
}

export interface Driver { id: number; name: string; recent: number; before: number; delta: number }
/** Categories whose monthly average moved most between the 3 months before and the latest 3 (what is pushing the forecast). */
export function drivers(months: MonthSummary[], expenses: AnyExpense[], cats: Category[], now = new Date(), top = 5): Driver[] {
  const done = completeMonths(months, now);
  if (done.length < 4) return [];
  const recent = new Set(done.slice(-3).map(key)), before = new Set(done.slice(-6, -3).map(key));
  const r = new Map<number, number>(), b = new Map<number, number>();
  for (const e of expenses) {
    const k = key(e);
    if (recent.has(k)) r.set(e.category_id, (r.get(e.category_id) ?? 0) + e.amount);
    else if (before.has(k)) b.set(e.category_id, (b.get(e.category_id) ?? 0) + e.amount);
  }
  const nb = Math.max(1, before.size);
  return cats.map(c => { const rc = (r.get(c.id) ?? 0) / 3, bc = (b.get(c.id) ?? 0) / nb; return { id: c.id, name: c.name, recent: rc, before: bc, delta: rc - bc }; })
    .filter(d => Math.abs(d.delta) >= 1).sort((a, b2) => Math.abs(b2.delta) - Math.abs(a.delta)).slice(0, top);
}

export interface Scenario { cutPct: number; incomePct: number; extraSaving: number }
export interface Outlook { saving: number; income: number; spend: number; rate: number; base: number; gain: number; monthly: number[] }
/** Total saved over the forecast months, with a spending cut, an income change and a fixed extra monthly saving applied. */
export function scenario(points: FcPoint[], s: Scenario): Outlook {
  const monthly = points.map(p => p.income * (1 + s.incomePct / 100) - p.expenses * (1 - s.cutPct / 100));
  const base = sum(points.map(p => p.income - p.expenses));
  const income = sum(points.map(p => p.income * (1 + s.incomePct / 100)));
  const spend = sum(points.map(p => p.expenses * (1 - s.cutPct / 100)));
  const saving = sum(monthly) + s.extraSaving * points.length;
  return { saving, income, spend, rate: income > 0 ? saving / income : 0, base, gain: saving - base, monthly: monthly.map(v => v + s.extraSaving) };
}

import type { Heat, HeatRow } from './lens';

/** A cell that ran well above its category's own average (and by enough dollars to matter). */
export const isSpike = (v: number, r: HeatRow) => r.avg > 0 && v >= r.avg * 1.5 && v - r.avg >= 20;
/** How uneven a category is across the months (standard deviation / average). */
export const volatility = (r: HeatRow) => {
  if (r.avg <= 0) return 0;
  return Math.sqrt(r.cells.reduce((s, v) => s + (v - r.avg) ** 2, 0) / r.cells.length) / r.avg;
};

/** The headline facts for a heatmap: where money ran hottest, which month cost most/least, what is steadiest/most erratic. */
export function heatInsights(h: Heat) {
  const totals = h.months.map((_, i) => h.rows.reduce((s, r) => s + r.cells[i], 0));
  const grand = totals.reduce((a, b) => a + b, 0);
  let hot = { row: h.rows[0], i: 0, v: 0, over: 0 };
  for (const r of h.rows) r.cells.forEach((v, i) => { if (v - r.avg > hot.over) hot = { row: r, i, v, over: v - r.avg }; });
  const hi = totals.indexOf(Math.max(...totals)), lo = totals.indexOf(Math.min(...totals));
  const withVol = h.rows.filter(r => r.total > 0).map(r => ({ r, v: volatility(r) }));
  const erratic = [...withVol].sort((a, b) => b.v - a.v)[0], steady = [...withVol].filter(x => x.r.avg >= 20).sort((a, b) => a.v - b.v)[0];
  return { totals, grand, hot, hiMonth: hi, loMonth: lo, erratic, steady, biggest: h.rows[0], biggestShare: grand > 0 ? h.rows[0].total / grand : 0, spikes: h.rows.reduce((n, r) => n + r.cells.filter(v => isSpike(v, r)).length, 0) };
}
