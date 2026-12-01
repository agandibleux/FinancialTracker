import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { useHoldings, useSave } from '../api';
import { MONTHS, money } from '../lib/calc';
import { enrich, type Row } from '../lib/portfolio';
import { CASH_TICKER, GEO_KEYS, GEO_LABEL, isCash, newAvgPrice, suggestBuys, suggestBuysGeo, type Geo, type Suggestion } from '../lib/rebalance';
import { Card, MoneyInput, btnCls } from './ui';
import type { AccountBalance as Account, Holding } from '../lib/types';

const appliedKey = (y: number, m: number, a: number) => `invest-applied-${y}-${m}-${a}`;
const isApplied = (y: number, m: number, a: number) => { try { return localStorage.getItem(appliedKey(y, m, a)) === '1'; } catch { return false; } };

/** a holding's current weight in its account, ignoring cash */
const pctNow = (h: Holding, all: Holding[]) => {
  const v = (x: Holding) => (isCash(x) ? 0 : x.shares * x.price), t = all.reduce((s, x) => s + v(x), 0);
  return t ? `${((v(h) / t) * 100).toFixed(1)}%` : '0%';
};
const pct = (n: number) => `${n.toFixed(1)}%`;

export interface BuyItem { account: Account; label: string; amount: number; /** registered room left this year for this account's owner, if it applies */ roomLeft?: number }

function AccountBuys({ item, holdings, rows, sug, year, month }: { item: BuyItem; holdings: Holding[]; rows: Row[]; sug: Suggestion; year: number; month: number }) {
  const { account, label, amount, roomLeft } = item;
  const save = useSave<Holding[]>('PUT', '/api/holdings', 'Holdings updated');
  const mine = holdings.filter(h => h.account_id === account.id);
  const cashRow = mine.find(isCash);
  const existingCash = cashRow ? cashRow.shares : 0;

  const [applied, setApplied] = useState(() => isApplied(year, month, account.id));
  // user overrides, reset whenever the suggestion itself changes
  const sig = `${year}-${month}-${amount}-${existingCash}-${sug.lines.map(l => `${l.ticker}:${l.shares}`).join(',')}`;
  const [ov, setOv] = useState<{ sig: string; shares: Record<string, number>; avg: Record<string, number>; cash?: number }>({ sig, shares: {}, avg: {} });
  const o = ov.sig === sig ? ov : { sig, shares: {}, avg: {} as Record<string, number>, cash: undefined };
  const upd = (p: Partial<typeof ov>) => setOv({ ...o, ...p });

  const rowOf = (t: string) => rows.find(r => r.ticker === t)!;
  const lines = sug.lines.map(l => {
    const bought = o.shares[l.ticker] ?? l.shares;
    const r = rowOf(l.ticker);
    const avg = o.avg[l.ticker] ?? newAvgPrice(r.shares, r.avg_price, bought, l.price);
    return { ...l, bought, avg };
  });
  const cost = lines.reduce((s, l) => s + l.bought * l.price, 0);
  const calcCash = Math.max(0, Math.round((amount + existingCash - cost) * 100) / 100);
  const cash = o.cash ?? calcCash;

  const headline = lines.length
    ? `Put ${lines.map(l => `${money(l.bought * l.price, 0)} into ${l.ticker}`).join(' and ')}`
    : amount + existingCash > 0 ? 'Nothing to buy: no holding has an Ideal % and a price.' : 'Enter an amount going into this account.';

  const apply = () => {
    const out: Holding[] = lines.map(l => {
      const h = mine.find(x => x.ticker === l.ticker)!;
      return { ...h, shares: h.shares + l.bought, avg_price: l.avg };
    });
    if (cashRow) out.push({ ...cashRow, shares: cash, price: 1, avg_price: 1, target_pct: 0 });
    else if (cash > 0) out.push({ account_id: account.id, ticker: CASH_TICKER, quote_symbol: '', info: 'Cash left over after buying', sector: '', expense_ratio: 0, yield_pct: 0, shares: cash, avg_price: 1, price: 1, prev_close: 0, price_date: '', target_pct: 0, usa: 0, can: 0, other_geo: 0, stocks: 0, bonds: 0, other_cls: 100 });
    save.mutate(out, { onSuccess: () => { try { localStorage.setItem(appliedKey(year, month, account.id), '1'); } catch { /* ignore */ } setApplied(true); } });
  };
  const undoMark = () => { try { localStorage.removeItem(appliedKey(year, month, account.id)); } catch { /* ignore */ } setApplied(false); };

  // ---- Ideal % editor (all holdings of the account, not just the ones being bought) ----
  const saveIdeal = useSave<Holding[]>('PUT', '/api/holdings', 'Ideal % saved');
  const [ideal, setIdeal] = useState<Record<string, number>>({});
  const held = mine.filter(h => !isCash(h) && (h.shares > 0 || h.target_pct > 0));
  const idealOf = (h: Holding) => ideal[h.ticker] ?? h.target_pct;
  const idealSum = held.reduce((t, h) => t + idealOf(h), 0);
  const idealDirty = held.some(h => idealOf(h) !== h.target_pct);
  const idealOk = Math.abs(idealSum - 100) < 0.05;
  /** scale all values proportionally to 100%, to one decimal; the biggest absorbs the rounding */
  const balance = () => {
    if (idealSum <= 0) return;
    const next = Object.fromEntries(held.map(h => [h.ticker, Math.round((idealOf(h) / idealSum) * 1000) / 10]));
    const diff = Math.round((100 - Object.values(next).reduce((a, b) => a + b, 0)) * 10) / 10;
    const big = held.reduce((a, h) => (next[h.ticker] > next[a.ticker] ? h : a), held[0]);
    next[big.ticker] = Math.round((next[big.ticker] + diff) * 10) / 10;
    setIdeal(next);
  };

  const priceDate = mine.map(h => h.price_date).filter(Boolean).sort().pop();
  const total = amount + existingCash;
  const COLS = 'md:grid-cols-[minmax(0,1.3fr)_6.5rem_6rem_8rem_minmax(0,1.5fr)]';
  const lbl = 'text-[11px] font-semibold uppercase tracking-wider text-slate-400';

  return (
    <section className="rounded-3xl border border-slate-200/70 bg-white/95 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)]">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-slate-100 px-5 py-4">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-slate-900">{label}</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {roomLeft !== undefined ? <>Room left in {year}: <b className="tabular text-slate-700">{money(roomLeft, 0)}</b> → <b className="tabular text-slate-700">{money(Math.max(0, roomLeft - amount), 0)}</b> after this</> : 'No contribution limit'}
            {existingCash > 0 && <> · includes {money(existingCash)} cash already in the account</>}
          </p>
        </div>
        <p className="tabular text-2xl font-bold tracking-tight text-emerald-700">{money(amount, 0)}</p>
      </header>

      {held.length > 0 && (
        <div className="border-b border-slate-100 bg-slate-50/60 px-5 py-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-800">Ideal % for this account</p>
            <p className={`tabular rounded-full px-2.5 py-0.5 text-xs font-semibold ${idealOk ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>Total {idealSum.toFixed(1)}%{idealOk ? ' ✓' : ' · must be 100% to save'}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {held.map(h => (
              <label key={h.ticker} className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200/70 focus-within:ring-2 focus-within:ring-indigo-300">
                <span className="min-w-0"><span className="block font-semibold text-slate-900">{h.ticker}</span><span className="tabular block text-xs text-slate-400">now {pctNow(h, mine)}</span></span>
                <span className="flex items-center gap-1">
                  <input type="number" min={0} max={100} step={0.5} className="tabular w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-right text-sm font-medium" value={idealOf(h)} aria-label={`Ideal % for ${h.ticker}`}
                    onChange={e => setIdeal({ ...ideal, [h.ticker]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
                  <span className="text-sm text-slate-400">%</span>
                </span>
              </label>
            ))}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            {!idealOk && idealSum > 0 && <button type="button" className="rounded-xl bg-white px-3 py-2 text-sm font-medium text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50" onClick={balance}>Scale to 100%</button>}
            {idealDirty && <button type="button" className="rounded-xl px-3 py-2 text-sm text-slate-500 hover:bg-white" onClick={() => setIdeal({})}>Reset</button>}
            <button type="button" className={btnCls} disabled={!idealDirty || !idealOk || saveIdeal.isPending} title={idealOk ? undefined : 'Ideal % must add up to 100% before saving'}
              onClick={() => saveIdeal.mutate(held.filter(h => idealOf(h) !== h.target_pct).map(h => ({ ...h, target_pct: idealOf(h) })), { onSuccess: () => setIdeal({}) })}>{saveIdeal.isPending ? 'Saving…' : 'Save ideal %'}</button>
          </div>
        </div>
      )}

      <div className="space-y-3 px-5 py-4">
        {total > 0 && <p className="text-sm text-slate-700">{headline}</p>}
        {sug.warning && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{sug.warning}</p>}

        {lines.length > 0 && (
          <div>
            <div className={`mb-1 hidden gap-x-4 px-3 md:grid ${COLS}`}>
              <span className={lbl}>ETF</span><span className={`${lbl} text-right`}>Buy</span><span className={`${lbl} text-right`}>Shares</span><span className={`${lbl} text-right`}>New avg price</span><span className={lbl}>Weight (bar: before, after; line: ideal)</span>
            </div>
            <ul className="space-y-2">
              {lines.map(l => (
                <li key={l.ticker} className={`grid grid-cols-2 items-center gap-x-4 gap-y-2 rounded-2xl bg-slate-50/80 px-3 py-3 ring-1 ring-slate-200/60 ${COLS}`}>
                  <div className="min-w-0"><p className="font-semibold text-slate-900">{l.ticker}</p><p className="tabular text-xs text-slate-400">{money(l.price)} / share</p></div>
                  <p className="tabular text-right text-base font-bold text-slate-900 md:text-lg">{money(l.bought * l.price)}</p>
                  {applied ? <p className="tabular text-right text-sm text-slate-600">{l.bought} sh</p> : (
                    <label className="block"><span className={`${lbl} md:hidden`}>Shares</span>
                      <input type="number" min={0} step={1} className="tabular w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-right text-sm font-medium text-slate-900" value={l.bought} aria-label={`Shares bought of ${l.ticker}`}
                        onChange={e => { const { [l.ticker]: _, ...avg } = o.avg; upd({ shares: { ...o.shares, [l.ticker]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }, avg }); }} /></label>
                  )}
                  {applied ? <p className="tabular text-right text-sm text-slate-600">{money(l.avg)}</p> : (
                    <div className="min-w-0"><span className={`${lbl} md:hidden`}>New avg price</span><MoneyInput value={l.avg} onChange={v => upd({ avg: { ...o.avg, [l.ticker]: v } })} /></div>
                  )}
                  <div className="col-span-2 md:col-span-1">
                    <div className="relative h-2 rounded-full bg-slate-200/80">
                      <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-200" style={{ width: `${Math.min(100, l.after)}%` }} />
                      <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-500" style={{ width: `${Math.min(100, l.before)}%` }} />
                      <div className="absolute -inset-y-1 w-0.5 rounded bg-slate-700" style={{ left: `${Math.min(100, l.target)}%` }} title={`Ideal ${pct(l.target)}`} />
                    </div>
                    <p className="tabular mt-1.5 text-xs text-slate-500">{pct(l.before)} → <b className="text-slate-800">{pct(l.after)}</b> · ideal {pct(l.target)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5">
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <span>Cash left over</span>
          {applied ? <b className="tabular">{money(cash)}</b> : <div className="w-32"><MoneyInput value={cash} onChange={v => upd({ cash: v })} /></div>}
          <span className="hidden text-xs text-slate-400 sm:inline">Prices as of {priceDate ?? 'n/a'} · whole shares only</span>
        </div>
        {applied ? (
          <span className="flex items-center gap-3 text-sm">
            <span className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-700"><Check size={15} />Added to holdings</span>
            <Link to="/portfolio" className="font-medium text-indigo-600 underline">Portfolio</Link>
            <button type="button" className="text-xs text-slate-400 underline hover:text-slate-600" onClick={undoMark}>undo mark</button>
          </span>
        ) : (
          <button className={btnCls} onClick={apply} disabled={save.isPending || (!lines.length && cash === existingCash)}>{save.isPending ? 'Saving…' : 'Add to holdings'}</button>
        )}
      </footer>
    </section>
  );
}

const GEO_LS = 'geo-target';
type GeoPref = { on: boolean; usa: number; can: number };
const loadGeo = (): GeoPref => { try { return { on: false, usa: 45, can: 30, ...JSON.parse(localStorage.getItem(GEO_LS) ?? '{}') }; } catch { return { on: false, usa: 45, can: 30 }; } };

/** Geography target for the whole portfolio: you set USA and Canada, Other is the remainder. */
function GeoPanel({ pref, setPref, before, after }: { pref: GeoPref; setPref: (p: GeoPref) => void; before: Geo; after: Geo | null }) {
  const other = Math.max(0, Math.round((100 - pref.usa - pref.can) * 10) / 10);
  const over = pref.usa + pref.can > 100.05;
  const target: Geo = { usa: pref.usa, can: pref.can, other_geo: other };
  const inp = (k: 'usa' | 'can') => (
    <input type="number" min={0} max={100} step={1} className="tabular w-20 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-right text-sm font-medium" value={pref[k]} aria-label={`${GEO_LABEL[k]} target %`}
      onChange={e => setPref({ ...pref, [k]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
  );
  return (
    <div className="mb-4 rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/60">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-sm font-semibold text-slate-800">Geography target · whole portfolio</p><p className="text-xs text-slate-500">When on, buys in every account are chosen to close the gap; each ETF's Ideal % decides when geography is already close.</p></div>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={pref.on} disabled={over} onChange={e => setPref({ ...pref, on: e.target.checked })} />Use in buy plan</label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {GEO_KEYS.map(k => (
          <div key={k} className="rounded-xl bg-white p-3 ring-1 ring-slate-200/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">{GEO_LABEL[k]}</span>
              {k === 'other_geo' ? <span className="tabular w-20 px-2 py-1.5 text-right text-sm font-medium text-slate-500">{other}%</span> : <span className="flex items-center gap-1">{inp(k)}<span className="text-sm text-slate-400">%</span></span>}
            </div>
            <div className="relative mt-2.5 h-2 rounded-full bg-slate-200/80">
              <div className="absolute inset-y-0 left-0 rounded-full bg-sky-200" style={{ width: `${Math.min(100, after ? after[k] : before[k])}%` }} />
              <div className="absolute inset-y-0 left-0 rounded-full bg-sky-500" style={{ width: `${Math.min(100, before[k])}%` }} />
              <div className="absolute -inset-y-1 w-0.5 rounded bg-slate-700" style={{ left: `${Math.min(100, target[k])}%` }} />
            </div>
            <p className="tabular mt-1.5 text-xs text-slate-500">now {before[k].toFixed(1)}%{after && <> → <b className="text-slate-800">{after[k].toFixed(1)}%</b></>} · target {target[k]}%</p>
          </div>
        ))}
      </div>
      {over && <p className="mt-2 text-xs text-amber-700">USA + Canada can't exceed 100%.</p>}
      <div className="mt-2 flex justify-end"><button type="button" className="text-xs text-indigo-600 underline" onClick={() => setPref({ ...pref, usa: Math.round(before.usa), can: Math.round(before.can) })}>use my current mix</button></div>
    </div>
  );
}

/** ETF-level buy plan for the accounts that receive money this month. */
export default function InvestSuggestions({ year, month, items, allAccounts }: { year: number; month: number; items: BuyItem[]; allAccounts: Account[] }) {
  const holdings = useHoldings().data ?? [];
  const [pref, setPrefState] = useState<GeoPref>(loadGeo);
  const setPref = (p: GeoPref) => { setPrefState(p); try { localStorage.setItem(GEO_LS, JSON.stringify(p)); } catch { /* ignore */ } };
  const shown = items.filter(i => i.amount > 0);

  const plan = useMemo(() => {
    const budgetOf = (id: number) => { const i = shown.find(x => x.account.id === id); return i ? i.amount + (holdings.find(h => h.account_id === id && isCash(h))?.shares ?? 0) : 0; };
    const accts = allAccounts.map(a => ({ id: a.id, rows: enrich(holdings.filter(h => h.account_id === a.id && (h.shares > 0 || h.target_pct > 0))) }));
    const geoOther = Math.max(0, 100 - pref.usa - pref.can);
    const target: Geo = { usa: pref.usa, can: pref.can, other_geo: geoOther };
    const geo = suggestBuysGeo(accts.map(a => ({ ...a, budget: budgetOf(a.id) })), target);
    const useGeo = pref.on && pref.usa + pref.can <= 100.05;
    const byAccount = new Map<number, { rows: Row[]; sug: Suggestion }>();
    for (const a of accts) byAccount.set(a.id, { rows: a.rows, sug: useGeo ? geo.byAccount.get(a.id)! : suggestBuys(a.rows, budgetOf(a.id)) });
    return { byAccount, before: geo.before, after: useGeo ? geo.after : null };
  }, [holdings, allAccounts, shown.map(i => `${i.account.id}:${i.amount}`).join(','), pref.on, pref.usa, pref.can]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card title="What to buy" subtitle={`${MONTHS[month - 1]} ${year}: whole-share buys that move each account toward its Ideal %. Nothing is sold.`}
      right={<span className="text-xs text-slate-400">Change each account's Ideal % right here</span>}>
      <GeoPanel pref={pref} setPref={setPref} before={plan.before} after={plan.after} />
      {shown.length === 0
        ? <p className="text-sm text-slate-500">Nothing goes into an investing account yet. Raise the amount above, or check your ratios and contribution room.</p>
        : <div className="space-y-4">{shown.map(i => { const x = plan.byAccount.get(i.account.id)!; return <AccountBuys key={`${year}-${month}-${i.account.id}`} item={i} holdings={holdings} rows={x.rows} sug={x.sug} year={year} month={month} />; })}</div>}
    </Card>
  );
}
