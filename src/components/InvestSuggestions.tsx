import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { useHoldings, useSave } from '../api';
import { MONTHS, money } from '../lib/calc';
import { enrich } from '../lib/portfolio';
import { CASH_TICKER, isCash, newAvgPrice, suggestBuys } from '../lib/rebalance';
import { Badge, Card, MoneyInput, btnCls } from './ui';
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

  return (
    <div className="rounded-2xl bg-white/60 p-3 ring-1 ring-slate-200/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-slate-900">{label}</p>
        <span className="flex items-center gap-2 text-sm text-slate-600">
          {estimated && <Badge tone="amber">estimated</Badge>}
          <span className="tabular">{money(amount, 0)}{existingCash > 0 && ` + ${money(existingCash)} cash`}</span>
        </span>
      </div>
      <p className="mt-1 text-sm font-medium text-slate-800">{headline}</p>
      {sug.warning && <p className="mt-1 text-xs text-amber-700">{sug.warning}</p>}

      {lines.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="tabular w-full text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-400">
              <th className="py-1 pr-2">ETF</th><th className="px-2 text-right">Buy</th><th className="px-2 text-right">Shares</th>
              <th className="px-2 text-right">Weight</th><th className="px-2 text-right">Ideal</th>
              {!applied && <th className="pl-2 text-right">New avg price</th>}
            </tr></thead>
            <tbody>
              {lines.map(l => (
                <tr key={l.ticker} className="border-t border-slate-100">
                  <td className="py-1.5 pr-2 font-medium">{l.ticker}<span className="ml-1 text-xs font-normal text-slate-400">@ {money(l.price)}</span></td>
                  <td className="px-2 text-right">{money(l.bought * l.price)}</td>
                  <td className="px-2 text-right">
                    {applied ? l.bought : <input type="number" min={0} step={1} className="w-16 rounded-lg border border-slate-200 px-1.5 py-1 text-right" value={l.bought} aria-label={`Shares bought of ${l.ticker}`}
                      onChange={e => { const { [l.ticker]: _, ...avg } = o.avg; upd({ shares: { ...o.shares, [l.ticker]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }, avg }); }} />}
                  </td>
                  <td className="px-2 text-right text-slate-600">{pct(l.before)} → {pct(l.after)}</td>
                  <td className="px-2 text-right text-slate-600">{pct(l.target)}</td>
                  {!applied && <td className="pl-2"><div className="ml-auto w-28"><MoneyInput value={l.avg} onChange={v => upd({ avg: { ...o.avg, [l.ticker]: v } })} /></div></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <span>Cash left in account</span>
          {applied ? <b className="tabular">{money(cash)}</b> : <div className="w-28"><MoneyInput value={cash} onChange={v => upd({ cash: v })} /></div>}
        </div>
        {applied ? (
          <span className="flex items-center gap-3 text-sm">
            <Badge tone="green"><Check size={12} className="mr-1" />Added</Badge>
            <Link to="/portfolio" className="font-medium text-indigo-600 underline">See Portfolio</Link>
            <button type="button" className="text-xs text-slate-400 underline hover:text-slate-600" onClick={undoMark}>mark as not added</button>
          </span>
        ) : (
          <button className={btnCls} onClick={apply} disabled={save.isPending || (!lines.length && cash === existingCash)}>{save.isPending ? 'Saving…' : 'Add to holdings'}</button>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-400">Prices as of {priceDate ?? 'n/a'}. Only whole shares; leftover stays as cash in the account.</p>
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
        : <div className="space-y-3">{shown.map(a => <AccountBuys key={`${year}-${month}-${a.id}`} account={a} label={label(a)} amount={amountFor(a)} estimated={!entered} holdings={holdings} year={year} month={month} />)}</div>}
    </Card>
  );
}
