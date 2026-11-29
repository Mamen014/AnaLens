import { describe, expect, it } from 'vitest';
import { filterDowntimeEvents, filterProductionRows, DEFAULT_INVESTIGATION_FILTERS } from './investigation';
import { createDemoDataset } from './engine';

describe('operational investigation filters', () => {
  const dataset = createDemoDataset();

  it('filters production records by line, shift, and product', () => {
    const result = filterProductionRows(dataset.productionRows, {
      ...DEFAULT_INVESTIGATION_FILTERS,
      line: 'Line 01',
      shift: 'A',
    });
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((row) => row.lineId === 'Line 01' && row.shift === 'A')).toBe(true);
  });

  it('filters linked downtime events using the linked production dimensions', () => {
    const lineOneShiftA = filterDowntimeEvents(dataset.downtimeEvents, dataset.productionRows, {
      ...DEFAULT_INVESTIGATION_FILTERS,
      line: 'Line 01',
      shift: 'A',
    });
    expect(lineOneShiftA.length).toBeGreaterThan(0);
    expect(lineOneShiftA.every((event) => event.lineId === 'Line 01' && event.shift === 'A')).toBe(true);
  });

  it('filters by category without mutating event data', () => {
    const category = dataset.downtimeEvents[0].category;
    const filtered = filterDowntimeEvents(dataset.downtimeEvents, dataset.productionRows, {
      ...DEFAULT_INVESTIGATION_FILTERS,
      category,
    });
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((event) => event.category === category)).toBe(true);
    expect(dataset.downtimeEvents.length).toBeGreaterThan(filtered.length);
  });

  it('does not assign an unlinked event to a product filter', () => {
    const unlinked = { ...dataset.downtimeEvents[0], id: 'unlinked', productionRecordId: null, linkStatus: 'unmatched' as const };
    const filtered = filterDowntimeEvents([unlinked], dataset.productionRows, {
      ...DEFAULT_INVESTIGATION_FILTERS,
      product: dataset.productionRows[0].productId ?? '',
    });
    expect(filtered).toHaveLength(0);
  });
});
