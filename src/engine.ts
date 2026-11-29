import type {
  Dataset, DowntimeEvent, DowntimeFieldDefinition, DowntimeFieldKey, DowntimeImportResult,
  FieldDefinition, FieldKey, KpiSummary, Metric, MappingSuggestion, DowntimeMappingSuggestion,
  ProductionRecord, QualityIssue,
} from './types';

export const DOWNTIME_FIELD_DEFINITIONS: DowntimeFieldDefinition[] = [
  { key: 'eventDate', label: 'Event date', required: true, description: 'Date on which the downtime event occurred.', aliases: ['date', 'event date', 'downtime date', 'production date', 'tanggal', 'tanggal kejadian'] },
  { key: 'eventLineId', label: 'Production line', required: true, description: 'Line identifier that corresponds to the production summary.', aliases: ['line', 'line id', 'production line', 'line name', 'lini', 'lini produksi'] },
  { key: 'eventShift', label: 'Shift', required: false, description: 'Shift identifier to disambiguate production records.', aliases: ['shift', 'work shift', 'shift name', 'regu'] },
  { key: 'eventProductId', label: 'Product', required: false, description: 'Product or part number, if events are logged by product.', aliases: ['product', 'product id', 'part number', 'part no', 'sku', 'item'] },
  { key: 'sourceRecordId', label: 'Production record ID', required: false, description: 'Exact source record key shared with the production summary.', aliases: ['record id', 'production record id', 'summary id', 'production id', 'batch record id'] },
  { key: 'category', label: 'Downtime category', required: true, description: 'Reason or category recorded for the downtime event.', aliases: ['category', 'downtime category', 'reason', 'reason code', 'loss category', 'stop reason', 'failure category', 'jenis downtime', 'alasan'] },
  { key: 'durationMinutes', label: 'Duration (minutes)', required: true, description: 'Duration of this single downtime event in minutes.', aliases: ['duration minutes', 'duration min', 'downtime minutes', 'downtime min', 'minutes', 'durasi menit', 'lama downtime menit'] },
  { key: 'startTime', label: 'Event start time', required: false, description: 'Time the downtime event started, if available.', aliases: ['start time', 'event start', 'start timestamp', 'time start', 'jam mulai', 'waktu mulai'] },
];

export const FIELD_DEFINITIONS: FieldDefinition[] = [
  { key: 'sourceRecordId', label: 'Source record ID', required: false, description: 'Unique identifier for this production summary row, used to link event logs.', aliases: ['record id', 'production record id', 'row id', 'summary id', 'production id', 'batch record id'] },
  { key: 'date', label: 'Production date', required: true, description: 'Date represented by this production record.', aliases: ['date', 'production date', 'work date', 'tanggal', 'tanggal produksi'] },
  { key: 'lineId', label: 'Production line', required: true, description: 'Line, cell, or machine group identifier.', aliases: ['line', 'line id', 'production line', 'line name', 'lini', 'lini produksi'] },
  { key: 'shift', label: 'Shift', required: false, description: 'Shift or production team identifier.', aliases: ['shift', 'work shift', 'shift name', 'regu'] },
  { key: 'productId', label: 'Product', required: false, description: 'Product or part number produced.', aliases: ['product', 'product id', 'part number', 'part no', 'sku', 'item'] },
  { key: 'plannedMinutes', label: 'Planned production minutes', required: true, description: 'Scheduled production time, excluding planned breaks.', aliases: ['planned minutes', 'planned production minutes', 'scheduled minutes', 'planned time min'] },
  { key: 'operatingMinutes', label: 'Operating minutes', required: false, description: 'Time the process was operating. Use this or map downtime minutes.', aliases: ['operating minutes', 'run minutes', 'runtime minutes', 'uptime minutes'] },
  { key: 'downtimeMinutes', label: 'Downtime minutes', required: false, description: 'Unplanned or total downtime. Used to derive operating time when needed.', aliases: ['downtime minutes', 'downtime min'] },
  { key: 'totalOutput', label: 'Total output', required: true, description: 'All units produced, including rejected units.', aliases: ['total output', 'actual output', 'total quantity', 'produced quantity', 'production quantity', 'output total', 'total production'] },
  { key: 'goodOutput', label: 'Good output', required: true, description: 'Accepted units produced without defects.', aliases: ['good output', 'good quantity', 'accepted quantity', 'qty good', 'good units', 'hasil baik'] },
  { key: 'rejectedOutput', label: 'Rejected output', required: false, description: 'Rejected, scrap, or defective units.', aliases: ['rejects', 'rejected output', 'reject quantity', 'scrap quantity', 'defect quantity', 'qty reject'] },
  { key: 'idealCycleTimeSeconds', label: 'Ideal cycle time (seconds)', required: false, description: 'Engineering ideal cycle time per unit. Required for performance and OEE.', aliases: ['ideal cycle time seconds', 'ideal cycle time sec', 'cycle time seconds', 'ict seconds', 'ideal cycle time (sec)', 'standard cycle time sec'] },
  { key: 'plannedOutput', label: 'Planned output', required: false, description: 'Production target for the same record period.', aliases: ['planned output', 'target output', 'planned quantity', 'target quantity', 'production target', 'target qty'] },
];

const normalizeHeader = (value: string): string =>
  value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export function suggestColumnMapping(columns: string[]): MappingSuggestion[] {
  const normalized = columns.map((column) => ({ column, normalized: normalizeHeader(column) }));
  const genericOutput = normalized.filter((item) => item.normalized === 'output' || item.normalized === 'qty produced');
  return FIELD_DEFINITIONS.map((field) => {
    if ((field.key === 'totalOutput' || field.key === 'goodOutput') && genericOutput.length > 0) {
      return { key: field.key, column: null, confidence: 'ambiguous', options: genericOutput.map((item) => item.column) };
    }
    const aliases = field.aliases.map(normalizeHeader);
    const matches = normalized.filter((item) => aliases.includes(item.normalized));
    if (matches.length === 1) return { key: field.key, column: matches[0].column, confidence: 'high', options: matches.map((item) => item.column) };
    if (matches.length > 1) return { key: field.key, column: null, confidence: 'ambiguous', options: matches.map((item) => item.column) };
    return { key: field.key, column: null, confidence: 'missing', options: [] };
  });
}

export function parseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  let text = value.trim().replace(/\s/g, '').replace(/[^\d,.-]/g, '');
  if (!text || text === '-' || text === ',') return null;
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    text = comma > dot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (comma >= 0) {
    const decimals = text.length - comma - 1;
    text = decimals === 3 ? text.replace(/,/g, '') : text.replace(',', '.');
  } else if (dot >= 0 && text.length - dot - 1 === 3) {
    text = text.replace(/\./g, '');
  }
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    const date = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
    return date.toISOString().slice(0, 10);
  }
  const text = String(value ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const match = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (match) return match[3] + '-' + match[2].padStart(2, '0') + '-' + match[1].padStart(2, '0');
  return text;
}

export function normalizeRows(
  rows: Array<Record<string, unknown>>,
  mapping: Partial<Record<FieldKey, string>>,
): ProductionRecord[] {
  const get = (row: Record<string, unknown>, key: FieldKey): unknown => {
    const column = mapping[key];
    return column ? row[column] : null;
  };
  return rows.map((row, index) => {
    const planned = parseNumber(get(row, 'plannedMinutes'));
    const mappedOperating = parseNumber(get(row, 'operatingMinutes'));
    const downtime = parseNumber(get(row, 'downtimeMinutes'));
    const operating = mappedOperating ?? (planned !== null && downtime !== null ? planned - downtime : null);
    const total = parseNumber(get(row, 'totalOutput'));
    const good = parseNumber(get(row, 'goodOutput'));
    const rejected = parseNumber(get(row, 'rejectedOutput')) ?? (total !== null && good !== null ? total - good : null);
    return {
      id: 'upload-' + (index + 1),
      date: parseDate(get(row, 'date')),
      shift: String(get(row, 'shift') ?? '').trim() || null,
      lineId: String(get(row, 'lineId') ?? '').trim(),
      productId: String(get(row, 'productId') ?? '').trim() || null,
      plannedMinutes: planned,
      operatingMinutes: operating,
      totalOutput: total,
      goodOutput: good,
      rejectedOutput: rejected,
      idealCycleTimeSeconds: parseNumber(get(row, 'idealCycleTimeSeconds')),
      plannedOutput: parseNumber(get(row, 'plannedOutput')),
      sourceRow: index + 2,
      sourceRecordId: String(get(row, 'sourceRecordId') ?? '').trim() || null,
      sourceData: { ...row },
    };
  });
}


export function suggestDowntimeColumnMapping(columns: string[]): DowntimeMappingSuggestion[] {
  const normalized = columns.map((column) => ({ column, normalized: normalizeHeader(column) }));
  return DOWNTIME_FIELD_DEFINITIONS.map((field) => {
    const aliases = field.aliases.map(normalizeHeader);
    const matches = normalized.filter((item) => aliases.includes(item.normalized));
    if (matches.length === 1) return { key: field.key, column: matches[0].column, confidence: 'high', options: [matches[0].column] };
    if (matches.length > 1) return { key: field.key, column: null, confidence: 'ambiguous', options: matches.map((item) => item.column) };
    return { key: field.key, column: null, confidence: 'missing', options: [] };
  });
}

export function normalizeDowntimeEvents(
  rows: Array<Record<string, unknown>>,
  mapping: Partial<Record<DowntimeFieldKey, string>>,
  productionRows: ProductionRecord[],
): DowntimeImportResult {
  const get = (row: Record<string, unknown>, key: DowntimeFieldKey): unknown => {
    const column = mapping[key];
    return column ? row[column] : null;
  };
  let matched = 0;
  let ambiguous = 0;
  let unmatched = 0;
  const events = rows.map((row, index): DowntimeEvent => {
    const date = parseDate(get(row, 'eventDate'));
    const lineId = String(get(row, 'eventLineId') ?? '').trim();
    const shiftValue = mapping.eventShift ? String(get(row, 'eventShift') ?? '').trim() : '';
    const productValue = mapping.eventProductId ? String(get(row, 'eventProductId') ?? '').trim() : '';
    const sourceRecordId = String(get(row, 'sourceRecordId') ?? '').trim();
    const duration = parseNumber(get(row, 'durationMinutes'));
    const category = String(get(row, 'category') ?? '').trim();
    let candidates: ProductionRecord[] = [];

    if (sourceRecordId) {
      candidates = productionRows.filter((record) => record.sourceRecordId?.toLowerCase() === sourceRecordId.toLowerCase());
    } else if (date && lineId) {
      candidates = productionRows.filter((record) =>
        record.date === date &&
        record.lineId.toLowerCase() === lineId.toLowerCase() &&
        (!mapping.eventShift || (record.shift ?? '').toLowerCase() === shiftValue.toLowerCase()) &&
        (!mapping.eventProductId || (record.productId ?? '').toLowerCase() === productValue.toLowerCase()),
      );
    }

    const linkStatus = candidates.length === 1 ? 'matched' : candidates.length > 1 ? 'ambiguous' : 'unmatched';
    if (linkStatus === 'matched') matched += 1;
    else if (linkStatus === 'ambiguous') ambiguous += 1;
    else unmatched += 1;

    return {
      id: 'downtime-upload-' + (index + 1),
      productionRecordId: candidates.length === 1 ? candidates[0].id : null,
      date,
      lineId,
      shift: shiftValue || null,
      category,
      durationMinutes: duration ?? -1,
      startTime: String(get(row, 'startTime') ?? '').trim() || null,
      sourceRow: index + 2,
      linkStatus,
      sourceData: { ...row },
    };
  });
  return { events, matched, ambiguous, unmatched };
}

function metric(value: number | null, status: Metric['status'], detail: string): Metric {
  return { value, status, detail };
}

export function calculateKpis(rows: ProductionRecord[]): KpiSummary {
  const allCount = rows.length;
  const validTimeRows = rows.filter((row) =>
    row.plannedMinutes !== null && row.plannedMinutes > 0 &&
    row.operatingMinutes !== null && row.operatingMinutes >= 0 &&
    row.operatingMinutes <= row.plannedMinutes,
  );
  const plannedMinutes = validTimeRows.reduce((sum, row) => sum + (row.plannedMinutes ?? 0), 0);
  const operatingMinutes = validTimeRows.reduce((sum, row) => sum + (row.operatingMinutes ?? 0), 0);
  const availability = validTimeRows.length === 0
    ? metric(null, 'unavailable', 'Valid planned and operating time are required.')
    : metric(operatingMinutes / plannedMinutes, validTimeRows.length === allCount ? 'calculated' : 'limited',
      validTimeRows.length === allCount ? 'Operating minutes divided by planned production minutes.' : 'Invalid or incomplete time rows were excluded.');

  const performanceRows = rows.filter((row) =>
    row.plannedMinutes !== null && row.plannedMinutes > 0 &&
    row.operatingMinutes !== null && row.operatingMinutes > 0 && row.operatingMinutes <= row.plannedMinutes &&
    row.idealCycleTimeSeconds !== null && row.idealCycleTimeSeconds > 0 &&
    row.totalOutput !== null && row.totalOutput >= 0,
  );
  const idealSeconds = performanceRows.reduce((sum, row) => sum + (row.idealCycleTimeSeconds ?? 0) * (row.totalOutput ?? 0), 0);
  const operatingSeconds = performanceRows.reduce((sum, row) => sum + (row.operatingMinutes ?? 0) * 60, 0);
  const performanceValue = operatingSeconds > 0 ? idealSeconds / operatingSeconds : null;
  const performance = performanceRows.length === 0
    ? metric(null, 'unavailable', 'Valid ideal cycle time, total output, and operating minutes are required.')
    : metric(performanceValue, performanceRows.length === allCount ? 'calculated' : 'limited',
      performanceRows.length === allCount ? 'Ideal cycle time × total output ÷ operating time.' : 'Incomplete or invalid rows were excluded from performance.');

  const qualityRows = rows.filter((row) =>
    row.totalOutput !== null && row.totalOutput > 0 &&
    row.goodOutput !== null && row.goodOutput >= 0 && row.goodOutput <= row.totalOutput,
  );
  const qualityTotal = qualityRows.reduce((sum, row) => sum + (row.totalOutput ?? 0), 0);
  const qualityGood = qualityRows.reduce((sum, row) => sum + (row.goodOutput ?? 0), 0);
  const quality = qualityRows.length === 0
    ? metric(null, 'unavailable', 'Valid good output and total output are required.')
    : metric(qualityGood / qualityTotal, qualityRows.length === allCount ? 'calculated' : 'limited',
      qualityRows.length === allCount ? 'Good output divided by total output.' : 'Incomplete or inconsistent output rows were excluded.');

  const components = [availability, performance, quality];
  const oeeValue = components.every((item) => item.value !== null)
    ? (availability.value ?? 0) * (performance.value ?? 0) * (quality.value ?? 0)
    : null;
  const oeeStatus = oeeValue === null ? 'unavailable' : components.some((item) => item.status !== 'calculated') ? 'limited' : 'calculated';
  const oee = metric(oeeValue, oeeStatus, oeeValue === null ? 'OEE needs valid availability, performance, and quality inputs.' : 'Availability × performance × quality. Review component limitations before comparing.');

  const attainmentRows = rows.filter((row) =>
    row.plannedOutput !== null && row.plannedOutput > 0 &&
    row.totalOutput !== null && row.totalOutput >= 0,
  );
  const attainmentPlanned = attainmentRows.reduce((sum, row) => sum + (row.plannedOutput ?? 0), 0);
  const attainmentActual = attainmentRows.reduce((sum, row) => sum + (row.totalOutput ?? 0), 0);
  const attainment = attainmentRows.length === 0
    ? metric(null, 'unavailable', 'Map planned output and total output to calculate attainment.')
    : metric(attainmentActual / attainmentPlanned, attainmentRows.length === allCount ? 'calculated' : 'limited', 'Actual total output divided by planned output.');

  const rejectRate = qualityRows.length === 0
    ? metric(null, 'unavailable', 'Valid good and total output are required.')
    : metric((qualityTotal - qualityGood) / qualityTotal, qualityRows.length === allCount ? 'calculated' : 'limited', 'Total output minus good output, divided by total output.');

  const validTotalRows = rows.filter((row) => row.totalOutput !== null && row.totalOutput >= 0);
  return {
    oee, availability, performance, quality, attainment, rejectRate,
    plannedMinutes,
    operatingMinutes,
    totalOutput: validTotalRows.reduce((sum, row) => sum + (row.totalOutput ?? 0), 0),
    goodOutput: qualityGood,
  };
}

export function validateDataset(dataset: Dataset): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const seen = new Set<string>();
  const seenEvents = new Set<string>();
  const eventsByRecord = new Map<string, number>();
  const productionById = new Map(dataset.productionRows.map((row) => [row.id, row]));
  const productionIds = new Set(productionById.keys());
  const addEventIssue = (event: DowntimeEvent, issue: Omit<QualityIssue, 'sourceType' | 'sourceId'>) => issues.push({ ...issue, sourceType: 'downtime', sourceId: event.id });
  const addProductionIssue = (row: ProductionRecord, issue: Omit<QualityIssue, 'sourceType' | 'sourceId'>) => issues.push({ ...issue, sourceType: 'production', sourceId: row.id });

  for (const event of dataset.downtimeEvents) {
    const rowNumber = event.sourceRow ?? undefined;
    if (!Number.isFinite(event.durationMinutes) || event.durationMinutes < 0) {
      addEventIssue(event, { code: 'INVALID_DOWNTIME_EVENT', severity: 'error', row: rowNumber, field: 'durationMinutes', message: 'Downtime event duration must be a non-negative number.' });
    }
    if (!event.date || Number.isNaN(Date.parse(event.date))) {
      addEventIssue(event, { code: 'INVALID_DOWNTIME_DATE', severity: 'error', row: rowNumber, field: 'date', message: 'Downtime event date is missing or invalid.' });
    }
    if (!event.lineId.trim()) {
      addEventIssue(event, { code: 'MISSING_DOWNTIME_LINE', severity: 'error', row: rowNumber, field: 'lineId', message: 'Downtime event production line is required.' });
    }
    if (!event.category.trim()) {
      addEventIssue(event, { code: 'MISSING_DOWNTIME_CATEGORY', severity: 'warning', row: rowNumber, field: 'category', message: 'A downtime event has no category.' });
    }

    if (event.linkStatus === 'ambiguous') {
      addEventIssue(event, { code: 'AMBIGUOUS_DOWNTIME_LINK', severity: 'warning', row: rowNumber, message: 'This event matches multiple production records. Map shift, product, or a shared source record ID to disambiguate it.' });
    } else if (event.linkStatus === 'unmatched') {
      addEventIssue(event, { code: 'UNMATCHED_DOWNTIME_EVENT', severity: 'warning', row: rowNumber, message: 'This event could not be linked to a production record. It remains available for category-level Pareto analysis only.' });
    }

    if (event.productionRecordId) {
      if (!productionIds.has(event.productionRecordId)) {
        addEventIssue(event, { code: 'UNKNOWN_PRODUCTION_RECORD_LINK', severity: 'error', row: rowNumber, message: 'Downtime event references a production record that is not present in this dataset.' });
      } else {
        const linkedRecord = productionById.get(event.productionRecordId);
        if (linkedRecord && event.date !== linkedRecord.date) {
          addEventIssue(event, { code: 'DOWNTIME_LINK_DATE_MISMATCH', severity: 'warning', row: rowNumber, message: 'The event date differs from the production record selected by the join key.' });
        }
        if (linkedRecord && event.lineId.toLowerCase() !== linkedRecord.lineId.toLowerCase()) {
          addEventIssue(event, { code: 'DOWNTIME_LINK_LINE_MISMATCH', severity: 'warning', row: rowNumber, message: 'The event line differs from the production record selected by the join key.' });
        }
        if (linkedRecord && event.shift && linkedRecord.shift && event.shift.toLowerCase() !== linkedRecord.shift.toLowerCase()) {
          addEventIssue(event, { code: 'DOWNTIME_LINK_SHIFT_MISMATCH', severity: 'warning', row: rowNumber, message: 'The event shift differs from the production record selected by the join key.' });
        }
        if (Number.isFinite(event.durationMinutes) && event.durationMinutes >= 0) {
          eventsByRecord.set(event.productionRecordId, (eventsByRecord.get(event.productionRecordId) ?? 0) + event.durationMinutes);
        }
      }
    }

    const duplicateKey = [event.date, event.lineId, event.shift ?? '', event.category, event.durationMinutes, event.startTime ?? ''].join('|').toLowerCase();
    if (seenEvents.has(duplicateKey)) {
      addEventIssue(event, { code: 'POSSIBLE_DUPLICATE_DOWNTIME_EVENT', severity: 'warning', row: rowNumber, message: 'A downtime event has the same date, line, shift, category, duration, and start time as another event.' });
    }
    seenEvents.add(duplicateKey);
  }

  dataset.productionRows.forEach((row, index) => {
    const rowNumber = row.sourceRow ?? index + 1;
    if (!row.date || Number.isNaN(Date.parse(row.date))) addProductionIssue(row, { code: 'INVALID_DATE', severity: 'error', row: rowNumber, field: 'date', message: 'Production date is missing or invalid.' });
    if (!row.lineId.trim()) addProductionIssue(row, { code: 'MISSING_LINE', severity: 'error', row: rowNumber, field: 'lineId', message: 'Production line is required.' });
    if (row.plannedMinutes === null) addProductionIssue(row, { code: 'MISSING_PLANNED_TIME', severity: 'error', row: rowNumber, field: 'plannedMinutes', message: 'Planned production minutes are missing.' });
    if (row.operatingMinutes === null) addProductionIssue(row, { code: 'MISSING_OPERATING_TIME', severity: 'error', row: rowNumber, field: 'operatingMinutes', message: 'Operating time could not be derived from operating or downtime minutes.' });
    if (row.totalOutput === null) addProductionIssue(row, { code: 'MISSING_TOTAL_OUTPUT', severity: 'error', row: rowNumber, field: 'totalOutput', message: 'Total output is missing.' });
    if (row.goodOutput === null) addProductionIssue(row, { code: 'MISSING_GOOD_OUTPUT', severity: 'error', row: rowNumber, field: 'goodOutput', message: 'Good output is missing.' });

    const numericFields: Array<[string, number | null]> = [
      ['plannedMinutes', row.plannedMinutes], ['operatingMinutes', row.operatingMinutes],
      ['totalOutput', row.totalOutput], ['goodOutput', row.goodOutput],
      ['rejectedOutput', row.rejectedOutput], ['idealCycleTimeSeconds', row.idealCycleTimeSeconds],
      ['plannedOutput', row.plannedOutput],
    ];
    for (const [field, value] of numericFields) {
      if (value !== null && (!Number.isFinite(value) || value < 0)) {
        addProductionIssue(row, { code: 'INVALID_NUMERIC_VALUE', severity: 'error', row: rowNumber, field, message: field + ' must be a non-negative number.' });
      }
    }
    if (row.plannedMinutes !== null && row.operatingMinutes !== null && row.operatingMinutes > row.plannedMinutes) {
      addProductionIssue(row, { code: 'OPERATING_EXCEEDS_PLANNED', severity: 'error', row: rowNumber, field: 'operatingMinutes', message: 'Operating minutes exceed planned production minutes.' });
    }
    if (row.goodOutput !== null && row.totalOutput !== null && row.goodOutput > row.totalOutput) {
      addProductionIssue(row, { code: 'GOOD_EXCEEDS_TOTAL', severity: 'error', row: rowNumber, field: 'goodOutput', message: 'Good output exceeds total output.' });
    }
    if (row.rejectedOutput !== null && row.totalOutput !== null && row.rejectedOutput > row.totalOutput) {
      addProductionIssue(row, { code: 'REJECTS_EXCEED_TOTAL', severity: 'error', row: rowNumber, field: 'rejectedOutput', message: 'Rejected output exceeds total output.' });
    }
    if (row.idealCycleTimeSeconds === null) {
      addProductionIssue(row, { code: 'MISSING_IDEAL_CYCLE_TIME', severity: 'warning', row: rowNumber, field: 'idealCycleTimeSeconds', message: 'Ideal cycle time is missing; performance and OEE cannot use this row.' });
    }
    const duplicateKey = [row.date, row.shift ?? '', row.lineId, row.productId ?? ''].join('|').toLowerCase();
    if (seen.has(duplicateKey)) addProductionIssue(row, { code: 'POSSIBLE_DUPLICATE', severity: 'warning', row: rowNumber, message: 'Another record has the same date, shift, line, and product.' });
    seen.add(duplicateKey);

    const recorded = eventsByRecord.get(row.id);
    if (recorded !== undefined && row.plannedMinutes !== null && row.operatingMinutes !== null) {
      const expected = row.plannedMinutes - row.operatingMinutes;
      if (Math.abs(recorded - expected) > 1) {
        addProductionIssue(row, { code: 'DOWNTIME_TOTAL_MISMATCH', severity: 'warning', row: rowNumber, message: 'Linked downtime events do not reconcile to planned minus operating minutes.' });
      }
    }
  });

  if (dataset.productionRows.length === 0) issues.push({ code: 'NO_PRODUCTION_ROWS', severity: 'error', message: 'No production records are available for analysis.' });
  if (dataset.downtimeEvents.length === 0 && dataset.productionRows.length > 0) {
    issues.push({ code: 'NO_DOWNTIME_EVENTS', severity: 'info', message: 'No categorized downtime events were provided; downtime Pareto analysis is unavailable.' });
  }
  return issues;
}

export function downtimePareto(events: DowntimeEvent[]): Array<{ category: string; minutes: number; share: number }> {
  const totals = new Map<string, number>();
  for (const event of events) {
    if (!Number.isFinite(event.durationMinutes) || event.durationMinutes <= 0) continue;
    const category = event.category || 'Uncategorized';
    totals.set(category, (totals.get(category) ?? 0) + event.durationMinutes);
  }
  const total = Array.from(totals.values()).reduce((sum, value) => sum + value, 0);
  return Array.from(totals.entries())
    .map(([category, minutes]) => ({ category, minutes, share: total > 0 ? minutes / total : 0 }))
    .sort((a, b) => b.minutes - a.minutes);
}

export function createDemoDataset(): Dataset {
  const lines = ['Line 01', 'Line 02', 'Line 03'];
  const products = [
    { id: 'Housing-A', cycle: 18 }, { id: 'Bracket-B', cycle: 16 },
    { id: 'Shaft-C', cycle: 22 }, { id: 'Cover-D', cycle: 20 }, { id: 'Mount-E', cycle: 15 },
  ];
  const categories = ['Equipment', 'Material shortage', 'Changeover', 'Quality adjustment', 'Utilities'];
  const productionRows: ProductionRecord[] = [];
  const downtimeEvents: DowntimeEvent[] = [];

  for (let day = 1; day <= 30; day += 1) {
    const date = '2026-10-' + String(day).padStart(2, '0');
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      for (let shiftIndex = 0; shiftIndex < 2; shiftIndex += 1) {
        const product = products[(day + lineIndex + shiftIndex) % products.length];
        const id = 'demo-' + day + '-' + lineIndex + '-' + shiftIndex;
        const plannedMinutes = 450;
        const downtime = 18 + ((day * 7 + lineIndex * 13 + shiftIndex * 17) % 65);
        const operatingMinutes = plannedMinutes - downtime;
        const performanceFactor = 0.83 + ((day * 11 + lineIndex * 7 + shiftIndex * 3) % 13) / 100;
        const totalOutput = Math.floor((operatingMinutes * 60 / product.cycle) * performanceFactor);
        const rejectedOutput = Math.max(2, Math.floor(totalOutput * (0.012 + ((day + lineIndex * 3) % 8) / 1000)));
        const goodOutput = totalOutput - rejectedOutput;
        const plannedOutput = Math.floor((plannedMinutes * 60 / product.cycle) * 0.92);

        productionRows.push({
          id, date, shift: shiftIndex === 0 ? 'A' : 'B', lineId: lines[lineIndex], productId: product.id,
          plannedMinutes, operatingMinutes, totalOutput, goodOutput, rejectedOutput,
          idealCycleTimeSeconds: product.cycle, plannedOutput, sourceRow: null, sourceRecordId: null,
        });

        const eventCount = downtime >= 58 ? 3 : downtime >= 32 ? 2 : 1;
        let remaining = downtime;
        for (let eventIndex = 0; eventIndex < eventCount; eventIndex += 1) {
          const duration = eventIndex === eventCount - 1 ? remaining : Math.floor(remaining / (eventCount - eventIndex));
          remaining -= duration;
          const categoryIndex = (day * 3 + lineIndex * 2 + shiftIndex + eventIndex * 2) % categories.length;
          const baseHour = shiftIndex === 0 ? 6 : 18;
          const offset = (eventIndex * 100 + lineIndex * 17 + day * 3) % 390;
          const hour = baseHour + Math.floor(offset / 60);
          const minute = offset % 60;
          downtimeEvents.push({
            id: id + '-dt-' + eventIndex, productionRecordId: id, date, lineId: lines[lineIndex],
            shift: shiftIndex === 0 ? 'A' : 'B', category: categories[categoryIndex],
            durationMinutes: duration, sourceRow: null, linkStatus: 'matched', startTime: String(hour % 24).padStart(2, '0') + ':' + String(minute).padStart(2, '0'),
          });
        }
      }
    }
  }

  return { name: 'Precision Components — October 2026', source: 'demo', productionRows, downtimeEvents };
}
