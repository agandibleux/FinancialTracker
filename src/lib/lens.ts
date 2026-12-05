import { sum } from './calc';
import { completeMonths } from './freedom';
import type { AnyExpense, Category, MonthSummary } from './types';

const lifeCost = (m: MonthSummary) => m.expenses - (m.one_off ?? 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const key = (m: { year: number; month: number }) => m.year * 12 + m.month;

/** Working hours per month for a given week. */
export const hoursPerMonth = (hoursPerWeek: number) => (hoursPerWeek * 52) / 12;

/** What one hour of your time earns, after everything you earn in an average month. */
export const hourlyRate = (monthlyIncome: number, hoursPerWeek: number) => {
  const h = hoursPerMonth(hoursPerWeek);
  return h > 0 ? monthlyIncome / h : 0;
};

export interface HeatRow { id: number; name: string; cells: number[]; total: number; avg: number }
export interface Heat { months: MonthSummary[]; rows: HeatRow[] }

/** Category x month grid for the last `n` complete months; the `top` biggest categories by total. */
export function heatmap(months: MonthSummary[], expenses: AnyExpense[], cats: Category[], n = 12, top = 14, now = new Date()): Heat {
  const ms = completeMonths(months, now).slice(-n);
  const idx = new Map(ms.map((m, i) => [key(m), i]));
  const grid = new Map<number, number[]>();
  for (const e of expenses) {
    const i = idx.get(key(e));
    if (i == null) continue;
    const row = grid.get(e.category_id) ?? new Array(ms.length).fill(0);
    row[i] += e.amount;
    grid.set(e.category_id, row);
  }
  const rows = cats.filter(c => grid.has(c.id)).map(c => {
    const cells = grid.get(c.id)!;
    return { id: c.id, name: c.name, cells, total: sum(cells), avg: mean(cells) };
  }).filter(r => r.total > 0).sort((a, b) => b.total - a.total).slice(0, top);
  return { months: ms, rows };
}

/** 0..1 intensity of a cell: against its own row (spot oddities) or the whole grid (spot big money). */
export function intensity(v: number, row: HeatRow, rows: HeatRow[], mode: 'row' | 'all'): number {
  const max = mode === 'row' ? Math.max(...row.cells) : Math.max(...rows.flatMap(r => r.cells));
  return max > 0 ? v / max : 0;
}

export interface FcPoint { year: number; month: number; expenses: number; income: number; low: number; high: number }

/** Next `ahead` months: recent run-rate for costs, nudged by last year's same-month seasonality; band = recent volatility. */
export function forecast(months: MonthSummary[], ahead = 3, now = new Date()): FcPoint[] {
  const done = completeMonths(months, now);
  if (done.length < 3) return [];
  const recent = done.slice(-3), six = done.slice(-6);
  const run = mean(recent.map(lifeCost)), income = mean(recent.map(m => m.income));
  const costs = six.map(lifeCost), mu = mean(costs);
  const sd = Math.sqrt(mean(costs.map(c => (c - mu) ** 2)));
  const year = done.slice(-12), yAvg = mean(year.map(lifeCost));
  const out: FcPoint[] = [];
  let y = now.getFullYear(), m = now.getMonth() + 1; // start with the current month
  for (let i = 0; i < ahead; i++) {
    const ly = done.find(d => d.year === y - 1 && d.month === m);
    const season = ly && yAvg > 0 ? Math.max(0.8, Math.min(1.3, lifeCost(ly) / yAvg)) : 1;
    const e = run * (0.7 + 0.3 * season);
    out.push({ year: y, month: m, expenses: e, income, low: Math.max(0, e - sd), high: e + sd });
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** Money you can still spend each remaining day (today included) and keep your savings goal. */
export function dailyAllowance(expectedIncome: number, spentSoFar: number, goalPct: number, now = new Date()) {
  const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const left = dim - now.getDate() + 1;
  const room = expectedIncome * (1 - goalPct / 100) - spentSoFar;
  return { room, daysLeft: left, perDay: left > 0 ? room / left : 0 };
}
