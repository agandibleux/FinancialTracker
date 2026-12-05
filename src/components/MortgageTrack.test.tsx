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
    for (const w of ['You owe today', 'Interest paid', 'Principal paid', 'Your next payment', 'Payment history', 'Rate changed', 'Extra payment made']) expect(html).toContain(w);
  });
  it('shows the start card when tracking is off', () => {
    const r = { ...raw, balanceDate: '' };
    const html = renderToString(<MortgageTrack raw={r} set={() => {}} t={track(r)} eff={r} a={analyse(r)!} />);
    expect(html).toContain('Start tracking');
  });
});
