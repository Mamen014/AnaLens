import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowDownToLine, BarChart3, Clock3, Gauge, Info, RefreshCw, Wrench,
} from 'lucide-react';
import { loadAnalysisSession } from './sessionStore';
import type { AnalysisSession, AnalysisSessionSummary } from './sessionStore';
import {
  buildOperationalComparisonReport, createOperationalComparison, getDatasetDateBounds, getDatasetLines,
} from './comparison';
import type { ComparisonScope, OperationalComparison } from './comparison';

const DEFAULT_SCOPE: ComparisonScope = {
  startDate: '',
  endDate: '',
  lineId: 'all',
  shift: 'all',
  productId: 'all',
};

const number = (value: number): string =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);

const decimal = (value: number): string =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);

const percent = (value: number | null): string =>
  value === null ? '—' : (value * 100).toFixed(1) + '%';

function kpiDeltaTone(key: string, delta: number | null): string {
  if (delta === null || delta === 0) return '';
  const favorable = key === 'rejectRate' ? delta < 0 : delta > 0;
  return favorable ? 'comparison-positive' : 'comparison-negative';
}

function downloadReport(result: OperationalComparison, initiativeName: string, initiativeNotes: string) {
  const html = buildOperationalComparisonReport(result, initiativeName, initiativeNotes);
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'analens-operational-comparison.html';
  anchor.click();
  URL.revokeObjectURL(url);
}

function ScopePanel({
  title,
  role,
  sessions,
  selectedSessionId,
  onSessionChange,
  session,
  loading,
  error,
  scope,
  onScopeChange,
}: {
  title: string;
  role: string;
  sessions: AnalysisSessionSummary[];
  selectedSessionId: string;
  onSessionChange: (id: string) => void;
  session: AnalysisSession | null;
  loading: boolean;
  error: string;
  scope: ComparisonScope;
  onScopeChange: (scope: ComparisonScope) => void;
}) {
  const dataset = session?.dataset ?? null;
  const bounds = dataset ? getDatasetDateBounds(dataset) : null;
  const lines = dataset ? getDatasetLines(dataset) : [];
  const shifts = dataset
    ? Array.from(new Set(dataset.productionRows.map((row) => row.shift).filter((value): value is string => Boolean(value)))).sort()
    : [];
  const products = dataset
    ? Array.from(new Set(dataset.productionRows.map((row) => row.productId).filter((value): value is string => Boolean(value)))).sort()
    : [];

  const setField = <K extends keyof ComparisonScope,>(key: K, value: ComparisonScope[K]) => {
    onScopeChange({ ...scope, [key]: value });
  };

  return (
    <section className="panel comparison-scope-card">
      <div className="comparison-scope-top">
        <div><span className="comparison-role">{role}</span><h3>{title}</h3></div>
        {loading && <span className="comparison-loading"><RefreshCw size={13} className="spin" />Loading</span>}
      </div>
      <label className="comparison-control">
        <span>SAVED ANALYSIS</span>
        <select value={selectedSessionId} onChange={(event) => onSessionChange(event.target.value)}>
          <option value="">Select a saved analysis…</option>
          {sessions.map((item) => <option key={item.id} value={item.id}>{item.name} · {number(item.productionRowCount)} rows</option>)}
        </select>
      </label>
      {session && (
        <>
          <div className="comparison-dataset-meta">
            <strong>{session.dataset.name}</strong>
            <span>{number(session.dataset.productionRows.length)} production rows · {number(session.dataset.downtimeEvents.length)} downtime events</span>
          </div>
          <div className="comparison-control-grid">
            <label className="comparison-control">
              <span>FROM DATE</span>
              <input type="date" value={scope.startDate} min={bounds?.min} max={bounds?.max} onChange={(event) => setField('startDate', event.target.value)} />
            </label>
            <label className="comparison-control">
              <span>TO DATE</span>
              <input type="date" value={scope.endDate} min={bounds?.min} max={bounds?.max} onChange={(event) => setField('endDate', event.target.value)} />
            </label>
            <label className="comparison-control">
              <span>PRODUCTION LINE</span>
              <select value={scope.lineId} onChange={(event) => setField('lineId', event.target.value)}>
                <option value="all">All lines</option>
                {lines.map((line) => <option key={line} value={line}>{line}</option>)}
              </select>
            </label>
            <label className="comparison-control">
              <span>SHIFT</span>
              <select value={scope.shift} onChange={(event) => setField('shift', event.target.value)}>
                <option value="all">All shifts</option>
                {shifts.map((shift) => <option key={shift} value={shift}>{shift}</option>)}
              </select>
            </label>
            <label className="comparison-control comparison-product-control">
              <span>PRODUCT</span>
              <select value={scope.productId} onChange={(event) => setField('productId', event.target.value)}>
                <option value="all">All products</option>
                {products.map((product) => <option key={product} value={product}>{product}</option>)}
              </select>
            </label>
          </div>
          {bounds && <p className="comparison-available-period">Available production period: {bounds.min} to {bounds.max}</p>}
          {scope.startDate && scope.endDate && scope.startDate > scope.endDate && (
            <p className="comparison-validation"><AlertTriangle size={13} />The start date must not be later than the end date.</p>
          )}
        </>
      )}
      {!session && !loading && !error && (
        <p className="comparison-empty-copy">{sessions.length ? 'Select a saved analysis to define this comparison scope.' : 'No saved analyses are available yet. Save a dataset from the Saved analyses workspace first.'}</p>
      )}
      {error && <p className="comparison-validation"><AlertTriangle size={13} />{error}</p>}
    </section>
  );
}

function ComparisonMetricTable({ result }: { result: OperationalComparison }) {
  return (
    <section className="panel comparison-results-panel">
      <div className="panel-heading">
        <div><h3>Performance and quality comparison</h3><p>Rate differences are expressed in percentage points, not relative percent change.</p></div>
        <span className="panel-tag">KPI DELTAS</span>
      </div>
      <div className="table-wrap">
        <table className="comparison-table">
          <thead><tr><th>METRIC</th><th>BASELINE</th><th>COMPARISON</th><th>DIFFERENCE</th><th>STATUS</th></tr></thead>
          <tbody>
            {result.metrics.map((item) => (
              <tr key={item.key}>
                <td><strong>{item.label}</strong></td>
                <td>{percent(item.baseline.value)}</td>
                <td>{percent(item.comparison.value)}</td>
                <td className={kpiDeltaTone(item.key, item.deltaPercentagePoints)}>
                  {item.deltaPercentagePoints === null ? '—' : (item.deltaPercentagePoints > 0 ? '+' : '') + item.deltaPercentagePoints.toFixed(2) + ' pp'}
                </td>
                <td><span className={'comparison-status ' + item.status}>{item.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ComparisonWorkspace({
  sessions,
  error,
  onRefresh,
}: {
  sessions: AnalysisSessionSummary[];
  error: string;
  onRefresh: () => void;
}) {
  const [baselineSessionId, setBaselineSessionId] = useState('');
  const [comparisonSessionId, setComparisonSessionId] = useState('');
  const [baselineSession, setBaselineSession] = useState<AnalysisSession | null>(null);
  const [comparisonSession, setComparisonSession] = useState<AnalysisSession | null>(null);
  const [baselineScope, setBaselineScope] = useState<ComparisonScope>(DEFAULT_SCOPE);
  const [comparisonScope, setComparisonScope] = useState<ComparisonScope>(DEFAULT_SCOPE);
  const [baselineLoading, setBaselineLoading] = useState(false);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [baselineError, setBaselineError] = useState('');
  const [comparisonError, setComparisonError] = useState('');
  const [initiativeName, setInitiativeName] = useState('');
  const [initiativeNotes, setInitiativeNotes] = useState('');

  useEffect(() => {
    if (sessions.length === 0) {
      setBaselineSessionId('');
      setComparisonSessionId('');
      setBaselineSession(null);
      setComparisonSession(null);
      return;
    }
    setBaselineSessionId((current) => sessions.some((item) => item.id === current)
      ? current : (sessions[1] ?? sessions[0]).id);
    setComparisonSessionId((current) => sessions.some((item) => item.id === current)
      ? current : sessions[0].id);
  }, [sessions]);

  useEffect(() => {
    let active = true;
    if (!baselineSessionId) {
      setBaselineSession(null);
      setBaselineLoading(false);
      return () => { active = false; };
    }
    setBaselineSession(null);
    setBaselineLoading(true);
    setBaselineError('');
    loadAnalysisSession(baselineSessionId).then((session) => {
      if (!active) return;
      setBaselineSession(session);
      const bounds = getDatasetDateBounds(session.dataset);
      setBaselineScope({
        ...DEFAULT_SCOPE,
        startDate: bounds?.min ?? '',
        endDate: bounds?.max ?? '',
      });
    }).catch((loadError: unknown) => {
      if (active) setBaselineError(loadError instanceof Error ? loadError.message : 'The baseline analysis could not be loaded.');
    }).finally(() => {
      if (active) setBaselineLoading(false);
    });
    return () => { active = false; };
  }, [baselineSessionId]);

  useEffect(() => {
    let active = true;
    if (!comparisonSessionId) {
      setComparisonSession(null);
      setComparisonLoading(false);
      return () => { active = false; };
    }
    setComparisonSession(null);
    setComparisonLoading(true);
    setComparisonError('');
    loadAnalysisSession(comparisonSessionId).then((session) => {
      if (!active) return;
      setComparisonSession(session);
      const bounds = getDatasetDateBounds(session.dataset);
      setComparisonScope({
        ...DEFAULT_SCOPE,
        startDate: bounds?.min ?? '',
        endDate: bounds?.max ?? '',
      });
    }).catch((loadError: unknown) => {
      if (active) setComparisonError(loadError instanceof Error ? loadError.message : 'The comparison analysis could not be loaded.');
    }).finally(() => {
      if (active) setComparisonLoading(false);
    });
    return () => { active = false; };
  }, [comparisonSessionId]);

  const scopeErrors = [
    baselineScope.startDate && baselineScope.endDate && baselineScope.startDate > baselineScope.endDate,
    comparisonScope.startDate && comparisonScope.endDate && comparisonScope.startDate > comparisonScope.endDate,
  ].some(Boolean);

  const result = useMemo(() => {
    if (!baselineSession || !comparisonSession || scopeErrors) return null;
    if (!baselineScope.startDate || !baselineScope.endDate || !comparisonScope.startDate || !comparisonScope.endDate) return null;
    return createOperationalComparison(
      { label: 'Baseline', dataset: baselineSession.dataset, scope: baselineScope },
      { label: 'Comparison', dataset: comparisonSession.dataset, scope: comparisonScope },
    );
  }, [baselineSession, comparisonSession, baselineScope, comparisonScope, scopeErrors]);

  const downtimeIntensityDelta = result &&
    result.baseline.downtimeMinutesPer100PlannedHours !== null &&
    result.comparison.downtimeMinutesPer100PlannedHours !== null
      ? result.comparison.downtimeMinutesPer100PlannedHours - result.baseline.downtimeMinutesPer100PlannedHours
      : null;
  const hasSelection = Boolean(baselineSession && comparisonSession);
  const isLoading = baselineLoading || comparisonLoading;

  return (
    <div className="page-content comparison-page">
      <section className="page-heading">
        <div>
          <div className="eyebrow">LOSS AND PERFORMANCE REVIEW <span className="eyebrow-line" /></div>
          <h1>Compare operating performance.</h1>
          <p>Compare saved analyses, periods, or production lines using the same KPI definitions and separate downtime event records.</p>
        </div>
        <div className="heading-actions">
          <button className="button-secondary" onClick={onRefresh}><RefreshCw size={15} />Refresh saved analyses</button>
          <button className="button-primary" onClick={() => result && downloadReport(result, initiativeName, initiativeNotes)} disabled={!result || isLoading}>
            <ArrowDownToLine size={15} />Download comparison
          </button>
        </div>
      </section>

      <div className="privacy-banner">
        <Info size={18} />
        <div><strong>Comparisons run locally from saved analysis sessions.</strong><span>Choose two different sessions, or select the same session on both sides and use different periods or lines. No source rows are sent to a server.</span></div>
        <span className="privacy-badge">LOCAL ANALYSIS</span>
      </div>

      {error && <div className="file-error"><AlertTriangle size={15} />{error}</div>}
      <section className="comparison-scope-grid">
        <ScopePanel
          title="Baseline"
          role="BEFORE / REFERENCE"
          sessions={sessions}
          selectedSessionId={baselineSessionId}
          onSessionChange={setBaselineSessionId}
          session={baselineSession}
          loading={baselineLoading}
          error={baselineError}
          scope={baselineScope}
          onScopeChange={setBaselineScope}
        />
        <ScopePanel
          title="Comparison"
          role="AFTER / FOLLOW-UP"
          sessions={sessions}
          selectedSessionId={comparisonSessionId}
          onSessionChange={setComparisonSessionId}
          session={comparisonSession}
          loading={comparisonLoading}
          error={comparisonError}
          scope={comparisonScope}
          onScopeChange={setComparisonScope}
        />
      </section>

      <section className="panel comparison-initiative-panel">
        <div className="panel-heading"><div><h3>Improvement initiative context</h3><p>Optional context for the exported comparison record.</p></div><span className="panel-tag">ANNOTATION</span></div>
        <div className="comparison-initiative-fields">
          <label className="comparison-control"><span>INITIATIVE OR CHANGE</span><input value={initiativeName} maxLength={120} onChange={(event) => setInitiativeName(event.target.value)} placeholder="e.g. Standardized changeover procedure" /></label>
          <label className="comparison-control"><span>NOTES AND CONTEXT</span><textarea value={initiativeNotes} maxLength={1200} onChange={(event) => setInitiativeNotes(event.target.value)} placeholder="Record the change date, expected mechanism, operating constraints, or known differences between the periods." rows={3} /></label>
        </div>
      </section>

      {!sessions.length ? (
        <section className="panel comparison-empty-state">
          <div className="comparison-empty-icon"><BarChart3 size={24} /></div>
          <h2>Save analyses before comparing.</h2>
          <p>The comparison workspace reads saved sessions so each side remains reproducible. Save at least one analysis in the Saved analyses workspace, then compare different periods or lines. Two saved sessions allow cross-session comparisons.</p>
        </section>
      ) : isLoading ? (
        <section className="panel comparison-empty-state"><RefreshCw size={21} className="spin" /><p>Loading the selected saved analyses…</p></section>
      ) : result ? (
        <>
          <section className="comparison-overview-grid">
            <article className="panel comparison-overview-card"><div><Clock3 size={16} /><span>EVENT DOWNTIME PER 100 PLANNED HOURS</span></div><div className="comparison-overview-values"><strong>{result.baseline.downtimeMinutesPer100PlannedHours === null ? '—' : decimal(result.baseline.downtimeMinutesPer100PlannedHours) + ' min'}</strong><span>→</span><strong>{result.comparison.downtimeMinutesPer100PlannedHours === null ? '—' : decimal(result.comparison.downtimeMinutesPer100PlannedHours) + ' min'}</strong></div><p>{downtimeIntensityDelta === null ? 'Normalized event loss intensity. Not part of OEE availability.' : 'Difference: ' + (downtimeIntensityDelta > 0 ? '+' : '') + decimal(downtimeIntensityDelta) + ' minutes per 100 planned hours. Not part of OEE availability.'}</p></article>
            <article className="panel comparison-overview-card"><div><Gauge size={16} /><span>OVERALL EQUIPMENT EFFECTIVENESS</span></div><div className="comparison-overview-values"><strong>{percent(result.baseline.kpis.oee.value)}</strong><span>→</span><strong>{percent(result.comparison.kpis.oee.value)}</strong></div><p>{result.metrics.find((item) => item.key === 'oee')?.deltaPercentagePoints === null ? 'OEE difference unavailable from current input coverage.' : 'Difference: ' + (result.metrics.find((item) => item.key === 'oee')!.deltaPercentagePoints! > 0 ? '+' : '') + result.metrics.find((item) => item.key === 'oee')!.deltaPercentagePoints!.toFixed(2) + ' percentage points'}</p></article>
            <article className="panel comparison-overview-card"><div><BarChart3 size={16} /><span>TOTAL PRODUCTION OUTPUT</span></div><div className="comparison-overview-values"><strong>{number(result.baseline.kpis.totalOutput)}</strong><span>→</span><strong>{number(result.comparison.kpis.totalOutput)}</strong></div><p>Difference: {(result.totalOutputDelta > 0 ? '+' : '') + number(result.totalOutputDelta)} units</p></article>
            <article className="panel comparison-overview-card"><div><Wrench size={16} /><span>CATEGORIZED EVENT DOWNTIME</span></div><div className="comparison-overview-values"><strong>{number(result.baseline.downtimeMinutes)} min</strong><span>→</span><strong>{number(result.comparison.downtimeMinutes)} min</strong></div><p>Difference: {(result.downtimeMinutesDelta > 0 ? '+' : '') + number(result.downtimeMinutesDelta)} minutes</p></article>
          </section>

          <ComparisonMetricTable result={result} />

          <section className="panel comparison-results-panel">
            <div className="panel-heading"><div><h3>Downtime category movement</h3><p>Positive minute difference means more recorded time. Relative change is omitted when the baseline is zero.</p></div><span className="panel-tag">{result.downtimeCategories.length} CATEGORIES</span></div>
            {result.downtimeCategories.length ? (
              <div className="table-wrap">
                <table className="comparison-table comparison-loss-table">
                  <thead><tr><th>CATEGORY</th><th>BASELINE MIN</th><th>COMPARISON MIN</th><th>DIFFERENCE MIN</th><th>CHANGE %</th><th>SHARE CHANGE</th></tr></thead>
                  <tbody>{result.downtimeCategories.map((item) => (
                    <tr key={item.category}>
                      <td><strong>{item.category}</strong></td>
                      <td>{number(item.baselineMinutes)}</td>
                      <td>{number(item.comparisonMinutes)}</td>
                      <td className={item.deltaMinutes > 0 ? 'comparison-negative' : item.deltaMinutes < 0 ? 'comparison-positive' : ''}>{item.deltaMinutes > 0 ? '+' : ''}{number(item.deltaMinutes)}</td>
                      <td>{item.relativeChangePercent === null ? '—' : (item.relativeChangePercent > 0 ? '+' : '') + item.relativeChangePercent.toFixed(1) + '%'}</td>
                      <td>{(item.baselineShare * 100).toFixed(1)}% → {(item.comparisonShare * 100).toFixed(1)}% ({item.deltaSharePercentagePoints > 0 ? '+' : ''}{item.deltaSharePercentagePoints.toFixed(1)} pp)</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="comparison-empty-copy">No categorized downtime events are available in either selected scope.</p>}
          </section>

          <section className="panel comparison-results-panel">
            <div className="panel-heading"><div><h3>Scope and event-log coverage</h3><p>Confirm the selected sample sizes before interpreting differences.</p></div><span className="panel-tag">INPUT COVERAGE</span></div>
            <div className="comparison-coverage-grid">
              {[result.baseline, result.comparison].map((side) => (
                <div key={side.label}><strong>{side.label}</strong><span>{number(side.recordCount)} production records · {number(side.eventCount)} events</span><span>{number(side.matchedEventCount)} matched · {number(side.ambiguousEventCount)} ambiguous · {number(side.unmatchedEventCount)} unmatched</span><span>Planned time: {decimal(side.kpis.plannedMinutes / 60)} hours</span></div>
              ))}
            </div>
            <p className="comparison-interpretation-note"><Info size={14} />Event totals include matched, ambiguous, and unmatched rows that fall within the selected event date and line scope. Event coverage may differ between sessions. Align the date windows, product and shift mix, and data definitions before treating differences as evidence of an improvement.</p>
          </section>
        </>
      ) : hasSelection ? (
        <section className="panel comparison-empty-state"><AlertTriangle size={21} /><h2>Define valid date windows.</h2><p>Each side needs a valid start date and end date. Make sure the start date is not later than the end date.</p></section>
      ) : (
        <section className="panel comparison-empty-state"><BarChart3 size={21} /><h2>Select saved analyses.</h2><p>Choose a baseline and a comparison session to calculate the selected scopes.</p></section>
      )}
    </div>
  );
}
