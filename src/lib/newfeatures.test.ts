import { describe, expect, it } from 'vitest';
import { buildCheckIn, streak } from './checkin';
import { goalStatus, type Goal } from './goals';
import { findSubscriptions, summarize } from './subscriptions';
import type { AnyExpense, Category, MonthSummary } from './types';

const now = new Date(2026, 6, 15); // July 2026: complete months are up to June
const mk = (month: number, spend: number, income = 5000): MonthSummary => ({ year: 2026, month, note: '', income, expenses: spend, fixed: 0, utility: 0, variable: 0, living: spend, predicted: income - spend, actual: null, to_cash: 0, to_investments: 0 });
const months = [1, 2, 3, 4, 5, 6].map(m => mk(m, 2000));
const cat = (id: number, name: string, kind: Category['kind']): Category => ({ id, name, kind, parent_id: null, counts_as_living: 1, default_amount: 0, archived: 0 });
const cats = [cat(1, 'Rent', 'fixed'), cat(2, 'Phone', 'fixed'), cat(3, 'Food', 'variable')];
const ex = (month: number, category_id: number, amount: number): AnyExpense => ({ year: 2026, month, category_id, amount });

describe('subscriptions', () => {
  const expenses = [1, 2, 3, 4, 5, 6].flatMap(m => [ex(m, 1, 1000), ex(m, 2, m === 6 ? 60 : 50)]);
  const subs = findSubscriptions(months, expenses, cats, now);
  it('lists only fixed and utility costs, biggest yearly first', () => {
    expect(subs.map(s => s.name)).toEqual(['Rent', 'Phone']);
    expect(subs[0].yearly).toBe(12000);
  });
  it('flags a price rise above 5% and a long steady price', () => {
    expect(subs[1].raise?.pct).toBeCloseTo(20);
    expect(subs[0].steady).toBe(6);
  });
  it('adds up what is marked to cancel', () => {
    const s = summarize(subs, { 2: 'cancel', 1: 'keep' }, 2000);
    expect(s.saveYearly).toBe(720);
    expect(s.reviewed).toBe(2);
  });
});

describe('goals', () => {
  const g: Goal = { id: 'a', name: 'Trip', target: 1200, due: '2027-07', start: '2026-07', startAmount: 0, accountId: null, saved: 0 };
  it('needs target / months left per month', () => {
    const s = goalStatus(g, new Map(), now);
    expect(s.monthsLeft).toBe(12);
    expect(s.perMonth).toBe(100);
    expect(s.state).toBe('on-track');
  });
  it('is behind when below the straight line, done at the target', () => {
    const later = new Date(2027, 0, 10);
    expect(goalStatus({ ...g, saved: 100 }, new Map(), later).state).toBe('behind');
    expect(goalStatus({ ...g, saved: 1200 }, new Map(), later).state).toBe('done');
  });
  it('follows a linked account balance', () => {
    expect(goalStatus({ ...g, accountId: 7 }, new Map([[7, 600]]), now).current).toBe(600);
  });
});

describe('check-in', () => {
  const expenses = [...[1, 2, 3, 4, 5].map(m => ex(m, 3, 500)), ex(6, 3, 800)];
  const ci = buildCheckIn(months, expenses, cats, now)!;
  it('reports the last finished month and its biggest mover', () => {
    expect(ci.month).toBe(6);
    expect(ci.movers[0].name).toBe('Food');
    expect(ci.movers[0].delta).toBeCloseTo(300);
    expect(ci.action?.perMonth).toBeCloseTo(300);
  });
  it('counts consecutive reviewed months', () => {
    expect(streak(['2026-04', '2026-05', '2026-06', '2026-01'])).toBe(3);
    expect(streak([])).toBe(0);
  });
});

import { drivers, monthPace, scenario } from './outlook';
describe('crystal ball outlook', () => {
  it('projects month end from spent plus remaining days', () => {
    const p = monthPace(3000, 5000, 1000, new Date(2026, 5, 15)); // 15/30
    expect(p.projected).toBeCloseTo(1000 + 1500);
    expect(p.saving).toBeCloseTo(2500);
    expect(p.ahead).toBeCloseTo(-500);
  });
  it('applies cut, income change and extra saving', () => {
    const pts = [{ year: 2026, month: 1, expenses: 1000, income: 2000, low: 0, high: 0 }, { year: 2026, month: 2, expenses: 1000, income: 2000, low: 0, high: 0 }];
    const o = scenario(pts, { cutPct: 10, incomePct: 0, extraSaving: 50 });
    expect(o.base).toBe(2000);
    expect(o.saving).toBeCloseTo(2000 + 200 + 100);
    expect(o.gain).toBeCloseTo(300);
  });
  it('needs history for drivers', () => { expect(drivers([], [], [])).toEqual([]); });
});

import { track as trackLoan } from './mortgageTrack';
import { MORTGAGE_DEFAULTS as MD } from './mortgage';
describe('mortgage tracking interest', () => {
  const base = { ...MD, balance: 400000, ratePct: 5, amortYears: 25, freq: 'monthly' as const, payment: 2400, nextPayment: '2026-07-01' };
  it('charges only the days outstanding when the balance date is mid-period', () => {
    const full = trackLoan({ ...base, balanceDate: '2026-06-01' } as any, new Date('2026-07-05')).rows[0].interest;
    const half = trackLoan({ ...base, balanceDate: '2026-06-16' } as any, new Date('2026-07-05')).rows[0].interest;
    expect(half / full).toBeGreaterThan(0.45); expect(half / full).toBeLessThan(0.55);
  });
  it('sends all extra money to principal and never raises interest', () => {
    const low = trackLoan({ ...base, balanceDate: '2026-06-01' } as any, new Date('2026-07-05')).rows[0];
    const high = trackLoan({ ...base, payment: 3000, balanceDate: '2026-06-01' } as any, new Date('2026-07-05')).rows[0];
    expect(high.interest).toBeCloseTo(low.interest, 6);
    expect(high.principal - low.principal).toBeCloseTo(600, 6);
  });
});

describe('mortgage payment rules', () => {
  const base = { ...MD, balance: 400000, ratePct: 5, amortYears: 25, freq: 'monthly' as const, balanceDate: '2026-06-01', nextPayment: '2026-07-01', paymentFollowsRate: false };
  const T = new Date('2026-12-07');
  it('treats everything above the required payment as principal', () => {
    const t = trackLoan({ ...base, payment: 3000 } as any, T);
    const r = t.rows.find(x => x.kind === 'payment')!;
    expect(r.above!).toBeGreaterThan(500);
    expect(r.interest + r.principal).toBeCloseTo(3000, 6);
    expect(r.principal - r.above!).toBeCloseTo(r.required! - r.interest, 4);
  });
  it('a rate rise moves money from principal to interest while the payment still covers it', () => {
    const t = trackLoan({ ...base, payment: 2600, rateChanges: [{ date: '2026-09-01', ratePct: 6 }] } as any, T);
    const pays = t.rows.filter(x => x.kind === 'payment');
    const before = pays[0], after = pays[pays.length - 1];
    expect(after.interest).toBeGreaterThan(before.interest);
    expect(after.payment).toBeCloseTo(before.payment, 6);
    expect(after.raised).toBeFalsy();
  });
  it('raises the payment when it can no longer cover the interest', () => {
    const t = trackLoan({ ...base, payment: 2100, rateChanges: [{ date: '2026-09-01', ratePct: 9 }] } as any, T);
    const pays = t.rows.filter(x => x.kind === 'payment');
    expect(pays.some(x => x.raised)).toBe(true);
    expect(pays.every(x => x.principal >= 0)).toBe(true);
    expect(t.payment).toBeGreaterThan(2100);
  });
});

describe('mortgage insurance', () => {
  it('is taken out of the payment before it is split into interest and principal', () => {
    const base = { ...MD, balance: 400000, ratePct: 5, amortYears: 25, freq: 'monthly' as const, balanceDate: '2026-06-01', nextPayment: '2026-07-01' };
    const plain = trackLoan({ ...base, payment: 2400, insurancePerMonth: 0 } as any, new Date('2026-12-07'));
    const withIns = trackLoan({ ...base, payment: 2500, insurancePerMonth: 100 } as any, new Date('2026-12-07'));
    expect(withIns.interestPaid).toBeCloseTo(plain.interestPaid, 6);
    expect(withIns.principalPaid).toBeCloseTo(plain.principalPaid, 6);
    expect(withIns.insurancePaid).toBeGreaterThan(550); expect(withIns.insurancePaid).toBeLessThan(650);
  });
});

import { analyse as analyseLoan } from './mortgage';
describe('payoff at today\'s rate', () => {
  const m = { ...MD, balance: 400000, ratePct: 5, renewalPct: 5, amortYears: 25, termYears: 5, freq: 'monthly' as const, payment: 2600 };
  it('matches the plan when nothing is expected to change', () => {
    const a = analyseLoan(m)!;
    expect(a.atToday.periods).toBe(a.base.periods);
  });
  it('is shorter than the plan when a higher renewal rate is expected', () => {
    const a = analyseLoan({ ...m, renewalPct: 7 })!;
    expect(a.atToday.periods).toBeLessThan(a.base.periods);
  });
});
