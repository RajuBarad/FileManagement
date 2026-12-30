import { describe, it, expect } from 'vitest';
import { formatDateDdMmYyyy, formatDateTimeDdMmYyyy, formatDateYyyyMmDd } from './date-format.util';

describe('date-format.util', () => {
  it('formats Date objects and date strings as YYYY-MM-DD in local time without UTC shifts', () => {
    expect(formatDateYyyyMmDd(new Date(2026, 11, 16, 0, 0, 0))).toBe('2026-12-16');
    expect(formatDateYyyyMmDd('2026-12-16 00:00:00')).toBe('2026-12-16');
    expect(formatDateYyyyMmDd('2026-12-16')).toBe('2026-12-16');
    expect(formatDateYyyyMmDd(null)).toBe('');
  });

  it('formats Date objects and date strings as dd/MM/yyyy', () => {
    expect(formatDateDdMmYyyy(new Date(2026, 11, 5))).toBe('05/12/2026');
    expect(formatDateDdMmYyyy('2026-01-04')).toBe('04/01/2026');
    expect(formatDateDdMmYyyy('2026-12-15 10:25:30')).toBe('15/12/2026');
    expect(formatDateDdMmYyyy('')).toBe('');
  });

  it('formats datetimes with dd/MM/yyyy, h:mm AM/PM', () => {
    expect(formatDateTimeDdMmYyyy('2026-12-01 18:45:00')).toBe('01/12/2026, 6:45 PM');
    expect(formatDateTimeDdMmYyyy(new Date(2026, 0, 9, 0, 5))).toBe('09/01/2026, 12:05 AM');
  });
});
