import type { InvestigationFilters } from './investigation';
import type { Dataset, DowntimeFieldKey, FieldKey, QualityIssue } from './types';

export const SESSION_SCHEMA_VERSION = 1;
export const SESSION_EXPORT_VERSION = 1;

export interface AnalysisViewState {
  filters: InvestigationFilters;
  selectedRecordId: string | null;
  selectedEventId: string | null;
  selectedIssue: QualityIssue | null;
  showAllRecords: boolean;
  showAllIssues: boolean;
}

export const DEFAULT_ANALYSIS_VIEW_STATE: AnalysisViewState = {
  filters: { line: 'all', shift: 'all', product: 'all', category: 'all' },
  selectedRecordId: null,
  selectedEventId: null,
  selectedIssue: null,
  showAllRecords: false,
  showAllIssues: false,
};

export interface AnalysisSession {
  schemaVersion: number;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  dataset: Dataset;
  viewState: AnalysisViewState;
}

export interface AnalysisSessionSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  source: Dataset['source'];
  productionRowCount: number;
  downtimeEventCount: number;
}

export type MappingProfileKind = 'production' | 'downtime';

export interface MappingProfile {
  id: string;
  name: string;
  kind: MappingProfileKind;
  headers: string[];
  mapping: Partial<Record<FieldKey | DowntimeFieldKey, string>>;
  createdAt: string;
  updatedAt: string;
}

const DATABASE_NAME = 'analens-local-workspace';
const DATABASE_VERSION = 2;
const SUMMARY_STORE = 'session-summaries';
const DATA_STORE = 'session-data';
const MAPPING_STORE = 'mapping-profiles';

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The browser could not complete the storage request.'));
  });
}

function transactionResult(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('The browser could not commit the local storage transaction.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('The local storage transaction was cancelled.'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('This browser does not provide IndexedDB. Saved analyses and mapping profiles are unavailable.'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SUMMARY_STORE)) {
        const summaries = database.createObjectStore(SUMMARY_STORE, { keyPath: 'id' });
        summaries.createIndex('updatedAt', 'updatedAt');
      }
      if (!database.objectStoreNames.contains(DATA_STORE)) {
        database.createObjectStore(DATA_STORE, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(MAPPING_STORE)) {
        database.createObjectStore(MAPPING_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error('The local session database could not be opened.'));
    request.onblocked = () => reject(new Error('The local session database is busy in another tab. Close the other AnaLens tab and retry.'));
  });
}

async function withDatabase<T>(operation: (database: IDBDatabase) => Promise<T>): Promise<T> {
  const database = await openDatabase();
  try {
    return await operation(database);
  } finally {
    database.close();
  }
}

export function isAnalysisSession(value: unknown): value is AnalysisSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as Partial<AnalysisSession>;
  const filters = session.viewState?.filters;
  const validProductionRows = Array.isArray(session.dataset?.productionRows) &&
    session.dataset.productionRows.every((row) =>
      Boolean(row) && typeof row.id === 'string' && typeof row.date === 'string' &&
      typeof row.lineId === 'string' &&
      (row.plannedMinutes === null || typeof row.plannedMinutes === 'number') &&
      (row.operatingMinutes === null || typeof row.operatingMinutes === 'number') &&
      (row.totalOutput === null || typeof row.totalOutput === 'number') &&
      (row.goodOutput === null || typeof row.goodOutput === 'number'),
    );
  const validDowntimeEvents = Array.isArray(session.dataset?.downtimeEvents) &&
    session.dataset.downtimeEvents.every((event) =>
      Boolean(event) && typeof event.id === 'string' && typeof event.date === 'string' &&
      typeof event.lineId === 'string' && typeof event.category === 'string' &&
      typeof event.durationMinutes === 'number' &&
      (event.linkStatus === 'matched' || event.linkStatus === 'ambiguous' || event.linkStatus === 'unmatched'),
    );
  const validIssue = session.viewState?.selectedIssue === null ||
    (typeof session.viewState?.selectedIssue === 'object' &&
      typeof session.viewState.selectedIssue.code === 'string' &&
      (session.viewState.selectedIssue.severity === 'error' ||
        session.viewState.selectedIssue.severity === 'warning' ||
        session.viewState.selectedIssue.severity === 'info'));
  return session.schemaVersion === SESSION_SCHEMA_VERSION &&
    typeof session.id === 'string' && session.id.length > 0 &&
    typeof session.name === 'string' && session.name.trim().length > 0 && session.name.length <= 80 &&
    typeof session.createdAt === 'string' && Number.isFinite(Date.parse(session.createdAt)) &&
    typeof session.updatedAt === 'string' && Number.isFinite(Date.parse(session.updatedAt)) &&
    Boolean(session.dataset) &&
    typeof session.dataset?.name === 'string' &&
    (session.dataset?.source === 'demo' || session.dataset?.source === 'upload') &&
    validProductionRows && validDowntimeEvents &&
    Boolean(session.viewState) && filters !== undefined &&
    ['line', 'shift', 'product', 'category'].every((key) => typeof filters[key as keyof InvestigationFilters] === 'string') &&
    (session.viewState?.selectedRecordId === null || typeof session.viewState?.selectedRecordId === 'string') &&
    (session.viewState?.selectedEventId === null || typeof session.viewState?.selectedEventId === 'string') &&
    validIssue &&
    typeof session.viewState?.showAllRecords === 'boolean' &&
    typeof session.viewState?.showAllIssues === 'boolean';
}

export function toAnalysisSessionSummary(session: AnalysisSession): AnalysisSessionSummary {
  return {
    id: session.id,
    name: session.name,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    source: session.dataset.source,
    productionRowCount: session.dataset.productionRows.length,
    downtimeEventCount: session.dataset.downtimeEvents.length,
  };
}

export async function listAnalysisSessions(): Promise<AnalysisSessionSummary[]> {
  return withDatabase(async (database) => {
    const transaction = database.transaction(SUMMARY_STORE, 'readonly');
    const summariesRequest = transaction.objectStore(SUMMARY_STORE).getAll() as IDBRequest<AnalysisSessionSummary[]>;
    const [summaries] = await Promise.all([requestResult(summariesRequest), transactionResult(transaction)]);
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  });
}

export async function loadAnalysisSession(id: string): Promise<AnalysisSession> {
  return withDatabase(async (database) => {
    const transaction = database.transaction(DATA_STORE, 'readonly');
    const sessionRequest = transaction.objectStore(DATA_STORE).get(id) as IDBRequest<unknown>;
    const [stored] = await Promise.all([requestResult(sessionRequest), transactionResult(transaction)]);
    if (!isAnalysisSession(stored)) {
      throw new Error('This saved analysis is missing or uses an unsupported format. It may have been created by a different AnaLens version.');
    }
    return stored;
  });
}

export async function saveAnalysisSession(session: AnalysisSession): Promise<AnalysisSessionSummary> {
  if (!isAnalysisSession(session)) throw new Error('The analysis session is incomplete and cannot be saved.');
  if (session.name.trim().length > 80) throw new Error('Session names must be 80 characters or fewer.');

  return withDatabase(async (database) => {
    const transaction = database.transaction([SUMMARY_STORE, DATA_STORE], 'readwrite');
    transaction.objectStore(SUMMARY_STORE).put(toAnalysisSessionSummary(session));
    transaction.objectStore(DATA_STORE).put(session);
    await transactionResult(transaction);
    return toAnalysisSessionSummary(session);
  });
}

export async function renameAnalysisSession(id: string, name: string): Promise<AnalysisSessionSummary> {
  const normalizedName = name.trim();
  if (!normalizedName) throw new Error('Enter a name for this saved analysis.');
  if (normalizedName.length > 80) throw new Error('Session names must be 80 characters or fewer.');

  return withDatabase((database) => new Promise<AnalysisSessionSummary>((resolve, reject) => {
    const transaction = database.transaction([SUMMARY_STORE, DATA_STORE], 'readwrite');
    const dataStore = transaction.objectStore(DATA_STORE);
    const request = dataStore.get(id) as IDBRequest<unknown>;
    let summary: AnalysisSessionSummary | null = null;

    request.onsuccess = () => {
      if (!isAnalysisSession(request.result)) {
        transaction.abort();
        reject(new Error('The saved analysis could not be found or has an unsupported format.'));
        return;
      }
      const updated: AnalysisSession = { ...request.result, name: normalizedName, updatedAt: new Date().toISOString() };
      summary = toAnalysisSessionSummary(updated);
      dataStore.put(updated);
      transaction.objectStore(SUMMARY_STORE).put(summary);
    };
    request.onerror = () => reject(request.error ?? new Error('The saved analysis could not be renamed.'));
    transaction.oncomplete = () => {
      if (summary) resolve(summary);
      else reject(new Error('The saved analysis could not be renamed.'));
    };
    transaction.onerror = () => reject(transaction.error ?? new Error('The saved analysis could not be renamed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('The rename operation was cancelled.'));
  }));
}

export async function deleteAnalysisSession(id: string): Promise<void> {
  return withDatabase(async (database) => {
    const transaction = database.transaction([SUMMARY_STORE, DATA_STORE], 'readwrite');
    transaction.objectStore(SUMMARY_STORE).delete(id);
    transaction.objectStore(DATA_STORE).delete(id);
    await transactionResult(transaction);
  });
}

export function isMappingProfileCompatible(
  profile: MappingProfile,
  kind: MappingProfileKind,
  headers: string[],
): boolean {
  if (profile.kind !== kind || profile.headers.length !== headers.length) return false;
  const expected = [...headers].sort();
  const actual = [...profile.headers].sort();
  return expected.every((header, index) => header === actual[index]);
}

export async function listMappingProfiles(): Promise<MappingProfile[]> {
  return withDatabase(async (database) => {
    const transaction = database.transaction(MAPPING_STORE, 'readonly');
    const request = transaction.objectStore(MAPPING_STORE).getAll() as IDBRequest<MappingProfile[]>;
    const [profiles] = await Promise.all([requestResult(request), transactionResult(transaction)]);
    return profiles.sort((a, b) => a.name.localeCompare(b.name));
  });
}

export async function saveMappingProfile(profile: MappingProfile): Promise<void> {
  const normalizedName = profile.name.trim();
  if (!normalizedName) throw new Error('Enter a name for this mapping profile.');
  if (normalizedName.length > 80) throw new Error('Mapping profile names must be 80 characters or fewer.');
  if (!profile.headers.length || !Object.values(profile.mapping).some(Boolean)) {
    throw new Error('Map at least one column before saving a mapping profile.');
  }
  const availableHeaders = new Set(profile.headers);
  if (Object.values(profile.mapping).some((column) => column !== undefined && (typeof column !== 'string' || !availableHeaders.has(column)))) {
    throw new Error('The mapping profile refers to a column that is not present in its source headers.');
  }

  const normalized: MappingProfile = { ...profile, name: normalizedName };
  return withDatabase(async (database) => {
    const transaction = database.transaction(MAPPING_STORE, 'readwrite');
    transaction.objectStore(MAPPING_STORE).put(normalized);
    await transactionResult(transaction);
  });
}

export async function deleteMappingProfile(id: string): Promise<void> {
  return withDatabase(async (database) => {
    const transaction = database.transaction(MAPPING_STORE, 'readwrite');
    transaction.objectStore(MAPPING_STORE).delete(id);
    await transactionResult(transaction);
  });
}

function encodeDateValues(value: unknown): unknown {
  if (value instanceof Date) return { __analensType: 'date', value: value.toISOString() };
  if (Array.isArray(value)) return value.map(encodeDateValues);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encodeDateValues(item)]));
  }
  return value;
}

function decodeDateValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeDateValues);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (record.__analensType === 'date' && typeof record.value === 'string' && Object.keys(record).length === 2) {
      const date = new Date(record.value);
      if (Number.isFinite(date.getTime())) return date;
    }
    return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, decodeDateValues(item)]));
  }
  return value;
}

export function stringifyAnalysisSessionExport(session: AnalysisSession): string {
  if (!isAnalysisSession(session)) throw new Error('The analysis session is incomplete and cannot be exported.');
  const bundle = {
    format: 'analens-analysis-session',
    exportVersion: SESSION_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    session,
  };
  return JSON.stringify(encodeDateValues(bundle), null, 2);
}

export function parseAnalysisSessionExport(content: string): AnalysisSession {
  let parsed: unknown;
  try {
    parsed = decodeDateValues(JSON.parse(content));
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('The file does not contain an AnaLens analysis package.');
  const bundle = parsed as { format?: unknown; exportVersion?: unknown; session?: unknown };
  if (bundle.format !== 'analens-analysis-session' || bundle.exportVersion !== SESSION_EXPORT_VERSION) {
    throw new Error('The file is not a supported AnaLens analysis package.');
  }
  if (!isAnalysisSession(bundle.session)) throw new Error('The analysis package is incomplete or malformed.');
  return bundle.session;
}
