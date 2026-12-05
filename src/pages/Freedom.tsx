import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Hourglass, Landmark, Sailboat, Wallet } from 'lucide-react';
import { useAccounts, useMonths } from '../api';
import { money } from '../lib/calc';
import { addMonths, baseline, coastNumber, fiNumber, fmtDuration, monthsToTarget, trajectory } from '../lib/freedom';
import ExportMenu from '../components/ExportMenu';
import { freedomSheet } from '../lib/excel/pageSheets';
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
        actions={<ExportMenu file="Freedom-clock" build={() => freedomSheet({ invested: b.invested, monthlySpend: b.spend, spendAdj, monthly, ret, swr, years })} />} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Freedom in" value={fmtDuration(m)} tone="green" icon={Hourglass} hint={date ? date.toLocaleString('en-CA', { month: 'long', year: 'numeric' }) : 'raise savings or return'} />
        <Kpi label="Freedom number" value={money(target)} tone="indigo" icon={Landmark} hint={`${money(annualSpend, 0)}/yr ÷ ${swr.toFixed(2)}%`} />
        <Kpi label="Invested today" value={money(b.invested)} tone="blue" icon={Wallet} hint={`${(progress * 100).toFixed(2)}% of the way`} />
        <Kpi label="Coast number" value={money(coast)} tone="amber" icon={Sailboat} hint={b.invested >= coast ? 'You can stop saving and still arrive' : `to stop saving, in ${retireIn} yrs`} />
      </div>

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
