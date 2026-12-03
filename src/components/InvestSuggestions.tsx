import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { useHoldings, useSave } from '../api';
import { MONTHS, money } from '../lib/calc';
import { enrich, type Row } from '../lib/portfolio';
import { CASH_TICKER, CLS_KEYS, CLS_LABEL, GEO_KEYS, GEO_LABEL, isCash, mixOf, mixValue, newAvgPrice, suggestBuys, suggestBuysMix, type Mix, type MixDim, type Suggestion } from '../lib/rebalance';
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

function AccountBuys({ item, holdings, rows, sug, year, month, locked }: { item: BuyItem; holdings: Holding[]; rows: Row[]; sug: Suggestion; year: number; month: number; locked: boolean }) {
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
  const offPlan = mine.filter(h => !isCash(h) && h.shares > 0 && h.target_pct === 0);
  const accountValue = mine.reduce((t, h) => t + h.shares * h.price, 0);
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

      {offPlan.length > 0 && (
        <p className="border-b border-slate-100 bg-sky-50/60 px-5 py-2.5 text-xs text-sky-900">
          <b>Also held outside your plan:</b> {offPlan.map(h => `${h.ticker} (${accountValue ? Math.round((h.shares * h.price / accountValue) * 100) : 0}% of this account)`).join(', ')}.
          They count toward your asset class and geography, so they're not topped up, and they don't make your planned ETFs look under-weight.
        </p>
      )}

      <div className="space-y-3 px-5 py-4">
        {total > 0 && <p className="text-sm text-slate-700">{headline}</p>}
        {sug.warning && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{sug.warning}</p>}

        {lines.length > 0 && (
          <div>
            <div className={`mb-1 hidden gap-x-4 px-3 md:grid ${COLS}`}>
              <span className={lbl}>ETF</span><span className={`${lbl} text-right`}>Buy</span><span className={`${lbl} text-right`}>Shares</span><span className={`${lbl} text-right`}>New avg price</span><span className={lbl}>Share of this account (everything you hold) · now → after · ideal</span>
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
                    <p className="tabular mt-1.5 text-xs text-slate-500" title="Share of everything held in this account (cash excluded), before and after this purchase">{pct(l.before)} → <b className="text-slate-800">{pct(l.after)}</b> · ideal {pct(l.target)}{l.after > l.target + 3 && <span className="ml-1.5 font-semibold text-amber-600">over its ideal: bought to close your asset-class / geography gap</span>}</p>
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
          locked ? (
          <span className="flex flex-wrap items-center justify-end gap-2 text-xs text-slate-500">
            <button className={`${btnCls} cursor-not-allowed opacity-40`} disabled title="Close this month on the Monthly entry first">Add to holdings</button>
            <span>Locked until {MONTHS[month - 1]} is closed. <Link to={`/month?y=${year}&m=${month}`} className="font-medium text-indigo-600 underline">Record what you invested</Link></span>
          </span>
        ) : <button className={btnCls} onClick={apply} disabled={save.isPending || (!lines.length && cash === existingCash)}>{save.isPending ? 'Saving…' : 'Add to holdings'}</button>
        )}
      </footer>
    </section>
  );
}

const MIX_LS = 'mix-targets';
type Pref = { on: boolean; a: number; b: number };
type Prefs = { cls: Pref; geo: Pref };
const DEFAULTS: Prefs = { cls: { on: false, a: 80, b: 20 }, geo: { on: false, a: 45, b: 30 } };
const loadPrefs = (): Prefs => {
  try {
    const raw = JSON.parse(localStorage.getItem(MIX_LS) ?? 'null');
    if (raw) return { cls: { ...DEFAULTS.cls, ...raw.cls }, geo: { ...DEFAULTS.geo, ...raw.geo } };
    const old = JSON.parse(localStorage.getItem('geo-target') ?? 'null'); // earlier geography-only setting
    if (old) return { ...DEFAULTS, geo: { on: !!old.on, a: old.usa ?? 45, b: old.can ?? 30 } };
  } catch { /* ignore */ }
  return DEFAULTS;
};

/** A target mix for the whole portfolio: you set the first two, the third is the remainder. */
function MixPanel({ step, title, hint, keys, labels, pref, setPref, before, after, rows, missing }: {
  step: number; title: string; hint: string; keys: readonly string[]; labels: Record<string, string>;
  pref: Pref; setPref: (p: Pref) => void; before: Mix; after: Mix | null; rows: { name: string; value: number; split: number }[]; missing: { name: string; value: number }[];
}) {
  const rest = Math.max(0, Math.round((100 - pref.a - pref.b) * 10) / 10);
  const over = pref.a + pref.b > 100.05;
  const target: Mix = { [keys[0]]: pref.a, [keys[1]]: pref.b, [keys[2]]: rest };
  const inp = (f: 'a' | 'b', k: string) => (
    <input type="number" min={0} max={100} step={1} className="tabular w-20 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-right text-sm font-medium" value={pref[f]} aria-label={`${labels[k]} target %`}
      onChange={e => setPref({ ...pref, [f]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
  );
  return (
    <div className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/60">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-indigo-600 text-xs font-bold text-white">{step}</span>
          <div><p className="text-sm font-semibold text-slate-800">{title}</p><p className="text-xs text-slate-500">{hint}</p></div>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={pref.on} disabled={over} onChange={e => setPref({ ...pref, on: e.target.checked })} />Use in buy plan</label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {keys.map((k, idx) => (
          <div key={k} className="rounded-xl bg-white p-3 ring-1 ring-slate-200/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">{labels[k]}</span>
              {idx === 2 ? <span className="tabular w-20 px-2 py-1.5 text-right text-sm font-medium text-slate-500">{rest}%</span> : <span className="flex items-center gap-1">{inp(idx === 0 ? 'a' : 'b', k)}<span className="text-sm text-slate-400">%</span></span>}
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
      <details className="mt-3 text-xs text-slate-600">
        <summary className="cursor-pointer select-none font-medium text-slate-500">What this counts: {rows.length} holdings, {money(rows.reduce((t, r) => t + r.value, 0), 0)}, every account, ideal or not</summary>
        <ul className="tabular mt-2 space-y-1">
          {rows.map((r, i) => <li key={i} className="flex justify-between gap-3"><span className="truncate">{r.name}</span><span className="shrink-0">{money(r.value, 0)} · {r.split === 0 ? <b className="text-amber-700">split not set</b> : `${r.split.toFixed(0)}% ${labels[keys[0]]}`}</span></li>)}
        </ul>
        {missing.length > 0 && <p className="mt-2 text-amber-700">Not counted (no holdings entered): {missing.map(m => `${m.name} ${money(m.value, 0)}`).join(', ')}. Add its holdings on the ETF page so it is included.</p>}
      </details>
      {over && <p className="mt-2 text-xs text-amber-700">The first two can't add up to more than 100%.</p>}
      <div className="mt-2 flex justify-end"><button type="button" className="text-xs text-indigo-600 underline" onClick={() => setPref({ ...pref, a: Math.round(before[keys[0]]), b: Math.round(before[keys[1]]) })}>use my current mix</button></div>
    </div>
  );
}

export default function InvestSuggestions({ year, month, items, allAccounts, locked = false }: { year: number; month: number; items: BuyItem[]; allAccounts: Account[]; locked?: boolean }) {
  const holdings = useHoldings().data ?? [];
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const setPrefs = (p: Prefs) => { setPrefsState(p); try { localStorage.setItem(MIX_LS, JSON.stringify(p)); } catch { /* ignore */ } };
  const shown = items.filter(i => i.amount > 0);

  const plan = useMemo(() => {
    const budgetOf = (id: number) => { const i = shown.find(x => x.account.id === id); return i ? i.amount + (holdings.find(h => h.account_id === id && isCash(h))?.shares ?? 0) : 0; };
    const accts = allAccounts.map(a => ({ id: a.id, rows: enrich(holdings.filter(h => h.account_id === a.id && (h.shares > 0 || h.target_pct > 0))) }));
    const valid = (p: Pref) => p.on && p.a + p.b <= 100.05;
    const mk = (keys: readonly string[], p: Pref): Mix => ({ [keys[0]]: p.a, [keys[1]]: p.b, [keys[2]]: Math.max(0, 100 - p.a - p.b) });
    // priority: asset class first (weight 1), then geography (0.2); each ETF's Ideal % only breaks ties
    const dims: MixDim[] = [];
    if (valid(prefs.cls)) dims.push({ keys: CLS_KEYS, target: mk(CLS_KEYS, prefs.cls), weight: 1 });
    if (valid(prefs.geo)) dims.push({ keys: GEO_KEYS, target: mk(GEO_KEYS, prefs.geo), weight: 0.2 });
    const full = accts.map(a => ({ ...a, budget: budgetOf(a.id) }));
    const res = dims.length ? suggestBuysMix(full, dims, 0.05) : null;
    const allRows = accts.flatMap(a => a.rows);
    const byAccount = new Map<number, { rows: Row[]; sug: Suggestion }>();
    for (const a of accts) byAccount.set(a.id, { rows: a.rows, sug: res ? res.byAccount.get(a.id)! : suggestBuys(a.rows, budgetOf(a.id)) });
    const pick = (keys: readonly string[], p: Pref) => ({ before: mixOf(allRows, keys), after: res && valid(p) ? res.after[dims.findIndex(d => d.keys === keys)] : null });
    const detail = (keys: readonly string[]) => allRows.filter(r => !isCash(r) && mixValue(r) > 0).sort((x, y) => mixValue(y) - mixValue(x))
      .map(r => ({ name: r.ticker, value: mixValue(r), split: (r as any)[keys[0]] as number ?? 0, all: keys.reduce((t, k) => t + (((r as any)[k] as number) ?? 0), 0) }))
      .map(r => ({ name: r.name, value: r.value, split: r.all === 0 ? 0 : r.split }));
    // invested accounts with a balance but no holdings entered: invisible to the mix
    const missing = allAccounts.filter(a => a.balance > 1 && !holdings.some(h => h.account_id === a.id && !isCash(h) && h.shares > 0)).map(a => ({ name: `${a.type}${a.name && a.name !== a.type ? ` ${a.name}` : ''}`, value: a.balance }));
    return { byAccount, cls: pick(CLS_KEYS, prefs.cls), geo: pick(GEO_KEYS, prefs.geo), clsRows: detail(CLS_KEYS), geoRows: detail(GEO_KEYS), missing };
  }, [holdings, allAccounts, shown.map(i => `${i.account.id}:${i.amount}`).join(','), JSON.stringify(prefs)]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card title="What to buy" subtitle={`${MONTHS[month - 1]} ${year}: whole-share buys that move each account toward its Ideal %. Nothing is sold.`}
      right={<span className="text-xs text-slate-400">Change each account's Ideal % right here</span>}>
      <div className="mb-4 space-y-3">
        <p className="text-xs text-slate-500">Targets for your <b>whole portfolio</b>, in priority order: asset class first, then geography. Each ETF's Ideal % decides whatever is left.</p>
        <MixPanel step={1} title="Asset class target" hint="Stocks vs bonds vs other, across all accounts." keys={CLS_KEYS} labels={CLS_LABEL} pref={prefs.cls} setPref={p => setPrefs({ ...prefs, cls: p })} before={plan.cls.before} after={plan.cls.after} rows={plan.clsRows} missing={plan.missing} />
        <MixPanel step={2} title="Geography target" hint="USA vs Canada vs other, across all accounts." keys={GEO_KEYS} labels={GEO_LABEL} pref={prefs.geo} setPref={p => setPrefs({ ...prefs, geo: p })} before={plan.geo.before} after={plan.geo.after} rows={plan.geoRows} missing={plan.missing} />
      </div>
      {shown.length === 0
        ? <p className="text-sm text-slate-500">Nothing goes into an investing account yet. Raise the amount above, or check your ratios and contribution room.</p>
        : <div className="space-y-4">{shown.map(i => { const x = plan.byAccount.get(i.account.id)!; return <AccountBuys key={`${year}-${month}-${i.account.id}`} item={i} holdings={holdings} rows={x.rows} sug={x.sug} year={year} month={month} locked={locked} />; })}</div>}
    </Card>
  );
}
