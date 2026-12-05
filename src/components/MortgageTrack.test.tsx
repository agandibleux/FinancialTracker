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
