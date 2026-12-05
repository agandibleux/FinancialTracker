import { useMemo, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarClock, Gauge, Telescope, Wallet } from 'lucide-react';
import { useMonths } from '../api';
import { MONTHS, money } from '../lib/calc';
import { completeMonths } from '../lib/freedom';
import { dailyAllowance, forecast } from '../lib/lens';
import ExportMenu from '../components/ExportMenu';
import { forecastSheet } from '../lib/excel/pageSheets';
import { Card, ChartTooltip, EmptyState, GRID, Kpi, PageHeader } from '../components/ui';

const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
const k = (v: number) => `$${(v / 1000).toFixed(2)}k`;

export default function Forecast() {
  const months = useMonths().data ?? [];
  const [goal, setGoal] = useState(20);
  const fc = useMemo(() => forecast(months, 4), [months]);

  if (!fc.length) return (
    <div className="space-y-6"><PageHeader title="Crystal ball" subtitle="Where this month and the next ones are heading." />
      <EmptyState title="Not enough history yet" text="Log at least 3 finished months and the forecast appears." /></div>
  );

  const now = new Date();
  const cur = months.find(m => m.year === now.getFullYear() && m.month === now.getMonth() + 1);
  const spent = cur ? cur.expenses - (cur.one_off ?? 0) : 0;
  const allow = dailyAllowance(fc[0].income, spent, goal);
  const over = allow.room < 0;
  const hist = completeMonths(months).slice(-6).map(m => ({ name: `${MONTHS[m.month - 1]} ${String(m.year).slice(2)}`, Actual: Math.round(m.expenses - (m.one_off ?? 0)) }));
  const future = fc.map(f => ({ name: `${MONTHS[f.month - 1]} ${String(f.year).slice(2)}`, Forecast: Math.round(f.expenses), band: [Math.round(f.low), Math.round(f.high)] as [number, number] }));
  const data = [...hist, ...future];
  const next = fc[1] ?? fc[0];

  return (
    <div className="space-y-6">
      <PageHeader title="Crystal ball" subtitle="A forecast built from your run-rate and last year's seasonality, plus what you can safely spend today."
        actions={<ExportMenu file="Crystal-ball" build={() => forecastSheet({ goal, income: fc[0].income, spent, daysLeft: allow.daysLeft, points: fc })} />} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Safe to spend today" value={over ? money(0) : money(allow.perDay)} tone={over ? 'rose' : 'green'} icon={Gauge} hint={over ? `${money(-allow.room)} over this month's plan` : `${allow.daysLeft} days left, keeping ${goal.toFixed(2)}%`} />
        <Kpi label="Spent so far" value={money(spent)} tone="blue" icon={Wallet} hint="this month, no one-offs" />
        <Kpi label="Expected this month" value={money(fc[0].expenses)} tone="indigo" icon={CalendarClock} hint={`likely ${money(fc[0].low, 0)} to ${money(fc[0].high, 0)}`} />
        <Kpi label={`Expected ${MONTHS[next.month - 1]}`} value={money(next.expenses)} tone="amber" icon={Telescope} hint={`income about ${money(next.income, 0)}`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card title="Spending: past and next months" subtitle="Shaded band is the range your last 6 months suggest">
          <div className="h-80">
            <ResponsiveContainer>
              <ComposedChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} width={60} />
                <Tooltip content={<ChartTooltip />} /><Legend />
                <Area dataKey="band" name="Likely range" stroke="none" fill="#e3a21a" fillOpacity={0.22} legendType="none" tooltipType="none" />
                <Line type="monotone" dataKey="Actual" stroke="#1f5c44" strokeWidth={3} dot />
                <Line type="monotone" dataKey="Forecast" stroke="#b4503a" strokeWidth={3} strokeDasharray="6 4" dot />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Your goal" subtitle="Share of income to keep">
          <label className="block text-sm"><span className="flex justify-between font-medium text-slate-700">Keep<b className="tabular text-slate-900">{goal.toFixed(2)}%</b></span>
            <input type="range" min={0} max={50} step={1} value={goal} onChange={e => setGoal(+e.target.value)} className="mt-2 w-full accent-[#1f5c44]" /></label>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">Room this month: <b>{money(allow.room)}</b> = expected income {money(fc[0].income, 0)} minus the {goal.toFixed(2)}% you keep, minus {money(spent, 0)} already spent.</p>
          <p className="mt-2 text-xs text-slate-500">Rent and bills you've already logged count as spent, so the daily number is what's left for everything else.</p>
        </Card>
      </div>
    </div>
  );
}
