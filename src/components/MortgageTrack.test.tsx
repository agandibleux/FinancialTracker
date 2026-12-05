import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import MortgageTrack from './MortgageTrack';
import { MORTGAGE_DEFAULTS, analyse } from '../lib/mortgage';
import { effectiveInputs, track } from '../lib/mortgageTrack';

describe('MortgageTrack', () => {
  const raw = { ...MORTGAGE_DEFAULTS, balance: 300000, ratePct: 5, renewalPct: 5, variable: true, originalPrincipal: 400000, balanceDate: '2026-01-01', nextPayment: '2026-02-01', rateChanges: [{ date: '2026-04-01', ratePct: 6 }], prepayments: [{ date: '2026-03-01', amount: 5000 }] };
  it('renders the tracker with the interest and principal split', () => {
    const eff = effectiveInputs(raw), t = track(raw), a = analyse(eff)!;
    const html = renderToString(<MortgageTrack raw={raw} set={() => {}} t={t} eff={eff} a={a} />);
    for (const w of ['You owe today', 'Interest paid', 'Principal paid', 'Your next payment', 'Payment history', 'Rate changed', 'Rate over time', 'Balance: past and future', 'What if the rate moves next month', 'Edit history and log changes']) expect(html).toContain(w);
  });
  it('shows planned future rate changes as planned', () => {
    const r = { ...raw, rateChanges: [{ date: '2026-04-01', ratePct: 6 }, { date: '2099-01-01', ratePct: 7.25 }] };
    const html = renderToString(<MortgageTrack raw={r} set={() => {}} t={track(r)} eff={effectiveInputs(r)} a={analyse(effectiveInputs(r))!} />);
    expect(html).toContain('planned'); expect(html).toContain('7.25');
  });
  it('keeps the editor closed, shows the statement correction row and counts what is logged', () => {
    const r = { ...raw, checkpoints: [{ date: new Date().toISOString().slice(0, 8) + '01', balance: 380000 }], paymentChanges: [{ date: '2026-02-01', amount: 2100 }] };
    const html = renderToString(<MortgageTrack raw={r} set={() => {}} t={track(r)} eff={effectiveInputs(r)} a={analyse(effectiveInputs(r))!} />);
    expect(html).toContain('Matched to your lender'); expect(html).toMatch(/1(<!-- -->)? statements/);
    expect(html).not.toContain('Extra payments made'); // the editor stays closed until you open it
  });
  it('shows the start card when tracking is off', () => {
    const r = { ...raw, balanceDate: '' };
    const html = renderToString(<MortgageTrack raw={r} set={() => {}} t={track(r)} eff={r} a={analyse(r)!} />);
    expect(html).toContain('Start tracking'); expect(html).toContain('Add the first months of my mortgage');
  });
});

import MortgageJourney from './MortgageJourney';
import { regularPayment } from '../lib/mortgage';
describe('MortgageJourney', () => {
  const m = { ...MORTGAGE_DEFAULTS, balance: 400000, ratePct: 5, renewalPct: 5, originalPrincipal: 400000, budget: 300 };
  it('shows original, now and next steps when you already overpay', () => {
    const mm = { ...m, payment: regularPayment(400000, 5, false, 25, 'monthly') + 400 };
    const a = analyse(mm)!;
    const html = renderToString(<MortgageJourney a={a} best={a.best} m={mm} />);
    for (const w of ['Original plan', 'What you do now', 'What you could do', 'already pay']) expect(html).toContain(w);
  });
  it('shows two steps when you pay the minimum', () => {
    const a = analyse(m)!;
    const html = renderToString(<MortgageJourney a={a} best={a.best} m={m} />);
    expect(html).toContain('What you could do'); expect(html).not.toContain('Original plan');
  });
});

import MortgageSimulator from './MortgageSimulator';
import { recommend } from '../lib/mortgageAdvice';
import { NO_COMBO, runCombo, compareCombo } from '../lib/mortgage';
import type { InvestReturns } from '../lib/investReturns';
describe('MortgageSimulator and advice', () => {
  const m = { ...MORTGAGE_DEFAULTS, balance: 400000, ratePct: 5, renewalPct: 5, originalPrincipal: 400000, budget: 300, registeredRoom: 10000 };
  const ret: InvestReturns = { years: [{ year: 2024, returnPct: 9, partial: false }, { year: 2025, returnPct: 3, partial: false }, { year: 2026, returnPct: 4, partial: true }], ytd: 4, ytdYear: 2026, avg: 6, cagr: 5.9, best: 9, worst: 3, fullYears: 2 };
  it('renders the controls, the three return scenarios and the recommendations', () => {
    const a = analyse(m)!;
    const html = renderToString(<MortgageSimulator m={m} a={a} retEff={4.5} ret={ret} cash={{ state: 'ok', monthsCovered: 4, targetMonths: 3 }} worseDebts={[]} />);
    for (const w of ['Try your own plan', 'Extra every month', 'Lump sum every year', 'Lump sum today', 'Your average', 'What we recommend', 'Against your investing results']) expect(html).toContain(w);
  });
  const base = { m, ret, assumedReturn: 4.5, cash: { state: 'ok', monthsCovered: 4, targetMonths: 3 }, worseDebts: [] as string[], termLeftYears: 3, sim: { interestSaved: 20000, yearsSaved: 3, extraPerYear: 6000, withinPrivilege: true, firstYearPrepay: 6000, cap: 60000, any: true } };
  it('recommends prepaying when it beats your average, investing when it does not', () => {
    const win = recommend({ ...base, diffs: { ytd: 100, avg: 5000, assumed: 3000 } });
    expect(win.some(x => x.title === 'Your plan makes sense')).toBe(true);
    const lose = recommend({ ...base, diffs: { ytd: -100, avg: -5000, assumed: -3000 } });
    expect(lose.some(x => x.title === 'Investing has been the better home')).toBe(true);
  });
  it('warns about the emergency fund, costly debt and the prepayment limit', () => {
    const r = recommend({ ...base, cash: { state: 'under', monthsCovered: 1, targetMonths: 3 }, worseDebts: ['Card at 19.00%'], sim: { ...base.sim, withinPrivilege: false, firstYearPrepay: 90000 }, diffs: { ytd: null, avg: null, assumed: 1000 } });
    for (const t of ['Emergency fund first', 'Pay costlier debt first', 'Above your prepayment limit']) expect(r.some(x => x.title === t)).toBe(true);
  });
  it('compares the simulated plan with the real figures', () => {
    const c = { ...NO_COMBO, extraMonthly: 400 };
    expect(runCombo(m, c).res.years).toBeLessThan(runCombo(m, NO_COMBO).res.years);
    expect(compareCombo(m, c, 2).diff).toBeGreaterThan(0);
  });
});
