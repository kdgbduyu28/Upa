import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDays, addMonths, daysBetween, fmtDayFull, fmtRange, manilaDay, pct, phpShort, today } from './format';

afterEach(() => { vi.useRealTimers(); });

describe('days', () => {
  it('today is the day in Manila, not in UTC', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T15:59:00Z'));
    expect(today()).toBe('2026-12-31');
    vi.setSystemTime(new Date('2026-12-31T16:00:00Z'));
    expect(today()).toBe('2027-01-01');
  });

  it('a timestamp falls on its Manila day', () => {
    expect(manilaDay('2026-11-30T20:00:00+00:00')).toBe('2026-12-01');
    expect(manilaDay('2026-11-30T15:00:00+00:00')).toBe('2026-11-30');
  });

  it('adds days and counts nights over month ends, leap days and new year', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
  });

  it('adds months without spilling into the next one', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2027-01-31', -2)).toBe('2026-11-30');
  });

  it('writes ranges and full days', () => {
    expect(fmtRange('2026-12-03', '2026-12-06')).toBe('Dec 3 – 6');
    expect(fmtRange('2026-12-30', '2027-01-02')).toBe('Dec 30 – Jan 2');
    expect(fmtDayFull('2026-12-03')).toBe('Thursday, December 3, 2026');
  });
});

describe('money', () => {
  it('shortens pesos without rounding past the unit', () => {
    const cases: [number, string][] = [
      [950, '₱950'], [999.6, '₱1.0k'], [2500, '₱2.5k'], [9_949, '₱9.9k'], [9_960, '₱10k'], [35_400, '₱35k'],
      [999_499, '₱999k'], [999_600, '₱1.0M'], [9_960_000, '₱10M'], [12_300_000, '₱12M'], [-12_300_000, '-₱12M'],
    ];
    for (const [n, text] of cases) expect(phpShort(n), String(n)).toBe(text);
  });

  it('gives a percentage its sign after rounding', () => {
    expect(pct(0.04)).toBe('0.0%');
    expect(pct(-0.04)).toBe('0.0%');
    expect(pct(2.35, 0)).toBe('+2%');
    expect(pct(-3.2)).toBe('-3.2%');
  });
});
