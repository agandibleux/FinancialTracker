export interface Goal {
  id: string; name: string; target: number;
  /** "YYYY-MM" the money is needed by / the goal started */
  due: string; start: string;
  /** what was already set aside when the goal was created */
  startAmount: number;
  /** when set, progress follows this account's balance; otherwise `saved` is typed by hand */
  accountId: number | null; saved: number;
}
export type GoalState = 'done' | 'on-track' | 'behind' | 'overdue';
export interface GoalStatus {
  current: number; remaining: number; pct: number; monthsLeft: number;
  perMonth: number; expected: number; gap: number; state: GoalState;
}

const idx = (ym: string) => { const [y, m] = ym.split('-').map(Number); return y * 12 + (m - 1); };
export const ymOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function goalStatus(g: Goal, balances: Map<number, number>, now = new Date()): GoalStatus {
  const current = g.accountId != null ? balances.get(g.accountId) ?? 0 : g.saved;
  const remaining = Math.max(0, g.target - current);
  const monthsLeft = Math.max(0, idx(g.due) - idx(ymOf(now)));
  const total = Math.max(1, idx(g.due) - idx(g.start));
  const elapsed = Math.min(total, Math.max(0, idx(ymOf(now)) - idx(g.start)));
  const expected = g.startAmount + (g.target - g.startAmount) * (elapsed / total);
  const gap = expected - current;
  const state: GoalState = current >= g.target ? 'done' : monthsLeft === 0 && idx(g.due) < idx(ymOf(now)) ? 'overdue' : gap > g.target * 0.01 ? 'behind' : 'on-track';
  return { current, remaining, pct: g.target > 0 ? Math.min(100, (current / g.target) * 100) : 0, monthsLeft, perMonth: remaining / Math.max(1, monthsLeft), expected, gap, state };
}

/** Goals that are furthest from on track come first; finished ones last. */
export const GOAL_ORDER: Record<GoalState, number> = { overdue: 0, behind: 1, 'on-track': 2, done: 3 };
