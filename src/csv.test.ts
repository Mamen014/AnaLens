import { describe, expect, it } from 'vitest';
import { escapeCsvCell } from './csv';

describe('CSV export escaping', () => {
  it('quotes values and escapes embedded quotes', () => {
    expect(escapeCsvCell('Line "A"')).toBe('"Line ""A"""');
  });

  it('protects spreadsheet formula-leading characters', () => {
    expect(escapeCsvCell('=HYPERLINK("https://example.test","open")')).toBe('"\u0027=HYPERLINK(""https://example.test"",""open"")"');
    expect(escapeCsvCell('  +SUM(A1:A2)')).toBe('"\u0027  +SUM(A1:A2)"');
    expect(escapeCsvCell('@cmd')).toBe('"\u0027@cmd"');
  });

  it('keeps ordinary numeric and text values unchanged', () => {
    expect(escapeCsvCell(1234)).toBe('"1234"');
    expect(escapeCsvCell('Line 01')).toBe('"Line 01"');
    expect(escapeCsvCell(null)).toBe('""');
  });
});
