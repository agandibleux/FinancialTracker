import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Coins, Flame, Scissors, Trophy, Wallet } from 'lucide-react';
import { MONTHS, money, sum } from '../lib/calc';
import { CLS, GEO, chainedReturn, enrich, exposure, monthlyBalances, type YearStat } from '../lib/portfolio';
import type { Holding, Snapshot } from '../lib/types';
import { Card, ChartTooltip, CountUp, CrossTable, GRID, Kpi } from './ui';
import { Btn, Dropdown } from './controls';

export interface ComparedAccount { id: number; label: string; balance: number }

const pct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
const share = (n: number) => `${n.toFixed(2)}%`;
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${money(Math.abs(n))}`;
const axis = { stroke: '#94a3b8', fontSize: 11, tickLine: false, axisLine: false };

// bright enough to read on both the dark leaderboard and the light cards
const PALETTE = ['#2f9e73', '#e3a21a', '#d96a50', '#3a9fb5', '#a77bd1', '#8fb04a', '#e07fa6', '#7c93c9'];
const MEDALS = ['#f0b429', '#c3ccd3', '#cd8a55'];
const UP = '#8fd6ac', DOWN = '#f19a8b';

type Measure = 'returnPct' | 'profit' | 'contributions' | 'growth' | 'end';
const MEASURES: { id: Measure; label: string; fmt: (n: number) => string; best: boolean }[] = [
  { id: 'returnPct', label: 'Return', fmt: pct, best: true }, { id: 'profit', label: 'Market profit', fmt: signed, best: true },
  { id: 'contributions', label: 'Net deposits', fmt: signed, best: false }, { id: 'growth', label: 'Value growth', fmt: signed, best: false },
  { id: 'end', label: 'Year-end value', fmt: money, best: false },
];

type RowSpec = { label: string; values: (number | null)[]; fmt: (n: number) => string; best?: boolean };

/** The value to highlight: only when there is something to beat. */
const leader = (r: RowSpec) => {
  const known = r.values.filter((v): v is number => v !== null);
  return r.best && known.length > 1 && new Set(known).size > 1 ? Math.max(...known) : null;
};

/** `heat` tints each cell by how large the gain or loss is, so the strong years stand out at a glance. */
function Rows({ rows, ids, heat = false }: { rows: RowSpec[]; ids: number[]; heat?: boolean }) {
  const max = Math.max(1e-9, ...rows.flatMap(r => r.values.map(v => Math.abs(v ?? 0))));
  const tint = (v: number | null) => (!heat || v === null ? undefined : `rgba(${v >= 0 ? '47,158,115' : '217,106,80'},${(0.08 + 0.3 * Math.abs(v) / max).toFixed(2)})`);
  return rows.map(r => {
    const top = leader(r);
    return (
      <tr key={r.label}>
        <td className="px-3 py-2 text-slate-700">{r.label}</td>
        {r.values.map((v, i) => {
          const wins = v !== null && v === top;
          return (
            <td key={ids[i]} className={`tabular px-3 py-2 text-right ${wins ? 'font-bold text-emerald-600' : 'text-slate-900'}`}>
              <span className="inline-flex items-center justify-end gap-1.5 rounded-lg px-2 py-0.5" style={{ background: tint(v) }}>
                {wins && <Trophy size={13} aria-label="Ahead" style={{ color: MEDALS[0] }} />}{v === null ? '–' : r.fmt(v)}
              </span>
            </td>
          );
        })}
      </tr>
    );
  });
}

/** Accounts side by side: returns per year, value over time and one column of figures each. */
export function CompareAccounts({ accounts, perAcct, holdings, balances }: {
  accounts: ComparedAccount[]; perAcct: Record<number, YearStat[]>; holdings: Holding[]; balances: Snapshot[];
}) {
  const [hidden, setHidden] = useState<number[]>([]);
  const [fromPick, setFrom] = useState<number | null>(null);
  const [toPick, setTo] = useState<number | null>(null);
  const [measure, setMeasure] = useState<Measure>('returnPct');
  const shown = accounts.filter(a => !hidden.includes(a.id));
  const color = (id: number) => PALETTE[accounts.findIndex(a => a.id === id) % PALETTE.length];
  const toggle = (id: number) => setHidden(h => (h.includes(id) ? h.filter(x => x !== id) : [...h, id]));

  const years = [...new Set(shown.flatMap(a => (perAcct[a.id] ?? []).map(y => y.year)))].sort((a, b) => a - b);
  // the period defaults to everything on record, so a new year joins it by itself
  const year = toPick !== null && years.includes(toPick) ? toPick : years[years.length - 1];
  const from = fromPick !== null && years.includes(fromPick) && fromPick <= year ? fromPick : years[0];
  const period = years.filter(y => y >= from && y <= year);
  const span = from === year ? String(year) : `${from} to ${year}`;
  const stat = (id: number, y = year) => (perAcct[id] ?? []).find(s => s.year === y);
  const inPeriod = (id: number) => (perAcct[id] ?? []).filter(s => s.year >= from && s.year <= year);
  const ids = shown.map(a => a.id);

  const returns = period.map(y => ({ name: String(y), ...Object.fromEntries(shown.map(a => [`a${a.id}`, stat(a.id, y)?.returnPct ?? null])) }));
  const worth = monthlyBalances(balances, ids).filter(r => { const y = Number(String(r.month).slice(0, 4)); return y >= from && y <= year; }).map(r => {
    const [y, m] = String(r.month).split('-').map(Number);
    return { ...r, name: `${MONTHS[m - 1].slice(0, 3)} ${String(y).slice(2)}` };
  });

  const total = sum(accounts.map(a => a.balance));
  const data = shown.map(a => {
    const rows = enrich(holdings.filter(h => h.account_id === a.id && h.shares > 0));
    const value = sum(rows.map(r => r.value));
    const weighted = (n: number) => (value ? n / value * 100 : null);
    const mix = (keys: typeof GEO) => { const x = exposure(rows, keys); return (label: string) => (value ? x.find(e => e.name === label)?.pct ?? 0 : null); };
    return {
      a, all: chainedReturn(inPeriod(a.id)), year: stat(a.id), geo: mix(GEO), cls: mix(CLS),
      gain: value ? sum(rows.map(r => r.gain)) : null, fee: weighted(sum(rows.map(r => r.feeYear))), yld: weighted(sum(rows.map(r => r.incomeYear))),
    };
  });
  const col = (f: (d: (typeof data)[number]) => number | null | undefined) => data.map(d => f(d) ?? null);
  const groups: { title: string; rows: RowSpec[] }[] = [
    { title: 'Today', rows: [
      { label: 'Value', values: col(d => d.a.balance), fmt: money },
      { label: 'Share of all investments', values: col(d => (total ? d.a.balance / total * 100 : null)), fmt: share },
      { label: 'Gain on current holdings', values: col(d => d.gain), fmt: signed, best: true },
      { label: 'Fees a year (MER)', values: col(d => d.fee), fmt: share },
      { label: 'Yield a year', values: col(d => d.yld), fmt: share },
    ] },
    { title: String(year ?? ''), rows: [
      { label: 'Return', values: col(d => d.year?.returnPct), fmt: pct, best: true },
      { label: 'Market profit', values: col(d => d.year?.profit), fmt: signed, best: true },
      { label: 'Net deposits', values: col(d => d.year?.contributions), fmt: signed },
      { label: 'Value growth', values: col(d => d.year?.growth), fmt: signed },
    ] },
    { title: span, rows: [
      { label: 'Total return', values: col(d => d.all.pct), fmt: pct, best: true },
      { label: 'Average return per year', values: col(d => (d.all.pct === null ? null : (Math.pow(1 + d.all.pct / 100, 1 / d.all.years) - 1) * 100)), fmt: pct, best: true },
      { label: 'Market profit', values: col(d => d.all.profit), fmt: signed, best: true },
      { label: 'Years with a known return', values: col(d => d.all.years), fmt: String },
    ] },
    { title: 'Mix', rows: [
      ...CLS.map(k => ({ label: k.label, values: col(d => d.cls(k.label)), fmt: share })),
      ...GEO.map(k => ({ label: k.label, values: col(d => d.geo(k.label)), fmt: share })),
    ] },
  ];
  // the leaderboard: ranked by total return over the period, accounts without one listed last
  const ranked = [...data].sort((a, b) => (b.all.pct ?? -Infinity) - (a.all.pct ?? -Infinity));
  const champ = ranked[0]?.all.pct != null ? ranked[0] : undefined;
  const second = ranked[1]?.all.pct != null ? ranked[1] : undefined;
  const widest = Math.max(1e-9, ...data.map(d => Math.abs(d.all.pct ?? 0)));
  const best = <T,>(list: T[], score: (x: T) => number) => list.reduce<T | undefined>((b, x) => (b === undefined || score(x) > score(b) ? x : b), undefined);
  const earner = best(data.filter(d => d.all.profit !== null), d => d.all.profit!);
  const hottest = best(shown.flatMap(a => inPeriod(a.id).filter(y => y.returnPct !== null).map(y => ({ a, y }))), x => x.y.returnPct!);
  const biggest = best(data, d => d.a.balance);
  const cheapest = best(data.filter(d => d.fee !== null && d.fee > 0), d => -d.fee!);

  const m = MEASURES.find(x => x.id === measure)!;
  const yearRows: RowSpec[] = [...period].reverse().map(y => ({ label: String(y), values: ids.map(id => stat(id, y)?.[measure] ?? null), fmt: m.fmt, best: m.best }));
  // one closing line over the whole period; a year-end value has no meaningful total
  if (measure !== 'end') yearRows.push({
    label: measure === 'returnPct' ? `Total, ${span}` : `Sum, ${span}`, fmt: m.fmt, best: m.best,
    values: ids.map(id => {
      if (measure === 'returnPct') return chainedReturn(inPeriod(id)).pct;
      const known = inPeriod(id).map(s => s[measure]).filter((v): v is number => v !== null);
      return known.length ? sum(known) : null;
    }),
  });
  const pickYear = (label: string, value: number, set: (y: number) => void, options: number[]) => (
    <label className="flex items-center gap-2 text-sm text-slate-600">{label}
      <Dropdown className="!w-24" aria-label={label} value={value} onChange={e => set(Number(e.target.value))}>{[...options].reverse().map(y => <option key={y} value={y}>{y}</option>)}</Dropdown>
    </label>
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Accounts to compare">
        {accounts.map(a => (
          <Btn key={a.id} variant="secondary" size="sm" aria-pressed={!hidden.includes(a.id)} onClick={() => toggle(a.id)} className={hidden.includes(a.id) ? 'opacity-45' : ''}>
            <span aria-hidden className="mr-2 inline-block h-3 w-3 shrink-0 rounded-full align-middle" style={{ background: hidden.includes(a.id) ? '#b8b2a4' : color(a.id) }} />{a.label}
          </Btn>
        ))}
      </div>

      {years.length > 1 && (
        <div className="flex flex-wrap items-center gap-3">
          {pickYear('From', from, setFrom, years.filter(y => y <= year))}
          {pickYear('To', year, setTo, years.filter(y => y >= from))}
        </div>
      )}

      {!shown.length ? <Card><p className="text-sm text-slate-500">Pick at least one account above.</p></Card> : (
        <>
          <section className="hero-ink cq overflow-hidden rounded-xl p-5 shadow-[0_24px_60px_-28px_rgba(16,40,31,.7)] sm:p-7">
            <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:gap-10">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-[#e3a21a]"><Trophy size={16} />Best performer · {span}</p>
                {champ ? (
                  <>
                    <p className="display tabular mt-3 text-[4.25rem] leading-none sm:text-[5.5rem]" style={{ color: champ.all.pct! >= 0 ? UP : DOWN }}><CountUp value={champ.all.pct!} format={pct} /></p>
                    <p className="mt-3 flex items-center gap-2 text-lg font-semibold text-[#f6f1e4]"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: color(champ.a.id) }} />{champ.a.label}</p>
                    <p className="mt-1.5 text-sm text-[#d8e4dc]">
                      <b style={{ color: (champ.all.profit ?? 0) >= 0 ? UP : DOWN }}>{signed(champ.all.profit ?? 0)}</b> market profit
                      {second && <> · ahead of #2 by <b>{(champ.all.pct! - second.all.pct!).toFixed(2)} points</b></>}
                    </p>
                  </>
                ) : <p className="mt-3 text-sm text-[#d8e4dc]">No account has a known return for {span} yet. Add the missing top-ups on the Overview tab.</p>}
              </div>

              <ol className="min-w-0 space-y-2.5" aria-label={`Ranking by total return, ${span}`}>
                {ranked.map((d, i) => {
                  const r = d.all.pct;
                  return (
                    <li key={d.a.id} className={`flex items-center gap-3 rounded-2xl p-3 ${i === 0 && r !== null ? 'bg-white/10 ring-1 ring-[#e3a21a]/60' : 'bg-white/5'}`}>
                      <span className="tabular grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold text-[#10281f]" style={{ background: r === null ? '#5d6f64' : MEDALS[i] ?? '#9db3a5' }}>{r === null ? '–' : i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="min-w-0 text-sm font-semibold leading-snug text-[#f6f1e4] [overflow-wrap:anywhere]">{d.a.label}</p>
                          <p className="tabular shrink-0 text-lg font-bold" style={{ color: r === null ? '#9db3a5' : r >= 0 ? UP : DOWN }}>{r === null ? 'not ranked' : pct(r)}</p>
                        </div>
                        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/10">
                          {r !== null && <span key={span} className="grow block h-full rounded-full" style={{ width: `${Math.max(2, Math.abs(r) / widest * 100)}%`, background: r >= 0 ? color(d.a.id) : DOWN }} />}
                        </div>
                        <p className="tabular mt-1 text-xs text-[#9db3a5]">{money(d.a.balance)}{d.all.profit !== null && <> · {signed(d.all.profit)} profit</>}{r !== null && d.all.years < period.length && <> · only {d.all.years} of {period.length} years</>}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          </section>

          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Kpi label="Most money made" tone="green" icon={Coins} value={earner ? signed(earner.all.profit!) : '—'} hint={earner?.a.label ?? 'no profit known yet'} />
            <Kpi label="Best single year" tone="rose" icon={Flame} value={hottest ? pct(hottest.y.returnPct!) : '—'} hint={hottest ? `${hottest.y.year} · ${hottest.a.label}` : 'no return known yet'} />
            <Kpi label="Biggest account" tone="blue" icon={Wallet} value={biggest ? money(biggest.a.balance) : '—'} hint={biggest ? `${total ? `${share(biggest.a.balance / total * 100)} · ` : ''}${biggest.a.label}` : undefined} />
            <Kpi label="Lowest fees" tone="violet" icon={Scissors} value={cheapest ? `${share(cheapest.fee!)} a year` : '—'} hint={cheapest?.a.label ?? 'add MER to your holdings'} />
          </div>

          <div className="grid gap-4 sm:gap-6 xl:grid-cols-2">
            <Card title="Return per year" subtitle="Deposits excluded. A missing bar means the return is unknown for that year.">
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={returns} margin={{ left: -8, top: 8 }}>
                  <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={(v: number) => `${v}%`} />
                  <Tooltip content={<ChartTooltip fmt={share} />} cursor={{ fill: '#1f5c4411' }} /><Legend iconType="circle" iconSize={8} /><ReferenceLine y={0} stroke="#94a3b8" />
                  {shown.map(a => (
                    <Bar key={a.id} name={a.label} dataKey={`a${a.id}`} fill={color(a.id)} radius={[6, 6, 0, 0]} maxBarSize={56}>
                      <LabelList dataKey={`a${a.id}`} position="top" fontSize={11} fontWeight={700} fill={color(a.id)} formatter={(v: unknown) => (typeof v === 'number' ? `${v.toFixed(1)}%` : '')} />
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </Card>
            <Card title="Value over time" subtitle="Month-end balance, deposits included.">
              <ResponsiveContainer width="100%" height={280}>
                <AreaChart data={worth} margin={{ left: -8, top: 8 }}>
                  <defs>{shown.map(a => (
                    <linearGradient key={a.id} id={`fill-a${a.id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color(a.id)} stopOpacity={0.35} /><stop offset="100%" stopColor={color(a.id)} stopOpacity={0} /></linearGradient>
                  ))}</defs>
                  <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={(v: number) => `$${(v / 1000).toFixed(0)}k`} />
                  <Tooltip content={<ChartTooltip />} /><Legend iconType="circle" iconSize={8} />
                  {shown.map(a => <Area key={a.id} type="monotone" name={a.label} dataKey={`a${a.id}`} stroke={color(a.id)} strokeWidth={3} fill={`url(#fill-a${a.id})`} />)}
                </AreaChart>
              </ResponsiveContainer>
            </Card>
          </div>

          <Card title="Year by year" subtitle="One row per year, one column per account. A dash means the figure is unknown."
            right={<Dropdown className="!w-auto" aria-label="Figure" value={measure} onChange={e => setMeasure(e.target.value as Measure)}>{MEASURES.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</Dropdown>}>
            <CrossTable className="overflow-x-auto">
              <table className="w-full text-[15px]">
                <thead><tr className="text-left text-sm text-slate-500">
                  <th className="px-3 py-2.5 font-medium">Year</th>
                  {shown.map(a => <th key={a.id} className="px-3 py-2.5 text-right font-medium">{a.label}</th>)}
                </tr></thead>
                <tbody><Rows rows={yearRows} ids={ids} heat={measure === 'returnPct' || measure === 'profit'} /></tbody>
              </table>
            </CrossTable>
          </Card>

          <Card title="Side by side" subtitle="A trophy marks the account that is ahead. An account may not cover every year, so check the number of years.">
            <CrossTable className="overflow-x-auto">
              <table className="w-full text-[15px]">
                <thead><tr className="text-left text-sm text-slate-500">
                  <th className="px-3 py-2.5 font-medium">&nbsp;</th>
                  {shown.map(a => <th key={a.id} className="px-3 py-2.5 text-right font-medium">{a.label}</th>)}
                </tr></thead>
                {groups.map(g => (
                  <tbody key={g.title}>
                    <tr><th colSpan={shown.length + 1} className="px-3 pb-1 pt-4 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">{g.title}</th></tr>
                    <Rows rows={g.rows} ids={ids} />
                  </tbody>
                ))}
              </table>
            </CrossTable>
          </Card>
        </>
      )}
    </div>
  );
}
