import Papa from 'papaparse';
import type { ImportedWorkbook } from './types';

const SHEETJS_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

async function loadSheetJs(): Promise<NonNullable<Window['XLSX']>> {
  if (window.XLSX) return window.XLSX;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-sheetjs]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('The Excel parser could not be loaded. Check your internet connection.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = SHEETJS_URL;
    script.async = true;
    script.dataset.sheetjs = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('The Excel parser could not be loaded. Check your internet connection.'));
    document.head.appendChild(script);
  });
  if (!window.XLSX) throw new Error('The Excel parser loaded without exposing its API.');
  return window.XLSX;
}

export async function readUpload(file: File): Promise<ImportedWorkbook> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'csv' || extension === 'txt') {
    const rows = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
      Papa.parse<Record<string, unknown>>(file, {
        header: true,
        skipEmptyLines: 'greedy',
        dynamicTyping: false,
        complete: (result) => {
          if (result.errors.length > 0) {
            const fatal = result.errors.find((error) => error.code !== 'TooFewFields');
            if (fatal) {
              reject(new Error('CSV parsing failed: ' + fatal.message));
              return;
            }
          }
          resolve(result.data);
        },
        error: (error) => reject(new Error(error.message)),
      });
    });
    return { fileName: file.name, sheets: [{ name: file.name, rows }] };
  }

  if (extension === 'xlsx' || extension === 'xls') {
    const xlsx = await loadSheetJs();
    const buffer = await file.arrayBuffer();
    const workbook = xlsx.read(buffer, { type: 'array', cellDates: true });
    const sheets = workbook.SheetNames.map((name) => ({
      name,
      rows: xlsx.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[name], { defval: null, raw: true }),
    }));
    return { fileName: file.name, sheets };
  }

  throw new Error('Unsupported file type. Upload a CSV, XLSX, or XLS file.');
}
