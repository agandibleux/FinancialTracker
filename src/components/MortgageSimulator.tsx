import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { RotateCcw } from 'lucide-react';
import { money } from '../lib/calc';
import { addMonths, fmtDuration } from '../lib/freedom';
import type { InvestReturns } from '../lib/investReturns';
import { FREQ, NO_COMBO, analyse, compareCombo, insurancePerPayment, runCombo, termLeft, type Analysis, type Combo, type MortgageInputs } from '../lib/mortgage';
import { recommend } from '../lib/mortgageAdvice';
import { isoDay } from '../lib/mortgageTrack';
import { Card, ChartTooltip, GRID, btnGhost } from './ui';
import { Btn } from './controls';

const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
const yrs = (y: number) => fmtDuration(Math.round(y * 12)) || '0 mo';
const when = (y: number) => addMonths(new Date(), Math.round(y * 12)).toLocaleString('en-CA', { month: 'short', year: 'numeric' });
const KEY = 'mortgage-sim';
const load = (): Combo => { try { return { ...NO_COMBO, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return NO_COMBO; } };

function Slider({ label, value, min, max, step, onChange, fmt, hint }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; fmt: (n: number) => string; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="flex items-baseline justify-between gap-2"><span className="font-medium text-slate-700">{label}</span><b className="tabular text-slate-900">{fmt(value)}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)} className="mt-2 w-full accent-[#1f5c44]" />
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export default function MortgageSimulator({ m: now, a: nowA, retEff, ret, cash, worseDebts }: { m: MortgageInputs; a: Analysis; retEff: number; ret: InvestReturns; cash: { state: string; monthsCovered: number; targetMonths: number }; worseDebts: string[] }) {
  const [c, setC] = useState<Combo>(load);
  // a higher (or lower) payment you already decided on counts as your payment here, even before its start date
  const today = isoDay(new Date());
  const decided = now.paymentChanges.filter(p => p.date > today && p.amount > 0).sort((x, y) => x.date.localeCompare(y.date)).pop();
  const m = useMemo(() => (decided ? { ...now, payment: decided.amount } : now), [now, decided]);
  const a = useMemo(() => (decided ? analyse(m) ?? nowA : nowA), [m, nowA, decided]);
  const ins = insurancePerPayment(m);
  const put = (p: Partial<Combo>) => setC(prev => { const n = { ...prev, ...p }; localStorage.setItem(KEY, JSON.stringify(n)); return n; });
  const any = c.extraMonthly > 0 || c.lumpYearly > 0 || c.lumpNow > 0 || c.raisePct > 0 || c.accel;
  const sim = useMemo(() => runCombo(m, c), [m, c]);
  const saved = a.base.interest - sim.res.interest, sooner = a.base.years - sim.res.years;
  const accelOk = !FREQ[m.freq].accel;
  const scen = useMemo(() => [
    { id: 'ytd', label: ret.ytdYear ? `${ret.ytdYear} so far` : 'This year', ret: ret.ytd, note: 'one noisy year' },
    { id: 'avg', label: 'Your average', ret: ret.avg, note: ret.fullYears ? `${ret.fullYears} full year${ret.fullYears > 1 ? 's' : ''}` : 'no full year yet' },
    { id: 'assumed', label: 'Your assumption', ret: retEff, note: 'after tax, from your settings' },
  ].map(s => ({ ...s, cmp: s.ret === null || !any ? null : compareCombo(m, c, s.ret) })), [m, c, ret, retEff, any]);
  const advice = useMemo(() => recommend({
    m, ret, assumedReturn: retEff,
    diffs: { ytd: scen[0].cmp?.diff ?? null, avg: scen[1].cmp?.diff ?? null, assumed: scen[2].cmp?.diff ?? (any ? 0 : 0) },
    sim: { interestSaved: saved, yearsSaved: sooner, extraPerYear: sim.extraPerYear, withinPrivilege: sim.withinPrivilege, firstYearPrepay: sim.firstYearPrepay, cap: sim.cap, any },
    cash, worseDebts, termLeftYears: termLeft(m),
  }), [m, ret, retEff, scen, saved, sooner, sim, any, cash, worseDebts]);

  const chart = useMemo(() => {
    const n = Math.max(a.base.yearly.length, sim.res.yearly.length), y0 = new Date().getFullYear();
    return Array.from({ length: n }, (_, i) => ({ name: i === 0 ? 'Now' : `${y0 + i}`, 'Current plan': Math.round(a.base.yearly[i] ?? 0), 'Your simulation': Math.round(sim.res.yearly[i] ?? 0) }));
  }, [a, sim]);
  const bars = ret.years.map(y => ({ name: String(y.year) + (y.partial ? '*' : ''), Return: +y.returnPct.toFixed(2), partial: y.partial }));

  return (<>
    <Card title="Try your own plan" subtitle="Move the sliders. Nothing is saved to your mortgage until you decide to do it with your lender." right={any && <Btn variant="secondary" onClick={() => { setC(NO_COMBO); localStorage.removeItem(KEY); }}><RotateCcw size={14} />Reset</Btn>}>
      <div className="grid gap-5 sm:grid-cols-2">
        <Slider label="Extra every month" value={c.extraMonthly} min={0} max={3000} step={25} onChange={v => put({ extraMonthly: v })} fmt={v => money(v, 0)} hint="Added to each regular payment" />
        <Slider label="Lump sum every year" value={c.lumpYearly} min={0} max={50000} step={500} onChange={v => put({ lumpYearly: v })} fmt={v => money(v, 0)} hint="Bonus or tax refund, paid at each year end" />
        <Slider label="Lump sum today" value={c.lumpNow} min={0} max={Math.max(10000, Math.min(200000, Math.round(m.balance / 2 / 1000) * 1000))} step={1000} onChange={v => put({ lumpNow: v })} fmt={v => money(v, 0)} hint="One time, straight off the balance" />
        <Slider label="Raise my payment by" value={c.raisePct} min={0} max={50} step={1} onChange={v => put({ raisePct: v })} fmt={v => `${v}%`} hint={`You pay ${money(a.basePayment + ins, 2)} now (required ${money(a.requiredPayment + ins, 2)}). With this: ${money(a.basePayment * (1 + c.raisePct / 100) + ins, 2)} per ${FREQ[m.freq].label.toLowerCase()} payment${ins > 0 ? ', insurance included' : ''}`} />
      </div>
      {accelOk && <label className="mt-4 flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" className="mt-1" checked={c.accel} onChange={e => put({ accel: e.target.checked })} /><span>Switch to accelerated bi-weekly<span className="block text-xs text-slate-500">Half your monthly payment every 2 weeks: one extra monthly payment a year</span></span></label>}
      <div className="mt-4 flex flex-wrap gap-2 text-sm">
        <span className="w-full text-xs font-semibold text-slate-500 sm:w-auto sm:self-center">Quick start</span>
        <Btn variant="secondary" size="sm" onClick={() => put({ extraMonthly: m.budget })}>My {money(m.budget, 0)} budget</Btn>
        <Btn variant="secondary" size="sm" onClick={() => put({ lumpYearly: m.lumpPerYear > 0 ? m.lumpPerYear : Math.round(m.budget * 12 / 500) * 500 })}>My yearly lump sum</Btn>
        <Btn variant="secondary" size="sm" onClick={() => put({ extraMonthly: 200, lumpYearly: 2000, accel: accelOk })}>Small mix</Btn>
      </div>
    </Card>

    <section className="hero-ink cq overflow-hidden rounded-2xl p-4 sm:p-7">
      <i className="hero-grain" aria-hidden />
      <p className="text-xs font-semibold text-[#b9cbbf]">With your plan</p>
      <div className="mt-2 grid gap-4 sm:grid-cols-3">
        <div><p className="text-xs text-[#b9cbbf]">Mortgage-free</p><p className="display tabular text-4xl">{when(sim.res.years)}</p><p className="text-sm text-[#cfe6d8]">{any ? `${yrs(sooner)} sooner` : 'same as now'}</p></div>
        <div><p className="text-xs text-[#b9cbbf]">Interest saved</p><p className="display tabular text-4xl">{money(saved, 0)}</p><p className="text-sm text-[#cfe6d8]">{money(sim.res.interest, 0)} still to pay</p></div>
        <div><p className="text-xs text-[#b9cbbf]">It costs you</p><p className="display tabular text-4xl">{money(sim.extraPerYear / 12, 0)}</p><p className="text-sm text-[#cfe6d8]">more a month{c.lumpNow > 0 ? `, plus ${money(c.lumpNow, 0)} today` : ''}</p></div>
      </div>
      {!sim.withinPrivilege && <p className="mt-4 rounded-xl bg-amber-300/15 px-4 py-2.5 text-sm text-[#fbe7b5]">Above your yearly prepayment limit ({money(sim.cap, 0)}) in year one. Your lender may charge a penalty.</p>}
    </section>

    <Card title="Now vs your plan" subtitle={`Same mortgage, side by side. Current plan uses the ${money(a.basePayment + ins, 2)} you ${decided ? `decided to pay from ${decided.date}` : 'pay now'}${ins > 0 ? ', insurance included' : ''}.`}>
      <div className="-mx-2 overflow-x-auto px-2">
        <table className="w-full text-[13px] sm:text-sm">
          <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2" /><th className="text-right">Current plan</th><th className="text-right">Your plan</th></tr></thead>
          <tbody className="[&_td]:py-2.5 [&_tr]:border-t [&_tr]:border-slate-200">
            {[['Payment', money(a.basePayment + ins, 2), money(sim.payment + insurancePerPayment({ insurancePerMonth: m.insurancePerMonth, freq: sim.freq }), 2)], ['Mortgage-free', when(a.base.years), when(sim.res.years)], ['Time left', yrs(a.base.years), yrs(sim.res.years)], ['Interest still to pay', money(a.base.interest, 0), money(sim.res.interest, 0)], ['You put in per year', '—', money(sim.extraPerYear, 0)]].map(([l, x, y]) => (
              <tr key={l}><td className="text-slate-600">{l}</td><td className="tabular text-right">{x}</td><td className="tabular text-right font-semibold text-slate-900">{y}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 h-60">
        <ResponsiveContainer>
          <LineChart data={chart} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="name" {...axis} interval="preserveStartEnd" minTickGap={24} /><YAxis {...axis} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} width={52} />
            <Tooltip content={<ChartTooltip />} /><Legend />
            <Line type="monotone" dataKey="Current plan" stroke="#94a3b8" strokeWidth={2} strokeDasharray="5 4" dot={false} />
            <Line type="monotone" dataKey="Your simulation" stroke="#1f5c44" strokeWidth={3} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>

    <Card title="Against your investing results" subtitle="Same money, same months. Which ends with more by the time your mortgage would have finished?">
      <div className="grid gap-3 sm:grid-cols-3">
        {scen.map(s => (
          <div key={s.id} className={`rounded-xl border p-4 ${s.cmp ? (s.cmp.diff >= 0 ? 'border-emerald-300 bg-emerald-50/50' : 'border-amber-300 bg-amber-50/50') : 'border-slate-300/60'}`}>
            <p className="text-xs font-semibold text-slate-500">{s.label}</p>
            <p className="display tabular text-3xl text-slate-900">{s.ret === null ? '—' : `${s.ret.toFixed(2)}%`}</p>
            <p className="text-xs text-slate-500">{s.note}</p>
            {s.cmp ? (<>
              <p className={`mt-2 text-sm font-semibold ${s.cmp.diff >= 0 ? 'text-emerald-800' : 'text-amber-800'}`}>{s.cmp.diff >= 0 ? 'Prepaying' : 'Investing'} wins by {money(Math.abs(s.cmp.diff), 0)}</p>
              <p className="mt-1 text-xs text-slate-500">Prepay {money(s.cmp.prepay, 0)} · invest {money(s.cmp.invest, 0)}</p>
            </>) : <p className="mt-2 text-xs text-slate-500">{s.ret === null ? 'No data yet for this.' : 'Set an amount above.'}</p>}
          </div>
        ))}
      </div>
      {bars.length > 0 && (<>
        <p className="mb-1 mt-5 text-sm font-semibold text-slate-900">Your yearly investing return vs your {m.ratePct.toFixed(2)}% mortgage</p>
        <div className="h-48">
          <ResponsiveContainer>
            <BarChart data={bars} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={v => `${v}%`} width={44} />
              <Tooltip content={<ChartTooltip fmt={(v: number) => `${v.toFixed(2)}%`} />} />
              <ReferenceLine y={m.ratePct} stroke="#b4503a" strokeDasharray="5 4" label={{ value: `mortgage ${m.ratePct.toFixed(2)}%`, fill: '#b4503a', fontSize: 11, position: 'insideTopRight' }} />
              <Bar dataKey="Return" radius={[6, 6, 0, 0]}>{bars.map((b, i) => <Cell key={i} fill={b.Return >= m.ratePct ? '#1f5c44' : '#e3a21a'} fillOpacity={b.partial ? 0.55 : 1} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-xs text-slate-500">Green years beat the mortgage rate, amber years did not. * = year not finished. From your recorded balances and deposits; accounts count after tax if they are registered.</p>
      </>)}
    </Card>

    <Card title="What we recommend" subtitle="Based on your plan above and your own record">
      <ul className="space-y-2 text-sm">
        {advice.map((x, i) => (
          <li key={i} className={`flex gap-3 rounded-xl p-3 ${x.tone === 'warn' ? 'bg-amber-50 text-amber-900' : x.tone === 'ok' ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-100/70 text-slate-700'}`}>
            <b className="shrink-0">{x.tone === 'warn' ? '!' : x.tone === 'ok' ? '✓' : 'i'}</b><span><b>{x.title}.</b> {x.text}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500">Past returns do not predict future ones. This is a calculation, not financial advice.</p>
    </Card>
  </>);
}
