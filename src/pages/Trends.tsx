import { useMemo, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, Cell, CartesianGrid, ComposedChart, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Minus, PiggyBank, TrendingUp, Wallet, Flame } from 'lucide-react';
import { useAccountHistory, useAllExpenses, useCategories, useMonths } from '../api';
import { MONTHS, money, movingAvg, sum } from '../lib/calc';
import { compareYears, pctChange } from '../lib/yoy';
import type { MonthSummary } from '../lib/types';
import { COLORS, Card, ChartTooltip, CrossTable, GRID, Kpi, MonthNav, PageHeader, Tabs, inputCls } from '../components/ui';
import { Dropdown } from '../components/controls';

type Section = 'all' | 'cash' | 'spending' | 'saving' | 'worth' | 'yoy';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'all', label: 'Everything' }, { id: 'cash', label: 'Cash flow' }, { id: 'spending', label: 'Spending' },
  { id: 'saving', label: 'Saving' }, { id: 'worth', label: 'Net worth' }, { id: 'yoy', label: 'Year over year' },
];

const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
const k = (v: number) => `${v < 0 ? '-' : ''}$${(Math.abs(v) / 1000).toFixed(2)}k`;
const pctFmt = (v: number) => `${v.toFixed(2)}%`;
const saved = (m: MonthSummary) => m.actual ?? m.predicted;

type MetricKey = 'income' | 'expenses' | 'living' | 'utility' | 'saved';
const METRICS: Record<MetricKey, { label: string; get: (m: MonthSummary) => number }> = {
  income: { label: 'Money in', get: m => m.income }, expenses: { label: 'Money out', get: m => m.expenses },
  living: { label: 'Living cost', get: m => m.living }, utility: { label: 'Utilities', get: m => m.utility }, saved: { label: 'Saved', get: saved },
};
// rows of the "this month vs last month" table; goodUp = is an increase good news?
const COMPARE: { label: string; get: (m: MonthSummary) => number; goodUp: boolean; bold?: boolean }[] = [
  { label: 'Money in', get: m => m.income, goodUp: true },
  { label: 'Money out', get: m => m.expenses, goodUp: false, bold: true },
  { label: 'Fixed costs', get: m => m.fixed, goodUp: false },
  { label: 'Utilities', get: m => m.utility, goodUp: false },
  { label: 'Everyday spending (living cost)', get: m => m.living, goodUp: false },
  { label: 'One-off & big purchases', get: m => m.expenses - m.fixed - m.utility - m.living, goodUp: false },
  { label: 'Saved', get: saved, goodUp: true, bold: true },
];

function Delta({ diff, goodUp }: { diff: number; goodUp: boolean }) {
  if (Math.abs(diff) < 0.005) return <span className="inline-flex items-center gap-1 text-slate-400"><Minus size={14} />no change</span>;
  const good = goodUp ? diff > 0 : diff < 0;
  return <span className={`inline-flex items-center gap-1 font-semibold ${good ? 'text-emerald-600' : 'text-rose-600'}`}>{diff > 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}{diff > 0 ? '+' : '−'}{money(Math.abs(diff))}</span>;
}

const goodUp = (key: MetricKey) => key === 'income' || key === 'saved';
const signed = (v: number) => `${v >= 0 ? '+' : '−'}${money(Math.abs(v))}`;

function CompareRow({ label, was, now, goodUp }: { label: string; was: number; now: number; goodUp: boolean }) {
  const pct = pctChange(now, was);
  return (
    <tr>
      <td className="px-3 py-2.5 text-slate-700">{label}</td>
      <td className="tabular px-3 py-2.5 text-right text-slate-500">{money(was)}</td>
      <td className="tabular px-3 py-2.5 text-right text-slate-900">{money(now)}</td>
      <td className="tabular px-3 py-2.5 text-right"><Delta diff={now - was} goodUp={goodUp} /></td>
      <td className="tabular px-3 py-2.5 text-right text-slate-500">{pct == null ? '—' : `${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(2)}%`}</td>
    </tr>
  );
}

export default function Trends() {
  const months = useMonths().data ?? [];
  const cats = useCategories().data ?? [];
  const expenses = useAllExpenses().data ?? [];
  const [range, setRange] = useState(12);
  const [includeCurrent, setIncludeCurrent] = useState(false);
  const [metric, setMetric] = useState<MetricKey>('expenses');
  const [catId, setCatId] = useState<number | null>(null);
  const [sel, setSel] = useState<{ y: number; m: number } | null>(null);
  const [section, setSection] = useState<Section>('all');
  const [yearPick, setYearPick] = useState<number | null>(null);
  const [againstPick, setAgainstPick] = useState<number | null>(null);
  const history = useAccountHistory().data ?? [];
  const show = (s: Section) => section === 'all' || section === s;

  // months we can trust: have income, and (unless asked) are already over
  const nowKey = new Date().getFullYear() * 12 + new Date().getMonth();
  const base = useMemo(() => months.filter(m => m.income > 0 && (includeCurrent || m.year * 12 + m.month - 1 < nowKey)), [months, includeCurrent, nowKey]);
  const view = range ? base.slice(-range) : base;
  const label = (m: MonthSummary) => `${MONTHS[m.month - 1]} ${String(m.year).slice(2)}`;

  const series = useMemo(() => {
    const sv = view.map(saved), out = view.map(m => m.expenses), lv = view.map(m => m.living);
    const sAvg = movingAvg(sv), lAvg = movingAvg(lv), oAvg = movingAvg(out);
    return view.map((m, i) => {
      const prev = base[base.indexOf(m) - 1];
      return {
        name: label(m), 'Money in': m.income, 'Money out': m.expenses, Saved: sv[i], 'Saved (3-month trend)': sAvg[i],
        'Money out (3-month trend)': oAvg[i], 'Living cost': lv[i], 'Living (3-month trend)': lAvg[i],
        Fixed: m.fixed, Utilities: m.utility, 'Everyday': m.living, 'One-off': Math.max(0, m.expenses - m.fixed - m.utility - m.living),
        'To cash': m.to_cash, 'To investments': m.to_investments, Income: m.income,
        rate: (sv[i] / m.income) * 100, change: prev && prev.expenses ? ((m.expenses - prev.expenses) / prev.expenses) * 100 : 0,
      };
    });
  }, [view, base]);
  const avgRate = series.length ? sum(series.map(s => s.rate)) / series.length : 0;

  // running total saved over the period
  const cumulative = useMemo(() => { let t = 0; return series.map(s => ({ name: s.name, 'Total saved': (t += s.Saved) })); }, [series]);

  // headline numbers: the chosen period vs the same-length period right before it (as far back as records go)
  const kpis = useMemo(() => {
    const end = base.length - view.length;
    const before = base.slice(Math.max(0, end - view.length), end);
    const avg = (ms: MonthSummary[], f: (m: MonthSummary) => number) => (ms.length ? sum(ms.map(f)) / ms.length : 0);
    const pct = (a: number, b: number) => (b ? ((a - b) / Math.abs(b)) * 100 : null);
    const spend = avg(view, m => m.expenses), spendBefore = avg(before, m => m.expenses);
    const inc = avg(view, m => m.income), incBefore = avg(before, m => m.income);
    const rate = (ms: MonthSummary[]) => { const i = sum(ms.map(m => m.income)); return i ? (sum(ms.map(saved)) / i) * 100 : 0; };
    const best = view.reduce((b, m) => (saved(m) > saved(b) ? m : b), view[0]);
    return { n: view.length, prevN: before.length, spend, spendD: before.length ? pct(spend, spendBefore) : null, inc, incD: before.length ? pct(inc, incBefore) : null,
      rate: rate(view), rateD: before.length ? rate(view) - rate(before) : null, best, total: sum(view.map(saved)) };
  }, [view, base]);
  const period = `last ${kpis.n} mo${kpis.prevN ? ` vs ${kpis.prevN} before` : ''}`;

  // top spending categories: this period vs the same-length period before
  const topCats = useMemo(() => {
    const idx = base.indexOf(view[0]); const prevView = base.slice(Math.max(0, idx - view.length), idx);
    const root = (id: number) => { const c = cats.find(x => x.id === id); return c?.parent_id ?? id; };
    const tally = (ms: MonthSummary[]) => { const keys = new Set(ms.map(m => m.year * 12 + m.month)); const t = new Map<number, number>();
      for (const e of expenses) if (keys.has(e.year * 12 + e.month)) t.set(root(e.category_id), (t.get(root(e.category_id)) ?? 0) + e.amount); return t; };
    const now = tally(view), was = tally(prevView), all = sum([...now.values()]);
    return [...now.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => ({
      id, name: cats.find(c => c.id === id)?.name ?? '?', total: v, share: all ? (v / all) * 100 : 0, avg: v / view.length,
      change: prevView.length && was.get(id) ? ((v - was.get(id)!) / was.get(id)!) * 100 : null,
    }));
  }, [view, base, expenses, cats]);

  // net worth by month from account snapshots (latest balance of each account up to month end)
  const worth = useMemo(() => {
    if (!history.length) return [];
    const byAcc = new Map<number, { date: string; balance: number }[]>();
    for (const h of history) byAcc.set(h.account_id, [...(byAcc.get(h.account_id) ?? []), h]);
    byAcc.forEach(v => v.sort((a, b) => a.date.localeCompare(b.date)));
    return view.map(m => {
      const end = `${m.year}-${String(m.month).padStart(2, '0')}-31`;
      let total = 0, any = false;
      byAcc.forEach(v => { const h = [...v].reverse().find(x => x.date <= end); if (h) { total += h.balance; any = true; } });
      return { name: label(m), 'Net worth': any ? total : undefined };
    });
  }, [history, view]);
  const worthPts = worth.filter(w => w['Net worth'] != null);

  // month vs previous month
  const cur = (sel && base.find(m => m.year === sel.y && m.month === sel.m)) || base[base.length - 1];
  const prev = cur ? base[base.indexOf(cur) - 1] : undefined;

  // year-on-year figures use finished months only: a month still running would look like a drop
  const done = base.filter(m => m.year * 12 + m.month - 1 < nowKey);
  // any two years can be set side by side; by default this year (or the latest on record) and the one before
  const doneYears = [...new Set(done.map(m => m.year))].sort((a, b) => b - a);
  const cmpYear = yearPick && doneYears.includes(yearPick) ? yearPick : doneYears[0];
  const others = doneYears.filter(y => y !== cmpYear);
  const against = againstPick && others.includes(againstPick) ? againstPick : others.find(y => y < cmpYear) ?? others[0];
  const compare = (get: (m: MonthSummary) => number) => compareYears(done, cmpYear, get, against);
  const cmp = compare(METRICS[metric].get);

  // the chart: one line for each of the two years, across Jan..Dec
  const years = [against, cmpYear].filter(Boolean);
  const yoy = MONTHS.map((name, i) => {
    const row: Record<string, number | string | undefined> = { name };
    for (const y of years) { const m = base.find(x => x.year === y && x.month === i + 1); row[String(y)] = m ? METRICS[metric].get(m) : undefined; }
    return row;
  });

  // one category (with its sub-categories) over time
  const options = cats.filter(c => !c.parent_id && expenses.some(e => e.category_id === c.id || cats.some(k2 => k2.parent_id === c.id && k2.id === e.category_id)));
  const chosen = options.find(c => c.id === catId) ?? options.find(c => c.name === 'Utilities') ?? options[0];
  const catSeries = useMemo(() => {
    if (!chosen) return [];
    const ids = new Set([chosen.id, ...cats.filter(c => c.parent_id === chosen.id).map(c => c.id)]);
    const vals = view.map(m => sum(expenses.filter(e => e.year === m.year && e.month === m.month && ids.has(e.category_id)).map(e => e.amount)));
    const avg = movingAvg(vals);
    return view.map((m, i) => ({ name: label(m), [chosen.name]: vals[i], '3-month trend': avg[i] }));
  }, [chosen, view, expenses, cats]);

  if (base.length < 2) return <div className="space-y-4 sm:space-y-6"><PageHeader title="Trends" /><Card>Add at least two months with income to see trends.</Card></div>;

  const headline = cur && prev ? (() => {
    const inc = cur.income - prev.income, out = cur.expenses - prev.expenses, sv = saved(cur) - saved(prev);
    const w = (d: number, up: string, down: string) => `${money(Math.abs(d))} ${d >= 0 ? up : down}`;
    return `Compared with ${MONTHS[prev.month - 1]} ${prev.year}, you earned ${w(inc, 'more', 'less')}, spent ${w(out, 'more', 'less')} and saved ${w(sv, 'more', 'less')}.`;
  })() : '';

  const yearPickers = against ? (
    <div className="flex items-center gap-2 text-sm text-slate-500">
      <Dropdown className="!w-24" aria-label="Year" value={cmpYear} onChange={e => setYearPick(Number(e.target.value))}>{doneYears.map(y => <option key={y} value={y}>{y}</option>)}</Dropdown>
      vs
      <Dropdown className="!w-24" aria-label="Compared with" value={against} onChange={e => setAgainstPick(Number(e.target.value))}>{others.map(y => <option key={y} value={y}>{y}</option>)}</Dropdown>
    </div>
  ) : null;

  // extra figures for the pair, over the months both years have
  const inc = compare(METRICS.income.get), kept = compare(saved);
  const rateNow = inc.total ? (kept.total / inc.total) * 100 : 0, rateWas = inc.totalWas ? (kept.totalWas / inc.totalWas) * 100 : 0;
  const left = compare(m => m.income - m.expenses), fixed = compare(m => m.fixed), oneOff = compare(m => m.expenses - m.fixed - m.utility - m.living);
  const top = (c: typeof cmp) => [...c.rows].sort((a, b) => b.now - a.now)[0];
  const priciest = top(compare(METRICS.expenses.get)), bestSaving = top(kept);

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Trends"
        actions={<>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={includeCurrent} onChange={e => setIncludeCurrent(e.target.checked)} />Include current &amp; estimated months</label>
          {/* year over year picks its own years, so a month range has nothing to act on there */}
          {section !== 'yoy' && <Dropdown className="!w-auto" value={range} onChange={e => setRange(Number(e.target.value))}>
            <option value={6}>Last 6 months</option><option value={12}>Last 12 months</option><option value={24}>Last 24 months</option><option value={0}>All months</option>
          </Dropdown>}
        </>} />

      <Tabs tabs={SECTIONS} value={section} onChange={setSection} />

      {section === 'all' && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Kpi label="Avg money out" tone="rose" icon={Flame} value={money(kpis.spend)} delta={kpis.spendD} goodWhenUp={false} hint={period} spark={series.map(s => s['Money out'])} />
          <Kpi label="Avg money in" tone="green" icon={Wallet} value={money(kpis.inc)} delta={kpis.incD} hint={period} spark={series.map(s => s['Money in'])} />
          <Kpi label="Savings rate" tone="blue" icon={PiggyBank} value={pctFmt(kpis.rate)} delta={kpis.rateD} hint={period} spark={series.map(s => s.rate)} />
          <Kpi label="Total saved" tone="indigo" icon={TrendingUp} value={money(kpis.total)} hint={`best: ${MONTHS[kpis.best.month - 1]} ${kpis.best.year}`} spark={cumulative.map(c => c['Total saved'])} />
        </div>
      )}

      {/* month vs previous month */}
      {section === 'all' && cur && (
        <Card title="Month vs previous month" subtitle={headline}
          right={<MonthNav year={cur.year} month={cur.month} months={base} onChange={(y, m) => setSel({ y, m })} />}>
          {prev ? (
            <CrossTable>
              <table className="w-full text-[15px]">
                <thead><tr className="text-left text-sm text-slate-500">
                  <th className="px-3 py-2.5 font-medium">&nbsp;</th>
                  <th className="px-3 py-2.5 text-right font-medium">{MONTHS[prev.month - 1]} {prev.year}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{MONTHS[cur.month - 1]} {cur.year}</th>
                  <th className="px-3 py-2.5 text-right font-medium">Change</th>
                  <th className="px-3 py-2.5 text-right font-medium">%</th>
                </tr></thead>
                <tbody>
                  {COMPARE.map(r => {
                    const a = r.get(prev), b = r.get(cur), d = b - a;
                    return (
                      <tr key={r.label} className={r.bold ? 'font-semibold' : ''}>
                        <td className="px-3 py-2.5 text-slate-700">{r.label}</td>
                        <td className="tabular px-3 py-2.5 text-right text-slate-500">{money(a)}</td>
                        <td className="tabular px-3 py-2.5 text-right text-slate-900">{money(b)}</td>
                        <td className="tabular px-3 py-2.5 text-right"><Delta diff={d} goodUp={r.goodUp} /></td>
                        <td className="tabular px-3 py-2.5 text-right text-slate-500">{a ? `${d >= 0 ? '+' : '−'}${Math.abs((d / a) * 100).toFixed(2)}%` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CrossTable>
          ) : <p className="text-sm text-slate-500">This is the first month on record – nothing to compare with yet.</p>}
        </Card>
      )}

      <div className="grid gap-4 sm:gap-6 xl:grid-cols-2">
        {show('cash') && <Card title="Money in vs money out" subtitle="Where the two lines are far apart, you are saving.">
          <ResponsiveContainer width="100%" height={290}>
            <LineChart data={series} margin={{ left: -8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} />
              <Tooltip content={<ChartTooltip />} /><Legend iconType="circle" iconSize={8} />
              <Line dataKey="Money in" stroke="#10b981" strokeWidth={3} dot={{ r: 3 }} />
              <Line dataKey="Money out" stroke="#f43f5e" strokeWidth={3} dot={{ r: 3 }} />
              <Line dataKey="Money out (3-month trend)" stroke="#f43f5e" strokeWidth={2} strokeDasharray="5 5" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </Card>}

        {show('cash') && <Card title="Where the money goes" subtitle="Each bar is one month of spending, split by type.">
          <ResponsiveContainer width="100%" height={290}>
            <BarChart data={series} margin={{ left: -8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: '#1f5c4411' }} /><Legend iconType="circle" iconSize={8} />
              <Bar dataKey="Fixed" stackId="a" fill="#1f5c44" maxBarSize={36} /><Bar dataKey="Utilities" stackId="a" fill="#2b7a8c" maxBarSize={36} />
              <Bar dataKey="Everyday" stackId="a" fill="#e3a21a" maxBarSize={36} /><Bar dataKey="One-off" stackId="a" fill="#b4503a" radius={[6, 6, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </Card>}

        {show('saving') && <Card title="Saved each month, with trend" subtitle="Bars = what you saved. Line = 3-month average, which smooths out one-off months.">
          <ResponsiveContainer width="100%" height={290}>
            <ComposedChart data={series} margin={{ left: -8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: '#1f5c4411' }} /><Legend iconType="circle" iconSize={8} /><ReferenceLine y={0} stroke="#cbd5e1" />
              <Bar dataKey="Saved" radius={[6, 6, 0, 0]} maxBarSize={36}>{series.map((s, i) => <Cell key={i} fill={s.Saved < 0 ? '#fb7185' : '#6089bd'} />)}</Bar>
              <Line dataKey="Saved (3-month trend)" stroke="#174a37" strokeWidth={3} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </Card>}

        {show('saving') && <Card title="Savings rate" subtitle={`Share of your income that you save. Average over this period: ${avgRate.toFixed(2)}%.`}>
          <ResponsiveContainer width="100%" height={290}>
            <LineChart data={series} margin={{ left: -8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={(v: number) => `${v.toFixed(2)}%`} />
              <Tooltip content={<ChartTooltip fmt={pctFmt} />} /><ReferenceLine y={0} stroke="#cbd5e1" />
              <ReferenceLine y={avgRate} stroke="#64748b" strokeDasharray="5 5" label={{ value: 'average', fill: '#64748b', fontSize: 12, position: 'insideTopRight' }} />
              <Line name="Savings rate" dataKey="rate" stroke="#0f766e" strokeWidth={3} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </Card>}

        {show('saving') && <Card title="Total saved, building up" subtitle="Running total of everything you saved over this period.">
          <ResponsiveContainer width="100%" height={290}>
            <AreaChart data={cumulative} margin={{ left: -8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} />
              <Tooltip content={<ChartTooltip />} />
              <Area dataKey="Total saved" stroke="#1f5c44" strokeWidth={3} fill="#1f5c44" fillOpacity={0.15} />
            </AreaChart>
          </ResponsiveContainer>
        </Card>}

        {show('saving') && <Card title="Where your savings went" subtitle="Cash vs investments, month by month.">
          <ResponsiveContainer width="100%" height={290}>
            <BarChart data={series} margin={{ left: -8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: '#1f5c4411' }} /><Legend iconType="circle" iconSize={8} />
              <Bar dataKey="To cash" stackId="s" fill="#38bdf8" maxBarSize={36} /><Bar dataKey="To investments" stackId="s" fill="#1f5c44" radius={[6, 6, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </Card>}

        {show('spending') && <Card title="Spending change vs the month before" subtitle="Red bars: you spent more than the previous month. Green bars: you spent less.">
          <ResponsiveContainer width="100%" height={290}>
            <BarChart data={series} margin={{ left: -8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={(v: number) => `${v.toFixed(2)}%`} />
              <Tooltip content={<ChartTooltip fmt={pctFmt} />} cursor={{ fill: '#1f5c4411' }} /><ReferenceLine y={0} stroke="#94a3b8" />
              <Bar name="Change in money out" dataKey="change" radius={[6, 6, 0, 0]} maxBarSize={36}>{series.map((s, i) => <Cell key={i} fill={s.change > 0 ? '#f43f5e' : '#10b981'} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </Card>}

        {show('spending') && <Card title="Living cost trend" subtitle="Everyday spending only (no fixed costs, utilities or one-offs).">
          <ResponsiveContainer width="100%" height={290}>
            <LineChart data={series} margin={{ left: -8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} />
              <Tooltip content={<ChartTooltip />} /><Legend iconType="circle" iconSize={8} />
              <Line dataKey="Living cost" stroke="#f59e0b" strokeWidth={3} dot={{ r: 3 }} />
              <Line dataKey="Living (3-month trend)" stroke="#b45309" strokeWidth={2} strokeDasharray="5 5" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </Card>}

        {show('spending') && <Card title="Biggest spending categories" className="xl:col-span-2" subtitle="Compared with the same number of months right before this period.">
          <CrossTable>
            <table className="w-full text-[15px]">
              <thead><tr className="text-left text-sm text-slate-500">
                <th className="px-3 py-2.5 font-medium">Category</th><th className="px-3 py-2.5 text-right font-medium">Total</th>
                <th className="px-3 py-2.5 text-right font-medium">Per month</th><th className="px-3 py-2.5 text-right font-medium">Share</th><th className="px-3 py-2.5 text-right font-medium">vs before</th>
              </tr></thead>
              <tbody>{topCats.map(c => (
                <tr key={c.id}>
                  <td className="px-3 py-2.5 text-slate-700">{c.name}</td>
                  <td className="tabular px-3 py-2.5 text-right text-slate-900">{money(c.total)}</td>
                  <td className="tabular px-3 py-2.5 text-right text-slate-500">{money(c.avg)}</td>
                  <td className="tabular px-3 py-2.5 text-right text-slate-500">{c.share.toFixed(2)}%</td>
                  <td className={`tabular px-3 py-2.5 text-right font-semibold ${c.change == null ? 'text-slate-400' : c.change > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{c.change == null ? '—' : `${c.change > 0 ? '+' : '−'}${Math.abs(c.change).toFixed(2)}%`}</td>
                </tr>))}</tbody>
            </table>
          </CrossTable>
        </Card>}

        {show('worth') && <Card title="Net worth over time" className="xl:col-span-2" subtitle="Total of all your accounts, from the balances you have recorded.">
          {worthPts.length > 1 ? (
            <ResponsiveContainer width="100%" height={290}>
              <AreaChart data={worth} margin={{ left: -8, top: 8 }}>
                <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} />
                <Tooltip content={<ChartTooltip />} />
                <Area dataKey="Net worth" stroke="#2b7a8c" strokeWidth={3} fill="#2b7a8c" fillOpacity={0.15} connectNulls />
              </AreaChart>
            </ResponsiveContainer>
          ) : <p className="text-sm text-slate-500">Record account balances over a few months to see your net worth grow here.</p>}
        </Card>}

        {show('yoy') && <Card title="Compare two years" className="xl:col-span-2" subtitle="Each line is a year – see how the same month looks in both."
          right={<div className="flex flex-wrap items-center gap-2">{yearPickers}<Dropdown className="!w-auto" value={metric} onChange={e => setMetric(e.target.value as MetricKey)}>
            {(Object.keys(METRICS) as MetricKey[]).map(m => <option key={m} value={m}>{METRICS[m].label}</option>)}</Dropdown></div>}>
          <ResponsiveContainer width="100%" height={290}>
            <LineChart data={yoy} margin={{ left: -8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={k} />
              <Tooltip content={<ChartTooltip />} /><Legend iconType="circle" iconSize={8} />
              {years.map((y, i) => <Line key={y} dataKey={String(y)} stroke={COLORS[(i + 4) % COLORS.length]} strokeWidth={3} dot={{ r: 3 }} connectNulls />)}
            </LineChart>
          </ResponsiveContainer>
          {cmp.rows.length > 0 && <div className="mt-4">
              <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                <Kpi label={`Avg ${METRICS[metric].label.toLowerCase()} a month`} tone="blue" value={money(cmp.avg)} delta={cmp.pct} goodWhenUp={goodUp(metric)} hint={`was ${money(cmp.avgWas)}`} />
                <Kpi label={`Total ${METRICS[metric].label.toLowerCase()}`} tone="indigo" value={money(cmp.total)} hint={`${signed(cmp.total - cmp.totalWas)} vs ${against}`} />
                <Kpi label="Biggest increase" tone={goodUp(metric) ? 'green' : 'rose'} value={cmp.rise ? signed(cmp.rise.diff) : '—'} hint={cmp.rise ? `${MONTHS[cmp.rise.month - 1]} · ${cmp.up} month${cmp.up === 1 ? '' : 's'} higher` : 'no month was higher'} />
                <Kpi label="Biggest decrease" tone={goodUp(metric) ? 'rose' : 'green'} value={cmp.drop ? signed(cmp.drop.diff) : '—'} hint={cmp.drop ? `${MONTHS[cmp.drop.month - 1]} · ${cmp.down} month${cmp.down === 1 ? '' : 's'} lower` : 'no month was lower'} />
              </div>
          </div>}
        </Card>}

        {show('yoy') && <Card title="Year over year averages" className="xl:col-span-2"
          subtitle={cmp.rows.length ? `${cmpYear} against ${against}, over the ${cmp.rows.length} finished month${cmp.rows.length === 1 ? '' : 's'} both years have.` : undefined}
          right={yearPickers}>
          {cmp.rows.length ? (
            <div className="space-y-4 sm:space-y-6">
              <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
                <Kpi label="Savings rate" tone="blue" value={pctFmt(rateNow)} delta={rateNow - rateWas} hint={`points · was ${pctFmt(rateWas)}`} />
                <Kpi label="Left over a month" tone={left.avg >= left.avgWas ? 'green' : 'rose'} value={money(left.avg)} delta={left.pct} hint={`was ${money(left.avgWas)}`} />
                <Kpi label="Avg fixed costs a month" tone="indigo" value={money(fixed.avg)} delta={fixed.pct} goodWhenUp={false} hint={`was ${money(fixed.avgWas)}`} />
                <Kpi label="Avg one-off spending a month" tone="violet" value={money(oneOff.avg)} delta={oneOff.pct} goodWhenUp={false} hint={`was ${money(oneOff.avgWas)}`} />
                <Kpi label={`Most expensive month ${cmpYear}`} tone="rose" value={priciest ? money(priciest.now) : '—'} hint={priciest ? `${MONTHS[priciest.month - 1]} · was ${money(priciest.was)}` : undefined} />
                <Kpi label={`Best saving month ${cmpYear}`} tone="green" value={bestSaving ? money(bestSaving.now) : '—'} hint={bestSaving ? `${MONTHS[bestSaving.month - 1]} · was ${money(bestSaving.was)}` : undefined} />
              </div>

              <CrossTable>
                <table className="w-full text-[15px]">
                  <thead><tr className="text-left text-sm text-slate-500">
                    <th className="px-3 py-2.5 font-medium">Average per month</th><th className="px-3 py-2.5 text-right font-medium">{against}</th><th className="px-3 py-2.5 text-right font-medium">{cmpYear}</th>
                    <th className="px-3 py-2.5 text-right font-medium">Change</th><th className="px-3 py-2.5 text-right font-medium">%</th>
                  </tr></thead>
                  <tbody>{(Object.keys(METRICS) as MetricKey[]).map(key => {
                    const c = compare(METRICS[key].get);
                    return <CompareRow key={key} label={METRICS[key].label} was={c.avgWas} now={c.avg} goodUp={goodUp(key)} />;
                  })}</tbody>
                </table>
              </CrossTable>

              <CrossTable>
                <table className="w-full text-[15px]">
                  <thead><tr className="text-left text-sm text-slate-500">
                    <th className="px-3 py-2.5 font-medium">{METRICS[metric].label} by month</th><th className="px-3 py-2.5 text-right font-medium">{against}</th><th className="px-3 py-2.5 text-right font-medium">{cmpYear}</th>
                    <th className="px-3 py-2.5 text-right font-medium">Change</th><th className="px-3 py-2.5 text-right font-medium">%</th>
                  </tr></thead>
                  <tbody>{cmp.rows.map(r => <CompareRow key={r.month} label={MONTHS[r.month - 1]} was={r.was} now={r.now} goodUp={goodUp(metric)} />)}</tbody>
                </table>
              </CrossTable>
            </div>
          ) : <p className="text-sm text-slate-500">These two years have no finished month in common yet.</p>}
        </Card>}

        {show('spending') && <Card title="One category over time" className="xl:col-span-2" subtitle="Pick any category – sub-categories (e.g. Hydro under Utilities) are added up."
          right={<Dropdown className="!w-auto" value={chosen?.id ?? ''} onChange={e => setCatId(Number(e.target.value))}>
            {options.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Dropdown>}>
          <ResponsiveContainer width="100%" height={290}>
            <ComposedChart data={catSeries} margin={{ left: -8, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={(v: number) => `$${v}`} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: '#1f5c4411' }} /><Legend iconType="circle" iconSize={8} />
              {chosen && <Bar dataKey={chosen.name} fill="#86b79c" radius={[6, 6, 0, 0]} maxBarSize={36} />}
              <Line dataKey="3-month trend" stroke="#174a37" strokeWidth={3} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </Card>}
      </div>
    </div>
  );
}
