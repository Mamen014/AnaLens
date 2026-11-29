import { describe, expect, it } from 'vitest';
import { buildAnalysisReport } from './report';
import { calculateKpis, createDemoDataset, downtimePareto, validateDataset } from './engine';

describe('AnaLens report export', () => {
  it('creates a self-contained HTML report with KPI, line, downtime, and validation sections', () => {
    const dataset = createDemoDataset();
    const html = buildAnalysisReport(dataset, calculateKpis(dataset.productionRows), validateDataset(dataset), downtimePareto(dataset.downtimeEvents));

    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('Performance snapshot');
    expect(html).toContain('Production-line comparison');
    expect(html).toContain('Downtime contribution');
    expect(html).toContain('Data-quality issue register');
    expect(html).toContain('Interpretation boundaries');
    expect(html).toContain('Precision Components');
    expect(html).toContain('Synthetic demonstration data');
  });

  it('escapes untrusted dataset names before inserting them into report markup', () => {
    const demo = createDemoDataset();
    const dataset = { ...demo, name: '<script>alert("xss")</script>' };
    const html = buildAnalysisReport(dataset, calculateKpis(dataset.productionRows), [], []);

    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert("xss")</script>');
  });

  it('reports ambiguous and unmatched event linkage separately', () => {
    const demo = createDemoDataset();
    const events = demo.downtimeEvents.slice(0, 3).map((event, index) => ({
      ...event,
      linkStatus: index === 0 ? 'matched' as const : index === 1 ? 'ambiguous' as const : 'unmatched' as const,
      productionRecordId: index === 0 ? event.productionRecordId : null,
    }));
    const dataset = { ...demo, downtimeEvents: events };
    const html = buildAnalysisReport(dataset, calculateKpis(dataset.productionRows), [], downtimePareto(events));

    expect(html).toContain('AMBIGUOUS EVENTS</span><strong>1');
    expect(html).toContain('UNMATCHED EVENTS</span><strong>1');
  });

  it('includes normalized source IDs and source types in validation report rows', () => {
    const demo = createDemoDataset();
    const row = demo.productionRows[0];
    const invalid = { ...row, goodOutput: (row.totalOutput ?? 0) + 1 };
    const dataset = { ...demo, productionRows: [invalid], downtimeEvents: [] };
    const issues = validateDataset(dataset);
    const html = buildAnalysisReport(dataset, calculateKpis(dataset.productionRows), issues, []);
    expect(html).toContain('SOURCE TYPE');
    expect(html).toContain('SOURCE ID');
    expect(html).toContain(row.id);
    expect(html).toContain('production');
  });

});
