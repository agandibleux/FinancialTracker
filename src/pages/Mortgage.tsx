import { useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarCheck, Percent, Trophy, Wallet } from 'lucide-react';
import { money } from '../lib/calc';
import { FREQ, analyse, loadMortgage, prepayVsInvest, renewalStress, saveMortgage, type Freq, type MortgageInputs } from '../lib/mortgage';
import { addMonths, fmtDuration } from '../lib/freedom';
import ExportMenu from '../components/ExportMenu';
import { Card, ChartTooltip, EmptyState, GRID, Kpi, PageHeader, inputCls } from '../components/ui';

const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
const k = (v: number) => `$${(v / 1000).toFixed(0)}k`;
const yrs = (y: number) => fmtDuration(Math.round(y * 12));

function Num({ label, value, onChange, step = 1, suffix, hint }: { label: string; value: number; onChange: (n: number) => void; step?: number; suffix?: string; hint?: string }) {
  return (
    <label className="block text-sm"><span className="font-medium text-slate-700">{label}</span>
      <span className="mt-1 flex items-center gap-2">
        <input className={inputCls} type="number" inputMode="decimal" min={0} step={step} value={value || ''} placeholder="0" onChange={e => onChange(+e.target.value)} />
        {suffix && <span className="text-slate-500">{suffix}</span>}
      </span>
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export default function Mortgage() {
  const [m, setM] = useState<MortgageInputs>(loadMortgage);
  const set = (patch: Partial<MortgageInputs>) => setM(prev => { const n = { ...prev, ...patch }; saveMortgage(n); return n; });
  const a = useMemo(() => analyse(m), [m]);
  const pvi = useMemo(() => (a && m.budget > 0 ? prepayVsInvest(m, m.budget, m.investReturn) : null), [a, m]);
  const stress = useMemo(() => (a ? renewalStress(m) : []), [a, m]);
  const best = a?.best ?? null;

  const chart = useMemo(() => {
    if (!a) return [];
    const n = Math.max(a.base.yearly.length, best?.res.yearly.length ?? 0);
    const now = new Date().getFullYear();
    return Array.from({ length: n }, (_, i) => ({ name: i === 0 ? 'Now' : `${now + i}`, 'Current plan': Math.round(a.base.yearly[i] ?? 0), ...(best ? { 'Best strategy': Math.round(best.res.yearly[i] ?? 0) } : {}) }));
  }, [a, best]);

  const form = (
    <Card title="Your mortgage" subtitle="Saved on this device only. Use the numbers from your latest lender statement.">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Num label="Balance owing today" value={m.balance} onChange={v => set({ balance: v })} step={1000} suffix="$" />
        <Num label="Interest rate" value={m.ratePct} onChange={v => set({ ratePct: v, renewalPct: m.renewalPct === m.ratePct ? v : m.renewalPct })} step={0.01} suffix="%" />
        <label className="block text-sm"><span className="font-medium text-slate-700">Rate type</span>
          <select className={`${inputCls} mt-1`} value={m.variable ? 'v' : 'f'} onChange={e => set({ variable: e.target.value === 'v' })}>
            <option value="f">Fixed (compounds twice a year)</option><option value="v">Variable (compounds monthly)</option></select></label>
        <label className="block text-sm"><span className="font-medium text-slate-700">Payment frequency</span>
          <select className={`${inputCls} mt-1`} value={m.freq} onChange={e => set({ freq: e.target.value as Freq })}>
            {(Object.keys(FREQ) as Freq[]).map(f => <option key={f} value={f}>{FREQ[f].label}</option>)}</select></label>
        <Num label="Years left to pay off" value={m.amortYears} onChange={v => set({ amortYears: v })} step={0.5} suffix="yrs" hint="Remaining amortization" />
        <Num label="Years left in this term" value={m.termYears} onChange={v => set({ termYears: v })} step={0.5} suffix="yrs" hint="Until you renew" />
        <Num label="Expected rate at renewal" value={m.renewalPct} onChange={v => set({ renewalPct: v })} step={0.01} suffix="%" />
        <Num label="Your payment (optional)" value={m.payment} onChange={v => set({ payment: v })} step={10} suffix="$" hint="Leave empty to calculate it" />
        <Num label="Original mortgage amount" value={m.originalPrincipal} onChange={v => set({ originalPrincipal: v })} step={1000} suffix="$" hint="Prepayment limit is based on it" />
        <Num label="Yearly prepayment limit" value={m.privilegePct} onChange={v => set({ privilegePct: v })} step={1} suffix="%" hint="Often 10% to 20%, see your contract" />
        <Num label="Extra I can put in per month" value={m.budget} onChange={v => set({ budget: v })} step={50} suffix="$" />
        <Num label="Return if I invest instead" value={m.investReturn} onChange={v => set({ investReturn: v })} step={0.25} suffix="%" hint="After inflation and tax" />
      </div>
    </Card>
  );

  if (!a) return (
    <div className="space-y-6"><PageHeader title="Mortgage" subtitle="Find the smartest way to pay it off." actions={<ExportMenu />} />
      {form}<EmptyState title="Enter your balance" text="Add what you owe, the rate and the years left. The best strategy appears here." /></div>
  );

  const done = addMonths(new Date(), Math.round(a.base.years * 12));
  const bestDone = best ? addMonths(new Date(), Math.round(best.years * 12)) : null;
  const fmtDate = (d: Date) => d.toLocaleString('en-CA', { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-6">
      <PageHeader title="Mortgage" subtitle="Tell us your mortgage and we compare extra payments, bigger payments and lump sums, then pick the best one for you." actions={<ExportMenu />} />
      {form}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Your payment" value={money(a.basePayment)} tone="indigo" icon={Wallet} hint={FREQ[m.freq].label.toLowerCase()} />
        <Kpi label="Mortgage-free" value={fmtDate(done)} tone="green" icon={CalendarCheck} hint={yrs(a.base.years) + ' to go'} />
        <Kpi label="Interest still to pay" value={money(a.base.interest, 0)} tone="rose" icon={Percent} hint={`${((a.base.interest / m.balance) * 100).toFixed(2)}% of what you owe`} />
        <Kpi label="Best strategy saves" value={best ? money(best.interestSaved, 0) : '—'} tone="amber" icon={Trophy} hint={best ? `${yrs(best.yearsSaved)} sooner` : 'raise the extra amount'} />
      </div>

      {best ? (
        <Card title="Best strategy for you" subtitle={`Within your ${money(m.budget, 0)}/month and your prepayment limit of ${money(a.cap, 0)} a year`}>
          <div className="rounded-2xl bg-[#10281f] p-5 text-[#f6f1e4]">
            <p className="display text-3xl">{best.name}</p>
            <p className="mt-1 text-[#cfe6d8]">{best.how}</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div><p className="text-xs uppercase tracking-wide text-[#a9bdb1]">Interest saved</p><p className="display text-2xl">{money(best.interestSaved, 0)}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-[#a9bdb1]">Time saved</p><p className="display text-2xl">{yrs(best.yearsSaved)}</p></div>
              <div><p className="text-xs uppercase tracking-wide text-[#a9bdb1]">Mortgage-free</p><p className="display text-2xl">{bestDone && fmtDate(bestDone)}</p></div>
            </div>
          </div>
        </Card>
      ) : <Card title="No strategy fits yet"><p className="text-sm text-slate-600">Increase the extra amount you can put in, or check that your prepayment limit is not zero.</p></Card>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="All strategies compared" subtitle="Ranked by interest saved">
          <ul className="space-y-3">
            {[...a.list].sort((x, y) => y.interestSaved - x.interestSaved).map(s => (
              <li key={s.id} className={`rounded-xl border p-3 ${best?.id === s.id ? 'border-emerald-400 bg-emerald-50/50' : 'border-slate-300/60'}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <b className="text-slate-900">{s.name}</b>
                  <span className="tabular font-semibold text-emerald-700">saves {money(s.interestSaved, 0)}</span>
                </div>
                <p className="mt-0.5 text-sm text-slate-500">{yrs(s.yearsSaved)} sooner · costs you {money(s.extraPerYear / 12, 0)} more a month</p>
                {(!s.withinBudget || !s.withinPrivilege) && <p className="mt-1 text-xs font-semibold text-amber-700">{!s.withinBudget ? 'Above your monthly extra. ' : ''}{!s.withinPrivilege ? `Above your yearly prepayment limit (${money(a.cap, 0)}): your lender may charge a penalty.` : ''}</p>}
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Balance over time" subtitle="Current plan vs best strategy">
          <div className="h-72">
            <ResponsiveContainer>
              <LineChart data={chart} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="name" {...axis} interval="preserveStartEnd" /><YAxis {...axis} tickFormatter={k} width={56} />
                <Tooltip content={<ChartTooltip />} /><Legend />
                <Line type="monotone" dataKey="Current plan" stroke="#94a3b8" strokeWidth={2} strokeDasharray="5 4" dot={false} />
                {best && <Line type="monotone" dataKey="Best strategy" stroke="#1f5c44" strokeWidth={3} dot={false} />}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {pvi && (
        <Card title="Prepay the mortgage, or invest the money?" subtitle={`Same ${money(m.budget, 0)} a month either way. Compared when your original schedule would have ended.`}>
          <div className="grid gap-4 sm:grid-cols-2">
            {([['prepay', 'Put it on the mortgage', pvi.prepay, `Debt-free ${yrs(pvi.freeMonths / 12)} sooner, then invest the whole payment`], ['invest', `Invest it at ${m.investReturn.toFixed(2)}%`, pvi.invest, 'Keep the normal payment and invest the extra']] as const).map(([id, label, v, text]) => (
              <div key={id} className={`rounded-xl border p-4 ${pvi.winner === id ? 'border-emerald-400 bg-emerald-50/50' : 'border-slate-300/60'}`}>
                <p className="text-sm font-medium text-slate-600">{label}{pvi.winner === id && <b className="ml-2 text-emerald-700">wins</b>}</p>
                <p className="display mt-1 text-3xl text-slate-900">{money(v, 0)}</p><p className="text-sm text-slate-500">{text}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Paying down a {m.ratePct.toFixed(2)}% mortgage is a guaranteed return of about the same, with no risk.
            {pvi.breakeven != null && <> Investing only comes out ahead if you can reliably earn more than <b>{pvi.breakeven.toFixed(2)}%</b> a year after tax and inflation.</>}
            {' '}Many people split it: use the TFSA/RRSP room first if the rate is low, and prepay when rates are high.
          </p>
        </Card>
      )}

      <Card title="If rates are different at renewal" subtitle={`Your term ends in ${yrs(Math.min(m.termYears, m.amortYears))}. You assumed ${m.renewalPct.toFixed(2)}%.`}>
        <div className="-mx-2 overflow-x-auto px-2">
          <table className="w-full min-w-[28rem] text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Renewal rate</th><th className="text-right">New payment</th><th className="text-right">Debt-free in</th><th className="text-right">Extra interest</th></tr></thead>
            <tbody>
              {stress.map((s, i) => (
                <tr key={i} className={`border-t border-slate-200 ${i === 1 ? 'bg-slate-100/60 font-semibold' : ''}`}>
                  <td className="py-2">{s.rate.toFixed(2)}%{i === 1 && ' (your assumption)'}</td>
                  <td className="tabular text-right">{money(s.payment)}</td><td className="tabular text-right">{yrs(s.years)}</td>
                  <td className={`tabular text-right ${s.extraInterest > 1 ? 'text-rose-700' : s.extraInterest < -1 ? 'text-emerald-700' : ''}`}>{Math.abs(s.extraInterest) < 1 ? '—' : `${s.extraInterest > 0 ? '+' : '−'}${money(Math.abs(s.extraInterest), 0)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">Payments stay the same at renewal unless the new rate needs more. Estimates only: check prepayment rules and penalties with your lender.</p>
      </Card>
    </div>
  );
}
