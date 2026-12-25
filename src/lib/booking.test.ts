import { describe, expect, it } from 'vitest';
import { groupNights, guestCount, parseRange, stayDates, tripState } from './booking';

const T = '2026-12-29';

describe('dates in a link', () => {
  it('keeps a range that can be booked, today included', () => {
    expect(stayDates('2026-12-29', '2027-01-02', T)).toEqual({ checkIn: '2026-12-29', checkOut: '2027-01-02' });
  });

  it('drops anything that cannot', () => {
    const none = { checkIn: null, checkOut: null };
    expect(stayDates('2026-12-28', '2026-12-31', T)).toEqual(none);
    expect(stayDates('soon', '2026-12-31', T)).toEqual(none);
    expect(stayDates('2027-02-30', '2027-03-02', T)).toEqual(none);
    expect(stayDates(undefined, '2026-12-31', T)).toEqual(none);
    expect(stayDates('2026-12-30', '2026-12-30', T)).toEqual({ checkIn: '2026-12-30', checkOut: null });
    expect(stayDates('2026-12-30', 'later', T)).toEqual({ checkIn: '2026-12-30', checkOut: null });
  });
});

it('keeps the guests in a link within bounds', () => {
  expect([undefined, '3', '0', '-2', '2.7', '99', 'two'].map((g) => guestCount(g))).toEqual([1, 3, 1, 1, 2, 16, 1]);
});

describe('where a trip is listed', () => {
  const at = (status: 'pending' | 'confirmed' | 'cancelled' | 'completed', from: string, to: string) =>
    tripState({ status, during: `[${from},${to})` }, T);

  it('every booking has a place', () => {
    expect(at('confirmed', '2026-12-28', '2026-12-30')).toBe('upcoming');
    expect(at('confirmed', '2026-12-26', '2026-12-29')).toBe('past'); // leaves today, job not run yet
    expect(at('pending', '2026-12-29', '2026-12-31')).toBe('upcoming');
    expect(at('pending', '2026-12-28', '2026-12-31')).toBe('lapsed');
    expect(at('completed', '2026-12-01', '2026-12-03')).toBe('past');
    expect(at('cancelled', '2027-01-01', '2027-01-03')).toBe('cancelled');
  });
});

it('reads a Postgres range', () => {
  expect(parseRange('[2026-12-01,2026-12-04)')).toEqual(['2026-12-01', '2026-12-04']);
});

it('groups nights in a row with the same price and label', () => {
  const night = (n: string, price: number, label = '') => ({ night: n, price, label });
  expect(groupNights([night('1', 2000), night('2', 2000), night('3', 3000, 'Peak'), night('4', 2000)])
    .map((g) => [g.price, g.count, g.label])).toEqual([[2000, 2, ''], [3000, 1, 'Peak'], [2000, 1, '']]);
});
