import { describe, expect, it } from 'vitest';
import { createDemoDataset } from './engine';
import {
  DEFAULT_ANALYSIS_VIEW_STATE,
  SESSION_EXPORT_VERSION,
  SESSION_SCHEMA_VERSION,
  isAnalysisSession,
  isMappingProfileCompatible,
  parseAnalysisSessionExport,
  stringifyAnalysisSessionExport,
  toAnalysisSessionSummary,
  type AnalysisSession,
  type MappingProfile,
} from './sessionStore';

function makeSession(): AnalysisSession {
  const now = '2026-11-29T10:00:00.000Z';
  const dataset = createDemoDataset();
  dataset.productionRows[0].sourceData = { excelDate: new Date('2026-11-28T00:00:00.000Z'), sourceValue: '0012' };
  return {
    schemaVersion: SESSION_SCHEMA_VERSION,
    id: 'session-test-1',
    name: 'Production review',
    createdAt: now,
    updatedAt: now,
    dataset,
    viewState: {
      ...DEFAULT_ANALYSIS_VIEW_STATE,
      filters: { line: 'Line 01', shift: 'A', product: 'all', category: 'all' },
      selectedRecordId: 'record-1',
      showAllRecords: true,
    },
  };
}

describe('analysis session model', () => {
  it('accepts a complete versioned session with source data and investigation state', () => {
    expect(isAnalysisSession(makeSession())).toBe(true);
  });

  it('rejects unknown schema versions rather than loading them as current data', () => {
    const session = makeSession();
    expect(isAnalysisSession({ ...session, schemaVersion: SESSION_SCHEMA_VERSION + 1 })).toBe(false);
  });

  it('rejects incomplete or malformed datasets', () => {
    const session = makeSession();
    expect(isAnalysisSession({ ...session, dataset: { ...session.dataset, productionRows: null } })).toBe(false);
    expect(isAnalysisSession({ ...session, dataset: { ...session.dataset, productionRows: [{ id: 2 }] } })).toBe(false);
    expect(isAnalysisSession({ ...session, viewState: { ...session.viewState, filters: undefined } })).toBe(false);
  });

  it('builds compact list metadata without duplicating dataset rows', () => {
    const session = makeSession();
    const summary = toAnalysisSessionSummary(session);
    expect(summary).toEqual({
      id: session.id,
      name: session.name,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      source: session.dataset.source,
      productionRowCount: session.dataset.productionRows.length,
      downtimeEventCount: session.dataset.downtimeEvents.length,
    });
    expect(summary).not.toHaveProperty('dataset');
  });

  it('exports and restores an analysis package including Date values from source cells', () => {
    const session = makeSession();
    const restored = parseAnalysisSessionExport(stringifyAnalysisSessionExport(session));
    expect(restored).toEqual(session);
    expect(restored.dataset.productionRows[0].sourceData?.excelDate).toBeInstanceOf(Date);
  });

  it('rejects a package with an unsupported export version', () => {
    const session = makeSession();
    const json = JSON.stringify({
      format: 'analens-analysis-session',
      exportVersion: SESSION_EXPORT_VERSION + 1,
      session,
    });
    expect(() => parseAnalysisSessionExport(json)).toThrow('not a supported AnaLens analysis package');
  });

  it('matches a mapping profile only when the exact header set and source kind match', () => {
    const profile: MappingProfile = {
      id: 'profile-1',
      name: 'Production export',
      kind: 'production',
      headers: ['Date', 'Line', 'Output'],
      mapping: { date: 'Date', lineId: 'Line', totalOutput: 'Output' },
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
    };
    expect(isMappingProfileCompatible(profile, 'production', ['Output', 'Date', 'Line'])).toBe(true);
    expect(isMappingProfileCompatible(profile, 'production', ['Date', 'Line'])).toBe(false);
    expect(isMappingProfileCompatible(profile, 'downtime', ['Date', 'Line', 'Output'])).toBe(false);
  });

  it('stores exact header mappings in a typed profile shape', () => {
    const profile: MappingProfile = {
      id: 'profile-1',
      name: 'Production export',
      kind: 'production',
      headers: ['Date', 'Line', 'Output'],
      mapping: { date: 'Date', lineId: 'Line', totalOutput: 'Output' },
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
    };
    expect(profile.mapping.totalOutput).toBe('Output');
    expect(profile.headers).toContain(profile.mapping.totalOutput);
  });
});
