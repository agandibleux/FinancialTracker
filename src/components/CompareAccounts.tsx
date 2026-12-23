import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { MONTHS, money, sum } from '../lib/calc';
import { CLS, GEO, chainedReturn, enrich, exposure, monthlyBalances, type YearStat } from '../lib/portfolio';
import type { Holding, Snapshot } from '../lib/types';
import { COLORS, Card, ChartTooltip, CrossTable, GRID } from './ui';
import { Btn, Dropdown } from './controls';

export interface ComparedAccount { id: number; label: string; balance: number }

const pct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
const share = (n: number) => `${n.toFixed(2)}%`;
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${money(Math.abs(n))}`;
const axis = { stroke: '#94a3b8', fontSize: 11, tickLine: false, axisLine: false };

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

function Rows({ rows, ids }: { rows: RowSpec[]; ids: number[] }) {
  return rows.map(r => {
    const top = leader(r);
    return (
      <tr key={r.label}>
        <td className="px-3 py-2 text-slate-700">{r.label}</td>
        {r.values.map((v, i) => <td key={ids[i]} className={`tabular px-3 py-2 text-right ${v !== null && v === top ? 'font-bold text-emerald-600' : 'text-slate-900'}`}>{v === null ? '–' : r.fmt(v)}</td>)}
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
  const color = (id: number) => COLORS[accounts.findIndex(a => a.id === id) % COLORS.length];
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
          <Btn key={a.id} variant={hidden.includes(a.id) ? 'secondary' : 'primary'} size="sm" aria-pressed={!hidden.includes(a.id)} onClick={() => toggle(a.id)}>
            <i className="h-2.5 w-2.5 rounded-full ring-1 ring-white" style={{ background: color(a.id) }} />{a.label}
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
          <div className="grid gap-4 sm:gap-6 xl:grid-cols-2">
            <Card title="Return per year" subtitle="Deposits excluded. A missing bar means the return is unknown for that year.">
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={returns} margin={{ left: -8, top: 8 }}>
                  <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={(v: number) => `${v}%`} />
                  <Tooltip content={<ChartTooltip fmt={share} />} cursor={{ fill: '#1f5c4411' }} /><Legend iconType="circle" iconSize={8} /><ReferenceLine y={0} stroke="#94a3b8" />
                  {shown.map(a => <Bar key={a.id} name={a.label} dataKey={`a${a.id}`} fill={color(a.id)} radius={[4, 4, 0, 0]} maxBarSize={28} />)}
                </BarChart>
              </ResponsiveContainer>
            </Card>
            <Card title="Value over time" subtitle="Month-end balance, deposits included.">
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={worth} margin={{ left: -8, top: 8 }}>
                  <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={(v: number) => `$${(v / 1000).toFixed(0)}k`} />
                  <Tooltip content={<ChartTooltip />} /><Legend iconType="circle" iconSize={8} />
                  {shown.map(a => <Line key={a.id} name={a.label} dataKey={`a${a.id}`} stroke={color(a.id)} strokeWidth={3} dot={false} />)}
                </LineChart>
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
                <tbody><Rows rows={yearRows} ids={ids} /></tbody>
              </table>
            </CrossTable>
          </Card>

          <Card title="Side by side" subtitle="Bold green marks the account that is ahead. An account may not cover every year, so check the number of years.">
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
