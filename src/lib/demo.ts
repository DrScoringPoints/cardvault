import { parseCsv } from './csv';
import { importSheets, type RawSheet } from './importer';
import alpha from '../../samples/demo-set-alpha.csv?raw';
import beta from '../../samples/demo-set-beta.csv?raw';
import binder from '../../samples/demo-binder.csv?raw';
import trunks from '../../samples/demo-trunks.csv?raw';

/** Made-up sample data (no real cards) so the app can be tried without importing anything. */
export function demoImport() {
  const sheets: RawSheet[] = [
    { name: 'Demo Set Alpha', rows: parseCsv(alpha) },
    { name: 'Demo Set Beta', rows: parseCsv(beta) },
    { name: 'Demo Binder (A-Z)', rows: parseCsv(binder) },
    { name: 'Trunks', rows: parseCsv(trunks) },
  ];
  return importSheets(sheets);
}
