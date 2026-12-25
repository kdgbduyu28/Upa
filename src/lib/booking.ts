// Booking rules the screens share, kept free of React so they can be tested.
import type { BookingStatus } from './api';
import { addDays, today } from './format';

/** Postgres "[2026-12-01,2026-12-04)" → ["2026-12-01", "2026-12-04"] (inclusive start, exclusive end). */
export function parseRange(r: string): [string, string] {
  const m = r.match(/^[[(]([^,]*),([^)\]]*)[)\]]$/);
  if (!m) return [r, r];
  return [m[1], m[2]];
}

const isDay = (v: string | null | undefined): v is string =>
  !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && addDays(v, 0) === v;

/**
 * The dates in a link (?in=…&out=…), or null for any that can't be booked: not
 * a real day, already past in Manila, or a check-out that isn't after check-in.
 */
export function stayDates(checkIn?: string | null, checkOut?: string | null, t = today()): { checkIn: string | null; checkOut: string | null } {
  if (!isDay(checkIn) || checkIn < t) return { checkIn: null, checkOut: null };
  return { checkIn, checkOut: isDay(checkOut) && checkOut > checkIn ? checkOut : null };
}

/** The number of guests in a link, kept between 1 and `max`. */
export function guestCount(raw: string | null | undefined, max = 16): number {
  const n = Math.floor(Number(raw ?? 1));
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), max) : 1;
}

/**
 * Where a booking belongs on the Trips page. "lapsed" is a request the host
 * never answered before check-in day passed. A confirmed stay counts as past
 * from its check-out day, even before the nightly job marks it completed.
 */
export function tripState(b: { status: BookingStatus; during: string }, t = today()): 'upcoming' | 'past' | 'cancelled' | 'lapsed' {
  const [from, to] = parseRange(b.during);
  if (b.status === 'cancelled') return 'cancelled';
  if (b.status === 'completed') return 'past';
  if (b.status === 'pending') return from < t ? 'lapsed' : 'upcoming';
  return to <= t ? 'past' : 'upcoming';
}

/** Consecutive nights at the same price and label, for the price breakdown. */
export function groupNights(nights: { night: string; price: number; label: string }[]) {
  const out: { key: string; price: number; label: string; count: number }[] = [];
  for (const n of nights) {
    const last = out[out.length - 1];
    if (last && last.price === Number(n.price) && last.label === n.label) last.count++;
    else out.push({ key: n.night, price: Number(n.price), label: n.label, count: 1 });
  }
  return out;
}
