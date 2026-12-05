import { useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FlaskConical, PiggyBank, Timer, TrendingUp } from 'lucide-react';
import { useAccounts, useAllExpenses, useCategories, useMonths } from '../api';
import { money, sum } from '../lib/calc';
import { baseline, categoryAverages, fiNumber, fmtDuration, monthsToTarget, trajectory } from '../lib/freedom';
import ExportMenu from '../components/ExportMenu';
import { labSheet } from '../lib/excel/pageSheets';
import { Card, ChartTooltip, EmptyState, GRID, Kpi, PageHeader, btnGhost } from '../components/ui';

const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
const k = (v: number) => (Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${(v / 1000).toFixed(2)}k`);

export default function Lab() {
  const months = useMonths().data ?? [];
  const accounts = useAccounts().data ?? [];
  const cats = useCategories().data ?? [];
  const expenses = useAllExpenses().data ?? [];
  const b = useMemo(() => baseline(months, accounts), [months, accounts]);
  const top = useMemo(() => categoryAverages(months, expenses, cats).slice(0, 8), [months, expenses, cats]);
  const [cut, setCut] = useState<Record<number, number>>({});
  const [extra, setExtra] = useState(0);
  const [ret, setRet] = useState(5);
  const [horizon, setHorizon] = useState(10);

  if (b.months < 3 || !top.length) return (
    <div className="space-y-6"><PageHeader title="What-if lab" subtitle="Change a habit, see what it does to your future." />
      <EmptyState title="Not enough history yet" text="Log at least 3 finished months and the lab opens." /></div>
  );

  const freed = sum(top.map(c => (c.avg * (cut[c.id] ?? 0)) / 100));
  const base = trajectory(b.invested, b.saved, ret, horizon);
  const scen = trajectory(b.invested, b.saved + freed + extra, ret, horizon);
  const data = base.map((v, i) => ({ name: i === 0 ? 'Now' : `Y${i}`, Today: Math.round(v), 'With changes': Math.round(scen[i]) }));
  const gain = scen[horizon] - base[horizon];
  const mBase = monthsToTarget(b.invested, b.saved, ret, fiNumber(b.spend * 12, 4));
  const mScen = monthsToTarget(b.invested, b.saved + freed + extra, ret, fiNumber((b.spend - freed) * 12, 4));
  const sooner = mBase != null && mScen != null ? mBase - mScen : null;
  const any = freed > 0 || extra > 0;

  return (
    <div className="space-y-6">
      <PageHeader title="What-if lab" subtitle="Drag a category down and watch the money you keep compound into your future."
        actions={<>{any && <button className={btnGhost} onClick={() => { setCut({}); setExtra(0); }}>Reset</button>}
          <ExportMenu file="What-if-lab" build={() => labSheet({ cats: top.map(c => ({ name: c.name, avg: c.avg, cut: cut[c.id] ?? 0 })), invested: b.invested, saved: b.saved, extra, ret, horizon })} /></>} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Freed per month" value={money(freed + extra)} tone="green" icon={PiggyBank} hint={`${money((freed + extra) * 12, 0)} a year`} />
        <Kpi label={`Extra wealth in ${horizon} yrs`} value={money(gain, 0)} tone="indigo" icon={TrendingUp} hint={`at ${ret.toFixed(2)}% growth`} />
        <Kpi label="Freedom sooner by" value={sooner && sooner > 0 ? fmtDuration(sooner) : '—'} tone="amber" icon={Timer} hint="vs today's habits" />
        <Kpi label={`Wealth in ${horizon} yrs`} value={money(scen[horizon], 0)} tone="blue" icon={FlaskConical} hint={`vs ${money(base[horizon], 0)} today`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <Card title="Two futures" subtitle="Investments over time (today's dollars)" right={
          <div className="inline-flex gap-1 rounded-lg bg-slate-200/60 p-0.5 text-xs font-semibold">
            {[5, 10, 20, 30].map(h => <button key={h} onClick={() => setHorizon(h)} className={`min-h-0 rounded-md px-2.5 py-1 ${horizon === h ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{h}y</button>)}
          </div>}>
          <div className="h-80">
            <ResponsiveContainer>
              <LineChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} width={64} />
                <Tooltip content={<ChartTooltip />} /><Legend />
                <Line type="monotone" dataKey="Today" stroke="#94a3b8" strokeWidth={2} strokeDasharray="5 4" dot={false} />
                <Line type="monotone" dataKey="With changes" stroke="#1f5c44" strokeWidth={3} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Your levers" subtitle="Average monthly spend, last 6 months">
          <ul className="space-y-4">
            {top.map(c => (
              <li key={c.id}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium text-slate-700">{c.name}</span>
                  <span className="tabular text-slate-500">{money(c.avg)} {(cut[c.id] ?? 0) > 0 && <b className="text-emerald-700">→ {money(c.avg * (1 - (cut[c.id] ?? 0) / 100))}</b>}</span>
                </div>
                <input aria-label={`Cut ${c.name}`} type="range" min={0} max={100} step={5} value={cut[c.id] ?? 0} onChange={e => setCut({ ...cut, [c.id]: +e.target.value })} className="mt-1 w-full accent-[#1f5c44]" />
                <p className="text-right text-[11px] text-slate-400">cut {(cut[c.id] ?? 0).toFixed(2)}%</p>
              </li>
            ))}
            <li className="border-t border-slate-200 pt-4">
              <div className="flex items-baseline justify-between text-sm"><span className="font-medium text-slate-700">Extra saved per month</span><b className="tabular text-slate-900">{money(extra)}</b></div>
              <input aria-label="Extra saved per month" type="range" min={0} max={2000} step={25} value={extra} onChange={e => setExtra(+e.target.value)} className="mt-1 w-full accent-[#1f5c44]" />
            </li>
            <li>
              <div className="flex items-baseline justify-between text-sm"><span className="font-medium text-slate-700">Real return per year</span><b className="tabular text-slate-900">{ret.toFixed(2)}%</b></div>
              <input aria-label="Real return" type="range" min={0} max={10} step={0.25} value={ret} onChange={e => setRet(+e.target.value)} className="mt-1 w-full accent-[#1f5c44]" />
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
