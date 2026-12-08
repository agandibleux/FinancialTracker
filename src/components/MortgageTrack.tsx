import { useEffect, useState } from 'react';
import { Bar, ComposedChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Pencil, Plus, RefreshCw, X } from 'lucide-react';
import { money } from '../lib/calc';
import { FREQ, insurancePerPayment, type Analysis, type MortgageInputs } from '../lib/mortgage';
import { isoDay, parseDay, type Track } from '../lib/mortgageTrack';
import { fmtDuration } from '../lib/freedom';
import { Card, ChartTooltip, GRID, HeroRing, btnCls, btnGhost, inputCls } from './ui';
import { Btn, IconBtn } from './controls';

const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
const INT = '#e3a21a', PRIN = '#1f5c44', EXTRA = '#2b7a8c';
const yrs = (y: number) => fmtDuration(Math.round(y * 12)) || '0 mo';
const nice = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric' });
const num = (s: string) => parseFloat(s.replace(',', '.')) || 0;

/** Two-colour bar: how much of an amount is interest and how much is principal. */
function Split({ interest, principal, extra = 0, big = false }: { interest: number; principal: number; extra?: number; big?: boolean }) {
  const tot = Math.max(1e-9, interest + Math.max(0, principal) + extra);
  return (
    <div className={`flex overflow-hidden rounded-full bg-slate-200/70 ${big ? 'h-4' : 'h-2.5'}`} role="img" aria-label={`${money(interest, 0)} interest, ${money(principal, 0)} principal`}>
      <i style={{ width: `${(interest / tot) * 100}%`, background: INT }} />
      <i style={{ width: `${(Math.max(0, principal) / tot) * 100}%`, background: PRIN }} />
      {extra > 0 && <i style={{ width: `${(extra / tot) * 100}%`, background: EXTRA }} />}
    </div>
  );
}
const Legend3 = ({ extra = false }: { extra?: boolean }) => (
  <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
    <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: INT }} />Interest (cost of borrowing)</span>
    <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: PRIN }} />Principal (you own more)</span>
    {extra && <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: EXTRA }} />Extra payments</span>}
  </p>
);

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-sm"><span className="font-medium text-slate-700">{label}</span><span className="mt-1 block">{children}</span></label>;
}

/** Number box that keeps what you type ("5." stays "5.") and saves as soon as it is a number. */
function NumCell({ value, onChange, label, placeholder = '0' }: { value: number; onChange: (n: number) => void; label: string; placeholder?: string }) {
  const [text, setText] = useState<string | null>(null);
  return <input className={`${inputCls} fit-input`} type="text" inputMode="decimal" aria-label={label} placeholder={placeholder} value={text ?? (value || '')}
    onFocus={() => setText(value ? String(value) : '')} onBlur={() => setText(null)}
    onChange={e => { const t = e.target.value.replace(',', '.'); if (/^\d*\.?\d*$/.test(t)) { setText(t); onChange(parseFloat(t) || 0); } }} />;
}

/** Rows you can change afterwards: pick another date, fix the amount, or remove the row. */
function EditList<T extends { date: string }>({ items, onChange, field, label, suffix, empty }: { items: T[]; onChange: (n: T[]) => void; field: keyof T & string; label: string; suffix: string; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  const put = (i: number, patch: Partial<T>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <ul className="space-y-2">
      {items.map((it, i) => (
        <li key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,5.5rem)_auto] items-center gap-1.5 sm:grid-cols-[minmax(0,1fr)_6.5rem_auto] sm:gap-2">
          <input className={`${inputCls} fit-input`} type="date" value={it.date} aria-label={`${label} date`} onChange={e => put(i, { date: e.target.value } as Partial<T>)} />
          <span className="flex items-center gap-1"><NumCell value={it[field] as unknown as number} label={`${label} ${suffix}`} onChange={n => put(i, { [field]: n } as unknown as Partial<T>)} /><span className="w-3 text-xs text-slate-400">{suffix}</span></span>
          <IconBtn aria-label={`Remove ${label}`} onClick={() => onChange(items.filter((_, j) => j !== i))}><X size={16} /></IconBtn>
        </li>
      ))}
    </ul>
  );
}
const byDate = <T extends { date: string }>(xs: T[]) => [...xs].sort((a, b) => a.date.localeCompare(b.date));

/** Rebuild the tracking from the day the mortgage began, so the first months are in the history too. */
function Backfill({ raw, set, active }: { raw: MortgageInputs; set: (p: Partial<MortgageInputs>) => void; active: boolean }) {
  const today = isoDay(new Date());
  const [orig, setOrig] = useState(raw.originalPrincipal || 0), [start, setStart] = useState(''), [first, setFirst] = useState('');
  const [rate, setRate] = useState(raw.ratePct || 0), [amort, setAmort] = useState(raw.amortYears || 25), [pay, setPay] = useState(raw.payment || 0);
  const missing = [
    orig > 0 ? '' : 'original mortgage amount', rate > 0 ? '' : 'starting rate', start ? (start <= today ? '' : 'a start date that is not in the future') : 'mortgage start date',
    first ? (first > start ? '' : 'a first payment date after the start date') : 'date of the first payment', amort > 0 ? '' : 'years to pay off',
  ].filter(Boolean);
  const ok = missing.length === 0;
  // picking the start date suggests the first payment one month later, which you can change
  const pickStart = (v: string) => { setStart(v); const d = v && new Date(`${v}T00:00:00`); if (d && !Number.isNaN(d.getTime()) && (!first || first <= v)) setFirst(isoDay(new Date(d.getFullYear(), d.getMonth() + 1, d.getDate()))); };
  const apply = () => {
    // keep what you knew before as a statement checkpoint, so today's balance still matches
    const keep = raw.balance > 0 && !(raw.balanceDate && raw.balanceDate <= start) ? [{ date: raw.balanceDate || today, balance: raw.balance }] : [];
    set({
      balance: orig, originalPrincipal: orig, balanceDate: start, nextPayment: first, ratePct: rate, amortYears: amort, payment: pay,
      checkpoints: byDate([...keep, ...raw.checkpoints.filter(c => c.date > start)]),
      rateChanges: raw.rateChanges.filter(c => c.date > start), prepayments: raw.prepayments.filter(c => c.date > start), paymentChanges: raw.paymentChanges.filter(c => c.date > start),
    });
  };
  return (
    <div className="rounded-xl bg-slate-100/70 p-4">
      <h3 className="text-sm font-semibold text-slate-900">Add the first months of my mortgage</h3>
      <p className="text-xs text-slate-500">Enter the numbers as they were the day it started. We rebuild every payment since then{raw.balance > 0 ? ', and keep the balance you entered as a statement check so today still matches' : ''}.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Original mortgage amount ($)"><NumCell value={orig} onChange={setOrig} label="Original amount" /></Field>
        <Field label="Interest rate at the start (%)"><NumCell value={rate} onChange={setRate} label="Starting rate" /></Field>
        <Field label="Mortgage start date"><input className={`${inputCls} fit-input`} type="date" value={start} max={today} onChange={e => pickStart(e.target.value)} /></Field>
        <Field label="Date of the first payment"><input className={`${inputCls} fit-input`} type="date" value={first} onChange={e => setFirst(e.target.value)} /></Field>
        <Field label="Years to pay off at the start"><NumCell value={amort} onChange={setAmort} label="Years at start" /></Field>
        <Field label="Payment amount (optional)"><NumCell value={pay} onChange={setPay} label="Payment" placeholder="calculated" /></Field>
      </div>
      <Btn variant="primary" className="mt-3" disabled={!ok} onClick={apply}>{active ? 'Rebuild from the start' : 'Start from the beginning'}</Btn>
      {!ok && <p className="mt-2 text-xs font-semibold text-amber-700">Still needed: {missing.join(', ')}.</p>}
      <p className="mt-2 text-xs text-slate-500">Then log the rate changes, extra payments and payment changes that happened since. If your term already renewed, set the renewal date in your mortgage details.</p>
    </div>
  );
}

function AddRow({ label, placeholder, onAdd, max }: { label: string; placeholder: string; onAdd: (date: string, v: number) => void; max?: string }) {
  const [d, setD] = useState(isoDay(new Date())), [v, setV] = useState('');
  return (
    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_auto]">
      <input className={`${inputCls} fit-input col-span-2 sm:col-span-1`} type="date" value={d} max={max} onChange={e => setD(e.target.value)} aria-label={`${label}: date`} />
      <input className={`${inputCls} fit-input`} inputMode="decimal" placeholder={placeholder} value={v} onChange={e => setV(e.target.value)} aria-label={`${label}: amount`} />
      <Btn variant="secondary" disabled={!v || !d} onClick={() => { onAdd(d, num(v)); setV(''); }}><Plus size={16} />Add</Btn>
    </div>
  );
}

const monthsFirst = (n = 1) => { const d = new Date(); return isoDay(new Date(d.getFullYear(), d.getMonth() + n, 1)); };

/** Current rate, every change (past and planned), a quick way to log one, and "what if" nudges. */
function RateCard({ raw, set, t }: { raw: MortgageInputs; set: (p: Partial<MortgageInputs>) => void; t: Track }) {
  const today = isoDay(new Date());
  const [rd, setRd] = useState(today), [rr, setRr] = useState('');
  const add = (date: string, ratePct: number) => set({ rateChanges: [...raw.rateChanges, { date, ratePct: +ratePct.toFixed(3) }].sort((x, y) => x.date.localeCompare(y.date)) });
  const rows = [{ date: raw.balanceDate, ratePct: raw.ratePct, start: true, i: -1 }, ...raw.rateChanges.map((c, i) => ({ ...c, start: false, i }))];
  const planned = raw.rateChanges.filter(c => c.date > today).length;
  const last = raw.rateChanges.length ? raw.rateChanges[raw.rateChanges.length - 1].ratePct : raw.ratePct;
  return (
    <Card title="Interest rate" subtitle={raw.variable ? 'Variable: log each change when your lender moves it, or try a future one.' : 'Fixed: nothing to log until renewal. You can still try a future rate below.'}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-semibold text-slate-500">Your rate today</p><p className="display tabular text-5xl text-slate-900">{t.rate.toFixed(2)}%</p>
          {planned > 0 && <p className="mt-1 text-sm font-semibold text-amber-700">{planned} planned change{planned > 1 ? 's' : ''}, ending at {last.toFixed(2)}%</p>}</div>
        <div className="w-full sm:max-w-sm sm:flex-1">
          <p className="mb-1 text-xs font-semibold text-slate-500">Rate changed or will change</p>
          <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2 sm:grid-cols-[minmax(0,1fr)_5.5rem_auto]">
            <input className={`${inputCls} fit-input`} type="date" value={rd} onChange={e => setRd(e.target.value)} aria-label="Date the rate changes" />
            <input className={`${inputCls} fit-input`} inputMode="decimal" placeholder="New %" value={rr} onChange={e => setRr(e.target.value)} aria-label="New rate" />
            <Btn variant="primary" className="col-span-2 sm:col-span-1" disabled={!rr || !rd} onClick={() => { add(rd, num(rr)); setRr(''); }}><Plus size={16} />Set rate</Btn>
          </div>
          <p className="mt-1 text-xs text-slate-500">A date in the future is treated as planned and shows as a dashed line.</p>
        </div>
      </div>

      <p className="mb-2 mt-5 text-xs font-semibold text-slate-500">What if the rate moves next month?</p>
      <div className="grid grid-cols-5 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
        {[-0.5, -0.25, 0.25, 0.5, 1].map(dl => (
          <Btn key={dl} variant="secondary" size="sm" className="!px-1 text-[13px] sm:!px-3 sm:text-sm" onClick={() => add(monthsFirst(1), t.rate + dl)}>{dl > 0 ? '+' : '−'}{String(Math.abs(dl)).replace('0.', '.')}%</Btn>
        ))}
      </div>

      <div className="mt-5 space-y-2">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,5.5rem)_auto] items-center gap-1.5 text-sm sm:grid-cols-[minmax(0,1fr)_6.5rem_auto] sm:gap-2"><span className="text-slate-600">{nice(raw.balanceDate)} <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">start</span></span>
          <span className="flex items-center gap-1"><NumCell value={raw.ratePct} label="Starting rate" onChange={n => set({ ratePct: n })} /><span className="w-3 text-xs text-slate-400">%</span></span><span className="w-8" /></div>
        <EditList items={raw.rateChanges} field="ratePct" label="rate change" suffix="%" empty="No changes logged yet." onChange={n => set({ rateChanges: n })} />
        {raw.rateChanges.some(c => c.date > today) && <p className="text-xs font-semibold text-amber-700">Dates after today are planned changes.</p>}
      </div>
      <label className="mt-3 flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" className="mt-1" checked={raw.paymentFollowsRate} onChange={e => set({ paymentFollowsRate: e.target.checked })} /><span>My payment changes when the rate changes<span className="block text-xs text-slate-500">Leave off if your payment stays fixed and only the interest share moves.</span></span></label>
    </Card>
  );
}

const yearTick = (v: number) => new Date(v).getFullYear().toString();
const DAYMS = 86400000;

/** Rate history as steps, with planned changes dashed. */
function RateChart({ raw, t }: { raw: MortgageInputs; t: Track }) {
  const now = Date.now(), d0 = parseDay(raw.balanceDate)!.getTime();
  const ch = [...raw.rateChanges].map(c => ({ t: parseDay(c.date)!.getTime(), r: c.ratePct })).filter(c => c.t > d0).sort((x, y) => x.t - y.t);
  const past = ch.filter(c => c.t <= now), fut = ch.filter(c => c.t > now);
  const pts: { t: number; past?: number; planned?: number }[] = [{ t: d0, past: raw.ratePct }, ...past.map(c => ({ t: c.t, past: c.r })), { t: now, past: t.rate, planned: t.rate }, ...fut.map(c => ({ t: c.t, planned: c.r }))];
  if (fut.length) pts.push({ t: fut[fut.length - 1].t + 120 * DAYMS, planned: fut[fut.length - 1].r });
  const vals = pts.flatMap(p => [p.past, p.planned]).filter((x): x is number => x != null);
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 0.5) * 4) / 4), hi = Math.ceil((Math.max(...vals) + 0.5) * 4) / 4;
  return (
    <Card title="Rate over time" subtitle="History, today and what you planned">
      <div className="h-56">
        <ResponsiveContainer>
          <LineChart data={pts} margin={{ left: 0, right: 12, top: 8 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={yearTick} {...axis} minTickGap={30} />
            <YAxis {...axis} domain={[lo, hi]} tickFormatter={v => `${v}%`} width={44} />
            <Tooltip content={(p: any) => <ChartTooltip active={p.active} payload={p.payload} label={p.label ? nice(isoDay(new Date(p.label))) : ''} fmt={(v: number) => `${v.toFixed(2)}%`} />} />
            <ReferenceLine x={now} stroke="#94a3b8" strokeDasharray="3 3" label={{ value: 'today', fill: '#64748b', fontSize: 11, position: 'insideTopRight' }} />
            <Line type="stepAfter" dataKey="past" name="Rate" stroke={PRIN} strokeWidth={3} dot={{ r: 3 }} connectNulls />
            <Line type="stepAfter" dataKey="planned" name="Planned" stroke={INT} strokeWidth={3} strokeDasharray="6 4" dot={{ r: 3 }} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

/** What you owed (solid) and what the current rate path says you will owe (dashed). */
function BalancePath({ raw, t, a, before }: { raw: MortgageInputs; t: Track; a: Analysis; before?: number[] | null }) {
  const now = new Date(), nowMs = now.getTime(), d0 = parseDay(raw.balanceDate)!.getTime();
  const hist = [{ t: d0, past: t.startBalance }, ...t.rows.map(r => ({ t: parseDay(r.date)!.getTime(), past: Math.round(r.balance) }))];
  const fut = a.base.yearly.map((v, i) => ({ t: nowMs + i * 365.2425 * DAYMS, ahead: Math.round(v) }));
  const orig = a.ahead ? a.original.yearly.map((v, i) => ({ t: nowMs + i * 365.2425 * DAYMS, original: Math.round(v) })) : [];
  const prior = before ? before.map((v, i) => ({ t: nowMs + i * 365.2425 * DAYMS, before: Math.round(v) })) : [];
  const data = [...hist, ...prior.slice(0, 1), { t: nowMs, past: Math.round(t.balance), ahead: Math.round(t.balance), ...(a.ahead ? { original: Math.round(t.balance) } : {}) }, ...fut.slice(1), ...orig.slice(1), ...prior.slice(1)];
  const hasPlanned = raw.rateChanges.some(c => c.date > isoDay(now));
  return (
    <Card title="Balance: past and future" subtitle={hasPlanned ? 'The dashed line includes your planned rate changes.' : 'Solid is what really happened. Dashed is where you are heading at today\'s rate.'}>
      <div className="h-64">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ left: 0, right: 12, top: 8 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={yearTick} {...axis} minTickGap={30} />
            <YAxis {...axis} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} width={52} />
            <Tooltip content={(p: any) => <ChartTooltip active={p.active} payload={p.payload} label={p.label ? nice(isoDay(new Date(p.label))) : ''} fmt={(v: number) => money(v, 0)} />} />
            <Legend />
            <ReferenceLine x={nowMs} stroke="#94a3b8" strokeDasharray="3 3" />
            {a.ahead && <Line type="monotone" dataKey="original" name="Original plan" stroke="#cbd5e1" strokeWidth={2} dot={false} connectNulls />}
            {before && <Line type="monotone" dataKey="before" name="Before your changes" stroke="#9e9683" strokeWidth={2} strokeDasharray="2 4" dot={false} connectNulls />}
            <Line type="monotone" dataKey="ahead" name="Projected" stroke={INT} strokeWidth={3} strokeDasharray="6 4" dot={false} connectNulls />
            <Line type="monotone" dataKey="past" name="History" stroke={PRIN} strokeWidth={3} dot={false} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

export default function MortgageTrack({ raw, set, t, eff, a, before }: { raw: MortgageInputs; set: (p: Partial<MortgageInputs>) => void; t: Track; eff: MortgageInputs; a: Analysis; before?: number[] | null }) {
  const today = isoDay(new Date());
  const [next, setNext] = useState(raw.nextPayment || '');
  const [all, setAll] = useState(false);
  const [edit, setEdit] = useState(false);
  useEffect(() => {
    if (!edit) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setEdit(false); };
    window.addEventListener('keydown', esc);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', esc); };
  }, [edit]);

  if (!t.active) return (
    <Card title="Track your mortgage" subtitle="Your balance goes down on its own as payments pass, and every payment is split into interest and principal.">
      <ol className="space-y-1.5 text-sm text-slate-600"><li>1. Enter your balance and rate above, as they were on a date you know (your latest statement).</li><li>2. Tell us the date of a payment. We follow your schedule from there.</li><li>3. Log rate changes and extra payments here when they happen.</li></ol>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Date of the balance you entered"><input className={`${inputCls} fit-input`} type="date" value={raw.balanceDate || today} max={today} onChange={e => set({ balanceDate: e.target.value })} /></Field>
        <Field label="Date of your next (or any) payment"><input className={`${inputCls} fit-input`} type="date" value={next} onChange={e => setNext(e.target.value)} /></Field>
      </div>
      <Btn variant="primary" className="mt-4" disabled={!next || raw.balance <= 0} onClick={() => set({ balanceDate: raw.balanceDate || today, nextPayment: next })}>Start tracking</Btn>
      {raw.balance <= 0 && <p className="mt-2 text-xs text-amber-700">Enter your balance first.</p>}
      <div className="mt-5"><Backfill raw={raw} set={set} active={false} /></div>
    </Card>
  );

  const ins = insurancePerPayment(raw);
  const paidOff = Math.max(0, t.startBalance - t.balance);
  const lifeInterest = t.interestPaid + a.base.interest;
  let cum = 0;
  const withLeft = t.rows.map(r => { cum += r.interest; return { ...r, interestLeft: Math.max(0, lifeInterest - cum) }; });
  const rows = [...withLeft].reverse(), shown = all ? rows : rows.slice(0, 8);
  const chart = a.base.yearlyInterest.map((v, i) => ({ name: `${new Date().getFullYear() + i}`, Interest: Math.round(v), Principal: Math.round(a.base.yearlyPrincipal[i] ?? 0), Total: Math.round(v + (a.base.yearlyPrincipal[i] ?? 0)) }));
  // what you actually paid, per month while the history is short, per year once it is long
  const byYear = t.rows.filter(r => r.kind === 'payment').length > 36;
  const actual = (() => {
    const g = new Map<string, { name: string; Interest: number; Principal: number; Extra: number }>();
    for (const r of t.rows) {
      const k = byYear ? r.date.slice(0, 4) : r.date.slice(0, 7);
      const name = byYear ? k : new Date(`${k}-01T00:00:00`).toLocaleDateString('en-CA', { month: 'short', year: '2-digit' });
      const x = g.get(k) ?? { name, Interest: 0, Principal: 0, Extra: 0 };
      x.Interest += r.interest; x.Principal += Math.max(0, r.principal - (r.above ?? 0)); x.Extra += r.extra + (r.above ?? 0); g.set(k, x);
    }
    return [...g.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([, v]) => ({ ...v, Interest: Math.round(v.Interest), Principal: Math.round(v.Principal), Extra: Math.round(v.Extra), Total: Math.round(v.Interest + v.Principal + v.Extra) }));
  })();
  const share = t.next ? (t.next.interest / Math.max(1e-9, t.next.payment)) * 100 : 0;
  const origin = raw.originalPrincipal > t.balance ? raw.originalPrincipal : null;

  return (<>
    <section className="hero-ink cq overflow-hidden rounded-2xl p-4 sm:p-7">
      <i className="hero-grain" aria-hidden />
      <p className="text-xs font-semibold text-[#b9cbbf]">You owe today</p>
      <div className="mt-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="display tabular text-[40px] leading-none sm:text-[60px]">{money(t.balance, 0)}</p>
          <p className="mt-2 text-sm text-[#b9cbbf]">{paidOff > 0 ? <>down <b className="text-[#f6f1e4]">{money(paidOff, 0)}</b> from {money(t.startBalance, 0)} on {nice(raw.balanceDate)}</> : <>from {money(t.startBalance, 0)} on {nice(raw.balanceDate)}</>}</p>
        </div>
        {origin && <HeroRing pct={((origin - t.balance) / origin) * 100} size={96} stroke={10}><div><p className="tabular text-lg font-semibold leading-none">{Math.round(((origin - t.balance) / origin) * 100)}%</p><p className="mt-1 text-xs text-[#b9cbbf]">owned</p></div></HeroRing>}
      </div>
      <div className="mt-5 grid gap-3 min-[480px]:grid-cols-3">
        {([['Rate now', `${t.rate.toFixed(2)}%`, raw.variable ? 'variable' : 'fixed'], ['Payment', money(t.payment + ins, 2), `${FREQ[raw.freq].label.toLowerCase()} · required ${money(a.requiredPayment + ins, 2)}${ins > 0 ? ` · ${money(ins, 2)} insurance inside` : ''}`], ['Time left', yrs(t.amortLeft), 'to pay it off']] as const).map(([l, v, s]) => (
          <div key={l} className="rounded-xl bg-white/10 px-3.5 py-3"><p className="text-xs text-[#b9cbbf]">{l}</p><p className="tabular text-lg font-semibold">{v}</p><p className="text-xs text-[#b9cbbf]">{s}</p></div>
        ))}
      </div>
    </section>

    {t.belowInterest && <p className="flex gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900"><b>!</b><span><b>Your payment went up.</b> After a rate increase it no longer covered the interest, so it was raised to the amount your lender needs. Anything you pay above the required amount goes to principal.</span></p>}

    <RateCard raw={raw} set={set} t={t} />
    <RateChart raw={raw} t={t} />
    <BalancePath raw={raw} t={t} a={a} before={before} />

    <Card title="Where your money went" subtitle={`${t.paymentsMade} payment${t.paymentsMade === 1 ? '' : 's'} since ${nice(raw.balanceDate)}. The line is the total paid each ${byYear ? 'year' : 'month'}.`}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([['Interest paid', t.interestPaid, INT], ['Principal paid (required)', t.principalPaid - t.abovePaid, PRIN], ['Extra, all to principal', t.prepaid + t.abovePaid, EXTRA], ['Total paid', t.interestPaid + t.principalPaid + t.prepaid, '#10281f']] as const).map(([l, v, c]) => (
          <div key={l} className="rounded-xl border border-slate-300/60 p-3"><p className="flex items-center gap-1.5 text-xs font-semibold text-slate-500"><i className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</p><p className="display tabular mt-1 text-2xl text-slate-900">{money(v, 0)}</p></div>
        ))}
      </div>
      <div className="mt-4"><Split interest={t.interestPaid} principal={t.principalPaid - t.abovePaid} extra={t.prepaid + t.abovePaid} big /><Legend3 extra={t.prepaid + t.abovePaid > 0} /></div>
      {actual.length > 1 && (
        <div className="mt-4 h-56">
          <ResponsiveContainer>
            <ComposedChart data={actual} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="name" {...axis} interval="preserveStartEnd" minTickGap={18} /><YAxis {...axis} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} width={48} />
              <Tooltip content={<ChartTooltip />} /><Legend />
              <Bar dataKey="Interest" stackId="a" fill={INT} /><Bar dataKey="Principal" stackId="a" fill={PRIN} /><Bar dataKey="Extra" stackId="a" fill={EXTRA} />
              <Line type="monotone" dataKey="Total" name="Total paid" stroke="#10281f" strokeWidth={2} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
      {t.insurancePaid > 0.5 && <p className="mt-2 text-sm text-slate-600">Of what you paid, <b>{money(t.insurancePaid, 0)}</b> was mortgage insurance. It is not counted as interest or principal. Total out of pocket: <b>{money(t.interestPaid + t.principalPaid + t.prepaid + t.insurancePaid, 0)}</b>.</p>}
      <p className="mt-2 text-sm text-slate-600">Of every dollar you paid, <b>{t.interestPaid + t.principalPaid + t.prepaid > 0 ? ((t.interestPaid / (t.interestPaid + t.principalPaid + t.prepaid)) * 100).toFixed(0) : 0}¢</b> went to interest.</p>
    </Card>

    {t.next && (
      <Card title="Your next payment" subtitle={`${nice(t.next.date)} · ${money(t.next.payment + ins, 2)} (required ${money(a.requiredPayment + ins, 2)})${ins > 0 ? `, ${money(ins, 2)} is insurance` : ''}`}>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl p-3" style={{ background: '#fbf1d9' }}><p className="text-xs font-semibold text-amber-900/70">Interest</p><p className="display tabular text-2xl text-amber-950">{money(t.next.interest, 2)}</p><p className="text-xs text-amber-900/70">{share.toFixed(0)}% of the payment</p></div>
          <div className="rounded-xl p-3" style={{ background: '#e1efe6' }}><p className="text-xs font-semibold text-emerald-900/70">Principal</p><p className="display tabular text-2xl text-emerald-950">{money(t.next.principal, 2)}</p><p className="text-xs text-emerald-900/70">{(100 - share).toFixed(0)}% reduces what you owe</p></div>
        </div>
        <div className="mt-3"><Split interest={t.next.interest} principal={t.next.principal - t.next.above} extra={t.next.above} big /></div>
      </Card>
    )}

    <Card title="Payment history" subtitle="Newest first. Each bar is one payment: interest vs principal." right={rows.length > 8 && <Btn variant="ghost" size="sm" onClick={() => setAll(a => !a)}>{all ? 'Show less' : `Show all ${rows.length}`}</Btn>}>
      {rows.length === 0 ? <p className="text-sm text-slate-500">No payment has come due yet since your balance date.</p> : (
        <ul className="divide-y divide-slate-200">
          {shown.map((r, i) => (
            <li key={i} className="py-3">
              <div className="flex items-start justify-between gap-3 text-sm"><b className="text-slate-900">{nice(r.date)}{r.kind === 'prepay' && <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700">extra payment</span>}{r.kind === 'adjust' && <span className="ml-2 rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700">statement</span>}</b><span className="tabular text-right text-slate-500">{r.kind === 'payment' ? <><b className="block text-slate-900">paid {money(r.interest + Math.max(0, r.principal) + ins, 2)}</b><span className="block text-xs">required {money((r.required ?? 0) + ins, 2)}</span></> : <>owe {money(r.balance, 0)}</>}</span></div>
              {r.kind === 'payment' ? (<>
                <div className="mt-1.5"><Split interest={r.interest} principal={r.principal - (r.above ?? 0)} extra={r.above ?? 0} /></div>
                <p className="mt-1 flex justify-between text-xs"><span className="tabular text-amber-800">interest {money(r.interest, 2)}</span><span className="tabular text-emerald-800">principal {money(r.principal - (r.above ?? 0), 2)}{(r.above ?? 0) > 0.005 && <span className="text-sky-700"> + extra {money(r.above ?? 0, 2)}</span>}</span></p>
                {r.raised && <p className="mt-1 text-xs font-semibold text-amber-700">Payment went up to cover the higher interest</p>}
                <p className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs text-slate-500"><span className="tabular">principal left {money(r.balance, 0)}</span><span className="tabular">interest left {money(r.interestLeft, 0)}</span></p>
              </>) : r.kind === 'adjust' ? <p className="mt-1 text-sm text-violet-800">Matched to your lender: {(r.adjust ?? 0) >= 0 ? '+' : '−'}{money(Math.abs(r.adjust ?? 0), 2)} vs our calculation</p> : <p className="mt-1 text-sm text-sky-800">{money(r.extra, 0)} straight off the principal</p>}
            </li>
          ))}
        </ul>
      )}
    </Card>

    <Card title="Where payments go, year by year" subtitle="From today to the end. The line is the total paid each year; interest shrinks and principal grows.">
      <div className="h-64">
        <ResponsiveContainer>
          <ComposedChart data={chart} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="name" {...axis} interval="preserveStartEnd" minTickGap={20} /><YAxis {...axis} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} width={52} />
            <Tooltip content={<ChartTooltip />} /><Legend />
            <Bar dataKey="Interest" stackId="a" fill={INT} /><Bar dataKey="Principal" stackId="a" fill={PRIN} />
            <Line type="monotone" dataKey="Total" name="Total paid" stroke="#10281f" strokeWidth={2} dot={{ r: 3 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Card>

    <button type="button" onClick={() => setEdit(true)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-slate-300/60 bg-[var(--card)] px-4 py-3 text-left transition hover:bg-slate-50">
      <span className="min-w-0"><span className="block text-sm font-semibold text-slate-900">Edit history and log changes</span>
        <span className="block truncate text-xs text-slate-500">{raw.rateChanges.length} rate · {raw.prepayments.length} extra payments · {raw.paymentChanges.length} payment changes · {raw.checkpoints.length} statements</span></span>
      <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-indigo-700"><Pencil size={14} />Open</span>
    </button>

    {edit && (
      <div className="fixed inset-0 z-[70] overflow-y-auto overscroll-contain bg-[var(--paper)]" role="dialog" aria-modal="true" aria-label="Edit your history">
        <div className="mx-auto max-w-3xl px-4 pb-24 pt-[calc(env(safe-area-inset-top,0px)+1rem)] sm:px-6">
          <div className="sticky top-0 z-10 -mx-4 mb-4 flex items-center justify-between gap-3 border-b border-slate-300/70 bg-[var(--paper)] px-4 py-3 sm:-mx-6 sm:px-6">
            <div className="min-w-0"><h2 className="display text-2xl leading-none text-slate-900">Edit your history</h2><p className="mt-1 text-xs text-slate-500">Changes save as you type and the numbers update straight away.</p></div>
            <Btn variant="primary" onClick={() => setEdit(false)}>Done</Btn>
          </div>
          <div className="rounded-2xl border border-slate-300/60 bg-[var(--card)] p-4 sm:p-6">
            <div className="space-y-6">
        <section>
          <h3 className="text-sm font-semibold text-slate-900">Extra payments made</h3>
          <p className="mb-2 text-xs text-slate-500">A lump sum or prepayment you actually paid.</p>
          <EditList items={raw.prepayments} field="amount" label="extra payment" suffix="$" empty="None logged." onChange={n => set({ prepayments: n })} />
          <AddRow label="Add extra payment" placeholder="Amount $" max={today} onAdd={(d, v) => set({ prepayments: byDate([...raw.prepayments, { date: d, amount: v }]) })} />
        </section>

        <section>
          <h3 className="text-sm font-semibold text-slate-900">Payment amount changed</h3>
          <p className="mb-2 text-xs text-slate-500">You raised or lowered your regular payment. It applies from that date.</p>
          <EditList items={raw.paymentChanges} field="amount" label="payment change" suffix="$" empty="None logged." onChange={n => set({ paymentChanges: n })} />
          <AddRow label="Add payment change" placeholder="New payment $" onAdd={(d, v) => set({ paymentChanges: byDate([...raw.paymentChanges, { date: d, amount: v }]) })} />
        </section>

        <section>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><RefreshCw size={15} />Balances from your lender's statements</h3>
          <p className="mb-2 text-xs text-slate-500">We calculate {money(t.balance, 2)} for today. Enter what a statement says and we match it from that date on. History before it stays as it was.</p>
          <EditList items={raw.checkpoints} field="balance" label="statement balance" suffix="$" empty="None yet." onChange={n => set({ checkpoints: n })} />
          <AddRow label="Add statement balance" placeholder="Balance $" max={today} onAdd={(d, v) => set({ checkpoints: byDate([...raw.checkpoints, { date: d, balance: v }]) })} />
        </section>

        <section>
          <h3 className="text-sm font-semibold text-slate-900">Start of your tracking</h3>
          <p className="mb-2 text-xs text-slate-500">The balance and rate in your mortgage details are as of this date.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Balance date"><input className={`${inputCls} fit-input`} type="date" value={raw.balanceDate} max={today} onChange={e => set({ balanceDate: e.target.value })} /></Field>
            <Field label="A payment date (sets the schedule)"><input className={`${inputCls} fit-input`} type="date" value={raw.nextPayment} onChange={e => set({ nextPayment: e.target.value })} /></Field>
          </div>
          <div className="mt-4"><Backfill raw={raw} set={set} active /></div>
          <button className="mt-4 text-sm font-semibold text-rose-700" onClick={() => { if (window.confirm('Stop tracking and clear all logged changes?')) set({ balanceDate: '', nextPayment: '', rateChanges: [], prepayments: [], paymentChanges: [], checkpoints: [] }); }}>Stop tracking and clear the log</button>
        </section>
      </div>
          </div>
        </div>
      </div>
    )}
  </>);
}
