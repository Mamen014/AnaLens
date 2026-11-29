export type SourceType = 'demo' | 'upload';
export type Severity = 'error' | 'warning' | 'info';
export type MetricStatus = 'calculated' | 'limited' | 'unavailable';

export interface ProductionRecord {
  id: string;
  date: string;
  shift: string | null;
  lineId: string;
  productId: string | null;
  plannedMinutes: number | null;
  operatingMinutes: number | null;
  totalOutput: number | null;
  goodOutput: number | null;
  rejectedOutput: number | null;
  idealCycleTimeSeconds: number | null;
  plannedOutput: number | null;
  sourceRow: number | null;
  sourceRecordId: string | null;
  sourceData?: Record<string, unknown>;
}

export interface DowntimeEvent {
  id: string;
  productionRecordId: string | null;
  date: string;
  lineId: string;
  shift: string | null;
  category: string;
  durationMinutes: number;
  startTime: string | null;
  sourceRow: number | null;
  linkStatus: 'matched' | 'ambiguous' | 'unmatched';
  sourceData?: Record<string, unknown>;
}

export interface Dataset {
  name: string;
  source: SourceType;
  productionRows: ProductionRecord[];
  downtimeEvents: DowntimeEvent[];
}

export interface QualityIssue {
  code: string;
  severity: Severity;
  message: string;
  row?: number;
  field?: string;
  sourceType?: 'production' | 'downtime';
  sourceId?: string;
}

export interface Metric {
  value: number | null;
  status: MetricStatus;
  detail: string;
}

export interface KpiSummary {
  oee: Metric;
  availability: Metric;
  performance: Metric;
  quality: Metric;
  attainment: Metric;
  rejectRate: Metric;
  plannedMinutes: number;
  operatingMinutes: number;
  totalOutput: number;
  goodOutput: number;
}

export type FieldKey =
  | 'sourceRecordId'
  | 'date'
  | 'lineId'
  | 'shift'
  | 'productId'
  | 'plannedMinutes'
  | 'operatingMinutes'
  | 'downtimeMinutes'
  | 'totalOutput'
  | 'goodOutput'
  | 'rejectedOutput'
  | 'idealCycleTimeSeconds'
  | 'plannedOutput';

export interface FieldDefinition {
  key: FieldKey;
  label: string;
  required: boolean;
  description: string;
  aliases: string[];
}

export interface MappingSuggestion {
  key: FieldKey;
  column: string | null;
  confidence: 'high' | 'ambiguous' | 'missing';
  options: string[];
}

export interface ImportedSheet {
  name: string;
  rows: Array<Record<string, unknown>>;
}

export type DowntimeFieldKey =
  | 'eventDate'
  | 'eventLineId'
  | 'eventShift'
  | 'eventProductId'
  | 'category'
  | 'durationMinutes'
  | 'startTime'
  | 'sourceRecordId';

export interface DowntimeFieldDefinition {
  key: DowntimeFieldKey;
  label: string;
  required: boolean;
  description: string;
  aliases: string[];
}

export interface DowntimeMappingSuggestion {
  key: DowntimeFieldKey;
  column: string | null;
  confidence: 'high' | 'ambiguous' | 'missing';
  options: string[];
}

export interface DowntimeImportResult {
  events: DowntimeEvent[];
  matched: number;
  ambiguous: number;
  unmatched: number;
}

export interface ImportedWorkbook {
  fileName: string;
  sheets: ImportedSheet[];
}
