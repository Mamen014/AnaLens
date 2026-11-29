import { describe, expect, it } from 'vitest';
import { calculateKpis, createDemoDataset, normalizeDowntimeEvents, normalizeRows, suggestColumnMapping, suggestDowntimeColumnMapping, validateDataset } from './engine';
import type { FieldKey, ProductionRecord } from './types';

describe('AnaLens manufacturing data engine', () => {
  it('creates a repeatable demo with separate production and downtime grains', () => {
    const dataset = createDemoDataset();
    expect(dataset.productionRows).toHaveLength(180);
    expect(dataset.downtimeEvents.length).toBeGreaterThan(180);
    expect(dataset.downtimeEvents.reduce((sum, event) => sum + event.durationMinutes, 0)).toBe(
      dataset.productionRows.reduce((sum, row) => sum + (row.plannedMinutes ?? 0) - (row.operatingMinutes ?? 0), 0),
    );
  });

  it('calculates OEE from availability, performance, and quality', () => {
    const dataset = createDemoDataset();
    const result = calculateKpis(dataset.productionRows);
    expect(result.oee.value).not.toBeNull();
    expect(result.oee.status).toBe('calculated');
    expect(result.oee.value).toBeCloseTo((result.availability.value ?? 0) * (result.performance.value ?? 0) * (result.quality.value ?? 0), 8);
  });

  it('does not calculate performance or OEE when ideal cycle time is missing', () => {
    const dataset = createDemoDataset();
    const rows = dataset.productionRows.map((row) => ({ ...row, idealCycleTimeSeconds: null }));
    const result = calculateKpis(rows);
    expect(result.performance.status).toBe('unavailable');
    expect(result.oee.status).toBe('unavailable');
  });

  it('does not silently map an ambiguous generic output column', () => {
    const suggestions = suggestColumnMapping(['Date', 'Line', 'Output']);
    const total = suggestions.find((item) => item.key === 'totalOutput');
    const good = suggestions.find((item) => item.key === 'goodOutput');
    expect(total?.column).toBeNull();
    expect(good?.column).toBeNull();
    expect(total?.confidence).toBe('ambiguous');
  });

  it('normalizes localized decimal and thousands separators', () => {
    const suggestions: Partial<Record<FieldKey, string>> = {
      date: 'Tanggal', lineId: 'Lini', plannedMinutes: 'Planned min',
      operatingMinutes: 'Operating min', totalOutput: 'Total output', goodOutput: 'Good output',
    };
    const normalized = normalizeRows([{
      Tanggal: '2026-11-01', Lini: 'Line A', 'Planned min': '450', 'Operating min': '420',
      'Total output': '1.234', 'Good output': '1.210',
    }], suggestions);
    expect(normalized[0].totalOutput).toBe(1234);
    expect(normalized[0].goodOutput).toBe(1210);
  });

  it('reports invalid output ranges and missing engineering inputs', () => {
    const dataset = createDemoDataset();
    const rows = dataset.productionRows.map((row, index) => index === 0 ? { ...row, goodOutput: (row.totalOutput ?? 0) + 1, idealCycleTimeSeconds: null } : row);
    const issues = validateDataset({ ...dataset, productionRows: rows });
    expect(issues.some((issue) => issue.code === 'GOOD_EXCEEDS_TOTAL')).toBe(true);
    expect(issues.some((issue) => issue.code === 'MISSING_IDEAL_CYCLE_TIME')).toBe(true);
  });

  it('links downtime events by date, line, and mapped shift without confusing shifts', () => {
    const productionRows: ProductionRecord[] = [
      { id: 'shift-a', sourceRecordId: null, date: '2026-10-01', shift: 'A', lineId: 'Line 1', productId: 'P-1', plannedMinutes: 480, operatingMinutes: 450, totalOutput: 100, goodOutput: 98, rejectedOutput: 2, idealCycleTimeSeconds: 20, plannedOutput: 110, sourceRow: 2 },
      { id: 'shift-b', sourceRecordId: null, date: '2026-10-01', shift: 'B', lineId: 'Line 1', productId: 'P-1', plannedMinutes: 480, operatingMinutes: 440, totalOutput: 95, goodOutput: 94, rejectedOutput: 1, idealCycleTimeSeconds: 20, plannedOutput: 110, sourceRow: 3 },
    ];
    const rows = [{ Date: '01/10/2026', Line: 'Line 1', Shift: 'A', Reason: 'Equipment', Duration: '30' }];
    const mapping = { eventDate: 'Date', eventLineId: 'Line', eventShift: 'Shift', category: 'Reason', durationMinutes: 'Duration' } as const;
    const result = normalizeDowntimeEvents(rows, mapping, productionRows);
    expect(result.matched).toBe(1);
    expect(result.events[0].productionRecordId).toBe('shift-a');
    expect(result.events[0].date).toBe('2026-10-01');
    expect(result.events[0].linkStatus).toBe('matched');
  });

  it('marks events ambiguous instead of arbitrarily linking when multiple shifts match', () => {
    const productionRows: ProductionRecord[] = [
      { id: 'shift-a', sourceRecordId: null, date: '2026-10-01', shift: 'A', lineId: 'Line 1', productId: 'P-1', plannedMinutes: 480, operatingMinutes: 450, totalOutput: 100, goodOutput: 98, rejectedOutput: 2, idealCycleTimeSeconds: 20, plannedOutput: 110, sourceRow: 2 },
      { id: 'shift-b', sourceRecordId: null, date: '2026-10-01', shift: 'B', lineId: 'Line 1', productId: 'P-1', plannedMinutes: 480, operatingMinutes: 440, totalOutput: 95, goodOutput: 94, rejectedOutput: 1, idealCycleTimeSeconds: 20, plannedOutput: 110, sourceRow: 3 },
    ];
    const mapping = { eventDate: 'Date', eventLineId: 'Line', category: 'Reason', durationMinutes: 'Duration' } as const;
    const result = normalizeDowntimeEvents([{ Date: '2026-10-01', Line: 'Line 1', Reason: 'Equipment', Duration: '12' }], mapping, productionRows);
    expect(result.ambiguous).toBe(1);
    expect(result.events[0].productionRecordId).toBeNull();
    expect(result.events[0].linkStatus).toBe('ambiguous');
  });

  it('uses a shared source record ID as the preferred event join key', () => {
    const productionRows: ProductionRecord[] = [
      { id: 'row-1', sourceRecordId: 'SRC-001', date: '2026-10-01', shift: 'A', lineId: 'Line 1', productId: 'P-1', plannedMinutes: 480, operatingMinutes: 450, totalOutput: 100, goodOutput: 98, rejectedOutput: 2, idealCycleTimeSeconds: 20, plannedOutput: 110, sourceRow: 2 },
    ];
    const mapping = { eventDate: 'Date', eventLineId: 'Line', sourceRecordId: 'Record ID', category: 'Reason', durationMinutes: 'Duration' } as const;
    const result = normalizeDowntimeEvents([{ Date: '2026-10-01', Line: 'Other line', 'Record ID': 'src-001', Reason: 'Material', Duration: '10' }], mapping, productionRows);
    expect(result.matched).toBe(1);
    expect(result.events[0].productionRecordId).toBe('row-1');
  });

  it('does not invent a production link for unmatched event records', () => {
    const productionRows: ProductionRecord[] = [
      { id: 'row-1', sourceRecordId: null, date: '2026-10-01', shift: 'A', lineId: 'Line 1', productId: 'P-1', plannedMinutes: 480, operatingMinutes: 450, totalOutput: 100, goodOutput: 98, rejectedOutput: 2, idealCycleTimeSeconds: 20, plannedOutput: 110, sourceRow: 2 },
    ];
    const mapping = { eventDate: 'Date', eventLineId: 'Line', eventShift: 'Shift', category: 'Reason', durationMinutes: 'Duration' } as const;
    const result = normalizeDowntimeEvents([{ Date: '2026-10-02', Line: 'Line 1', Shift: 'A', Reason: 'Equipment', Duration: '15' }], mapping, productionRows);
    expect(result.unmatched).toBe(1);
    expect(result.events[0].productionRecordId).toBeNull();
    expect(result.events[0].linkStatus).toBe('unmatched');
  });

  it('does not flag a missing event list as a reconciliation mismatch for an unlinked production row', () => {
    const demo = createDemoDataset();
    const productionRows = demo.productionRows.slice(0, 2);
    const linkedEvent = { ...demo.downtimeEvents.find((event) => event.productionRecordId === productionRows[0].id)!, sourceRow: 2 };
    const issues = validateDataset({ ...demo, productionRows, downtimeEvents: [linkedEvent] });
    expect(issues.some((issue) => issue.code === 'DOWNTIME_TOTAL_MISMATCH' && issue.row === productionRows[1].sourceRow)).toBe(false);
  });

  it('suggests common downtime columns without forcing optional matching fields', () => {
    const suggestions = suggestDowntimeColumnMapping(['Event Date', 'Production Line', 'Stop Reason', 'Duration min']);
    expect(suggestions.find((item) => item.key === 'eventDate')?.column).toBe('Event Date');
    expect(suggestions.find((item) => item.key === 'eventLineId')?.column).toBe('Production Line');
    expect(suggestions.find((item) => item.key === 'category')?.column).toBe('Stop Reason');
    expect(suggestions.find((item) => item.key === 'durationMinutes')?.column).toBe('Duration min');
  });


  it('flags dimension conflicts when an explicit source ID links otherwise inconsistent event data', () => {
    const demo = createDemoDataset();
    const production = demo.productionRows[0];
    const event = {
      id: 'joined-event',
      productionRecordId: production.id,
      date: '2026-10-30',
      lineId: 'Different line',
      shift: 'Z',
      category: 'Equipment',
      durationMinutes: 5,
      startTime: null,
      sourceRow: 42,
      linkStatus: 'matched' as const,
    };
    const issues = validateDataset({ ...demo, productionRows: [production], downtimeEvents: [event] });
    expect(issues.some((issue) => issue.code === 'DOWNTIME_LINK_DATE_MISMATCH' && issue.row === 42)).toBe(true);
    expect(issues.some((issue) => issue.code === 'DOWNTIME_LINK_LINE_MISMATCH' && issue.row === 42)).toBe(true);
    expect(issues.some((issue) => issue.code === 'DOWNTIME_LINK_SHIFT_MISMATCH' && issue.row === 42)).toBe(true);
  });


  it('does not guess minute units from generic time headers', () => {
    const suggestions = suggestColumnMapping([
      'Date', 'Line', 'Planned Production Time', 'Operating Time', 'Runtime',
      'Downtime', 'Total Output', 'Good Output',
    ]);
    expect(suggestions.find((item) => item.key === 'plannedMinutes')?.column).toBeNull();
    expect(suggestions.find((item) => item.key === 'operatingMinutes')?.column).toBeNull();
    expect(suggestions.find((item) => item.key === 'downtimeMinutes')?.column).toBeNull();
  });


  it('attaches validation findings to exact production and downtime source records', () => {
    const dataset = createDemoDataset();
    const production = dataset.productionRows[0];
    const event = dataset.downtimeEvents[0];
    const corruptedProduction = { ...production, goodOutput: (production.totalOutput ?? 0) + 1 };
    const corruptedEvent = { ...event, durationMinutes: -1 };
    const issues = validateDataset({
      ...dataset,
      productionRows: [corruptedProduction],
      downtimeEvents: [corruptedEvent],
    });
    const productionIssue = issues.find((issue) => issue.code === 'GOOD_EXCEEDS_TOTAL');
    const eventIssue = issues.find((issue) => issue.code === 'INVALID_DOWNTIME_EVENT');

    expect(productionIssue?.sourceType).toBe('production');
    expect(productionIssue?.sourceId).toBe(production.id);
    expect(eventIssue?.sourceType).toBe('downtime');
    expect(eventIssue?.sourceId).toBe(event.id);
  });

  it('attaches a downtime reconciliation warning to the production record being reconciled', () => {
    const dataset = createDemoDataset();
    const production = dataset.productionRows[0];
    const linkedEvents = dataset.downtimeEvents
      .filter((event) => event.productionRecordId === production.id)
      .map((event) => ({ ...event, durationMinutes: 1 }));
    const issues = validateDataset({
      ...dataset,
      productionRows: [production],
      downtimeEvents: linkedEvents,
    });
    const mismatch = issues.find((issue) => issue.code === 'DOWNTIME_TOTAL_MISMATCH');
    expect(mismatch?.sourceType).toBe('production');
    expect(mismatch?.sourceId).toBe(production.id);
  });


  it('preserves original production worksheet values alongside normalized fields', () => {
    const raw = { Date: '2026-10-01', Line: 'Line A', 'Good Qty': '95' };
    const normalized = normalizeRows([raw], {
      date: 'Date',
      lineId: 'Line',
      goodOutput: 'Good Qty',
    });
    expect(normalized[0].sourceData).toEqual(raw);
    expect(normalized[0].goodOutput).toBe(95);
  });

  it('preserves original downtime worksheet values for event-level inspection', () => {
    const demo = createDemoDataset();
    const raw = { Date: '2026-10-01', Line: 'Line 01', Reason: 'Equipment', Duration: '12' };
    const result = normalizeDowntimeEvents([raw], {
      eventDate: 'Date',
      eventLineId: 'Line',
      category: 'Reason',
      durationMinutes: 'Duration',
    }, demo.productionRows);
    expect(result.events[0].sourceData).toEqual(raw);
  });

});
