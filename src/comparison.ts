import { calculateKpis, downtimePareto } from './engine';
import type { Dataset, DowntimeEvent, KpiSummary, Metric, ProductionRecord } from './types';

export interface ComparisonScope {
  startDate: string;
  endDate: string;
  lineId: string;
  shift: string;
  productId: string;
}

export interface ComparisonSideInput {
  label: string;
  dataset: Dataset;
  scope: ComparisonScope;
}

export interface ComparisonSideSummary {
  label: string;
  datasetName: string;
  startDate: string;
  endDate: string;
  lineId: string;
  productionRows: ProductionRecord[];
  downtimeEvents: DowntimeEvent[];
  kpis: KpiSummary;
  recordCount: number;
  eventCount: number;
  matchedEventCount: number;
  ambiguousEventCount: number;
  unmatchedEventCount: number;
  downtimeMinutes: number;
  downtimeMinutesPer100PlannedHours: number | null;
  pareto: Array<{ category: string; minutes: number; share: number }>;
}

export type ComparisonMetricKey = 'oee' | 'availability' | 'performance' | 'quality' | 'attainment' | 'rejectRate';

export interface ComparisonMetricDelta {
  key: ComparisonMetricKey;
  label: string;
  baseline: Metric;
  comparison: Metric;
  deltaPercentagePoints: number | null;
  relativeChangePercent: number | null;
  status: 'calculated' | 'limited' | 'unavailable';
}

export interface DowntimeCategoryDelta {
  category: string;
  baselineMinutes: number;
  comparisonMinutes: number;
  deltaMinutes: number;
  baselineShare: number;
  comparisonShare: number;
  deltaSharePercentagePoints: number;
  relativeChangePercent: number | null;
}

export interface OperationalComparison {
  baseline: ComparisonSideSummary;
  comparison: ComparisonSideSummary;
  metrics: ComparisonMetricDelta[];
  downtimeCategories: DowntimeCategoryDelta[];
  totalOutputDelta: number;
  goodOutputDelta: number;
  downtimeMinutesDelta: number;
}

const metricDefinitions: Array<{ key: ComparisonMetricKey; label: string }> = [
  { key: 'oee', label: 'Overall equipment effectiveness' },
  { key: 'availability', label: 'Availability' },
  { key: 'performance', label: 'Performance' },
  { key: 'quality', label: 'Quality' },
  { key: 'attainment', label: 'Production attainment' },
  { key: 'rejectRate', label: 'Reject rate' },
];

function dateKey(value: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : null;
}

export function getDatasetDateBounds(dataset: Dataset): { min: string; max: string } | null {
  const dates = dataset.productionRows
    .map((row) => dateKey(row.date))
    .filter((value): value is string => value !== null)
    .sort();
  if (dates.length === 0) return null;
  return { min: dates[0], max: dates[dates.length - 1] };
}

export function getDatasetLines(dataset: Dataset): string[] {
  return Array.from(new Set(dataset.productionRows.map((row) => row.lineId).filter(Boolean))).sort();
}

function isInScope(date: string, scope: ComparisonScope): boolean {
  const key = dateKey(date);
  if (!key) return false;
  if (scope.startDate && key < scope.startDate) return false;
  if (scope.endDate && key > scope.endDate) return false;
  return true;
}

export function filterComparisonProductionRows(
  rows: ProductionRecord[],
  scope: ComparisonScope,
): ProductionRecord[] {
  return rows.filter((row) =>
    isInScope(row.date, scope) &&
    (scope.lineId === 'all' || row.lineId === scope.lineId) &&
    (scope.shift === 'all' || row.shift === scope.shift) &&
    (scope.productId === 'all' || row.productId === scope.productId),
  );
}

export function filterComparisonDowntimeEvents(
  events: DowntimeEvent[],
  scope: ComparisonScope,
  productionRows: ProductionRecord[] = [],
): DowntimeEvent[] {
  const recordsById = new Map(productionRows.map((row) => [row.id, row]));
  return events.filter((event) => {
    const linked = event.productionRecordId ? recordsById.get(event.productionRecordId) : undefined;
    const shift = linked?.shift ?? event.shift;
    const productId = linked?.productId ?? null;
    return isInScope(event.date, scope) &&
      (scope.lineId === 'all' || event.lineId === scope.lineId) &&
      (scope.shift === 'all' || shift === scope.shift) &&
      (scope.productId === 'all' || productId === scope.productId);
  });
}

export function summarizeComparisonSide(input: ComparisonSideInput): ComparisonSideSummary {
  const productionRows = filterComparisonProductionRows(input.dataset.productionRows, input.scope);
  const downtimeEvents = filterComparisonDowntimeEvents(input.dataset.downtimeEvents, input.scope, input.dataset.productionRows);
  const pareto = downtimePareto(downtimeEvents);
  const downtimeMinutes = pareto.reduce((sum, item) => sum + item.minutes, 0);
  const kpis = calculateKpis(productionRows);
  const plannedHours = kpis.plannedMinutes / 60;

  return {
    label: input.label,
    datasetName: input.dataset.name,
    startDate: input.scope.startDate,
    endDate: input.scope.endDate,
    lineId: input.scope.lineId,
    productionRows,
    downtimeEvents,
    kpis,
    recordCount: productionRows.length,
    eventCount: downtimeEvents.length,
    matchedEventCount: downtimeEvents.filter((event) => event.linkStatus === 'matched').length,
    ambiguousEventCount: downtimeEvents.filter((event) => event.linkStatus === 'ambiguous').length,
    unmatchedEventCount: downtimeEvents.filter((event) => event.linkStatus === 'unmatched').length,
    downtimeMinutes,
    downtimeMinutesPer100PlannedHours: downtimeEvents.some((event) => Number.isFinite(event.durationMinutes) && event.durationMinutes >= 0) && plannedHours > 0
      ? (downtimeMinutes / plannedHours) * 100
      : null,
    pareto,
  };
}

function relativeChange(baseline: number, comparison: number): number | null {
  return baseline === 0 ? null : ((comparison - baseline) / Math.abs(baseline)) * 100;
}

export function createOperationalComparison(
  baselineInput: ComparisonSideInput,
  comparisonInput: ComparisonSideInput,
): OperationalComparison {
  const baseline = summarizeComparisonSide(baselineInput);
  const comparison = summarizeComparisonSide(comparisonInput);

  const metrics = metricDefinitions.map(({ key, label }) => {
    const before = baseline.kpis[key];
    const after = comparison.kpis[key];
    const hasValues = before.value !== null && after.value !== null;
    const status: ComparisonMetricDelta['status'] = !hasValues
      ? 'unavailable'
      : before.status === 'limited' || after.status === 'limited'
        ? 'limited'
        : 'calculated';
    return {
      key,
      label,
      baseline: before,
      comparison: after,
      deltaPercentagePoints: hasValues ? ((after.value ?? 0) - (before.value ?? 0)) * 100 : null,
      relativeChangePercent: hasValues ? relativeChange(before.value ?? 0, after.value ?? 0) : null,
      status,
    };
  });

  const baselineByCategory = new Map(baseline.pareto.map((item) => [item.category, item]));
  const comparisonByCategory = new Map(comparison.pareto.map((item) => [item.category, item]));
  const categories = new Set([...baselineByCategory.keys(), ...comparisonByCategory.keys()]);
  const downtimeCategories = Array.from(categories).map((category) => {
    const before = baselineByCategory.get(category);
    const after = comparisonByCategory.get(category);
    const baselineMinutes = before?.minutes ?? 0;
    const comparisonMinutes = after?.minutes ?? 0;
    return {
      category,
      baselineMinutes,
      comparisonMinutes,
      deltaMinutes: comparisonMinutes - baselineMinutes,
      baselineShare: before?.share ?? 0,
      comparisonShare: after?.share ?? 0,
      deltaSharePercentagePoints: ((after?.share ?? 0) - (before?.share ?? 0)) * 100,
      relativeChangePercent: relativeChange(baselineMinutes, comparisonMinutes),
    };
  }).sort((a, b) => Math.max(b.baselineMinutes, b.comparisonMinutes) - Math.max(a.baselineMinutes, a.comparisonMinutes));

  return {
    baseline,
    comparison,
    metrics,
    downtimeCategories,
    totalOutputDelta: comparison.kpis.totalOutput - baseline.kpis.totalOutput,
    goodOutputDelta: comparison.kpis.goodOutput - baseline.kpis.goodOutput,
    downtimeMinutesDelta: comparison.downtimeMinutes - baseline.downtimeMinutes,
  };
}

const escapeHtml = (value: unknown): string => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const formatNumber = (value: number): string => new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);
const formatPercent = (value: number | null): string => value === null ? 'Unavailable' : (value * 100).toFixed(1) + '%';
const formatDelta = (value: number | null): string => value === null ? 'Unavailable' : (value > 0 ? '+' : '') + value.toFixed(2) + ' pp';

export function buildOperationalComparisonReport(
  result: OperationalComparison,
  initiativeName: string,
  initiativeNotes: string,
): string {
  const sideLabel = (side: ComparisonSideSummary): string =>
    side.label + ' · ' + side.datasetName + ' · ' + side.startDate + ' to ' + side.endDate + ' · ' +
    (side.lineId === 'all' ? 'All lines' : side.lineId);

  const metricRows = result.metrics.map((item) =>
    '<tr><td>' + escapeHtml(item.label) + '</td><td>' + escapeHtml(formatPercent(item.baseline.value)) +
    '</td><td>' + escapeHtml(formatPercent(item.comparison.value)) +
    '</td><td>' + escapeHtml(formatDelta(item.deltaPercentagePoints)) +
    '</td><td>' + escapeHtml(item.status) + '</td></tr>',
  ).join('');

  const categoryRows = result.downtimeCategories.map((item) =>
    '<tr><td>' + escapeHtml(item.category) + '</td><td>' + formatNumber(item.baselineMinutes) +
    '</td><td>' + formatNumber(item.comparisonMinutes) +
    '</td><td>' + (item.deltaMinutes > 0 ? '+' : '') + formatNumber(item.deltaMinutes) +
    '</td><td>' + (item.relativeChangePercent === null ? 'Unavailable' : (item.relativeChangePercent > 0 ? '+' : '') + item.relativeChangePercent.toFixed(1) + '%') +
    '</td><td>' + (item.baselineShare * 100).toFixed(1) + '% → ' + (item.comparisonShare * 100).toFixed(1) + '%</td></tr>',
  ).join('');

  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>AnaLens operational comparison</title><style>' +
    'body{font:14px/1.55 Arial,sans-serif;color:#17233b;margin:36px;max-width:1100px}' +
    'h1{font-size:26px;margin:0 0 6px}h2{font-size:17px;margin:28px 0 10px}' +
    '.muted{color:#66738a}.meta{padding:14px;background:#f4f6fa;border-radius:8px;margin:16px 0}' +
    'table{border-collapse:collapse;width:100%;margin:12px 0}th,td{text-align:left;border-bottom:1px solid #e5e9f0;padding:9px;font-size:12px}' +
    'th{background:#f5f7fa;color:#526078}.note{padding:12px;background:#fff8e9;border-left:3px solid #d4a24e;margin-top:18px}' +
    '</style></head><body><h1>AnaLens operational comparison</h1>' +
    '<p class="muted">Generated ' + escapeHtml(new Date().toLocaleString()) + '</p>' +
    '<div class="meta"><strong>' + escapeHtml(initiativeName.trim() || 'Operational comparison') + '</strong><p>' +
    escapeHtml(initiativeNotes.trim() || 'No initiative notes supplied.') + '</p><div><strong>Baseline:</strong> ' +
    escapeHtml(sideLabel(result.baseline)) + '</div><div><strong>Comparison:</strong> ' +
    escapeHtml(sideLabel(result.comparison)) + '</div></div>' +
    '<h2>Performance and quality metrics</h2><table><thead><tr><th>Metric</th><th>Baseline</th><th>Comparison</th><th>Difference</th><th>Status</th></tr></thead><tbody>' +
    metricRows + '</tbody></table>' +
    '<h2>Production and downtime totals</h2><table><thead><tr><th>Measure</th><th>Baseline</th><th>Comparison</th><th>Difference</th></tr></thead><tbody>' +
    '<tr><td>Production records</td><td>' + formatNumber(result.baseline.recordCount) + '</td><td>' + formatNumber(result.comparison.recordCount) + '</td><td>—</td></tr>' +
    '<tr><td>Total output</td><td>' + formatNumber(result.baseline.kpis.totalOutput) + '</td><td>' + formatNumber(result.comparison.kpis.totalOutput) + '</td><td>' + (result.totalOutputDelta > 0 ? '+' : '') + formatNumber(result.totalOutputDelta) + '</td></tr>' +
    '<tr><td>Good output</td><td>' + formatNumber(result.baseline.kpis.goodOutput) + '</td><td>' + formatNumber(result.comparison.kpis.goodOutput) + '</td><td>' + (result.goodOutputDelta > 0 ? '+' : '') + formatNumber(result.goodOutputDelta) + '</td></tr>' +
    '<tr><td>Categorized event downtime (minutes)</td><td>' + formatNumber(result.baseline.downtimeMinutes) + '</td><td>' + formatNumber(result.comparison.downtimeMinutes) + '</td><td>' + (result.downtimeMinutesDelta > 0 ? '+' : '') + formatNumber(result.downtimeMinutesDelta) + '</td></tr>' +
    '<tr><td>Event downtime per 100 planned hours</td><td>' + (result.baseline.downtimeMinutesPer100PlannedHours === null ? 'Unavailable' : formatNumber(result.baseline.downtimeMinutesPer100PlannedHours)) + '</td><td>' + (result.comparison.downtimeMinutesPer100PlannedHours === null ? 'Unavailable' : formatNumber(result.comparison.downtimeMinutesPer100PlannedHours)) + '</td><td>—</td></tr>' +
    '</tbody></table>' +
    '<h2>Downtime category movement</h2><table><thead><tr><th>Category</th><th>Baseline min</th><th>Comparison min</th><th>Difference min</th><th>Change %</th><th>Share of categorized loss</th></tr></thead><tbody>' +
    (categoryRows || '<tr><td colspan="6">No categorized downtime events in either scope.</td></tr>') +
    '</tbody></table>' +
    '<div class="note"><strong>Interpretation boundary</strong><p>This is a descriptive comparison, not proof that an improvement initiative caused the observed differences. Results can also reflect product mix, shift mix, planned-time definitions, production scheduling, event logging coverage, and other operating conditions. Event downtime is reported separately and is not added again to OEE availability.</p></div>' +
    '</body></html>';
}
