import { useState } from 'react';
import { FileSpreadsheet, Sheet } from 'lucide-react';
import { toast } from '../lib/toast';
import { btnGhost } from './ui';
import { Btn } from './controls';

/** Exports the whole tool (all data, holdings, spending, trends and the analysis pages) as one workbook with live formulas. */
export default function ExportMenu() {
  const [busy, setBusy] = useState(false);
  const run = async (forSheets: boolean) => {
    setBusy(true);
    try {
      const { exportToExcel } = await import('../lib/excel/exportExcel');
      await exportToExcel();
      toast(forSheets ? 'Downloaded. In Google Sheets: File → Import → Upload this file' : 'Excel file downloaded');
    } catch (e) { toast(`Could not export: ${(e as Error).message}`, 'error'); }
    finally { setBusy(false); }
  };
  return (<>
    <Btn variant="secondary" disabled={busy} onClick={() => run(false)}><FileSpreadsheet size={16} />{busy ? 'Preparing…' : 'Export all · Excel'}</Btn>
    <Btn variant="secondary" disabled={busy} onClick={() => run(true)}><Sheet size={16} />Google Sheets</Btn>
  </>);
}
