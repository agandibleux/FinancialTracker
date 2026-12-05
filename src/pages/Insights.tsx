import { useMemo } from 'react';
import { CircleAlert, CircleCheck, Info, Sparkles } from 'lucide-react';
import { useAccounts, useAllExpenses, useCategories, useMonths, useSettings } from '../api';
import { buildInsights, healthScore, type InsightTone } from '../lib/freedom';
import ExportMenu from '../components/ExportMenu';
import { insightsSheet } from '../lib/excel/pageSheets';
import { Card, EmptyState, PageHeader, Ring } from '../components/ui';

const TONE: Record<InsightTone, { icon: typeof Info; box: string; ico: string }> = {
  good: { icon: CircleCheck, box: 'border-emerald-300/70 bg-emerald-50/60', ico: 'text-emerald-700' },
  warn: { icon: CircleAlert, box: 'border-amber-300/80 bg-amber-50/60', ico: 'text-amber-700' },
  info: { icon: Info, box: 'border-slate-300/70 bg-[var(--card)]', ico: 'text-sky-700' },
};

export default function Insights() {
  const months = useMonths().data ?? [];
  const accounts = useAccounts().data ?? [];
  const cats = useCategories().data ?? [];
  const expenses = useAllExpenses().data ?? [];
  const em = useSettings().data?.emergency_months ?? 3;
  const health = useMemo(() => healthScore(months, accounts, em), [months, accounts, em]);
  const items = useMemo(() => buildInsights(months, expenses, cats), [months, expenses, cats]);

  if (!health) return (
    <div className="space-y-6"><PageHeader title="Insights" subtitle="What your numbers are quietly telling you." />
      <EmptyState title="Not enough history yet" text="Log at least 3 finished months and insights appear here." /></div>
  );
  const color = health.score >= 75 ? '#1f5c44' : health.score >= 50 ? '#e3a21a' : '#b4503a';
  const verdict = health.score >= 75 ? 'Strong' : health.score >= 50 ? 'Solid, room to grow' : 'Needs attention';

  return (
    <div className="space-y-6">
      <PageHeader title="Insights" subtitle="Plain-language findings from your last finished month and the months before it."
        actions={<ExportMenu file="Insights" build={() => insightsSheet({ score: health.score, parts: health.parts, items })} />} />
      <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <Card title="Money health" subtitle="Four habits, 25 points each">
          <div className="flex flex-col items-center">
            <Ring value={health.score / 100} size={160} stroke={14} color={color}>
              <div><p className="display text-5xl leading-none text-slate-900">{health.score}</p><p className="mt-1 text-xs text-slate-500">out of 100</p></div>
            </Ring>
            <p className="mt-3 text-sm font-semibold" style={{ color }}>{verdict}</p>
          </div>
          <ul className="mt-5 space-y-3">
            {health.parts.map(p => (
              <li key={p.label}>
                <div className="flex items-baseline justify-between text-sm"><span className="font-medium text-slate-700">{p.label}</span><b className="tabular text-slate-900">{p.value.toFixed(2)} / {p.max}</b></div>
                <div className="mt-1 h-2 rounded-full bg-slate-200/70"><div className="h-full rounded-full" style={{ width: `${(p.value / p.max) * 100}%`, background: color }} /></div>
                <p className="mt-1 text-xs text-slate-500">{p.hint}</p>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="What we noticed" subtitle={`${items.length} findings`} right={<Sparkles size={18} className="text-[#e3a21a]" />}>
          {items.length === 0 ? <p className="text-sm text-slate-500">Nothing unusual. Steady months are good months.</p> : (
            <ul className="space-y-3">
              {items.map((it, i) => {
                const t = TONE[it.tone], Icon = t.icon;
                return (
                  <li key={i} className={`flex gap-3 rounded-xl border p-4 ${t.box}`}>
                    <Icon size={20} className={`mt-0.5 shrink-0 ${t.ico}`} />
                    <div><p className="font-semibold text-slate-900">{it.title}</p><p className="mt-0.5 text-sm text-slate-600">{it.body}</p></div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
