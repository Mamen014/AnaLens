import type { DowntimeEvent, ProductionRecord } from './types';

export interface InvestigationFilters {
  line: string;
  shift: string;
  product: string;
  category: string;
}

export const DEFAULT_INVESTIGATION_FILTERS: InvestigationFilters = {
  line: 'all',
  shift: 'all',
  product: 'all',
  category: 'all',
};

export function filterProductionRows(
  rows: ProductionRecord[],
  filters: InvestigationFilters,
): ProductionRecord[] {
  return rows.filter((row) =>
    (filters.line === 'all' || row.lineId === filters.line) &&
    (filters.shift === 'all' || row.shift === filters.shift) &&
    (filters.product === 'all' || row.productId === filters.product),
  );
}

export function filterDowntimeEvents(
  events: DowntimeEvent[],
  productionRows: ProductionRecord[],
  filters: InvestigationFilters,
): DowntimeEvent[] {
  const recordById = new Map(productionRows.map((row) => [row.id, row]));
  return events.filter((event) => {
    const linkedRecord = event.productionRecordId ? recordById.get(event.productionRecordId) : undefined;
    const line = linkedRecord?.lineId ?? event.lineId;
    const shift = linkedRecord?.shift ?? event.shift;
    const product = linkedRecord?.productId ?? null;
    if (filters.line !== 'all' && line !== filters.line) return false;
    if (filters.shift !== 'all' && shift !== filters.shift) return false;
    if (filters.product !== 'all' && product !== filters.product) return false;
    if (filters.category !== 'all' && event.category !== filters.category) return false;
    return true;
  });
}
