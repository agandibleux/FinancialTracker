import { describe, expect, it, beforeEach } from 'vitest';
import { addTopups, loadOverrides } from './overrides';
import { totals } from './calc';
import { allocate, planRoom, splitToAccounts } from './allocation';
import { buildProjection, projectYear } from './projection';
import type { Category, Holding } from './types';
import { enrich } from './portfolio';
import { saleAdjustments, type Sale } from './sales';
import { suggestBuys, suggestBuysGeo, suggestBuysMix, CLS_KEYS, GEO_KEYS } from './rebalance';

const cats: Category[] = [
  { id: 1, name: 'Rent', kind: 'fixed', parent_id: null, counts_as_living: 1, default_amount: 0, archived: 0 },
  { id: 2, name: 'Hydro', kind: 'utility', parent_id: null, counts_as_living: 1, default_amount: 0, archived: 0 },
  { id: 3, name: 'Travel', kind: 'variable', parent_id: null, counts_as_living: 0, default_amount: 0, archived: 0 },
];

describe('totals', () => {
  it('excludes non-living categories from living cost', () => {
    const t = totals([{ person_id: 1, source: 'Job', amount: 5000 }],
      [{ category_id: 1, amount: 1500 }, { category_id: 2, amount: 100 }, { category_id: 3, amount: 400 }], cats);
    expect(t.expenses).toBe(2000);
    expect(t.living).toBe(100); // fixed (rent) and non-living (travel) are excluded
    expect(t.predicted).toBe(3000);
    expect(t.fixed).toBe(1500);
    expect(t.utility).toBe(100);
  });
});

describe('projection', () => {
  it('compounds to the annual rate with no contributions', () => {
    expect(projectYear(1000, 10, 0)).toBeCloseTo(1100, 6);
  });
  it('applies plan defaults and a taxed lump-sum withdrawal', () => {
    const rows = buildProjection([], 3, undefined, {
      defaults: { return_pct: 0, monthly_contribution: 100, growth_pct: 0 }, startYear: 2030, startWealth: 1000,
      withdrawals: [{ id: 'a', year: 2031, amount: 500, tax_pct: 20 }],
    });
    expect(rows[0].end).toBeCloseTo(2200, 6);
    expect(rows[1].withdrawn).toBe(500);
    expect(rows[1].tax).toBeCloseTo(100, 6);
    expect(rows[1].end).toBeCloseTo(2200 + 1200 - 500, 6);
  });
  it('actual overrides projection and seeds next year', () => {
    const rows = buildProjection([
      { year: 2026, start_wealth: 1000, return_pct: 10, monthly_contribution: 0, actual_end: 1200 },
      { year: 2027, start_wealth: 0, return_pct: 10, monthly_contribution: 0, actual_end: null },
    ], 2);
    expect(rows[0].end).toBe(1200);
    expect(rows[0].variance).toBeCloseTo(100, 6);
    expect(rows[1].start).toBe(1200);
    expect(rows[1].end).toBeCloseTo(1320, 6);
  });
});

describe('allocate', () => {
  const ratios = [{ account: 'TFSA' as const, pct: 50 }, { account: 'RRSP' as const, pct: 50 }];
  it('fills emergency fund first', () => {
    const r = allocate({ amount: 1000, emergencyTarget: 3000, cashBalance: 2500, ratios, roomLeft: {} });
    expect(r.lines[0]).toMatchObject({ account: 'CASH', amount: 500 });
    expect(r.lines.find(l => l.account === 'TFSA')!.amount).toBeCloseTo(250);
  });
  it('caps by room and redistributes overflow', () => {
    const r = allocate({ amount: 1000, emergencyTarget: 0, cashBalance: 0, ratios, roomLeft: { TFSA: 100 } });
    expect(r.lines.find(l => l.account === 'TFSA')!.amount).toBeCloseTo(100);
    expect(r.lines.find(l => l.account === 'RRSP')!.amount).toBeCloseTo(900);
    expect(r.unallocated).toBeCloseTo(0);
  });
});

describe('planRoom', () => {
  const prio = ['FHSA', 'TFSA', 'RRSP'] as const;
  const row = (account: 'TFSA' | 'RRSP' | 'FHSA', room: number, contributed = 0) => ({ key: `A|${account}`, account, room, contributed });
  it('uses excess savings first, then monthly surplus', () => {
    const p = planRoom({ rows: [row('TFSA', 7000)], monthsLeft: 3, monthlySurplus: 400, excessCash: 5000, priority: [...prio] });
    expect(p.fundedBySavings).toBe(5000);
    expect(p.fundedByMonthly).toBe(1200);
    expect(p.gap).toBe(800);
    expect(p.extraPerMonth).toBeCloseTo(800 / 3);
    expect(p.rows[0].status).toBe('short');
  });
  it('fills higher-priority account first', () => {
    const p = planRoom({ rows: [row('RRSP', 1000), row('FHSA', 1000)], monthsLeft: 12, monthlySurplus: 0, excessCash: 1000, priority: [...prio] });
    expect(p.rows.find(r => r.account === 'FHSA')!.fromSavings).toBe(1000);
    expect(p.rows.find(r => r.account === 'RRSP')!.shortfall).toBe(1000);
  });
  it('marks maxed accounts and warns on over-contribution', () => {
    const p = planRoom({ rows: [row('TFSA', 1000, 1200)], monthsLeft: 6, monthlySurplus: 100, excessCash: 0, priority: [...prio] });
    expect(p.rows[0].status).toBe('maxed');
    expect(p.advice[0].tone).toBe('warn');
  });
  it('is on track when surplus covers everything', () => {
    const p = planRoom({ rows: [row('TFSA', 1200)], monthsLeft: 12, monthlySurplus: 100, excessCash: 0, priority: [...prio] });
    expect(p.gap).toBe(0);
    expect(p.rows[0].status).toBe('on-track');
  });
});

describe('yearlyStats', () => {
  const h = (date: string, shares: number, price: number) => ({ account_id: 1, date, ticker: 'X', shares, price, avg_price: 0 });
  const b = (date: string, balance: number) => ({ account_id: 1, date, balance });
  it('uses exact holding snapshots when they cover the year', async () => {
    const { yearlyStats } = await import('./portfolio');
    const r = yearlyStats([b('2025-12-31', 1000), b('2026-01-02', 1100), b('2026-01-03', 2200), b('2026-01-04', 2420)],
      [h('2025-12-31', 10, 100), h('2026-01-02', 10, 110), h('2026-01-03', 20, 110), h('2026-01-04', 20, 121)], new Set([1]));
    const y = r.find(x => x.year === 2026)!;
    expect(y.exact).toBe(true);
    expect(y.profit).toBeCloseTo(320);
    expect(y.returnPct).toBeCloseTo(21);
  });
  it('covers every year with balances and uses entered deposits otherwise', async () => {
    const { yearlyStats } = await import('./portfolio');
    const bal = [b('2025-02-01', 1000), b('2025-12-31', 3000), b('2026-06-01', 3300)];
    const r = yearlyStats(bal, [], new Set([1]), { 2025: 1500 });
    expect(r.map(x => x.year)).toEqual([2025, 2026]);
    expect(r[0].start).toBe(0);
    expect(r[0].profit).toBe(1500);
    expect(r[0].returnPct).toBeCloseTo(100);
    expect(r[1].start).toBe(3000); expect(r[1].growth).toBe(300); expect(r[1].profit).toBeNull();
  });
});

describe('yearlyStats year boundaries', () => {
  it('treats a Jan 1 balance as the previous year-end and returns profit over invested', async () => {
    const { yearlyStats } = await import('./portfolio');
    const b = (date: string, balance: number) => ({ account_id: 1, date, balance });
    const r = yearlyStats([b('2025-01-23', 7138.87), b('2025-12-31', 34778.82), b('2026-01-01', 34601.28)], [], new Set([1]), { 2025: 29050 });
    expect(r[0].end).toBeCloseTo(34601.28);
    expect(r[0].profit).toBeCloseTo(5551.28);
    expect(r[0].returnPct).toBeCloseTo(19.11, 2);
  });
});

import { evalExpr, isExpr, isRelative } from './expr';
describe('evalExpr', () => {
  it('does precedence, parens, percent and unicode operators', () => {
    expect(evalExpr('2+3*4')).toBe(14);
    expect(evalExpr('(2+3)×4')).toBe(20);
    expect(evalExpr('1,200 − 85.5')).toBe(1114.5);
    expect(evalExpr('50%')).toBe(0.5);
    expect(evalExpr('10÷4')).toBe(2.5);
    expect(evalExpr('-3+5')).toBe(2);
  });
  it('rejects junk and divide-by-zero', () => {
    expect(evalExpr('2+')).toBeNull();
    expect(evalExpr('abc')).toBeNull();
    expect(evalExpr('1/0')).toBeNull();
    expect(evalExpr('')).toBeNull();
  });
  it('tells plain numbers from expressions', () => {
    expect(isExpr('1234.5')).toBe(false);
    expect(isExpr('-20')).toBe(false);
    expect(isExpr('12+3')).toBe(true);
    expect(isRelative('+45')).toBe(true);
    expect(isRelative('45')).toBe(false);
  });
});

import { fixedBase, fixedFor, type PlanRow } from './fixedPlan';
describe('fixed costs per year', () => {
  const plan: PlanRow[] = [
    { category_id: 1, year: 2025, month: 0, amount: 1800 },
    { category_id: 1, year: 2026, month: 0, amount: 1900 },
    { category_id: 1, year: 2026, month: 7, amount: 2400 }, // one-off higher month
  ];
  it('uses the month override, else the year, else the latest earlier year, else the default', () => {
    expect(fixedFor(plan, 1, 2026, 7, 1500)).toBe(2400);
    expect(fixedFor(plan, 1, 2026, 8, 1500)).toBe(1900);
    expect(fixedFor(plan, 1, 2025, 7, 1500)).toBe(1800);
    expect(fixedFor(plan, 1, 2027, 1, 1500)).toBe(1900); // carried forward
    expect(fixedBase(plan, 1, 2027, 1500)).toEqual({ amount: 1900, source: 'carried', from: 2026 });
    expect(fixedFor(plan, 1, 2024, 1, 1500)).toBe(1500); // before any plan: the category default
    expect(fixedFor(plan, 2, 2026, 1, 80)).toBe(80); // another category is unaffected
  });
});

describe('suggestBuys', () => {
  const h = (ticker: string, shares: number, price: number, target_pct: number): Holding => ({
    account_id: 1, ticker, quote_symbol: '', info: '', sector: '', expense_ratio: 0, yield_pct: 0, shares, avg_price: price, price, prev_close: price, price_date: '',
    target_pct, usa: 0, can: 0, other_geo: 0, stocks: 100, bonds: 0, other_cls: 0,
  });
  const run = (hs: Holding[], amount: number) => suggestBuys(enrich(hs), amount);
  const spent = (s: ReturnType<typeof run>) => s.lines.reduce((t, l) => t + l.amount, 0);

  it('spreads by target when on target', () => {
    const s = run([h('A', 60, 10, 60), h('B', 40, 10, 40)], 100);
    expect(s.lines.find(l => l.ticker === 'A')!.amount).toBe(60);
    expect(s.lines.find(l => l.ticker === 'B')!.amount).toBe(40);
    expect(s.leftover).toBe(0);
  });
  it('puts everything into a heavily underweight holding', () => {
    const s = run([h('A', 90, 10, 50), h('B', 10, 10, 50)], 100);
    expect(s.lines.map(l => l.ticker)).toEqual(['B']);
    expect(s.lines[0].shares).toBe(10);
  });
  it('scales proportionally when deficits exceed the amount', () => {
    const s = run([h('A', 0, 10, 50), h('B', 0, 10, 50), h('C', 100, 10, 0)], 100);
    expect(spent(s)).toBeLessThanOrEqual(100);
    expect(s.lines.find(l => l.ticker === 'A')!.shares).toBe(5);
  });
  it('buys whole shares only and reports leftover', () => {
    const s = run([h('A', 10, 33, 100)], 100);
    expect(s.lines[0].shares).toBe(3);
    expect(s.leftover).toBe(1);
    expect(spent(s) + s.leftover).toBeCloseTo(100);
  });
  it('skips zero-target, zero-price and CASH rows, and warns on bad targets', () => {
    const s = run([h('A', 10, 10, 50), h('Z', 10, 10, 0), h('P', 10, 0, 50), h('CASH', 500, 1, 0)], 100);
    expect(s.lines.map(l => l.ticker)).toEqual(['A']);
    expect(s.warning).toBe('');
    expect(run([h('A', 10, 10, 30)], 100).warning).not.toBe('');
  });
  it('treats CASH as account value but not drift', () => {
    const rows = enrich([h('A', 10, 10, 100), h('CASH', 100, 1, 0)]);
    expect(rows.find(r => r.ticker === 'CASH')!.drift).toBe(0);
  });
});

describe('splitToAccounts', () => {
  const accts = [{ id: 1, type: 'TFSA' as const, person_id: 1 }, { id: 2, type: 'TFSA' as const, person_id: 2 }, { id: 3, type: 'NONREG' as const, person_id: 1 }];
  const room = (p: number) => (p === 1 ? 1000 : 3000);
  it('follows each owner’s remaining room for registered accounts', () => {
    const r = splitToAccounts([{ account: 'TFSA', amount: 2000 }], accts, room);
    expect(r.map(x => Math.round(x.amount))).toEqual([500, 1500]);
    expect(r.every(x => x.amount <= (x.roomLeft ?? 0))).toBe(true);
  });
  it('splits unregistered accounts without a room limit', () => {
    const r = splitToAccounts([{ account: 'NONREG', amount: 400 }], accts, room);
    expect(r).toHaveLength(1); expect(r[0].amount).toBe(400); expect(r[0].roomLeft).toBeUndefined();
  });
  it('uses a manual % split between unregistered accounts', () => {
    const two = [{ id: 3, type: 'NONREG' as const, person_id: 1 }, { id: 4, type: 'NONREG' as const, person_id: 2 }];
    const r = splitToAccounts([{ account: 'NONREG', amount: 1000 }], two, room, { 3: 70, 4: 30 });
    expect(r.map(x => Math.round(x.amount))).toEqual([700, 300]);
  });
});

describe('suggestBuysGeo', () => {
  const h = (id: number, acct: number, ticker: string, shares: number, price: number, target_pct: number, usa: number, can: number): Holding => ({
    id, account_id: acct, ticker, quote_symbol: '', info: '', sector: '', expense_ratio: 0, yield_pct: 0, shares, avg_price: price, price, prev_close: price, price_date: '',
    target_pct, usa, can, other_geo: 100 - usa - can, stocks: 100, bonds: 0, other_cls: 0,
  });
  it('steers new money to the under-weight geography across accounts', () => {
    // portfolio is 80% USA; target is 50/50, but Ideal % say 50/50 inside each account too
    const a1 = enrich([h(1, 1, 'US', 80, 10, 50, 100, 0), h(2, 1, 'CA', 20, 10, 50, 0, 100)]);
    const out = suggestBuysGeo([{ id: 1, rows: a1, budget: 300 }], { usa: 50, can: 50, other_geo: 0 });
    const s = out.byAccount.get(1)!;
    expect(s.lines.map(l => l.ticker)).toEqual(['CA']);
    expect(out.after.can).toBeGreaterThan(out.before.can);
    expect(s.lines[0].amount + s.leftover).toBeCloseTo(300);
  });
  it('falls back to Ideal % when geography is already on target', () => {
    const a1 = enrich([h(1, 1, 'US', 50, 10, 70, 100, 0), h(2, 1, 'CA', 50, 10, 30, 0, 100)]);
    const out = suggestBuysGeo([{ id: 1, rows: a1, budget: 100 }], { usa: 50, can: 50, other_geo: 0 }, 5);
    expect(out.byAccount.get(1)!.lines.length).toBeGreaterThan(0);
  });
});

describe('suggestBuysMix priority', () => {
  const mk = (id: number, ticker: string, price: number, usa: number, stocks: number): Holding => ({
    id, account_id: 1, ticker, quote_symbol: '', info: '', sector: '', expense_ratio: 0, yield_pct: 0, shares: 10, avg_price: price, price, prev_close: price, price_date: '',
    target_pct: 33.3, usa, can: 100 - usa, other_geo: 0, stocks, bonds: 100 - stocks, other_cls: 0,
  });
  it('closes the asset-class gap before the geography gap', () => {
    // US stock ETF, Canadian stock ETF, Canadian bond ETF. Portfolio is all stocks; class target wants 50% bonds, geo wants more USA.
    const rows = enrich([mk(1, 'USS', 10, 100, 100), mk(2, 'CAS', 10, 0, 100), mk(3, 'CAB', 10, 0, 0)]);
    const out = suggestBuysMix([{ id: 1, rows, budget: 100 }], [
      { keys: CLS_KEYS, target: { stocks: 50, bonds: 50, other_cls: 0 }, weight: 1 },
      { keys: GEO_KEYS, target: { usa: 90, can: 10, other_geo: 0 }, weight: 0.2 },
    ]);
    expect(out.byAccount.get(1)!.lines[0].ticker).toBe('CAB');
    expect(out.after[0].bonds).toBeGreaterThan(out.before[0].bonds);
  });
});

describe('saleAdjustments', () => {
  const sale = (dest: Sale['dest'], proceeds = 1000): Sale => ({ id: 'x', date: '2026-11-05', account_id: 1, ticker: 'A', shares: 10, price: 100, proceeds, cost: 800, gain: 200, dest });
  const invest = (id: number) => id !== 9;
  it('ignores money that stays in the account', () => {
    expect(saleAdjustments([sale({ kind: 'same' })], invest)).toEqual({});
  });
  it('moves net deposits between two investing accounts', () => {
    expect(saleAdjustments([sale({ kind: 'account', account_id: 2 })], invest)).toEqual({ 1: { 2026: -1000 }, 2: { 2026: 1000 } });
  });
  it('only removes from the source when money goes to savings or out', () => {
    expect(saleAdjustments([sale({ kind: 'account', account_id: 9 }), sale({ kind: 'out' }, 500)], invest)).toEqual({ 1: { 2026: -1500 } });
  });
});

describe('holdings outside the plan', () => {
  const h = (ticker: string, shares: number, target_pct: number, usa: number): Holding => ({
    account_id: 1, ticker, quote_symbol: '', info: '', sector: '', expense_ratio: 0, yield_pct: 0, shares, avg_price: 10, price: 10, prev_close: 10, price_date: '',
    target_pct, usa, can: 100 - usa, other_geo: 0, stocks: 100, bonds: 0, other_cls: 0,
  });
  it('do not make planned ETFs look under-weight', () => {
    // 50/50 plan; an off-plan ETF is worth as much as both planned ones together
    const rows = enrich([h('A', 10, 50, 100), h('B', 10, 50, 100), h('X', 20, 0, 100)]);
    const s = suggestBuys(rows, 100);
    expect(s.lines.find(l => l.ticker === 'A')!.amount).toBe(50);
    expect(s.lines.find(l => l.ticker === 'B')!.amount).toBe(50);
  });
  it('count toward geography so the plan buys the other region', () => {
    const rows = enrich([h('US', 10, 50, 100), h('CA', 10, 50, 0), h('X', 30, 0, 0)]); // off-plan X is Canadian
    const out = suggestBuysMix([{ id: 1, rows, budget: 100 }], [{ keys: GEO_KEYS, target: { usa: 50, can: 50, other_geo: 0 }, weight: 1 }]);
    expect(out.byAccount.get(1)!.lines.map(l => l.ticker)).toEqual(['US']);
  });
});

describe('Ideal % guard rail', () => {
  const h = (ticker: string, shares: number, target_pct: number, stocks: number): Holding => ({
    account_id: 1, ticker, quote_symbol: '', info: '', sector: '', expense_ratio: 0, yield_pct: 0, shares, avg_price: 10, price: 10, prev_close: 10, price_date: '',
    target_pct, usa: 100, can: 0, other_geo: 0, stocks, bonds: 100 - stocks, other_cls: 0,
  });
  it('does not pour everything into a 10% bond ETF just to hit an asset-class target', () => {
    const rows = enrich([h('BOND', 10, 10, 0), h('STK', 90, 90, 100), h('OFF', 900, 0, 100)]);
    const out = suggestBuysMix([{ id: 1, rows, budget: 1000 }], [{ keys: CLS_KEYS, target: { stocks: 60, bonds: 40, other_cls: 0 }, weight: 1 }]);
    const bond = out.byAccount.get(1)!.lines.find(l => l.ticker === 'BOND')!;
    expect(bond.planAfter).toBeLessThan(30);
  });
});

describe('addTopups', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    store.set('yearly-overrides', JSON.stringify({ '7': { 2026: { deposit: 5000 } }, '8': { 2025: { deposit: 100 } } }));
  });
  it('adds to the top-up already typed for that year, never replaces it', () => {
    expect(addTopups(2026, { 7: 1000 })).toBe(true);
    expect(loadOverrides()['7'][2026].deposit).toBe(6000);
    addTopups(2026, { 7: -250 });
    expect(loadOverrides()['7'][2026].deposit).toBe(5750);
  });
  it('leaves years and accounts without a typed top-up alone', () => {
    expect(addTopups(2026, { 8: 500, 9: 500 })).toBe(false);
    expect(loadOverrides()['8'][2025].deposit).toBe(100);
  });
});


import { dailyAllowance, forecast, heatmap, hourlyRate } from './lens';
import type { MonthSummary } from './types';

const ms = (y: number, m: number, income: number, expenses: number): MonthSummary =>
  ({ year: y, month: m, note: '', income, expenses, fixed: 0, utility: 0, variable: 0, living: expenses, predicted: income - expenses, actual: null, to_cash: 0, to_investments: 0 });

describe('lens', () => {
  const now = new Date(2026, 5, 15);
  const hist = [1, 2, 3, 4, 5].map(m => ms(2026, m, 5000, 3000));
  it('hourly rate uses the average month length', () => {
    expect(hourlyRate(5200, 40)).toBeCloseTo(5200 / (40 * 52 / 12), 6);
    expect(hourlyRate(5000, 0)).toBe(0);
  });
  it('forecasts the run rate and starts with the current month', () => {
    const f = forecast(hist, 3, now);
    expect(f).toHaveLength(3);
    expect([f[0].month, f[2].month]).toEqual([6, 8]);
    expect(f[0].expenses).toBeCloseTo(3000);
    expect(f[0].low).toBeLessThanOrEqual(f[0].expenses);
  });
  it('needs 3 finished months', () => { expect(forecast(hist.slice(0, 2), 3, now)).toEqual([]); });
  it('daily allowance keeps the savings goal', () => {
    const a = dailyAllowance(5000, 1000, 20, new Date(2026, 5, 21)); // June: 30 days, 10 left incl. today
    expect(a.daysLeft).toBe(10);
    expect(a.perDay).toBeCloseTo(300);
  });
  it('heatmap sums by category and month', () => {
    const h = heatmap(hist, [{ year: 2026, month: 1, category_id: 1, amount: 40 }, { year: 2026, month: 1, category_id: 1, amount: 10 }, { year: 2026, month: 3, category_id: 1, amount: 5 }], cats, 12, 14, now);
    expect(h.rows[0].cells[0]).toBe(50);
    expect(h.rows[0].total).toBe(55);
  });
});

import { ageOn, requiredMonthly, requiredReturn, retirementPlan } from './freedom';

describe('retirement plan', () => {
  it('computes age from a birth date', () => {
    expect(ageOn('1990-06-15', new Date(2026, 5, 15))).toBeCloseTo(36, 1);
    expect(ageOn('2999-01-01')).toBeNull();
    expect(ageOn('')).toBeNull();
  });
  it('required saving reaches the target', () => {
    const need = requiredMonthly(50000, 900000, 5, 240);
    const r = Math.pow(1.05, 1 / 12) - 1, g = Math.pow(1 + r, 240);
    expect(50000 * g + need * (g - 1) / r).toBeCloseTo(900000, 0);
    expect(requiredMonthly(2e6, 9e5, 5, 240)).toBe(0);
  });
  it('required return is found, or null when out of reach', () => {
    const p = requiredReturn(50000, 1000, 900000, 240)!;
    expect(p).toBeGreaterThan(5);
    expect(requiredReturn(0, 0, 1e9, 12)).toBeNull();
  });
  it('rates the plan', () => {
    const base = { age: 35, invested: 50000, income: 6000, annualSpend: 36000, retPct: 5, swrPct: 4 };
    expect(retirementPlan({ ...base, retireAge: 35, monthly: 1000 })).toBeNull();
    expect(retirementPlan({ ...base, retireAge: 60, monthly: 3000 })!.verdict).toBe('on-track');
    expect(retirementPlan({ ...base, retireAge: 45, monthly: 500 })!.verdict).toBe('unrealistic');
    const mid = retirementPlan({ ...base, retireAge: 58, monthly: 500 })!;
    expect(['reachable', 'stretch']).toContain(mid.verdict);
    expect(mid.extraMonthly).toBeGreaterThan(0);
    expect(mid.laterAge).toBeGreaterThan(58);
  });
});

import { analyse, loanOf, MORTGAGE_DEFAULTS, prepayVsInvest, regularPayment, renewalStress, simulate } from './mortgage';

describe('mortgage', () => {
  const m = { ...MORTGAGE_DEFAULTS, balance: 500000, ratePct: 5, renewalPct: 5, originalPrincipal: 500000 };
  it('matches the standard Canadian payment', () => {
    expect(regularPayment(500000, 5, false, 25, 'monthly')).toBeCloseTo(2908.02, 1);
    expect(regularPayment(500000, 5, false, 25, 'acc-biweekly')).toBeCloseTo(2908.02 / 2, 1);
  });
  it('pays off in the amortization at the contractual payment', () => {
    const r = simulate({ balance: 500000, ratePct: 5, variable: false, amortYears: 25, termYears: 5, renewalPct: 5 }, { freq: 'monthly', payment: regularPayment(500000, 5, false, 25, 'monthly') });
    expect(r.years).toBeCloseTo(25, 1);
    expect(r.never).toBe(false);
  });
  it('every strategy beats the baseline and the best fits the budget and privilege', () => {
    const a = analyse({ ...m, budget: 500 })!;
    expect(a.list.length).toBeGreaterThanOrEqual(5);
    for (const s of a.list) expect(s.interestSaved).toBeGreaterThan(0);
    expect(a.best).not.toBeNull();
    expect(a.best!.withinBudget && a.best!.withinPrivilege).toBe(true);
    const accel = a.list.find(s => s.id === 'accel')!;
    expect(accel.years).toBeLessThan(a.base.years);
  });
  it('a lump sum is capped by the prepayment privilege', () => {
    const a = analyse({ ...m, budget: 10000, privilegePct: 10 })!;
    expect(a.list.find(s => s.id === 'lump')!.withinPrivilege).toBe(true);
    expect(a.list.find(s => s.id === 'extra')!.withinPrivilege).toBe(false);
  });
  it('a higher renewal rate raises payment and interest', () => {
    const s = renewalStress({ ...m, renewalPct: 5 });
    expect(s[3].payment).toBeGreaterThan(s[1].payment);
    expect(s[3].extraInterest).toBeGreaterThan(0);
  });
  it('prepay beats investing at a low return, investing wins at a high one', () => {
    expect(prepayVsInvest(m, 500, 2).winner).toBe('prepay');
    expect(prepayVsInvest(m, 500, 12).winner).toBe('invest');
    const be = prepayVsInvest(m, 500, 5).breakeven!;
    expect(be).toBeGreaterThan(3); expect(be).toBeLessThan(8);
  });
});

import { effectiveReturn, termLeft } from './mortgage';
describe('mortgage inputs', () => {
  const m = { ...MORTGAGE_DEFAULTS, balance: 500000, ratePct: 5, renewalPct: 5, originalPrincipal: 500000, budget: 500 };
  it('renewal date replaces the typed term', () => {
    expect(termLeft({ ...m, termYears: 5, renewalDate: '2028-06-15' }, new Date(2026, 5, 15))).toBeCloseTo(2, 1);
    expect(termLeft({ ...m, termYears: 3, renewalDate: '' })).toBe(3);
    expect(termLeft({ ...m, termYears: 3, renewalDate: '2000-01-01' })).toBe(3);
  });
  it('investing is tax-free inside room and taxed beyond it', () => {
    expect(effectiveReturn({ ...m, investReturn: 6, registeredRoom: 10000 })).toBeCloseTo(6);
    expect(effectiveReturn({ ...m, investReturn: 6, registeredRoom: 0, taxRate: 40 })).toBeCloseTo(4.8);
  });
  it('a stated yearly lump sum drives the lump strategy', () => {
    const a = analyse({ ...m, lumpPerYear: 5000 })!;
    expect(a.list.find(s => s.id === 'lump')!.prepayPerYear).toBe(5000);
  });
});

import { suggestSplit } from './mortgage';
describe('suggestSplit', () => {
  const base = { avgSaved: 2000, cashShortfall: 0, ratePct: 5, returnAfterTax: 4, risk: 'medium' as const, higherDebt: false };
  it('adds up to the savings and leans to the mortgage when it pays more', () => {
    const s = suggestSplit(base);
    expect(s.emergency + s.debt + s.mortgage + s.invest).toBeCloseTo(2000);
    expect(s.lean).toBe('mortgage');
    expect(suggestSplit({ ...base, returnAfterTax: 8 }).lean).toBe('invest');
  });
  it('fills the emergency fund first, capped at half of savings', () => {
    const s = suggestSplit({ ...base, cashShortfall: 10000 });
    expect(s.emergency).toBe(1000);
    expect(s.monthsToFill).toBe(10);
    expect(suggestSplit({ ...base, cashShortfall: 300 }).emergency).toBe(300);
  });
  it('sends money to higher-rate debt before the mortgage', () => {
    const s = suggestSplit({ ...base, higherDebt: true });
    expect(s.debt).toBeCloseTo(1200);
    expect(s.mortgage + s.invest).toBeCloseTo(800);
  });
  it('risk comfort shifts the share', () => {
    expect(suggestSplit({ ...base, risk: 'low' }).mortgageShare).toBeGreaterThan(suggestSplit({ ...base, risk: 'high' }).mortgageShare);
  });
});

import { breakEven } from './mortgage';
describe('breakEven', () => {
  const m = { ...MORTGAGE_DEFAULTS, balance: 500000, ratePct: 5, renewalPct: 5, originalPrincipal: 500000, budget: 500 };
  it('monthly mode agrees with prepayVsInvest', () => {
    const b = breakEven(m, 'monthly', 500), p = prepayVsInvest(m, 500, 6);
    expect(b.at(6).prepay).toBeCloseTo(p.prepay, 0);
    expect(b.at(6).invest).toBeCloseTo(p.invest, 0);
    expect(b.breakeven).toBeCloseTo(p.breakeven!, 1);
  });
  it('lump sums have a break-even near the mortgage rate and prepaying wins below it', () => {
    const b = breakEven(m, 'lump', 6000);
    expect(b.breakeven).toBeGreaterThan(3); expect(b.breakeven).toBeLessThan(8);
    expect(b.at(1).diff).toBeGreaterThan(0);
    expect(b.at(15).diff).toBeLessThan(0);
  });
  it('respects the prepayment limit', () => {
    expect(breakEven(m, 'lump', 99999, 50000).amount).toBe(50000);
  });
});

import { effectiveInputs, payFromToday, paymentDates, repairPayment, track } from './mortgageTrack';
describe('mortgage tracking', () => {
  const base = { ...MORTGAGE_DEFAULTS, balance: 300000, ratePct: 5, renewalPct: 5, variable: true, amortYears: 25, balanceDate: '2026-01-01', nextPayment: '2026-02-01', freq: 'monthly' as const };
  const today = new Date(2026, 5, 15); // 15 Jun 2026
  it('generates payment dates by frequency', () => {
    expect(paymentDates(new Date(2026, 1, 1), 'monthly', new Date(2026, 0, 1), today)).toHaveLength(5);
    expect(paymentDates(new Date(2026, 0, 31), 'monthly', new Date(2026, 0, 1), new Date(2026, 3, 30)).map(d => d.getDate())).toEqual([31, 28, 31, 30]);
    expect(paymentDates(new Date(2026, 0, 2), 'biweekly', new Date(2026, 0, 1), new Date(2026, 1, 1))).toHaveLength(3);
    expect(paymentDates(new Date(2026, 0, 1), 'semi-monthly', new Date(2025, 11, 31), new Date(2026, 1, 28))).toHaveLength(4);
  });
  it('rolls the balance forward and splits every payment into interest and principal', () => {
    const t = track(base, today);
    expect(t.active).toBe(true);
    expect(t.paymentsMade).toBe(5);
    expect(t.balance).toBeLessThan(300000);
    expect(t.interestPaid + t.principalPaid).toBeCloseTo(t.rows.reduce((s, r) => s + r.payment, 0), 4);
    expect(300000 - t.balance).toBeCloseTo(t.principalPaid, 4);
    expect(t.rows[0].interest).toBeGreaterThan(t.rows[4].interest);        // interest share falls as the balance falls
    expect(t.rows[0].principal).toBeLessThan(t.rows[4].principal);
    expect(t.amortLeft).toBeCloseTo(25 - 165 / 365.2425, 1);
  });
  it('a rate change raises interest from that date on, and a prepayment lowers the balance', () => {
    const up = track({ ...base, rateChanges: [{ date: '2026-04-01', ratePct: 6.5 }] }, today);
    const flat = track(base, today);
    expect(up.rate).toBe(6.5);
    expect(up.interestPaid).toBeGreaterThan(flat.interestPaid);
    expect(up.rows[1].interest).toBeCloseTo(flat.rows[1].interest, 6);     // before the change
    const pre = track({ ...base, prepayments: [{ date: '2026-03-10', amount: 10000 }] }, today);
    expect(pre.balance).toBeLessThan(flat.balance - 9999);
    expect(pre.prepaid).toBe(10000);
  });
  it('payment can follow the rate', () => {
    const keep = track({ ...base, rateChanges: [{ date: '2026-04-01', ratePct: 7 }] }, today).payment;
    const follow = track({ ...base, paymentFollowsRate: true, rateChanges: [{ date: '2026-04-01', ratePct: 7 }] }, today).payment;
    expect(follow).toBeGreaterThan(keep);
  });
  it('without a balance date nothing changes', () => {
    const m = { ...base, balanceDate: '' };
    expect(effectiveInputs(m, today)).toBe(m);
    expect(track(m, today).active).toBe(false);
  });
  it('effective inputs carry today\'s numbers into every projection', () => {
    const e = effectiveInputs(base, today), t = track(base, today);
    expect(e.balance).toBe(t.balance); expect(e.amortYears).toBe(t.amortLeft); expect(e.payment).toBe(t.payment);
  });
  it('simulate reports interest and principal per year', () => {
    const r = simulate({ balance: 200000, ratePct: 5, variable: false, amortYears: 20, termYears: 5, renewalPct: 5 }, { freq: 'monthly', payment: regularPayment(200000, 5, false, 20, 'monthly') });
    expect(r.yearlyInterest.reduce((a, b) => a + b, 0)).toBeCloseTo(r.interest, 4);
    expect(r.yearlyPrincipal.reduce((a, b) => a + b, 0)).toBeCloseTo(200000, 0);
    expect(r.yearlyInterest[0]).toBeGreaterThan(r.yearlyInterest[10]);
  });
});

describe('already paying more than required', () => {
  const m = { ...MORTGAGE_DEFAULTS, balance: 400000, ratePct: 5, renewalPct: 5, originalPrincipal: 400000, budget: 300 };
  const need = regularPayment(400000, 5, false, 25, 'monthly');
  it('a payment above the contract is detected and finishes sooner with less interest than the minimum', () => {
    const a = analyse({ ...m, payment: need + 400 })!;
    expect(a.ahead).toBe(true);
    expect(a.requiredPayment).toBeCloseTo(need, 4);
    expect(a.extraNow).toBeCloseTo(400, 1);
    expect(a.original.years).toBeCloseTo(25, 0);
    expect(a.base.years).toBeLessThan(a.original.years - 3);
    expect(a.base.interest).toBeLessThan(a.original.interest);
  });
  it('paying exactly the minimum is not "ahead"', () => {
    const a = analyse(m)!;
    expect(a.ahead).toBe(false);
    expect(a.original).toBe(a.base);
  });
});

describe('planned future rate changes', () => {
  const now = new Date(2026, 5, 15);
  const m = { ...MORTGAGE_DEFAULTS, balance: 300000, ratePct: 5, renewalPct: 5, variable: true, amortYears: 25, termYears: 5, payment: 0 };
  const sim = (mm: typeof m, payment?: number) => { const l = loanOf(mm, now); return simulate(l, { freq: 'monthly', payment: payment ?? regularPayment(300000, 5, true, 25, 'monthly') }); };
  it('a future increase costs more, a future decrease costs less, and past dates are ignored', () => {
    const flat = sim(m);
    expect(sim({ ...m, rateChanges: [{ date: '2027-06-15', ratePct: 7 }] }).interest).toBeGreaterThan(flat.interest);
    expect(sim({ ...m, rateChanges: [{ date: '2027-06-15', ratePct: 3 }] }).interest).toBeLessThan(flat.interest);
    expect(sim({ ...m, rateChanges: [{ date: '2025-01-01', ratePct: 9 }] }).interest).toBeCloseTo(flat.interest, 4);
  });
  it('only changes before the term ends apply', () => {
    expect(loanOf({ ...m, rateChanges: [{ date: '2040-01-01', ratePct: 9 }] }, now).futureRates).toHaveLength(0);
    expect(loanOf({ ...m, rateChanges: [{ date: '2027-01-01', ratePct: 6 }] }, now).futureRates).toHaveLength(1);
  });
  it('payment follows the rate when asked, otherwise the term simply runs longer', () => {
    const rc = [{ date: '2027-06-15', ratePct: 6 }]; // a rise the unchanged payment can still absorb
    const keep = sim({ ...m, rateChanges: rc }), follow = sim({ ...m, rateChanges: rc, paymentFollowsRate: true });
    expect(follow.finalPayment).toBeGreaterThan(keep.finalPayment);
    expect(keep.years).toBeGreaterThan(follow.years);
  });
});

describe('editing the tracked history', () => {
  const today = new Date(2026, 5, 15);
  const start = { ...MORTGAGE_DEFAULTS, balance: 400000, originalPrincipal: 400000, ratePct: 5, renewalPct: 5, variable: true, amortYears: 25, balanceDate: '2025-01-01', nextPayment: '2025-02-01', freq: 'monthly' as const };
  it('starting from the first months builds the whole history', () => {
    const t = track(start, today);
    expect(t.paymentsMade).toBe(17);                       // Feb 2025 .. Jun 2026
    expect(t.rows[0].date).toBe('2025-02-01');
    expect(t.rows[0].interest).toBeGreaterThan(t.rows[16].interest);
    expect(400000 - t.balance).toBeCloseTo(t.principalPaid, 4);
  });
  it('a statement checkpoint corrects the balance and keeps every earlier row', () => {
    const plain = track(start, today);
    const cp = track({ ...start, checkpoints: [{ date: '2026-03-10', balance: 380000 }] }, today);
    expect(cp.rows.filter(r => r.kind === 'adjust')).toHaveLength(1);
    expect(cp.rows.slice(0, 13).map(r => r.balance)).toEqual(plain.rows.slice(0, 13).map(r => r.balance));
    expect(cp.balance).toBeLessThan(plain.balance - 1000);
    expect(cp.adjusted).not.toBe(0);
    const row = cp.rows.find(r => r.kind === 'adjust')!;
    expect(row.balance).toBe(380000);
  });
  it('a payment change takes effect from its date', () => {
    const p0 = track(start, today).payment;
    const t = track({ ...start, paymentChanges: [{ date: '2025-09-01', amount: p0 + 500 }] }, today);
    expect(t.payment).toBeCloseTo(p0 + 500, 4);
    expect(t.rows.find(r => r.date === '2025-08-01')!.payment).toBeCloseTo(p0, 4);
    expect(t.rows.find(r => r.date === '2025-09-01')!.payment).toBeCloseTo(p0 + 500, 4);
    expect(t.balance).toBeLessThan(track(start, today).balance);
  });
});

import { compareCombo, NO_COMBO, runCombo } from './mortgage';
import { investReturns } from './investReturns';
describe('your own what-if', () => {
  const m = { ...MORTGAGE_DEFAULTS, balance: 500000, ratePct: 5, renewalPct: 5, originalPrincipal: 500000, privilegePct: 15 };
  it('no extras changes nothing; every kind of extra shortens the mortgage', () => {
    const base = runCombo(m, NO_COMBO).res;
    for (const c of [{ extraMonthly: 300 }, { lumpYearly: 5000 }, { lumpNow: 20000 }, { raisePct: 10 }, { accel: true }]) {
      const r = runCombo(m, { ...NO_COMBO, ...c }).res;
      expect(r.interest).toBeLessThan(base.interest); expect(r.years).toBeLessThan(base.years);
    }
    expect(runCombo(m, NO_COMBO).res.interest).toBeCloseTo(base.interest, 6);
  });
  it('flags a plan above the yearly prepayment limit', () => {
    expect(runCombo(m, { ...NO_COMBO, extraMonthly: 500 }).withinPrivilege).toBe(true);
    expect(runCombo(m, { ...NO_COMBO, extraMonthly: 500, lumpNow: 90000 }).withinPrivilege).toBe(false);
  });
  it('monthly extra agrees with the earlier prepay-vs-invest comparison', () => {
    const a = compareCombo(m, { ...NO_COMBO, extraMonthly: 500 }, 6), p = prepayVsInvest(m, 500, 6);
    expect(a.prepay).toBeCloseTo(p.prepay, 0); expect(a.invest).toBeCloseTo(p.invest, 0);
  });
  it('prepaying wins at a low return and investing at a high one, for a lump sum too', () => {
    const c = { ...NO_COMBO, lumpNow: 30000 };
    expect(compareCombo(m, c, 1).diff).toBeGreaterThan(0);
    expect(compareCombo(m, c, 12).diff).toBeLessThan(0);
  });
});
describe('investReturns', () => {
  it('is empty without data', () => { const r = investReturns([], [], [], []); expect(r.ytd).toBeNull(); expect(r.avg).toBeNull(); });
  it('averages full years and reports this year separately', () => {
    const y = new Date().getFullYear();
    const acc = [{ id: 1, person_id: 1, type: 'TFSA' as const, name: 'T', balance: 0 }];
    const hist = [
      { account_id: 1, date: `${y - 2}-12-31`, balance: 10000 }, { account_id: 1, date: `${y - 1}-12-31`, balance: 11000 },
      { account_id: 1, date: `${y}-06-30`, balance: 11550 },
    ];
    const r = investReturns(acc, hist, [], [{ year: y - 1, month: 1, account_id: 1, amount: 0 }, { year: y, month: 1, account_id: 1, amount: 0 }]);
    expect(r.years.length).toBeGreaterThan(0);
    expect(r.ytd).toBeCloseTo(5, 0);
    expect(r.avg).toBeCloseTo(7.5, 0); // every year counts: (10 + 5) / 2
  });
  it('uses the top-ups typed on the ETF tab', () => {
    const y = new Date().getFullYear();
    const acc = [{ id: 1, person_id: 1, type: 'TFSA' as const, name: 'T', balance: 0 }];
    const hist = [{ account_id: 1, date: `${y - 1}-06-30`, balance: 11000 }];
    expect(investReturns(acc, hist, [], []).avg).toBeNull();
    expect(investReturns(acc, hist, [], [], { '1': { [y - 1]: { deposit: 10000 } } }).avg).toBeCloseTo(10, 5);
  });
});

describe('raising the payment', () => {
  const m = { ...MORTGAGE_DEFAULTS, balance: 400000, ratePct: 4.5, amortYears: 25, payment: 2300, balanceDate: '2025-12-15', nextPayment: '2026-01-01' };
  const today = new Date(2026, 11, 23);
  it('keeps the interest of the next payment and puts all the extra on principal', () => {
    const before = track(m, today), after = track({ ...m, ...payFromToday(m, 2800, today) }, today);
    expect(after.rows).toEqual(before.rows);
    expect(after.next!.interest).toBeCloseTo(before.next!.interest, 6);
    expect(after.next!.principal - before.next!.principal).toBeCloseTo(500, 6);
  });
  it('takes the change back when the box is emptied', () => {
    const changed = { ...m, ...payFromToday(m, 2800, today) };
    expect(payFromToday(changed, 0, today)).toEqual({ paymentChanges: [] });
  });
  it('repairs a history where the higher payment was typed over the old one', () => {
    const wrong = { ...m, payment: 2800 };
    const fixed = { ...wrong, ...repairPayment(wrong, 2300, '2026-12-23', today)! };
    expect(track(fixed, today).rows).toEqual(track(m, today).rows);
    expect(track(fixed, today).payment).toBeCloseTo(2800, 6);
    expect(repairPayment(fixed, 2300, '2026-12-23', today)).toBeNull();
    expect(repairPayment(wrong, 2300, m.balanceDate, today)).toBeNull();
  });
  it('sets the payment itself when there is no history', () => {
    expect(payFromToday({ ...m, balanceDate: '' }, 2800, today)).toEqual({ payment: 2800 });
  });
});
