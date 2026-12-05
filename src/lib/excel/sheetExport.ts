import type { Workbook } from 'exceljs';
import { downloadBlob } from '../../local/download';
import { C, FMT, align, border, fill, font } from './theme';

/** A cell: plain value, or an object adding a formula (`f`, no leading "="), number format and style. */
export type Cell = string | number | null | { v?: string | number | null; f?: string; fmt?: string; b?: boolean; input?: boolean; head?: boolean; note?: boolean; total?: boolean };
export interface SheetSpec {
  name: string; title: string; subtitle: string; widths: number[]; rows: Cell[][];
  /** A1 range that gets a white-to-amber colour scale */ heat?: string;
}
export const FMT_PCT = '0.00%';
export const FMT_NUM = '#,##0.00';

/** Rows start at sheet row 4; `add` returns the sheet row number so formulas can refer to it. */
export class Grid {
  rows: Cell[][] = [];
  add(...cells: Cell[]) { this.rows.push(cells); return this.rows.length + 3; }
  blank() { return this.add(); }
  get next() { return this.rows.length + 4; }
}
export const col = (i: number) => String.fromCharCode(65 + i); // 0 -> A (specs stay under 26 columns... except heatmap, see colL)
export const colL = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : colL(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

const norm = (c: Cell) => (c !== null && typeof c === 'object' ? c : { v: c });

export function renderSheet(wb: Workbook, s: SheetSpec) {
  const ws = wb.addWorksheet(s.name.slice(0, 31), { properties: { tabColor: { argb: C.accent } } });
  const span = Math.max(s.widths.length, 2);
  ws.mergeCells(1, 1, 1, span); ws.mergeCells(2, 1, 2, span);
  const t = ws.getCell(1, 1); t.value = s.title; t.font = font({ size: 18, bold: true, color: { argb: C.white } }); t.fill = fill(C.ink); t.alignment = align('left');
  const sub = ws.getCell(2, 1); sub.value = s.subtitle; sub.font = font({ size: 10, italic: true, color: { argb: C.muted } }); sub.fill = fill(C.accentSoft); sub.alignment = align('left');
  ws.getRow(1).height = 30; ws.getRow(2).height = 18;
  s.widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  s.rows.forEach((r, ri) => r.forEach((raw, ci) => {
    if (raw === undefined || raw === null || (typeof raw === 'object' && raw.v == null && !raw.f)) return;
    const c = norm(raw), cell = ws.getCell(ri + 4, ci + 1);
    cell.value = c.f ? { formula: c.f, result: (c.v ?? undefined) as never } : (c.v ?? null) as never;
    if (c.fmt) cell.numFmt = c.fmt;
    const isNum = c.f != null || typeof c.v === 'number';
    cell.alignment = align(isNum ? 'right' : 'left');
    if (c.head) { cell.font = font({ bold: true, color: { argb: C.white } }); cell.fill = fill(C.accent); cell.border = border; cell.alignment = { ...align(isNum ? 'right' : 'left'), wrapText: true }; }
    else if (c.input) { cell.font = font({ bold: true, color: { argb: 'FF1F4E9C' } }); cell.fill = fill('FFFFF3CD'); cell.border = border; }
    else if (c.total) { cell.font = font({ bold: true }); cell.fill = fill(C.accentSoft); cell.border = border; }
    else if (c.note) cell.font = font({ italic: true, size: 10, color: { argb: C.muted } });
    else { cell.font = font({ bold: c.b }); if (c.f || typeof c.v === 'number' || (ci === 0 && c.v != null)) cell.border = border; }
  }));
  if (s.heat) ws.addConditionalFormatting({ ref: s.heat, rules: [{ type: 'colorScale', priority: 1, cfvo: [{ type: 'min' }, { type: 'max' }], color: [{ argb: 'FFFFFFFF' }, { argb: 'FFE3A21A' }] }] });
  ws.views = [{ showGridLines: false }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

export async function exportSheets(specs: SheetSpec[], file: string) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Financial Planner';
  wb.calcProperties.fullCalcOnLoad = true; // Excel/Sheets recompute every formula when opened
  specs.forEach(s => renderSheet(wb, s));
  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${file}-${new Date().toLocaleDateString('en-CA')}.xlsx`);
}

/** Tab-separated text: pasting it into Google Sheets keeps the formulas live. */
export function toTsv(s: SheetSpec): string {
  const esc = (x: string) => x.replace(/[\t\r\n]+/g, ' ');
  const lines = [[s.title], [s.subtitle], []].concat(s.rows.map(r => r.map(raw => {
    const c = norm(raw as Cell);
    return c.f ? `=${c.f}` : c.v == null ? '' : String(c.v);
  })));
  return lines.map(l => l.map(esc).join('\t')).join('\n');
}
void FMT;
