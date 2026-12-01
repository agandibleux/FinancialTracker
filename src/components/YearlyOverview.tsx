import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { money } from '../lib/calc';
import type { YearStat } from '../lib/portfolio';
import { CountUp } from './ui';

const pct = (n: number, d = 1) => `${n >= 0 ? '+' : ''}${n.toFixed(d)}%`;
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${money(Math.abs(n), 0)}`;
const UP = '#8fd6ac', DOWN = '#f19a8b', GOLD = '#e3a21a';

/** Headline numbers for one year, then a clickable bar per year (return %, deposits excluded). */
export function YearlyHero({ stats, year, setYear }: { stats: YearStat[]; year: number; setYear: (y: number) => void }) {
  const y = stats.find(s => s.year === year) ?? stats[stats.length - 1];
  const known = stats.filter(s => s.returnPct !== null);
  const cum = known.reduce((f, s) => f * (1 + (s.returnPct ?? 0) / 100), 1) - 1;
  const totalProfit = known.reduce((t, s) => t + (s.profit ?? 0), 0);
  const best = known.length ? known.reduce((a, b) => ((b.returnPct ?? 0) > (a.returnPct ?? 0) ? b : a)) : null;
  const totalGrowth = stats.reduce((t, s) => t + s.growth, 0);

  const rs = stats.map(s => s.returnPct);
  const maxPos = Math.max(1, ...rs.map(r => r ?? 0)), maxNeg = Math.max(0, ...rs.map(r => -(r ?? 0)));
  const H = 140, TOP = 22, range = maxPos + maxNeg, zero = TOP + (H * maxPos) / range;

  const ret = y.returnPct;
  const stat = (label: string, value: string, color?: string) => (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#b9cbbf]">{label}</p>
      <p className="tabular mt-1 text-lg font-semibold sm:text-xl" style={color ? { color } : undefined}>{value}</p>
    </div>
  );

  return (
    <section className="hero-ink cq overflow-hidden rounded-3xl p-5 shadow-[0_24px_60px_-28px_rgba(16,40,31,.7)] sm:p-7">
      <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] lg:gap-10">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#b9cbbf]">All investment accounts · {y.year}{y.partial ? ' (partial year)' : ''}</p>
          <p className="display tabular mt-2 text-[4.25rem] leading-none sm:text-[5.5rem]" style={{ color: ret === null ? '#f6f1e4' : ret >= 0 ? UP : DOWN }}>
            {ret === null ? '–' : <CountUp value={ret} format={n => pct(n, 1)} />}
          </p>
          <p className="mt-2 text-sm text-[#d8e4dc]">
            {ret === null ? <>Market return unknown: top-ups missing for {y.year}. Growth was <b>{signed(y.growth)}</b>.</>
              : <>market return in {y.year}, deposits excluded{y.profit !== null && <> · <b style={{ color: y.profit >= 0 ? UP : DOWN }}>{signed(y.profit)}</b> profit</>}</>}
          </p>
          <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/10 pt-5">
            {stat('Closing value', money(y.end, 0))}
            {stat('Net deposits', y.contributions === null ? '–' : money(y.contributions, 0))}
            {stat('Market profit', y.profit === null ? '–' : signed(y.profit), y.profit === null ? undefined : y.profit >= 0 ? UP : DOWN)}
            {stat('Value growth', signed(y.growth))}
          </div>
        </div>

        <div className="min-w-0">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#b9cbbf]">Return per year</p>
            <p className="text-[11px] text-[#9db3a5]">tap a year</p>
          </div>
          <div className="relative overflow-x-auto pb-1">
            <div className="relative flex gap-1.5" style={{ height: TOP + H + 44, minWidth: stats.length * 46 }}>
              <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-white/25" style={{ top: zero }} />
              {stats.map(s => {
                const r = s.returnPct, on = s.year === y.year;
                const h = r === null ? 0 : Math.max(3, (Math.abs(r) / range) * H), neg = (r ?? 0) < 0;
                return (
                  <button key={s.year} type="button" onClick={() => setYear(s.year)} aria-pressed={on} aria-label={`${s.year}: ${r === null ? 'return unknown' : pct(r)}`}
                    className={`group relative flex-1 rounded-xl transition ${on ? 'bg-white/10' : 'hover:bg-white/5'}`} style={{ minWidth: 40 }}>
                    {r !== null && (
                      <>
                        <span className="grow-y absolute left-1/2 w-[58%] max-w-9 -translate-x-1/2 rounded-md"
                          style={{ top: neg ? zero : zero - h, height: h, background: on ? GOLD : neg ? DOWN : UP, opacity: on ? 1 : 0.75, ['--o' as string]: neg ? 'top' : 'bottom' }} />
                        <span className="tabular absolute inset-x-0 text-center text-[11px] font-semibold" style={{ top: neg ? zero + h + 3 : zero - h - 16, color: on ? '#fff' : '#d8e4dc' }}>{pct(r, 1)}</span>
                      </>
                    )}
                    {r === null && <span className="absolute inset-x-0 text-center text-[11px] text-[#9db3a5]" style={{ top: zero - 18 }}>–</span>}
                    <span className={`absolute inset-x-0 bottom-1 text-center text-xs ${on ? 'font-bold text-[#e3a21a]' : 'text-[#b9cbbf]'}`}>{s.year}{s.partial ? '*' : ''}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/10 pt-5 sm:grid-cols-4">
        {stat('Since the start', known.length ? pct(cum * 100) : '–', known.length ? (cum >= 0 ? UP : DOWN) : undefined)}
        {stat('Total market profit', known.length ? signed(totalProfit) : '–', known.length ? (totalProfit >= 0 ? UP : DOWN) : undefined)}
        {stat('Value growth, all years', signed(totalGrowth))}
        {stat('Best year', best ? `${best.year} · ${pct(best.returnPct ?? 0)}` : '–')}
      </div>
    </section>
  );
}

export interface AcctInfo { id: number; type: string; owner: string; name: string }

/** One card per account for the chosen year; picking one opens its detail below. */
export function AccountCards({ accounts, perAcct, year, sel, onSelect }: {
  accounts: AcctInfo[]; perAcct: Record<number, YearStat[]>; year: number; sel: number; onSelect: (id: number) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {accounts.map(a => {
        const list = perAcct[a.id] ?? [], y = list.find(s => s.year === year), on = a.id === sel;
        const r = y?.returnPct ?? null, max = Math.max(1, ...list.map(s => Math.abs(s.returnPct ?? 0)));
        return (
          <button key={a.id} type="button" onClick={() => onSelect(a.id)} aria-pressed={on}
            className={`cq lift group relative overflow-hidden rounded-2xl border bg-[var(--card)] p-4 text-left ${on ? 'border-[#10281f] shadow-[4px_4px_0_#10281f]' : 'border-slate-200 hover:border-indigo-300'}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">{a.type}{a.name && a.name !== a.type ? ` · ${a.name}` : ''}</p>
                <p className="truncate text-xs text-slate-500">{a.owner || 'Account'}</p>
              </div>
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full transition ${on ? 'bg-[#10281f] text-[#e3a21a]' : 'bg-slate-100 text-slate-400 group-hover:text-indigo-600'}`}>
                {on ? <ArrowUpRight size={15} /> : <ChevronRight size={15} />}
              </span>
            </div>
            <div className="mt-3 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className={`display tabular text-4xl leading-none ${r === null ? 'text-slate-300' : r >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{r === null ? '–' : pct(r, 1)}</p>
                <p className="tabular mt-1.5 text-xs text-slate-500">{y ? <>{y.profit === null ? 'profit unknown' : `${signed(y.profit)} profit`} · {money(y.end, 0)}</> : `no data in ${year}`}</p>
              </div>
              <div className="flex h-10 items-center gap-[3px]" aria-hidden>
                {list.map(s => {
                  const v = s.returnPct, h = v === null ? 2 : Math.max(3, (Math.abs(v) / max) * 18);
                  return (
                    <span key={s.year} className="flex h-full w-[7px] flex-col justify-center">
                      <span className="block w-full rounded-[2px]" style={{ height: h, marginTop: v !== null && v < 0 ? 0 : 'auto', marginBottom: v !== null && v < 0 ? 'auto' : 0,
                        background: v === null ? '#cfc6b3' : s.year === year ? '#e3a21a' : v >= 0 ? '#2f7556' : '#c0594a', opacity: s.year === year ? 1 : 0.6 }} />
                    </span>
                  );
                })}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
