import { describe, expect, it } from 'vitest';
import { createDemoDataset } from './engine';
import {
  buildOperationalComparisonReport,
  createOperationalComparison,
  filterComparisonDowntimeEvents,
  filterComparisonProductionRows,
  getDatasetDateBounds,
  summarizeComparisonSide,
} from './comparison';
import type { Dataset, ProductionRecord } from './types';

const dataset = createDemoDataset();

describe('cross-session comparison scopes', () => {
  it('derives the available period from valid production dates', () => {
    expect(getDatasetDateBounds(dataset)).toEqual({ min: '2026-10-01', max: '2026-10-30' });
  });

  it('filters production rows by inclusive date range and line', () => {
    const rows = filterComparisonProductionRows(dataset.productionRows, {
      startDate: '2026-10-01',
      endDate: '2026-10-03',
      lineId: 'Line 02',
      shift: 'all',
      productId: 'all',
    });
    expect(rows).toHaveLength(6);
    expect(rows.every((row) => row.lineId === 'Line 02' && row.date >= '2026-10-01' && row.date <= '2026-10-03')).toBe(true);
  });

  it('filters downtime events independently using their recorded line and date', () => {
    const events = filterComparisonDowntimeEvents(dataset.downtimeEvents, {
      startDate: '2026-10-01',
      endDate: '2026-10-01',
      lineId: 'Line 01',
      shift: 'all',
      productId: 'all',
    });
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.lineId === 'Line 01' && event.date === '2026-10-01')).toBe(true);
  });


  it('supports shift and product matching without assigning unlinked events to a product', () => {
    const scope = {
      startDate: '2026-10-01',
      endDate: '2026-10-01',
      lineId: 'Line 01',
      shift: 'A',
      productId: dataset.productionRows.find((row) => row.date === '2026-10-01' && row.lineId === 'Line 01' && row.shift === 'A')?.productId ?? 'missing',
    };
    const rows = filterComparisonProductionRows(dataset.productionRows, scope);
    const events = filterComparisonDowntimeEvents(dataset.downtimeEvents, scope, dataset.productionRows);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.shift === 'A' && row.productId === scope.productId)).toBe(true);
    expect(events.every((event) => event.shift === 'A')).toBe(true);
    const unmatched = { ...dataset.downtimeEvents[0], id: 'unlinked-product', productionRecordId: null, linkStatus: 'unmatched' as const };
    expect(filterComparisonDowntimeEvents([unmatched], scope, dataset.productionRows)).toHaveLength(0);
  });

  it('does not create downtime minutes when no event rows exist', () => {
    const result = summarizeComparisonSide({
      label: 'Baseline',
      dataset: { ...dataset, downtimeEvents: [] },
      scope: { startDate: '2026-10-01', endDate: '2026-10-30', lineId: 'all', shift: 'all', productId: 'all' },
    });
    expect(result.downtimeMinutes).toBe(0);
    expect(result.downtimeMinutesPer100PlannedHours).toBeNull();
    expect(result.eventCount).toBe(0);
  });

  it('reports event loss intensity separately from production availability', () => {
    const side = summarizeComparisonSide({
      label: 'Baseline',
      dataset,
      scope: { startDate: '2026-10-01', endDate: '2026-10-01', lineId: 'Line 01', shift: 'all', productId: 'all' },
    });
    const selectedRows = dataset.productionRows.filter((row) => row.date === '2026-10-01' && row.lineId === 'Line 01');
    const selectedEvents = dataset.downtimeEvents.filter((event) => event.date === '2026-10-01' && event.lineId === 'Line 01');
    expect(side.recordCount).toBe(selectedRows.length);
    expect(side.eventCount).toBe(selectedEvents.length);
    expect(side.kpis.plannedMinutes).toBe(selectedRows.reduce((sum, row) => sum + (row.plannedMinutes ?? 0), 0));
    expect(side.downtimeMinutes).toBe(selectedEvents.reduce((sum, event) => sum + event.durationMinutes, 0));
  });

  it('calculates KPI differences in percentage points and handles unavailable metrics', () => {
    const before = { ...dataset, productionRows: dataset.productionRows.slice(0, 6), downtimeEvents: [] };
    const changedRows: ProductionRecord[] = before.productionRows.map((row) => ({
      ...row,
      operatingMinutes: Math.min(row.plannedMinutes ?? 0, (row.operatingMinutes ?? 0) + 20),
      totalOutput: Math.floor((row.totalOutput ?? 0) * 1.1),
      goodOutput: Math.floor((row.goodOutput ?? 0) * 1.1),
      rejectedOutput: Math.floor((row.rejectedOutput ?? 0) * 1.1),
    }));
    const after: Dataset = { ...before, productionRows: changedRows };
    const result = createOperationalComparison(
      { label: 'Before', dataset: before, scope: { startDate: '2026-10-01', endDate: '2026-10-01', lineId: 'all', shift: 'all', productId: 'all' } },
      { label: 'After', dataset: after, scope: { startDate: '2026-10-01', endDate: '2026-10-01', lineId: 'all', shift: 'all', productId: 'all' } },
    );
    const availability = result.metrics.find((metric) => metric.key === 'availability');
    expect(availability?.deltaPercentagePoints).toBeGreaterThan(0);
    expect(result.metrics.find((metric) => metric.key === 'oee')?.deltaPercentagePoints).toBeGreaterThan(0);

    const missing = { ...after, productionRows: after.productionRows.map((row) => ({ ...row, idealCycleTimeSeconds: null })) };
    const unavailable = createOperationalComparison(
      { label: 'Before', dataset: missing, scope: { startDate: '2026-10-01', endDate: '2026-10-01', lineId: 'all', shift: 'all', productId: 'all' } },
      { label: 'After', dataset: missing, scope: { startDate: '2026-10-01', endDate: '2026-10-01', lineId: 'all', shift: 'all', productId: 'all' } },
    );
    expect(unavailable.metrics.find((metric) => metric.key === 'oee')?.deltaPercentagePoints).toBeNull();
    expect(unavailable.metrics.find((metric) => metric.key === 'oee')?.status).toBe('unavailable');
  });

  it('keeps zero-baseline category changes defined without inventing a percent change', () => {
    const before: Dataset = { ...dataset, downtimeEvents: [] };
    const after: Dataset = {
      ...dataset,
      downtimeEvents: dataset.downtimeEvents.filter((event) => event.category === 'Equipment'),
    };
    const result = createOperationalComparison(
      { label: 'Before', dataset: before, scope: { startDate: '2026-10-01', endDate: '2026-10-30', lineId: 'all', shift: 'all', productId: 'all' } },
      { label: 'After', dataset: after, scope: { startDate: '2026-10-01', endDate: '2026-10-30', lineId: 'all', shift: 'all', productId: 'all' } },
    );
    const equipment = result.downtimeCategories.find((item) => item.category === 'Equipment');
    expect(equipment?.baselineMinutes).toBe(0);
    expect(equipment?.comparisonMinutes).toBeGreaterThan(0);
    expect(equipment?.relativeChangePercent).toBeNull();
  });


  it('reports relative downtime change when the baseline contains recorded loss', () => {
    const equipmentEvents = dataset.downtimeEvents.filter((event) => event.category === 'Equipment');
    const baseline: Dataset = { ...dataset, downtimeEvents: equipmentEvents };
    const comparison: Dataset = {
      ...dataset,
      downtimeEvents: equipmentEvents.map((event) => ({ ...event, durationMinutes: event.durationMinutes / 2 })),
    };
    const scope = { startDate: '2026-10-01', endDate: '2026-10-30', lineId: 'all', shift: 'all', productId: 'all' };
    const result = createOperationalComparison(
      { label: 'Before', dataset: baseline, scope },
      { label: 'After', dataset: comparison, scope },
    );
    const equipment = result.downtimeCategories.find((item) => item.category === 'Equipment');
    expect(equipment?.relativeChangePercent).toBeCloseTo(-50, 5);
    const report = buildOperationalComparisonReport(result, 'Equipment maintenance', 'Bearing replacement');
    expect(report).toContain('Change %');
    expect(report).toContain('-50.0%');
  });

  it('escapes user-provided initiative details in the downloadable report', () => {
    const result = createOperationalComparison(
      { label: 'Before', dataset, scope: { startDate: '2026-10-01', endDate: '2026-10-10', lineId: 'all', shift: 'all', productId: 'all' } },
      { label: 'After', dataset, scope: { startDate: '2026-10-11', endDate: '2026-10-20', lineId: 'all', shift: 'all', productId: 'all' } },
    );
    const report = buildOperationalComparisonReport(result, '<script>alert(1)</script>', 'changed process & layout');
    expect(report).not.toContain('<script>alert(1)</script>');
    expect(report).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(report).toContain('descriptive comparison');
  });
});
