import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Download, Minus } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAccountHistory, useAccounts, usePeople } from '../api';
import { accountHistoryCsv } from '../local/routes';
import { downloadBlob } from '../local/download';
import { money, sum } from '../lib/calc';
import { ACCOUNT_META, isInvested, type AccountType } from '../lib/types';
import { COLORS, Card, ChartTooltip, Kpi, PageHeader, btnGhost } from '../components/ui';


export default function Accounts() {
  const accounts = useAccounts().data ?? [];
  const people = usePeople().data ?? [];
  const history = useAccountHistory().data ?? [];

  const [day, setDay] = useState('');            // '' = latest
  const [acct, setAcct] = useState('all');         // 'all' or an account id

  const owner = (pid: number) => people.find(p => p.id === pid)?.name ?? '';
  const label = (a: (typeof accounts)[number]) => `${a.type} · ${owner(a.person_id)}${a.name && a.name !== a.type ? ` · ${a.name}` : ''}`;
  const visible = useMemo(() => (acct === 'all' ? accounts : accounts.filter(a => String(a.id) === acct)), [accounts, acct]);

  // Daily history: for every date, each account's latest snapshot on or before it (gaps carry forward).
  // Before an account's first snapshot we use that first balance, so adding an account later doesn't look like a jump.
  const { full, dates } = useMemo(() => {
    const dates = [...new Set(history.map(h => h.date))].sort();
    const per = new Map(visible.map(a => [a.id, history.filter(h => h.account_id === a.id).sort((x, y) => x.date.localeCompare(y.date))]));
    const full = dates.map(d => {
      const row: Record<string, number | string> = { name: d, total: 0 };
      for (const a of visible) {
        const snaps = per.get(a.id) ?? [];
        const last = [...snaps].reverse().find(h => h.date <= d) ?? snaps[0];
        row[label(a)] = last?.balance ?? 0; row.total = (row.total as number) + (last?.balance ?? 0);
      }
      return row;
    });
    return { full, dates };
  }, [history, visible, people]);

  // the selected day (latest snapshot on or before it); everything below is "as of" that day
  const latest = dates[dates.length - 1] ?? '';
  const eff = day ? ([...dates].reverse().find(d => d <= day) ?? dates[0] ?? '') : latest;
  const atLatest = !day || eff === latest;
  const series = useMemo(() => full.filter(r => (r.name as string) <= eff), [full, eff]);
  const idx = dates.indexOf(eff);
  const step = (n: number) => { const d = dates[idx + n]; if (d) setDay(d === latest ? '' : d); };
  const row = series[series.length - 1];
  const bal = (a: (typeof accounts)[number]) => (atLatest || !row ? a.balance : Number(row[label(a)]) || 0);

  const total = sum(visible.map(bal));
  const registered = sum(visible.filter(a => ['TFSA', 'RRSP', 'FHSA'].includes(a.type)).map(bal));
  const invested = sum(visible.filter(a => isInvested(a.type)).map(bal));
  const growth = series.length > 1 ? (series[series.length - 1].total as number) - (series[0].total as number) : 0;
  const fmtDay = (d: string) => (d ? parse(d).toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Accounts" subtitle="Balances and net worth. A snapshot of every account is saved automatically each day." />

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1 rounded-2xl bg-slate-200/60 p-1">
          <button aria-label="Previous day" disabled={idx <= 0} onClick={() => step(-1)} className="rounded-xl p-2 text-slate-600 hover:bg-white disabled:opacity-30"><ChevronLeft size={18} /></button>
          <input type="date" value={eff} min={dates[0]} max={latest} onChange={e => setDay(e.target.value && e.target.value < latest ? e.target.value : '')}
            className="rounded-xl bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900 shadow-sm" />
          <button aria-label="Next day" disabled={atLatest} onClick={() => step(1)} className="rounded-xl p-2 text-slate-600 hover:bg-white disabled:opacity-30"><ChevronRight size={18} /></button>
        </div>
        {!atLatest && <button className={btnGhost} onClick={() => setDay('')}>Latest</button>}
        <select value={acct} onChange={e => setAcct(e.target.value)} aria-label="Account"
          className="min-w-0 max-w-full rounded-2xl bg-slate-200/60 px-3 py-2.5 text-sm font-medium text-slate-900">
          <option value="all">All accounts</option>
          {accounts.map(a => <option key={a.id} value={a.id}>{label(a)}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Kpi label={acct === 'all' ? 'Net worth' : 'Balance'} value={money(total)} hint={atLatest ? undefined : `on ${fmtDay(eff)}`} tone="green" />
        <Kpi label="Registered" hint="TFSA · RRSP · FHSA" value={money(registered)} tone="violet" />
        <Kpi label="Invested" value={money(invested)} hint={`${total ? ((invested / total) * 100).toFixed(2) : 0}% of net worth · excl. cash & home`} tone="blue" />
        <Kpi label="Change over history" value={`${growth >= 0 ? '+' : ''}${money(growth)}`} hint={`${series.length} daily snapshot${series.length === 1 ? '' : 's'}`} tone="amber" />
      </div>

      <NetWorthChart series={series} accounts={visible} label={label} />

      <DailyHistory series={series} accounts={visible} label={label} />
    </div>
  );
}

/* ---------------- Net worth over time: one clean line, scrub to read any day ---------------- */
const GROUP_COLOR = { Cash: '#38bdf8', Investing: '#6366f1', Home: '#f59e0b' } as const;
const short = (v: number) => (Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${(v / 1000).toFixed(2)}k`);

function NetWorthChart({ series, accounts, label }: { series: Row[]; accounts: { id: number; type: AccountType }[]; label: (a: any) => string }) {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>('90D');
  const [hi, setHi] = useState<number | null>(null);
  const n = RANGES.find(r => r[0] === range)![1];
  const view = useMemo(() => series.slice(-n).map(r => ({ date: r.name as string, total: r.total as number, row: r })), [series, n]);

  if (series.length < 2) return (
    <Card title="Net worth over time">
      <p className="text-sm text-slate-500">History started {(series[0]?.name as string) ?? 'today'}. Each day the app is open adds a point here.</p>
    </Card>
  );

  const idx = hi != null && view[hi] ? hi : view.length - 1;
  const cur = view[idx], first = view[0];
  const change = cur.total - first.total, pct = first.total ? (change / first.total) * 100 : 0;
  const lo = Math.min(...view.map(v => v.total)), top = Math.max(...view.map(v => v.total));
  const pad = Math.max((top - lo) * 0.15, top * 0.002);
  const groups = (['Cash', 'Investing', 'Home'] as const)
    .map(g => ({ g, v: accounts.filter(a => ACCOUNT_META[a.type].group === g).reduce((t, a) => t + (Number(cur.row[label(a)]) || 0), 0) }))
    .filter(x => x.v > 0);

  return (
    <Card title="Net worth over time" subtitle="Touch or hover the chart to read any day">
      <div className="space-y-4">
        <div className="inline-flex gap-1 rounded-2xl bg-slate-200/60 p-1">
          {RANGES.map(([id]) => (
            <button key={id} onClick={() => { setRange(id); setHi(null); }}
              className={`rounded-xl px-3.5 py-2 text-sm font-medium transition sm:px-4 ${range === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{id}</button>
          ))}
        </div>

        <div>
          <p className="text-xs font-medium text-slate-500">{parse(cur.date).toLocaleDateString('en-CA', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</p>
          <p className="display tabular num-hero mt-0.5 text-slate-900">{money(cur.total)}</p>
          <span className={`tabular mt-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold ${change >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
            {change >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{signed(change)} · {Math.abs(pct).toFixed(2)}%
            <span className="font-normal text-slate-500">since {parse(first.date).toLocaleDateString('en-CA', { day: 'numeric', month: 'short' })}</span>
          </span>
        </div>

        <div className="-mx-2 h-56 touch-pan-y select-none sm:mx-0 sm:h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={view} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}
              onMouseMove={(s: any) => { const i = Number(s?.activeIndex); if (Number.isFinite(i)) setHi(i); }}
              onMouseLeave={() => setHi(null)}
              onTouchMove={(s: any) => { const i = Number(s?.activeIndex); if (Number.isFinite(i)) setHi(i); }}
              onTouchEnd={() => setHi(null)}>
              <defs><linearGradient id="nw" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6366f1" stopOpacity={0.35} /><stop offset="100%" stopColor="#6366f1" stopOpacity={0} /></linearGradient></defs>
              <XAxis dataKey="date" hide />
              <YAxis hide domain={[Math.floor(lo - pad), Math.ceil(top + pad)]} />
              <Tooltip content={() => null} cursor={{ stroke: '#6366f1', strokeWidth: 1.5, strokeDasharray: '4 4' }} />
              <Area type="monotone" dataKey="total" stroke="#6366f1" strokeWidth={3} fill="url(#nw)" dot={false} activeDot={{ r: 6, strokeWidth: 3, stroke: '#fff', fill: '#6366f1' }} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
          <div className="tabular -mt-1 flex justify-between px-2 text-[11px] text-slate-400 sm:px-0">
            <span>{parse(first.date).toLocaleDateString('en-CA', { day: 'numeric', month: 'short' })} · low {short(lo)}</span>
            <span>high {short(top)}</span>
          </div>
        </div>

        {/* where it sits on the selected day */}
        <div className="space-y-2.5 border-t border-slate-100 pt-4">
          {groups.map(({ g, v }) => (
            <div key={g}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 font-medium text-slate-700"><i className="h-2.5 w-2.5 rounded-full" style={{ background: GROUP_COLOR[g] }} />{g}</span>
                <span className="tabular whitespace-nowrap font-semibold text-slate-900">{money(v)} <span className="text-xs font-normal text-slate-400">{cur.total ? Math.round((v / cur.total) * 100) : 0}%</span></span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${cur.total ? (v / cur.total) * 100 : 0}%`, background: GROUP_COLOR[g] }} /></div>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

/* ---------------- Daily history: a visual timeline instead of a wide table ---------------- */
type Row = Record<string, number | string>;
const RANGES = [['30D', 30], ['90D', 90], ['1Y', 365], ['All', 99999]] as const;
const parse = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd); };
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${money(Math.abs(n))}`;

function Delta({ v, big = false }: { v: number | null; big?: boolean }) {
  if (v == null) return <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-500">First day</span>;
  const flat = Math.abs(v) < 0.5, up = v > 0;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`tabular inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 font-semibold ${big ? 'text-sm' : 'text-xs'} ${flat ? 'bg-slate-100 text-slate-500' : up ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
      <Icon size={13} />{flat ? 'No change' : signed(v)}
    </span>
  );
}

function DailyHistory({ series, accounts, label }: { series: Row[]; accounts: { id: number }[]; label: (a: any) => string }) {
  const [range, setRange] = useState<(typeof RANGES)[number][0]>('90D');
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(10);

  const days = useMemo(() => series.map((r, i) => ({
    date: r.name as string, total: r.total as number,
    delta: i ? (r.total as number) - (series[i - 1].total as number) : null,
    parts: accounts.map((a, j) => ({ a, color: COLORS[j % COLORS.length], name: label(a), v: r[label(a)] as number })),
  })), [series, accounts]);

  const n = RANGES.find(r => r[0] === range)![1];
  const view = days.slice(-n);
  const first = view[0], last = view[view.length - 1];
  const change = first && last ? last.total - first.total : 0;
  const changePct = first?.total ? (change / first.total) * 100 : 0;
  const moves = view.filter(d => d.delta != null);
  const best = moves.reduce<typeof moves[number] | null>((m, d) => (!m || d.delta! > m.delta! ? d : m), null);
  const worst = moves.reduce<typeof moves[number] | null>((m, d) => (!m || d.delta! < m.delta! ? d : m), null);
  const upDays = moves.filter(d => d.delta! > 0).length;

  const list = [...view].reverse();
  const shown = list.slice(0, limit);
  const monthOf = (d: string) => parse(d).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
  const maxAbs = Math.max(1, ...moves.map(d => Math.abs(d.delta!)));

  const stat = (title: string, value: string, sub: string, tone = 'text-slate-900') => (
    <div className="cq rounded-2xl bg-slate-50/80 p-3.5 ring-1 ring-slate-200/60">
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">{title}</p>
      <p className={`tabular num-xl mt-1 font-semibold tracking-tight ${tone}`}>{value}</p>
      <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>
    </div>
  );

  return (
    <Card title="Daily history" subtitle="How your total moved, day by day. Tap a day to see each account."
      right={<button className={btnGhost} onClick={() => downloadBlob(new Blob([accountHistoryCsv()], { type: 'text/csv' }), 'account-history.csv')}><Download size={16} />CSV</button>}>
      {days.length === 0 ? <p className="text-sm text-slate-500">No snapshots yet. One is saved each day the app is open.</p> : (
        <div className="space-y-5">
          {/* range chips */}
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1">
            <div className="inline-flex gap-1 rounded-2xl bg-slate-200/60 p-1">
              {RANGES.map(([id]) => (
                <button key={id} onClick={() => { setRange(id); setLimit(10); setOpen(null); }}
                  className={`rounded-xl px-4 py-2 text-sm font-medium transition ${range === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{id}</button>
              ))}
            </div>
          </div>

          {/* headline for the range */}
          <div className="hero-ink cq overflow-hidden rounded-3xl p-5 sm:p-6">
            <p className="text-xs font-medium text-indigo-100">Total on {last && parse(last.date).toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
            <p className="display tabular num-hero mt-1">{money(last?.total ?? 0)}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className={`tabular inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold ${change >= 0 ? 'bg-emerald-400/25 text-emerald-50' : 'bg-rose-400/30 text-rose-50'}`}>
                {change >= 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}{signed(change)} · {Math.abs(changePct).toFixed(2)}%
              </span>
              <span className="text-indigo-100">over {view.length} day{view.length === 1 ? '' : 's'}</span>
            </div>
            {moves.length > 1 && (
              <div className="mt-4 h-24">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={view} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                    <defs><linearGradient id="dh" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#4f9372" stopOpacity={0.55} /><stop offset="100%" stopColor="#4f9372" stopOpacity={0} /></linearGradient></defs>
                    <YAxis hide domain={['dataMin', 'dataMax']} /><XAxis hide dataKey="date" />
                    <Area type="monotone" dataKey="total" stroke="#4f9372" strokeWidth={2.5} fill="url(#dh)" dot={false} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* quick facts */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {stat('Best day', best ? signed(best.delta!) : '–', best ? parse(best.date).toLocaleDateString('en-CA', { day: 'numeric', month: 'short' }) : 'Not enough data', 'text-emerald-600')}
            {stat('Worst day', worst ? signed(worst.delta!) : '–', worst ? parse(worst.date).toLocaleDateString('en-CA', { day: 'numeric', month: 'short' }) : 'Not enough data', worst && worst.delta! < 0 ? 'text-rose-600' : 'text-slate-900')}
            {stat('Up days', moves.length ? `${upDays} of ${moves.length}` : '–', moves.length ? `${((upDays / moves.length) * 100).toFixed(2)}% of days` : 'Not enough data')}
            {stat('Snapshots', String(view.length), `since ${first ? parse(first.date).toLocaleDateString('en-CA', { day: 'numeric', month: 'short' }) : '–'}`)}
          </div>

          {/* daily moves as bars */}
          {moves.length > 1 && (
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Change each day</p>
              <div className="h-32">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={moves} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                    <XAxis hide dataKey="date" /><YAxis hide />
                    <Tooltip content={<ChartTooltip fmt={(v: number) => signed(v)} />} cursor={{ fill: '#1f5c4411' }} />
                    <Bar dataKey="delta" name="Change" radius={3} isAnimationActive={false}>
                      {moves.map(d => <Cell key={d.date} fill={d.delta! >= 0 ? '#10b981' : '#f43f5e'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* legend */}
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 border-t border-slate-100 pt-4 text-xs text-slate-600">
            {days[0].parts.map(p => <span key={p.a.id} className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />{p.name}</span>)}
          </div>

          {/* timeline */}
          <ol className="space-y-1">
            {shown.map((d, i) => {
              const m = monthOf(d.date), newMonth = i === 0 || monthOf(shown[i - 1].date) !== m;
              const isOpen = open === d.date, dt = parse(d.date), share = d.total || 1;
              return (
                <li key={d.date}>
                  {newMonth && <p className="sticky top-12 z-[1] -mx-1 bg-white/90 px-1 pb-1 pt-4 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400 backdrop-blur md:top-0">{m}</p>}
                  <div className={`lift overflow-hidden rounded-2xl border ${isOpen ? 'border-indigo-200 bg-indigo-50/40' : 'border-slate-200/70 bg-white'}`}>
                    <button onClick={() => setOpen(isOpen ? null : d.date)} aria-expanded={isOpen} className="block w-full p-3 text-left sm:p-3.5">
                    <div className="flex items-center gap-3">
                      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-center leading-none">
                        <span><span className="block text-lg font-semibold text-slate-900">{dt.getDate()}</span><span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">{dt.toLocaleDateString('en-CA', { weekday: 'short' })}</span></span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <p className="tabular text-base font-semibold tracking-tight text-slate-900">{money(d.total)}</p>
                          <Delta v={d.delta} />
                        </div>
                        <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-100">
                          {d.parts.map(p => p.v > 0 && <div key={p.a.id} style={{ width: `${(p.v / share) * 100}%`, background: p.color }} />)}
                        </div>
                      </div>
                      <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </div>
                    </button>
                    {isOpen && (
                      <ul className="mx-3 grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-1.5 border-t border-slate-200/70 pb-3 pt-3 text-sm sm:mx-3.5 sm:grid-cols-2">
                        {d.parts.map(p => (
                          <li key={p.a.id} className="flex items-center justify-between gap-3">
                            <span className="flex min-w-0 items-center gap-2 text-slate-600"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} /><span className="min-w-0 [overflow-wrap:anywhere]">{p.name}</span></span>
                            <span className="tabular shrink-0 whitespace-nowrap font-semibold text-slate-900">{money(p.v)} <span className="text-xs font-normal text-slate-400">{((p.v / share) * 100).toFixed(2)}%</span></span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {list.length > limit && <button className={`${btnGhost} w-full`} onClick={() => setLimit(l => l + 14)}>Show 14 more days ({list.length - limit} left)</button>}
        </div>
      )}
    </Card>
  );
}

