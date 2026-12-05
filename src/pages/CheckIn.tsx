import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, CheckCircle2, Flame, Lightbulb, Minus } from 'lucide-react';
import { useAccounts, useAllExpenses, useCategories, useMonths } from '../api';
import { MONTHS, money } from '../lib/calc';
import { buildCheckIn, streak } from '../lib/checkin';
import { goalStatus, type Goal } from '../lib/goals';
import { useKv } from '../lib/kvStore';
import { EmptyState, PageHeader, btnCls, btnGhost } from '../components/ui';

const ymKey = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

/** Change vs a reference: arrow, amount and whether it is good news. */
function Delta({ now, vs, goodWhenUp, label }: { now: number; vs: number; goodWhenUp: boolean; label: string }) {
  const d = now - vs;
  if (Math.abs(d) < 1) return <p className="flex items-center gap-1 text-xs text-slate-500"><Minus size={13} />Same as {label}</p>;
  const good = goodWhenUp ? d > 0 : d < 0, Icon = d > 0 ? ArrowUpRight : ArrowDownRight;
  return <p className={`flex items-center gap-1 text-xs ${good ? 'text-emerald-700' : 'text-rose-700'}`}><Icon size={13} />{money(Math.abs(d), 0)} {d > 0 ? 'more' : 'less'} than {label}</p>;
}

function Slide({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="cq w-[86%] shrink-0 snap-center rounded-2xl border border-slate-300/60 bg-[var(--card)] p-5 md:w-auto md:shrink">
      <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{title}</h2>{children}
    </section>
  );
}

export default function CheckIn() {
  const months = useMonths().data ?? [];
  const expenses = useAllExpenses().data ?? [];
  const cats = useCategories().data ?? [];
  const accounts = useAccounts().data ?? [];
  const [reviewed, setReviewed] = useKv<string[]>('checkin-reviewed', []);
  const [goals] = useKv<Goal[]>('goals', []);
  const ci = useMemo(() => buildCheckIn(months, expenses, cats), [months, expenses, cats]);

  if (!ci) return (
    <div className="space-y-4 sm:space-y-6"><PageHeader title="Check-in" subtitle="A 30-second look at your last finished month." />
      <EmptyState title="Not enough history yet" text="Finish at least 2 months and your check-in appears here." /></div>
  );

  const ym = ymKey(ci.year, ci.month), done = reviewed.includes(ym), run = streak(reviewed);
  const balances = new Map(accounts.map(a => [a.id, a.balance]));
  const behind = goals.map(g => ({ g, s: goalStatus(g, balances) })).filter(x => x.s.state === 'behind' || x.s.state === 'overdue');
  const mark = () => setReviewed(done ? reviewed.filter(r => r !== ym) : [...reviewed, ym]);

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title={`${MONTHS[ci.month - 1]} ${ci.year} check-in`} subtitle="Swipe through. It takes about 30 seconds."
        actions={run > 0 ? <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1.5 text-sm font-semibold text-amber-800"><Flame size={15} />{run} month{run > 1 ? 's' : ''} in a row</span> : undefined} />

      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-2 md:gap-5 md:overflow-visible md:px-0 xl:grid-cols-3">
        <Slide title="You saved">
          <p className="display tabular mt-2 text-5xl leading-none text-slate-900">{money(ci.saved, 0)}</p>
          <p className="mt-1 text-sm text-slate-500">{ci.rate.toFixed(1)}% of your {money(ci.income, 0)} income</p>
          <div className="mt-3 space-y-1">
            {ci.prev && <Delta now={ci.saved} vs={ci.prev.saved} goodWhenUp label="the month before" />}
            {ci.avg && <Delta now={ci.saved} vs={ci.avg.saved} goodWhenUp label="your usual" />}
          </div>
        </Slide>

        <Slide title="You spent">
          <p className="display tabular mt-2 text-5xl leading-none text-slate-900">{money(ci.spend, 0)}</p>
          <p className="mt-1 text-sm text-slate-500">Living costs, without one-offs</p>
          <div className="mt-3 space-y-1">
            {ci.prev && <Delta now={ci.spend} vs={ci.prev.spend} goodWhenUp={false} label="the month before" />}
            {ci.avg && <Delta now={ci.spend} vs={ci.avg.spend} goodWhenUp={false} label="your usual" />}
          </div>
        </Slide>

        <Slide title="What moved most">
          {ci.movers.length === 0 ? <p className="mt-3 text-sm text-slate-500">Nothing moved much. A steady month.</p> : (
            <ul className="mt-3 divide-y divide-slate-100">
              {ci.movers.map(m => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0"><span className="block truncate font-medium text-slate-900">{m.name}</span>
                    <span className="text-xs text-slate-500">{m.spike ? 'One-time jump' : m.delta > 0 ? 'Creeping up' : 'Lower than usual'} · usual {money(m.usual, 0)}</span></span>
                  <b className={`tabular shrink-0 ${m.delta > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{m.delta > 0 ? '+' : '−'}{money(Math.abs(m.delta), 0)}</b>
                </li>
              ))}
            </ul>
          )}
        </Slide>

        <Slide title="Goals">
          {goals.length === 0 ? <p className="mt-3 text-sm text-slate-500">No goals yet. <Link to="/goals" className="font-semibold text-indigo-700 underline-offset-2 hover:underline">Add one</Link>.</p>
            : behind.length === 0 ? <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 size={16} />All {goals.length} goal{goals.length > 1 ? 's' : ''} on track or reached.</p>
            : <ul className="mt-3 space-y-2 text-sm">{behind.map(({ g, s }) => <li key={g.id} className="flex justify-between gap-3"><span className="truncate font-medium text-slate-900">{g.name}</span><b className="tabular shrink-0 text-amber-700">{money(s.perMonth, 0)}/mo needed</b></li>)}
              <li><Link to="/goals" className="text-xs font-semibold text-indigo-700 hover:underline">Open goals</Link></li></ul>}
        </Slide>

        <Slide title="One thing to do">
          {ci.action
            ? <div className="mt-3 flex gap-3"><Lightbulb size={20} className="mt-0.5 shrink-0 text-amber-600" />
              <div><p className="font-semibold text-slate-900">{ci.action.title}</p>
                <p className="mt-1 text-sm text-slate-600">Bringing it back to usual adds <b className="tabular">{money(ci.action.perMonth, 0)}</b> to your monthly savings, <b className="tabular">{money(ci.action.perMonth * 12, 0)}</b> a year.</p></div></div>
            : <p className="mt-3 text-sm text-slate-600">Nothing stands out. Keep the same habits next month.</p>}
          <p className="mt-4 text-xs text-slate-500">Also worth a look: <Link to="/subscriptions" className="font-semibold text-indigo-700 hover:underline">your recurring costs</Link>.</p>
        </Slide>
      </div>

      <button onClick={mark} className={`${done ? btnGhost : btnCls} w-full sm:w-auto`}>
        <CheckCircle2 size={16} />{done ? 'Reviewed. Tap to undo' : 'Mark as reviewed'}</button>
    </div>
  );
}
