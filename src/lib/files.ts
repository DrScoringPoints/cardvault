import { parseCsv } from './csv';
import type { RawSheet } from './importer';

/** Google's CSV download names look like "Workbook - Tab name.csv"; keep the tab part. */
export const tabNameFromFile = (file: string) => file.replace(/\.csv$/i, '').split(' - ').slice(-1)[0].trim();

export async function readFiles(files: File[]): Promise<RawSheet[]> {
  const sheets: RawSheet[] = [];
  for (const f of files) {
    if (/\.xlsx$/i.test(f.name)) {
      const { default: readXlsx } = await import('read-excel-file/browser');
      const res = await readXlsx(f);
      for (const s of res) sheets.push({ name: s.sheet, rows: s.data as RawSheet['rows'] });
    } else if (/\.csv$/i.test(f.name) || f.type.includes('csv') || f.type.startsWith('text/')) {
      sheets.push({ name: tabNameFromFile(f.name), rows: parseCsv(await f.text()) });
    } else {
      throw new Error(`Unsupported file "${f.name}". Use .csv or .xlsx exports.`);
    }
  }
  return sheets;
}
