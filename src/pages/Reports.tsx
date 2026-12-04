import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useCategories, useMonths, useYearExpenses } from '../api';
import { MONTHS, money, sum } from '../lib/calc';
import ExportExcelButton from '../components/ExportExcelButton';
import { COLORS, Card, ChartTooltip, Kpi, PageHeader, btnGhost, inputCls, CrossTable, GRID, Tabs } from '../components/ui';

// Column groups of the month-by-month table (styled in index.css: .g-income / .g-spend / .g-save).
const colGroup = ['income', 'spend', 'spend', 'spend', 'spend', 'spend', 'save', 'save', 'save', 'save', 'save'] as const;
const BOLD = [0, 4, 7]; // Income, Expenses, Actual savings
const g = (i: number) => `g-${colGroup[i]}${BOLD.includes(i) ? ' font-bold' : ''}`;

export default function Reports() {
  const months = useMonths().data ?? [];
  const cats = useCategories().data ?? [];
  const years = [...new Set(months.map(m => m.year))].sort((a, b) => b - a);
  const [sel, setSel] = useState<number | null>(null);
  const year = sel ?? years[0] ?? new Date().getFullYear();
  const [tab, setTab] = useState<'months' | 'utilities' | 'categories'>('months');
  const exp = useYearExpenses(year).data ?? [];
  const rows = months.filter(m => m.year === year);

  const tot = (f: (m: (typeof rows)[number]) => number) => sum(rows.map(f));
  const income = tot(m => m.income), expenses = tot(m => m.expenses), predicted = tot(m => m.predicted);
  const actual = tot(m => m.actual ?? 0), living = tot(m => m.living);
  const n = rows.length || 1;
  const nActual = rows.filter(m => m.actual != null).length || 1;

  // Utility sub-categories per month (leaf categories of kind "utility").
  const utilCats = cats.filter(c => c.kind === 'utility' && !cats.some(k => k.parent_id === c.id));
  const utilChart = useMemo(() => MONTHS.map((name, i) => {
    const r: Record<string, number | string> = { name };
    for (const c of utilCats) r[c.name] = exp.filter(e => e.month === i + 1 && e.category_id === c.id).reduce((a, e) => a + e.amount, 0);
    return r;
  }).filter((_, i) => rows.some(m => m.month === i + 1)), [exp, cats, rows.length]);

  const catTotals = useMemo(() => cats.map(c => {
    const list = exp.filter(e => e.category_id === c.id);
    const t = sum(list.map(e => e.amount));
    return { c, total: t, avg: t / n, max: Math.max(0, ...list.map(e => e.amount)) };
  }).filter(x => x.total > 0).sort((a, b) => b.total - a.total), [exp, cats, n]);

  const exportCsv = () => {
    const head = ['Month', 'Income', 'Fixed', 'Utilities', 'Variable', 'Expenses', 'Living cost', 'Predicted savings', 'Actual savings', 'To cash', 'To investments'];
    const lines = rows.map(m => [`${year}-${String(m.month).padStart(2, '0')}`, m.income, m.fixed, m.utility, m.variable, m.expenses, m.living, m.predicted, m.actual ?? '', m.to_cash, m.to_investments].join(','));
    const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `report-${year}.csv`; a.click();
  };

  const th = 'px-2 py-2 text-right text-xs font-medium text-slate-500';
  const td = 'px-2 py-1.5 text-right';
  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Yearly report" subtitle="Every month side by side, with utilities and category totals."
        actions={<>
          <select className={`${inputCls} !w-auto`} value={year} onChange={e => setSel(Number(e.target.value))}>{(years.length ? years : [year]).map(y => <option key={y}>{y}</option>)}</select>
          <button className={btnGhost} onClick={exportCsv}>Export CSV</button>
          <ExportExcelButton />
        </>} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5 [&>:last-child]:col-span-2 lg:[&>:last-child]:col-span-1">
        <Kpi label="Income" value={money(income)} hint={`${money(income / n)} / month`} tone="green" />
        <Kpi label="Expenses" value={money(expenses)} hint={`${money(expenses / n)} / month`} tone="rose" />
        <Kpi label="Avg living cost" value={money(living / n)} hint="fixed costs excluded" tone="amber" />
        <Kpi label="Predicted savings" value={money(predicted)} tone="blue" />
        <Kpi label="Actual savings" value={money(actual)} hint={`${income ? ((actual / income) * 100).toFixed(2) : 0}% of income`} tone="violet" />
      </div>

      <Card title="Overview" subtitle={`${year}: what came in, what went out, what you kept`}>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={rows.map(m => ({ name: MONTHS[m.month - 1].slice(0, 3), Income: Math.round(m.income), Spent: Math.round(m.expenses), Saved: m.actual == null ? 0 : Math.round(m.actual) }))} margin={{ left: -12, right: 4 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} /><YAxis stroke="#94a3b8" fontSize={11} tickFormatter={v => `${(v / 1000).toFixed(2)}k`} />
            <Tooltip content={<ChartTooltip />} /><Legend />
            <Bar dataKey="Income" fill="#10b981" radius={[3, 3, 0, 0]} /><Bar dataKey="Spent" fill="#f43f5e" radius={[3, 3, 0, 0]} /><Bar dataKey="Saved" fill="#0ea5e9" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
        <h4 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Where it went: top categories</h4>
        <ul className="space-y-2">
          {catTotals.slice(0, 5).map(({ c, total }) => (
            <li key={c.id} className="text-sm">
              <div className="flex justify-between"><span className="truncate pr-2">{c.name}</span><b className="tabular">{money(total)}</b></div>
              <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-rose-400" style={{ width: `${catTotals[0] ? (total / catTotals[0].total) * 100 : 0}%` }} /></div>
            </li>
          ))}
        </ul>
      </Card>

      <Tabs tabs={[{ id: 'months', label: 'Month by month' }, { id: 'utilities', label: 'Utilities' }, { id: 'categories', label: 'All categories' }]} value={tab} onChange={setTab} />

      {tab === 'months' && <Card title="Month by month" right={<span className="inline-flex gap-3 text-xs font-medium"><span className="text-emerald-700">● Income</span><span className="text-rose-700">● Spending</span><span className="text-sky-700">● Saving</span></span>}>
        <div className="space-y-3 sm:hidden">
          {rows.map(m => {
            const gap = m.actual == null ? null : m.actual - m.predicted;
            return (
              <div key={m.month} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                <div className="flex items-baseline justify-between">
                  <b className="text-base">{MONTHS[m.month - 1]}</b>
                  <span className="text-sm font-semibold text-emerald-700">{money(m.income)} <span className="text-xs font-normal text-slate-400">in</span></span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                  {[['Spent', money(m.expenses), 'text-rose-700 bg-rose-50'], ['Saved', m.actual == null ? '—' : money(m.actual), 'text-sky-700 bg-sky-50'], ['Invested', money(m.to_investments), 'text-violet-700 bg-violet-50']].map(([l, v, c]) => (
                    <div key={l} className={`rounded-xl px-1 py-2 ${c}`}><div className="text-[11px] font-medium uppercase tracking-wide opacity-70">{l}</div><div className="tabular text-sm font-bold">{v}</div></div>
                  ))}
                </div>
                {gap !== null && <p className={`mt-2 text-xs font-medium ${gap >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{gap >= 0 ? '▲' : '▼'} {money(Math.abs(gap))} {gap >= 0 ? 'above' : 'below'} the {money(m.predicted)} predicted</p>}
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer select-none py-1 text-xs font-medium text-slate-500">Details</summary>
                  <dl className="tabular mt-1 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                    {[['Fixed', m.fixed], ['Utilities', m.utility], ['Variable', m.variable], ['Living cost', m.living], ['To cash', m.to_cash]].map(([l, v]) => (
                      <div key={l as string} className="contents"><dt className="text-slate-500">{l}</dt><dd className="text-right">{money(v as number)}</dd></div>
                    ))}
                  </dl>
                </details>
              </div>
            );
          })}
          <div className="rounded-2xl bg-slate-900 p-3.5 text-white">
            <b className="text-sm uppercase tracking-wide">Total {year}</b>
            <dl className="tabular mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
              {[['Income', income], ['Expenses', expenses], ['Predicted savings', predicted], ['Actual savings', actual], ['Invested', tot(m => m.to_investments)]].map(([l, v]) => (
                <div key={l as string} className="contents"><dt className="text-slate-300">{l}</dt><dd className="text-right font-semibold">{money(v as number)}</dd></div>
              ))}
            </dl>
          </div>
        </div>
        <div className="hidden overflow-x-auto sm:block">
          <CrossTable><table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr><th className={`${th} text-left`}>Month</th>{['Income', 'Fixed', 'Utilities', 'Variable', 'Expenses', 'Living', 'Predicted', 'Actual', 'Gap', 'Cash', 'Invested'].map((h, i) => <th key={h} className={`${th} ${g(i)}`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map(m => (
                <tr key={m.month} className="border-t border-slate-100">
                  <td className="px-2 py-1.5">{MONTHS[m.month - 1]}</td>
                  {[money(m.income), money(m.fixed), money(m.utility), money(m.variable), money(m.expenses), money(m.living), money(m.predicted),
                    m.actual == null ? '—' : money(m.actual), m.actual == null ? '—' : money(m.actual - m.predicted), money(m.to_cash), money(m.to_investments)].map((v, i) => (
                    <td key={i} className={`${td} ${g(i)} ${i === 8 && m.actual != null ? (m.actual - m.predicted >= 0 ? 'text-emerald-600' : 'text-rose-600') : ''}`}>{v}</td>
                  ))}
                </tr>
              ))}
              <tr className="total-row">
                <td className="px-2 py-2 uppercase tracking-wide">Total</td>
                {[tot(m => m.income), tot(m => m.fixed), tot(m => m.utility), tot(m => m.variable), expenses, living, predicted, actual, tot(m => m.actual == null ? 0 : m.actual - m.predicted), tot(m => m.to_cash), tot(m => m.to_investments)].map((v, i) => <td key={i} className={`${td} ${g(i)}`}>{money(v)}</td>)}
              </tr>
              <tr className="text-slate-500">
                <td className="px-2 py-1.5">Average</td>
                {[income, tot(m => m.fixed), tot(m => m.utility), tot(m => m.variable), expenses, living, predicted, actual, 0, tot(m => m.to_cash), tot(m => m.to_investments)].map((v, i) => <td key={i} className={`${td} ${g(i)}`}>{i === 8 ? '' : money(v / (i >= 7 ? nActual : n))}</td>)}
              </tr>
            </tbody>
          </table></CrossTable>
        </div>
      </Card>}

      <div className="grid gap-4 sm:gap-6">
        {tab === 'utilities' && <Card title="Utilities by sub-category" subtitle="They change every month — see which one moves">
          {utilCats.length === 0 ? <p className="text-sm text-slate-500">No utility categories yet.</p> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={utilChart}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} /><YAxis stroke="#94a3b8" fontSize={11} tickFormatter={v => `$${v}`} />
                <Tooltip content={<ChartTooltip />} /><Legend />
                {utilCats.map((c, i) => <Bar key={c.id} dataKey={c.name} stackId="u" fill={COLORS[i % COLORS.length]} />)}
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>}
        {tab === 'categories' && <Card title="Category totals" subtitle={`${year}, largest first`}>
          <div className="max-h-[360px] overflow-auto">
            <CrossTable><table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-xs text-slate-500"><tr><th className="p-1.5 text-left">Category</th><th className={th}>Total</th><th className={`${th} hidden sm:table-cell`}>Avg / mo</th><th className={`${th} hidden sm:table-cell`}>Max</th></tr></thead>
              <tbody>{catTotals.map(({ c, total, avg, max }) => (
                <tr key={c.id} className="border-t border-slate-100"><td className="p-1.5">{c.name} <span className="text-xs text-slate-400">{c.kind}</span></td>
                  <td className={td}>{money(total)}</td><td className={`${td} hidden sm:table-cell`}>{money(avg)}</td><td className={`${td} hidden sm:table-cell`}>{money(max)}</td></tr>
              ))}</tbody>
            </table></CrossTable>
          </div>
        </Card>}
      </div>
    </div>
  );
}
