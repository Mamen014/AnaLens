import { calculateKpis } from './engine';
import type { Dataset, KpiSummary, Metric, QualityIssue } from './types';

type ParetoItem = { category: string; minutes: number; share: number };

const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const number = (value: number): string =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);

const metricValue = (item: Metric): string =>
  item.value === null ? 'Unavailable' : (item.value * 100).toFixed(1) + '%';

const statusLabel = (item: Metric): string =>
  item.status === 'calculated' ? 'Calculated' : item.status === 'limited' ? 'Limited coverage' : 'Unavailable';

function metricCard(title: string, item: Metric, description: string): string {
  return "<article class='metric'><div class='metric-label'>" + escapeHtml(title) +
    "</div><div class='metric-value'>" + escapeHtml(metricValue(item)) +
    "</div><div class='metric-status " + item.status + "'>" + escapeHtml(statusLabel(item)) +
    "</div><p>" + escapeHtml(item.detail) + "</p><small>" + escapeHtml(description) + "</small></article>";
}

export function buildAnalysisReport(
  dataset: Dataset,
  summary: KpiSummary,
  issues: QualityIssue[],
  pareto: ParetoItem[],
): string {
  const dates = dataset.productionRows.map((row) => row.date).filter(Boolean).sort();
  const lineNames = Array.from(new Set(dataset.productionRows.map((row) => row.lineId || '(unlabelled)'))).sort();
  const lineRows = lineNames.map((lineId) => {
    const rows = dataset.productionRows.filter((row) => (row.lineId || '(unlabelled)') === lineId);
    return { lineId, kpis: calculateKpis(rows), records: rows.length };
  });
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.filter((issue) => issue.severity === 'warning').length;
  const infos = issues.filter((issue) => issue.severity === 'info').length;
  const matched = dataset.downtimeEvents.filter((event) => event.linkStatus === 'matched').length;
  const ambiguous = dataset.downtimeEvents.filter((event) => event.linkStatus === 'ambiguous').length;
  const unmatched = dataset.downtimeEvents.filter((event) => event.linkStatus === 'unmatched').length;
  const period = dates.length ? dates[0] + ' to ' + dates[dates.length - 1] : 'Not available';
  const generatedAt = new Date().toLocaleString();

  const metricRows: Array<[string, Metric, string]> = [
    ['Availability', summary.availability, 'Operating time divided by planned production time.'],
    ['Performance', summary.performance, 'Ideal cycle time multiplied by total output, divided by operating time.'],
    ['Quality', summary.quality, 'Good output divided by total output.'],
    ['Overall equipment effectiveness', summary.oee, 'Availability multiplied by performance multiplied by quality.'],
    ['Production attainment', summary.attainment, 'Actual total output divided by planned output.'],
    ['Reject rate', summary.rejectRate, 'Total output minus good output, divided by total output.'],
  ];

  const lineTable = lineRows.map((item) =>
    "<tr><td>" + escapeHtml(item.lineId) + "</td><td>" + number(item.records) +
    "</td><td>" + escapeHtml(metricValue(item.kpis.oee)) + "<small>" + escapeHtml(statusLabel(item.kpis.oee)) +
    "</small></td><td>" + escapeHtml(metricValue(item.kpis.availability)) +
    "</td><td>" + escapeHtml(metricValue(item.kpis.performance)) +
    "</td><td>" + escapeHtml(metricValue(item.kpis.quality)) + "</td></tr>"
  ).join('');

  const metricTable = metricRows.map(([title, item, description]) =>
    "<tr><td><strong>" + escapeHtml(title) + "</strong><small>" + escapeHtml(description) +
    "</small></td><td>" + escapeHtml(metricValue(item)) + "</td><td><span class='status " + item.status +
    "'>" + escapeHtml(statusLabel(item)) + "</span></td><td>" + escapeHtml(item.detail) + "</td></tr>"
  ).join('');

  const paretoRows = pareto.map((item) =>
    "<tr><td>" + escapeHtml(item.category) + "</td><td>" + number(item.minutes) +
    "</td><td>" + (item.share * 100).toFixed(1) + "%</td><td><div class='bar'><span style='width:" +
    Math.max(0, Math.min(100, item.share * 100)).toFixed(1) + "%'></span></div></td></tr>"
  ).join('');

  const issueRows = issues.slice(0, 150).map((issue) =>
    "<tr><td><span class='severity " + issue.severity + "'>" + escapeHtml(issue.severity) +
    "</span></td><td><strong>" + escapeHtml(issue.code) + "</strong></td><td>" +
    escapeHtml(issue.message) + "</td><td>" + (issue.row ? number(issue.row) : '—') +
    "</td><td>" + escapeHtml(issue.sourceType ?? 'dataset') + "</td><td>" + escapeHtml(issue.sourceId ?? '—') +
    "</td><td>" + escapeHtml(issue.field ?? '—') + "</td></tr>"
  ).join('');

  const issueLimitNote = issues.length > 150
    ? "<p class='sub'>The full validation register contains " + number(issues.length) + " findings; this report includes the first 150.</p>"
    : '';

  return [
    "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>",
    "<title>AnaLens Analysis Report — ", escapeHtml(dataset.name), "</title>",
    "<style>",
    ":root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;color:#1d2b43;background:#f4f6fa}",
    "*{box-sizing:border-box}body{margin:0;padding:36px 18px;background:#f4f6fa}.report{max-width:1120px;margin:0 auto;background:#fff;border:1px solid #e5eaf1;border-radius:14px;overflow:hidden;box-shadow:0 8px 30px rgba(26,43,74,.06)}",
    "header{padding:34px 40px 30px;background:#14213a;color:#fff}.brand{font-size:12px;font-weight:750;letter-spacing:1.8px;color:#b5c7ef}.brand span{color:#fff}.eyebrow{margin-top:28px;color:#9eb5e7;font-size:9px;letter-spacing:1.5px;font-weight:750}h1{margin:8px 0;font-size:28px;letter-spacing:-.8px}header p{margin:0;color:#aebbd0;font-size:11px;line-height:1.6}",
    ".meta{display:flex;flex-wrap:wrap;gap:22px;margin-top:25px;padding-top:17px;border-top:1px solid #30405e}.meta div{display:grid;gap:4px}.meta span{font-size:8px;color:#8fa1c1;letter-spacing:1px;font-weight:750}.meta strong{font-size:10px;color:#e7edf8;font-weight:600}",
    "main{padding:28px 40px 38px}.section{margin-bottom:30px}.section h2{font-size:15px;margin:0 0 5px;color:#263650}.sub{font-size:10px;color:#8895a9;margin:0 0 14px;line-height:1.5}",
    ".metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.metric{border:1px solid #e8edf4;border-radius:8px;padding:14px;min-width:0}.metric-label{font-size:9px;font-weight:650;color:#78869c;min-height:24px}.metric-value{font-size:24px;font-weight:750;color:#1e2c45;margin:10px 0 5px}.metric-status{font-size:8px;font-weight:750}.metric-status.calculated{color:#3d946b}.metric-status.limited{color:#bb8941}.metric-status.unavailable{color:#8994a6}.metric p{font-size:8px;color:#8290a4;line-height:1.5;min-height:28px;margin:9px 0 5px}.metric small{font-size:8px;line-height:1.5;color:#a0aaba}",
    ".summary{display:grid;grid-template-columns:repeat(4,1fr);gap:9px}.summary div{padding:12px;border:1px solid #e9edf3;border-radius:7px}.summary span{display:block;font-size:8px;color:#8996a9;letter-spacing:.6px;font-weight:700}.summary strong{display:block;margin-top:6px;font-size:17px;color:#33425e}",
    "table{border-collapse:collapse;width:100%;font-size:9px}th{text-align:left;font-size:8px;letter-spacing:.6px;color:#8d99ac;background:#f7f8fb;padding:10px;border-bottom:1px solid #e9edf3}td{padding:10px;border-bottom:1px solid #edf0f4;color:#5d6a80;vertical-align:top}td small{display:block;margin-top:4px;font-size:8px;color:#9aa4b4;line-height:1.4}td strong{color:#4c5b72}.status,.severity{display:inline-block;border-radius:4px;padding:4px 6px;font-size:7px;text-transform:uppercase;font-weight:750;letter-spacing:.3px}.status.calculated{background:#edf7f1;color:#418a68}.status.limited{background:#fbf5e9;color:#a87b37}.status.unavailable{background:#f1f3f6;color:#818da0}.severity.error{background:#fbefef;color:#b85f66}.severity.warning{background:#fbf5e8;color:#a9803d}.severity.info{background:#eff3fb;color:#5e78b2}",
    ".bar{height:6px;background:#edf1f7;border-radius:9px;overflow:hidden;min-width:100px}.bar span{display:block;height:100%;background:#7290d8;border-radius:9px}.notice{border-left:3px solid #7390d3;background:#f3f6fc;color:#667792;padding:13px 15px;border-radius:0 6px 6px 0;font-size:9px;line-height:1.65}.method{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.method div{padding:12px;border:1px solid #e9edf3;border-radius:7px}.method strong{display:block;font-size:9px;color:#495b79}.method span{display:block;margin-top:5px;color:#8794a8;font-size:8px;line-height:1.5}",
    "footer{padding:17px 40px;border-top:1px solid #e9edf3;color:#9aa4b3;font-size:8px;line-height:1.6}@media(max-width:760px){body{padding:0}.report{border-radius:0}header,main,footer{padding-left:20px;padding-right:20px}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.summary{grid-template-columns:repeat(2,minmax(0,1fr))}.method{grid-template-columns:1fr}}@media print{body{padding:0;background:#fff}.report{max-width:none;border:0;border-radius:0;box-shadow:none}header,main,footer{padding-left:18px;padding-right:18px}.section{break-inside:avoid}.metrics{grid-template-columns:repeat(4,minmax(0,1fr))}}",
    "</style></head><body><div class='report'><header>",
    "<div class='brand'><span>A</span> AnaLens</div><div class='eyebrow'>MANUFACTURING DATA ANALYSIS</div><h1>",
    escapeHtml(dataset.name), "</h1><p>Operational performance and production-loss analysis. Generated locally in the browser.</p>",
    "<div class='meta'><div><span>DATA SOURCE</span><strong>",
    dataset.source === 'demo' ? 'Synthetic demonstration data' : 'User-provided local file',
    "</strong></div><div><span>PERIOD</span><strong>", escapeHtml(period),
    "</strong></div><div><span>PRODUCTION RECORDS</span><strong>", number(dataset.productionRows.length),
    "</strong></div><div><span>GENERATED</span><strong>", escapeHtml(generatedAt), "</strong></div></div>",
    "</header><main>",
    "<section class='section'><h2>Performance snapshot</h2><p class='sub'>Each metric carries a calculation status. Limited metrics use only valid rows and should be interpreted with that coverage limitation.</p><div class='metrics'>",
    metricCard('Overall equipment effectiveness', summary.oee, 'Availability × performance × quality'),
    metricCard('Availability', summary.availability, 'Operating time ÷ planned production time'),
    metricCard('Performance', summary.performance, 'Ideal cycle time × total output ÷ operating time'),
    metricCard('Quality', summary.quality, 'Good output ÷ total output'),
    "</div></section>",
    "<section class='section'><h2>Dataset overview</h2><p class='sub'>Summary of the records and the validation register at report generation time.</p><div class='summary'>",
    "<div><span>PRODUCTION LINES</span><strong>", number(lineNames.length), "</strong></div>",
    "<div><span>DOWNTIME EVENTS</span><strong>", number(dataset.downtimeEvents.length), "</strong></div>",
    "<div><span>VALIDATION ERRORS</span><strong>", number(errors), "</strong></div>",
    "<div><span>VALIDATION WARNINGS</span><strong>", number(warnings), "</strong></div>",
    "</div></section>",
    "<section class='section'><h2>KPI definitions and status</h2><p class='sub'>Definitions and status for every calculated metric.</p><table><thead><tr><th>METRIC</th><th>VALUE</th><th>STATUS</th><th>CALCULATION NOTES</th></tr></thead><tbody>",
    metricTable, "</tbody></table></section>",
    "<section class='section'><h2>Production-line comparison</h2><p class='sub'>Line-level aggregation from the selected production-summary records. Lines with incomplete inputs may show limited or unavailable metrics.</p><table><thead><tr><th>LINE</th><th>RECORDS</th><th>OEE</th><th>AVAILABILITY</th><th>PERFORMANCE</th><th>QUALITY</th></tr></thead><tbody>",
    lineTable || "<tr><td colspan='6'>No production line records are available.</td></tr>", "</tbody></table></section>",
    "<section class='section'><h2>Downtime contribution</h2><p class='sub'>Category-level totals include valid event durations, including unmatched events. Only uniquely linked events are used for reconciliation with production records.</p><div class='summary' style='margin-bottom:12px'>",
    "<div><span>LINKED EVENTS</span><strong>", number(matched), "</strong></div>",
    "<div><span>AMBIGUOUS EVENTS</span><strong>", number(ambiguous), "</strong></div>",
    "<div><span>UNMATCHED EVENTS</span><strong>", number(unmatched), "</strong></div>",
    "<div><span>CATEGORIES</span><strong>", number(pareto.length), "</strong></div>",
    "</div><table><thead><tr><th>CATEGORY</th><th>MINUTES</th><th>SHARE</th><th>CONTRIBUTION</th></tr></thead><tbody>",
    paretoRows || "<tr><td colspan='4'>No valid categorized downtime events are available.</td></tr>", "</tbody></table></section>",
    "<section class='section'><h2>Data-quality issue register</h2><p class='sub'>Showing up to 150 validation findings. Row references refer to source worksheet row numbers when available; source IDs identify the normalized records.</p><table><thead><tr><th>SEVERITY</th><th>ISSUE CODE</th><th>DESCRIPTION</th><th>ROW</th><th>SOURCE TYPE</th><th>SOURCE ID</th><th>FIELD</th></tr></thead><tbody>",
    issueRows || "<tr><td colspan='7'>No validation findings.</td></tr>", "</tbody></table>", issueLimitNote,
    "<p class='sub'>Informational findings: ", number(infos), ".</p></section>",
    "<section class='section'><h2>Interpretation boundaries</h2><div class='notice'>This report summarizes the supplied records; it does not establish root causes. Correlations and category rankings are investigation prompts, not proof. Missing ideal cycle time is not inferred. Unmatched downtime events are not reconciled to a production shift. Event durations are not added again to planned or operating time when calculating OEE.</div></section>",
    "<section class='section'><h2>Calculation methodology</h2><div class='method'>",
    "<div><strong>Availability</strong><span>Operating minutes ÷ planned production minutes</span></div>",
    "<div><strong>Performance</strong><span>Ideal cycle time × total output ÷ operating minutes converted to seconds</span></div>",
    "<div><strong>Quality</strong><span>Good output ÷ total output</span></div>",
    "<div><strong>OEE</strong><span>Availability × performance × quality. Unavailable if any component is unavailable.</span></div>",
    "<div><strong>Production attainment</strong><span>Actual total output ÷ planned output</span></div>",
    "<div><strong>Reject rate</strong><span>(Total output − good output) ÷ total output</span></div>",
    "</div></section></main><footer>AnaLens · From Manufacturing Data to Operational Insights.<br>",
    dataset.source === 'demo' ? 'Synthetic demonstration data only. Not a real-factory benchmark.' : 'Source records were analyzed locally and are not embedded in this report.',
    " This self-contained HTML report can be opened in a browser and printed or saved as PDF.</footer></div></body></html>",
  ].join('');
}
