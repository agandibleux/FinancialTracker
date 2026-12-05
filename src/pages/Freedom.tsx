import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Hourglass, Landmark, Sailboat, Wallet } from 'lucide-react';
import { useAccounts, useMonths } from '../api';
import { money } from '../lib/calc';
import { addMonths, ageOn, baseline, coastNumber, fiNumber, fmtDuration, monthsToTarget, retirementPlan, trajectory, type Realism } from '../lib/freedom';
import ExportMenu from '../components/ExportMenu';
import { Card, ChartTooltip, EmptyState, GRID, Kpi, PageHeader } from '../components/ui';

const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
const k = (v: number) => (Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${(v / 1000).toFixed(2)}k`);

function Slider({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; fmt: (n: number) => string }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-sm"><span className="font-medium text-slate-700">{label}</span><b className="tabular text-slate-900">{fmt(value)}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)} className="mt-2 w-full accent-[#1f5c44]" />
    </label>
  );
}

const VERDICT: Record<Realism, { label: string; color: string; text: string }> = {
  'on-track': { label: 'On track', color: '#1f5c44', text: 'At your current pace you reach your freedom number before that age.' },
  reachable: { label: 'Realistic with changes', color: '#2b7a8c', text: 'Needs a higher monthly saving, but within a normal share of your income.' },
  stretch: { label: 'A stretch', color: '#e3a21a', text: 'Possible, but it asks a lot: high savings or a better return than planned.' },
  unrealistic: { label: 'Unrealistic at this age', color: '#b4503a', text: 'The numbers do not close. Pick a later age, a leaner retirement, or save much more.' },
};
const LS = 'planner-birthdate', LS_AGE = 'planner-retire-age';

function RetireCard(p: { invested: number; monthly: number; income: number; annualSpend: number; ret: number; swr: number }) {
  const [birth, setBirth] = useState(() => localStorage.getItem(LS) ?? '');
  const [retireAge, setRetireAge] = useState(() => Number(localStorage.getItem(LS_AGE)) || 55);
  const age = ageOn(birth);
  const plan = age == null ? null : retirementPlan({ age, retireAge, invested: p.invested, monthly: p.monthly, income: p.income, annualSpend: p.annualSpend, retPct: p.ret, swrPct: p.swr });
  const v = plan ? VERDICT[plan.verdict] : null;
  const money0 = (n: number) => money(n, 0);
  return (
    <Card title="Retire at the age you choose" subtitle="Tell us when you were born and when you want to stop. We check if it is realistic and what it takes."
      right={v && <span className="rounded-full px-3 py-1 text-sm font-semibold text-white" style={{ background: v.color }}>{v.label}</span>}>
      <div className="grid gap-5 md:grid-cols-2">
        <label className="block text-sm"><span className="font-medium text-slate-700">Date of birth</span>
          <input type="date" value={birth} max={new Date().toISOString().slice(0, 10)} onChange={e => { setBirth(e.target.value); localStorage.setItem(LS, e.target.value); }}
            className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-[var(--card)] px-3 py-2 text-sm" />
          <span className="mt-1 block text-xs text-slate-500">Stays on this device only.{age != null && ` You are ${age.toFixed(2)} years old.`}</span></label>
        <label className="block text-sm"><span className="flex justify-between font-medium text-slate-700">Retire at age<b className="tabular text-slate-900">{retireAge}</b></span>
          <input type="range" min={30} max={75} step={1} value={retireAge} onChange={e => { setRetireAge(+e.target.value); localStorage.setItem(LS_AGE, e.target.value); }} className="mt-3 w-full accent-[#1f5c44]" /></label>
      </div>

      {age == null && <p className="mt-4 text-sm text-slate-500">Enter your date of birth to see your plan.</p>}
      {age != null && !plan && <p className="mt-4 text-sm text-slate-500">Pick an age above your current age ({age.toFixed(2)}).</p>}
      {plan && v && (<>
        <p className="mt-5 text-[15px] text-slate-700"><b style={{ color: v.color }}>{v.label}.</b> {v.text}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[['Years to go', `${plan.yearsLeft.toFixed(2)}`], ['You will have', money0(plan.projected)], ['You need', money0(plan.target)], [plan.gap > 0 ? 'Shortfall' : 'Surplus', money0(Math.abs(plan.projected - plan.target))]].map(([l, x]) => (
            <div key={l} className="rounded-xl border border-slate-300/60 p-3"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{l}</p><p className="display mt-1 text-2xl text-slate-900">{x}</p></div>
          ))}
        </div>
        <div className="mt-3 h-2.5 rounded-full bg-slate-200/70"><div className="h-full rounded-full" style={{ width: `${Math.min(100, plan.funded * 100)}%`, background: v.color }} /></div>
        <p className="mt-1 text-xs text-slate-500">{(plan.funded * 100).toFixed(2)}% funded at age {retireAge} (in today's dollars)</p>

        {plan.verdict !== 'on-track' ? (<>
          <h3 className="mt-6 text-sm font-semibold text-slate-900">What it takes. Any one of these closes the gap:</h3>
          <ul className="mt-2 space-y-2 text-sm text-slate-700">
            <li className="rounded-xl bg-slate-100/70 p-3"><b>Save more:</b> {money(plan.needMonthly)} a month, {money(plan.extraMonthly)} more than today{Number.isFinite(plan.extraShareOfIncome) && ` (${(plan.extraShareOfIncome * 100).toFixed(2)}% of your income)`}.</li>
            <li className="rounded-xl bg-slate-100/70 p-3"><b>Retire later:</b> {plan.laterAge == null ? 'not within 80 years at this pace.' : `at age ${plan.laterAge.toFixed(2)}, that is ${(plan.laterAge - retireAge).toFixed(2)} years after your target.`}</li>
            <li className="rounded-xl bg-slate-100/70 p-3"><b>Live leaner:</b> {money(plan.affordableSpend, 0)} a month in retirement is what your plan can fund{plan.spendCutPct > 0 && `, ${plan.spendCutPct.toFixed(2)}% below your lifestyle today`}.</li>
            <li className="rounded-xl bg-slate-100/70 p-3"><b>Earn more on your money:</b> {plan.needReturn == null ? 'no realistic return gets you there.' : `${plan.needReturn.toFixed(2)}% a year after inflation (you assume ${p.ret.toFixed(2)}%).${plan.needReturn > 8 ? ' That is above what markets reliably give.' : ''}`}</li>
          </ul>
        </>) : <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">You could even retire sooner. Slide the age down to find your earliest date.</p>}
      </>)}
    </Card>
  );
}

export default function Freedom() {
  const months = useMonths().data ?? [];
  const accounts = useAccounts().data ?? [];
  const b = useMemo(() => baseline(months, accounts), [months, accounts]);
  const [ret, setRet] = useState(5);
  const [swr, setSwr] = useState(4);
  const [spendAdj, setSpendAdj] = useState(0);
  const [extra, setExtra] = useState(0);
  const [retireIn, setRetireIn] = useState(25);

  if (b.months < 3 || b.spend <= 0) return (
    <div className="space-y-6"><PageHeader title="Freedom clock" subtitle="How long until your investments can pay for your life." />
      <EmptyState title="Not enough history yet" text="Log at least 3 finished months of income and spending and your clock starts ticking." /></div>
  );

  const annualSpend = b.spend * 12 * (1 + spendAdj / 100);
  const target = fiNumber(annualSpend, swr);
  const monthly = b.saved + extra;
  const m = monthsToTarget(b.invested, monthly, ret, target);
  const date = m == null ? null : addMonths(new Date(), m);
  const progress = Math.min(1, b.invested / target);
  const coast = coastNumber(target, ret, retireIn);
  const years = Math.min(60, Math.max(10, m == null ? 40 : Math.ceil(m / 12) + 5));
  const line = trajectory(b.invested, monthly, ret, years);
  const data = line.map((v, i) => ({ name: `${new Date().getFullYear() + i}`, Invested: Math.round(v) }));

  // how much each choice moves the date
  const scen = [
    { label: 'Today’s plan', save: monthly, adj: spendAdj },
    { label: 'Spend 10% less', save: monthly + b.spend * 0.1, adj: spendAdj - 10 },
    { label: 'Save $500 more', save: monthly + 500, adj: spendAdj },
    { label: 'Both', save: monthly + 500 + b.spend * 0.1, adj: spendAdj - 10 },
  ].map(s => {
    const t = fiNumber(b.spend * 12 * (1 + s.adj / 100), swr);
    return { ...s, m: monthsToTarget(b.invested, s.save, ret, t) };
  });
  const baseM = scen[0].m;

  return (
    <div className="space-y-6">
      <PageHeader title="Freedom clock" subtitle="The day your investments can pay for your lifestyle, using the 4% rule and your real spending."
        actions={<ExportMenu />} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Freedom in" value={fmtDuration(m)} tone="green" icon={Hourglass} hint={date ? date.toLocaleString('en-CA', { month: 'long', year: 'numeric' }) : 'raise savings or return'} />
        <Kpi label="Freedom number" value={money(target)} tone="indigo" icon={Landmark} hint={`${money(annualSpend, 0)}/yr ÷ ${swr.toFixed(2)}%`} />
        <Kpi label="Invested today" value={money(b.invested)} tone="blue" icon={Wallet} hint={`${(progress * 100).toFixed(2)}% of the way`} />
        <Kpi label="Coast number" value={money(coast)} tone="amber" icon={Sailboat} hint={b.invested >= coast ? 'You can stop saving and still arrive' : `to stop saving, in ${retireIn} yrs`} />
      </div>

      <RetireCard invested={b.invested} monthly={monthly} income={b.income} annualSpend={annualSpend} ret={ret} swr={swr} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title="Road to freedom" subtitle="Invested money if you keep this up (real return, today's dollars)">
          <div className="h-72">
            <ResponsiveContainer>
              <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
                <defs><linearGradient id="fz" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1f5c44" stopOpacity={0.35} /><stop offset="100%" stopColor="#1f5c44" stopOpacity={0.02} /></linearGradient></defs>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="name" {...axis} interval="preserveStartEnd" /><YAxis {...axis} tickFormatter={k} width={64} />
                <Tooltip content={<ChartTooltip />} />
                <ReferenceLine y={target} stroke="#e3a21a" strokeDasharray="5 4" label={{ value: 'Freedom number', fill: '#a86d08', fontSize: 11, position: 'insideTopLeft' }} />
                <Area type="monotone" dataKey="Invested" stroke="#1f5c44" strokeWidth={2.5} fill="url(#fz)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Dials" subtitle="Based on your last 6 months">
          <div className="space-y-5">
            <Slider label="Real return per year" value={ret} min={0} max={10} step={0.25} onChange={setRet} fmt={n => `${n.toFixed(2)}%`} />
            <Slider label="Safe withdrawal rate" value={swr} min={2.5} max={5} step={0.25} onChange={setSwr} fmt={n => `${n.toFixed(2)}%`} />
            <Slider label="Lifestyle in freedom" value={spendAdj} min={-40} max={60} step={5} onChange={setSpendAdj} fmt={n => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`} />
            <Slider label="Extra saved per month" value={extra} min={0} max={3000} step={50} onChange={setExtra} fmt={n => money(n)} />
            <Slider label="Coast target age gap" value={retireIn} min={5} max={40} step={1} onChange={setRetireIn} fmt={n => `${n} years`} />
          </div>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">Saving {money(b.saved)}/month, spending {money(b.spend)}/month. Home equity and cash are not counted as invested.</p>
        </Card>
      </div>

      <Card title="What moves the date" subtitle="Same assumptions, different choices">
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {scen.map(s => {
            const diff = baseM != null && s.m != null ? baseM - s.m : null;
            return (
              <li key={s.label} className="rounded-xl border border-slate-300/60 p-4">
                <p className="text-sm font-medium text-slate-600">{s.label}</p>
                <p className="display mt-1 text-2xl text-slate-900">{fmtDuration(s.m)}</p>
                {diff != null && diff > 0 && <p className="mt-1 text-sm font-semibold text-emerald-700">{fmtDuration(diff)} sooner</p>}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
