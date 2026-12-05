import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Check, Lightbulb } from 'lucide-react';
import { useAccounts, useAllExpenses, useCategories, useMonths } from '../api';
import { MONTHS, money } from '../lib/calc';
import { buildCheckIn } from '../lib/checkin';
import { goalStatus, type Goal } from '../lib/goals';
import { useKv } from '../lib/kvStore';

const ymKey = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

/** vs your usual: signed amount, green when it is good news. */
function Vs({ now, usual, goodWhenUp }: { now: number; usual: number | undefined; goodWhenUp: boolean }) {
  if (usual == null) return null;
  const d = now - usual;
  if (Math.abs(d) < 1) return <span className="text-xs text-slate-500">in line with usual</span>;
  const good = goodWhenUp ? d > 0 : d < 0, Icon = d > 0 ? ArrowUpRight : ArrowDownRight;
  return <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${good ? 'text-emerald-700' : 'text-rose-700'}`}><Icon size={12} />{money(Math.abs(d), 0)} vs usual</span>;
}

/**
 * "How last month went": shown on the Dashboard once a month has finished, until you dismiss it.
 * Replaces the old Check-in tab: same facts (saved, spent, what moved, one thing to do), without a page of their own.
 */
export default function MonthReview() {
  const months = useMonths().data ?? [];
  const expenses = useAllExpenses().data ?? [];
  const cats = useCategories().data ?? [];
  const accounts = useAccounts().data ?? [];
  const [reviewed, setReviewed] = useKv<string[]>('checkin-reviewed', []);
  const [goals] = useKv<Goal[]>('goals', []);
  const ci = useMemo(() => buildCheckIn(months, expenses, cats), [months, expenses, cats]);
  if (!ci) return null;
  const ym = ymKey(ci.year, ci.month);
  if (reviewed.includes(ym)) return null;

  const balances = new Map(accounts.map(a => [a.id, a.balance]));
  const late = goals.map(g => ({ g, s: goalStatus(g, balances) })).filter(x => x.s.state === 'behind' || x.s.state === 'overdue');

  return (
    <section className="cq rounded-2xl border border-amber-300/70 bg-amber-50/50 p-4 sm:p-5" aria-label={`${MONTHS[ci.month - 1]} review`}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">How {MONTHS[ci.month - 1]} went</h2>
        <button onClick={() => setReviewed([...reviewed, ym])} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#10281f] px-3 text-xs font-semibold text-[#f6f1e4] hover:bg-indigo-700"><Check size={14} />Got it</button>
      </header>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div><p className="text-xs text-slate-500">Saved</p><p className="tabular text-2xl font-semibold tracking-tight text-slate-900">{money(ci.saved, 0)}</p>
          <p className="text-xs text-slate-500">{ci.rate.toFixed(1)}% of income · <Vs now={ci.saved} usual={ci.avg?.saved} goodWhenUp /></p></div>
        <div><p className="text-xs text-slate-500">Spent</p><p className="tabular text-2xl font-semibold tracking-tight text-slate-900">{money(ci.spend, 0)}</p>
          <p className="text-xs text-slate-500">no one-offs · <Vs now={ci.spend} usual={ci.avg?.spend} goodWhenUp={false} /></p></div>
        <div className="min-w-0"><p className="text-xs text-slate-500">What moved</p>
          {ci.movers.length === 0 ? <p className="mt-1 text-sm text-slate-600">A steady month.</p> : (
            <ul className="mt-0.5 space-y-0.5 text-sm">{ci.movers.slice(0, 2).map(m => (
              <li key={m.id} className="flex justify-between gap-2"><span className="truncate text-slate-800">{m.name}</span>
                <b className={`tabular shrink-0 ${m.delta > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{m.delta > 0 ? '+' : '−'}{money(Math.abs(m.delta), 0)}</b></li>))}</ul>)}</div>
        <div className="min-w-0"><p className="text-xs text-slate-500">To do</p>
          {ci.action ? <p className="mt-0.5 flex gap-1.5 text-sm text-slate-800"><Lightbulb size={15} className="mt-0.5 shrink-0 text-amber-600" /><span>{ci.action.title}. Back to usual adds <b className="tabular">{money(ci.action.perMonth * 12, 0)}</b>/yr.</span></p>
            : late.length ? <p className="mt-0.5 text-sm text-slate-800"><Link to="/goals" className="font-semibold text-indigo-700 hover:underline">{late[0].g.name}</Link> needs {money(late[0].s.perMonth, 0)}/mo to stay on track.</p>
            : <p className="mt-1 text-sm text-slate-600">Nothing stands out. Keep going.</p>}</div>
      </div>
    </section>
  );
}
