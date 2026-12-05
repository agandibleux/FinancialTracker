import { useMemo } from 'react';
import { ArrowUpRight, Check, Repeat, Sparkles, X } from 'lucide-react';
import { useAllExpenses, useCategories, useMonths } from '../api';
import { money } from '../lib/calc';
import { baseline } from '../lib/freedom';
import { useKv } from '../lib/kvStore';
import { findSubscriptions, summarize, type SubMark } from '../lib/subscriptions';
import { Badge, Card, EmptyState, Kpi, PageHeader, Spark } from '../components/ui';

export default function Subscriptions() {
  const months = useMonths().data ?? [];
  const expenses = useAllExpenses().data ?? [];
  const cats = useCategories().data ?? [];
  const [marks, setMarks] = useKv<Record<string, SubMark>>('sub-marks', {});
  const subs = useMemo(() => findSubscriptions(months, expenses, cats), [months, expenses, cats]);
  const spend = useMemo(() => baseline(months, [], 6).spend, [months]);
  const sum = summarize(subs, marks, spend);
  const toggle = (id: number, m: SubMark) => { const next = { ...marks }; if (next[id] === m) delete next[id]; else next[id] = m; setMarks(next); };

  if (!subs.length) return (
    <div className="space-y-4 sm:space-y-6"><PageHeader title="Subscriptions" subtitle="The costs that repeat every month, and what they add up to in a year." />
      <EmptyState title="Nothing recurring yet" text="Log at least 3 finished months with fixed costs or utilities and they show up here." /></div>
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Subscriptions" subtitle="Your fixed costs and utilities: what repeats every month and what it adds up to in a year." />
      <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-3 sm:gap-5">
        <Kpi label="Recurring per month" value={money(sum.monthly)} hint={`${subs.length} costs`} tone="indigo" icon={Repeat} />
        <Kpi label="Per year" value={money(sum.yearly)} hint={sum.share ? `${sum.share.toFixed(0)}% of your monthly spending` : undefined} tone="amber" icon={Repeat} />
        <Kpi label="Marked to cancel" value={money(sum.saveYearly)} hint={sum.cancelCount ? `${sum.cancelCount} marked, ${money(sum.saveMonthly)}/month` : 'Tap Cancel on a cost to see the saving'} tone="green" icon={Sparkles} />
      </div>
      <Card title="Review each cost" subtitle={`${sum.reviewed} of ${subs.length} reviewed. Biggest yearly cost first.`}>
        <ul className="divide-y divide-slate-100">
          {subs.map(s => {
            const mark = marks[s.id];
            return (
              <li key={s.id} className={`py-4 first:pt-0 last:pb-0 ${mark === 'cancel' ? 'opacity-70' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className={`truncate font-semibold text-slate-900 ${mark === 'cancel' ? 'line-through' : ''}`}>{s.name}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {s.raise && <Badge tone="rose"><ArrowUpRight size={12} className="mr-0.5 inline" />Up {s.raise.pct.toFixed(0)}% ({money(s.raise.from)} to {money(s.raise.to)})</Badge>}
                      {s.isNew && <Badge tone="blue">New</Badge>}
                      {s.steady > 0 && !s.raise && <Badge tone="amber">Same price for {s.steady} months</Badge>}
                      {s.kind === 'utility' && <Badge tone="violet">Utility</Badge>}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular font-semibold text-slate-900">{money(s.yearly, 0)}<span className="text-xs font-normal text-slate-500"> / year</span></p>
                    <p className="tabular text-xs text-slate-500">{money(s.monthly)} / month</p>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <div className="w-24 shrink-0 sm:w-40"><Spark data={s.series} color="#1f5c44" height={28} /></div>
                  <div className="ml-auto grid grid-cols-2 gap-2">
                    <button onClick={() => toggle(s.id, 'keep')} aria-pressed={mark === 'keep'}
                      className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition active:scale-[.98] ${mark === 'keep' ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}><Check size={15} />Keep</button>
                    <button onClick={() => toggle(s.id, 'cancel')} aria-pressed={mark === 'cancel'}
                      className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition active:scale-[.98] ${mark === 'cancel' ? 'border-rose-600 bg-rose-50 text-rose-800' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}><X size={15} />Cancel</button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      <p className="px-1 text-xs text-slate-500">Marks are only a planning aid: they do not change your entered months. Costs come from your fixed and utility categories, using the last finished month.</p>
    </div>
  );
}
