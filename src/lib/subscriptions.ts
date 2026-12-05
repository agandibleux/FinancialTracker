import { sum } from './calc';
import { completeMonths } from './freedom';
import type { AnyExpense, Category, MonthSummary } from './types';

export type SubMark = 'keep' | 'cancel';
export interface Sub {
  id: number; name: string; kind: 'fixed' | 'utility';
  monthly: number; yearly: number;
  /** price change on the latest bill, when it went up by more than 5% */
  raise: { from: number; to: number; pct: number } | null;
  isNew: boolean;
  /** same amount for this many months in a row (only reported from 6 months up) */
  steady: number;
  series: number[];
}

const key = (m: { year: number; month: number }) => m.year * 12 + m.month;

/**
 * Recurring costs = your fixed costs and utilities (the categories you pay every month).
 * The app stores one amount per category per month, so each category is one "subscription".
 */
export function findSubscriptions(months: MonthSummary[], expenses: AnyExpense[], cats: Category[], now = new Date()): Sub[] {
  const done = completeMonths(months, now).slice(-12);
  if (done.length < 3) return [];
  const idx = new Map(done.map((m, i) => [key(m), i]));
  const grid = new Map<number, number[]>();
  for (const e of expenses) {
    const i = idx.get(key(e));
    if (i == null) continue;
    const row = grid.get(e.category_id) ?? new Array(done.length).fill(0);
    row[i] += e.amount;
    grid.set(e.category_id, row);
  }
  const out: Sub[] = [];
  for (const c of cats) {
    if ((c.kind !== 'fixed' && c.kind !== 'utility') || c.archived) continue;
    const s = grid.get(c.id);
    if (!s) continue;
    const last = s[s.length - 1];
    if (!(last > 0)) continue; // not billed last month: no longer running
    const before = s.slice(0, -1);
    const prev = [...before].reverse().find(v => v > 0);
    const raise = prev && last > prev * 1.05 ? { from: prev, to: last, pct: ((last - prev) / prev) * 100 } : null;
    const firstIdx = s.findIndex(v => v > 0);
    const isNew = done.length >= 4 && firstIdx >= done.length - 2;
    let steady = 0;
    for (let i = s.length - 1; i >= 0 && Math.abs(s[i] - last) < 0.005; i--) steady++;
    out.push({ id: c.id, name: c.name, kind: c.kind, monthly: last, yearly: last * 12, raise, isNew, steady: steady >= 6 ? steady : 0, series: s });
  }
  return out.sort((a, b) => b.yearly - a.yearly);
}

export function summarize(subs: Sub[], marks: Record<string, SubMark>, avgSpend: number) {
  const monthly = sum(subs.map(s => s.monthly));
  const cancel = subs.filter(s => marks[s.id] === 'cancel');
  const saveMonthly = sum(cancel.map(s => s.monthly));
  return { monthly, yearly: monthly * 12, share: avgSpend > 0 ? (monthly / avgSpend) * 100 : 0, saveMonthly, saveYearly: saveMonthly * 12, cancelCount: cancel.length, reviewed: subs.filter(s => marks[s.id]).length };
}
