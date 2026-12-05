import { useMemo, useState } from 'react';
import { Flame, Snowflake, TrendingUp, Waves, X } from 'lucide-react';
import { useAllExpenses, useCategories, useMonths } from '../api';
import { MONTHS, money } from '../lib/calc';
import { heatmap, intensity, type HeatRow } from '../lib/lens';
import { heatInsights, isSpike, volatility } from '../lib/outlook';
import ExportMenu from '../components/ExportMenu';
import { Card, EmptyState, PageHeader } from '../components/ui';

type Mode = 'row' | 'all';
type Sort = 'total' | 'volatile' | 'name';
const label = (m: { year: number; month: number }) => `${MONTHS[m.month - 1]} ${String(m.year).slice(2)}`;
/** cool → amber → red; empty stays quiet */
const heat = (t: number) => (t <= 0 ? 'rgba(148,163,184,.12)' : `rgba(${t > 0.75 ? '180,80,58' : '227,162,26'},${(0.16 + t * 0.8).toFixed(2)})`);

function Seg<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: readonly (readonly [T, string])[] }) {
  return (
    <div className="inline-flex gap-1 rounded-xl bg-slate-200/60 p-1 text-xs font-semibold">
      {items.map(([v, l]) => <button key={v} onClick={() => onChange(v)} aria-pressed={value === v} className={`min-h-0 rounded-lg px-3 py-1.5 transition ${value === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{l}</button>)}
    </div>
  );
}

function Detail({ r, i, months, onClear }: { r: HeatRow; i: number; months: { year: number; month: number }[]; onClear: () => void }) {
  const v = r.cells[i], d = v - r.avg, rank = [...r.cells].sort((a, b) => b - a).indexOf(v) + 1;
  return (
    <div className="flex items-start justify-between gap-3">
      <p><b className="text-slate-900">{r.name}</b> · {label(months[i])}: <b className="tabular text-slate-900">{money(v)}</b>
        <span className="ml-1.5 text-slate-600">{Math.abs(d) < 1 ? 'right on its usual' : `${money(Math.abs(d), 0)} ${d > 0 ? 'above' : 'below'} its ${money(r.avg, 0)} usual`} · #{rank} of {r.cells.length} months{isSpike(v, r) ? ' · spike' : ''}</span></p>
      <button onClick={onClear} aria-label="Clear selection" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-white hover:text-slate-700"><X size={15} /></button>
    </div>
  );
}

export default function Heatmap() {
  const months = useMonths().data ?? [];
  const cats = useCategories().data ?? [];
  const expenses = useAllExpenses().data ?? [];
  const [mode, setMode] = useState<Mode>('row');
  const [span, setSpan] = useState(12);
  const [sort, setSort] = useState<Sort>('total');
  const [sel, setSel] = useState<{ id: number; i: number } | null>(null);
  const h = useMemo(() => heatmap(months, expenses, cats, span), [months, expenses, cats, span]);

  if (h.months.length < 3 || !h.rows.length) return (
    <div className="space-y-6"><PageHeader title="Spending heatmap" subtitle="Every category, every month, one glance." />
      <EmptyState title="Not enough history yet" text="Log at least 3 finished months with expenses." /></div>
  );

  const ins = heatInsights(h);
  const rows = [...h.rows].sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'volatile' ? volatility(b) - volatility(a) : b.total - a.total);
  const maxTotal = Math.max(...ins.totals), maxAvg = Math.max(...h.rows.map(r => r.avg));
  const selRow = sel ? h.rows.find(r => r.id === sel.id) : undefined;
  const pick = (r: HeatRow, i: number) => setSel({ id: r.id, i });

  const facts = [
    { Icon: Flame, tone: 'bg-rose-50 text-rose-600', title: 'Hottest moment', big: ins.hot.row ? `${ins.hot.row.name} · ${label(h.months[ins.hot.i])}` : '—', text: ins.hot.over > 0 ? `${money(ins.hot.v, 0)}, ${money(ins.hot.over, 0)} above its usual` : 'Nothing stands out' },
    { Icon: TrendingUp, tone: 'bg-amber-50 text-amber-600', title: 'Priciest month', big: label(h.months[ins.hiMonth]), text: `${money(ins.totals[ins.hiMonth], 0)} across these categories` },
    { Icon: Snowflake, tone: 'bg-sky-50 text-sky-600', title: 'Lightest month', big: label(h.months[ins.loMonth]), text: `${money(ins.totals[ins.loMonth], 0)}, ${money(ins.totals[ins.hiMonth] - ins.totals[ins.loMonth], 0)} less than the priciest` },
    { Icon: Waves, tone: 'bg-emerald-50 text-emerald-600', title: 'Most erratic', big: ins.erratic?.r.name ?? '—', text: ins.steady ? `Steadiest is ${ins.steady.r.name}` : 'Swings the most month to month' },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Spending heatmap" subtitle="Every category, every month. Darker means more money. Tap a square to see how it compares with the usual."
        actions={<ExportMenu />} />

      <section className="hero-ink rounded-3xl p-5 sm:p-7">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/70">Last {h.months.length} months · {h.rows.length} categories</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div><p className="display tabular text-4xl leading-none sm:text-5xl">{money(ins.grand / h.months.length, 0)}<span className="ml-2 text-lg text-white/70">/ month</span></p>
            <p className="mt-2 max-w-md text-sm text-white/80"><b className="text-white">{ins.biggest.name}</b> is the biggest slice at {(ins.biggestShare * 100).toFixed(0)}% of what is shown.
              {ins.spikes > 0 ? <> <b className="text-white">{ins.spikes}</b> square{ins.spikes > 1 ? 's' : ''} ran well above their category's usual (marked with a dot).</> : ' No category spiked.'}</p></div>
          <div className="flex items-end gap-[3px]" aria-label="Total per month" role="img">
            {ins.totals.map((v, i) => <i key={i} title={`${label(h.months[i])}: ${money(v, 0)}`} className="w-2 rounded-t-[3px] bg-[#f0c14b]/80 sm:w-3" style={{ height: `${Math.max(6, (v / maxTotal) * 56)}px`, opacity: i === ins.hiMonth ? 1 : 0.55 }} />)}
          </div>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {facts.map(({ Icon, tone, title, big, text }) => (
          <div key={title} className="rounded-2xl border border-slate-300/60 bg-[var(--card)] p-4">
            <div className="flex items-center gap-2"><span className={`grid h-8 w-8 place-items-center rounded-lg ${tone}`}><Icon size={16} /></span><p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">{title}</p></div>
            <p className="mt-2 truncate text-lg font-semibold tracking-tight text-slate-900">{big}</p>
            <p className="text-xs leading-snug text-slate-500">{text}</p>
          </div>
        ))}
      </div>

      <Card title="Categories × months" subtitle={mode === 'row' ? 'Each row is shaded against its own busiest month, so odd months pop out.' : 'All rows share one scale, so the big money stands out.'}
        right={<div className="flex flex-wrap items-center gap-2">
          <Seg value={mode} onChange={setMode} items={[['row', 'Vs itself'], ['all', 'Vs everything']] as const} />
          <Seg value={sort} onChange={setSort} items={[['total', 'Biggest'], ['volatile', 'Most erratic'], ['name', 'A–Z']] as const} />
          <Seg value={String(span) as '6' | '12' | '24'} onChange={v => { setSpan(+v); setSel(null); }} items={[['6', '6m'], ['12', '12m'], ['24', '24m']] as const} />
        </div>}>

        {/* detail panel: replaces the old hover line and works on touch */}
        <div className={`mb-4 hidden rounded-2xl p-3.5 text-sm ring-1 md:block transition ${selRow && sel ? 'bg-amber-50/70 ring-amber-200' : 'bg-slate-50/70 ring-slate-200/70'}`} aria-live="polite">
          {selRow && sel ? <Detail r={selRow} i={sel.i} months={h.months} onClear={() => setSel(null)} /> : <p className="text-slate-500">Hover or tap a square for the amount and how it compares with the category's usual.</p>}
        </div>

        <div className="-mx-2 hidden overflow-x-auto px-2 md:block">
          <table className="w-full min-w-[40rem] border-separate border-spacing-[3px] text-xs">
            <thead><tr>
              <th className="sticky left-0 z-10 bg-[var(--card)] text-left font-semibold text-slate-500">Category</th>
              {h.months.map((m, i) => <th key={i} className={`px-0.5 font-semibold ${sel?.i === i ? 'text-slate-900' : 'text-slate-500'}`}>{MONTHS[m.month - 1]}<span className="block font-normal text-slate-400">{String(m.year).slice(2)}</span></th>)}
              <th className="min-w-[7rem] text-left font-semibold text-slate-500">Monthly avg</th>
            </tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <th className={`sticky left-0 z-10 whitespace-nowrap bg-[var(--card)] pr-2 text-left font-medium ${sel?.id === r.id ? 'text-slate-900' : 'text-slate-700'}`}>{r.name}</th>
                  {r.cells.map((v, i) => {
                    const on = sel?.id === r.id && sel.i === i;
                    return (
                      <td key={i} className="p-0">
                        <button onClick={() => pick(r, i)} onMouseEnter={() => setSel({ id: r.id, i })} aria-label={`${r.name} ${label(h.months[i])} ${money(v)}`}
                          className={`tabular relative block h-9 w-full min-w-[2.6rem] rounded-md text-center text-[11px] text-slate-800 transition ${on ? 'ring-2 ring-[#10281f]' : 'hover:ring-2 hover:ring-slate-400/60'}`} style={{ background: heat(intensity(v, r, h.rows, mode)) }}>
                          {v > 0 ? Math.round(v) : ''}{isSpike(v, r) && <i className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#10281f]" />}
                        </button>
                      </td>
                    );
                  })}
                  <td className="pl-1"><span className="flex items-center gap-2"><span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><i className="block h-full rounded-full bg-[#1f5c44]/70" style={{ width: `${(r.avg / maxAvg) * 100}%` }} /></span><b className="tabular w-14 text-right text-slate-700">{money(r.avg, 0)}</b></span></td>
                </tr>
              ))}
              <tr><th className="sticky left-0 z-10 bg-[var(--card)] pr-2 pt-2 text-left font-semibold text-slate-900">Total shown</th>
                {ins.totals.map((v, i) => <td key={i} className={`tabular pt-2 text-center font-semibold ${i === ins.hiMonth ? 'text-rose-700' : i === ins.loMonth ? 'text-sky-700' : 'text-slate-900'}`}>{Math.round(v)}</td>)}
                <td className="tabular pt-2 pl-1 text-right font-semibold text-slate-900">{money(ins.grand / h.months.length, 0)}</td></tr>
            </tbody>
          </table>
        </div>

        {/* phone: every month fits the screen width, so no sideways scrolling */}
        <div className="md:hidden">
          <div className="mb-1 flex gap-[3px] pl-0 text-[10px] text-slate-400" aria-hidden>
            {h.months.map((m, i) => <span key={i} className="min-w-0 flex-1 text-center">{span <= 12 || i % 2 === 0 ? MONTHS[m.month - 1][0] : ''}</span>)}
          </div>
          <p className="mb-3 flex justify-between text-[11px] text-slate-400"><span>{label(h.months[0])}</span><span>{label(h.months[h.months.length - 1])}</span></p>
          <ul className="divide-y divide-slate-200/80">
            {rows.map(r => {
              const on = sel?.id === r.id;
              return (
                <li key={r.id} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-3"><span className="truncate text-sm font-medium text-slate-800">{r.name}</span><span className="tabular shrink-0 text-xs text-slate-500">{money(r.avg, 0)}<span className="text-slate-400"> /mo</span></span></div>
                  <div className="mt-1.5 flex gap-[3px]">
                    {r.cells.map((v, i) => (
                      <button key={i} onClick={() => pick(r, i)} aria-label={`${r.name} ${label(h.months[i])} ${money(v)}`}
                        className={`relative h-8 min-w-0 flex-1 rounded-[5px] ${on && sel?.i === i ? 'ring-2 ring-[#10281f]' : ''}`} style={{ background: heat(intensity(v, r, h.rows, mode)) }}>
                        {isSpike(v, r) && <i className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-[#10281f]" />}
                      </button>
                    ))}
                  </div>
                  {on && <div className="mt-2 rounded-xl bg-amber-50/70 p-2.5 text-xs ring-1 ring-amber-200"><Detail r={r} i={sel!.i} months={h.months} onClear={() => setSel(null)} /></div>}
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-xs"><span className="font-semibold text-slate-900">Total shown</span><span className="tabular font-semibold text-slate-900">{money(ins.grand / h.months.length, 0)} /mo</span></div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500">
          <span className="flex items-center gap-2">Less<i className="h-2.5 w-28 rounded-full" style={{ background: 'linear-gradient(90deg, rgba(227,162,26,.18), rgba(227,162,26,.7), rgba(180,80,58,.95))' }} />More</span>
          <span className="flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-[#10281f]" />Ran 50% or more above its usual</span>
          <span className="text-slate-400">Red and blue totals mark the priciest and lightest month.</span>
        </div>
      </Card>
    </div>
  );
}
