import { useMemo, useState } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, RotateCcw } from 'lucide-react';
import { useAllExpenses, useCategories, useMonths } from '../api';
import { MONTHS, money, sum } from '../lib/calc';
import { completeMonths } from '../lib/freedom';
import { dailyAllowance, forecast } from '../lib/lens';
import { drivers, monthPace, scenario } from '../lib/outlook';
import ExportMenu from '../components/ExportMenu';
import { Card, ChartTooltip, CountUp, EmptyState, GRID, PageHeader, btnGhost } from '../components/ui';

const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
const k = (v: number) => `$${(v / 1000).toFixed(1)}k`;
const HORIZONS = [3, 6, 12] as const;

export default function Forecast() {
  const months = useMonths().data ?? [];
  const cats = useCategories().data ?? [];
  const expenses = useAllExpenses().data ?? [];
  const [goal, setGoal] = useState(20);
  const [horizon, setHorizon] = useState<(typeof HORIZONS)[number]>(6);
  const [cut, setCut] = useState(0);
  const [incomeUp, setIncomeUp] = useState(0);
  const [extra, setExtra] = useState(0);
  const fc = useMemo(() => forecast(months, 12), [months]);
  const drv = useMemo(() => drivers(months, expenses, cats), [months, expenses, cats]);

  if (!fc.length) return (
    <div className="space-y-6"><PageHeader title="Crystal ball" subtitle="Where this month and the next ones are heading, and what you can do about it." />
      <EmptyState title="Not enough history yet" text="Log at least 3 finished months and the forecast appears." /></div>
  );

  const now = new Date();
  const cur = months.find(m => m.year === now.getFullYear() && m.month === now.getMonth() + 1);
  const spent = cur ? cur.expenses - (cur.one_off ?? 0) : 0;
  const allow = dailyAllowance(fc[0].income, spent, goal);
  const over = allow.room < 0;
  const pace = monthPace(fc[0].expenses, fc[0].income, spent);
  const paceGood = pace.ahead <= 0;
  const keepAmt = fc[0].income * goal / 100;

  const pts = fc.slice(0, horizon);
  const base = scenario(pts, { cutPct: 0, incomePct: 0, extraSaving: 0 });
  const what = scenario(pts, { cutPct: cut, incomePct: incomeUp, extraSaving: extra });
  const touched = cut !== 0 || incomeUp !== 0 || extra !== 0;
  const reset = () => { setCut(0); setIncomeUp(0); setExtra(0); };

  const hist = completeMonths(months).slice(-6).map(m => ({ name: `${MONTHS[m.month - 1]} ${String(m.year).slice(2)}`, Actual: Math.round(m.expenses - (m.one_off ?? 0)) }));
  const spendData = [...hist, ...pts.map(f => ({ name: `${MONTHS[f.month - 1]} ${String(f.year).slice(2)}`, Forecast: Math.round(f.expenses), band: [Math.round(f.low), Math.round(f.high)] as [number, number] }))];
  let run = 0;
  const saveData = pts.map((f, i) => {
    run += what.monthly[i];
    return { name: `${MONTHS[f.month - 1]} ${String(f.year).slice(2)}`, Saved: Math.round(what.monthly[i]), Total: Math.round(run), Goal: Math.round(f.income * (1 + incomeUp / 100) * goal / 100) };
  });
  const missed = pts.map((f, i) => ({ f, s: what.monthly[i], need: f.income * (1 + incomeUp / 100) * goal / 100 })).filter(x => x.s < x.need - 1);
  const worst = [...pts.slice(1)].sort((a, b) => b.expenses - a.expenses)[0];
  const typical = sum(pts.map(p => p.expenses)) / pts.length;

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Crystal ball" subtitle="See where this month is heading, how the next months look, and what a change in habits is worth."
        actions={<ExportMenu />} />

      {/* 1 — today */}
      <section className="hero-ink rounded-3xl p-5 sm:p-8">
        <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr] lg:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/70">Safe to spend today</p>
            <p className="display tabular mt-2 text-5xl leading-none sm:text-6xl"><CountUp value={over ? 0 : allow.perDay} format={n => money(n)} /></p>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-white/80">
              {over ? <>You are <b className="text-white">{money(-allow.room)}</b> over this month's plan. Keep spending to essentials until the month turns.</>
                : <>{allow.daysLeft} days left. Stay under this each day and you still keep <b className="text-white">{goal}%</b> of your income ({money(keepAmt, 0)}).</>}
            </p>
            <label className="mt-5 block max-w-sm text-sm text-white/80"><span className="flex justify-between font-medium">Share of income to keep<b className="tabular text-white">{goal}%</b></span>
              <input type="range" min={0} max={50} step={1} value={goal} onChange={e => setGoal(+e.target.value)} className="mt-2 w-full accent-[#f0c14b]" aria-label="Savings goal" /></label>
          </div>
          <div className="rounded-2xl bg-white/[.07] p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-[0.1em] text-white/70"><span>Month pace · day {pace.day} of {pace.dim}</span>
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 normal-case tracking-normal ${paceGood ? 'bg-emerald-400/20 text-emerald-200' : 'bg-rose-400/25 text-rose-100'}`}>
                {paceGood ? <ArrowDownRight size={12} /> : <ArrowUpRight size={12} />}{money(Math.abs(pace.ahead), 0)} {paceGood ? 'under' : 'over'} usual</span></div>
            <div className="relative mt-4 h-3 overflow-hidden rounded-full bg-white/15" role="img" aria-label="Spent so far against the month's expected spending">
              <div className="h-full rounded-full bg-[#f0c14b]" style={{ width: `${Math.min(100, fc[0].expenses > 0 ? (spent / fc[0].expenses) * 100 : 0)}%` }} />
              <div className="absolute top-0 h-full w-0.5 bg-white" style={{ left: `${pace.frac * 100}%` }} title="Where a normal month would be today" />
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-white/60"><span>{money(0, 0)}</span><span>expected {money(fc[0].expenses, 0)}</span></div>
            <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
              {[['Spent so far', money(spent, 0)], ['Finishing at', money(pace.projected, 0)], ['Saving', money(pace.saving, 0)]].map(([l, v]) => (
                <div key={l}><dt className="text-xs text-white/60">{l}</dt><dd className="tabular mt-0.5 text-lg font-semibold">{v}</dd></div>))}
            </dl>
            <p className="mt-3 text-xs text-white/65">The white marker is where a normal month would be today. Left of it means you are ahead.</p>
          </div>
        </div>
      </section>

      {/* 2 — next months */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card title="The road ahead" subtitle="Spending: last 6 months and the forecast. Shaded band is the likely range."
          right={<div className="inline-flex gap-1 rounded-xl bg-slate-200/60 p-1">{HORIZONS.map(h => (
            <button key={h} onClick={() => setHorizon(h)} className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${horizon === h ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{h} mo</button>))}</div>}>
          <div className="h-72">
            <ResponsiveContainer>
              <ComposedChart data={spendData} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} width={52} />
                <Tooltip content={<ChartTooltip />} /><Legend />
                <Area dataKey="band" name="Likely range" stroke="none" fill="#e3a21a" fillOpacity={0.22} legendType="none" tooltipType="none" />
                <Line type="monotone" dataKey="Actual" stroke="#1f5c44" strokeWidth={3} dot />
                <Line type="monotone" dataKey="Forecast" stroke="#b4503a" strokeWidth={3} strokeDasharray="6 4" dot />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Watch list" subtitle="What the forecast says to look out for">
          <ul className="space-y-3 text-sm">
            <Flag ok={missed.length === 0} title={missed.length === 0 ? `You hit ${goal}% every month` : `${missed.length} of ${pts.length} months miss ${goal}%`}
              text={missed.length === 0 ? 'Expected income covers your costs and your goal across this window.' : `${missed.slice(0, 3).map(x => MONTHS[x.f.month - 1]).join(', ')}${missed.length > 3 ? '…' : ''}: short by ${money(Math.max(...missed.map(x => x.need - x.s)), 0)} at worst.`} />
            {worst && <Flag ok={worst.expenses <= typical * 1.05} title={`${MONTHS[worst.month - 1]} is the heaviest month`} text={`Expected ${money(worst.expenses, 0)}, ${worst.expenses >= typical ? `${money(worst.expenses - typical, 0)} above` : `${money(typical - worst.expenses, 0)} below`} the window average. Last year's seasonality is already in.`} />}
            <Flag ok={fc[0].high <= fc[0].income * (1 - goal / 100)} title="Worst case this month" text={`If spending lands at the top of the range (${money(fc[0].high, 0)}), you would keep ${money(fc[0].income - fc[0].high, 0)} (${fc[0].income > 0 ? (((fc[0].income - fc[0].high) / fc[0].income) * 100).toFixed(0) : 0}%).`} />
          </ul>
        </Card>
      </div>

      {/* 3 — what if */}
      <Card title={`What if… over the next ${horizon} months`} subtitle="Move a lever and see what it is worth. Nothing is saved; it is just a preview."
        right={touched && <button className={btnGhost} onClick={reset}><RotateCcw size={14} />Reset</button>}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <div className="space-y-5">
            <Lever label="Spend less" value={cut} min={0} max={30} step={1} suffix="%" hint={`about ${money(typical * cut / 100, 0)} a month`} onChange={setCut} />
            <Lever label="Earn more" value={incomeUp} min={0} max={30} step={1} suffix="%" hint={`about ${money((sum(pts.map(p => p.income)) / pts.length) * incomeUp / 100, 0)} a month`} onChange={setIncomeUp} />
            <Lever label="Set aside extra" value={extra} min={0} max={1500} step={25} prefix="$" suffix=" /mo" hint="automatic transfer on payday" onChange={setExtra} />
          </div>
          <div>
            <div className="grid grid-cols-3 gap-3">
              <Tile label="You would save" value={what.saving} />
              <Tile label="Saving rate" value={what.rate * 100} fmt={n => `${n.toFixed(1)}%`} />
              <Tile label="vs. today's pace" value={what.gain} fmt={n => `${n >= 0 ? '+' : '−'}${money(Math.abs(n), 0)}`} good={what.gain >= 0} muted={!touched} />
            </div>
            <div className="mt-3 h-48">
              <ResponsiveContainer>
                <ComposedChart data={saveData} margin={{ left: 0, right: 8, top: 8 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} width={52} />
                  <Tooltip content={<ChartTooltip />} />
                  <ReferenceLine y={0} stroke="#94a3b8" />
                  <Bar dataKey="Saved" fill="#1f5c44" radius={[6, 6, 0, 0]} />
                  <Line type="monotone" dataKey="Goal" name="Goal per month" stroke="#e3a21a" strokeWidth={2} strokeDasharray="5 4" dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-xs text-slate-500">Today's pace saves {money(base.saving, 0)} over {horizon} months ({(base.rate * 100).toFixed(1)}% of income). Bars are saved per month; the dashed line is your {goal}% goal.</p>
          </div>
        </div>
      </Card>

      {/* 4 — drivers */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <Card title="What is moving your costs" subtitle="Monthly average, last 3 months vs the 3 before">
          {drv.length === 0 ? <p className="text-sm text-slate-500">Needs at least 4 finished months with categories.</p> : (
            <ul className="space-y-2.5">
              {drv.map(d => {
                const up = d.delta > 0, w = Math.min(100, (Math.abs(d.delta) / Math.max(...drv.map(x => Math.abs(x.delta)))) * 100);
                return (
                  <li key={d.id} className="text-sm">
                    <div className="flex items-center justify-between gap-2"><span className="font-medium text-slate-800">{d.name}</span>
                      <span className={`tabular inline-flex items-center gap-1 text-xs font-semibold ${up ? 'text-rose-600' : 'text-emerald-700'}`}>{up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{money(Math.abs(d.delta), 0)}/mo</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${w}%`, background: up ? '#b4503a' : '#1f5c44' }} /></div>
                    <p className="tabular mt-0.5 text-xs text-slate-400">{money(d.before, 0)} → {money(d.recent, 0)}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Next months at a glance" subtitle="Expected income, spending and what is left">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-400"><th className="pb-2 font-medium">Month</th><th className="pb-2 text-right font-medium">Income</th><th className="pb-2 text-right font-medium">Spend</th><th className="pb-2 text-right font-medium">Saved</th><th className="pb-2 text-right font-medium">Rate</th></tr></thead>
              <tbody>
                {pts.map((f, i) => {
                  const s = f.income - f.expenses, rate = f.income > 0 ? s / f.income : 0;
                  return (
                    <tr key={i} className="border-t border-slate-100">
                      <td className="py-2 font-medium text-slate-800">{MONTHS[f.month - 1]} {String(f.year).slice(2)}{i === 0 && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">now</span>}</td>
                      <td className="tabular py-2 text-right text-slate-600">{money(f.income, 0)}</td>
                      <td className="tabular py-2 text-right text-slate-600">{money(f.expenses, 0)}</td>
                      <td className="tabular py-2 text-right font-semibold text-slate-900">{money(s, 0)}</td>
                      <td className={`tabular py-2 text-right text-xs font-semibold ${rate * 100 >= goal ? 'text-emerald-700' : 'text-amber-600'}`}>{(rate * 100).toFixed(0)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-slate-500">Forecast = your last 3 months, nudged by last year's same-month pattern. Rent and bills you already logged count as spent.</p>
        </Card>
      </div>
    </div>
  );
}

function Flag({ ok, title, text }: { ok: boolean; title: string; text: string }) {
  return (
    <li className="flex gap-3">
      <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${ok ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>{ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}</span>
      <span><b className="block text-slate-900">{title}</b><span className="leading-relaxed text-slate-600">{text}</span></span>
    </li>
  );
}

function Lever({ label, value, min, max, step, prefix = '', suffix, hint, onChange }: { label: string; value: number; min: number; max: number; step: number; prefix?: string; suffix: string; hint: string; onChange: (n: number) => void }) {
  return (
    <label className="block text-sm">
      <span className="flex items-baseline justify-between font-medium text-slate-700">{label}<b className="tabular text-slate-900">{prefix}{value}{suffix}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)} className="mt-2 w-full accent-[#1f5c44]" />
      <span className="text-xs text-slate-400">{hint}</span>
    </label>
  );
}

function Tile({ label, value, fmt = (n: number) => money(n, 0), good, muted }: { label: string; value: number; fmt?: (n: number) => string; good?: boolean; muted?: boolean }) {
  const tone = muted || good == null ? 'text-slate-900' : good ? 'text-emerald-700' : 'text-rose-600';
  return (
    <div className="rounded-2xl bg-slate-50/80 p-3 ring-1 ring-slate-200/60">
      <p className="text-xs text-slate-400">{label}</p>
      <p className={`tabular mt-1 text-lg font-semibold tracking-tight sm:text-xl ${tone}`}><CountUp value={value} format={fmt} ms={500} /></p>
    </div>
  );
}
