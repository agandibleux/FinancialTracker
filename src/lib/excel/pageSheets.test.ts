import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { renderSheet, toTsv, type SheetSpec } from './sheetExport';
import { forecastSheet, freedomSheet, heatmapSheet, insightsSheet, labSheet } from './pageSheets';

const months = Array.from({ length: 14 }, (_, i) => ({ year: 2025 + Math.floor(i / 12), month: (i % 12) + 1 }));
const specs: SheetSpec[] = [
  freedomSheet({ invested: 50000, monthlySpend: 3000, spendAdj: 0, monthly: 1000, ret: 5, swr: 4, years: 10 }),
  labSheet({ cats: [{ name: 'Food', avg: 800, cut: 10 }, { name: 'Fun', avg: 300, cut: 0 }], invested: 50000, saved: 1000, extra: 100, ret: 5, horizon: 5 }),
  heatmapSheet({ months, rows: [{ name: 'Food', cells: months.map(() => 100) }, { name: 'Fun', cells: months.map((_, i) => i * 10) }] }),
  forecastSheet({ goal: 20, income: 6000, spent: 1000, daysLeft: 10, points: [{ year: 2026, month: 6, expenses: 3000, low: 2800, high: 3200, income: 6000 }] }),
  insightsSheet({ score: 70, parts: [{ label: 'A', value: 20, max: 25, hint: 'x' }, { label: 'B', value: 50, max: 25, hint: 'y' }], items: [{ tone: 'good', title: 't', body: 'b' }] }),
];

describe('page sheet exports', () => {
  it.each(specs.map(s => [s.name, s] as const))('%s: every formula only points at filled cells', (_n, spec) => {
    const wb = new ExcelJS.Workbook();
    renderSheet(wb, spec);
    const ws = wb.worksheets[0];
    let formulas = 0;
    ws.eachRow(row => row.eachCell(cell => {
      const v = cell.value as { formula?: string } | null;
      if (!v || typeof v !== 'object' || !('formula' in v) || !v.formula) return;
      formulas++;
      const text = v.formula.replace(/"[^"]*"/g, '');
      for (const m of text.matchAll(/\$?([A-Z]{1,2})\$?(\d+)(?::\$?([A-Z]{1,2})\$?(\d+))?/g)) {
        const ref = ws.getCell(`${m[1]}${m[2]}`);
        expect(ref.value, `${v.formula} -> ${m[1]}${m[2]} is empty`).not.toBeNull();
      }
    }));
    expect(formulas).toBeGreaterThan(0);
  });
  it('tsv keeps formulas with a leading =', () => {
    const t = toTsv(specs[0]);
    expect(t).toContain('=B');
    expect(t.split('\n')[0]).toBe('Freedom clock');
  });
});

import { mortgageSheet } from './pageSheets';
describe('mortgage sheet', () => {
  it('schedule ranges start exactly at month 1 and match the engine', async () => {
    const spec = mortgageSheet({ balance: 500000, ratePct: 5, variable: false, amortYears: 25, extraMonthly: 500, payment: 2908.02 });
    const wb = new ExcelJS.Workbook(); renderSheet(wb, spec);
    const ws = wb.worksheets[0];
    let first = 0;
    ws.eachRow((row, n) => { if (row.getCell(1).value === 1 && !first) first = n; });
    const cell = (r: number, c: string) => (ws.getCell(`${c}${r}`).value as { formula: string }).formula;
    expect(cell(first, 'B')).toMatch(/^B\d+$/);
    const sumRow = [...Array(30).keys()].map(i => i + 4).find(r => String(ws.getCell(`A${r}`).value).startsWith('Interest, current'))!;
    expect(cell(sumRow, 'B')).toBe(`SUM(C${first}:C${first + 300})`);
  });
});
