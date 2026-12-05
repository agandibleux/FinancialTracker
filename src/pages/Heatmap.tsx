import { useMemo, useState } from 'react';
import { useAllExpenses, useCategories, useMonths } from '../api';
import { MONTHS, money } from '../lib/calc';
import { heatmap, intensity } from '../lib/lens';
import ExportMenu from '../components/ExportMenu';
import { heatmapSheet } from '../lib/excel/pageSheets';
import { Card, EmptyState, PageHeader } from '../components/ui';

/** Phone view: one row per category, a strip of coloured squares for the months; tap a row for the numbers. */
function PhoneList({ h, mode }: { h: ReturnType<typeof heatmap>; mode: 'row' | 'all' }) {
  const [open, setOpen] = useState<number | null>(null);
  const cell = (t: number) => (t <= 0 ? 'rgba(148,163,184,.15)' : `rgba(${t > 0.75 ? '180,80,58' : '227,162,26'},${(0.18 + t * 0.78).toFixed(2)})`);
  const first = h.months[0], last = h.months[h.months.length - 1];
  return (
    <div className="md:hidden">
      <p className="mb-3 text-xs text-slate-500">{MONTHS[first.month - 1]} {String(first.year).slice(2)} → {MONTHS[last.month - 1]} {String(last.year).slice(2)}. Tap a category for the month-by-month amounts.</p>
      <ul className="divide-y divide-slate-200">
        {h.rows.map(r => {
          const on = open === r.id;
          return (
            <li key={r.id}>
              <button className="block w-full py-3 text-left" aria-expanded={on} onClick={() => setOpen(on ? null : r.id)}>
                <span className="flex items-baseline justify-between gap-3"><span className="truncate font-medium text-slate-800">{r.name}</span><span className="tabular shrink-0 text-sm text-slate-500">{money(r.avg, 0)}<span className="text-xs text-slate-400"> /mo</span></span></span>
                <span className="mt-2 flex gap-[3px]">
                  {r.cells.map((v, i) => <i key={i} className="h-6 min-w-0 flex-1 rounded-[4px]" style={{ background: cell(intensity(v, r, h.rows, mode)) }} />)}
                </span>
              </button>
              {on && (
                <dl className="mb-3 grid grid-cols-3 gap-x-3 gap-y-2 rounded-xl bg-slate-100/70 p-3 text-xs">
                  {r.cells.map((v, i) => (
                    <div key={i}><dt className="text-slate-400">{MONTHS[h.months[i].month - 1]} {String(h.months[i].year).slice(2)}</dt><dd className="tabular font-semibold text-slate-800">{money(v, 0)}</dd></div>
                  ))}
                </dl>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function Heatmap() {
  const months = useMonths().data ?? [];
  const cats = useCategories().data ?? [];
  const expenses = useAllExpenses().data ?? [];
  const [mode, setMode] = useState<'row' | 'all'>('row');
  const [span, setSpan] = useState(12);
  const h = useMemo(() => heatmap(months, expenses, cats, span), [months, expenses, cats, span]);
  const [hover, setHover] = useState<string | null>(null);

  if (h.months.length < 3 || !h.rows.length) return (
    <div className="space-y-6"><PageHeader title="Spending heatmap" subtitle="Every category, every month, one glance." />
      <EmptyState title="Not enough history yet" text="Log at least 3 finished months with expenses." /></div>
  );
  // hot = darker amber/red; blank cells stay quiet
  const bg = (t: number) => (t <= 0 ? 'transparent' : `rgba(${t > 0.75 ? '180,80,58' : '227,162,26'},${(0.12 + t * 0.78).toFixed(2)})`);
  const monthTotals = h.months.map((_, i) => h.rows.reduce((s, r) => s + r.cells[i], 0));

  return (
    <div className="space-y-6">
      <PageHeader title="Spending heatmap" subtitle="Hot cells are where money ran. Compare each category with itself to find odd months, or with everything to find big money."
        actions={<ExportMenu file="Spending-heatmap" build={() => heatmapSheet({ months: h.months, rows: h.rows })} />} />
      <Card title="Categories × months" right={
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <div className="inline-flex gap-1 rounded-lg bg-slate-200/60 p-0.5">
            {([['row', 'Vs itself'], ['all', 'Vs everything']] as const).map(([v, l]) => <button key={v} onClick={() => setMode(v)} className={`min-h-0 rounded-md px-2.5 py-1 ${mode === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{l}</button>)}
          </div>
          <div className="inline-flex gap-1 rounded-lg bg-slate-200/60 p-0.5">
            {[6, 12, 24].map(v => <button key={v} onClick={() => setSpan(v)} className={`min-h-0 rounded-md px-2.5 py-1 ${span === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{v}m</button>)}
          </div>
        </div>}>
        <div className="-mx-2 hidden overflow-x-auto px-2 md:block">
          <table className="w-full min-w-[44rem] border-separate border-spacing-1 text-xs">
            <thead><tr><th className="sticky left-0 bg-[var(--card)] text-left font-semibold text-slate-500">Category</th>
              {h.months.map(m => <th key={`${m.year}-${m.month}`} className="font-semibold text-slate-500">{MONTHS[m.month - 1]}<span className="block font-normal text-slate-400">{String(m.year).slice(2)}</span></th>)}
              <th className="text-right font-semibold text-slate-500">Avg</th></tr></thead>
            <tbody>
              {h.rows.map(r => (
                <tr key={r.id}>
                  <th className="sticky left-0 whitespace-nowrap bg-[var(--card)] pr-2 text-left font-medium text-slate-700">{r.name}</th>
                  {r.cells.map((v, i) => (
                    <td key={i} onMouseEnter={() => setHover(`${r.name} · ${MONTHS[h.months[i].month - 1]} ${h.months[i].year}: ${money(v)}`)} onMouseLeave={() => setHover(null)}
                      className="tabular h-9 min-w-[3.25rem] rounded-md text-center text-[11px] text-slate-800" style={{ background: bg(intensity(v, r, h.rows, mode)) }}>
                      {v > 0 ? Math.round(v) : ''}
                    </td>
                  ))}
                  <td className="tabular text-right font-semibold text-slate-700">{money(r.avg, 0)}</td>
                </tr>
              ))}
              <tr><th className="sticky left-0 bg-[var(--card)] pr-2 pt-2 text-left font-semibold text-slate-900">Total shown</th>
                {monthTotals.map((v, i) => <td key={i} className="tabular pt-2 text-center font-semibold text-slate-900">{Math.round(v)}</td>)}<td /></tr>
            </tbody>
          </table>
        </div>
        <PhoneList h={h} mode={mode} />
        <p className="mt-3 hidden min-h-5 md:block text-sm text-slate-600" aria-live="polite">{hover ?? 'Hover a cell for the exact amount.'}</p>
      </Card>
    </div>
  );
}
