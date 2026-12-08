import { ArrowDown } from 'lucide-react';
import { money } from '../lib/calc';
import { addMonths, fmtDuration } from '../lib/freedom';
import { FREQ, type Analysis, type MortgageInputs, type Strategy } from '../lib/mortgage';
import { Card } from './ui';

const yrs = (y: number) => fmtDuration(Math.round(y * 12)) || '0 mo';
const when = (y: number) => addMonths(new Date(), Math.round(y * 12)).toLocaleString('en-CA', { month: 'short', year: 'numeric' });

interface Step { key: string; label: string; sub: string; payment: number; years: number; interest: number; color: string }

/** Three steps side by side: the contract minimum, what you pay now, and what you could do. */
export default function MortgageJourney({ a, best, m }: { a: Analysis; best: Strategy | null; m: MortgageInputs }) {
  const per = FREQ[m.freq].label.toLowerCase();
  const steps: Step[] = [
    { key: 'orig', label: a.ahead ? 'Original plan' : 'What you do now', sub: a.ahead ? 'Only the payment your contract requires' : 'You pay the contract minimum', payment: a.requiredPayment, years: a.original.years, interest: a.original.interest, color: '#94a3b8' },
    ...(a.ahead ? [{ key: 'now', label: 'What you do now', sub: `You already pay ${money(a.extraNow, 2)} more per payment`, payment: a.basePayment, years: a.base.years, interest: a.base.interest, color: '#2b7a8c' }] : []),
    ...(best ? [{ key: 'more', label: 'What you could do', sub: best.name, payment: best.payment, years: best.years, interest: best.interest, color: '#1f5c44' }] : []),
  ];
  if (steps.length < 2) return null;
  const maxY = Math.max(...steps.map(s => s.years), 0.01), first = steps[0];
  const last = steps[steps.length - 1];

  return (
    <Card title={a.ahead ? 'Your head start, and what is next' : 'Where you could get to'} subtitle="Same mortgage, three ways to pay it. Savings are measured against the minimum your contract asks for.">
      <ol className="space-y-3">
        {steps.map((s, i) => {
          const dI = first.interest - s.interest, dY = first.years - s.years;
          return (
            <li key={s.key}>
              {i > 0 && <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-emerald-700"><ArrowDown size={14} />{i === 1 && a.ahead ? 'Your extra payments so far' : 'Doing this as well'}: {money(steps[i - 1].interest - s.interest, 0)} less interest, {yrs(steps[i - 1].years - s.years)} sooner</div>}
              <div className="rounded-xl border border-slate-300/60 p-3 sm:p-4" style={i === steps.length - 1 && steps.length > 1 ? { borderColor: s.color, background: `${s.color}0d` } : undefined}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="flex items-center gap-2 font-semibold text-slate-900"><i className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.label}</p>
                  <p className="tabular text-sm text-slate-500">{money(s.payment, 2)} {per}</p>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">{s.sub}</p>
                <div className="mt-3 h-3 overflow-hidden rounded-full bg-slate-200/70"><i className="block h-full rounded-full transition-all" style={{ width: `${(s.years / maxY) * 100}%`, background: s.color }} /></div>
                <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm min-[520px]:grid-cols-3">
                  <div><p className="text-xs text-slate-400">Mortgage-free</p><p className="tabular font-semibold text-slate-900">{when(s.years)}</p><p className="text-xs text-slate-500">{yrs(s.years)}</p></div>
                  <div><p className="text-xs text-slate-400">Interest to pay</p><p className="tabular font-semibold text-slate-900">{money(s.interest, 0)}</p></div>
                  <div className="col-span-2 min-[520px]:col-span-1"><p className="text-xs text-slate-400">Vs the minimum</p>{i === 0 ? <p className="text-slate-400">starting point</p> : <><p className="tabular font-semibold text-emerald-700">−{money(dI, 0)}</p><p className="text-xs text-emerald-700">{yrs(dY)} sooner</p></>}</div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
        {steps.length === 2 && !a.ahead ? <>Following the best idea saves you <b>{money(first.interest - last.interest, 0)}</b> in interest and gets you free <b>{yrs(first.years - last.years)}</b> sooner than the minimum.</>
          : <>All together, compared with only paying the minimum: <b>{money(first.interest - last.interest, 0)}</b> less interest and mortgage-free <b>{yrs(first.years - last.years)}</b> sooner{a.ahead && best ? <>, of which you have already locked in <b>{money(first.interest - steps[1].interest, 0)}</b> by paying more now</> : ''}.</>}
      </p>
    </Card>
  );
}
