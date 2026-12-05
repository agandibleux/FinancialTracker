import { MONTHS, sum } from '../calc';
import { baseline, buildInsights, categoryAverages, completeMonths, healthScore } from '../freedom';
import { dailyAllowance, forecast, heatmap } from '../lens';
import { enrich } from '../portfolio';
import { monthlyEquivalent, regularPayment } from '../mortgage';
import type { ExportData } from './buildWorkbook';
import { $, f, mortgageSheet, forecastSheet, freedomSheet, h, heatmapSheet, insightsSheet, labSheet, note } from './pageSheets';
import { FMT_NUM, FMT_PCT, Grid, colL, type SheetSpec } from './sheetExport';

const ym = (y: number, m: number) => `${MONTHS[m - 1]} ${String(y).slice(2)}`;
const savedOf = (m: { actual: number | null; predicted: number }) => m.actual ?? m.predicted;

/** Everything else the app shows (categories, cards, ETF exposure, trends, 50/30/20, analysis pages) as formula-driven sheets. */
export function extraSheets(d: ExportData): SheetSpec[] {
  const out: SheetSpec[] = [];
  const acct = new Map(d.accounts.map(a => [a.id, a]));
  const catName = new Map(d.categories.map(c => [c.id, c.name]));

  // categories
  if (d.categories.length) {
    const g = new Grid();
    g.add(...h('Category', 'Kind', 'Parent', 'Counts as living', 'Default amount', 'Archived'));
    for (const c of d.categories) g.add(c.name, c.kind, c.parent_id ? catName.get(c.parent_id) ?? '' : '', c.counts_as_living ? 'yes' : 'no', { v: c.default_amount, fmt: $ }, c.archived ? 'yes' : '');
    out.push({ name: 'Categories', title: 'Categories', subtitle: 'Every spending category and how it is treated.', widths: [30, 12, 24, 16, 16, 10], rows: g.rows });
  }

  // credit cards
  const withCards = d.details.filter(x => x.cards?.length);
  if (d.cards.length && withCards.length) {
    const g = new Grid(), n = d.cards.length;
    g.add(...h('Month', ...d.cards.map(c => c.name), 'Total', 'Counted in expenses'));
    const r0 = g.next;
    for (const x of withCards) {
      const r = g.next, by = new Map((x.cards ?? []).map(c => [c.card_id, c]));
      const counted = sum((x.cards ?? []).filter(c => !c.excluded).map(c => c.amount));
      g.add(ym(x.year, x.month), ...d.cards.map(c => ({ v: by.get(c.id)?.amount ?? 0, fmt: $ })), f(`SUM(B${r}:${colL(n)}${r})`), { v: counted, fmt: $ });
    }
    const r1 = g.next - 1;
    g.add({ v: 'Total', total: true }, ...d.cards.map((_, i) => f(`SUM(${colL(i + 1)}${r0}:${colL(i + 1)}${r1})`, $, undefined, { total: true })), f(`SUM(${colL(n + 1)}${r0}:${colL(n + 1)}${r1})`, $, undefined, { total: true }), f(`SUM(${colL(n + 2)}${r0}:${colL(n + 2)}${r1})`, $, undefined, { total: true }));
    g.blank();
    g.add(...h('Card', 'Credit limit', 'Latest month', 'Used of limit'));
    d.cards.forEach((c, i) => { const r = g.next; g.add(c.name, { v: c.credit_limit, fmt: $ }, f(`${colL(i + 1)}${r1}`), f(`IF(B${r}=0,0,C${r}/B${r})`, FMT_PCT)); });
    out.push({ name: 'Credit cards', title: 'Credit cards', subtitle: 'Card spending per month, tracked on its own.', widths: [24, ...d.cards.map(() => 16), 16, 20], rows: g.rows });
  }

  // ETF detail + look-through exposure
  const rows = enrich(d.holdings);
  if (rows.length) {
    const g = new Grid();
    g.add(...h('Ticker', 'Account', 'Sector', 'Shares', 'Price', 'Value', 'Weight', 'Fee %', 'Yield %', 'USA %', 'Canada %', 'Other geo %', 'Stocks %', 'Bonds %', 'Other class %', 'Price date'));
    const r0 = g.next, rEnd = r0 + rows.length - 1;
    for (const x of rows) {
      const r = g.next, pct = (v: number) => ({ v: (v || 0) / 100, fmt: FMT_PCT });
      g.add(x.ticker, acct.get(x.account_id)?.name ?? '', x.sector, { v: x.shares, fmt: FMT_NUM }, { v: x.price, fmt: $ }, f(`D${r}*E${r}`),
        f(`IF(SUM($F$${r0}:$F$${rEnd})=0,0,F${r}/SUM($F$${r0}:$F$${rEnd}))`, FMT_PCT),
        pct(x.expense_ratio), pct(x.yield_pct), pct(x.usa), pct(x.can), pct(x.other_geo), pct(x.stocks), pct(x.bonds), pct(x.other_cls), x.price_date || '');
    }
    const rg = (c: string) => `${c}${r0}:${c}${rEnd}`;
    g.blank();
    g.add(...h('Portfolio look-through', 'Value'));
    g.add('Total value', f(`SUM(${rg('F')})`, $, undefined, { b: true }));
    g.add('Average fee (value-weighted)', f(`IFERROR(SUMPRODUCT(${rg('F')},${rg('H')})/SUM(${rg('F')}),0)`, '0.000%'));
    g.add('Fees per year', f(`SUMPRODUCT(${rg('F')},${rg('H')})`, $));
    g.add('Average yield (value-weighted)', f(`IFERROR(SUMPRODUCT(${rg('F')},${rg('I')})/SUM(${rg('F')}),0)`, '0.000%'));
    g.add('Income per year', f(`SUMPRODUCT(${rg('F')},${rg('I')})`, $));
    for (const [label, c] of [['USA', 'J'], ['Canada', 'K'], ['Other geography', 'L'], ['Stocks', 'M'], ['Bonds', 'N'], ['Other class', 'O']] as const)
      g.add(`Exposure: ${label}`, f(`IFERROR(SUMPRODUCT(${rg('F')},${rg(c)})/SUM(${rg('F')}),0)`, FMT_PCT));
    out.push({ name: 'ETF exposure', title: 'ETF holdings and look-through', subtitle: 'Edit shares or price and the weights, fees and exposure recalculate.', widths: [12, 22, 16, 11, 12, 15, 10, 9, 9, 9, 10, 11, 10, 10, 12, 12], rows: g.rows });
  }

  // holding history
  if (d.holdingHistory?.length) {
    const g = new Grid();
    g.add(...h('Date', 'Account', 'Ticker', 'Shares', 'Price', 'Avg price', 'Value', 'Gain / loss'));
    for (const x of d.holdingHistory) { const r = g.next; g.add(x.date, acct.get(x.account_id)?.name ?? `#${x.account_id}`, x.ticker, { v: x.shares, fmt: FMT_NUM }, { v: x.price, fmt: $ }, { v: x.avg_price, fmt: $ }, f(`D${r}*E${r}`), f(`D${r}*(E${r}-F${r})`)); }
    out.push({ name: 'Holding history', title: 'Holding history', subtitle: 'Dated snapshots of every position.', widths: [12, 24, 12, 12, 12, 12, 16, 16], rows: g.rows });
  }

  // trends + 50/30/20
  const done = completeMonths(d.months);
  if (done.length) {
    const g = new Grid();
    g.add(...h('Month', 'Income', 'Expenses', 'Saved', 'Savings rate', 'Spending, 3-mo average', 'Saved, 3-mo average', 'Savings rate (bar)'));
    const r0 = g.next;
    for (const m of done) {
      const r = g.next, from = Math.max(r0, r - 2);
      g.add(ym(m.year, m.month), { v: m.income, fmt: $ }, { v: m.expenses, fmt: $ }, { v: savedOf(m), fmt: $ }, f(`IF(B${r}=0,0,D${r}/B${r})`, FMT_PCT), f(`AVERAGE(C${from}:C${r})`), f(`AVERAGE(D${from}:D${r})`), f(`REPT("█",MAX(0,ROUND(E${r}*50,0)))`, '@'));
    }
    const r1 = g.next - 1;
    g.blank();
    g.add('Average savings rate', '', '', '', f(`AVERAGE(E${r0}:E${r1})`, FMT_PCT, undefined, { b: true }));
    g.add(note('Each █ in the last column is 2% of income saved.'));
    out.push({ name: 'Trends', title: 'Trends', subtitle: 'Money in, out and saved, with moving averages.', widths: [12, 16, 16, 16, 14, 22, 20, 40], rows: g.rows, heat: `E${r0}:E${r1}` });

    const b = new Grid();
    b.add('Everyday spending counts as', { v: 'needs', input: true, fmt: '@' }, note('type needs or wants'));
    const t = 4; // the toggle sits on sheet row 4
    b.blank();
    b.add(...h('Month', 'Income', 'Fixed', 'Utilities', 'Everyday', 'One-off', 'Saved', 'Needs', 'Wants', 'Savings', 'Needs %', 'Wants %', 'Savings %', 'Verdict'));
    for (const m of done) {
      const r = b.next, oneOff = m.one_off ?? 0, everyday = Math.max(0, m.variable - oneOff);
      b.add(ym(m.year, m.month), { v: m.income, fmt: $ }, { v: m.fixed, fmt: $ }, { v: m.utility, fmt: $ }, { v: everyday, fmt: $ }, { v: oneOff, fmt: $ }, { v: savedOf(m), fmt: $ },
        f(`C${r}+D${r}+IF($B$${t}="wants",0,E${r})`), f(`F${r}+IF($B$${t}="wants",E${r},0)`), f(`MAX(0,G${r})`),
        f(`IF(B${r}=0,0,H${r}/B${r})`, FMT_PCT), f(`IF(B${r}=0,0,I${r}/B${r})`, FMT_PCT), f(`IF(B${r}=0,0,J${r}/B${r})`, FMT_PCT),
        f(`IF(AND(K${r}<=0.5,L${r}<=0.3,M${r}>=0.2),"on target","off target")`, '@'));
    }
    out.push({ name: '50-30-20', title: '50/30/20 rule', subtitle: 'Needs ≤ 50%, wants ≤ 30%, savings ≥ 20% of income. Flip the yellow cell to move everyday spending between needs and wants.', widths: [12, 14, 12, 12, 12, 12, 12, 12, 12, 12, 10, 10, 11, 14], rows: b.rows });
  }

  // net worth trend
  if (d.history.length) {
    const by = new Map<string, number>();
    for (const x of d.history) by.set(x.date, (by.get(x.date) ?? 0) + x.balance);
    const dates = [...by.keys()].sort();
    const g = new Grid();
    g.add(...h('Date', 'Total balance', 'Change', 'Change %', 'Level (bar)'));
    const r0 = g.next, rEnd = r0 + dates.length - 1;
    dates.forEach((dt, i) => {
      const r = g.next;
      g.add(dt, { v: by.get(dt)!, fmt: $ }, i ? f(`B${r}-B${r - 1}`) : '', i ? f(`IF(B${r - 1}=0,0,C${r}/B${r - 1})`, FMT_PCT) : '', f(`REPT("█",MAX(0,ROUND(B${r}/MAX($B$${r0}:$B$${rEnd})*40,0)))`, '@'));
    });
    g.blank();
    g.add(note('Adds up the balances recorded on each date; an account with no snapshot that day is not included.'));
    out.push({ name: 'Net worth trend', title: 'Net worth over time', subtitle: 'From your recorded account balances.', widths: [14, 18, 16, 12, 44], rows: g.rows });
  }

  // the six analysis pages
  const b = baseline(d.months, d.accounts);
  if (b.months >= 3 && b.spend > 0) {
    out.push(freedomSheet({ invested: b.invested, monthlySpend: b.spend, spendAdj: 0, monthly: b.saved, ret: 5, swr: 4, years: 30, income: b.income, retire: d.retire }));
    const top = categoryAverages(d.months, d.expenses, d.categories).slice(0, 8);
    if (top.length) {
      out.push(labSheet({ cats: top.map(c => ({ name: c.name, avg: c.avg, cut: 10 })), invested: b.invested, saved: b.saved, extra: 0, ret: 5, horizon: 10 }));
    }
    const hm = heatmap(d.months, d.expenses, d.categories, 12);
    if (hm.months.length >= 3 && hm.rows.length) out.push(heatmapSheet({ months: hm.months, rows: hm.rows }));
    const fc = forecast(d.months, 4);
    if (fc.length) {
      const now = new Date(), cur = d.months.find(m => m.year === now.getFullYear() && m.month === now.getMonth() + 1);
      const spent = cur ? cur.expenses - (cur.one_off ?? 0) : 0;
      out.push(forecastSheet({ goal: 20, income: fc[0].income, spent, daysLeft: dailyAllowance(fc[0].income, spent, 20).daysLeft, points: fc }));
    }
    const hs = healthScore(d.months, d.accounts, d.settings?.emergency_months || 3);
    if (hs) out.push(insightsSheet({ score: hs.score, parts: hs.parts, items: buildInsights(d.months, d.expenses, d.categories) }));
  }
  const mg = d.mortgage;
  if (mg && mg.balance > 0) {
    const pay = mg.payment > 0 ? monthlyEquivalent(mg.payment, mg.freq) : monthlyEquivalent(regularPayment(mg.balance, mg.ratePct, mg.variable, mg.amortYears, mg.freq), mg.freq);
    out.push(mortgageSheet({ balance: mg.balance, ratePct: mg.ratePct, variable: mg.variable, amortYears: mg.amortYears, extraMonthly: mg.budget, payment: +pay.toFixed(2) }));
  }
  return out;
}
