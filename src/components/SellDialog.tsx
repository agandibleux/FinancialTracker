import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useSave } from '../api';
import { money } from '../lib/calc';
import type { Row } from '../lib/portfolio';
import { CASH_TICKER, isCash } from '../lib/rebalance';
import { isInvested, type AccountBalance, type Holding, type Person } from '../lib/types';
import type { Sale } from '../lib/sales';
import { MoneyInput, btnCls, btnGhost } from './ui';

const cashRow = (account_id: number, shares: number): Holding => ({ account_id, ticker: CASH_TICKER, quote_symbol: '', info: 'Cash from sales and leftovers', sector: '', expense_ratio: 0, yield_pct: 0, shares, avg_price: 1, price: 1, prev_close: 0, price_date: '', target_pct: 0, usa: 0, can: 0, other_geo: 0, stocks: 0, bonds: 0, other_cls: 100 });
const todayStr = () => new Date().toLocaleDateString('en-CA');

/** Sell part or all of a holding and say where the money went. */
export function SellDialog({ row, accounts, people, holdings, onClose, onSold }: {
  row: Row; accounts: AccountBalance[]; people: Person[]; holdings: Holding[]; onClose: () => void; onSold: (s: Sale) => void;
}) {
  const saveHoldings = useSave<Holding[]>('PUT', '/api/holdings', null);
  const saveBalance = useSave<{ id: number; date: string; balance: number }>('POST', b => `/api/accounts/${b.id}/snapshot`, null);
  const [shares, setShares] = useState(row.shares);
  const [price, setPrice] = useState(row.price);
  const [date, setDate] = useState(todayStr());
  const [dest, setDest] = useState('same');
  const [busy, setBusy] = useState(false);
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);

  const n = Math.max(0, Math.min(row.shares, Math.floor(shares)));
  const proceeds = Math.round(n * price * 100) / 100, cost = n * row.avg_price, gain = proceeds - cost;
  const label = (a: AccountBalance) => `${a.type} · ${people.find(p => p.id === a.person_id)?.name ?? ''}${a.name && a.name !== a.type ? ` · ${a.name}` : ''}`;
  const others = accounts.filter(a => a.id !== row.account_id && a.type !== 'HOME');
  const mine = accounts.find(a => a.id === row.account_id);

  const options: { id: string; title: string; hint: string }[] = [
    { id: 'same', title: `Stay in ${mine ? label(mine) : 'this account'} as cash`, hint: 'Kept as a CASH line you can invest next month' },
    ...others.map(a => ({ id: `acc:${a.id}`, title: label(a), hint: isInvested(a.type) ? 'Added as cash in that investing account' : `Added to that account's balance (now ${money(a.balance, 0)})` })),
    { id: 'out', title: 'Taken out of my accounts', hint: 'Spent or withdrawn. It leaves your total.' },
  ];

  const confirm = async () => {
    if (n <= 0) return;
    setBusy(true);
    try {
      const upd = new Map<string, Holding>();
      const src = holdings.find(h => h.id === row.id)!;
      upd.set(`${src.account_id}|${src.ticker}`, { ...src, shares: src.shares - n });
      const addCash = (acctId: number) => {
        const key = `${acctId}|${CASH_TICKER}`;
        const cur = upd.get(key) ?? holdings.find(h => h.account_id === acctId && isCash(h));
        upd.set(key, cur ? { ...cur, shares: Math.round((cur.shares + proceeds) * 100) / 100, price: 1, avg_price: 1 } : cashRow(acctId, proceeds));
      };
      let d: Sale['dest'] = { kind: 'same' };
      if (dest === 'same') addCash(row.account_id);
      else if (dest === 'out') d = { kind: 'out' };
      else {
        const target = accounts.find(a => a.id === Number(dest.slice(4)))!;
        d = { kind: 'account', account_id: target.id };
        if (isInvested(target.type)) addCash(target.id);
      }
      await saveHoldings.mutateAsync([...upd.values()]);
      const target = d.kind === 'account' ? accounts.find(a => a.id === d.account_id)! : null;
      if (target && !isInvested(target.type)) await saveBalance.mutateAsync({ id: target.id, date, balance: Math.round((target.balance + proceeds) * 100) / 100 });
      // an account with nothing left would otherwise keep its old balance
      if (d.kind !== 'same') {
        const left = holdings.filter(h => h.account_id === row.account_id).reduce((t, h) => t + (h.id === row.id ? h.shares - n : h.shares) * h.price, 0);
        if (left <= 0 && mine) await saveBalance.mutateAsync({ id: mine.id, date, balance: 0 });
      }
      onSold({ id: `${Date.now()}`, date, account_id: row.account_id, ticker: row.ticker, shares: n, price, proceeds, cost, gain, dest: d });
      onClose();
    } catch { /* the save hook already toasts the error */ } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-900/45 p-4 backdrop-blur-[2px]" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={`Sell ${row.ticker}`} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="text-xl font-semibold tracking-tight text-slate-900">Sell {row.ticker}</h2><p className="tabular text-sm text-slate-500">You hold {row.shares} shares · avg cost {money(row.avg_price)} · now {money(row.price)}</p></div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">Shares to sell
            <input type="number" min={0} max={row.shares} step={1} value={n} onChange={e => setShares(Number(e.target.value) || 0)} className="tabular mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-right text-base font-medium normal-case tracking-normal text-slate-900" />
          </label>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Sell price<div className="mt-1 normal-case tracking-normal"><MoneyInput value={price} onChange={setPrice} /></div></div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {[25, 50, 75, 100].map(p => <button key={p} type="button" className={btnGhost} onClick={() => setShares(Math.floor((row.shares * p) / 100))}>{p === 100 ? 'All' : `${p}%`}</button>)}
        </div>

        <dl className="tabular mt-4 grid grid-cols-3 gap-3 rounded-2xl bg-slate-50 p-4 text-sm">
          <div><dt className="text-xs text-slate-400">You receive</dt><dd className="text-lg font-bold text-slate-900">{money(proceeds)}</dd></div>
          <div><dt className="text-xs text-slate-400">Cost basis</dt><dd className="text-lg font-semibold text-slate-700">{money(cost)}</dd></div>
          <div><dt className="text-xs text-slate-400">{gain >= 0 ? 'Realized gain' : 'Realized loss'}</dt><dd className={`text-lg font-bold ${gain >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{money(gain)}</dd></div>
        </dl>

        <p className="mb-2 mt-5 text-sm font-semibold text-slate-800">Where did the money go?</p>
        <div className="space-y-1.5">
          {options.map(o => (
            <label key={o.id} className={`flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 ring-1 transition ${dest === o.id ? 'bg-indigo-50 ring-indigo-300' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}>
              <input type="radio" name="dest" className="mt-1" checked={dest === o.id} onChange={() => setDest(o.id)} />
              <span className="min-w-0"><span className="block text-sm font-medium text-slate-900">{o.title}</span><span className="block text-xs text-slate-500">{o.hint}</span></span>
            </label>
          ))}
        </div>

        <label className="mt-4 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">Date
          <input type="date" value={date} max={todayStr()} onChange={e => setDate(e.target.value)} className="mt-1 block rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium normal-case tracking-normal text-slate-900" />
        </label>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>Cancel</button>
          <button type="button" className={btnCls} onClick={confirm} disabled={busy || n <= 0}>{busy ? 'Saving…' : `Record sale of ${n} share${n === 1 ? '' : 's'}`}</button>
        </div>
      </div>
    </div>
  );
}
