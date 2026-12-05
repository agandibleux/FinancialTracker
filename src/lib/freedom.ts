import { sum } from './calc';
import { isInvested, type AccountBalance, type AnyExpense, type Category, type MonthSummary } from './types';

const lifeCost = (m: MonthSummary) => m.expenses - (m.one_off ?? 0);
const savedOf = (m: MonthSummary) => m.actual ?? m.predicted;

/** Months that are over and have income: the only ones we can judge. */
export function completeMonths(months: MonthSummary[], now = new Date()): MonthSummary[] {
  const nowKey = now.getFullYear() * 12 + now.getMonth();
  return months.filter(m => m.income > 0 && m.year * 12 + m.month - 1 < nowKey);
}

export interface Baseline { income: number; spend: number; saved: number; invested: number; cash: number; months: number }

/** Averages over the last `n` complete months, plus today's balances. */
export function baseline(months: MonthSummary[], accounts: AccountBalance[], n = 6, now = new Date()): Baseline {
  const recent = completeMonths(months, now).slice(-n);
  const avg = (f: (m: MonthSummary) => number) => (recent.length ? sum(recent.map(f)) / recent.length : 0);
  return {
    income: avg(m => m.income), spend: avg(lifeCost), saved: avg(savedOf),
    invested: sum(accounts.filter(a => isInvested(a.type)).map(a => a.balance)),
    cash: sum(accounts.filter(a => a.type === 'CASH').map(a => a.balance)),
    months: recent.length,
  };
}

/** Amount needed so that `swrPct` of it covers a year of spending. */
export const fiNumber = (annualSpend: number, swrPct: number) => (swrPct > 0 ? annualSpend / (swrPct / 100) : Infinity);

const monthlyRate = (annualPct: number) => Math.pow(1 + annualPct / 100, 1 / 12) - 1;

/** Months until `start` (+ monthly savings, compounding) reaches `target`; null if not within `capYears`. */
export function monthsToTarget(start: number, monthly: number, annualPct: number, target: number, capYears = 80): number | null {
  if (start >= target) return 0;
  const r = monthlyRate(annualPct);
  let v = start;
  for (let i = 1; i <= capYears * 12; i++) {
    v = v * (1 + r) + monthly;
    if (v >= target) return i;
  }
  return null;
}

/** Value at the end of each year, index 0 = today. */
export function trajectory(start: number, monthly: number, annualPct: number, years: number): number[] {
  const r = monthlyRate(annualPct);
  const out = [start];
  let v = start;
  for (let y = 1; y <= years; y++) {
    for (let i = 0; i < 12; i++) v = v * (1 + r) + monthly;
    out.push(v);
  }
  return out;
}

/** What you need today so that growth alone reaches `target` in `years`, with no more saving. */
export const coastNumber = (target: number, annualPct: number, years: number) => target / Math.pow(1 + annualPct / 100, years);

export function addMonths(from: Date, n: number): Date {
  const d = new Date(from.getFullYear(), from.getMonth() + n, 1);
  return d;
}

export function fmtDuration(months: number | null): string {
  if (months == null) return '80+ years';
  if (months === 0) return 'now';
  const y = Math.floor(months / 12), m = months % 12;
  return [y ? `${y} yr${y > 1 ? 's' : ''}` : '', m ? `${m} mo` : ''].filter(Boolean).join(' ');
}

export interface CatAvg { id: number; name: string; kind: Category['kind']; avg: number }

/** Average monthly spend per category over the last `n` complete months, biggest first. */
export function categoryAverages(months: MonthSummary[], expenses: AnyExpense[], cats: Category[], n = 6, now = new Date()): CatAvg[] {
  const recent = completeMonths(months, now).slice(-n);
  if (!recent.length) return [];
  const keys = new Set(recent.map(m => m.year * 12 + m.month));
  const tot = new Map<number, number>();
  for (const e of expenses) if (keys.has(e.year * 12 + e.month)) tot.set(e.category_id, (tot.get(e.category_id) ?? 0) + e.amount);
  return cats
    .map(c => ({ id: c.id, name: c.name, kind: c.kind, avg: (tot.get(c.id) ?? 0) / recent.length }))
    .filter(c => c.avg > 0)
    .sort((a, b) => b.avg - a.avg);
}

/* ---------- insights ---------- */
export type InsightTone = 'good' | 'warn' | 'info';
export interface Insight { tone: InsightTone; title: string; body: string }
export interface Health { score: number; parts: { label: string; value: number; max: number; hint: string }[] }

const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);

export function healthScore(months: MonthSummary[], accounts: AccountBalance[], emergencyMonths: number, now = new Date()): Health | null {
  const done = completeMonths(months, now);
  if (done.length < 3) return null;
  const last6 = done.slice(-6), last12 = done.slice(-12);
  const rate = mean(last6.map(m => savedOf(m) / m.income));
  const cash = sum(accounts.filter(a => a.type === 'CASH').map(a => a.balance));
  const cost = mean(last3(done).map(lifeCost));
  const covered = cost > 0 ? cash / cost : 0;
  const costs = last6.map(lifeCost), mu = mean(costs);
  const cv = mu > 0 ? Math.sqrt(mean(costs.map(c => (c - mu) ** 2))) / mu : 0;
  const positive = last12.filter(m => savedOf(m) > 0).length / last12.length;
  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  const parts = [
    { label: 'Savings rate', value: clamp(rate / 0.2) * 25, max: 25, hint: `${(rate * 100).toFixed(2)}% of income saved (goal 20%)` },
    { label: 'Safety net', value: clamp(covered / Math.max(1, emergencyMonths)) * 25, max: 25, hint: `${covered.toFixed(2)} months of costs in cash (goal ${emergencyMonths})` },
    { label: 'Steady spending', value: (1 - clamp(cv / 0.3)) * 25, max: 25, hint: `Monthly spend varies ±${(cv * 100).toFixed(2)}%` },
    { label: 'Consistency', value: clamp(positive) * 25, max: 25, hint: `${Math.round(positive * last12.length)} of ${last12.length} months saved money` },
  ];
  return { score: Math.round(sum(parts.map(p => p.value))), parts };
}
const last3 = (xs: MonthSummary[]) => xs.slice(-3);

const $ = (n: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(n);

/** Plain-language findings about the latest complete month and the recent past. */
export function buildInsights(months: MonthSummary[], expenses: AnyExpense[], cats: Category[], now = new Date()): Insight[] {
  const done = completeMonths(months, now);
  if (done.length < 3) return [];
  const out: Insight[] = [];
  const last = done[done.length - 1];
  const prev = done.slice(-7, -1);
  const mName = new Date(last.year, last.month - 1, 1).toLocaleString('en-CA', { month: 'long' });

  // category spikes / drops: last month vs the 6 months before it
  const amt = (m: MonthSummary, id: number) => sum(expenses.filter(e => e.year === m.year && e.month === m.month && e.category_id === id).map(e => e.amount));
  const rows = cats.map(c => {
    const now_ = amt(last, c.id), avg = mean(prev.map(m => amt(m, c.id)));
    return { c, now: now_, avg };
  });
  for (const r of rows.filter(r => r.now - r.avg >= 40 && r.now > r.avg * 1.3).sort((a, b) => (b.now - b.avg) - (a.now - a.avg)).slice(0, 3))
    out.push({ tone: 'warn', title: `${r.c.name} ran hot in ${mName}`, body: `${$(r.now)} vs a usual ${$(r.avg)}. That is ${$(r.now - r.avg)} more than your ${prev.length}-month average.` });
  for (const r of rows.filter(r => r.avg - r.now >= 60 && r.now < r.avg * 0.6).sort((a, b) => (b.avg - b.now) - (a.avg - a.now)).slice(0, 2))
    out.push({ tone: 'good', title: `${r.c.name} came in low`, body: `${$(r.now)} in ${mName} vs a usual ${$(r.avg)}. You kept ${$(r.avg - r.now)} more.` });

  // slow creep: 3-month average vs the 3 before
  if (done.length >= 6) {
    const a = done.slice(-3), b = done.slice(-6, -3);
    const creep = cats.map(c => ({ c, a: mean(a.map(m => amt(m, c.id))), b: mean(b.map(m => amt(m, c.id))) }))
      .filter(r => r.a - r.b >= 30 && r.a > r.b * 1.25).sort((x, y) => (y.a - y.b) - (x.a - x.b)).slice(0, 2);
    for (const r of creep) out.push({ tone: 'warn', title: `${r.c.name} is creeping up`, body: `Averaging ${$(r.a)}/month lately, up from ${$(r.b)}. Small rises like this add up to ${$((r.a - r.b) * 12)} a year.` });
  }

  // savings streak
  let streak = 0;
  for (let i = done.length - 1; i >= 0 && savedOf(done[i]) / done[i].income >= 0.2; i--) streak++;
  if (streak >= 2) out.push({ tone: 'good', title: `${streak}-month streak of saving 20%+`, body: 'Every one of these months you kept at least a fifth of your income. Keep the chain going.' });
  else if (savedOf(last) < 0) out.push({ tone: 'warn', title: `You spent more than you earned in ${mName}`, body: `Net ${$(savedOf(last))}. One month is a blip, two in a row is a pattern.` });

  // income move
  const inc = mean(done.slice(-4, -1).map(m => m.income));
  if (inc > 0 && Math.abs(last.income - inc) / inc >= 0.05)
    out.push({ tone: last.income > inc ? 'good' : 'warn', title: `Income ${last.income > inc ? 'rose' : 'dipped'} ${Math.abs(((last.income - inc) / inc) * 100).toFixed(2)}%`, body: `${$(last.income)} in ${mName} vs ${$(inc)} on average over the 3 months before.` });

  // best and worst of the last 12
  const y = done.slice(-12);
  if (y.length >= 6) {
    const best = y.reduce((a, b) => (savedOf(b) > savedOf(a) ? b : a)), worst = y.reduce((a, b) => (savedOf(b) < savedOf(a) ? b : a));
    const nm = (m: MonthSummary) => new Date(m.year, m.month - 1, 1).toLocaleString('en-CA', { month: 'long', year: 'numeric' });
    out.push({ tone: 'info', title: `Best month: ${nm(best)}`, body: `You saved ${$(savedOf(best))}.` });
    if (worst !== best) out.push({ tone: 'info', title: `Toughest month: ${nm(worst)}`, body: `You saved ${$(savedOf(worst))}.` });
  }

  // concentration: biggest category share of spending
  const tot = sum(rows.map(r => r.now));
  const top = [...rows].sort((a, b) => b.now - a.now)[0];
  if (top && tot > 0) out.push({ tone: 'info', title: `${top.c.name} is your biggest line`, body: `${((top.now / tot) * 100).toFixed(2)}% of ${mName}'s spending (${$(top.now)}).` });
  return out;
}
