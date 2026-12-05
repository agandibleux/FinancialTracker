import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { buildWorkbook, type ExportData } from './buildWorkbook';

const data: ExportData = {
  people: [{ id: 1, name: 'Alex' }],
  categories: [{ id: 1, name: 'Rent', kind: 'utility', parent_id: null, counts_as_living: 1, default_amount: 0, archived: 0 }],
  months: [
    { year: 2026, month: 1, note: 'ok', income: 5000, expenses: 3000, fixed: 1000, utility: 1500, variable: 500, living: 2800, predicted: 2000, actual: 1800, to_cash: 800, to_investments: 1000 },
    { year: 2026, month: 2, note: '', income: 5000, expenses: 3200, fixed: 1000, utility: 1500, variable: 700, living: 3000, predicted: 1800, actual: null, to_cash: 0, to_investments: 0 },
  ],
  details: [{ year: 2026, month: 1, note: '', income: [{ person_id: 1, source: 'Salary', amount: 5000 }], expenses: [{ category_id: 1, amount: 1500 }], savings: null }],
  expenses: [{ year: 2026, month: 1, category_id: 1, amount: 1500 }],
  accounts: [{ id: 1, person_id: 1, type: 'TFSA', name: 'TFSA main', balance: 10000 }],
  history: [{ account_id: 1, date: '2026-01-31', balance: 9500 }],
  holdings: [{ account_id: 1, ticker: 'VEQT', quote_symbol: 'VEQT.TO', info: '', sector: 'ETF', expense_ratio: 0.2, yield_pct: 2, shares: 10, avg_price: 30, price: 35, prev_close: 34, price_date: '', target_pct: 50, usa: 0, can: 0, other_geo: 0, stocks: 100, bonds: 0, other_cls: 0 }],
  rooms: [{ person_id: 1, account_type: 'TFSA', year: 2026, room: 7000, contributed: 2000 }],
  wealth: [{ year: 2026, start_wealth: 50000, return_pct: 6, monthly_contribution: 500, actual_end: null }],
  deposits: [{ year: 2026, month: 1, account_id: 1, amount: 1000 }],
  cards: [], settings: { emergency_months: 3, ratios: [{ account: 'TFSA', pct: 100 }] },
};

describe('buildWorkbook', () => {
  it('builds a styled workbook that survives a round trip', async () => {
    const buf = await buildWorkbook(data, ExcelJS).xlsx.writeBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as ArrayBuffer);
    expect(wb.worksheets.map(w => w.name)).toEqual(['Summary', 'Monthly', 'Income', 'Expenses', 'Investments', 'Account history', 'Holdings', 'Contribution room', 'Projection', 'Categories', 'ETF exposure', 'Trends', '50-30-20', 'Net worth trend', 'About']);
    const m = wb.getWorksheet('Monthly')!;
    expect(m.getCell('A4').font?.bold).toBe(true);
    expect(typeof m.getCell('B5').value).toBe('number');
    expect(m.getCell('B7').value).toMatchObject({ formula: 'SUM(B5:B6)' });
    expect(m.views[0]).toMatchObject({ state: 'frozen', ySplit: 4 });
  });

  it('does not crash on an empty database', async () => {
    const empty: ExportData = { ...data, months: [], details: [], expenses: [], accounts: [], history: [], holdings: [], rooms: [], wealth: [], deposits: [] };
    await expect(buildWorkbook(empty, ExcelJS).xlsx.writeBuffer()).resolves.toBeTruthy();
  });

  it('full export: every formula in every sheet points at a filled cell, analysis pages included', async () => {
    const months = Array.from({ length: 9 }, (_, i) => ({ year: 2026, month: i + 1, note: '', income: 6000, expenses: 3500 + i * 50, fixed: 1500, utility: 400, variable: 1600 + i * 50, living: 2000, one_off: 100, predicted: 2500 - i * 50, actual: null, to_cash: 0, to_investments: 0 }));
    const rich: ExportData = {
      ...data, months,
      details: months.map(m => ({ year: m.year, month: m.month, note: '', income: [], expenses: [], savings: null, cards: [{ card_id: 1, amount: 200, excluded: 0 }] })),
      categories: [...data.categories, { id: 2, name: 'Food', kind: 'variable', parent_id: null, counts_as_living: 1, default_amount: 0, archived: 0 }],
      expenses: months.flatMap(m => [{ year: m.year, month: m.month, category_id: 1, amount: 1500 }, { year: m.year, month: m.month, category_id: 2, amount: 600 + m.month * 10 }]),
      cards: [{ id: 1, name: 'Visa', credit_limit: 5000 }],
      accounts: [{ id: 1, person_id: 1, type: 'TFSA', name: 'TFSA main', balance: 40000 }, { id: 2, person_id: 1, type: 'CASH', name: 'Savings', balance: 9000 }],
      history: [{ account_id: 1, date: '2026-01-31', balance: 30000 }, { account_id: 1, date: '2026-02-28', balance: 32000 }],
      retire: { age: 36.5, retireAge: 55 },
      mortgage: { balance: 400000, ratePct: 5, variable: false, amortYears: 25, termYears: 5, renewalPct: 5, freq: 'monthly', payment: 0, originalPrincipal: 450000, privilegePct: 15, budget: 500, investReturn: 6 },
      holdingHistory: [{ account_id: 1, date: '2026-01-31', ticker: 'VEQT', shares: 10, price: 30, avg_price: 28 }],
    };
    const buf = await buildWorkbook(rich, ExcelJS).xlsx.writeBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as ArrayBuffer);
    const names = wb.worksheets.map(w => w.name);
    for (const n of ['Credit cards', 'Holding history', 'Freedom clock', 'What-if lab', 'Heatmap', 'Mortgage', 'Crystal ball', 'Insights']) expect(names).toContain(n);
    let formulas = 0;
    for (const ws of wb.worksheets) ws.eachRow(row => row.eachCell(cell => {
      const v = cell.value as { formula?: string } | null;
      if (!v || typeof v !== 'object' || !('formula' in v) || !v.formula) return;
      formulas++;
      for (const m of v.formula.replace(/"[^"]*"/g, '').replace(/\$?[A-Z]{1,2}\$?\d+:\$?[A-Z]{1,2}\$?\d+/g, '').matchAll(/\$?([A-Z]{1,2})\$?(\d+)/g))
        expect(ws.getCell(`${m[1]}${m[2]}`).value, `${ws.name}: ${v.formula} -> ${m[1]}${m[2]} is empty`).not.toBeNull();
    }));
    expect(formulas).toBeGreaterThan(100);
  });
});
