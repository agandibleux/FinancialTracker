import { useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Cake, CalendarClock, Check, ChevronDown, Flag, Hourglass, Landmark, Minus, PiggyBank, Plus, Sailboat, Scissors, SlidersHorizontal, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import { useAccounts, useMonths } from '../api';
import { money } from '../lib/calc';
import { addMonths, ageOn, baseline, coastNumber, fiNumber, fmtDuration, monthsToTarget, retirementPlan, trajectory, type Realism } from '../lib/freedom';
import { useKv } from '../lib/kvStore';
import ExportMenu from '../components/ExportMenu';
import { Card, ChartTooltip, EmptyState, GRID, HeroRing, PageHeader, Tabs } from '../components/ui';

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

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Month, day and year as three clear fields (a native date picker is clumsy on phones and looks different on every device). */
function BirthField({ value, onChange, age }: { value: string; onChange: (v: string) => void; age: number | null }) {
  const split = (v: string) => { const [y = '', m = '', d = ''] = v.split('-'); return { y, m: m ? String(Number(m)) : '', d: d ? String(Number(d)) : '' }; };
  const [f, setF] = useState(() => split(value));
  useEffect(() => { if (value && value !== joined(f)) setF(split(value)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [value]);
  const joined = (x: { y: string; m: string; d: string }) => {
    const y = Number(x.y), m = Number(x.m), d = Number(x.d);
    if (x.y.length !== 4 || !m || !d || y < 1900) return '';
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d || dt > new Date()) return '';
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  const set = (patch: Partial<typeof f>) => {
    const next = { ...f, ...patch };
    setF(next);
    const v = joined(next);
    if (v) onChange(v); else if (!next.y && !next.m && !next.d) onChange('');
  };
  const incomplete = !joined(f) && (f.y || f.m || f.d);
  const box = 'min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#1f5c44] focus:ring-4 focus:ring-[#1f5c44]/15';
  return (
    <div className="rounded-2xl border border-slate-300/60 bg-slate-50/60 p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#10281f] text-[#e3a21a]"><Cake size={19} /></span>
        <div className="min-w-0 flex-1"><p className="text-[15px] font-semibold text-slate-900">Date of birth</p>
          <p className="text-xs text-slate-500">Used to count the years to your retirement. Saved with your data.</p></div>
        {age != null && <span className="shrink-0 rounded-full bg-[#10281f] px-3 py-1.5 text-sm font-semibold text-[#f6f1e4]"><span className="tabular">{age.toFixed(1)}</span> yrs</span>}
      </div>
      <div className="mt-4 grid grid-cols-[minmax(0,1.6fr)_minmax(0,.8fr)_minmax(0,1fr)] gap-2.5 sm:max-w-lg">
        <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">Month</span>
          <select value={f.m} onChange={e => set({ m: e.target.value })} className={`${box} appearance-none bg-[length:16px] bg-[right_.75rem_center] bg-no-repeat pr-8`}
            style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}>
            <option value="">Month</option>{MONTH_NAMES.map((n, i) => <option key={n} value={String(i + 1)}>{n}</option>)}</select></label>
        <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">Day</span>
          <input inputMode="numeric" autoComplete="bday-day" maxLength={2} placeholder="DD" value={f.d} onChange={e => set({ d: e.target.value.replace(/\D/g, '') })} className={`${box} tabular text-center`} /></label>
        <label className="block"><span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">Year</span>
          <input inputMode="numeric" autoComplete="bday-year" maxLength={4} placeholder="YYYY" value={f.y} onChange={e => set({ y: e.target.value.replace(/\D/g, '') })} className={`${box} tabular text-center`} /></label>
      </div>
      {incomplete && <p className="mt-2 text-xs text-amber-700">Enter a full, valid date in the past to save it.</p>}
    </div>
  );
}

function RetireCard(p: { invested: number; monthly: number; income: number; annualSpend: number; ret: number; swr: number; birth: string; retireAge: number; onChange: (patch: { birth?: string; retireAge?: number }) => void }) {
  const { birth, retireAge } = p;
  const setBirth = (birth: string) => p.onChange({ birth });
  const setRetireAge = (n: number) => p.onChange({ retireAge: Math.max(30, Math.min(75, n)) });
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
        <BirthField value={birth} onChange={setBirth} age={age} />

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

type Tab = 'clock' | 'plan';
interface FreedomCfg { tab: Tab; ret: number; swr: number; spendAdj: number; extra: number; retireIn: number; birth: string; retireAge: number }
/** defaults; a birth date and age saved by the older version on this device carry over */
const legacyCfg = (): FreedomCfg => ({
  tab: 'clock', ret: 5, swr: 4, spendAdj: 0, extra: 0, retireIn: 25,
  birth: localStorage.getItem('planner-birthdate') ?? '', retireAge: Number(localStorage.getItem('planner-retire-age')) || 55,
});

export default function Freedom() {
  const months = useMonths().data ?? [];
  const accounts = useAccounts().data ?? [];
  const b = useMemo(() => baseline(months, accounts), [months, accounts]);
  // every choice on this page is saved, and synced to your other devices
  const [saved, setCfg] = useKv<Partial<FreedomCfg>>('freedom-settings', legacyCfg());
  const cfg: FreedomCfg = { ...legacyCfg(), ...saved };
  const { tab, ret, swr, spendAdj, extra, retireIn } = cfg;
  const patch = (p: Partial<FreedomCfg>) => setCfg({ ...cfg, ...p });
  const setTab = (t: Tab) => patch({ tab: t });
  const setRet = (n: number) => patch({ ret: n });
  const setSwr = (n: number) => patch({ swr: n });
  const setSpendAdj = (n: number) => patch({ spendAdj: n });
  const setExtra = (n: number) => patch({ extra: n });
  const setRetireIn = (n: number) => patch({ retireIn: n });
  const [openDials, setOpenDials] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches);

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
  const fmtDate = (d: Date) => d.toLocaleString('en-CA', { month: 'short', year: 'numeric' });

  // 25 / 50 / 75 / 100% of the freedom number: when each is reached
  const milestones = [0.25, 0.5, 0.75, 1].map(f => {
    const reached = b.invested >= target * f;
    const mm = reached ? 0 : monthsToTarget(b.invested, monthly, ret, target * f);
    return { f, reached, when: reached ? null : mm == null ? null : addMonths(new Date(), mm), amount: target * f };
  });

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
  const maxM = Math.max(1, ...scen.map(s => s.m ?? 0));

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Freedom clock" subtitle="Two views of the same question: when can your money pay for your life, and does your chosen retirement age work?"
        actions={<ExportMenu />} />

      <Tabs tabs={[{ id: 'clock' as Tab, label: 'Freedom clock', icon: Hourglass }, { id: 'plan' as Tab, label: 'My retirement plan', icon: Flag }]} value={tab} onChange={setTab} />

      {/* assumptions shared by both views */}
      <section className="cq rounded-2xl border border-slate-300/60 bg-[var(--card)]">
        <button type="button" onClick={() => setOpenDials(o => !o)} aria-expanded={openDials} className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-left sm:px-6">
          <span className="flex min-w-0 items-center gap-2.5"><SlidersHorizontal size={17} className="shrink-0 text-slate-500" />
            <span className="min-w-0"><span className="block text-[15px] font-semibold text-slate-900">Assumptions</span>
              <span className="block truncate text-xs text-slate-500">{ret.toFixed(2)}% return · {swr.toFixed(2)}% withdrawal · lifestyle {spendAdj > 0 ? '+' : ''}{spendAdj}% · {money(monthly, 0)}/month saved</span></span></span>
          <ChevronDown size={18} className={`shrink-0 text-slate-400 transition ${openDials ? 'rotate-180' : ''}`} />
        </button>
        {openDials && (
          <div className="border-t border-slate-200/70 px-4 pb-5 pt-4 sm:px-6">
            <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
              <Slider label="Real return per year" value={ret} min={0} max={10} step={0.25} onChange={setRet} fmt={n => `${n.toFixed(2)}%`} />
              <Slider label="Safe withdrawal rate" value={swr} min={2.5} max={5} step={0.25} onChange={setSwr} fmt={n => `${n.toFixed(2)}%`} />
              <Slider label="Lifestyle in freedom" value={spendAdj} min={-40} max={60} step={5} onChange={setSpendAdj} fmt={n => `${n > 0 ? '+' : ''}${n}%`} />
              <Slider label="Extra saved per month" value={extra} min={0} max={3000} step={50} onChange={setExtra} fmt={n => money(n, 0)} />
              {tab === 'clock' && <Slider label="Coast: stop saving in" value={retireIn} min={5} max={40} step={1} onChange={setRetireIn} fmt={n => `${n} years`} />}
            </div>
            <p className="mt-4 text-xs leading-relaxed text-slate-500">Based on your last 6 months: saving {money(b.saved)}/month, spending {money(b.spend)}/month. Home equity and cash are not counted as invested. All figures are in today's dollars.</p>
          </div>
        )}
      </section>

      {tab === 'plan' && <RetireCard invested={b.invested} monthly={monthly} income={b.income} annualSpend={annualSpend} ret={ret} swr={swr} birth={cfg.birth} retireAge={cfg.retireAge} onChange={patch} />}

      {tab === 'clock' && (<>
        {/* hero: the day money can pay for your life */}
        <section className="hero-ink cq overflow-hidden rounded-2xl p-4 sm:p-7">
          <i className="hero-grain" aria-hidden />
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#b9cbbf]">Your freedom day</p>
          <div className="mt-3 flex items-center justify-between gap-4 sm:gap-8">
            <div className="min-w-0">
              <p className="display tabular text-[48px] leading-none sm:text-[72px]">{fmtDuration(m)}</p>
              <p className="mt-2 text-base text-[#b9cbbf]">{date ? <>from now, around <b className="text-[#f6f1e4]">{date.toLocaleString('en-CA', { month: 'long', year: 'numeric' })}</b></> : 'Raise your savings or return to get there.'}</p>
            </div>
            <HeroRing pct={progress * 100} size={112} stroke={11} className="sm:scale-[1.2] sm:origin-right">
              <div><p className="tabular text-2xl font-semibold leading-none">{Math.round(progress * 100)}%</p><p className="mt-1 text-[10px] uppercase tracking-wider text-[#b9cbbf]">of the way</p></div>
            </HeroRing>
          </div>
          <div className="mt-6 grid grid-cols-1 gap-3 min-[480px]:grid-cols-3">
            {[['Invested today', money(b.invested, 0), Wallet], ['Freedom number', money(target, 0), Landmark], ['Saving per month', money(monthly, 0), PiggyBank]].map(([l, v, Icon]) => {
              const I = Icon as LucideIcon;
              return (
                <div key={l as string} className="flex items-center gap-3 rounded-xl bg-white/10 px-3.5 py-3">
                  <I size={18} className="shrink-0 text-[#e3a21a]" />
                  <div className="min-w-0"><p className="text-[11px] uppercase tracking-wider text-[#b9cbbf]">{l as string}</p><p className="tabular truncate text-lg font-semibold">{v as string}</p></div>
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-xs leading-relaxed text-[#b9cbbf]">Freedom number = a year of your spending ({money(annualSpend, 0)}) ÷ {swr.toFixed(2)}%. Reach it and withdrawing {swr.toFixed(2)}% a year covers your lifestyle.</p>
        </section>

        {/* milestones + chart */}
        <div className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Card title="Road to freedom" subtitle="Invested money if you keep this up">
            <div className="h-64 sm:h-72">
              <ResponsiveContainer>
                <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
                  <defs><linearGradient id="fz" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1f5c44" stopOpacity={0.35} /><stop offset="100%" stopColor="#1f5c44" stopOpacity={0.02} /></linearGradient></defs>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="name" {...axis} interval="preserveStartEnd" minTickGap={28} /><YAxis {...axis} tickFormatter={k} width={64} />
                  <Tooltip content={<ChartTooltip />} />
                  <ReferenceLine y={target} stroke="#e3a21a" strokeDasharray="5 4" label={{ value: 'Freedom number', fill: '#a86d08', fontSize: 11, position: 'insideTopLeft' }} />
                  <Area type="monotone" dataKey="Invested" stroke="#1f5c44" strokeWidth={2.5} fill="url(#fz)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card title="Milestones" subtitle="Share of your freedom number">
            <ol className="relative space-y-4">
              {milestones.map((x, i) => (
                <li key={x.f} className="relative flex gap-3">
                  {i < milestones.length - 1 && <span className="absolute left-[13px] top-7 h-[calc(100%-4px)] w-px bg-slate-200" aria-hidden />}
                  <span className={`z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full text-white ${x.reached ? 'bg-[#1f5c44]' : 'bg-slate-300'}`}>{x.reached ? <Check size={15} /> : <span className="text-[10px] font-bold">{x.f * 100}</span>}</span>
                  <div className="min-w-0 flex-1"><div className="flex items-baseline justify-between gap-2"><p className="text-sm font-semibold text-slate-900">{x.f === 1 ? 'Freedom' : `${x.f * 100}%`}</p><p className="tabular text-sm text-slate-600">{money(x.amount, 0)}</p></div>
                    <p className={`text-xs ${x.reached ? 'font-semibold text-emerald-700' : 'text-slate-500'}`}>{x.reached ? 'Reached' : x.when ? fmtDate(x.when) : 'Out of reach at this pace'}</p></div>
                </li>
              ))}
            </ol>
            <div className="mt-5 flex gap-3 rounded-xl bg-amber-50/80 p-3 text-sm text-amber-900"><Sailboat size={18} className="mt-0.5 shrink-0" />
              <p><b>Coast number {money(coast, 0)}.</b> {b.invested >= coast ? `You could stop saving today and still reach freedom in ${retireIn} years.` : `Have this invested and you can stop saving and still arrive in ${retireIn} years.`}</p></div>
          </Card>
        </div>

        {/* what moves the date */}
        <Card title="What moves the date" subtitle="Same assumptions, different choices. Shorter bar is better.">
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {scen.map((sc, i) => {
              const diff = baseM != null && sc.m != null ? baseM - sc.m : null;
              return (
                <li key={sc.label} className={`rounded-2xl border p-4 ${i === 0 ? 'border-slate-300/60 bg-slate-50/60' : diff && diff > 0 ? 'border-emerald-300/70 bg-emerald-50/40' : 'border-slate-300/60'}`}>
                  <p className="text-sm font-medium text-slate-600">{sc.label}</p>
                  <p className="display tabular mt-1 text-2xl text-slate-900">{fmtDuration(sc.m)}</p>
                  <div className="mt-2 h-1.5 rounded-full bg-slate-200/70"><div className="h-full rounded-full" style={{ width: `${((sc.m ?? maxM) / maxM) * 100}%`, background: i === 0 ? '#a89b6e' : '#1f5c44' }} /></div>
                  <p className="mt-2 min-h-5 text-sm font-semibold text-emerald-700">{diff != null && diff > 0 ? `${fmtDuration(diff)} sooner` : ''}</p>
                </li>
              );
            })}
          </ul>
        </Card>
      </>)}
    </div>
  );
}
