import { useMemo, useState } from 'react';
import { Flag, Plus, Trash2 } from 'lucide-react';
import { useAccounts } from '../api';
import { money } from '../lib/calc';
import { GOAL_ORDER, goalStatus, ymOf, type Goal, type GoalState } from '../lib/goals';
import { useKv } from '../lib/kvStore';
import { Badge, Card, EmptyState, MoneyInput, PageHeader, btnCls, btnGhost, inputCls } from '../components/ui';

const STATE: Record<GoalState, { label: string; tone: 'green' | 'amber' | 'rose' | 'blue'; bar: string }> = {
  done: { label: 'Reached', tone: 'green', bar: '#1f5c44' },
  'on-track': { label: 'On track', tone: 'green', bar: '#1f5c44' },
  behind: { label: 'Behind', tone: 'amber', bar: '#e3a21a' },
  overdue: { label: 'Past due date', tone: 'rose', bar: '#b4503a' },
};
const fmtYm = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-CA', { month: 'short', year: 'numeric' });

export default function Goals() {
  const accounts = useAccounts().data ?? [];
  const [goals, setGoals] = useKv<Goal[]>('goals', []);
  const [edit, setEdit] = useState<Goal | null>(null);
  const balances = useMemo(() => new Map(accounts.map(a => [a.id, a.balance])), [accounts]);
  const rows = useMemo(() => goals.map(g => ({ g, s: goalStatus(g, balances) })).sort((a, b) => GOAL_ORDER[a.s.state] - GOAL_ORDER[b.s.state]), [goals, balances]);
  const monthlyNeeded = rows.filter(r => r.s.state !== 'done').reduce((t, r) => t + r.s.perMonth, 0);

  const blank = (): Goal => {
    const d = new Date(); d.setFullYear(d.getFullYear() + 1);
    return { id: crypto.randomUUID(), name: '', target: 0, due: ymOf(d), start: ymOf(), startAmount: 0, accountId: null, saved: 0 };
  };
  const save = () => {
    if (!edit || !edit.name.trim() || edit.target <= 0) return;
    const clean = { ...edit, name: edit.name.trim() };
    // the amount already set aside when the goal is created, so progress is measured from there
    if (!goals.some(g => g.id === clean.id)) clean.startAmount = clean.accountId != null ? balances.get(clean.accountId) ?? 0 : clean.saved;
    setGoals(goals.some(g => g.id === clean.id) ? goals.map(g => g.id === clean.id ? clean : g) : [...goals, clean]);
    setEdit(null);
  };
  const remove = (id: string) => { setGoals(goals.filter(g => g.id !== id)); setEdit(null); };

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Goals" subtitle="Money you need by a date: a trip, a car, a tax bill. See what to set aside each month."
        actions={<button className={btnCls} onClick={() => setEdit(blank())}><Plus size={16} />New goal</button>} />

      {rows.length === 0 && !edit && <EmptyState title="No goals yet" text="Add a goal with an amount and a date. You will see the monthly amount that keeps you on track."
        action={<button className={btnCls} onClick={() => setEdit(blank())}><Plus size={16} />New goal</button>} />}

      {rows.length > 0 && (
        <p className="rounded-xl border border-slate-300/60 bg-[var(--card)] px-4 py-3 text-sm text-slate-600">
          To reach every open goal on time, set aside <b className="tabular text-slate-900">{money(monthlyNeeded)}</b> per month in total.</p>
      )}

      <div className="grid gap-3 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
        {rows.map(({ g, s }) => {
          const st = STATE[s.state];
          return (
            <button key={g.id} onClick={() => setEdit(g)} className="cq glass-lift rounded-2xl border border-slate-300/60 bg-[var(--card)] p-4 text-left sm:p-5">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 truncate font-semibold text-slate-900">{g.name}</p>
                <Badge tone={st.tone}>{st.label}</Badge>
              </div>
              <p className="tabular mt-3 text-2xl font-semibold text-slate-900">{money(s.current, 0)}<span className="text-sm font-normal text-slate-500"> of {money(g.target, 0)}</span></p>
              <div className="mt-2 h-2.5 rounded-full bg-slate-200/70"><div className="h-full rounded-full transition-all" style={{ width: `${s.pct}%`, background: st.bar }} /></div>
              <div className="mt-3 flex items-end justify-between gap-3 text-sm">
                <div><p className="text-xs text-slate-500">Due {fmtYm(g.due)}</p><p className="text-slate-600">{s.monthsLeft} months left</p></div>
                {s.state !== 'done' && <div className="text-right"><p className="text-xs text-slate-500">Set aside</p><p className="tabular font-semibold text-slate-900">{money(s.perMonth, 0)} / month</p></div>}
              </div>
              {s.state === 'behind' && <p className="mt-2 text-xs text-amber-700">{money(s.gap, 0)} behind where you planned to be.</p>}
              {g.accountId != null && <p className="mt-2 text-xs text-slate-500">Follows {accounts.find(a => a.id === g.accountId)?.name ?? 'an account'}</p>}
            </button>
          );
        })}
      </div>

      {edit && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={() => setEdit(null)}>
          <div role="dialog" aria-label="Goal" onClick={e => e.stopPropagation()} className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-[var(--card)] p-5 pb-8 shadow-xl sm:max-w-md sm:rounded-2xl">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><Flag size={18} />{goals.some(g => g.id === edit.id) ? 'Edit goal' : 'New goal'}</h2>
            <div className="mt-4 space-y-4">
              <label className="block text-sm font-medium text-slate-700">Name
                <input className={`${inputCls} mt-1`} value={edit.name} placeholder="Holiday, car, tax bill" onChange={e => setEdit({ ...edit, name: e.target.value })} /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-sm font-medium text-slate-700">Amount needed
                  <div className="mt-1"><MoneyInput value={edit.target} onChange={n => setEdit({ ...edit, target: n })} /></div></label>
                <label className="block text-sm font-medium text-slate-700">Needed by
                  <input type="month" className={`${inputCls} mt-1`} value={edit.due} onChange={e => e.target.value && setEdit({ ...edit, due: e.target.value })} /></label>
              </div>
              <label className="block text-sm font-medium text-slate-700">Where is the money?
                <select className={`${inputCls} mt-1`} value={edit.accountId ?? ''} onChange={e => setEdit({ ...edit, accountId: e.target.value === '' ? null : Number(e.target.value) })}>
                  <option value="">Track it by hand</option>
                  {accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({money(a.balance, 0)})</option>)}
                </select></label>
              {edit.accountId != null
                ? <p className="text-xs text-slate-500">Progress uses this account's whole balance. Link one account to one goal.</p>
                : <label className="block text-sm font-medium text-slate-700">Set aside so far
                  <div className="mt-1"><MoneyInput value={edit.saved} onChange={n => setEdit({ ...edit, saved: n })} /></div></label>}
            </div>
            <div className="mt-6 flex gap-2">
              {goals.some(g => g.id === edit.id) && <button className={`${btnGhost} text-rose-700`} onClick={() => remove(edit.id)} aria-label="Delete goal"><Trash2 size={16} /></button>}
              <button className={`${btnGhost} ml-auto`} onClick={() => setEdit(null)}>Cancel</button>
              <button className={btnCls} onClick={save} disabled={!edit.name.trim() || edit.target <= 0}>Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
