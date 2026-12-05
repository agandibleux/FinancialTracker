import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarClock, Hourglass, Landmark, Minus, PiggyBank, Plus, Sailboat, Scissors, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import { useAccounts, useMonths } from '../api';
import { money } from '../lib/calc';
import { addMonths, ageOn, baseline, coastNumber, fiNumber, fmtDuration, monthsToTarget, retirementPlan, trajectory, type Realism } from '../lib/freedom';
import ExportMenu from '../components/ExportMenu';
import { Card, ChartTooltip, EmptyState, GRID, HeroRing, Kpi, PageHeader } from '../components/ui';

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
const QUICK_AGES = [45, 50, 55, 60, 65];

function Stat({ label, value, sub, tone = 'text-slate-900' }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-slate-300/60 bg-[var(--card)] p-3.5 sm:p-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</p>
      <p className={`display tabular mt-1 text-[26px] leading-none sm:text-3xl ${tone}`}>{value}</p>
      {sub && <p className="mt-1.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

function Lever({ icon: Icon, title, big, text }: { icon: LucideIcon; title: string; big: string; text: string }) {
  return (
    <li className="flex gap-3 rounded-2xl border border-slate-300/60 bg-[var(--card)] p-3.5 sm:p-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#10281f] text-[#e3a21a]"><Icon size={19} /></span>
      <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">{title}</p>
        <p className="display tabular mt-0.5 text-xl leading-tight text-slate-900">{big}</p><p className="mt-0.5 text-sm leading-snug text-slate-600">{text}</p></div>
    </li>
  );
}

function RetireCard(p: { invested: number; monthly: number; income: number; annualSpend: number; ret: number; swr: number }) {
  const [birth, setBirth] = useState(() => localStorage.getItem(LS) ?? '');
  const [retireAge, setRetireAgeState] = useState(() => Number(localStorage.getItem(LS_AGE)) || 55);
  const setRetireAge = (n: number) => { const v = Math.max(30, Math.min(75, n)); setRetireAgeState(v); localStorage.setItem(LS_AGE, String(v)); };
  const age = ageOn(birth);
  const plan = age == null ? null : retirementPlan({ age, retireAge, invested: p.invested, monthly: p.monthly, income: p.income, annualSpend: p.annualSpend, retPct: p.ret, swrPct: p.swr });
  const v = plan ? VERDICT[plan.verdict] : null;
  const money0 = (n: number) => money(n, 0);
  const pct = plan ? plan.funded * 100 : 0;

  // wealth by age: today's plan, and (when short) the saving that would close the gap
  const chart = useMemo(() => {
    if (!plan || age == null) return [];
    const yrs = Math.max(1, Math.ceil(plan.yearsLeft));
    const now = trajectory(p.invested, p.monthly, p.ret, yrs);
    const need = plan.verdict === 'on-track' ? null : trajectory(p.invested, plan.needMonthly, p.ret, yrs);
    return now.map((val, i) => ({ age: `Age ${Math.round(age + i)}`, 'Your plan': Math.round(val), ...(need ? { 'To close the gap': Math.round(need[i]) } : {}) }));
  }, [plan, age, p.invested, p.monthly, p.ret]);

  return (
    <section className="cq overflow-hidden rounded-2xl border border-slate-300/60 bg-[var(--card)] shadow-[0_1px_0_rgba(27,25,19,0.04)]">
      {/* hero: the age you pick, and how funded it is */}
      <div className="hero-ink p-4 sm:p-7">
        <i className="hero-grain" aria-hidden />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#b9cbbf]">Retire at the age you choose</p>
          {v && <span className="rounded-full px-3 py-1 text-xs font-semibold text-white sm:text-sm" style={{ background: v.color, boxShadow: '0 0 0 1px rgba(255,255,255,.25) inset' }}>{v.label}</span>}
        </div>

        <div className="mt-4 flex items-center justify-between gap-4 sm:gap-8">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <button type="button" aria-label="One year earlier" onClick={() => setRetireAge(retireAge - 1)} className="grid h-11 w-11 place-items-center rounded-full bg-white/12 transition active:scale-95 hover:bg-white/20"><Minus size={18} /></button>
              <p className="display tabular text-[64px] leading-none sm:text-[88px]" aria-live="polite">{retireAge}</p>
              <button type="button" aria-label="One year later" onClick={() => setRetireAge(retireAge + 1)} className="grid h-11 w-11 place-items-center rounded-full bg-white/12 transition active:scale-95 hover:bg-white/20"><Plus size={18} /></button>
            </div>
            <p className="mt-1 text-sm text-[#b9cbbf]">{plan && age != null ? <>in <b className="text-[#f6f1e4]">{plan.yearsLeft.toFixed(1)} years</b>, around {new Date().getFullYear() + Math.round(plan.yearsLeft)}</> : 'years old'}</p>
          </div>
          <HeroRing pct={Math.min(100, pct)} size={112} stroke={11} className="sm:scale-[1.2] sm:origin-right">
            <div><p className="tabular text-2xl font-semibold leading-none">{plan ? `${Math.round(pct)}%` : '–'}</p><p className="mt-1 text-[10px] uppercase tracking-wider text-[#b9cbbf]">funded</p></div>
          </HeroRing>
        </div>

        <input type="range" aria-label="Retire at age" min={30} max={75} step={1} value={retireAge} onChange={e => setRetireAge(+e.target.value)} className="mt-5 w-full accent-[#e3a21a]" />
        <div className="mt-2 flex flex-wrap gap-2">
          {QUICK_AGES.map(a => (
            <button key={a} type="button" onClick={() => setRetireAge(a)} aria-pressed={retireAge === a}
              className={`min-h-9 rounded-full px-4 text-sm font-semibold transition active:scale-95 ${retireAge === a ? 'bg-[#e3a21a] text-[#10281f]' : 'bg-white/12 text-[#f6f1e4] hover:bg-white/20'}`}>{a}</button>
          ))}
        </div>
        {plan && v && <p className="mt-4 text-[15px] leading-relaxed text-[#e5ece7]">{v.text}</p>}
      </div>

      <div className="space-y-5 p-4 sm:p-6">
        <label className="block max-w-xs text-sm"><span className="font-medium text-slate-700">Date of birth</span>
          <input type="date" value={birth} max={new Date().toISOString().slice(0, 10)} onChange={e => { setBirth(e.target.value); localStorage.setItem(LS, e.target.value); }}
            className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-[var(--card)] px-3 py-2 text-sm" />
          <span className="mt-1 block text-xs text-slate-500">Stays on this device only.{age != null && ` You are ${age.toFixed(1)} years old.`}</span></label>

        {age == null && <p className="text-sm text-slate-500">Enter your date of birth to see your plan.</p>}
        {age != null && !plan && <p className="text-sm text-slate-500">Pick an age above your current age ({age.toFixed(1)}).</p>}

        {plan && v && (<>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat label="You will have" value={money0(plan.projected)} sub={`at ${retireAge}, today's dollars`} />
            <Stat label="You need" value={money0(plan.target)} sub={`${money0(p.annualSpend)}/yr ÷ ${p.swr.toFixed(2)}%`} />
            <Stat label={plan.gap > 0 ? 'Shortfall' : 'Surplus'} value={money0(Math.abs(plan.projected - plan.target))} tone={plan.gap > 0 ? 'text-[#b4503a]' : 'text-[#1f5c44]'} sub={plan.gap > 0 ? 'to close' : 'to spare'} />
            <Stat label="Monthly income in retirement" value={money0(plan.affordableSpend)} sub={plan.spendCutPct > 0 ? `${plan.spendCutPct.toFixed(0)}% below today's lifestyle` : 'covers today\'s lifestyle'} />
          </div>

          <div>
            <div className="mb-2 flex items-baseline justify-between"><h3 className="text-sm font-semibold text-slate-900">Your money by age</h3>
              <span className="text-xs text-slate-500">Today's dollars</span></div>
            <div className="h-60 sm:h-72">
              <ResponsiveContainer>
                <AreaChart data={chart} margin={{ left: 0, right: 8, top: 8 }}>
                  <defs><linearGradient id="rt" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={v.color} stopOpacity={0.4} /><stop offset="100%" stopColor={v.color} stopOpacity={0.03} /></linearGradient></defs>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="age" {...axis} interval="preserveStartEnd" minTickGap={24} /><YAxis {...axis} tickFormatter={k} width={60} />
                  <Tooltip content={<ChartTooltip />} />
                  <ReferenceLine y={plan.target} stroke="#e3a21a" strokeDasharray="5 4" label={{ value: 'You need', fill: '#a86d08', fontSize: 11, position: 'insideTopLeft' }} />
                  {plan.verdict !== 'on-track' && <Area type="monotone" dataKey="To close the gap" stroke="#a89b6e" strokeWidth={2} strokeDasharray="5 4" fill="none" dot={false} />}
                  <Area type="monotone" dataKey="Your plan" stroke={v.color} strokeWidth={2.75} fill="url(#rt)" dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-1 text-xs text-slate-500">{plan.verdict !== 'on-track' ? 'The dashed line is the path if you saved enough to close the gap.' : `${(pct).toFixed(0)}% funded: you reach the line before age ${retireAge}.`}</p>
          </div>

          {plan.verdict !== 'on-track'
            ? <div>
              <h3 className="mb-3 text-sm font-semibold text-slate-900">What it takes. Any one of these closes the gap</h3>
              <ul className="grid gap-3 md:grid-cols-2">
                <Lever icon={PiggyBank} title="Save more" big={`${money(plan.needMonthly, 0)} / month`} text={`${money(plan.extraMonthly, 0)} more than today${Number.isFinite(plan.extraShareOfIncome) ? `, ${(plan.extraShareOfIncome * 100).toFixed(0)}% of your income` : ''}.`} />
                <Lever icon={CalendarClock} title="Retire later" big={plan.laterAge == null ? 'Not within 80 years' : `Age ${plan.laterAge.toFixed(1)}`} text={plan.laterAge == null ? 'At this pace the target is out of reach.' : `${(plan.laterAge - retireAge).toFixed(1)} years after your target.`} />
                <Lever icon={Scissors} title="Live leaner" big={`${money(plan.affordableSpend, 0)} / month`} text={plan.spendCutPct > 0 ? `What your plan can fund, ${plan.spendCutPct.toFixed(0)}% below your lifestyle today.` : 'What your plan can fund.'} />
                <Lever icon={TrendingUp} title="Earn more on your money" big={plan.needReturn == null ? 'Out of reach' : `${plan.needReturn.toFixed(2)}% a year`} text={plan.needReturn == null ? 'No realistic return gets you there.' : `After inflation; you assume ${p.ret.toFixed(2)}%.${plan.needReturn > 8 ? ' Above what markets reliably give.' : ''}`} />
              </ul>
            </div>
            : <p className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-800">You could even retire sooner. Slide the age down to find your earliest date.</p>}
        </>)}
      </div>
    </section>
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
