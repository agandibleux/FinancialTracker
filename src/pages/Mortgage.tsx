import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarCheck, ChevronDown, Pencil, Percent, PiggyBank, Trophy, Wallet } from 'lucide-react';
import { money } from '../lib/calc';
import { FREQ, MORTGAGE_DEFAULTS, analyse, effectiveReturn, insurancePerPayment, piPayment, regularPayment, type Analysis, loadMortgage, termLeft, breakEven, prepayVsInvest, renewalStress, suggestSplit, type Freq, type MortgageInputs } from '../lib/mortgage';
import { addMonths, baseline, fmtDuration } from '../lib/freedom';
import { ACCOUNT_META, isInvested } from '../lib/types';
import { useKv } from '../lib/kvStore';
import ExportMenu from '../components/ExportMenu';
import MortgageJourney from '../components/MortgageJourney';
import MortgageRemaining from '../components/MortgageRemaining';
import MortgageSimulator from '../components/MortgageSimulator';
import { investReturns } from '../lib/investReturns';
import { applyRemoteOverrides, loadOverrides } from '../lib/overrides';
import { fetchKv } from '../lib/remote';
import { applyRemoteSales, loadSales } from '../lib/sales';
import MortgageTrack from '../components/MortgageTrack';
import { decidedPayment, effectiveInputs, isoDay, payFromToday, repairPayment, track } from '../lib/mortgageTrack';
import { Activity, Scale, SlidersHorizontal } from 'lucide-react';
import { emergencyStatus } from '../lib/emergency';
import { useAccountHistory, useAccounts, useDeposits, useHoldingHistory, useMonths, useSettings } from '../api';
import { Card, ChartTooltip, EmptyState, GRID, HeroRing, PageHeader, Tabs, btnCls, inputCls } from '../components/ui';
import { Btn, Dropdown, NumberField, Segmented, TextField } from '../components/controls';

const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
/** The plan as it was when you opened the page, so every change you make shows its effect. */
interface Snap { years: number; interest: number; payment: number; yearly: number[] }
const snapOf = (a: Analysis): Snap => ({ years: a.base.years, interest: a.base.interest, payment: a.basePayment, yearly: [...a.base.yearly] });
const changed = (b: Snap, c: Snap) => Math.abs(b.years - c.years) > 1 / 24 || Math.abs(b.interest - c.interest) > 1 || Math.abs(b.payment - c.payment) > 0.005;

function useChangeImpact(a: Analysis | null) {
  const [before, setBefore] = useState<Snap | null>(null);
  useEffect(() => { if (a && !before) setBefore(snapOf(a)); }, [a, before]);
  const now = a ? snapOf(a) : null;
  const diff = before && now && changed(before, now) ? { before, now, dYears: now.years - before.years, dInterest: now.interest - before.interest, dPayment: now.payment - before.payment } : null;
  return { before: diff ? before : null, diff, reset: () => a && setBefore(snapOf(a)) };
}

const signed = (n: number, f: (x: number) => string) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${f(Math.abs(n))}`;

/** What your edits did: shown only once something differs from when you opened the page. */
function ImpactCard({ diff, reset }: { diff: NonNullable<ReturnType<typeof useChangeImpact>['diff']>; reset: () => void }) {
  const good = diff.dYears < 0 || diff.dInterest < 0;
  const rows: [string, string, string, boolean][] = [
    ['Mortgage-free in', yrs(diff.before.years), yrs(diff.now.years), diff.dYears <= 0],
    ['Interest still to pay', money(diff.before.interest, 0), money(diff.now.interest, 0), diff.dInterest <= 0],
    ['Your payment', money(diff.before.payment, 2), money(diff.now.payment, 2), true],
  ];
  return (
    <section className={`rounded-xl border p-4 sm:p-5 ${good ? 'border-emerald-500/50 bg-emerald-50 text-slate-900' : 'border-amber-500/50 bg-amber-50 text-slate-900'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-semibold">{diff.dYears < -1 / 24 ? `${yrs(-diff.dYears)} sooner` : diff.dYears > 1 / 24 ? `${yrs(diff.dYears)} later` : 'Same end date'}, {diff.dInterest <= 0 ? `${money(-diff.dInterest, 0)} less interest` : `${money(diff.dInterest, 0)} more interest`} <span className="font-normal opacity-80">since you opened this page</span></p>
        <Btn variant="secondary" size="sm" onClick={reset}>Start comparing from now</Btn>
      </div>
      <dl className="mt-3 grid gap-2 sm:grid-cols-3">
        {rows.map(([l, b, n, ok]) => (
          <div key={l} className="rounded-lg bg-slate-100/70 px-3 py-2"><dt className="text-xs text-slate-500">{l}</dt><dd className="tabular text-sm"><span className="opacity-60 line-through">{b}</span> → <b>{n}</b></dd></div>
        ))}
      </dl>
    </section>
  );
}

const k = (v: number) => `$${(v / 1000).toFixed(0)}k`;
const isoDayNow = new Date().toISOString().slice(0, 10);
const yrs = (y: number) => fmtDuration(Math.round(y * 12)) || '0 mo';
const fmtDate = (d: Date) => d.toLocaleString('en-CA', { month: 'long', year: 'numeric' });

/** Number box that keeps what you type (so "2." and "0.0" work) and saves as soon as the text is a number. */
function NumField({ label, value, onChange, step = 1, suffix, hint }: { label: string; value: number; onChange: (n: number) => void; step?: number; suffix?: string; hint?: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="block text-sm"><span className="font-medium text-slate-700">{label}</span>
      <span className="relative mt-1 block">
        <TextField inputMode="decimal" step={step} placeholder="0" className="[&_input]:pr-9" value={text ?? (value || '')}
          onFocus={() => setText(value ? String(value) : '')} onBlur={() => setText(null)}
          onChange={e => { const t = e.target.value.replace(',', '.'); if (/^\d*\.?\d*$/.test(t)) { setText(t); onChange(parseFloat(t) || 0); } }} />
        {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">{suffix}</span>}
      </span>
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

function Sel({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: (readonly [string, string])[] }) {
  return (
    <label className="block text-sm"><span className="font-medium text-slate-700">{label}</span>
      <Dropdown className="mt-1" value={value} onChange={e => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Dropdown></label>
  );
}

function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[] }) {
  return (
    <Segmented label="Choose one" value={value} onChange={onChange} items={options} />
  );
}

/**
 * A length of time you can give in months (the default, since the mortgage is already running), in years,
 * or, for the term, as the renewal date. Stored as years either way.
 */
function TimeLeft({ label, years, onYears, hint, date, onDate }: { label: string; years: number; onYears: (y: number) => void; hint?: string; date?: string; onDate?: (d: string) => void }) {
  const [unit, setUnit] = useState<'months' | 'years' | 'date'>(() => (onDate && date ? 'date' : 'months'));
  const modes: (readonly ['months' | 'years' | 'date', string])[] = onDate ? [['months', 'Months'], ['years', 'Years'], ['date', 'Date']] : [['months', 'Months'], ['years', 'Years']];
  const pick = (u: 'months' | 'years' | 'date') => { if (u !== 'date' && date && onDate) onDate(''); setUnit(u); };
  const months = Math.round(years * 12);
  return (
    <div className="block text-sm">
      <div className="flex flex-col gap-1.5 min-[460px]:flex-row min-[460px]:items-center min-[460px]:justify-between"><span className="font-medium text-slate-700">{label}</span><Seg value={unit} onChange={pick} options={modes} /></div>
      <div className="mt-1">
        {unit === 'date'
          ? <input className={`${inputCls} h-11`} type="date" value={date ?? ''} onChange={e => onDate?.(e.target.value)} />
          : <NumField key={unit} label="" value={unit === 'months' ? months : +years.toFixed(2)} onChange={n => onYears(unit === 'months' ? n / 12 : n)} step={unit === 'months' ? 1 : 0.5} suffix={unit === 'months' ? 'mo' : 'yrs'} />}
      </div>
      <span className="mt-1 block text-xs text-slate-500">{years > 0 ? `= ${yrs(years)}. ` : ''}{hint}</span>
    </div>
  );
}

function Fold({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-2xl border border-slate-300/60 bg-slate-50/50">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left">
        <span className="min-w-0"><span className="block text-sm font-semibold text-slate-900">{title}</span>{hint && <span className="block truncate text-xs text-slate-500">{hint}</span>}</span>
        <ChevronDown size={18} className={`shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} /></button>
      {open && <div className="border-t border-slate-200/70 p-4">{children}</div>}
    </div>
  );
}

/** For a higher payment that was applied to the whole history: put the old one back and start the new one on its real date. */
function RepairPayment({ raw, suggested, set }: { raw: MortgageInputs; suggested: number; set: (patch: Partial<MortgageInputs>) => void }) {
  const today = isoDay(new Date());
  const [before, setBefore] = useState(suggested), [from, setFrom] = useState(today), [done, setDone] = useState('');
  const patch = repairPayment(raw, before, from);
  const owed = patch ? track({ ...raw, ...patch }).balance : null;
  return (
    <Fold title="Past payments wrong? Recalculate" hint="If a newer payment was applied to your whole history">
      {done ? <p className="text-sm font-semibold text-emerald-700">{done}</p> : (<>
      <p className="text-sm text-slate-600">{money(raw.payment, 2)} is counted for every payment since {raw.balanceDate}. If you only started paying it later, say what you paid before and from when.</p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <NumField label="What I paid before" value={before} onChange={setBefore} step={10} suffix="$" hint="Starts at the required payment. Change it to what you really paid." />
        <label className="block text-sm"><span className="font-medium text-slate-700">{money(raw.payment, 2)} started on</span>
          <input className={`${inputCls} mt-1 h-11`} type="date" value={from} min={raw.balanceDate} max={today} onChange={e => setFrom(e.target.value)} /></label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Btn variant="primary" disabled={!patch} onClick={() => { if (patch) { set(patch); setDone(`History recalculated: ${money(before, 2)} until ${from}, then ${money(raw.payment, 2)}.`); } }}>Recalculate history</Btn>
        {owed != null && <span className="text-xs text-slate-500">You would owe {money(owed, 0)} today.</span>}
      </div>
      </>)}
    </Fold>
  );
}

/** The point where prepaying stops beating investing, drawn as a scale and a curve. */
function BreakEvenCard({ m, a, retEff, mode, setMode }: { m: MortgageInputs; a: NonNullable<ReturnType<typeof analyse>>; retEff: number; mode: 'monthly' | 'lump'; setMode: (v: 'monthly' | 'lump') => void }) {
  const lumpWanted = m.lumpPerYear > 0 ? m.lumpPerYear : m.budget * 12;
  const amount = mode === 'monthly' ? m.budget : lumpWanted;
  const be = useMemo(() => (amount > 0 ? breakEven(m, mode, amount, a.cap) : null), [m, mode, amount, a.cap]);
  if (!be) return null;
  const here = be.at(retEff), prepayWins = here.diff >= 0;
  const MAX = 12, pos = (v: number) => `${Math.min(100, Math.max(0, (v / MAX) * 100))}%`;
  const data = be.curve.filter(c => c.ret <= MAX).map(c => ({ ret: c.ret, name: `${c.ret.toFixed(1)}%`, pos: Math.max(0, c.diff), neg: Math.min(0, c.diff) }));
  const marks = [
    { v: m.ratePct, label: 'Mortgage rate', color: '#1f5c44', up: true },
    ...(be.breakeven != null ? [{ v: be.breakeven, label: 'Break-even', color: '#10281f', up: false }] : []),
    { v: retEff, label: 'Your investing return', color: '#e3a21a', up: true },
  ];
  return (
    <section className="hero-ink cq overflow-hidden rounded-2xl p-4 sm:p-7">
      <i className="hero-grain" aria-hidden />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#b9cbbf]">Break-even point</p>
          <p className="display tabular mt-2 text-[44px] leading-none sm:text-[64px]">{be.breakeven != null ? `${be.breakeven.toFixed(2)}%` : '—'}</p>
          <p className="mt-2 max-w-md text-[15px] leading-snug text-[#cfe6d8]">
            {be.breakeven != null
              ? <>Prepaying beats investing <b className="text-[#f6f1e4]">as long as your investments earn less than this</b> after tax and inflation. Above it, investing wins.</>
              : 'Prepaying wins at every realistic return, or investing wins at every one. Adjust your numbers to see a crossover.'}
          </p>
        </div>
        <Segmented label="What to compare" value={mode} onChange={setMode} items={[['monthly', 'Monthly extra'], ['lump', 'Yearly lump sum']]} />
      </div>

      {/* scale: green = prepay wins, amber = invest wins */}
      <div className="mt-8 px-1">
        <div className="relative h-3 rounded-full" style={{ background: be.breakeven != null ? `linear-gradient(90deg,#3f9a72 0%,#3f9a72 ${(be.breakeven / MAX) * 100}%,#e3a21a ${(be.breakeven / MAX) * 100}%,#e3a21a 100%)` : '#3f9a72' }}>
          {marks.map(mk => (
            <div key={mk.label} className="absolute top-1/2" style={{ left: pos(mk.v), transform: 'translate(-50%,-50%)' }}>
              <i className="block h-5 w-5 rounded-full border-[3px] border-[#10281f] shadow-lg" style={{ background: mk.color === '#10281f' ? '#f6f1e4' : mk.color }} />
            </div>
          ))}
        </div>
        <div className="relative mt-1 h-14 text-[11px] leading-tight text-[#cfe6d8]">
          {[...marks].sort((x, y) => x.v - y.v).map((mk, i) => (
            <div key={mk.label} className="absolute text-center" style={{ left: pos(mk.v), transform: 'translateX(-50%)', top: i % 2 ? 26 : 2, width: '6.5rem' }}>
              <b className="tabular text-[#f6f1e4]">{mk.v.toFixed(2)}%</b><br />{mk.label}
            </div>
          ))}
        </div>
        <div className="flex justify-between text-xs text-[#8aa497]"><span>0% · prepay wins</span><span>{MAX}% · invest wins</span></div>
      </div>

      <div className={`mt-5 rounded-xl px-4 py-3 text-sm ${prepayWins ? 'bg-emerald-400/15 text-[#d9f2e4]' : 'bg-amber-300/15 text-[#fbe7b5]'}`}>
        <b>{prepayWins ? 'At your return, prepaying wins' : 'At your return, investing wins'}</b> by {money(Math.abs(here.diff), 0)} by the time your original mortgage would have ended
        ({mode === 'monthly' ? `${money(amount, 0)} a month` : `${money(be.amount, 0)} a year`}; mortgage-free {yrs(be.years - be.freeYears)} sooner).
        {!prepayWins && ' That needs the market to actually deliver it.'}
      </div>

      <div className="mt-5 rounded-xl bg-white/[.06] p-3">
        <p className="mb-2 text-xs font-semibold text-[#b9cbbf]">Who wins at each investing return</p>
        <div className="h-48 sm:h-56">
          <ResponsiveContainer>
            <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
              <defs>
                <linearGradient id="bePos" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3f9a72" stopOpacity={0.7} /><stop offset="100%" stopColor="#3f9a72" stopOpacity={0.05} /></linearGradient>
                <linearGradient id="beNeg" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stopColor="#e3a21a" stopOpacity={0.7} /><stop offset="100%" stopColor="#e3a21a" stopOpacity={0.05} /></linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(255,255,255,.08)" vertical={false} />
              <XAxis dataKey="ret" type="number" domain={[0, MAX]} ticks={[0, 2, 4, 6, 8, 10, 12]} tickFormatter={v => `${v}%`} stroke="#8aa497" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={v => `${v < 0 ? '−' : ''}$${Math.abs(v / 1000).toFixed(0)}k`} stroke="#8aa497" fontSize={11} tickLine={false} axisLine={false} width={52} />
              <Tooltip content={(t: any) => <ChartTooltip active={t.active} payload={t.payload} label={`Investing return ${Number(t.label).toFixed(1)}%`} fmt={(v: number) => money(Math.abs(v), 0)} />} />
              <ReferenceLine y={0} stroke="#f6f1e4" strokeOpacity={0.5} />
              {be.breakeven != null && <ReferenceLine x={be.breakeven} stroke="#f6f1e4" strokeDasharray="4 3" />}
              <ReferenceLine x={Math.min(MAX, retEff)} stroke="#e3a21a" />
              <Area type="monotone" dataKey="pos" name="Prepaying ahead by" stroke="#3f9a72" fill="url(#bePos)" strokeWidth={2} />
              <Area type="monotone" dataKey="neg" name="Investing ahead by" stroke="#e3a21a" fill="url(#beNeg)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}

export default function Mortgage() {
  const [saved, setSaved] = useKv<Partial<MortgageInputs>>('mortgage', loadMortgage());
  const raw: MortgageInputs = { ...MORTGAGE_DEFAULTS, ...saved };
  // everything below works from today's rolled-forward numbers; only the form edits what you typed
  const t = track(raw);
  const m = effectiveInputs(raw);
  const accounts = useAccounts().data ?? [];
  const months = useMonths().data ?? [];
  const settings = useSettings().data;
  const history = useAccountHistory().data ?? [], snaps = useHoldingHistory().data ?? [], deposits = useDeposits().data ?? [];
  // the typed corrections and sales behind the ETF tab's yearly returns
  const kv = useQuery({ queryKey: ['synced-kv'], queryFn: fetchKv }).data;
  const fixes = useMemo(() => (kv ? { overrides: applyRemoteOverrides(kv), sales: applyRemoteSales(kv) } : { overrides: loadOverrides(), sales: loadSales() }), [kv]);
  const ret = useMemo(() => investReturns(accounts, history, snaps, deposits, fixes.overrides, fixes.sales), [accounts, history, snaps, deposits, fixes]);
  // every change is saved on this device and synced to your other devices
  const set = (patch: Partial<MortgageInputs>) => setSaved({ ...raw, ...patch });
  const a = useMemo(() => analyse(m), [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const retEff = effectiveReturn(m);
  // what-ifs start from the payment you have decided on, even before its start date
  const decided = decidedPayment(raw);
  const wm = decided ? { ...m, payment: decided.amount } : m;
  const wa = useMemo(() => (decided ? analyse(wm) : a), [a, saved]); // eslint-disable-line react-hooks/exhaustive-deps
  // invest vs prepay is judged on your own investing results when there are some
  const [basisPick, setBasis] = useState<'avg' | 'ytd' | 'assumed'>('avg');
  const bases = [
    ...(ret.avg !== null ? [{ id: 'avg' as const, label: 'Your average', value: ret.avg, note: `the average of your ${ret.yearCount} yearly return${ret.yearCount === 1 ? '' : 's'} on the ETF tab, all accounts, before tax and inflation` }] : []),
    ...(ret.ytd !== null ? [{ id: 'ytd' as const, label: `${ret.ytdYear} so far`, value: ret.ytd, note: `your real result in ${ret.ytdYear} so far, before tax and inflation; one year is noisy` }] : []),
    { id: 'assumed' as const, label: 'Assumption', value: retEff, note: 'the return from your settings, after tax' },
  ];
  const basis = bases.find(b => b.id === basisPick) ?? bases[0];
  const pvi = useMemo(() => (wa && wm.budget > 0 ? prepayVsInvest(wm, wm.budget, basis.value) : null), [wa, saved, basis.value]); // eslint-disable-line react-hooks/exhaustive-deps
  const stress = useMemo(() => (wa ? renewalStress(wm) : []), [wa, saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const best = a?.best ?? null;
  const impact = useChangeImpact(a);
  const [editing, setEditing] = useState<boolean | null>(null);
  const [beMode, setBeMode] = useState<'monthly' | 'lump'>('monthly');
  // four areas: what is real (overview, history), what is suggested (plan), and what-ifs (simulate, invest vs prepay, renewal)
  const [area, setArea] = useState<'now' | 'track' | 'future' | 'whatif'>('now');
  const [what, setWhat] = useState<'simulate' | 'invest' | 'renewal'>('simulate');
  const tab: 'now' | 'track' | 'future' | 'simulate' | 'invest' | 'renewal' = area === 'whatif' ? what : area;
  const isWhatIf = area === 'whatif';
  const open = editing ?? !a; // open for a first-time visitor, folded once you have numbers

  const chart = useMemo(() => {
    if (!a) return [];
    const n = Math.max(a.base.yearly.length, a.original.yearly.length, best?.res.yearly.length ?? 0);
    const now = new Date().getFullYear();
    return Array.from({ length: n }, (_, i) => ({ name: i === 0 ? 'Now' : `${now + i}`, ...(a.ahead ? { 'Original plan': Math.round(a.original.yearly[i] ?? 0) } : {}), 'Current plan': Math.round(a.base.yearly[i] ?? 0), ...(best ? { 'Best strategy': Math.round(best.res.yearly[i] ?? 0) } : {}) }));
  }, [a, best]);
  const chartWithBefore = useMemo(() => chart.map((row, i) => (impact.before ? { ...row, 'Before your changes': Math.round(impact.before.yearly[i] ?? 0) } : row)), [chart, impact.before]);

  // while tracking, "your payment" means from today on; the amount on the start date is its own box
  const rolling = t.active && raw.balanceDate < isoDay(new Date());
  const payNow = !rolling ? raw.payment : raw.paymentChanges.find(p => p.date === isoDay(new Date()))?.amount ?? (m.payment > 0 ? +m.payment.toFixed(2) : 0);
  const form = (
    <Card title="Your mortgage" subtitle="Four numbers from your lender's statement are enough to start." right={a && <Btn variant="ghost" size="sm" onClick={() => setEditing(false)}>Done</Btn>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumField label={t.active ? `Balance on ${raw.balanceDate}` : 'Balance owing today'} value={raw.balance} onChange={v => set({ balance: v })} step={1000} suffix="$" />
        <NumField label={t.active ? `Interest rate on ${raw.balanceDate}` : 'Interest rate'} value={raw.ratePct} onChange={v => set({ ratePct: v, renewalPct: raw.renewalPct === raw.ratePct ? v : raw.renewalPct })} step={0.01} suffix="%" />
        <TimeLeft label="Time left to pay it off" years={raw.amortYears} onYears={y => set({ amortYears: y })} hint="Your remaining amortization." />
        <TimeLeft label="Time left in this term" years={termLeft(raw)} onYears={y => set({ termYears: y, renewalDate: '' })} date={raw.renewalDate} onDate={d => set({ renewalDate: d })} hint="Until you renew." />
        <Sel label="How often you pay" value={raw.freq} onChange={v => set({ freq: v as Freq })} options={(Object.keys(FREQ) as Freq[]).map(f => [f, FREQ[f].label])} />
        <NumField label={rolling ? 'Your payment from today' : 'Your payment'} value={payNow} onChange={v => set(payFromToday(raw, v))} step={10} suffix="$" hint={`What you pay each time, insurance included. The contract requires ${money(rolling && a ? a.requiredPayment + insurancePerPayment(raw) : regularPayment(raw.balance, raw.ratePct, raw.variable, raw.amortYears, raw.freq) + insurancePerPayment(raw), 2)} ${FREQ[raw.freq].label.toLowerCase()}; anything above goes to principal.${rolling ? ' A new amount leaves past payments as they were.' : ' Leave empty to use it.'}`} />
        {rolling && <NumField label={`Payment on ${raw.balanceDate}`} value={raw.payment} onChange={v => set({ payment: v })} step={10} suffix="$" hint="What you paid back then. Change it only to correct your history." />}
        <NumField label="Insurance inside my payment, per month" value={raw.insurancePerMonth} onChange={v => set({ insurancePerMonth: v })} step={5} suffix="$" hint="Mortgage insurance already included in your payment. It is taken out before the rest is split into interest and principal." />
        <NumField label="Extra I can add per month" value={raw.budget} onChange={v => set({ budget: v })} step={50} suffix="$" />
        <NumField label="Rate I expect at renewal" value={raw.renewalPct} onChange={v => set({ renewalPct: v })} step={0.01} suffix="%" hint="Use today's rate if unsure." />
      </div>
      {rolling && raw.payment > 0 && <div className="mt-4"><RepairPayment raw={raw} set={set} suggested={+(regularPayment(raw.balance, raw.ratePct, raw.variable, raw.amortYears, raw.freq) + insurancePerPayment(raw)).toFixed(2)} /></div>}
      <div className="mt-4 flex items-center gap-3"><span className="text-sm font-medium text-slate-700">Rate type</span>
        <Seg value={raw.variable ? 'v' : 'f'} onChange={v => set({ variable: v === 'v' })} options={[['f', 'Fixed'], ['v', 'Variable']] as const} /></div>

      <div className="mt-5"><Fold title="More options" hint="Prepayment limit, yearly lump sum, investing and other debts">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumField label="Original mortgage amount" value={raw.originalPrincipal} onChange={v => set({ originalPrincipal: v })} step={1000} suffix="$" hint="Your prepayment limit is a % of this." />
          <NumField label="Yearly prepayment limit" value={raw.privilegePct} onChange={v => set({ privilegePct: v })} step={1} suffix="%" hint="Often 10% to 20%. See your contract." />
          <Sel label="Penalty if you go over" value={raw.penalty} onChange={v => set({ penalty: v as MortgageInputs['penalty'] })} options={[['unknown', "I don't know"], ['3m', '3 months of interest'], ['ird', 'Interest rate differential (IRD)']]} />
          <NumField label="Lump sum per year" value={raw.lumpPerYear} onChange={v => set({ lumpPerYear: v })} step={500} suffix="$" hint="Bonus or tax refund. Empty = 12 × the monthly extra." />
          <NumField label="Return if I invest instead" value={raw.investReturn} onChange={v => set({ investReturn: v })} step={0.25} suffix="%" hint="Yearly, after inflation." />
          <NumField label="Tax-free room left (TFSA, RRSP, FHSA)" value={raw.registeredRoom} onChange={v => set({ registeredRoom: v })} step={1000} suffix="$" />
          <NumField label="Marginal tax rate" value={raw.taxRate} onChange={v => set({ taxRate: v })} step={1} suffix="%" />
          <Sel label="Comfort with market risk" value={raw.risk} onChange={v => set({ risk: v as MortgageInputs['risk'] })} options={[['low', 'Low: I prefer certainty'], ['medium', 'Medium'], ['high', 'High: I accept swings']]} />
        </div>
        <p className="mt-5 text-sm font-medium text-slate-700">Other debts (car, line of credit, cards)</p>
        <div className="mt-2 space-y-2">
          {[0, 1, 2].map(i => {
            const d = raw.debts[i] ?? { name: '', balance: 0, rate: 0 };
            const upd = (patch: Partial<typeof d>) => { const next = [0, 1, 2].map(j => (j === i ? { ...d, ...patch } : raw.debts[j] ?? { name: '', balance: 0, rate: 0 })); set({ debts: next.filter(x => x.name || x.balance) }); };
            return (
              <div key={i} className="grid grid-cols-[1fr_6.5rem_4.5rem] gap-2">
                <TextField placeholder="Name" value={d.name} onChange={e => upd({ name: e.target.value })} />
                <NumberField inputMode="decimal" placeholder="Balance $" value={d.balance || ''} onChange={e => upd({ balance: +e.target.value })} />
                <NumberField inputMode="decimal" step={0.1} placeholder="Rate %" value={d.rate || ''} onChange={e => upd({ rate: +e.target.value })} />
              </div>
            );
          })}
        </div>
      </Fold></div>
    </Card>
  );

  if (!a) return (
    <div className="space-y-4 sm:space-y-6"><PageHeader title="Mortgage" actions={<ExportMenu />} />
      {form}<EmptyState title="Enter your balance" text="Add what you owe, the rate and the time left. Your payoff date and best strategy appear here." /></div>
  );

  const cash = emergencyStatus(months, accounts, settings?.emergency_months || 3);
  const worse = m.debts.filter(d => d.balance > 0 && d.rate > m.ratePct);
  const checks: { tone: 'ok' | 'warn' | 'info'; title: string; text: string }[] = [];
  if (cash.state === 'under') checks.push({ tone: 'warn', title: 'Emergency fund first', text: `Your savings cover ${cash.monthsCovered.toFixed(1)} months of costs and your target is ${cash.targetMonths}. Money put into the mortgage is hard to get back out.` });
  else if (cash.state !== 'unset') checks.push({ tone: 'ok', title: 'Emergency fund is covered', text: `${cash.monthsCovered.toFixed(1)} months of costs in savings.` });
  if (worse.length) checks.push({ tone: 'warn', title: 'Pay higher-rate debt first', text: `${worse.map(d => `${d.name || 'A debt'} at ${d.rate.toFixed(2)}%`).join(', ')} cost${worse.length === 1 ? 's' : ''} more than your ${m.ratePct.toFixed(2)}% mortgage. Put the extra there before the mortgage.` });
  else if (m.debts.some(d => d.balance > 0)) checks.push({ tone: 'ok', title: 'Your mortgage is your cheapest debt', text: 'Your other debts have a lower rate.' });
  if (m.registeredRoom > 0) checks.push({ tone: 'info', title: 'Tax-free room available', text: `${money(m.registeredRoom, 0)} of room: investing inside it keeps all the growth. After tax your investing return is ${retEff.toFixed(2)}% vs ${m.ratePct.toFixed(2)}% saved on the mortgage.` });
  if (best && best.prepayPerYear > 0) checks.push({ tone: 'info', title: 'Stay under your limit', text: `The best plan prepays ${money(best.prepayPerYear, 0)} a year; your limit is ${money(a.cap, 0)}. Going over means ${m.penalty === '3m' ? 'a penalty of about 3 months of interest on the excess' : m.penalty === 'ird' ? 'an interest rate differential penalty, which can be large' : 'a penalty (check whether it is 3 months of interest or IRD)'}.` });
  if (termLeft(m) <= 1) checks.push({ tone: 'info', title: 'Renewal is close', text: 'At renewal you can usually prepay any amount with no penalty and compare lenders. Plan your lump sum for that date.' });
  // how much of your average monthly savings could go where
  const bl = baseline(months, accounts);
  const split = suggestSplit({ avgSaved: bl.saved, cashShortfall: Math.max(0, -cash.diff), ratePct: m.ratePct, returnAfterTax: retEff, risk: m.risk, higherDebt: worse.length > 0 });
  const ratios = (settings?.ratios ?? []).filter(r => isInvested(r.account) && r.pct > 0);
  const ratioSum = ratios.reduce((t, r) => t + r.pct, 0);
  const bar = [['Emergency fund', split.emergency, '#2b7a8c'], ['Higher-rate debt', split.debt, '#b4503a'], ['Mortgage', split.mortgage, '#1f5c44'], ['Investing', split.invest, '#e3a21a']] as const;
  const suggested = Math.round(split.mortgage / 10) * 10;
  const warns = checks.filter(c => c.tone === 'warn'), rest = checks.filter(c => c.tone !== 'warn');

  const done = addMonths(new Date(), Math.round(a.base.years * 12));
  const bestDone = best ? addMonths(new Date(), Math.round(best.years * 12)) : null;
  const interestPaidSoFar = t.active ? t.interestPaid : 0, interestTotal = interestPaidSoFar + a.base.interest;
  const atTodayMonths = Math.round(a.atToday.years * 12), planMonths = Math.round(a.base.years * 12);
  const ins = insurancePerPayment(m), payTotal = a.basePayment + ins, reqTotal = a.requiredPayment + ins;
  const paidPct = m.originalPrincipal > m.balance ? ((m.originalPrincipal - m.balance) / m.originalPrincipal) * 100 : null;

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Mortgage" actions={<ExportMenu />} />

      {open ? form : (
        <button type="button" onClick={() => setEditing(true)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-slate-300/60 bg-[var(--card)] px-4 py-3 text-left">
          <span className="min-w-0 text-sm"><b className="tabular text-slate-900">{money(m.balance, 0)}</b> at <b className="tabular text-slate-900">{m.ratePct.toFixed(2)}%</b> {m.variable ? 'variable' : 'fixed'}
            <span className="block truncate text-xs text-slate-500">{yrs(m.amortYears)} left · term ends in {yrs(Math.min(termLeft(m), m.amortYears))} · {FREQ[m.freq].label.toLowerCase()} payment {money(payTotal, 0)} (required {money(reqTotal, 0)}){ins > 0 ? `, ${money(ins, 0)} is insurance` : ''}</span></span>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-indigo-700"><Pencil size={14} />Edit</span>
        </button>
      )}

      {/* the answer, first */}
      <section className="hero-ink cq overflow-hidden rounded-2xl p-4 sm:p-7">
        <i className="hero-grain" aria-hidden />
        <p className="text-sm font-medium text-[#b9cbbf]">Current plan: mortgage-free in</p>
        <div className="mt-3 flex items-center justify-between gap-4 sm:gap-8">
          <div className="min-w-0">
            <p className="display tabular text-[44px] leading-none sm:text-[68px]">{yrs(a.base.years)}</p>
            <p className="mt-2 text-base text-[#b9cbbf]">around <b className="text-[#f6f1e4]">{fmtDate(done)}</b> at your current plan</p>
            {impact.diff && Math.abs(impact.diff.dYears) > 1 / 24 && <p className={`mt-2 inline-block rounded-full px-3 py-1 text-sm font-semibold ${impact.diff.dYears < 0 ? 'bg-emerald-400/25 text-emerald-50' : 'bg-rose-400/30 text-rose-50'}`}>{impact.diff.dYears < 0 ? '▼' : '▲'} {yrs(Math.abs(impact.diff.dYears))} {impact.diff.dYears < 0 ? 'sooner' : 'later'} than before your changes</p>}
          </div>
          {paidPct != null && (
            <HeroRing pct={paidPct} size={104} stroke={10} className="sm:scale-[1.2] sm:origin-right"><div><p className="tabular text-xl font-semibold leading-none">{Math.round(paidPct)}%</p><p className="mt-1 text-xs text-[#b9cbbf]">paid off</p></div></HeroRing>
          )}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2.5 sm:mt-6 sm:gap-3 xl:grid-cols-4">
          {([['Your payment', money(payTotal, 0), Wallet, `${FREQ[m.freq].label.toLowerCase()} · required ${money(reqTotal, 0)}`], ['Interest still to pay', money(a.base.interest, 0), Percent, `${((a.base.interest / m.balance) * 100).toFixed(0)}% of what you owe`], ['Total interest, all', money(interestTotal, 0), Percent, interestPaidSoFar > 0 ? `${money(interestPaidSoFar, 0)} paid + ${money(a.base.interest, 0)} to come` : 'all of it still to come'], ['Suggested plan saves', best ? money(best.interestSaved, 0) : '—', Trophy, best ? `${yrs(best.yearsSaved)} sooner` : 'add extra money']] as const).map(([l, v, I, sub]) => (
            <div key={l} className="flex items-center gap-3 rounded-xl bg-white/10 px-3 py-2.5 sm:px-3.5 sm:py-3">
              <I size={18} className="hidden shrink-0 text-[#e3a21a] sm:block" />
              <div className="min-w-0"><p className="text-xs text-[#b9cbbf]">{l}</p><p className="tabular truncate text-base font-semibold sm:text-lg">{v}</p><p className="line-clamp-2 text-xs text-[#b9cbbf]">{sub}</p></div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-[#b9cbbf]">At today's rate and payment: <b className="text-[#f6f1e4]">{atTodayMonths} months</b> ({a.atToday.periods} payments), the figure your bank shows.{Math.abs(planMonths - atTodayMonths) >= 1 && <> Your plan says {planMonths} because it also counts the {m.renewalPct.toFixed(2)}% you expect at renewal{m.rateChanges.some(c => c.date > isoDayNow) ? ' and your planned rate changes' : ''}.</>}</p>
        {(a.extraNow > 0.5 || ins > 0) && <p className="mt-3 text-xs leading-relaxed text-[#b9cbbf]">{a.extraNow > 0.5 && <>Of your payment, {money(a.extraNow, 0)} is above the required amount and goes straight to principal. </>}{ins > 0 && <>{money(ins, 0)} of it is mortgage insurance, not interest or principal.</>}</p>}
      </section>

      {impact.diff && <ImpactCard diff={impact.diff} reset={impact.reset} />}

      {warns.map((c, i) => (
        <p key={i} className="flex gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900"><b className="shrink-0">!</b><span><b>{c.title}.</b> {c.text}</span></p>
      ))}

      <div className="space-y-3">
        <Tabs tabs={[{ id: 'now' as const, label: 'Overview', icon: Activity }, { id: 'track' as const, label: 'History', icon: CalendarCheck }, { id: 'future' as const, label: 'Plan', icon: PiggyBank }, { id: 'whatif' as const, label: 'What-if', icon: SlidersHorizontal }]} value={area} onChange={setArea} fill />
        <p className={`flex flex-wrap items-baseline gap-x-2 rounded-lg px-3 py-2 text-xs sm:text-sm ${isWhatIf ? 'bg-amber-50 text-slate-800' : area === 'future' ? 'bg-sky-50 text-slate-800' : 'bg-emerald-50 text-slate-800'}`}>
          <b>{isWhatIf ? 'What-if' : area === 'future' ? 'Suggested' : 'Real'}</b>
          <span>{{ now: 'Your mortgage as entered: the original schedule, what you pay today, and where it leads.', track: 'What you actually paid, payment by payment. Log rate changes and extra payments here.', future: 'Ideas based on your numbers. Nothing changes until you choose to use one.', whatif: 'Try things out. Nothing here changes your saved plan.' }[area]}</span>
        </p>
        {isWhatIf && <Segmented label="What to try" value={what} onChange={setWhat} items={[['simulate', 'Extra payments and rates'], ['invest', 'Invest vs prepay'], ['renewal', 'Renewal rates']]} />}
      </div>

      {tab === 'simulate' && <MortgageSimulator m={wm} a={wa ?? a} retEff={retEff} ret={ret} cash={{ state: cash.state, monthsCovered: cash.monthsCovered, targetMonths: cash.targetMonths }} worseDebts={worse.map(d => `${d.name || 'A debt'} at ${d.rate.toFixed(2)}%`)} />}

      {tab === 'track' && <MortgageTrack raw={raw} set={set} t={t} eff={m} a={a} before={impact.before?.yearly ?? null} />}

      {tab === 'now' && (<>
        <MortgageJourney a={a} best={best} m={m} />

        <MortgageRemaining a={a} />

        <Card title="Balance over time" subtitle="Original schedule, current plan and suggested plan">
          <div className="h-72">
            <ResponsiveContainer>
              <LineChart data={chartWithBefore} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="name" {...axis} interval="preserveStartEnd" minTickGap={24} /><YAxis {...axis} tickFormatter={k} width={56} />
                <Tooltip content={<ChartTooltip />} /><Legend />
                {impact.before && <Line type="monotone" dataKey="Before your changes" stroke="#9e9683" strokeWidth={2} strokeDasharray="2 4" dot={false} />}
                {a?.ahead && <Line type="monotone" dataKey="Original plan" stroke="#9e9683" strokeWidth={2} dot={false} />}
                <Line type="monotone" dataKey="Current plan" stroke="#3f9a72" strokeWidth={3} dot={false} />
                {best && <Line type="monotone" dataKey="Best strategy" stroke="#e3a21a" strokeWidth={2} strokeDasharray="5 4" dot={false} />}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </>)}

      {tab === 'future' && (<>

        <Card title="Your savings, split smartly" subtitle={bl.months >= 3 ? `You save about ${money(bl.saved, 0)} a month (average of your last ${bl.months} months)` : 'Needs 3 finished months of data'}>
          {split.saved > 0 ? (<>
            <div className="flex h-3 overflow-hidden rounded-full bg-slate-200/70">{bar.filter(([, v]) => v > 0).map(([l, v, c]) => <i key={l} title={l} style={{ width: `${(v / split.saved) * 100}%`, background: c }} />)}</div>
            <ul className="mt-3 space-y-2 text-sm">
              {bar.filter(([, v]) => v > 0).map(([l, v, c]) => (
                <li key={l} className="flex items-center justify-between gap-3"><span className="flex items-center gap-2 text-slate-700"><i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c }} />{l}</span><b className="tabular text-slate-900">{money(v, 0)}<span className="font-normal text-slate-400"> /mo</span></b></li>
              ))}
            </ul>
            <p className="mt-3 rounded-xl bg-slate-100/70 p-3 text-sm text-slate-700">
              {split.emergency > 0 && <>Emergency fund first: you are {money(Math.max(0, -cash.diff), 0)} short of your {cash.targetMonths}-month target, so about {split.monthsToFill} months of this. </>}
              {split.debt > 0 && <>Your other debt costs more than the mortgage, so it gets paid first. </>}
              {split.lean === 'mortgage' ? <>The mortgage is the better home for the rest: it saves {m.ratePct.toFixed(2)}% for sure, vs about {retEff.toFixed(2)}% after tax from investing.</>
                : split.lean === 'invest' ? <>Investing looks better for the rest: about {retEff.toFixed(2)}% after tax vs {m.ratePct.toFixed(2)}% saved on the mortgage, so most goes to investing.</>
                : <>Rates are close ({m.ratePct.toFixed(2)}% saved vs about {retEff.toFixed(2)}% after tax), so it is split between both.</>}
            </p>
            {ratioSum > 0 && split.invest > 0 && (<>
              <p className="mt-4 text-xs font-semibold text-slate-500">Your investing share, by account (your allocation ratios)</p>
              <ul className="mt-2 space-y-1.5 text-sm">{ratios.map(r => (
                <li key={r.account} className="flex items-center justify-between gap-3"><span className="text-slate-700">{ACCOUNT_META[r.account].label}<span className="text-xs text-slate-400"> {((r.pct / ratioSum) * 100).toFixed(0)}%</span></span><b className="tabular text-slate-900">{money((split.invest * r.pct) / ratioSum, 0)}</b></li>))}</ul>
            </>)}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Btn variant="primary" disabled={suggested <= 0 || suggested === m.budget} onClick={() => set({ budget: suggested })}>{suggested === m.budget ? 'Already using this' : `Use ${money(suggested, 0)} a month for the mortgage`}</Btn>
              <span className="text-xs text-slate-500">You plan {money(m.budget, 0)} a month now.</span>
            </div>
          </>) : <p className="text-sm text-slate-600">Log a few finished months of income and spending and we will suggest how much of your savings can go to the mortgage.</p>}
        </Card>

        {best ? (
          <Card title="Best idea for you" subtitle={`Within your ${money(m.budget, 0)}/month and your yearly prepayment limit of ${money(a.cap, 0)}`}>
            <div className="rounded-2xl bg-[#10281f] p-4 text-[#f6f1e4] sm:p-5">
              <p className="display text-2xl sm:text-3xl">{best.name}</p>
              <p className="mt-1 text-sm text-[#cfe6d8]">{best.how}</p>
              <div className="mt-4 grid grid-cols-3 gap-3">
                <div><p className="text-xs text-[#a9bdb1]">Interest saved</p><p className="display tabular text-xl sm:text-2xl">{money(best.interestSaved, 0)}</p></div>
                <div><p className="text-xs text-[#a9bdb1]">Time saved</p><p className="display tabular text-xl sm:text-2xl">{yrs(best.yearsSaved)}</p></div>
                <div><p className="text-xs text-[#a9bdb1]">Free by</p><p className="display tabular text-xl sm:text-2xl">{bestDone && bestDone.toLocaleString('en-CA', { month: 'short', year: 'numeric' })}</p></div>
              </div>
            </div>
          </Card>
        ) : <Card title="No idea fits yet"><p className="text-sm text-slate-600">Raise the extra amount you can add per month, or check that your prepayment limit is not zero.</p></Card>}

        <Card title="All the options" subtitle="Ranked by interest saved">
          <ul className="space-y-3">
            {[...a.list].sort((x, y) => y.interestSaved - x.interestSaved).map(s => (
              <li key={s.id} className={`rounded-xl border p-3 ${best?.id === s.id ? 'border-emerald-400 bg-emerald-50/50' : 'border-slate-300/60'}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2"><b className="text-slate-900">{s.name}</b><span className="tabular font-semibold text-emerald-700">saves {money(s.interestSaved, 0)}</span></div>
                <p className="mt-0.5 text-sm text-slate-500">{yrs(s.yearsSaved)} sooner · {money(s.extraPerYear / 12, 0)} more a month</p>
                {(!s.withinBudget || !s.withinPrivilege) && <p className="mt-1 text-xs font-semibold text-amber-700">{!s.withinBudget ? 'Above your monthly extra. ' : ''}{!s.withinPrivilege ? `Above your yearly prepayment limit (${money(a.cap, 0)}): your lender may charge a penalty.` : ''}</p>}
              </li>
            ))}
          </ul>
        </Card>

        {rest.length > 0 && <Fold title="More things to check" hint={`${rest.length} notes based on your numbers`}>
          <ul className="space-y-2 text-sm">{rest.map((c, i) => (
            <li key={i} className={`flex gap-3 rounded-xl p-3 ${c.tone === 'ok' ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-100/70 text-slate-700'}`}><b className="shrink-0">{c.tone === 'ok' ? '✓' : 'i'}</b><span><b>{c.title}.</b> {c.text}</span></li>))}</ul>
        </Fold>}
      </>)}

      {tab === 'renewal' && (
        <Card title="If rates are different at renewal" subtitle={`Your term ends in ${yrs(Math.min(termLeft(m), m.amortYears))}. You assumed ${m.renewalPct.toFixed(2)}%.`}>
          <div className="-mx-2 overflow-x-auto px-2">
            <table className="w-full text-[13px] sm:text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Renewal rate</th><th className="text-right">New payment</th><th className="text-right">Free in</th><th className="text-right">Extra interest</th></tr></thead>
              <tbody>
                {stress.map((s, i) => (
                  <tr key={i} className={`border-t border-slate-200 ${i === 1 ? 'bg-slate-100/60 font-semibold' : ''}`}>
                    <td className="py-2.5">{s.rate.toFixed(2)}%{i === 1 && <span className="block text-[11px] font-normal text-slate-500">your assumption</span>}</td>
                    <td className="tabular text-right">{money(s.payment, 0)}</td><td className="tabular text-right">{yrs(s.years)}</td>
                    <td className={`tabular text-right ${s.extraInterest > 1 ? 'text-rose-700' : s.extraInterest < -1 ? 'text-emerald-700' : ''}`}>{Math.abs(s.extraInterest) < 1 ? '—' : `${s.extraInterest > 0 ? '+' : '−'}${money(Math.abs(s.extraInterest), 0)}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-slate-500">Payments stay the same at renewal unless the new rate needs more. Estimates only: check prepayment rules and penalties with your lender.</p>
        </Card>
      )}

      {tab === 'invest' && (
        <Card title="Investing return to compare with" subtitle={`Using ${basis.value.toFixed(2)}%: ${basis.note}.${ret.avg === null && ret.ytd === null ? ' No investing results recorded yet.' : ''}`}>
          <Segmented label="Investing return to compare with" value={basis.id} onChange={setBasis} items={bases.map(b => [b.id, `${b.label} ${b.value.toFixed(1)}%`] as const)} />
        </Card>
      )}

      {tab === 'invest' && wa && <BreakEvenCard m={wm} a={wa} retEff={basis.value} mode={beMode} setMode={setBeMode} />}

      {tab === 'invest' && (pvi ? (
        <Card title="Prepay the mortgage, or invest the money?" subtitle={`Same ${money(m.budget, 0)} a month either way, compared when your original schedule would have ended.`}>
          <p className={`mb-4 rounded-xl p-3 text-sm font-semibold ${pvi.winner === 'prepay' ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
            {pvi.winner === 'prepay' ? 'Paying the mortgage down' : 'Investing'} comes out ahead by {money(Math.abs(pvi.prepay - pvi.invest), 0)} at {basis.value.toFixed(2)}% a year.
            {pvi.winner === 'invest' && ' That assumes the market delivers it, which is never guaranteed.'}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {([['prepay', 'Put it on the mortgage', pvi.prepay, `Debt-free ${yrs(pvi.freeMonths / 12)} sooner, then invest the whole payment`], ['invest', `Invest it at ${basis.value.toFixed(2)}%`, pvi.invest, 'Keep the normal payment and invest the extra']] as const).map(([id, label, v, text]) => (
              <div key={id} className={`rounded-xl border p-4 ${pvi.winner === id ? 'border-emerald-400 bg-emerald-50/50' : 'border-slate-300/60'}`}>
                <p className="text-sm font-medium text-slate-600">{label}{pvi.winner === id && <b className="ml-2 text-emerald-700">wins</b>}</p>
                <p className="display tabular mt-1 text-3xl text-slate-900">{money(v, 0)}</p><p className="text-sm text-slate-500">{text}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Paying down a {m.ratePct.toFixed(2)}% mortgage is a guaranteed return of about the same, with no risk.
            {pvi.breakeven != null && <> Investing only comes out ahead if you can reliably earn more than <b>{pvi.breakeven.toFixed(2)}%</b> a year after tax and inflation.</>}
            {' '}{m.risk === 'low' ? 'You prefer certainty, which favours prepaying.' : m.risk === 'high' ? 'You accept market swings, so investing can make sense, though not every year.' : 'Many people split it between the two.'}
          </p>
        </Card>
      ) : <EmptyState title="Add a monthly extra" text="Enter how much extra you can add per month to compare prepaying with investing." action={<Btn variant="primary" onClick={() => setEditing(true)}>Edit my mortgage</Btn>} />)}
    </div>
  );
}
