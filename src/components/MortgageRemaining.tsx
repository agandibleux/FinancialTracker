import { useState } from 'react';
import { money } from '../lib/calc';
import { fmtDuration } from '../lib/freedom';
import type { Analysis } from '../lib/mortgage';
import { Card } from './ui';

const PRIN = '#1f5c44', INT = '#e3a21a';
const yrs = (y: number) => fmtDuration(Math.round(y * 12)) || '0 mo';

/** Drag through time: what principal and what interest are still ahead at any year of the plan. */
export default function MortgageRemaining({ a }: { a: Analysis }) {
  const bal = a.base.yearly, yInt = a.base.yearlyInterest;
  const last = Math.max(0, bal.length - 1);
  const [k, setK] = useState(0);
  const i = Math.min(k, last);
  const principalLeft = Math.max(0, bal[i] ?? 0);
  const interestLeft = yInt.slice(i).reduce((t, v) => t + v, 0);
  const total = principalLeft + interestLeft;
  const year = new Date().getFullYear() + i;
  return (
    <Card title="What is left at any point" subtitle="Drag to a year. It follows your current plan.">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm text-slate-500">{i === 0 ? 'Today' : `End of ${year}`}</p>
        <p className="text-sm font-semibold text-slate-700">{i === 0 ? 'now' : `in ${yrs(i)}`}</p>
      </div>
      <input type="range" aria-label="Year to look at" min={0} max={last} step={1} value={i} onChange={e => setK(Number(e.target.value))} className="mt-2 w-full" />
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
        <div className="rounded-xl border border-slate-300/50 p-3"><p className="flex items-center gap-1.5 text-xs font-semibold text-slate-500"><i className="h-2 w-2 rounded-full" style={{ background: PRIN }} />Principal left</p><p className="display tabular mt-1 text-xl sm:text-2xl text-slate-900">{money(principalLeft, 0)}</p></div>
        <div className="rounded-xl border border-slate-300/50 p-3"><p className="flex items-center gap-1.5 text-xs font-semibold text-slate-500"><i className="h-2 w-2 rounded-full" style={{ background: INT }} />Interest left</p><p className="display tabular mt-1 text-xl sm:text-2xl text-slate-900">{money(interestLeft, 0)}</p></div>
        <div className="col-span-2 rounded-xl border border-slate-300/50 p-3 sm:col-span-1"><p className="text-xs font-semibold text-slate-500">Still to pay in total</p><p className="display tabular mt-1 text-xl sm:text-2xl text-slate-900">{money(total, 0)}</p></div>
      </div>
      <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-slate-200/70" role="img" aria-label={`${money(principalLeft, 0)} principal and ${money(interestLeft, 0)} interest left`}>
        <i style={{ width: `${total > 0 ? (principalLeft / total) * 100 : 0}%`, background: PRIN }} /><i style={{ width: `${total > 0 ? (interestLeft / total) * 100 : 0}%`, background: INT }} />
      </div>
    </Card>
  );
}
