import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Clock, Coffee, Hourglass, Wallet } from 'lucide-react';
import { useAllExpenses, useCategories, useMonths } from '../api';
import { money } from '../lib/calc';
import { baseline, categoryAverages } from '../lib/freedom';
import { hourlyRate, hoursPerMonth } from '../lib/lens';
import ExportMenu from '../components/ExportMenu';
import { hoursSheet } from '../lib/excel/pageSheets';
import { COLORS, Card, ChartTooltip, EmptyState, GRID, Kpi, PageHeader } from '../components/ui';

const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
const hrs = (h: number) => `${h.toFixed(2)} h`;

export default function LifeHours() {
  const months = useMonths().data ?? [];
  const cats = useCategories().data ?? [];
  const expenses = useAllExpenses().data ?? [];
  const [week, setWeek] = useState(40);
  const [price, setPrice] = useState(120);
  const b = useMemo(() => baseline(months, [], 6), [months]);
  const rows = useMemo(() => categoryAverages(months, expenses, cats).slice(0, 10), [months, expenses, cats]);

  if (b.months < 3 || b.income <= 0) return (
    <div className="space-y-6"><PageHeader title="Life hours" subtitle="What things cost in the only currency you can't earn back: time." />
      <EmptyState title="Not enough history yet" text="Log at least 3 finished months of income and spending." /></div>
  );

  const rate = hourlyRate(b.income, week), hm = hoursPerMonth(week);
  const data = rows.map(r => ({ name: r.name, Hours: +(r.avg / rate).toFixed(2), avg: r.avg }));
  const spendH = b.spend / rate, savedH = Math.max(0, b.saved) / rate;
  const workDays = (spendH / (week / 5)) * 12;

  return (
    <div className="space-y-6">
      <PageHeader title="Life hours" subtitle="Every dollar was paid for with minutes of your life. See what your spending really costs."
        actions={<ExportMenu file="Life-hours" build={() => hoursSheet({ income: b.income, week, saved: b.saved, spend: b.spend, cats: rows })} />} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Your hour is worth" value={money(rate)} tone="green" icon={Clock} hint={`${hm.toFixed(2)} work hours a month`} />
        <Kpi label="Hours spent living" value={hrs(spendH)} tone="rose" icon={Hourglass} hint={`${((spendH / hm) * 100).toFixed(2)}% of the month`} />
        <Kpi label="Hours you keep" value={hrs(savedH)} tone="blue" icon={Wallet} hint="work that turns into savings" />
        <Kpi label="Work days a year" value={workDays.toFixed(2)} tone="amber" icon={Coffee} hint="just to pay for living" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title="Where your hours go" subtitle="Work hours per month, by category">
          <div className="h-[26rem]">
            <ResponsiveContainer>
              <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid stroke={GRID} horizontal={false} />
                <XAxis type="number" {...axis} /><YAxis type="category" dataKey="name" {...axis} width={110} />
                <Tooltip content={<ChartTooltip fmt={(v: number) => hrs(v)} />} />
                <Bar dataKey="Hours" radius={[0, 6, 6, 0]}>{data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <div className="space-y-6">
          <Card title="Your week" subtitle="Sets what an hour is worth">
            <label className="block text-sm"><span className="flex justify-between font-medium text-slate-700">Work hours per week<b className="tabular text-slate-900">{week}</b></span>
              <input type="range" min={10} max={70} step={1} value={week} onChange={e => setWeek(+e.target.value)} className="mt-2 w-full accent-[#1f5c44]" /></label>
            <p className="mt-3 text-xs text-slate-500">Uses your average income of {money(b.income)} a month, so unpaid overtime lowers the value of your hour.</p>
          </Card>
          <Card title="Price check" subtitle="Is it worth it?">
            <label className="block text-sm"><span className="flex justify-between font-medium text-slate-700">Something costs<b className="tabular text-slate-900">{money(price, 0)}</b></span>
              <input type="range" min={5} max={5000} step={5} value={price} onChange={e => setPrice(+e.target.value)} className="mt-2 w-full accent-[#1f5c44]" /></label>
            <p className="display mt-4 text-3xl text-slate-900">{hrs(price / rate)}</p>
            <p className="text-sm text-slate-500">of your life, about {(price / rate / (week / 5)).toFixed(2)} work days.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
