import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Plus, RefreshCw, X } from 'lucide-react';
import { money } from '../lib/calc';
import { FREQ, type Analysis, type MortgageInputs } from '../lib/mortgage';
import { isoDay, parseDay, type Track } from '../lib/mortgageTrack';
import { fmtDuration } from '../lib/freedom';
import { Card, ChartTooltip, GRID, HeroRing, btnCls, btnGhost, inputCls } from './ui';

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
        <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Your rate today</p><p className="display tabular text-5xl text-slate-900">{t.rate.toFixed(2)}%</p>
          {planned > 0 && <p className="mt-1 text-sm font-semibold text-amber-700">{planned} planned change{planned > 1 ? 's' : ''}, ending at {last.toFixed(2)}%</p>}</div>
        <div className="min-w-[15rem] flex-1 sm:max-w-sm">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Rate changed or will change</p>
          <div className="grid grid-cols-[1fr_5.5rem_auto] gap-2">
            <input className={inputCls} type="date" value={rd} onChange={e => setRd(e.target.value)} aria-label="Date the rate changes" />
            <input className={inputCls} inputMode="decimal" placeholder="New %" value={rr} onChange={e => setRr(e.target.value)} aria-label="New rate" />
            <button className={btnCls} disabled={!rr || !rd} onClick={() => { add(rd, num(rr)); setRr(''); }}><Plus size={16} />Set</button>
          </div>
          <p className="mt-1 text-xs text-slate-500">A date in the future is treated as planned and shows as a dashed line.</p>
        </div>
      </div>

      <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">What if the rate moves next month?</p>
      <div className="flex flex-wrap gap-2">
        {[-0.5, -0.25, 0.25, 0.5, 1].map(dl => (
          <button key={dl} className={btnGhost} onClick={() => add(monthsFirst(1), t.rate + dl)}>{dl > 0 ? '+' : '−'}{Math.abs(dl).toFixed(2)}%</button>
        ))}
      </div>

      <ul className="mt-5 divide-y divide-slate-200 text-sm">
        {rows.map((c, k) => {
          const future = !c.start && c.date > today;
          return (
            <li key={k} className="flex items-center justify-between gap-3 py-2">
              <span className="flex items-center gap-2 text-slate-700">{c.date ? nice(c.date) : '—'}
                {c.start && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">start</span>}
                {future && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">planned</span>}</span>
              <span className="flex items-center gap-2"><b className="tabular text-slate-900">{c.ratePct.toFixed(2)}%</b>
                {!c.start && <button aria-label="Remove this rate change" className="min-h-0 rounded p-1 text-slate-400 hover:text-rose-600" onClick={() => set({ rateChanges: raw.rateChanges.filter((_, j) => j !== c.i) })}><X size={14} /></button>}</span>
            </li>
          );
        })}
      </ul>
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
function BalancePath({ raw, t, a }: { raw: MortgageInputs; t: Track; a: Analysis }) {
  const now = new Date(), nowMs = now.getTime(), d0 = parseDay(raw.balanceDate)!.getTime();
  const hist = [{ t: d0, past: t.startBalance }, ...t.rows.map(r => ({ t: parseDay(r.date)!.getTime(), past: Math.round(r.balance) }))];
  const fut = a.base.yearly.map((v, i) => ({ t: nowMs + i * 365.2425 * DAYMS, ahead: Math.round(v) }));
  const orig = a.ahead ? a.original.yearly.map((v, i) => ({ t: nowMs + i * 365.2425 * DAYMS, original: Math.round(v) })) : [];
  const data = [...hist, { t: nowMs, past: Math.round(t.balance), ahead: Math.round(t.balance), ...(a.ahead ? { original: Math.round(t.balance) } : {}) }, ...fut.slice(1), ...orig.slice(1)];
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
            <Line type="monotone" dataKey="ahead" name="Projected" stroke={INT} strokeWidth={3} strokeDasharray="6 4" dot={false} connectNulls />
            <Line type="monotone" dataKey="past" name="History" stroke={PRIN} strokeWidth={3} dot={false} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

export default function MortgageTrack({ raw, set, t, eff, a }: { raw: MortgageInputs; set: (p: Partial<MortgageInputs>) => void; t: Track; eff: MortgageInputs; a: Analysis }) {
  const today = isoDay(new Date());
  const [next, setNext] = useState(raw.nextPayment || '');
  const [pd, setPd] = useState(today), [pa, setPa] = useState('');
  const [stmt, setStmt] = useState('');
  const [all, setAll] = useState(false);

  if (!t.active) return (
    <Card title="Track your mortgage" subtitle="Your balance goes down on its own as payments pass, and every payment is split into interest and principal.">
      <ol className="space-y-1.5 text-sm text-slate-600"><li>1. Enter your balance and rate above, as they were on a date you know (your latest statement).</li><li>2. Tell us the date of a payment. We follow your schedule from there.</li><li>3. Log rate changes and extra payments here when they happen.</li></ol>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Date of the balance you entered"><input className={inputCls} type="date" value={raw.balanceDate || today} max={today} onChange={e => set({ balanceDate: e.target.value })} /></Field>
        <Field label="Date of your next (or any) payment"><input className={inputCls} type="date" value={next} onChange={e => setNext(e.target.value)} /></Field>
      </div>
      <button className={`${btnCls} mt-4`} disabled={!next || raw.balance <= 0} onClick={() => set({ balanceDate: raw.balanceDate || today, nextPayment: next })}>Start tracking</button>
      {raw.balance <= 0 && <p className="mt-2 text-xs text-amber-700">Enter your balance first.</p>}
    </Card>
  );

  const paidOff = Math.max(0, t.startBalance - t.balance);
  const fromStmt = parseFloat(stmt.replace(',', '.'));
  const rows = [...t.rows].reverse(), shown = all ? rows : rows.slice(0, 8);
  const chart = a.base.yearlyInterest.map((v, i) => ({ name: `${new Date().getFullYear() + i}`, Interest: Math.round(v), Principal: Math.round(a.base.yearlyPrincipal[i] ?? 0) }));
  const share = t.next ? (t.next.interest / Math.max(1e-9, t.next.payment)) * 100 : 0;
  const origin = raw.originalPrincipal > t.balance ? raw.originalPrincipal : null;

  return (<>
    <section className="hero-ink cq overflow-hidden rounded-2xl p-4 sm:p-7">
      <i className="hero-grain" aria-hidden />
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#b9cbbf]">You owe today</p>
      <div className="mt-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="display tabular text-[40px] leading-none sm:text-[60px]">{money(t.balance, 0)}</p>
          <p className="mt-2 text-sm text-[#b9cbbf]">{paidOff > 0 ? <>down <b className="text-[#f6f1e4]">{money(paidOff, 0)}</b> from {money(t.startBalance, 0)} on {nice(raw.balanceDate)}</> : <>from {money(t.startBalance, 0)} on {nice(raw.balanceDate)}</>}</p>
        </div>
        {origin && <HeroRing pct={((origin - t.balance) / origin) * 100} size={96} stroke={10}><div><p className="tabular text-lg font-semibold leading-none">{Math.round(((origin - t.balance) / origin) * 100)}%</p><p className="mt-1 text-[10px] uppercase tracking-wider text-[#b9cbbf]">owned</p></div></HeroRing>}
      </div>
      <div className="mt-5 grid gap-3 min-[480px]:grid-cols-3">
        {([['Rate now', `${t.rate.toFixed(2)}%`, raw.variable ? 'variable' : 'fixed'], ['Payment', money(t.payment, 2), FREQ[raw.freq].label.toLowerCase()], ['Time left', yrs(t.amortLeft), 'to pay it off']] as const).map(([l, v, s]) => (
          <div key={l} className="rounded-xl bg-white/10 px-3.5 py-3"><p className="text-[11px] uppercase tracking-wider text-[#b9cbbf]">{l}</p><p className="tabular text-lg font-semibold">{v}</p><p className="text-[11px] text-[#b9cbbf]">{s}</p></div>
        ))}
      </div>
    </section>

    {t.belowInterest && <p className="flex gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900"><b>!</b><span><b>Your payment no longer covers the interest.</b> The balance can grow. Ask your lender to raise the payment, or turn on "my payment follows the rate" if that is how your mortgage works.</span></p>}

    <RateCard raw={raw} set={set} t={t} />
    <RateChart raw={raw} t={t} />
    <BalancePath raw={raw} t={t} a={a} />

    <Card title="Where your money went" subtitle={`${t.paymentsMade} payment${t.paymentsMade === 1 ? '' : 's'} since ${nice(raw.balanceDate)}`}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([['Interest paid', t.interestPaid, INT], ['Principal paid', t.principalPaid, PRIN], ['Extra payments', t.prepaid, EXTRA], ['Total paid', t.interestPaid + t.principalPaid + t.prepaid, '#10281f']] as const).map(([l, v, c]) => (
          <div key={l} className="rounded-xl border border-slate-300/60 p-3"><p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><i className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</p><p className="display tabular mt-1 text-2xl text-slate-900">{money(v, 0)}</p></div>
        ))}
      </div>
      <div className="mt-4"><Split interest={t.interestPaid} principal={t.principalPaid} extra={t.prepaid} big /><Legend3 extra={t.prepaid > 0} /></div>
      <p className="mt-2 text-sm text-slate-600">Of every dollar you paid, <b>{t.interestPaid + t.principalPaid + t.prepaid > 0 ? ((t.interestPaid / (t.interestPaid + t.principalPaid + t.prepaid)) * 100).toFixed(0) : 0}¢</b> went to interest.</p>
    </Card>

    {t.next && (
      <Card title="Your next payment" subtitle={`${nice(t.next.date)} · ${money(t.next.payment, 2)}`}>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl p-3" style={{ background: '#fbf1d9' }}><p className="text-xs font-semibold uppercase tracking-wide text-amber-900/70">Interest</p><p className="display tabular text-2xl text-amber-950">{money(t.next.interest, 2)}</p><p className="text-xs text-amber-900/70">{share.toFixed(0)}% of the payment</p></div>
          <div className="rounded-xl p-3" style={{ background: '#e1efe6' }}><p className="text-xs font-semibold uppercase tracking-wide text-emerald-900/70">Principal</p><p className="display tabular text-2xl text-emerald-950">{money(t.next.principal, 2)}</p><p className="text-xs text-emerald-900/70">{(100 - share).toFixed(0)}% reduces what you owe</p></div>
        </div>
        <div className="mt-3"><Split interest={t.next.interest} principal={t.next.principal} big /></div>
      </Card>
    )}

    <Card title="Payment history" subtitle="Newest first. Each bar is one payment: interest vs principal." right={rows.length > 8 && <button className="text-sm font-semibold text-indigo-700" onClick={() => setAll(a => !a)}>{all ? 'Show less' : `Show all ${rows.length}`}</button>}>
      {rows.length === 0 ? <p className="text-sm text-slate-500">No payment has come due yet since your balance date.</p> : (
        <ul className="divide-y divide-slate-200">
          {shown.map((r, i) => (
            <li key={i} className="py-3">
              <div className="flex items-baseline justify-between gap-3 text-sm"><b className="text-slate-900">{nice(r.date)}{r.kind === 'prepay' && <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700">extra payment</span>}</b><span className="tabular text-slate-500">owe {money(r.balance, 0)}</span></div>
              {r.kind === 'payment' ? (<>
                <div className="mt-1.5"><Split interest={r.interest} principal={r.principal} /></div>
                <p className="mt-1 flex justify-between text-xs"><span className="tabular text-amber-800">interest {money(r.interest, 2)}</span><span className="tabular text-emerald-800">principal {money(r.principal, 2)}</span></p>
              </>) : <p className="mt-1 text-sm text-sky-800">{money(r.extra, 0)} straight off the principal</p>}
            </li>
          ))}
        </ul>
      )}
    </Card>

    <Card title="Where payments go, year by year" subtitle="From today to the end. Interest shrinks and principal grows as the balance falls.">
      <div className="h-64">
        <ResponsiveContainer>
          <BarChart data={chart} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="name" {...axis} interval="preserveStartEnd" minTickGap={20} /><YAxis {...axis} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} width={52} />
            <Tooltip content={<ChartTooltip />} /><Legend />
            <Bar dataKey="Interest" stackId="a" fill={INT} /><Bar dataKey="Principal" stackId="a" fill={PRIN} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>

    <Card title="Keep it up to date" subtitle="Log changes when they happen. Everything above recalculates.">
      <div>
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Extra payment made</h3>
          <p className="text-xs text-slate-500">A lump sum or prepayment you actually paid.</p>
          <div className="mt-2 grid grid-cols-[1fr_6rem_auto] gap-2">
            <input className={inputCls} type="date" value={pd} max={today} onChange={e => setPd(e.target.value)} aria-label="Date of the extra payment" />
            <input className={inputCls} inputMode="decimal" placeholder="Amount $" value={pa} onChange={e => setPa(e.target.value)} aria-label="Amount" />
            <button className={btnGhost} disabled={!pa || !pd} onClick={() => { set({ prepayments: [...raw.prepayments, { date: pd, amount: num(pa) }].sort((x, y) => x.date.localeCompare(y.date)) }); setPa(''); }}><Plus size={16} />Add</button>
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            {raw.prepayments.length === 0 && <li className="text-slate-500">None logged.</li>}
            {raw.prepayments.map((p, i) => (
              <li key={i} className="flex items-center justify-between"><span className="text-slate-700">{nice(p.date)}</span><span className="flex items-center gap-2"><b className="tabular">{money(p.amount, 0)}</b>
                <button aria-label="Remove this extra payment" className="min-h-0 rounded p-1 text-slate-400 hover:text-rose-600" onClick={() => set({ prepayments: raw.prepayments.filter((_, j) => j !== i) })}><X size={14} /></button></span></li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-6 rounded-xl bg-slate-100/70 p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><RefreshCw size={15} />Match your lender's statement</h3>
        <p className="text-xs text-slate-500">We calculate {money(t.balance, 2)} for today. If your statement says something else, enter it and we start fresh from there.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input className={`${inputCls} max-w-[11rem]`} inputMode="decimal" placeholder="Balance on statement $" value={stmt} onChange={e => setStmt(e.target.value)} />
          {Number.isFinite(fromStmt) && fromStmt > 0 && <span className={`text-sm font-semibold ${Math.abs(fromStmt - t.balance) < 1 ? 'text-emerald-700' : 'text-amber-700'}`}>{Math.abs(fromStmt - t.balance) < 1 ? 'Matches' : `${fromStmt > t.balance ? '+' : '−'}${money(Math.abs(fromStmt - t.balance), 2)} vs ours`}</span>}
          <button className={btnCls} disabled={!(fromStmt > 0)} onClick={() => { set({ balance: fromStmt, balanceDate: today, amortYears: +t.amortLeft.toFixed(3), ratePct: t.rate, rateChanges: [], prepayments: [], payment: +t.payment.toFixed(2), termYears: +eff.termYears.toFixed(3), renewalPct: raw.renewalPct === raw.ratePct ? t.rate : raw.renewalPct }); setStmt(''); }}>Use this balance</button>
        </div>
      </div>
    </Card>
  </>);
}
