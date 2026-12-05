import { sum } from './calc';
import { completeMonths, savedOf } from './freedom';
import type { AnyExpense, Category, MonthSummary } from './types';

const lifeCost = (m: MonthSummary) => m.expenses - (m.one_off ?? 0);
const key = (m: { year: number; month: number }) => m.year * 12 + m.month;
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);

export interface Mover { id: number; name: string; value: number; usual: number; delta: number; spike: boolean; living: boolean }
export interface CheckIn {
  year: number; month: number;
  income: number; spend: number; saved: number; rate: number;
  prev: { income: number; spend: number; saved: number } | null;
  avg: { income: number; spend: number; saved: number } | null;
  movers: Mover[];
  action: { title: string; body: string; perMonth: number } | null;
}

/** The last finished month, compared with the month before and with your usual (up to 12 months before it). */
export function buildCheckIn(months: MonthSummary[], expenses: AnyExpense[], cats: Category[], now = new Date()): CheckIn | null {
  const done = completeMonths(months, now);
  if (done.length < 2) return null;
  const L = done[done.length - 1], P = done[done.length - 2];
  const hist = done.slice(-13, -1);
  const pack = (m: MonthSummary) => ({ income: m.income, spend: lifeCost(m), saved: savedOf(m) });
  const avg = hist.length >= 3 ? { income: mean(hist.map(m => m.income)), spend: mean(hist.map(lifeCost)), saved: mean(hist.map(savedOf)) } : null;

  const histKeys = new Set(hist.slice(-6).map(key));
  const byCat = new Map<number, { now: number; past: number }>();
  for (const e of expenses) {
    const k = key(e), isNow = k === key(L);
    if (!isNow && !histKeys.has(k)) continue;
    const r = byCat.get(e.category_id) ?? { now: 0, past: 0 };
    if (isNow) r.now += e.amount; else r.past += e.amount;
    byCat.set(e.category_id, r);
  }
  const n = Math.max(1, histKeys.size);
  const movers: Mover[] = [];
  for (const c of cats) {
    const r = byCat.get(c.id); if (!r) continue;
    const usual = r.past / n, delta = r.now - usual;
    if (Math.abs(delta) < 1) continue;
    movers.push({ id: c.id, name: c.name, value: r.now, usual, delta, spike: usual > 0 ? r.now > usual * 2 : r.now > 0, living: !!c.counts_as_living });
  }
  movers.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  const top = movers.find(m => m.delta > 0 && m.living && m.delta >= 10);
  const action = top
    ? { title: `${top.name} ran above its usual`, body: '', perMonth: top.delta }
    : null;
  const income = L.income, saved = savedOf(L);
  return { year: L.year, month: L.month, income, spend: lifeCost(L), saved, rate: income > 0 ? (saved / income) * 100 : 0, prev: pack(P), avg, movers: movers.slice(0, 3), action };
}

/** Consecutive months, ending at the latest reviewed one, that were reviewed. */
export function streak(reviewed: string[]): number {
  const set = new Set(reviewed);
  if (!set.size) return 0;
  const last = [...set].sort().at(-1)!;
  let [y, m] = last.split('-').map(Number), n = 0;
  while (set.has(`${y}-${String(m).padStart(2, '0')}`)) { n++; if (--m < 1) { m = 12; y--; } }
  return n;
}
