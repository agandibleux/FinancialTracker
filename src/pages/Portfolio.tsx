import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarDays, ClipboardPaste, Plus, RefreshCw, Trash2, TrendingUp, Wallet } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccountHistory, useAccounts, useDelete, useDeposits, useHoldingHistory, useHoldings, usePeople, useSave } from '../api';
import { apiFetch } from '../local/routes';
import { priceSourceInfo } from '../local/quotes';
import { money, sum } from '../lib/calc';
import { CLS, GEO, enrich, exposure, groupBy, parsePasted, yearlyStats, combineYears, type Row, type YearStat } from '../lib/portfolio';
import type { Holding } from '../lib/types';
import { toast } from '../lib/toast';
import { SOURCES, googleUrl, yahooUrl } from '../lib/source';
import { Positions, type Sort } from '../components/Positions';
import { applyRemoteOverrides, loadOverrides, storeOverrides, type Override, type Overrides } from '../lib/overrides';
import { SellDialog } from '../components/SellDialog';
import { AccountCards, YearlyHero } from '../components/YearlyOverview';
import { fetchKv } from '../lib/remote';
import { applyRemoteSales, loadSales, saleAdjustments, storeSales, type Sale } from '../lib/sales';
import { Badge, COLORS, Card, ChartTooltip, CrossTable, EmptyState, GRID, Kpi, PageHeader, Tabs, btnCls, btnGhost, inputCls } from '../components/ui';

const pct = (n: number, d = 2) => `${n >= 0 ? '+' : ''}${n.toFixed(d)}%`;
const tone = (n: number) => (n >= 0 ? 'text-emerald-600' : 'text-rose-600');
const blank = (account_id: number): Holding => ({ account_id, ticker: '', quote_symbol: '', info: '', sector: '', expense_ratio: 0, yield_pct: 0, shares: 0, avg_price: 0, price: 0, prev_close: 0, price_date: '', target_pct: 0, usa: 0, can: 0, other_geo: 0, stocks: 100, bonds: 0, other_cls: 0 });

function Mix({ title, data }: { title: string; data: { name: string; value: number; pct: number }[] }) {
  return (
    <Card title={title}>
      <ResponsiveContainer width="100%" height={220}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={45} outerRadius={80} paddingAngle={2} stroke="none">
            {data.map((x, i) => <Cell key={x.name} fill={COLORS[i % COLORS.length]} />)}
          </Pie>
          <Tooltip content={<ChartTooltip />} />
        </PieChart>
      </ResponsiveContainer>
      <ul className="mt-2 space-y-1 text-sm">
        {data.map((x, i) => <li key={x.name} className="flex justify-between"><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />{x.name}</span><b className="tabular">{x.pct.toFixed(2)}%</b></li>)}
      </ul>
    </Card>
  );
}

function YearlyView({ stats, scope, perAcct, overrides, setOverride }: {
  stats: YearStat[]; scope: { id: number; label: string }[];
  perAcct: Record<number, YearStat[]>; overrides: Overrides; setOverride: (id: number, year: number, field: keyof Override, v: number | null) => void;
}) {
  const known = stats.filter(y => y.returnPct !== null);
  const total = known.reduce((t, y) => t + (y.profit ?? 0), 0);
  const cum = known.reduce((f, y) => f * (1 + (y.returnPct ?? 0) / 100), 1) - 1;
  const best = known.length ? known.reduce((a, b) => ((b.returnPct ?? 0) > (a.returnPct ?? 0) ? b : a)) : null;
  const money0 = (n: number | null) => (n === null ? '–' : money(n));
  return (
    <>
      {!stats.length ? (
        <EmptyState title="No history yet" text="Yearly stats are built from the daily account balances saved each day the app is open." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Kpi label="Growth" value={`${stats.reduce((t, y) => t + y.growth, 0) >= 0 ? '+' : ''}${money(stats.reduce((t, y) => t + y.growth, 0))}`} tone="blue" hint="all years, incl. deposits" />
            <Kpi label="Market profit" value={known.length ? `${total >= 0 ? '+' : ''}${money(total)}` : '–'} tone={total >= 0 ? 'green' : 'rose'} hint={known.length ? `${known.length} of ${stats.length} years` : 'enter deposits below'} />
            <Kpi label="Cumulative return" value={known.length ? pct(cum * 100) : '–'} tone={cum >= 0 ? 'indigo' : 'rose'} hint="chained yearly returns" />
            <Kpi label="Best year" value={best ? `${best.year}` : '–'} tone="violet" hint={best ? pct(best.returnPct ?? 0) : undefined} />
          </div>
          <Card title="Growth per year" subtitle="Value change over the year, deposits included. Return (%) below excludes deposits.">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={stats.map(y => ({ name: y.partial ? `${y.year}*` : `${y.year}`, Growth: Math.round(y.growth), Profit: y.profit === null ? null : Math.round(y.profit) }))}>
                <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" stroke="#94a3b8" fontSize={11} /><YAxis stroke="#94a3b8" fontSize={11} tickFormatter={v => `$${(v / 1000).toFixed(2)}k`} />
                <Tooltip content={<ChartTooltip />} /><Legend />
                <Bar dataKey="Growth" fill="#1f5c44" radius={[4, 4, 0, 0]} /><Bar dataKey="Profit" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </Card>
          <Card pad={false} title="Year by year" subtitle="* partial year: history starts mid-year or the year is in progress. Balances include deposits; net deposits default to what you recorded per account in the monthly entry; type over a year to correct it (✓ = exact, from daily holdings).">
            <CrossTable className="overflow-x-auto pb-4">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {['Year', 'Start', 'End', 'Growth $', 'Growth %', 'Net deposits', 'Market profit', 'Return', 'Days'].map((h, i) => <th key={h} className={`px-3 py-2 ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}
                </tr></thead>
                <tbody className="tabular">
                  {[...stats].reverse().map(y => (
                    <tr key={y.year} className="border-b border-slate-100">
                      <td className="px-3 py-2 font-semibold">{y.year}{y.partial ? '*' : ''}</td>
                      <td className="px-3 py-2 text-right">{money(y.start)}</td>
                      <td className="px-3 py-2 text-right font-medium">{money(y.end)}</td>
                      <td className={`px-3 py-2 text-right ${tone(y.growth)}`}>{money(y.growth)}</td>
                      <td className={`px-3 py-2 text-right ${tone(y.growthPct)}`}>{y.start ? pct(y.growthPct) : '–'}</td>
                      <td className="px-3 py-2 text-right">{money0(y.contributions)}{y.exact ? ' ✓' : ''}</td>
                      <td className={`px-3 py-2 text-right ${tone(y.profit ?? 0)}`}>{money0(y.profit)}</td>
                      <td className={`px-3 py-2 text-right font-semibold ${tone(y.returnPct ?? 0)}`}>{y.returnPct === null ? '–' : pct(y.returnPct)}</td>
                      <td className="px-3 py-2 text-right text-slate-500">{y.days}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CrossTable>
          </Card>
          <details className="group">
            <summary className="cursor-pointer select-none rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50">Adjust numbers <span className="text-slate-400">(opening balance &amp; top-ups) ▾</span></summary>
            <div className="mt-3">
          <Card pad={false} title="Adjust numbers" subtitle="Correct an account's opening balance or top-ups (money put in) for a year. Leave blank to use the computed value (shown faded). The totals above add these up.">
            <CrossTable className="overflow-x-auto pb-4">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {['Account', 'Year', 'Opening balance', 'Top-ups', 'Closing', 'Profit'].map((h, i) => <th key={h} className={`px-3 py-2 ${i > 1 ? 'text-right' : 'text-left'}`}>{h}</th>)}
                </tr></thead>
                <tbody className="tabular">
                  {scope.flatMap(a => [...(perAcct[a.id] ?? [])].reverse().map(y => {
                    const o = overrides[a.id]?.[y.year] ?? {};
                    const cell = (field: keyof Override, shown: number | null) => (
                      <input type="number" step="any" className={`${inputCls} tabular !min-h-0 !w-28 !py-1 text-right`} value={o[field] ?? ''} placeholder={shown === null ? 'enter' : shown.toFixed(2)}
                        onChange={e => setOverride(a.id, y.year, field, e.target.value === '' ? null : Number(e.target.value))} />
                    );
                    return (
                      <tr key={`${a.id}-${y.year}`} className="border-b border-slate-100">
                        <td className="px-3 py-1 font-medium">{a.label}</td>
                        <td className="px-3 py-1">{y.year}</td>
                        <td className="px-3 py-1 text-right">{cell('start', y.start)}</td>
                        <td className="px-3 py-1 text-right">{y.exact ? <span className="text-slate-600">{money0(y.contributions)} ✓</span> : cell('deposit', y.contributions)}</td>
                        <td className="px-3 py-1 text-right">{money(y.end)}</td>
                        <td className={`px-3 py-1 text-right ${tone(y.profit ?? 0)}`}>{money0(y.profit)}</td>
                      </tr>
                    );
                  }))}
                </tbody>
              </table>
            </CrossTable>
          </Card>
            </div>
          </details>
        </>
      )}
    </>
  );
}

export default function Portfolio() {
  const accounts = (useAccounts().data ?? []).filter(a => a.type !== 'CASH' && a.type !== 'HOME');
  const people = usePeople().data ?? [];
  const holdings = useHoldings().data ?? [];
  const qc = useQueryClient();
  const save = useSave<Holding[]>('PUT', '/api/holdings');
  const del = useDelete(id => `/api/holdings/${id}`);
  const [sel, setSel] = useState<number | null>(null);
  const [sort, setSort] = useState<Sort>({ k: 'value', dir: -1 });
  const [tab, setTab] = useState<'positions' | 'yearly' | 'edit'>('yearly');
  const [year, setYear] = useState<number | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const snaps = useHoldingHistory().data ?? [];
  const balances = useAccountHistory().data ?? [];
  const [overrides, setOverrides] = useState<Overrides>(loadOverrides);
  const [paste, setPaste] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const accId = sel ?? accounts.find(a => a.type === 'NONREG')?.id ?? accounts[0]?.id ?? 0;
  const acct = accounts.find(a => a.id === accId);
  const rows = useMemo(() => enrich(holdings.filter(h => h.account_id === accId && (h.shares > 0 || h.target_pct > 0))), [holdings, accId]);
  const sorted = useMemo(() => [...rows].sort((a, b) => {
    const x = a[sort.k], y = b[sort.k];
    return (typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)) * sort.dir;
  }), [rows, sort]);
  const depositRows = useDeposits().data ?? [];
  const allAccounts = useAccounts().data ?? [];
  const [sales, setSalesState] = useState<Sale[]>(loadSales);
  const setSales = (s: Sale[]) => { setSalesState(s); storeSales(s); };
  // corrections and sales live in the synced database: load them (and reload after a sync from another device)
  const kv = useQuery({ queryKey: ['synced-kv'], queryFn: fetchKv }).data;
  useEffect(() => { if (kv) { setOverrides(applyRemoteOverrides(kv)); setSalesState(applyRemoteSales(kv)); } }, [kv]);
  const [selling, setSelling] = useState<Row | null>(null);
  const saleAdj = useMemo(() => saleAdjustments(sales, id => accounts.some(a => a.id === id)), [sales, accounts]);
  // Per account: deposits recorded in the monthly entry (an account's first year also holds everything deposited before, so enter it by hand),
  // then the hand-corrected opening balance / top-ups on top.
  const scope = useMemo(() => accounts.map(a => ({ id: a.id, label: `${people.find(p => p.id === a.person_id)?.name ?? ''} ${a.name}`.trim() })), [accounts, people]);
  const perAcct = useMemo(() => {
    const out: Record<number, YearStat[]> = {};
    for (const a of scope) {
      const saved: Record<number, number> = {};
      for (const x of depositRows) if (x.account_id === a.id) saved[x.year] = (saved[x.year] ?? 0) + x.amount;
      const years = balances.filter(b => b.account_id === a.id).map(b => Number(b.date.slice(0, 4)));
      if (years.length) delete saved[Math.min(...years)];
      const ov = overrides[a.id] ?? {}, deposits = { ...saved }, starts: Record<number, number> = {};
      for (const [y, o] of Object.entries(ov)) { if (o.deposit !== undefined) deposits[Number(y)] = o.deposit; if (o.start !== undefined) starts[Number(y)] = o.start; }
      // sales that moved money out of / into this account: keep them from showing up as market loss / gain (only where net deposits are known)
      for (const [y, v] of Object.entries(saleAdj[a.id] ?? {})) if (deposits[Number(y)] !== undefined) deposits[Number(y)] += v;
      out[a.id] = yearlyStats(balances, snaps, new Set([a.id]), deposits, starts);
    }
    return out;
  }, [scope, depositRows, balances, snaps, overrides, saleAdj]);
  const yearly = useMemo(() => combineYears(scope.map(a => perAcct[a.id] ?? [])), [scope, perAcct]);
  const shownYear = year !== null && yearly.some(y => y.year === year) ? year : yearly[yearly.length - 1]?.year ?? 0;
  const pick = (id: number, t?: 'positions' | 'yearly' | 'edit') => {
    setSel(id); if (t) setTab(t);
    setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  // a year's total needs a top-up figure for every account: list the accounts still missing one
  const gaps = scope.map(a => ({ a, years: (perAcct[a.id] ?? []).filter(y => y.contributions === null).map(y => y.year) })).filter(g => g.years.length);
  const setOverride = (id: number, year: number, field: keyof Override, v: number | null) => setOverrides(all => {
    const cur = { ...(all[id]?.[year] ?? {}) };
    if (v === null) delete cur[field]; else cur[field] = v;
    const years = { ...(all[id] ?? {}), [year]: cur }, next = { ...all, [id]: years };
    storeOverrides(next); return next;
  });
  const [draft, setDraft] = useState<Record<number, Holding>>({});

  const value = sum(rows.map(r => r.value)), cost = sum(rows.map(r => r.cost));
  const day = sum(rows.map(r => r.dayChange));
  const lastDate = rows.map(r => r.price_date).filter(Boolean).sort().pop();
  const lastChange = holdings.filter(h => h.account_id === accId).map(h => h.price_changed_at).filter(Boolean).sort().pop();

  const refresh = async (silent = false) => {
    setBusy(true);
    try {
      const res = await (await apiFetch('/api/holdings/refresh', { method: 'POST' })).json();
      qc.invalidateQueries();
      if (res.noProxy) { if (!silent) toast('Price data isn’t available yet (it’s published with the site)', 'error'); }
      else if (!silent) {
        const info = await priceSourceInfo(), t = info.latestQuote ?? info.generatedAt;
        const src = info.source === 'proxy' ? 'live' : `snapshot built ${info.generatedAt ? new Date(info.generatedAt).toLocaleString() : '?'}${t && t !== info.generatedAt ? `, last quote ${new Date(t).toLocaleString()}` : ''}`;
        toast(res.failed?.length ? `Updated ${res.updated}; no quote for ${res.failed.join(', ')} (set the Yahoo symbol in Edit)` : `Updated ${res.updated} prices · ${src}`, res.failed?.length ? 'error' : 'success');
      }
    } catch { if (!silent) toast('Could not fetch prices (offline?)', 'error'); }
    setBusy(false);
  };
  const owner = (pid: number) => people.find(p => p.id === pid)?.name ?? '';

  if (!accounts.length) return <EmptyState title="No investment accounts" text="Add a TFSA / RRSP / FHSA / non-registered account in Settings first." />;

  const editable = holdings.filter(h => h.account_id === accId);
  const numField = (h: Holding, k: keyof Holding, w = '!py-1 w-20') => (
    <input type="number" step="any" className={`${inputCls} tabular ${w}`} value={h[k] as number}
      onChange={e => setDraft(d => ({ ...d, [h.id ?? -1]: { ...h, [k]: Number(e.target.value) } }))} />
  );
  const txtField = (h: Holding, k: keyof Holding, w = '!py-1 w-24') => (
    <input className={`${inputCls} ${w}`} value={h[k] as string}
      onChange={e => setDraft(d => ({ ...d, [h.id ?? -1]: { ...h, [k]: e.target.value } }))} />
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="ETF portfolio" subtitle="Yearly results first, then every account down to its positions."
        actions={<>
          <button className={btnGhost} onClick={() => setPaste('')}><ClipboardPaste size={16} />Paste table</button>
          <button className={btnCls} onClick={() => refresh()} disabled={busy}><RefreshCw size={16} className={busy ? 'animate-spin' : ''} />Refresh prices</button>
        </>} />

      {yearly.length > 0 ? (
        <>
          <YearlyHero stats={yearly} year={shownYear} setYear={setYear} />
          {gaps.length > 0 && (
            <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
              <p className="font-semibold">Some returns are blank: top-ups (money you put in) are missing</p>
              <p className="mt-1 text-amber-800">A year needs a top-up figure for <b>every</b> account to show profit and return. Tap an account to enter them under Adjust numbers. Months you close on Monthly entry fill this in, except an account's first year, which you enter by hand.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {gaps.map(g => <button key={g.a.id} type="button" onClick={() => pick(g.a.id, 'yearly')} className="rounded-full bg-white px-3 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100">{g.a.label} · {g.years.join(', ')}</button>)}
              </div>
            </div>
          )}
        </>
      ) : (
        <EmptyState title="No yearly history yet" text="Yearly results are built from the daily account balances saved each day the app is open." />
      )}

      <div>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="display text-2xl text-slate-900">By account</h2>
          <p className="text-xs text-slate-500">{shownYear ? `${shownYear} return · pick one to drill down` : 'pick one to drill down'}</p>
        </div>
        <AccountCards accounts={accounts.map(a => ({ id: a.id, type: a.type, owner: owner(a.person_id), name: a.name }))} perAcct={perAcct} year={shownYear} sel={accId} onSelect={id => pick(id)} />
      </div>

      {paste !== null && (
        <Card title="Paste from spreadsheet" subtitle={`Copy your table (with the "ETF/Stock" header row) and paste it. It replaces the holdings of ${acct?.type} · ${owner(acct?.person_id ?? 0)}.`}>
          <textarea className={`${inputCls} h-40 font-mono text-xs`} value={paste} onChange={e => setPaste(e.target.value)} placeholder="ETF/Stock	Info	Sector	..." />
          <div className="mt-3 flex gap-2">
            <button className={btnCls} disabled={!paste.trim()} onClick={() => {
              const parsed = parsePasted(paste, accId);
              if (!parsed.length) return toast('No rows found — include the header row starting with ETF/Stock', 'error');
              const old = holdings.filter(h => h.account_id === accId);
              Promise.all(old.map(h => apiFetch(`/api/holdings/${h.id}`, { method: 'DELETE' }))).then(() =>
                save.mutate(parsed, { onSuccess: () => { setPaste(null); refresh(); } }));
            }}>Import {paste.trim() ? parsePasted(paste, accId).length : 0} holdings</button>
            <button className={btnGhost} onClick={() => setPaste(null)}>Cancel</button>
          </div>
        </Card>
      )}

      <div ref={detailRef} className="scroll-mt-4 flex flex-wrap items-end justify-between gap-2 border-t border-slate-200 pt-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Account detail</p>
          <h2 className="display text-3xl text-slate-900">{acct?.type}{acct?.name && acct.name !== acct.type ? ` · ${acct.name}` : ''} <span className="text-slate-400">· {owner(acct?.person_id ?? 0)}</span></h2>
        </div>
      </div>

      {!rows.length && tab === 'positions' ? (
        <EmptyState title="No holdings yet" text="Paste your spreadsheet table or add positions manually in the Edit tab."
          action={<button className={btnCls} onClick={() => setTab('edit')}><Plus size={16} />Add holdings</button>} />
      ) : (
        <>
          {(() => {
            const yr = new Date().getFullYear(), ys = (perAcct[accId] ?? []).find(y => y.year === yr);
            const profit = ys?.profit ?? null;
            return (
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 [&>:first-child]:col-span-2 lg:[&>:first-child]:col-span-1">
                <Kpi label="Market value" icon={Wallet} value={money(value)} tone="blue" hint={lastDate ? `prices ${lastDate} · last change ${lastChange ? new Date(lastChange).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'not seen yet'}` : 'prices not refreshed'} />
                <Kpi label={`Profit ${yr}`} icon={TrendingUp} value={profit === null ? '–' : `${profit >= 0 ? '+' : ''}${money(profit)}`} tone={profit === null ? 'indigo' : profit >= 0 ? 'green' : 'rose'}
                  delta={ys?.returnPct ?? null} hint={profit === null ? 'top-ups missing' : 'this year only'} />
                <Kpi label="Today" icon={CalendarDays} value={`${day >= 0 ? '+' : ''}${money(day)}`} tone={day >= 0 ? 'green' : 'rose'} delta={value - day ? (day / (value - day)) * 100 : null} />
              </div>
            );
          })()}

          <Tabs tabs={[{ id: 'positions', label: 'Positions' }, { id: 'yearly', label: 'Yearly' }, { id: 'edit', label: 'Edit holdings' }]} value={tab} onChange={setTab} />

          {tab === 'yearly' ? (
            <YearlyView stats={perAcct[accId] ?? []} scope={scope.filter(a => a.id === accId)} perAcct={perAcct} overrides={overrides} setOverride={setOverride} />
          ) : tab === 'positions' ? (
            <>
              <Card title="Positions" subtitle="The bar shows each holding's share of the portfolio; the dark marker is your ideal %.">
                <Positions rows={sorted} sort={sort} setSort={setSort} totals={{ value, cost, day }} onSell={setSelling} />
              </Card>

              {selling && <SellDialog row={selling} accounts={allAccounts} people={people} holdings={holdings} onClose={() => setSelling(null)} onSold={s => setSales([s, ...sales])} />}

              {sales.length > 0 && (() => {
                const label = (id: number) => { const a = allAccounts.find(x => x.id === id); return a ? `${a.type}${a.name && a.name !== a.type ? ` · ${a.name}` : ''}` : 'account'; };
                const where = (d: Sale['dest']) => d.kind === 'same' ? 'stayed as cash' : d.kind === 'out' ? 'taken out' : `→ ${label(d.account_id)}`;
                const realized = sum(sales.map(x => x.gain));
                return (
                  <Card title="Sales" subtitle="Recorded here when you sell a position. Realized gain uses your average cost."
                    right={<span className={`tabular text-sm font-semibold ${tone(realized)}`}>{realized >= 0 ? '+' : ''}{money(realized)} realized</span>}>
                    <ul className="divide-y divide-slate-100">
                      {sales.map(x => (
                        <li key={x.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
                          <span className="min-w-0"><b className="text-slate-900">{x.ticker}</b> <span className="text-slate-500">{x.shares} sh @ {money(x.price)} · {x.date} · {label(x.account_id)} {where(x.dest)}</span></span>
                          <span className="flex items-center gap-3"><span className="tabular text-slate-700">{money(x.proceeds)}</span><span className={`tabular w-24 text-right font-semibold ${tone(x.gain)}`}>{x.gain >= 0 ? '+' : ''}{money(x.gain)}</span>
                            <button type="button" className="text-xs text-slate-400 underline hover:text-slate-600" title="Remove from this list only. Holdings are not changed." onClick={() => setSales(sales.filter(y => y.id !== x.id))}>remove</button></span>
                        </li>
                      ))}
                    </ul>
                  </Card>
                );
              })()}

              <div className="grid gap-4 sm:gap-6 md:grid-cols-2 xl:grid-cols-4">
                <Mix title="By location" data={exposure(rows, GEO)} />
                <Mix title="By asset class" data={exposure(rows, CLS)} />
                <Mix title="By sector" data={groupBy(rows, r => r.sector)} />
                <Mix title="By ETF" data={groupBy(rows, r => r.ticker)} />
              </div>

              <Card title="Current vs ideal weight" subtitle="Where new money should go: the most negative drift.">
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={sorted.map(r => ({ name: r.ticker, Current: +r.weight.toFixed(2), Ideal: r.target_pct }))}>
                    <CartesianGrid stroke={GRID} vertical={false} /><XAxis dataKey="name" stroke="#94a3b8" fontSize={11} /><YAxis stroke="#94a3b8" fontSize={11} unit="%" />
                    <Tooltip /><Legend />
                    <Bar dataKey="Current" fill="#1f5c44" radius={[4, 4, 0, 0]} /><Bar dataKey="Ideal" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>

              <Card title="Data sources" subtitle="Where every number on this page comes from.">
                <dl className="divide-y divide-slate-100 text-sm">
                  {SOURCES.map(x => (
                    <div key={x.field} className="grid gap-1 py-2.5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.2fr)] md:gap-4">
                      <dt className="font-medium text-slate-900">{x.field}</dt><dd className="text-slate-700">{x.from}</dd><dd className="text-slate-500">{x.how}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-xs text-slate-400">Quotes are informational and may be delayed; check your broker for official values. Mutual fund NAVs come from Yahoo via their Morningstar ID (set as the quote symbol).</p>
              </Card>
            </>
          ) : (
            <Card title="Edit holdings" subtitle="Yahoo symbol is only for price refresh (default: ticker + .TO, e.g. XAW.TO). Geography and asset-class splits should each add up to 100."
              right={<button className={btnGhost} onClick={() => save.mutate([blank(accId)])}><Plus size={16} />Add</button>}>
              <div className="space-y-4">
                {editable.length === 0 && <p className="text-sm text-slate-500">No holdings in this account yet. Press Add to create one.</p>}
                {editable.map(base => {
                  const h = draft[base.id!] ?? base, dirty = !!draft[base.id!];
                  const fld = (label: string, input: ReactNode, span = '') => <label className={`block min-w-0 space-y-1 ${span}`}><span className="block text-[11px] font-medium text-slate-500">{label}</span>{input}</label>;
                  const num = (label: string, k: keyof Holding) => fld(label, numField(h, k, '!py-2 w-full'));
                  const geo = h.usa + h.can + h.other_geo, cls = h.stocks + h.bonds + h.other_cls;
                  const sumPill = (v: number) => <span className={`tabular rounded-full px-2 py-0.5 text-[11px] font-semibold ${Math.abs(v - 100) < 0.5 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{+v.toFixed(2)}% / 100</span>;
                  const group = 'text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400';
                  return (
                    <div key={base.id} className={`cq overflow-hidden rounded-3xl border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition ${dirty ? 'border-amber-300 ring-4 ring-amber-100' : 'border-slate-200/70'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-3 sm:px-5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-indigo-50 text-xs font-bold text-indigo-700">{(h.ticker || '?').slice(0, 3)}</span>
                          <div className="min-w-0"><p className="truncate text-base font-semibold tracking-tight text-slate-900">{h.ticker || 'New holding'}</p><p className="truncate text-xs text-slate-500">{h.sector || 'No sector'}</p></div>
                          {dirty && <Badge tone="amber">Unsaved</Badge>}
                        </div>
                        <div className="flex items-center gap-2">
                          <button className={btnGhost} aria-label={`Delete ${h.ticker}`} onClick={() => confirm(`Delete ${h.ticker}?`) && del.mutate(base.id!)}><Trash2 size={15} /></button>
                          <button className={btnCls} disabled={!dirty} onClick={() => save.mutate([h], { onSuccess: () => setDraft(d => { const { [base.id!]: _, ...r } = d; return r; }) })}>Save</button>
                        </div>
                      </div>
                      <div className="space-y-5 p-4 sm:p-5">
                        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                          {fld('Ticker', txtField(h, 'ticker', '!py-2 w-full'))}
                          {fld('Yahoo symbol', txtField(h, 'quote_symbol', '!py-2 w-full'))}
                          {fld('Sector', txtField(h, 'sector', '!py-2 w-full'), 'col-span-2 md:col-span-1')}
                        </div>
                        <div>
                          <p className={`${group} mb-2`}>Position</p>
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                            {num('Shares', 'shares')}{num('Avg price', 'avg_price')}{num('Price', 'price')}
                            {num('Ideal %', 'target_pct')}{num('MER %', 'expense_ratio')}{num('Yield %', 'yield_pct')}
                          </div>
                        </div>
                        <div className="grid gap-5 md:grid-cols-2">
                          <div>
                            <div className="mb-2 flex items-center justify-between gap-2"><p className={group}>Geography</p>{sumPill(geo)}</div>
                            <div className="grid grid-cols-3 gap-3">{num('USA', 'usa')}{num('Canada', 'can')}{num('Other', 'other_geo')}</div>
                          </div>
                          <div>
                            <div className="mb-2 flex items-center justify-between gap-2"><p className={group}>Asset class</p>{sumPill(cls)}</div>
                            <div className="grid grid-cols-3 gap-3">{num('Stocks', 'stocks')}{num('Bonds', 'bonds')}{num('Other', 'other_cls')}</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
