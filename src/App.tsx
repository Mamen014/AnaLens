import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Activity, AlertCircle, AlertTriangle, ArrowDownToLine, ArrowRight, ArrowUpRight,
  BarChart3, BookOpen, Check, CheckCircle2, CircleHelp, Clock3,
  Database, Eye, FileDown, FileJson, FileSpreadsheet, FileUp, Filter, FolderOpen, Gauge, Info, LayoutDashboard, Pencil, RefreshCw,
  Save, ShieldCheck, Sparkles, Trash2, UploadCloud, Wrench, X,
} from 'lucide-react';
import { calculateKpis, createDemoDataset, downtimePareto, DOWNTIME_FIELD_DEFINITIONS, FIELD_DEFINITIONS, normalizeDowntimeEvents, normalizeRows, suggestColumnMapping, suggestDowntimeColumnMapping, validateDataset } from './engine';
import { readUpload } from './importer';
import { escapeCsvCell } from './csv';
import { buildAnalysisReport } from './report';
import { filterDowntimeEvents, filterProductionRows } from './investigation';
import type { Dataset, DowntimeFieldKey, FieldKey, ImportedWorkbook, Metric, ProductionRecord, QualityIssue } from './types';
import {
  DEFAULT_ANALYSIS_VIEW_STATE, deleteAnalysisSession, deleteMappingProfile, isMappingProfileCompatible,
  listAnalysisSessions, listMappingProfiles, loadAnalysisSession, parseAnalysisSessionExport,
  renameAnalysisSession, saveAnalysisSession, saveMappingProfile as persistMappingProfile,
  stringifyAnalysisSessionExport, SESSION_SCHEMA_VERSION,
} from './sessionStore';
import type {
  AnalysisSession, AnalysisSessionSummary, AnalysisViewState, MappingProfile, MappingProfileKind,
} from './sessionStore';
import { ComparisonWorkspace } from './ComparisonWorkspace';

type View = 'overview' | 'data' | 'method' | 'sessions' | 'comparison';

const initialDataset = createDemoDataset();
const fmtNumber = (value: number): string => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
const fmtHours = (minutes: number): string => (minutes / 60).toFixed(1) + 'h';
const fmtPercent = (metric: Metric): string => metric.value === null ? '—' : (metric.value * 100).toFixed(1) + '%';

function App() {
  const [dataset, setDataset] = useState<Dataset>(initialDataset);
  const [view, setView] = useState<View>('overview');
  const [workbook, setWorkbook] = useState<ImportedWorkbook | null>(null);
  const [sheetName, setSheetName] = useState('');
  const [mapping, setMapping] = useState<Partial<Record<FieldKey, string>>>({});
  const [downtimeWorkbook, setDowntimeWorkbook] = useState<ImportedWorkbook | null>(null);
  const [downtimeSheetName, setDowntimeSheetName] = useState('');
  const [downtimeMapping, setDowntimeMapping] = useState<Partial<Record<DowntimeFieldKey, string>>>({});
  const [uploadKind, setUploadKind] = useState<'production' | 'downtime'>('production');
  const [fileError, setFileError] = useState('');
  const [notice, setNotice] = useState('');
  const [isReading, setIsReading] = useState(false);
  const [investigationState, setInvestigationState] = useState<AnalysisViewState>(DEFAULT_ANALYSIS_VIEW_STATE);
  const [savedSessions, setSavedSessions] = useState<AnalysisSessionSummary[]>([]);
  const [mappingProfiles, setMappingProfiles] = useState<MappingProfile[]>([]);
  const [sessionStorageError, setSessionStorageError] = useState('');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [sessionName, setSessionName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const refreshSavedSessions = async () => {
    try {
      setSavedSessions(await listAnalysisSessions());
      setSessionStorageError('');
    } catch (error) {
      setSessionStorageError(error instanceof Error ? error.message : 'Saved analyses could not be accessed in this browser.');
    }
  };

  const refreshMappingProfiles = async () => {
    try {
      setMappingProfiles(await listMappingProfiles());
      setSessionStorageError('');
    } catch (error) {
      setSessionStorageError(error instanceof Error ? error.message : 'Mapping profiles could not be accessed in this browser.');
    }
  };

  useEffect(() => {
    let active = true;
    Promise.all([listAnalysisSessions(), listMappingProfiles()]).then(([sessions, profiles]) => {
      if (active) {
        setSavedSessions(sessions);
        setMappingProfiles(profiles);
      }
    }).catch((error: unknown) => {
      if (active) setSessionStorageError(error instanceof Error ? error.message : 'Local workspace data could not be accessed in this browser.');
    });
    return () => { active = false; };
  }, []);

  const rows = dataset.productionRows;
  const kpis = useMemo(() => calculateKpis(rows), [rows]);
  const issues = useMemo(() => validateDataset(dataset), [dataset]);
  const pareto = useMemo(() => downtimePareto(dataset.downtimeEvents), [dataset.downtimeEvents]);
  const activeSheet = workbook?.sheets.find((sheet) => sheet.name === sheetName) ?? workbook?.sheets[0] ?? null;
  const headers = activeSheet?.rows.length ? Object.keys(activeSheet.rows[0]) : [];
  const activeDowntimeSheet = downtimeWorkbook?.sheets.find((sheet) => sheet.name === downtimeSheetName) ?? downtimeWorkbook?.sheets[0] ?? null;
  const downtimeHeaders = activeDowntimeSheet?.rows.length ? Object.keys(activeDowntimeSheet.rows[0]) : [];

  const openProductionPicker = () => {
    setUploadKind('production');
    inputRef.current?.click();
  };
  const openDowntimePicker = () => {
    setUploadKind('downtime');
    inputRef.current?.click();
  };

  const handleFile = async (file?: File) => {
    if (!file) return;
    setIsReading(true);
    setFileError('');
    setNotice('');
    try {
      const imported = await readUpload(file);
      setWorkbook(imported);
      const firstSheet = imported.sheets[0];
      setSheetName(firstSheet?.name ?? '');
      const suggestions = suggestColumnMapping(firstSheet?.rows.length ? Object.keys(firstSheet.rows[0]) : []);
      const initial: Partial<Record<FieldKey, string>> = {};
      suggestions.forEach((suggestion) => {
        if (suggestion.confidence === 'high' && suggestion.column) initial[suggestion.key] = suggestion.column;
      });
      setMapping(initial);
      setView('data');
      if (!firstSheet?.rows.length) setFileError('The selected file contains no tabular rows.');
    } catch (error) {
      setFileError(error instanceof Error ? error.message : 'The file could not be read.');
    } finally {
      setIsReading(false);
    }
  };


  const handleDowntimeFile = async (file?: File) => {
    if (!file) return;
    setIsReading(true);
    setFileError('');
    setNotice('');
    try {
      const imported = await readUpload(file);
      setDowntimeWorkbook(imported);
      const firstSheet = imported.sheets[0];
      setDowntimeSheetName(firstSheet?.name ?? '');
      const suggestions = suggestDowntimeColumnMapping(firstSheet?.rows.length ? Object.keys(firstSheet.rows[0]) : []);
      const initial: Partial<Record<DowntimeFieldKey, string>> = {};
      suggestions.forEach((suggestion) => {
        if (suggestion.confidence === 'high' && suggestion.column) initial[suggestion.key] = suggestion.column;
      });
      setDowntimeMapping(initial);
      setView('data');
      if (!firstSheet?.rows.length) setFileError('The selected downtime file contains no tabular rows.');
    } catch (error) {
      setFileError(error instanceof Error ? error.message : 'The downtime file could not be read.');
    } finally {
      setIsReading(false);
    }
  };

  const changeSheet = (name: string) => {
    setSheetName(name);
    const selected = workbook?.sheets.find((sheet) => sheet.name === name);
    const suggestions = suggestColumnMapping(selected?.rows.length ? Object.keys(selected.rows[0]) : []);
    const next: Partial<Record<FieldKey, string>> = {};
    suggestions.forEach((suggestion) => {
      if (suggestion.confidence === 'high' && suggestion.column) next[suggestion.key] = suggestion.column;
    });
    setMapping(next);
  };


  const changeDowntimeSheet = (name: string) => {
    setDowntimeSheetName(name);
    const selected = downtimeWorkbook?.sheets.find((sheet) => sheet.name === name);
    const suggestions = suggestDowntimeColumnMapping(selected?.rows.length ? Object.keys(selected.rows[0]) : []);
    const next: Partial<Record<DowntimeFieldKey, string>> = {};
    suggestions.forEach((suggestion) => {
      if (suggestion.confidence === 'high' && suggestion.column) next[suggestion.key] = suggestion.column;
    });
    setDowntimeMapping(next);
  };

  const canImport = Boolean(
    mapping.date && mapping.lineId && mapping.plannedMinutes &&
    mapping.totalOutput && mapping.goodOutput &&
    (mapping.operatingMinutes || mapping.downtimeMinutes),
  );
  const canImportDowntime = Boolean(
    dataset.source === 'upload' && downtimeMapping.eventDate && downtimeMapping.eventLineId &&
    downtimeMapping.category && downtimeMapping.durationMinutes,
  );

  const importMappedData = () => {
    if (!activeSheet) return;
    const normalized = normalizeRows(activeSheet.rows, mapping);
    const nextDataset: Dataset = {
      name: workbook?.fileName ?? 'Uploaded production data',
      source: 'upload',
      productionRows: normalized,
      downtimeEvents: [],
    };
    setDataset(nextDataset);
    setInvestigationState(DEFAULT_ANALYSIS_VIEW_STATE);
    setActiveSessionId(null);
    setWorkbook(null);
    setDowntimeWorkbook(null);
    setDowntimeMapping({});
    setView('overview');
    const problems = validateDataset(nextDataset).filter((issue) => issue.severity === 'error').length;
    setNotice('Loaded ' + fmtNumber(normalized.length) + ' production rows. ' + problems + ' validation errors need attention.');
  };


  const importMappedDowntime = () => {
    if (!activeDowntimeSheet) return;
    const result = normalizeDowntimeEvents(activeDowntimeSheet.rows, downtimeMapping, dataset.productionRows);
    setDataset((current) => ({ ...current, downtimeEvents: result.events }));
    setInvestigationState(DEFAULT_ANALYSIS_VIEW_STATE);
    setActiveSessionId(null);
    setDowntimeWorkbook(null);
    setView('overview');
    setNotice(
      'Loaded ' + fmtNumber(result.events.length) + ' downtime events: ' +
      result.matched + ' linked, ' + result.ambiguous + ' ambiguous, ' + result.unmatched + ' unmatched. ' +
      'Unlinked events remain available for category-level Pareto analysis.',
    );
  };

  const resetDemo = () => {
    setDataset(initialDataset);
    setInvestigationState(DEFAULT_ANALYSIS_VIEW_STATE);
    setActiveSessionId(null);
    setWorkbook(null);
    setDowntimeWorkbook(null);
    setDowntimeMapping({});
    setFileError('');
    setNotice('Synthetic demo data restored.');
    setView('overview');
  };

  const exportCsv = () => {
    const columns: Array<keyof ProductionRecord> = [
      'id', 'sourceRecordId', 'date', 'shift', 'lineId', 'productId', 'plannedMinutes', 'operatingMinutes',
      'totalOutput', 'goodOutput', 'rejectedOutput', 'idealCycleTimeSeconds', 'plannedOutput',
    ];
    const csv = [columns.join(','), ...rows.map((row) => columns.map((column) => escapeCsvCell(row[column])).join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'analens-production-records.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const exportReport = () => {
    const html = buildAnalysisReport(dataset, kpis, issues, pareto);
    const safeName = dataset.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'manufacturing-analysis';
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'analens-' + safeName + '-report.html';
    anchor.click();
    URL.revokeObjectURL(url);
  };


  const openSaveDialog = () => {
    const activeName = savedSessions.find((session) => session.id === activeSessionId)?.name;
    setSessionName(activeName ?? dataset.name);
    setSessionStorageError('');
    setSaveDialogOpen(true);
  };

  const saveCurrentSession = async () => {
    const normalizedName = sessionName.trim();
    if (!normalizedName) {
      setSessionStorageError('Enter a name for this saved analysis.');
      return;
    }
    const existing = savedSessions.find((session) => session.id === activeSessionId);
    const now = new Date().toISOString();
    const session: AnalysisSession = {
      schemaVersion: SESSION_SCHEMA_VERSION,
      id: activeSessionId ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : 'session-' + Date.now() + '-' + Math.random().toString(36).slice(2)),
      name: normalizedName,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      dataset,
      viewState: investigationState,
    };
    try {
      const summary = await saveAnalysisSession(session);
      setSavedSessions((current) => [summary, ...current.filter((item) => item.id !== summary.id)]);
      setActiveSessionId(session.id);
      setSaveDialogOpen(false);
      setSessionStorageError('');
      setNotice('Saved "' + normalizedName + '" in this browser. The source records remain local.');
    } catch (error) {
      setSessionStorageError(error instanceof Error ? error.message : 'The analysis could not be saved.');
    }
  };

  const openSavedSession = async (id: string) => {
    try {
      const session = await loadAnalysisSession(id);
      const validRecordIds = new Set(session.dataset.productionRows.map((row) => row.id));
      const validEventIds = new Set(session.dataset.downtimeEvents.map((event) => event.id));
      setDataset(session.dataset);
      setWorkbook(null);
      setDowntimeWorkbook(null);
      setMapping({});
      setDowntimeMapping({});
      setFileError('');
      setInvestigationState({
        ...session.viewState,
        selectedRecordId: session.viewState.selectedRecordId && validRecordIds.has(session.viewState.selectedRecordId)
          ? session.viewState.selectedRecordId : null,
        selectedEventId: session.viewState.selectedEventId && validEventIds.has(session.viewState.selectedEventId)
          ? session.viewState.selectedEventId : null,
      });
      setActiveSessionId(session.id);
      setView('overview');
      setNotice('Opened saved analysis "' + session.name + '".');
      setSessionStorageError('');
    } catch (error) {
      setSessionStorageError(error instanceof Error ? error.message : 'The saved analysis could not be opened.');
    }
  };

  const renameSavedSession = async (id: string, name: string) => {
    try {
      const renamed = await renameAnalysisSession(id, name);
      setSavedSessions((current) => [renamed, ...current.filter((item) => item.id !== id)]);
      setSessionStorageError('');
      setNotice('Saved analysis renamed to "' + renamed.name + '".');
    } catch (error) {
      setSessionStorageError(error instanceof Error ? error.message : 'The saved analysis could not be renamed.');
      throw error;
    }
  };

  const deleteSavedSession = async (id: string) => {
    const target = savedSessions.find((session) => session.id === id);
    if (!window.confirm('Delete the saved analysis "' + (target?.name ?? 'Untitled analysis') + '" from this browser?')) return;
    try {
      await deleteAnalysisSession(id);
      setSavedSessions((current) => current.filter((item) => item.id !== id));
      if (activeSessionId === id) setActiveSessionId(null);
      setSessionStorageError('');
      setNotice('Saved analysis deleted from this browser.');
    } catch (error) {
      setSessionStorageError(error instanceof Error ? error.message : 'The saved analysis could not be deleted.');
    }
  };


  const exportSavedSession = async (id: string) => {
    try {
      const session = await loadAnalysisSession(id);
      const content = stringifyAnalysisSessionExport(session);
      const safeName = session.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'manufacturing-analysis';
      const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'analens-' + safeName + '-session.json';
      anchor.click();
      URL.revokeObjectURL(url);
      setSessionStorageError('');
    } catch (error) {
      setSessionStorageError(error instanceof Error ? error.message : 'The analysis package could not be exported.');
    }
  };

  const importSessionPackage = async (file: File) => {
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error('Analysis packages larger than 50 MB cannot be imported.');
      const imported = parseAnalysisSessionExport(await file.text());
      const now = new Date().toISOString();
      const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : 'session-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      const importedName = (imported.name + ' (imported)').slice(0, 80);
      const session: AnalysisSession = {
        ...imported,
        id,
        name: importedName,
        createdAt: now,
        updatedAt: now,
      };
      const summary = await saveAnalysisSession(session);
      setSavedSessions((current) => [summary, ...current.filter((item) => item.id !== id)]);
      setSessionStorageError('');
      setNotice('Imported "' + importedName + '" into this browser. The original saved analysis was not changed.');
    } catch (error) {
      setSessionStorageError(error instanceof Error ? error.message : 'The analysis package could not be imported.');
    }
  };

  const saveCurrentMappingProfile = async (
    kind: MappingProfileKind,
    headers: string[],
    mapping: Partial<Record<FieldKey | DowntimeFieldKey, string>>,
  ) => {
    const name = window.prompt('Name this ' + kind + ' mapping profile (maximum 80 characters):');
    if (!name?.trim()) return;
    const now = new Date().toISOString();
    const profile: MappingProfile = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : 'profile-' + Date.now() + '-' + Math.random().toString(36).slice(2),
      name,
      kind,
      headers,
      mapping,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await persistMappingProfile(profile);
      await refreshMappingProfiles();
      setNotice('Saved "' + name.trim() + '" as a local ' + kind + ' mapping profile.');
    } catch (error) {
      setSessionStorageError(error instanceof Error ? error.message : 'The mapping profile could not be saved.');
    }
  };

  const applyMappingProfile = (profile: MappingProfile) => {
    if (profile.kind === 'production') {
      setMapping(profile.mapping as Partial<Record<FieldKey, string>>);
    } else {
      setDowntimeMapping(profile.mapping as Partial<Record<DowntimeFieldKey, string>>);
    }
    setNotice('Applied mapping profile "' + profile.name + '". Review the mapped fields before importing.');
  };

  const removeMappingProfile = async (id: string) => {
    const target = mappingProfiles.find((profile) => profile.id === id);
    if (!window.confirm('Delete mapping profile "' + (target?.name ?? 'Untitled profile') + '" from this browser?')) return;
    try {
      await deleteMappingProfile(id);
      setMappingProfiles((current) => current.filter((profile) => profile.id !== id));
      setSessionStorageError('');
      setNotice('Mapping profile deleted from this browser.');
    } catch (error) {
      setSessionStorageError(error instanceof Error ? error.message : 'The mapping profile could not be deleted.');
    }
  };

  const exportDowntimeCsv = () => {
    const columns = ['id', 'productionRecordId', 'date', 'shift', 'lineId', 'category', 'durationMinutes', 'startTime', 'linkStatus', 'sourceRow'] as const;
    const csv = [
      columns.join(','),
      ...dataset.downtimeEvents.map((event) => columns.map((column) => escapeCsvCell(event[column])).join(',')),
    ].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'analens-downtime-events.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><span>A</span><i /></div>
          <div><div className="brand-name">AnaLens</div><div className="brand-caption">MANUFACTURING INTELLIGENCE</div></div>
        </div>

        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          <button className={view === 'overview' ? 'nav-item active' : 'nav-item'} onClick={() => setView('overview')}>
            <LayoutDashboard size={17} /><span>Overview</span>
          </button>
          <button className={view === 'data' ? 'nav-item active' : 'nav-item'} onClick={() => setView('data')}>
            <Database size={17} /><span>Data workspace</span>
          </button>
          <button className={view === 'method' ? 'nav-item active' : 'nav-item'} onClick={() => setView('method')}>
            <BookOpen size={17} /><span>Methodology</span>
          </button>
          <button className={view === 'sessions' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('sessions'); void refreshSavedSessions(); }}>
            <FolderOpen size={17} /><span>Saved analyses</span>
          </button>
          <button className={view === 'comparison' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('comparison'); void refreshSavedSessions(); }}>
            <BarChart3 size={17} /><span>Compare analyses</span>
          </button>
        </nav>

        <div className="sidebar-separator" />
        <div className="workspace-label">DATA SOURCE</div>
        <div className="source-card">
          <div className="source-icon"><FileSpreadsheet size={16} /></div>
          <div className="source-meta">
            <strong>{dataset.source === 'demo' ? 'Synthetic demo' : 'Uploaded file'}</strong>
            <span>{fmtNumber(rows.length)} production rows</span>
          </div>
          <span className="source-dot" />
        </div>
        <button className="sidebar-upload" onClick={openProductionPicker}>
          <UploadCloud size={16} /> Import data
        </button>
        <input ref={inputRef} className="sr-only" type="file" accept=".csv,.txt,.xlsx,.xls" onChange={(event) => { const file = event.target.files?.[0]; if (uploadKind === 'downtime') void handleDowntimeFile(file); else void handleFile(file); event.target.value = ''; }} />

        <div className="sidebar-bottom">
          <div className="privacy-note"><ShieldCheck size={16} /><span>Files are processed in this browser. Source records are not uploaded to an AnaLens server.</span></div>
          <div className="profile-row"><div className="profile-avatar">AL</div><div><strong>Local workspace</strong><span>No account required</span></div><span className="online-dot" /></div>
          <div className="version-label">ANA LENS · PREVIEW 0.1</div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>{view === 'overview' ? 'Overview' : view === 'data' ? 'Data workspace' : view === 'sessions' ? 'Saved analyses' : view === 'comparison' ? 'Compare analyses' : 'Methodology'}</strong></div>
          <div className="topbar-right">
            <span className={dataset.source === 'demo' ? 'demo-pill' : 'live-pill'}><span />{dataset.source === 'demo' ? 'SYNTHETIC DATA' : 'LOCAL DATA'}</span>
            <button className="icon-button topbar-help" title="Methodology" onClick={() => setView('method')}><CircleHelp size={17} /></button>
          </div>
        </header>

        {notice && <div className="notice-banner"><CheckCircle2 size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={15} /></button></div>}

        {view === 'overview' && (
          <Overview
            dataset={dataset}
            issues={issues}
            viewState={investigationState}
            onViewStateChange={setInvestigationState}
            onImport={openProductionPicker}
            onExport={exportCsv}
            onExportReport={exportReport}
            onExportDowntime={exportDowntimeCsv}
            onReset={resetDemo}
            onSaveSession={openSaveDialog}
          />
        )}
        {view === 'sessions' && (
          <SessionsWorkspace
            sessions={savedSessions}
            error={sessionStorageError}
            onRefresh={() => { void refreshSavedSessions(); }}
            onSaveCurrent={openSaveDialog}
            onOpen={(id) => { void openSavedSession(id); }}
            onRename={renameSavedSession}
            onDelete={(id) => { void deleteSavedSession(id); }}
            onExportPackage={(id) => { void exportSavedSession(id); }}
            onImportPackage={(file) => { void importSessionPackage(file); }}
          />
        )}
        {view === 'comparison' && (
          <ComparisonWorkspace
            sessions={savedSessions}
            error={sessionStorageError}
            onRefresh={() => { void refreshSavedSessions(); }}
          />
        )}
        {view === 'data' && (
          <DataWorkspace
            dataset={dataset}
            storageError={sessionStorageError}
            mappingProfiles={mappingProfiles}
            onSaveMappingProfile={saveCurrentMappingProfile}
            onApplyMappingProfile={applyMappingProfile}
            onDeleteMappingProfile={(id) => { void removeMappingProfile(id); }}
            workbook={workbook}
            sheetName={sheetName}
            activeRows={activeSheet?.rows ?? []}
            headers={headers}
            mapping={mapping}
            fileError={fileError}
            isReading={isReading}
            canImport={canImport}
            downtimeWorkbook={downtimeWorkbook}
            downtimeSheetName={downtimeSheetName}
            downtimeRows={activeDowntimeSheet?.rows ?? []}
            downtimeHeaders={downtimeHeaders}
            downtimeMapping={downtimeMapping}
            canImportDowntime={canImportDowntime}
            onSheetChange={changeSheet}
            onMappingChange={(key, value) => setMapping((current) => ({ ...current, [key]: value || undefined }))}
            onImport={importMappedData}
            onOpenPicker={openProductionPicker}
            onOpenDowntimePicker={openDowntimePicker}
            onDowntimeSheetChange={changeDowntimeSheet}
            onDowntimeMappingChange={(key, value) => setDowntimeMapping((current) => ({ ...current, [key]: value || undefined }))}
            onImportDowntime={importMappedDowntime}
            onReset={resetDemo}
          />
        )}
        {view === 'method' && <Methodology />}
        {saveDialogOpen && (
          <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSaveDialogOpen(false); }}>
            <section className="session-save-dialog" role="dialog" aria-modal="true" aria-labelledby="save-session-title">
              <div className="panel-heading"><div><h3 id="save-session-title">Save analysis session</h3><p>Store this dataset and its investigation state in this browser.</p></div><button className="icon-button" onClick={() => setSaveDialogOpen(false)} aria-label="Close save dialog"><X size={17} /></button></div>
              <label className="session-name-field"><span>SESSION NAME</span><input autoFocus maxLength={80} value={sessionName} onChange={(event) => setSessionName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void saveCurrentSession(); }} /></label>
              <div className="session-save-summary"><span>{fmtNumber(dataset.productionRows.length)} production records</span><span>{fmtNumber(dataset.downtimeEvents.length)} downtime events</span><span>{dataset.source === 'demo' ? 'Synthetic demo' : 'Uploaded data'}</span></div>
              <p className="session-local-note"><ShieldCheck size={14} />Data is saved locally in this browser profile. It is not uploaded or synced to a server.</p>
              {sessionStorageError && <div className="file-error"><AlertTriangle size={14} />{sessionStorageError}</div>}
              <div className="session-dialog-actions"><button className="button-secondary" onClick={() => setSaveDialogOpen(false)}>Cancel</button><button className="button-primary" onClick={() => void saveCurrentSession()} disabled={!sessionName.trim()}>Save session <Save size={14} /></button></div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

function Overview({ dataset, issues, viewState, onViewStateChange, onImport, onExport, onExportReport, onExportDowntime, onReset, onSaveSession }: {
  dataset: Dataset; issues: QualityIssue[]; viewState: AnalysisViewState;
  onViewStateChange: (next: AnalysisViewState) => void;
  onImport: () => void; onExport: () => void; onExportReport: () => void; onExportDowntime: () => void; onReset: () => void; onSaveSession: () => void;
}) {
  const filters = viewState.filters;
  const selectedRecordId = viewState.selectedRecordId;
  const selectedEventId = viewState.selectedEventId;
  const selectedIssue = viewState.selectedIssue;
  const showAllRecords = viewState.showAllRecords;
  const showAllIssues = viewState.showAllIssues;
  const updateViewState = (patch: Partial<AnalysisViewState>) => onViewStateChange({ ...viewState, ...patch });
  const setFilters = (next: typeof filters | ((current: typeof filters) => typeof filters)) => {
    updateViewState({ filters: typeof next === 'function' ? next(filters) : next });
  };
  const setShowAllRecords = (next: boolean | ((current: boolean) => boolean)) => {
    updateViewState({ showAllRecords: typeof next === 'function' ? next(showAllRecords) : next });
  };
  const setShowAllIssues = (next: boolean | ((current: boolean) => boolean)) => {
    updateViewState({ showAllIssues: typeof next === 'function' ? next(showAllIssues) : next });
  };

  const lines = Array.from(new Set(dataset.productionRows.map((row) => row.lineId).filter(Boolean))).sort();
  const shifts = Array.from(new Set(dataset.productionRows.map((row) => row.shift).filter((value): value is string => Boolean(value)))).sort();
  const products = Array.from(new Set(dataset.productionRows.map((row) => row.productId).filter((value): value is string => Boolean(value)))).sort();
  const categories = Array.from(new Set(dataset.downtimeEvents.map((event) => event.category).filter(Boolean))).sort();

  const filteredProductionRows = filterProductionRows(dataset.productionRows, filters);
  const filteredRecordIds = new Set(filteredProductionRows.map((row) => row.id));
  const baseScopedEvents = filterDowntimeEvents(dataset.downtimeEvents, dataset.productionRows, {
    ...filters,
    category: 'all',
  });
  const filteredEvents = baseScopedEvents.filter((event) => filters.category === 'all' || event.category === filters.category);
  const scopedEventIds = new Set(filteredEvents.map((event) => event.id));
  const scopedIssues = issues.filter((issue) => {
    if (issue.sourceType === 'production' && issue.sourceId) return filteredRecordIds.has(issue.sourceId);
    if (issue.sourceType === 'downtime' && issue.sourceId) return scopedEventIds.has(issue.sourceId);
    return true;
  });

  const kpis = calculateKpis(filteredProductionRows);
  const pareto = downtimePareto(baseScopedEvents);
  const errorCount = scopedIssues.filter((issue) => issue.severity === 'error').length;
  const warningCount = scopedIssues.filter((issue) => issue.severity === 'warning').length;
  const eventsTotal = baseScopedEvents.reduce((sum, event) =>
    sum + (Number.isFinite(event.durationMinutes) && event.durationMinutes > 0 ? event.durationMinutes : 0), 0);

  const lineGroups = new Map<string, ProductionRecord[]>();
  filteredProductionRows.forEach((row) => lineGroups.set(row.lineId, [...(lineGroups.get(row.lineId) ?? []), row]));
  const lineScores = Array.from(lineGroups.entries()).map(([line, values]) => ({ line, oee: calculateKpis(values).oee.value }));
  const lowestLine = lineScores.length > 1 ? lineScores.filter((item) => item.oee !== null).sort((a, b) => (a.oee ?? 0) - (b.oee ?? 0))[0] : undefined;
  const topLoss = pareto[0];
  const daily = Array.from(new Set(filteredProductionRows.map((row) => row.date))).sort().map((date) => ({
    date,
    good: filteredProductionRows.filter((row) => row.date === date).reduce((sum, row) => sum + (row.goodOutput ?? 0), 0),
    total: filteredProductionRows.filter((row) => row.date === date).reduce((sum, row) => sum + (row.totalOutput ?? 0), 0),
  }));

  const selectedRecord = selectedRecordId ? dataset.productionRows.find((row) => row.id === selectedRecordId) ?? null : null;
  const selectedEvent = selectedEventId ? dataset.downtimeEvents.find((event) => event.id === selectedEventId) ?? null : null;
  const relatedEvents = selectedRecord
    ? dataset.downtimeEvents.filter((event) => event.productionRecordId === selectedRecord.id)
    : selectedEvent ? [selectedEvent] : [];
  const selectedSourceIds = new Set([
    ...(selectedRecord ? [selectedRecord.id] : []),
    ...relatedEvents.map((event) => event.id),
  ]);
  const selectedSourceIssues = issues.filter((issue) => issue.sourceId && selectedSourceIds.has(issue.sourceId));
  const visibleRecords = showAllRecords ? filteredProductionRows : filteredProductionRows.slice(0, 10);
  const visibleIssues = showAllIssues ? scopedIssues : scopedIssues.slice(0, 12);

  const clearFilters = () => setFilters(DEFAULT_ANALYSIS_VIEW_STATE.filters);
  const inspectRecord = (record: ProductionRecord) => {
    updateViewState({ selectedRecordId: record.id, selectedEventId: null, selectedIssue: null });
  };
  const inspectEvent = (event: Dataset['downtimeEvents'][number]) => {
    updateViewState({ selectedEventId: event.id, selectedRecordId: event.productionRecordId, selectedIssue: null });
  };
  const inspectIssue = (issue: QualityIssue) => {
    if (issue.sourceType === 'production' && issue.sourceId) {
      updateViewState({ selectedIssue: issue, selectedRecordId: issue.sourceId, selectedEventId: null });
    } else if (issue.sourceType === 'downtime' && issue.sourceId) {
      const event = dataset.downtimeEvents.find((item) => item.id === issue.sourceId);
      updateViewState({ selectedIssue: issue, selectedEventId: event?.id ?? null, selectedRecordId: event?.productionRecordId ?? null });
    } else {
      updateViewState({ selectedIssue: issue, selectedRecordId: null, selectedEventId: null });
    }
  };
  const clearSelection = () => updateViewState({ selectedRecordId: null, selectedEventId: null, selectedIssue: null });

  return (
    <div className="page-content">
      <section className="page-heading">
        <div>
          <div className="eyebrow">OPERATIONS INTELLIGENCE <span className="eyebrow-line" /></div>
          <h1>See where production time goes.</h1>
          <p>Turn production records into a clearer picture of performance, losses, and improvement opportunities.</p>
        </div>
        <div className="heading-actions">
          <button className="button-secondary" onClick={onSaveSession}><Save size={15} />Save analysis</button>
          <button className="button-secondary" onClick={onExportReport}><FileDown size={15} />Download report</button>
          <button className="button-secondary" onClick={onReset}><RefreshCw size={15} />Reset demo</button>
          <button className="button-primary" onClick={onImport}><UploadCloud size={16} />Import your data</button>
        </div>
      </section>

      <section className="dataset-strip">
        <div className="dataset-main"><div className="dataset-symbol"><FactorySymbol /></div><div><strong>{dataset.name}</strong><span>{dataset.source === 'demo' ? 'Illustrative precision-components manufacturer' : 'Processed locally in this browser'}</span></div></div>
        <div className="dataset-facts"><div><span>PERIOD</span><strong>{filteredProductionRows.length ? filteredProductionRows[0].date + ' — ' + filteredProductionRows[filteredProductionRows.length - 1].date : '—'}</strong></div><div><span>LINES</span><strong>{new Set(filteredProductionRows.map((row) => row.lineId)).size}</strong></div><div><span>RECORDS</span><strong>{fmtNumber(filteredProductionRows.length)}</strong></div></div>
      </section>

      <section className="investigation-filters panel">
        <div className="filter-heading"><div><Filter size={15} /><strong>Analysis scope</strong><span>Line, shift, and product scope the KPIs; category narrows downtime events and related findings.</span></div><button className="small-action" onClick={clearFilters}>Clear filters</button></div>
        <div className="filter-controls">
          <label><span>PRODUCTION LINE</span><select value={filters.line} onChange={(event) => setFilters((current) => ({ ...current, line: event.target.value }))}><option value="all">All lines</option>{lines.map((line) => <option key={line} value={line}>{line}</option>)}</select></label>
          <label><span>SHIFT</span><select value={filters.shift} onChange={(event) => setFilters((current) => ({ ...current, shift: event.target.value }))}><option value="all">All shifts</option>{shifts.map((shift) => <option key={shift} value={shift}>{shift}</option>)}</select></label>
          <label><span>PRODUCT</span><select value={filters.product} onChange={(event) => setFilters((current) => ({ ...current, product: event.target.value }))}><option value="all">All products</option>{products.map((product) => <option key={product} value={product}>{product}</option>)}</select></label>
          <label><span>DOWNTIME CATEGORY</span><select value={filters.category} onChange={(event) => setFilters((current) => ({ ...current, category: event.target.value }))}><option value="all">All categories</option>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
        </div>
      </section>

      <section className="section-heading"><div><h2>Performance snapshot</h2><p>{filters.line === 'all' && filters.shift === 'all' && filters.product === 'all' ? 'Aggregated across the selected dataset' : 'Aggregated across the filtered production records'}</p></div><span className="section-context">SHIFT-LEVEL VIEW</span></section>
      <section className="metric-grid">
        <MetricCard title="Overall equipment effectiveness" value={fmtPercent(kpis.oee)} metric={kpis.oee} icon={<Gauge size={17} />} tone="navy" description="Availability × performance × quality" />
        <MetricCard title="Availability" value={fmtPercent(kpis.availability)} metric={kpis.availability} icon={<Clock3 size={17} />} tone="blue" description="Operating time / planned time" />
        <MetricCard title="Performance" value={fmtPercent(kpis.performance)} metric={kpis.performance} icon={<Activity size={17} />} tone="violet" description="Ideal cycle output / operating time" />
        <MetricCard title="Quality" value={fmtPercent(kpis.quality)} metric={kpis.quality} icon={<CheckCircle2 size={17} />} tone="green" description="Good output / total output" />
      </section>

      <section className="analysis-grid">
        <div className="panel trend-panel">
          <div className="panel-heading"><div><h3>Good output trend</h3><p>Accepted units produced by day</p></div><span className="panel-tag">FILTERED PERIOD</span></div>
          {daily.length > 1 ? <TrendChart values={daily.map((item) => item.good)} labels={daily.map((item) => item.date)} /> : <EmptyChart message="Add dated production records to view a trend." />}
          <div className="chart-legend"><span><i className="legend-dot blue-dot" />Good output</span><span className="chart-legend-note">{fmtNumber(kpis.goodOutput)} accepted units</span></div>
        </div>
        <div className="panel loss-panel">
          <div className="panel-heading"><div><h3>Downtime contribution</h3><p>Where recorded downtime accumulates</p></div><span className="panel-tag">PARETO</span></div>
          {pareto.length > 0 ? (
            <div className="pareto-list">
              {pareto.slice(0, 5).map((item, index) => (
                <button type="button" className={'pareto-item pareto-button ' + (filters.category === item.category ? 'selected' : '')} key={item.category} onClick={() => setFilters((current) => ({ ...current, category: current.category === item.category ? 'all' : item.category }))}>
                  <div className="pareto-label"><span>{String(index + 1).padStart(2, '0')}</span><strong>{item.category}</strong><b>{item.share.toFixed(1)}%</b></div>
                  <div className="pareto-track"><div className="pareto-fill" style={{ width: (item.share * 100) + '%' }} /></div>
                  <div className="pareto-minutes">{fmtNumber(item.minutes)} min · select to investigate</div>
                </button>
              ))}
              <div className="pareto-total"><span>Total categorized downtime</span><strong>{fmtHours(eventsTotal)}</strong></div>
            </div>
          ) : <EmptyChart message="No categorized downtime events are mapped. Import an event log to enable Pareto analysis." />}
        </div>
      </section>

      <section className="lower-grid">
        <div className="panel findings-panel">
          <div className="panel-heading"><div><h3>Signals worth investigating</h3><p>Evidence-led observations, not automated root-cause claims</p></div><span className="insight-count"><Sparkles size={13} />{topLoss || lowestLine ? 'INSIGHTS' : 'NO SIGNALS'}</span></div>
          <div className="finding-list">
            {topLoss && <Finding icon={<Wrench size={16} />} accent="amber" title={topLoss.category + ' is the largest recorded downtime category'} evidence={fmtNumber(topLoss.minutes) + ' minutes · ' + topLoss.share.toFixed(1) + '% of categorized downtime'} action="Select this Pareto category to inspect the contributing events, lines, shifts, and production records." />}
            {lowestLine && <Finding icon={<BarChart3 size={16} />} accent="blue" title={lowestLine.line + ' has the lowest calculated OEE'} evidence={'Calculated OEE: ' + (lowestLine.oee! * 100).toFixed(1) + '%, compared with the other lines in this dataset.'} action="Use the production-line filter to examine the underlying records and component KPIs." />}
            {kpis.rejectRate.value !== null && <Finding icon={<AlertCircle size={16} />} accent="rose" title="Quality losses are visible in the production totals" evidence={'Rejected quantity is ' + (kpis.rejectRate.value * 100).toFixed(2) + '% of recorded total output.'} action="Filter by product and shift to locate where rejected quantities are recorded." />}
            {!topLoss && !lowestLine && <div className="empty-inline">No evidence-backed findings can be generated from the current fields. Add categorized downtime and line identifiers to enable comparisons.</div>}
          </div>
          <div className="evidence-footnote"><Info size={13} />Findings describe patterns in the uploaded records. They do not establish causation.</div>
        </div>

        <div className="panel quality-panel">
          <div className="panel-heading"><div><h3>Data quality</h3><p>Validation before interpretation</p></div><ShieldCheck size={18} className="panel-heading-icon" /></div>
          <div className="quality-summary">
            <div className="quality-number"><strong>{fmtNumber(scopedIssues.length)}</strong><span>findings in scope</span></div>
            <div className="quality-status"><span className="quality-status-item"><i className="severity-dot error-dot" />{errorCount} errors</span><span className="quality-status-item"><i className="severity-dot warning-dot" />{warningCount} warnings</span></div>
          </div>
          <div className="quality-bar"><span className="quality-bar-error" style={{ width: (scopedIssues.length ? errorCount / scopedIssues.length * 100 : 0) + '%' }} /><span className="quality-bar-warning" style={{ width: (scopedIssues.length ? warningCount / scopedIssues.length * 100 : 0) + '%' }} /></div>
          <div className="quality-message">
            {errorCount === 0 ? <CheckCircle2 size={16} className="good-icon" /> : <AlertTriangle size={16} className="warn-icon" />}
            <span>{errorCount === 0 ? 'No blocking validation errors were found in this scope.' : 'Inspect the affected source rows before relying on aggregated KPIs.'}</span>
          </div>
          <div className="quality-last">
            <div><span>Planned production</span><strong>{fmtHours(kpis.plannedMinutes)}</strong></div>
            <div><span>Operating time</span><strong>{fmtHours(kpis.operatingMinutes)}</strong></div>
            <div><span>Total output</span><strong>{fmtNumber(kpis.totalOutput)}</strong></div>
          </div>
          <div className="quality-footnote">Open a validation finding below to inspect its source record or downtime event.</div>
        </div>
      </section>

      <section className="panel investigation-panel">
        <div className="panel-heading">
          <div><h3>Operational investigation</h3><p>Trace KPI deviations and validation findings back to their source records.</p></div>
          <span className="panel-tag">{fmtNumber(filteredProductionRows.length)} RECORDS · {fmtNumber(filteredEvents.length)} EVENTS</span>
        </div>
        <div className="investigation-grid">
          <div className="investigation-block">
            <div className="investigation-block-heading"><strong>Production records</strong><span>{fmtNumber(filteredProductionRows.length)} in current scope</span></div>
            {filteredProductionRows.length ? (
              <div className="table-wrap investigation-table-wrap">
                <table><thead><tr><th>SOURCE ROW</th><th>DATE</th><th>SHIFT</th><th>LINE</th><th>PRODUCT</th><th>GOOD / TOTAL</th><th></th></tr></thead>
                  <tbody>{visibleRecords.map((row) => <tr key={row.id} className={selectedRecordId === row.id ? 'selected-record-row' : ''}>
                    <td>{row.sourceRow ?? 'Demo'}</td><td>{row.date}</td><td>{row.shift ?? '—'}</td><td>{row.lineId}</td><td>{row.productId ?? '—'}</td><td>{row.goodOutput === null ? '—' : fmtNumber(row.goodOutput)} / {row.totalOutput === null ? '—' : fmtNumber(row.totalOutput)}</td>
                    <td><button className="table-inspect-button" onClick={() => inspectRecord(row)}><Eye size={13} />Inspect</button></td>
                  </tr>)}</tbody>
                </table>
              </div>
            ) : <div className="empty-inline">No production records match these filters.</div>}
            {filteredProductionRows.length > 10 && <button className="text-action" onClick={() => setShowAllRecords((current) => !current)}>{showAllRecords ? 'Show fewer records' : 'Show all ' + fmtNumber(filteredProductionRows.length) + ' records'} <ArrowUpRight size={14} /></button>}
          </div>

          <div className="investigation-block">
            <div className="investigation-block-heading"><strong>Validation findings</strong><span>{fmtNumber(scopedIssues.length)} in current scope</span></div>
            {scopedIssues.length ? (
              <div className="investigation-issue-list">
                {visibleIssues.map((issue, index) => (
                  <div className={'investigation-issue ' + (selectedIssue === issue ? 'selected' : '')} key={(issue.sourceId ?? 'dataset') + '-' + issue.code + '-' + index}>
                    <div className={'issue-severity ' + issue.severity}>{issue.severity}</div>
                    <div className="investigation-issue-copy"><strong>{issue.code}</strong><span>{issue.message}</span><small>{issue.sourceType === 'production' ? 'Production record' : issue.sourceType === 'downtime' ? 'Downtime event' : 'Dataset-level'}{issue.row ? ' · source row ' + issue.row : ''}{issue.field ? ' · ' + issue.field : ''}</small></div>
                    <button className="table-inspect-button" onClick={() => inspectIssue(issue)} disabled={!issue.sourceId}><Eye size={13} />Inspect</button>
                  </div>
                ))}
              </div>
            ) : <div className="empty-inline">No validation findings in the current scope.</div>}
            {scopedIssues.length > 12 && <button className="text-action" onClick={() => setShowAllIssues((current) => !current)}>{showAllIssues ? 'Show fewer findings' : 'Show all ' + fmtNumber(scopedIssues.length) + ' findings'} <ArrowUpRight size={14} /></button>}
          </div>
        </div>

        {(selectedRecord || selectedEvent || selectedIssue) && (
          <div className="source-detail">
            <div className="source-detail-heading">
              <div><span className="panel-tag">SOURCE TRACE</span><h4>{selectedRecord ? selectedRecord.lineId + ' · ' + selectedRecord.date + ' · Shift ' + (selectedRecord.shift ?? '—') : selectedEvent ? 'Downtime event · ' + selectedEvent.date : 'Dataset-level validation finding'}</h4><p>{selectedRecord ? 'Record ID: ' + selectedRecord.id + (selectedRecord.sourceRecordId ? ' · source key: ' + selectedRecord.sourceRecordId : '') + (selectedRecord.sourceRow ? ' · worksheet row: ' + selectedRecord.sourceRow : '') : selectedEvent ? 'Event ID: ' + selectedEvent.id + (selectedEvent.sourceRow ? ' · worksheet row: ' + selectedEvent.sourceRow : '') : 'No individual source row is associated with this finding.'}</p></div>
              <button className="small-action" onClick={clearSelection}>Close details <X size={13} /></button>
            </div>
            {selectedIssue && <div className={'selected-finding ' + selectedIssue.severity}><span className="issue-severity">{selectedIssue.severity}</span><strong>{selectedIssue.code}</strong><p>{selectedIssue.message}</p></div>}
            {selectedRecord?.sourceData && <SourceSnapshot title="Original production worksheet row" sourceData={selectedRecord.sourceData} />}
            {selectedEvent?.sourceData && <SourceSnapshot title="Original downtime worksheet row" sourceData={selectedEvent.sourceData} />}
            {selectedRecord && (
              <div className="source-record-grid">
                <div><span>PLANNED TIME</span><strong>{selectedRecord.plannedMinutes ?? '—'} min</strong></div>
                <div><span>OPERATING TIME</span><strong>{selectedRecord.operatingMinutes ?? '—'} min</strong></div>
                <div><span>TOTAL OUTPUT</span><strong>{selectedRecord.totalOutput === null ? '—' : fmtNumber(selectedRecord.totalOutput)}</strong></div>
                <div><span>GOOD OUTPUT</span><strong>{selectedRecord.goodOutput === null ? '—' : fmtNumber(selectedRecord.goodOutput)}</strong></div>
                <div><span>REJECTED</span><strong>{selectedRecord.rejectedOutput === null ? '—' : fmtNumber(selectedRecord.rejectedOutput)}</strong></div>
                <div><span>IDEAL CYCLE TIME</span><strong>{selectedRecord.idealCycleTimeSeconds ?? '—'} sec</strong></div>
              </div>
            )}
            <div className="source-events">
              <div className="investigation-block-heading"><strong>{selectedRecord ? 'Linked downtime events' : 'Event detail'}</strong><span>{relatedEvents.length} event(s)</span></div>
              {relatedEvents.length ? <div className="table-wrap"><table><thead><tr><th>EVENT ROW</th><th>CATEGORY</th><th>DURATION</th><th>START</th><th>LINK STATUS</th><th></th></tr></thead><tbody>
                {relatedEvents.map((event) => <tr key={event.id} className={selectedEventId === event.id ? 'selected-record-row' : ''}><td>{event.sourceRow ?? 'Demo'}</td><td>{event.category}</td><td>{fmtNumber(event.durationMinutes)} min</td><td>{event.startTime ?? '—'}</td><td>{event.linkStatus}</td><td><button className="table-inspect-button" onClick={() => inspectEvent(event)}><Eye size={13} />Inspect</button></td></tr>)}
              </tbody></table></div> : <div className="empty-inline">No linked downtime events are available for this record.</div>}
            </div>
            {selectedRecord && <div className="source-related-issues"><strong>Findings associated with this record and its linked events</strong>{selectedSourceIssues.length ? selectedSourceIssues.map((issue, index) => <div className="source-related-issue" key={issue.code + '-' + index}><span className={'issue-severity ' + issue.severity}>{issue.severity}</span><strong>{issue.code}</strong><span>{issue.message}</span></div>) : <p>No validation findings are directly attached to this source record.</p>}</div>}
          </div>
        )}
      </section>

      <section className="panel records-panel">
        <div className="panel-heading"><div><h3>Export selected dataset</h3><p>Exports the complete loaded dataset, independent of the investigation filters.</p></div><div className="record-export-actions"><button className="small-action" onClick={onExport}><ArrowDownToLine size={14} />Production CSV</button>{dataset.downtimeEvents.length > 0 && <button className="small-action" onClick={onExportDowntime}><ArrowDownToLine size={14} />Downtime CSV</button>}</div></div>
      </section>
    </div>
  );
}


function SourceSnapshot({ title, sourceData }: { title: string; sourceData: Record<string, unknown> }) {
  const displayValue = (value: unknown): string => {
    if (value === null || value === undefined || value === '') return '—';
    if (value instanceof Date) return value.toLocaleString();
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  };
  const entries = Object.entries(sourceData);
  return (
    <div className="source-snapshot">
      <div className="investigation-block-heading"><strong>{title}</strong><span>{entries.length} source columns</span></div>
      {entries.length ? <div className="source-snapshot-grid">{entries.map(([key, value]) => <div key={key}><span>{key}</span><strong>{displayValue(value)}</strong></div>)}</div> : <p>No original source columns were retained for this record.</p>}
    </div>
  );
}

function MetricCard({ title, value, metric, icon, tone, description }: {
  title: string; value: string; metric: Metric; icon: ReactNode; tone: string; description: string;
}) {
  return (
    <div className="metric-card">
      <div className="metric-top"><span>{title}</span><span className={'metric-icon ' + tone}>{icon}</span></div>
      <div className="metric-value">{value}</div>
      <div className="metric-foot"><span>{description}</span><span className={'metric-status ' + metric.status}>{metric.status === 'calculated' ? 'Calculated' : metric.status === 'limited' ? 'Limited' : 'Unavailable'}</span></div>
    </div>
  );
}

function TrendChart({ values, labels }: { values: number[]; labels: string[] }) {
  const width = 680;
  const height = 210;
  const padX = 12;
  const padY = 18;
  const maximum = Math.max(...values, 1) * 1.08;
  const points = values.map((value, index) => {
    const x = padX + (index / Math.max(values.length - 1, 1)) * (width - padX * 2);
    const y = height - padY - (value / maximum) * (height - padY * 2);
    return { x, y };
  });
  const line = points.map((point) => point.x + ',' + point.y).join(' ');
  const area = 'M ' + points[0].x + ' ' + (height - padY) + ' L ' + points.map((point) => point.x + ' ' + point.y).join(' L ') + ' L ' + points[points.length - 1].x + ' ' + (height - padY) + ' Z';
  return (
    <div className="trend-chart">
      <div className="chart-y-labels"><span>{fmtNumber(maximum)}</span><span>{fmtNumber(maximum / 2)}</span><span>0</span></div>
      <svg viewBox={'0 0 ' + width + ' ' + height} role="img" aria-label="Daily good output trend">
        <defs><linearGradient id="trendFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#527ce8" stopOpacity=".2" /><stop offset="100%" stopColor="#527ce8" stopOpacity="0" /></linearGradient></defs>
        {[0.25, 0.5, 0.75].map((fraction) => <line key={fraction} x1="0" x2={width} y1={padY + (height - padY * 2) * fraction} y2={padY + (height - padY * 2) * fraction} stroke="#edf0f5" strokeDasharray="3 5" />)}
        <path d={area} fill="url(#trendFill)" />
        <polyline points={line} fill="none" stroke="#4b74dd" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" />
        {points.filter((_, index) => index === 0 || index === points.length - 1 || index === Math.floor(points.length / 2)).map((point, index) => <circle key={index} cx={point.x} cy={point.y} r="4" fill="#fff" stroke="#4b74dd" strokeWidth="2" />)}
      </svg>
      <div className="chart-x-labels"><span>{labels[0]}</span><span>{labels[Math.floor(labels.length / 2)]}</span><span>{labels[labels.length - 1]}</span></div>
    </div>
  );
}

function EmptyChart({ message }: { message: string }) {
  return <div className="empty-chart"><BarChart3 size={24} /><p>{message}</p></div>;
}

function Finding({ icon, accent, title, evidence, action }: { icon: React.ReactNode; accent: string; title: string; evidence: string; action: string }) {
  return (
    <article className="finding">
      <div className={'finding-icon ' + accent}>{icon}</div>
      <div className="finding-copy"><h4>{title}</h4><div className="finding-evidence">{evidence}</div><p>{action}</p></div>
      <ArrowUpRight size={15} className="finding-arrow" />
    </article>
  );
}

function MappingProfileToolbar({ kind, profiles, selectedId, mappedCount, onSelect, onSave, onDelete }: {
  kind: MappingProfileKind;
  profiles: MappingProfile[];
  selectedId: string;
  mappedCount: number;
  onSelect: (id: string) => void;
  onSave: () => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="mapping-profile-toolbar">
      <label><span>SAVED {kind.toUpperCase()} MAPPINGS</span><select value={selectedId} onChange={(event) => onSelect(event.target.value)}><option value="">Apply a saved mapping…</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></label>
      <div className="mapping-profile-actions">
        <button className="small-action" onClick={onSave} disabled={!mappedCount}><Save size={13} />Save profile</button>
        <button className="small-action danger-action" onClick={() => onDelete(selectedId)} disabled={!selectedId}><Trash2 size={13} />Delete</button>
      </div>
    </div>
  );
}

function DataWorkspace({ dataset, storageError, mappingProfiles, onSaveMappingProfile, onApplyMappingProfile, onDeleteMappingProfile, workbook, sheetName, activeRows, headers, mapping, fileError, isReading, canImport, downtimeWorkbook, downtimeSheetName, downtimeRows, downtimeHeaders, downtimeMapping, canImportDowntime, onSheetChange, onMappingChange, onImport, onOpenPicker, onOpenDowntimePicker, onDowntimeSheetChange, onDowntimeMappingChange, onImportDowntime, onReset }: {
  dataset: Dataset; storageError: string; mappingProfiles: MappingProfile[]; workbook: ImportedWorkbook | null; sheetName: string; activeRows: Array<Record<string, unknown>>;
  headers: string[]; mapping: Partial<Record<FieldKey, string>>; fileError: string; isReading: boolean; canImport: boolean;
  downtimeWorkbook: ImportedWorkbook | null; downtimeSheetName: string; downtimeRows: Array<Record<string, unknown>>; downtimeHeaders: string[];
  downtimeMapping: Partial<Record<DowntimeFieldKey, string>>; canImportDowntime: boolean;
  onSaveMappingProfile: (kind: MappingProfileKind, headers: string[], mapping: Partial<Record<FieldKey | DowntimeFieldKey, string>>) => void;
  onApplyMappingProfile: (profile: MappingProfile) => void;
  onDeleteMappingProfile: (id: string) => void;
  onSheetChange: (name: string) => void;
  onMappingChange: (key: FieldKey, value: string) => void; onImport: () => void; onOpenPicker: () => void;
  onOpenDowntimePicker: () => void; onDowntimeSheetChange: (name: string) => void;
  onDowntimeMappingChange: (key: DowntimeFieldKey, value: string) => void; onImportDowntime: () => void; onReset: () => void;
}) {
  const requiredFields = FIELD_DEFINITIONS.filter((field) => field.required);
  const [productionProfileId, setProductionProfileId] = useState('');
  const [downtimeProfileId, setDowntimeProfileId] = useState('');
  const productionProfiles = mappingProfiles.filter((profile) => isMappingProfileCompatible(profile, 'production', headers));
  const downtimeProfiles = mappingProfiles.filter((profile) => isMappingProfileCompatible(profile, 'downtime', downtimeHeaders));
  useEffect(() => {
    if (!productionProfiles.some((profile) => profile.id === productionProfileId)) setProductionProfileId('');
  }, [productionProfiles, productionProfileId]);
  useEffect(() => {
    if (!downtimeProfiles.some((profile) => profile.id === downtimeProfileId)) setDowntimeProfileId('');
  }, [downtimeProfiles, downtimeProfileId]);
  const selectedCount = Object.values(mapping).filter(Boolean).length;
  const missingFields = requiredFields.filter((field) => !mapping[field.key]);
  const needsTime = !mapping.operatingMinutes && !mapping.downtimeMinutes;
  const downtimeRequiredFields = DOWNTIME_FIELD_DEFINITIONS.filter((field) => field.required);
  const missingDowntimeFields = downtimeRequiredFields.filter((field) => !downtimeMapping[field.key]);
  return (
    <div className="page-content data-page">
      <section className="page-heading">
        <div><div className="eyebrow">DATA FOUNDATION <span className="eyebrow-line" /></div><h1>Bring your production data.</h1><p>Review the structure, map your columns, then validate before analysis.</p></div>
        <div className="heading-actions"><button className="button-secondary" onClick={onReset}><RefreshCw size={15} />Restore demo</button></div>
      </section>

      <div className="privacy-banner"><ShieldCheck size={18} /><div><strong>Your source data stays in this browser.</strong><span>AnaLens processes the selected file locally. No source rows are sent to a backend service.</span></div><span className="privacy-badge">LOCAL PROCESSING</span></div>
      {storageError && <div className="file-error"><AlertTriangle size={15} />{storageError}</div>}

      {!workbook ? (
        <section className="upload-layout">
          <div className="panel upload-panel">
            <div className="upload-art"><div className="upload-art-sheet"><FileSpreadsheet size={26} /></div><span className="upload-art-plus">+</span></div>
            <h2>Upload a production file</h2>
            <p>Start with a shift-level production summary. Column names can differ; you will review the mapping before loading.</p>
            <button className="button-primary" onClick={onOpenPicker} disabled={isReading}>{isReading ? <RefreshCw className="spin" size={16} /> : <UploadCloud size={16} />}{isReading ? 'Reading file…' : 'Choose file'}</button>
            <div className="file-types"><span>CSV</span><span>XLSX</span><span>XLS</span><small>Recommended: one row per line, shift, and product combination.</small></div>
            <a className="sample-download" href="/sample-data/production-summary.csv" download>Download synthetic production example <ArrowDownToLine size={12} /></a>
            {fileError && <div className="file-error"><AlertTriangle size={15} />{fileError}</div>}
          </div>
          <div className="panel import-guide">
            <div className="panel-heading"><div><h3>What data should I prepare?</h3><p>Minimum columns for a useful first analysis</p></div><CircleHelp size={18} className="panel-heading-icon" /></div>
            <div className="guide-row"><span className="guide-number">01</span><div><strong>Production date and line</strong><p>Identify when and where production happened.</p></div><span className="guide-required">REQUIRED</span></div>
            <div className="guide-row"><span className="guide-number">02</span><div><strong>Planned and operating time</strong><p>Provide operating minutes, or planned and downtime minutes.</p></div><span className="guide-required">REQUIRED</span></div>
            <div className="guide-row"><span className="guide-number">03</span><div><strong>Total and good output</strong><p>Include all output and accepted output for quality analysis.</p></div><span className="guide-required">REQUIRED</span></div>
            <div className="guide-row"><span className="guide-number">04</span><div><strong>Ideal cycle time and downtime events</strong><p>Enable performance, OEE, and categorized loss analysis.</p></div><span className="guide-optional">OPTIONAL</span></div>
            <div className="guide-note"><Info size={14} />Import categorized stop events separately after loading the production summary. AnaLens links event rows only when the selected key identifies exactly one production record.</div>
          </div>
        </section>
      ) : (
        <div className="import-workflow">
          <div className="workflow-top panel">
            <div className="file-summary"><div className="file-summary-icon"><FileSpreadsheet size={20} /></div><div><strong>{workbook.fileName}</strong><span>{activeRows.length} rows · {headers.length} columns · {workbook.sheets.length} sheet(s)</span></div></div>
            <button className="small-action" onClick={onOpenPicker}><RefreshCw size={14} />Choose another file</button>
          </div>
          {workbook.sheets.length > 1 && <div className="sheet-select"><label htmlFor="sheet-select">WORKSHEET</label><select id="sheet-select" value={sheetName} onChange={(event) => onSheetChange(event.target.value)}>{workbook.sheets.map((sheet) => <option key={sheet.name} value={sheet.name}>{sheet.name}</option>)}</select></div>}
          <section className="panel mapping-panel">
            <div className="panel-heading"><div><h3>Map your columns</h3><p>Suggestions are based on header names. Confirm each required field yourself.</p></div><span className="mapping-progress">{selectedCount} mapped</span></div>
            <MappingProfileToolbar kind="production" profiles={productionProfiles} selectedId={productionProfileId} mappedCount={selectedCount}
              onSelect={(id) => { setProductionProfileId(id); const profile = productionProfiles.find((item) => item.id === id); if (profile) onApplyMappingProfile(profile); }}
              onSave={() => onSaveMappingProfile('production', headers, mapping)} onDelete={onDeleteMappingProfile} />
            <div className="mapping-grid">
              {FIELD_DEFINITIONS.map((field) => {
                const value = mapping[field.key] ?? '';
                const options = headers;
                return (
                  <div className="mapping-row" key={field.key}>
                    <div className="mapping-label"><strong>{field.label}</strong><span>{field.description}</span></div>
                    <div className="mapping-control"><select aria-label={'Map ' + field.label} value={value} onChange={(event) => onMappingChange(field.key, event.target.value)}><option value="">Not mapped</option>{options.map((header) => <option key={header} value={header}>{header}</option>)}</select><span className={field.required ? 'field-tag required' : 'field-tag optional'}>{field.required ? 'Required' : 'Optional'}</span></div>
                  </div>
                );
              })}
            </div>
            <div className="mapping-validation">
              {missingFields.length || needsTime ? <><AlertTriangle size={16} /><span>Missing mapping: {[...missingFields.map((field) => field.label), ...(needsTime ? ['Operating minutes or downtime minutes'] : [])].join(', ')}.</span></> : <><CheckCircle2 size={16} /><span>Minimum production fields are mapped. Optional fields can remain empty.</span></>}
            </div>
            <div className="mapping-footer"><span>Ambiguous headers such as “Output” are never assigned automatically.</span><button className="button-primary" onClick={onImport} disabled={!canImport}>Load and validate data <ArrowRight size={16} /></button></div>
          </section>
          <section className="panel preview-panel">
            <div className="panel-heading"><div><h3>Source preview</h3><p>First 5 rows from the selected worksheet. Values are not changed here.</p></div><span className="panel-tag">RAW PREVIEW</span></div>
            <div className="table-wrap"><table><thead><tr>{headers.slice(0, 8).map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{activeRows.slice(0, 5).map((row, index) => <tr key={index}>{headers.slice(0, 8).map((header) => <td key={header}>{String(row[header] ?? '—')}</td>)}</tr>)}</tbody></table></div>
          </section>
          {fileError && <div className="file-error"><AlertTriangle size={15} />{fileError}</div>}
        </div>
      )}

      <section className="panel downtime-import-panel">
        <div className="panel-heading">
          <div><h3>Attach a downtime event log</h3><p>Import one row per stop event to enable categorized loss analysis.</p></div>
          <span className="panel-tag">SEPARATE EVENT GRAIN</span>
        </div>
        {dataset.source !== 'upload' ? (
          <div className="event-empty-state">
            <div className="event-empty-icon"><Wrench size={18} /></div>
            <div><strong>The synthetic demo already includes categorized downtime events.</strong><span>Load your own production summary first to attach a separate event log to those records.</span></div>
          </div>
        ) : !downtimeWorkbook ? (
          <div className="event-upload-row">
            <div><strong>Have a machine stop or downtime log?</strong><span>Choose a CSV or Excel workbook. It can be the same workbook as your production summary.</span></div>
            <div className="event-upload-actions"><button className="button-secondary" onClick={onOpenDowntimePicker} disabled={isReading}><UploadCloud size={15} />{isReading ? 'Reading file…' : 'Choose event log'}</button><a className="sample-download" href="/sample-data/downtime-events.csv" download>Download matching event example <ArrowDownToLine size={12} /></a></div>
          </div>
        ) : (
          <div className="event-mapping-workflow">
            <div className="workflow-top event-workflow-top">
              <div className="file-summary"><div className="file-summary-icon"><Wrench size={19} /></div><div><strong>{downtimeWorkbook.fileName}</strong><span>{downtimeRows.length} events · {downtimeHeaders.length} columns · {downtimeWorkbook.sheets.length} sheet(s)</span></div></div>
              <button className="small-action" onClick={onOpenDowntimePicker}><RefreshCw size={14} />Choose another file</button>
            </div>
            {downtimeWorkbook.sheets.length > 1 && <div className="sheet-select"><label htmlFor="downtime-sheet-select">EVENT WORKSHEET</label><select id="downtime-sheet-select" value={downtimeSheetName} onChange={(event) => onDowntimeSheetChange(event.target.value)}>{downtimeWorkbook.sheets.map((sheet) => <option key={sheet.name} value={sheet.name}>{sheet.name}</option>)}</select></div>}
            <div className="event-link-explainer"><Info size={14} /><span>Events link by a shared production record ID when provided. Otherwise AnaLens matches date and line, then applies mapped shift and product fields to avoid ambiguous joins. Unlinked events can still be included in the category Pareto.</span></div>
            <MappingProfileToolbar kind="downtime" profiles={downtimeProfiles} selectedId={downtimeProfileId} mappedCount={Object.values(downtimeMapping).filter(Boolean).length}
              onSelect={(id) => { setDowntimeProfileId(id); const profile = downtimeProfiles.find((item) => item.id === id); if (profile) onApplyMappingProfile(profile); }}
              onSave={() => onSaveMappingProfile('downtime', downtimeHeaders, downtimeMapping)} onDelete={onDeleteMappingProfile} />
            <div className="mapping-grid event-mapping-grid">
              {DOWNTIME_FIELD_DEFINITIONS.map((field) => (
                <div className="mapping-row" key={field.key}>
                  <div className="mapping-label"><strong>{field.label}</strong><span>{field.description}</span></div>
                  <div className="mapping-control"><select aria-label={'Map ' + field.label} value={downtimeMapping[field.key] ?? ''} onChange={(event) => onDowntimeMappingChange(field.key, event.target.value)}><option value="">Not mapped</option>{downtimeHeaders.map((header) => <option key={header} value={header}>{header}</option>)}</select><span className={field.required ? 'field-tag required' : 'field-tag optional'}>{field.required ? 'Required' : 'Optional'}</span></div>
                </div>
              ))}
            </div>
            <div className="mapping-validation">
              {missingDowntimeFields.length ? <><AlertTriangle size={16} /><span>Missing event fields: {missingDowntimeFields.map((field) => field.label).join(', ')}.</span></> : <><CheckCircle2 size={16} /><span>Required event fields are mapped. Shift, product, or a shared source record ID improve linkage precision.</span></>}
            </div>
            <div className="mapping-footer"><span>Event durations power Pareto analysis; they are not added again to availability.</span><button className="button-primary" onClick={onImportDowntime} disabled={!canImportDowntime}>Import and link events <ArrowRight size={16} /></button></div>
            <div className="table-wrap"><table><thead><tr>{downtimeHeaders.slice(0, 7).map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{downtimeRows.slice(0, 4).map((row, index) => <tr key={index}>{downtimeHeaders.slice(0, 7).map((header) => <td key={header}>{String(row[header] ?? '—')}</td>)}</tr>)}</tbody></table></div>
          </div>
        )}
        {fileError && <div className="file-error"><AlertTriangle size={15} />{fileError}</div>}
      </section>

      <section className="panel active-data-panel">
        <div className="panel-heading"><div><h3>Current analysis dataset</h3><p>The data currently powering your overview dashboard</p></div><span className={dataset.source === 'demo' ? 'demo-pill' : 'live-pill'}><span />{dataset.source === 'demo' ? 'SYNTHETIC' : 'UPLOADED'}</span></div>
        <div className="active-data-stats"><div><span>DATASET</span><strong>{dataset.name}</strong></div><div><span>PRODUCTION ROWS</span><strong>{fmtNumber(dataset.productionRows.length)}</strong></div><div><span>DOWNTIME EVENTS</span><strong>{fmtNumber(dataset.downtimeEvents.length)}</strong></div></div>
      </section>
    </div>
  );
}


function SessionsWorkspace({ sessions, error, onRefresh, onSaveCurrent, onOpen, onRename, onDelete, onExportPackage, onImportPackage }: {
  sessions: AnalysisSessionSummary[];
  error: string;
  onRefresh: () => void;
  onSaveCurrent: () => void;
  onOpen: (id: string) => void;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (id: string) => void;
  onExportPackage: (id: string) => void;
  onImportPackage: (file: File) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const importInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="page-content sessions-page">
      <section className="page-heading">
        <div><div className="eyebrow">LOCAL WORKSPACE <span className="eyebrow-line" /></div><h1>Saved analyses.</h1><p>Reopen a previous dataset with its filters and record inspection context intact.</p></div>
        <div className="heading-actions">
          <button className="button-secondary" onClick={onRefresh}><RefreshCw size={15} />Refresh list</button>
          <button className="button-secondary" onClick={() => importInputRef.current?.click()}><FileUp size={15} />Import package</button>
          <button className="button-primary" onClick={onSaveCurrent}><Save size={15} />Save current analysis</button>
          <input ref={importInputRef} className="sr-only" type="file" accept=".json,application/json" onChange={(event) => { const file = event.target.files?.[0]; if (file) onImportPackage(file); event.target.value = ''; }} />
        </div>
      </section>
      <div className="privacy-banner"><ShieldCheck size={18} /><div><strong>Stored only in this browser profile.</strong><span>Saved datasets use IndexedDB on this device. JSON packages can be exported and transferred manually. Clearing this site's browser data can remove local copies.</span></div><span className="privacy-badge">LOCAL STORAGE</span></div>
      {error && <div className="file-error"><AlertTriangle size={15} />{error}</div>}
      {sessions.length ? (
        <div className="session-grid">
          {sessions.map((session) => (
            <article className="panel session-card" key={session.id}>
              <div className="session-card-heading">
                <div className="session-card-icon"><Database size={18} /></div>
                <span className={session.source === 'demo' ? 'demo-pill' : 'live-pill'}><span />{session.source === 'demo' ? 'SYNTHETIC' : 'UPLOADED'}</span>
              </div>
              {editingId === session.id ? (
                <form className="session-rename-form" onSubmit={(event) => { event.preventDefault(); void onRename(session.id, editingName).then(() => setEditingId(null)).catch(() => undefined); }}>
                  <input aria-label="Saved analysis name" className="session-rename-input" maxLength={80} value={editingName} onChange={(event) => setEditingName(event.target.value)} />
                  <button className="small-action" type="submit" disabled={!editingName.trim()}>Save name</button>
                  <button className="small-action" type="button" onClick={() => setEditingId(null)}>Cancel</button>
                </form>
              ) : (
                <>
                  <h3>{session.name}</h3>
                  <p className="session-card-updated">Last saved {new Date(session.updatedAt).toLocaleString()}</p>
                </>
              )}
              <div className="session-card-stats">
                <div><strong>{fmtNumber(session.productionRowCount)}</strong><span>PRODUCTION ROWS</span></div>
                <div><strong>{fmtNumber(session.downtimeEventCount)}</strong><span>DOWNTIME EVENTS</span></div>
              </div>
              <div className="session-card-actions">
                <button className="button-primary" onClick={() => onOpen(session.id)}><FolderOpen size={14} />Open analysis</button>
                <button className="small-action" onClick={() => onExportPackage(session.id)}><FileJson size={13} />Export JSON</button>
                <button className="small-action" onClick={() => { setEditingId(session.id); setEditingName(session.name); }}><Pencil size={13} />Rename</button>
                <button className="small-action danger-action" onClick={() => onDelete(session.id)}><Trash2 size={13} />Delete</button>
              </div>
              <div className="session-card-footer">Created {new Date(session.createdAt).toLocaleDateString()}</div>
            </article>
          ))}
        </div>
      ) : (
        <section className="panel sessions-empty-state">
          <div className="sessions-empty-icon"><FolderOpen size={24} /></div>
          <h2>No saved analyses yet.</h2>
          <p>Save the current demo or an uploaded dataset to create a reusable analysis session. Filters and selected source records are stored with it.</p>
          <button className="button-primary" onClick={onSaveCurrent}><Save size={15} />Save current analysis</button>
        </section>
      )}
    </div>
  );
}

function Methodology() {
  return (
    <div className="page-content method-page">
      <section className="page-heading"><div><div className="eyebrow">TRANSPARENT CALCULATIONS <span className="eyebrow-line" /></div><h1>Understand the numbers.</h1><p>Every metric is tied to its inputs. Missing information is disclosed rather than silently estimated.</p></div></section>
      <div className="method-intro"><ShieldCheck size={20} /><div><strong>Data quality comes before interpretation.</strong><p>AnaLens keeps production summaries and downtime events separate. A shift-level downtime total is not added again to the event log when calculating operating time.</p></div></div>
      <section className="method-grid">
        <MethodCard number="01" title="Availability" formula="Operating time ÷ Planned production time" description="Measures the share of scheduled production time during which the process was operating. Planned breaks should already be excluded from planned production time." required="Planned production minutes · Operating minutes" />
        <MethodCard number="02" title="Performance" formula="Ideal cycle time × Total output ÷ Operating time" description="Compares actual output against the output theoretically possible during operating time. A valid ideal cycle time is required; missing cycle time makes performance unavailable for the affected record." required="Ideal cycle time · Total output · Operating minutes" />
        <MethodCard number="03" title="Quality" formula="Good output ÷ Total output" description="Measures the share of total produced units that meet acceptance criteria. Rejected units are not counted as good output." required="Good output · Total output" />
        <MethodCard number="04" title="OEE" formula="Availability × Performance × Quality" description="Combines the three OEE components. If one component is unavailable, OEE is also unavailable. Partial input coverage is labelled as limited." required="All three OEE components" />
        <MethodCard number="05" title="Production attainment" formula="Actual total output ÷ Planned output" description="Compares the total recorded production quantity against the target for the same period. It is not a substitute for OEE." required="Actual total output · Planned output" />
        <MethodCard number="06" title="Downtime contribution" formula="Category downtime ÷ Total categorized downtime" description="Ranks recorded downtime categories by duration. It is only available when downtime events have been imported and categorized." required="Downtime event category · Event duration" />
      </section>
      <section className="panel method-limits"><div className="panel-heading"><div><h3>Interpretation boundaries</h3><p>What the current release does and does not claim</p></div><Info size={18} className="panel-heading-icon" /></div><div className="limit-list"><div><Check size={15} /><span>Shows the input coverage and calculation status of each KPI.</span></div><div><Check size={15} /><span>Surfaces missing, invalid, duplicated, and inconsistent records for review.</span></div><div><Check size={15} /><span>Connects findings to measurable totals and suggests where to investigate.</span></div><div><X size={15} /><span>Does not infer a root cause from correlation or rank a team’s performance without operational context.</span></div><div><X size={15} /><span>Does not infer ideal cycle time, targets, planned breaks, or missing production quantities.</span></div></div></section>
    </div>
  );
}

function MethodCard({ number, title, formula, description, required }: { number: string; title: string; formula: string; description: string; required: string }) {
  return <article className="method-card"><div className="method-card-top"><span>{number}</span><h3>{title}</h3></div><div className="formula">{formula}</div><p>{description}</p><div className="method-required"><span>INPUTS</span>{required}</div></article>;
}

function FactorySymbol() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21V9l6 3V9l6 3V5h4v16z" /><path d="M17 5V2h2v3M7 16h2m4 0h2m4 0h1" /></svg>;
}

export default App;
