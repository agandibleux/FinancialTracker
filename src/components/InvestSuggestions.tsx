import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { useHoldings, useSave } from '../api';
import { MONTHS, money } from '../lib/calc';
import { enrich } from '../lib/portfolio';
import { CASH_TICKER, isCash, newAvgPrice, suggestBuys } from '../lib/rebalance';
import { Card, MoneyInput, btnCls } from './ui';
import type { AccountBalance as Account, Holding } from '../lib/types';

const appliedKey = (y: number, m: number, a: number) => `invest-applied-${y}-${m}-${a}`;
const isApplied = (y: number, m: number, a: number) => { try { return localStorage.getItem(appliedKey(y, m, a)) === '1'; } catch { return false; } };

const pct = (n: number) => `${n.toFixed(1)}%`;

function AccountBuys({ account, label, amount, estimated, holdings, year, month }: {
  account: Account; label: string; amount: number; estimated: boolean; holdings: Holding[]; year: number; month: number;
}) {
  const save = useSave<Holding[]>('PUT', '/api/holdings', 'Holdings updated');
  const mine = holdings.filter(h => h.account_id === account.id);
  const cashRow = mine.find(isCash);
  const existingCash = cashRow ? cashRow.shares : 0;
  const rows = useMemo(() => enrich(mine.filter(h => h.shares > 0 || h.target_pct > 0)), [holdings, account.id]);
  const sug = useMemo(() => suggestBuys(rows, amount + existingCash), [rows, amount, existingCash]);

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

  const priceDate = mine.map(h => h.price_date).filter(Boolean).sort().pop();

  const total = amount + existingCash;
  return (
    <div className="overflow-hidden min-w-0 rounded-2xl bg-white ring-1 ring-slate-200/80 shadow-[0_6px_20px_-14px_rgba(15,23,42,.35)]">
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-emerald-50 to-transparent px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{label}</p>
          <p className="text-xs text-slate-500">{estimated ? 'Estimated from predicted savings' : 'Investing this month'}</p>
        </div>
        <div className="text-right">
          <p className="tabular text-lg font-bold leading-none text-emerald-700">{money(amount, 0)}</p>
          {existingCash > 0 && <p className="tabular mt-1 text-[11px] text-slate-500">+ {money(existingCash)} cash</p>}
        </div>
      </header>

      <div className="space-y-3 p-4">
        {total > 0 && <p className="text-sm leading-snug text-slate-700">{headline}</p>}
        {sug.warning && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{sug.warning}</p>}

        {lines.map(l => (
          <div key={l.ticker} className="rounded-xl bg-slate-50/80 p-3 ring-1 ring-slate-200/60">
            <div className="flex items-baseline justify-between gap-2">
              <p className="font-semibold text-slate-900">{l.ticker}<span className="ml-2 text-xs font-normal text-slate-400">{money(l.price)} / share</span></p>
              <p className="tabular text-base font-bold text-slate-900">{money(l.bought * l.price)}</p>
            </div>
            <div className="mt-2.5">
              <div className="relative h-2 rounded-full bg-slate-200/80">
                <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-200" style={{ width: `${Math.min(100, l.after)}%` }} />
                <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-500" style={{ width: `${Math.min(100, l.before)}%` }} />
                <div className="absolute -inset-y-1 w-0.5 rounded bg-slate-700" style={{ left: `${Math.min(100, l.target)}%` }} title={`Ideal ${pct(l.target)}`} />
              </div>
              <p className="tabular mt-1.5 flex justify-between text-xs text-slate-500">
                <span>{pct(l.before)} → <b className="text-slate-800">{pct(l.after)}</b></span><span>ideal {pct(l.target)}</span>
              </p>
            </div>
            {!applied ? (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">Shares bought
                  <input type="number" min={0} step={1} className="tabular mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-right text-sm font-medium normal-case tracking-normal text-slate-900" value={l.bought} aria-label={`Shares bought of ${l.ticker}`}
                    onChange={e => { const { [l.ticker]: _, ...avg } = o.avg; upd({ shares: { ...o.shares, [l.ticker]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }, avg }); }} />
                </label>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">New avg price<div className="mt-1 normal-case tracking-normal"><MoneyInput value={l.avg} onChange={v => upd({ avg: { ...o.avg, [l.ticker]: v } })} /></div></div>
              </div>
            ) : <p className="tabular mt-2 text-xs text-slate-500">{l.bought} shares · avg {money(l.avg)}</p>}
          </div>
        ))}

        <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 px-3 py-2.5">
          <span className="text-sm text-slate-600">Cash left in account</span>
          {applied ? <b className="tabular text-sm">{money(cash)}</b> : <div className="w-28"><MoneyInput value={cash} onChange={v => upd({ cash: v })} /></div>}
        </div>

        {applied ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm">
            <span className="flex items-center gap-2 font-semibold text-emerald-700"><Check size={16} />Added to holdings</span>
            <span className="flex items-center gap-3">
              <Link to="/portfolio" className="font-medium text-indigo-600 underline">Portfolio</Link>
              <button type="button" className="text-xs text-slate-400 underline hover:text-slate-600" onClick={undoMark}>undo mark</button>
            </span>
          </div>
        ) : (
          <button className={`${btnCls} w-full justify-center`} onClick={apply} disabled={save.isPending || (!lines.length && cash === existingCash)}>{save.isPending ? 'Saving…' : 'Add to holdings'}</button>
        )}
        <p className="text-center text-[11px] text-slate-400">Prices as of {priceDate ?? 'n/a'} · whole shares only</p>
      </div>
    </div>
  );
}

export default function InvestSuggestions({ year, month, accounts, inv, predicted, ratios, label }: {
  year: number; month: number; accounts: Account[]; inv: Record<number, number>; predicted: number;
  ratios: { account: string; pct: number }[]; label: (a: Account) => string;
}) {
  const holdings = useHoldings().data ?? [];
  const entered = accounts.some(a => (inv[a.id] ?? 0) > 0);
  const amountFor = (a: Account) => {
    if (entered) return inv[a.id] ?? 0;
    const same = accounts.filter(x => x.type === a.type).length || 1;
    const r = ratios.find(x => x.account === a.type)?.pct ?? 0;
    return Math.max(0, Math.round((predicted * r) / 100 / same));
  };
  const shown = accounts.filter(a => amountFor(a) > 0);

  return (
    <Card title="Where to invest" subtitle={`${MONTHS[month - 1]} ${year}: buys that move each account toward its Ideal %`}>
      {shown.length === 0
        ? <p className="text-sm text-slate-500">Enter an amount under “Into investments” (Savings step) to see what to buy.</p>
        : <div className="grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">{shown.map(a => <AccountBuys key={`${year}-${month}-${a.id}`} account={a} label={label(a)} amount={amountFor(a)} estimated={!entered} holdings={holdings} year={year} month={month} />)}</div>}
    </Card>
  );
}
