import { MONTHS } from '../calc';
import { Grid, FMT_NUM, FMT_PCT, colL, type SheetSpec } from './sheetExport';

export const $ = '$#,##0.00;[Red]-$#,##0.00';
export const inp = (v: number, fmt = $) => ({ v, input: true, fmt });
export const h = (...t: string[]) => t.map(v => ({ v, head: true }));
export const note = (v: string) => ({ v, note: true });
export const f = (formula: string, fmt = $, v?: number, o: { total?: boolean; b?: boolean } = {}) => ({ f: formula, fmt, v, ...o });

export function freedomSheet(a: { invested: number; monthlySpend: number; spendAdj: number; monthly: number; ret: number; swr: number; years: number; income?: number; retire?: { age: number; retireAge: number } }): SheetSpec {
  const g = new Grid();
  g.add(...h('Inputs (edit the yellow cells)', 'Value'));
  const inv = g.add('Invested today', inp(a.invested));
  const sp = g.add('Monthly spending', inp(a.monthlySpend));
  const adj = g.add('Lifestyle change in freedom', inp(a.spendAdj / 100, FMT_PCT));
  const mo = g.add('Saved per month', inp(a.monthly));
  const ret = g.add('Real return per year', inp(a.ret / 100, FMT_PCT));
  const swr = g.add('Safe withdrawal rate', inp(a.swr / 100, FMT_PCT));
  const age = a.retire ? g.add('Your age today', inp(+a.retire.age.toFixed(2), '0.00')) : 0;
  const ra = a.retire ? g.add('Age you want to retire', inp(a.retire.retireAge, '0')) : 0;
  const inc = a.retire ? g.add('Income per month', inp(a.income ?? 0)) : 0;
  g.blank();
  g.add(...h('Results', 'Value'));
  const ann = g.add('Annual spending', f(`B${sp}*12*(1+B${adj})`));
  const fi = g.add('Freedom number', f(`B${ann}/B${swr}`, $, undefined, { b: true }));
  g.add('Progress', f(`MIN(1,B${inv}/B${fi})`, FMT_PCT));
  const mr = g.add('Monthly return', f(`(1+B${ret})^(1/12)-1`, '0.0000%'));
  const mn = g.add('Months to freedom', f(`IFERROR(IF(B${inv}>=B${fi},0,ROUNDUP(NPER(B${mr},-B${mo},-B${inv},B${fi}),0)),"never")`, '0'));
  g.add('Years to freedom', f(`IFERROR(B${mn}/12,"never")`, FMT_NUM, undefined, { b: true }));
  g.add('Freedom date', f(`IFERROR(EDATE(TODAY(),B${mn}),"never")`, 'mmmm yyyy'));
  if (a.retire) {
    g.blank();
    g.add(...h('Retire at your chosen age', 'Value'));
    const n = g.add('Months until then', f(`MAX(0,ROUND((B${ra}-B${age})*12,0))`, '0'));
    const pj = g.add('You will have then', f(`B${inv}*(1+B${mr})^B${n}+IF(B${mr}=0,B${mo}*B${n},B${mo}*((1+B${mr})^B${n}-1)/B${mr})`));
    g.add('You need', f(`B${fi}`));
    g.add('Funded', f(`IF(B${fi}=0,1,B${pj}/B${fi})`, FMT_PCT, undefined, { b: true }));
    g.add('Shortfall (negative = surplus)', f(`B${fi}-B${pj}`));
    const need = g.add('Monthly saving needed', f(`IF(B${n}=0,"n/a",MAX(0,(B${fi}-B${inv}*(1+B${mr})^B${n})*B${mr}/((1+B${mr})^B${n}-1)))`, $, undefined, { b: true }));
    g.add('Extra per month vs today', f(`IFERROR(MAX(0,B${need}-B${mo}),"n/a")`));
    g.add('Share of income needed', f(`IFERROR(B${need}/B${inc},"n/a")`, FMT_PCT));
    g.add('Spending you could fund per month', f(`B${pj}*B${swr}/12`));
  }
  g.blank();
  g.add(...h('Year', 'Invested', 'Freedom number', 'Reached'));
  const y0 = new Date().getFullYear();
  let first = 0;
  for (let i = 0; i <= a.years; i++) {
    const r = g.next;
    if (i === 0) first = r;
    g.add(y0 + i, f(i === 0 ? `B${inv}` : `FV($B$${mr},12,-$B$${mo},-B${r - 1})`), f(`$B$${fi}`), f(`IF(B${r}>=C${r},"yes","")`, '@'));
  }
  g.blank();
  g.add(note('Freedom number = annual spending ÷ withdrawal rate. Growth is compounded monthly; saving happens at month end.'));
  void first;
  return { name: 'Freedom clock', title: 'Freedom clock', subtitle: 'Edit the yellow cells and every number recalculates.', widths: [34, 18, 18, 12], rows: g.rows };
}

export function labSheet(a: { cats: { name: string; avg: number; cut: number }[]; invested: number; saved: number; extra: number; ret: number; horizon: number }): SheetSpec {
  const g = new Grid();
  g.add(...h('Inputs (edit the yellow cells)', 'Value'));
  const inv = g.add('Invested today', inp(a.invested));
  const sv = g.add('Saved per month today', inp(a.saved));
  const ex = g.add('Extra saved per month', inp(a.extra));
  const ret = g.add('Real return per year', inp(a.ret / 100, FMT_PCT));
  g.blank();
  g.add(...h('Category', 'Average per month', 'Cut %', 'New per month', 'Freed per month'));
  const r0 = g.next;
  for (const c of a.cats) { const r = g.next; g.add(c.name, { v: c.avg, fmt: $ }, inp(c.cut / 100, FMT_PCT), f(`B${r}*(1-C${r})`), f(`B${r}-D${r}`)); }
  const r1 = g.next - 1;
  const tot = g.add({ v: 'Total', total: true }, f(`SUM(B${r0}:B${r1})`, $, undefined, { total: true }), { v: null, total: true }, f(`SUM(D${r0}:D${r1})`, $, undefined, { total: true }), f(`SUM(E${r0}:E${r1})`, $, undefined, { total: true }));
  g.blank();
  const newSave = g.add('New monthly saving', f(`B${sv}+B${ex}+E${tot}`, $, undefined, { b: true }));
  const mr = g.add('Monthly return', f(`(1+B${ret})^(1/12)-1`, '0.0000%'));
  g.blank();
  g.add(...h('Year', 'Today', 'With changes', 'Difference'));
  const y0 = g.next;
  for (let i = 0; i <= a.horizon; i++) {
    const r = g.next;
    g.add(i === 0 ? 'Now' : `Year ${i}`, f(i === 0 ? `B${inv}` : `FV($B$${mr},12,-$B$${sv},-B${r - 1})`), f(i === 0 ? `B${inv}` : `FV($B$${mr},12,-$B$${newSave},-C${r - 1})`), f(`C${r}-B${r}`));
  }
  void y0;
  return { name: 'What-if lab', title: 'What-if lab', subtitle: 'Change the Cut % cells to see two futures; formulas do the rest.', widths: [34, 20, 16, 18, 18], rows: g.rows };
}

export function heatmapSheet(a: { months: { year: number; month: number }[]; rows: { name: string; cells: number[] }[] }): SheetSpec {
  const g = new Grid(), n = a.months.length;
  g.add(...h('Category', ...a.months.map(m => `${MONTHS[m.month - 1]} ${String(m.year).slice(2)}`), 'Total', 'Average', 'Peak'));
  const r0 = g.next, last = colL(n), tC = colL(n + 1);
  for (const r of a.rows) {
    const x = g.next;
    g.add(r.name, ...r.cells.map(v => ({ v, fmt: '$#,##0' })), f(`SUM(B${x}:${last}${x})`, '$#,##0'), f(`AVERAGE(B${x}:${last}${x})`, '$#,##0'), f(`MAX(B${x}:${last}${x})`, '$#,##0'));
  }
  const r1 = g.next - 1;
  void tC;
  g.add({ v: 'Total', total: true }, ...a.months.map((_, i) => f(`SUM(${colL(i + 1)}${r0}:${colL(i + 1)}${r1})`, '$#,##0', undefined, { total: true })), f(`SUM(${colL(n + 1)}${r0}:${colL(n + 1)}${r1})`, '$#,##0', undefined, { total: true }), f(`SUM(${colL(n + 2)}${r0}:${colL(n + 2)}${r1})`, '$#,##0', undefined, { total: true }));
  return { name: 'Heatmap', title: 'Spending heatmap', subtitle: 'Colour scale: white = low, amber = high. Totals, averages and peaks are formulas.', widths: [26, ...a.months.map(() => 10), 12, 12, 12], rows: g.rows, heat: `B${r0}:${last}${r1}` };
}

export function forecastSheet(a: { goal: number; income: number; spent: number; daysLeft: number; points: { year: number; month: number; expenses: number; low: number; high: number; income: number }[] }): SheetSpec {
  const g = new Grid();
  g.add(...h('Safe to spend today', 'Value'));
  const inc = g.add('Expected income this month', inp(a.income));
  const gl = g.add('Share of income to keep', inp(a.goal / 100, FMT_PCT));
  const sp = g.add('Spent so far this month', inp(a.spent));
  const dl = g.add('Days left (today included)', inp(a.daysLeft, '0'));
  const room = g.add('Room left this month', f(`B${inc}*(1-B${gl})-B${sp}`));
  g.add('Safe to spend per day', f(`MAX(0,B${room})/B${dl}`, $, undefined, { b: true }));
  g.blank();
  g.add(...h('Month', 'Expected spending', 'Low', 'High', 'Expected income', 'Expected saving', 'Savings rate'));
  for (const p of a.points) { const r = g.next; g.add(`${MONTHS[p.month - 1]} ${p.year}`, { v: p.expenses, fmt: $ }, { v: p.low, fmt: $ }, { v: p.high, fmt: $ }, { v: p.income, fmt: $ }, f(`E${r}-B${r}`), f(`IF(E${r}=0,0,F${r}/E${r})`, FMT_PCT)); }
  g.blank();
  g.add(note('Forecast = last 3 months run rate, nudged by last year\'s same-month pattern. Low/High = ± recent volatility.'));
  return { name: 'Crystal ball', title: 'Crystal ball', subtitle: 'Forecast and daily allowance.', widths: [30, 18, 14, 14, 18, 18, 14], rows: g.rows };
}

export function insightsSheet(a: { score: number; parts: { label: string; value: number; max: number; hint: string }[]; items: { tone: string; title: string; body: string }[] }): SheetSpec {
  const g = new Grid();
  g.add(...h('Habit', 'Points', 'Max', 'Detail'));
  const r0 = g.next;
  for (const p of a.parts) g.add(p.label, { v: +p.value.toFixed(2), fmt: FMT_NUM }, p.max, p.hint);
  const r1 = g.next - 1;
  const t = g.add({ v: 'Money health score', total: true }, f(`ROUND(SUM(B${r0}:B${r1}),0)`, '0', a.score, { total: true }), f(`SUM(C${r0}:C${r1})`, '0', undefined, { total: true }), f(`IF(B${r1 + 1}>=75,"Strong",IF(B${r1 + 1}>=50,"Solid, room to grow","Needs attention"))`, '@', undefined, { total: true }));
  void t;
  g.blank();
  g.add(...h('Finding', 'Type', 'Detail'));
  for (const i of a.items) g.add(i.title, i.tone, i.body);
  return { name: 'Insights', title: 'Insights', subtitle: 'Money-health score and what we noticed.', widths: [44, 14, 12, 70], rows: g.rows };
}

/** Month-by-month mortgage with and without extra payments, all formulas. Renewal rate changes are not modelled here (use the app). */
export function mortgageSheet(a: { balance: number; ratePct: number; variable: boolean; amortYears: number; extraMonthly: number; payment: number }): SheetSpec {
  const g = new Grid();
  g.add(...h('Inputs (edit the yellow cells)', 'Value'));
  const bal = g.add('Balance owing', inp(a.balance));
  const rate = g.add('Interest rate', inp(a.ratePct / 100, FMT_PCT));
  const comp = g.add('Compounds per year (2 fixed, 12 variable)', inp(a.variable ? 12 : 2, '0'));
  const yrs = g.add('Years left to pay off', inp(a.amortYears, '0.00'));
  const ovr = g.add('Your monthly payment (0 = calculate)', inp(a.payment, $));
  const ext = g.add('Extra per month', inp(a.extraMonthly));
  g.blank();
  const n = Math.min(480, Math.max(12, Math.ceil(a.amortYears * 12) + 1));
  const first = g.next + 11; // results header, 8 result rows, blank, schedule header
  const last = first + n - 1;
  const rg = (c: string) => `${c}${first}:${c}${last}`;
  g.add(...h('Results', 'Value'));
  const im = g.add('Monthly interest rate', f(`(1+B${rate}/B${comp})^(B${comp}/12)-1`, '0.0000%'));
  const pm = g.add('Monthly payment', f(`IF(B${ovr}>0,B${ovr},PMT(B${im},ROUND(B${yrs}*12,0),-B${bal}))`, $, undefined, { b: true }));
  g.add('Interest, current plan', f(`SUM(${rg('C')})`));
  g.add('Interest, with extra', f(`SUM(${rg('G')})`));
  g.add('Interest saved', f(`B${g.next - 2}-B${g.next - 1}`, $, undefined, { b: true }));
  g.add('Months to pay off, current plan', f(`COUNTIF(${rg('B')},">0.005")`, '0'));
  g.add('Months to pay off, with extra', f(`COUNTIF(${rg('F')},">0.005")`, '0'));
  g.add('Months saved', f(`B${g.next - 2}-B${g.next - 1}`, '0', undefined, { b: true }));
  g.blank();
  g.add(...h('Month', 'Opening (current)', 'Interest', 'Payment', 'Closing', 'Opening (extra)', 'Interest', 'Payment', 'Closing'));
  for (let i = 1; i <= n; i++) {
    const r = g.next;
    g.add(i, f(i === 1 ? `B${bal}` : `E${r - 1}`), f(`B${r}*$B$${im}`), f(`MIN(B${r}+C${r},$B$${pm})`), f(`B${r}+C${r}-D${r}`),
      f(i === 1 ? `B${bal}` : `I${r - 1}`), f(`F${r}*$B$${im}`), f(`MIN(F${r}+G${r},$B$${pm}+$B$${ext})`), f(`F${r}+G${r}-H${r}`));
  }
  return { name: 'Mortgage', title: 'Mortgage payoff', subtitle: 'Current plan vs extra payments, month by month.', widths: [40, 18, 14, 14, 16, 18, 14, 14, 16], rows: g.rows };
}
