import { useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarCheck, Percent, Trophy, Wallet } from 'lucide-react';
import { money } from '../lib/calc';
import { FREQ, analyse, effectiveReturn, loadMortgage, termLeft, prepayVsInvest, renewalStress, saveMortgage, type Freq, type MortgageInputs } from '../lib/mortgage';
import { addMonths, fmtDuration } from '../lib/freedom';
import ExportMenu from '../components/ExportMenu';
import { emergencyStatus } from '../lib/emergency';
import { useAccounts, useMonths, useSettings } from '../api';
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

function Sel({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: (readonly [string, string])[] }) {
  return (
    <label className="block text-sm"><span className="font-medium text-slate-700">{label}</span>
      <select className={`${inputCls} mt-1`} value={value} onChange={e => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
  );
}
function Step({ n, title, where, children }: { n: number; title: string; where: string; children: React.ReactNode }) {
  return (
    <section className="mt-6 first:mt-0 border-t border-slate-200 pt-5 first:border-0 first:pt-0">
      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900"><span className="grid h-6 w-6 place-items-center rounded-full bg-[#10281f] text-xs text-[#f6f1e4]">{n}</span>{title}</h3>
      <p className="mb-3 mt-0.5 text-xs text-slate-500">Where to find it: {where}</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div>
    </section>
  );
}

export default function Mortgage() {
  const [m, setM] = useState<MortgageInputs>(loadMortgage);
  const accounts = useAccounts().data ?? [];
  const months = useMonths().data ?? [];
  const settings = useSettings().data;
  const set = (patch: Partial<MortgageInputs>) => setM(prev => { const n = { ...prev, ...patch }; saveMortgage(n); return n; });
  const a = useMemo(() => analyse(m), [m]);
  const retEff = effectiveReturn(m);
  const pvi = useMemo(() => (a && m.budget > 0 ? prepayVsInvest(m, m.budget, retEff) : null), [a, m, retEff]);
  const stress = useMemo(() => (a ? renewalStress(m) : []), [a, m]);
  const best = a?.best ?? null;

  const chart = useMemo(() => {
    if (!a) return [];
    const n = Math.max(a.base.yearly.length, best?.res.yearly.length ?? 0);
    const now = new Date().getFullYear();
    return Array.from({ length: n }, (_, i) => ({ name: i === 0 ? 'Now' : `${now + i}`, 'Current plan': Math.round(a.base.yearly[i] ?? 0), ...(best ? { 'Best strategy': Math.round(best.res.yearly[i] ?? 0) } : {}) }));
  }, [a, best]);

  const needs: [boolean, string][] = [
    [m.balance > 0, 'balance owing'], [m.ratePct > 0, 'interest rate'], [m.amortYears > 0, 'years left to pay off'],
    [termLeft(m) > 0, 'renewal date or years left in term'], [m.budget > 0 || m.lumpPerYear > 0, 'money you can add'],
  ];
  const have = needs.filter(([ok]) => ok).length;
  const form = (
    <Card title="Tell us about your mortgage" subtitle="Four short steps. Everything is saved on this device only, and you can change it any time.">
      <div className="mb-5">
        <div className="flex items-baseline justify-between text-sm"><b className="text-slate-900">{have} of {needs.length} essentials filled</b>
          {have < needs.length && <span className="text-slate-500">Still needed: {needs.filter(([ok]) => !ok).map(([, l]) => l).join(', ')}</span>}</div>
        <div className="mt-2 h-2 rounded-full bg-slate-200/70"><div className="h-full rounded-full bg-[#1f5c44] transition-all" style={{ width: `${(have / needs.length) * 100}%` }} /></div>
      </div>

      <Step n={1} title="Your mortgage" where="Your latest lender statement or the lender's app.">
        <Num label="Balance owing today" value={m.balance} onChange={v => set({ balance: v })} step={1000} suffix="$" />
        <Num label="Interest rate" value={m.ratePct} onChange={v => set({ ratePct: v, renewalPct: m.renewalPct === m.ratePct ? v : m.renewalPct })} step={0.01} suffix="%" />
        <Sel label="Rate type" value={m.variable ? 'v' : 'f'} onChange={v => set({ variable: v === 'v' })} options={[['f', 'Fixed (compounds twice a year)'], ['v', 'Variable (compounds monthly)']]} />
        <Num label="Years left to pay off" value={m.amortYears} onChange={v => set({ amortYears: v })} step={0.5} suffix="yrs" hint="Remaining amortization, e.g. 22.5" />
        <Sel label="How often you pay" value={m.freq} onChange={v => set({ freq: v as Freq })} options={(Object.keys(FREQ) as Freq[]).map(f => [f, FREQ[f].label])} />
        <Num label="Your payment" value={m.payment} onChange={v => set({ payment: v })} step={10} suffix="$" hint="Principal and interest only. Leave empty to calculate it." />
      </Step>

      <Step n={2} title="Your term and renewal" where="Your mortgage contract or renewal letter.">
        <label className="block text-sm"><span className="font-medium text-slate-700">Renewal date</span>
          <input className={`${inputCls} mt-1`} type="date" value={m.renewalDate} onChange={e => set({ renewalDate: e.target.value })} />
          <span className="mt-1 block text-xs text-slate-500">{m.renewalDate ? `${termLeft(m).toFixed(2)} years from today` : 'Or type the years left below'}</span></label>
        <Num label="Years left in this term" value={m.termYears} onChange={v => set({ termYears: v })} step={0.5} suffix="yrs" hint="Ignored when a renewal date is set" />
        <Num label="Rate you expect at renewal" value={m.renewalPct} onChange={v => set({ renewalPct: v })} step={0.01} suffix="%" hint="Use today's rate if unsure" />
      </Step>

      <Step n={3} title="Prepayment rules" where="The 'prepayment privileges' section of your contract, or ask your lender.">
        <Num label="Original mortgage amount" value={m.originalPrincipal} onChange={v => set({ originalPrincipal: v })} step={1000} suffix="$" hint="The limit is a % of this" />
        <Num label="Yearly prepayment limit" value={m.privilegePct} onChange={v => set({ privilegePct: v })} step={1} suffix="%" hint="Often 10% to 20%" />
        <Sel label="Penalty if you go over" value={m.penalty} onChange={v => set({ penalty: v as MortgageInputs['penalty'] })} options={[['unknown', "I don't know"], ['3m', '3 months of interest'], ['ird', 'Interest rate differential (IRD)']]} />
      </Step>

      <Step n={4} title="Money and alternatives" where="Your budget, plus your TFSA/RRSP/FHSA room on CRA My Account.">
        <Num label="Extra I can put in per month" value={m.budget} onChange={v => set({ budget: v })} step={50} suffix="$" />
        <Num label="Lump sum I can add per year" value={m.lumpPerYear} onChange={v => set({ lumpPerYear: v })} step={500} suffix="$" hint="Bonus or tax refund. Empty = same as 12 × the monthly extra" />
        <Num label="Return if I invest instead" value={m.investReturn} onChange={v => set({ investReturn: v })} step={0.25} suffix="%" hint="Yearly, after inflation" />
        <Num label="Tax-free room left (TFSA + FHSA, RRSP)" value={m.registeredRoom} onChange={v => set({ registeredRoom: v })} step={1000} suffix="$" hint="Investing inside it is not taxed" />
        <Num label="Marginal tax rate" value={m.taxRate} onChange={v => set({ taxRate: v })} step={1} suffix="%" hint="Applies to investing outside registered accounts" />
        <Sel label="Comfort with market risk" value={m.risk} onChange={v => set({ risk: v as MortgageInputs['risk'] })} options={[['low', 'Low: I prefer certainty'], ['medium', 'Medium'], ['high', 'High: I accept swings']]} />
        <div className="sm:col-span-2 xl:col-span-4">
          <p className="text-sm font-medium text-slate-700">Other debts (car, line of credit, cards, student)</p>
          <div className="mt-2 space-y-2">
            {[0, 1, 2].map(i => {
              const d = m.debts[i] ?? { name: '', balance: 0, rate: 0 };
              const upd = (patch: Partial<typeof d>) => { const next = [0, 1, 2].map(j => (j === i ? { ...d, ...patch } : m.debts[j] ?? { name: '', balance: 0, rate: 0 })); set({ debts: next.filter(x => x.name || x.balance) }); };
              return (
                <div key={i} className="grid grid-cols-[1fr_7rem_5rem] gap-2">
                  <input className={inputCls} placeholder="Name (e.g. car loan)" value={d.name} onChange={e => upd({ name: e.target.value })} />
                  <input className={inputCls} type="number" inputMode="decimal" placeholder="Balance $" value={d.balance || ''} onChange={e => upd({ balance: +e.target.value })} />
                  <input className={inputCls} type="number" inputMode="decimal" step={0.1} placeholder="Rate %" value={d.rate || ''} onChange={e => upd({ rate: +e.target.value })} />
                </div>
              );
            })}
          </div>
        </div>
      </Step>
    </Card>
  );

  if (!a) return (
    <div className="space-y-6"><PageHeader title="Mortgage" subtitle="Find the smartest way to pay it off." actions={<ExportMenu />} />
      {form}<EmptyState title="Enter your balance" text="Add what you owe, the rate and the years left. The best strategy appears here." /></div>
  );

  const cash = emergencyStatus(months, accounts, settings?.emergency_months || 3);
  const worse = m.debts.filter(d => d.balance > 0 && d.rate > m.ratePct);
  const checks: { tone: 'ok' | 'warn' | 'info'; title: string; text: string }[] = [];
  if (cash.state === 'under') checks.push({ tone: 'warn', title: 'Emergency fund first', text: `Your savings cover ${cash.monthsCovered.toFixed(2)} months of costs and your target is ${cash.targetMonths}. Money put into the mortgage is hard to get back out.` });
  else if (cash.state !== 'unset') checks.push({ tone: 'ok', title: 'Emergency fund is covered', text: `${cash.monthsCovered.toFixed(2)} months of costs in savings.` });
  if (worse.length) checks.push({ tone: 'warn', title: 'Pay higher-rate debt first', text: `${worse.map(d => `${d.name || 'A debt'} at ${d.rate.toFixed(2)}%`).join(', ')} cost${worse.length === 1 ? 's' : ''} more than your ${m.ratePct.toFixed(2)}% mortgage. Put the extra there before the mortgage.` });
  else if (m.debts.some(d => d.balance > 0)) checks.push({ tone: 'ok', title: 'Your mortgage is your cheapest debt', text: 'Your other debts have a lower rate, so clearing them is not more urgent.' });
  if (m.registeredRoom > 0) checks.push({ tone: 'info', title: 'Tax-free room available', text: `${money(m.registeredRoom, 0)} of room: investing inside it keeps all the growth. After tax your investing return is ${retEff.toFixed(2)}% vs ${m.ratePct.toFixed(2)}% saved on the mortgage.` });
  if (best && best.prepayPerYear > 0) checks.push({ tone: 'info', title: 'Stay under your limit', text: `The best plan prepays ${money(best.prepayPerYear, 0)} a year; your limit is ${money(a.cap, 0)}. Going over means ${m.penalty === '3m' ? 'a penalty of about 3 months of interest on the excess' : m.penalty === 'ird' ? 'an interest rate differential penalty, which can be large' : 'a penalty (check whether it is 3 months of interest or IRD)'}.` });
  if (termLeft(m) <= 1) checks.push({ tone: 'info', title: 'Renewal is close', text: 'At renewal you can usually prepay any amount with no penalty and compare lenders. Plan your lump sum for that date.' });
  checks.push({ tone: 'info', title: m.risk === 'low' ? 'Fits your low risk comfort' : m.risk === 'high' ? 'You accept market swings' : 'Balanced approach', text: m.risk === 'low' ? 'Prepaying is a guaranteed return, which suits you.' : m.risk === 'high' ? 'Investing can come out ahead over time, but not every year. The prepay-vs-invest comparison below shows the gap.' : 'A split between prepaying and investing is common.' });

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

      <Card title="Before you prepay" subtitle="Checks based on your numbers">
        <ul className="space-y-2 text-sm">
          {checks.map((c, i) => (
            <li key={i} className={`flex gap-3 rounded-xl p-3 ${c.tone === 'warn' ? 'bg-amber-50 text-amber-900' : c.tone === 'ok' ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-100/70 text-slate-700'}`}>
              <b className="shrink-0">{c.tone === 'warn' ? '!' : c.tone === 'ok' ? '✓' : 'i'}</b><span><b>{c.title}.</b> {c.text}</span>
            </li>
          ))}
        </ul>
      </Card>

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
            {([['prepay', 'Put it on the mortgage', pvi.prepay, `Debt-free ${yrs(pvi.freeMonths / 12)} sooner, then invest the whole payment`], ['invest', `Invest it at ${retEff.toFixed(2)}% after tax`, pvi.invest, 'Keep the normal payment and invest the extra']] as const).map(([id, label, v, text]) => (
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

      <Card title="If rates are different at renewal" subtitle={`Your term ends in ${yrs(Math.min(termLeft(m), m.amortYears))}. You assumed ${m.renewalPct.toFixed(2)}%.`}>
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
