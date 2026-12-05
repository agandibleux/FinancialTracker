import { useState } from 'react';
import { ClipboardCopy, FileSpreadsheet } from 'lucide-react';
import { toast } from '../lib/toast';
import { btnGhost } from './ui';
import type { SheetSpec } from '../lib/excel/sheetExport';

/** Two one-click exports of what's on screen: an .xlsx with live formulas, or tab-separated text to paste into Google Sheets. */
export default function ExportMenu({ build, file }: { build: () => SheetSpec; file: string }) {
  const [busy, setBusy] = useState(false);
  const xlsx = async () => {
    setBusy(true);
    try { const m = await import('../lib/excel/sheetExport'); await m.exportSheets([build()], file); toast('Excel file downloaded'); }
    catch (e) { toast(`Could not export: ${(e as Error).message}`, 'error'); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    try { const m = await import('../lib/excel/sheetExport'); await navigator.clipboard.writeText(m.toTsv(build())); toast('Copied. Paste into Google Sheets (cell A1)'); }
    catch (e) { toast(`Could not copy: ${(e as Error).message}`, 'error'); }
  };
  return (<>
    <button className={btnGhost} disabled={busy} onClick={xlsx}><FileSpreadsheet size={16} />{busy ? 'Preparing…' : 'Excel'}</button>
    <button className={btnGhost} onClick={copy}><ClipboardCopy size={16} />Google Sheets</button>
  </>);
}
