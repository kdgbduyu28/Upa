import type { Route } from '@playwright/test';

import { addDays, daysBetween } from '../src/lib/format';
import { type Account, cities, guest, host, house, medians, now, password, reviews, room, season, spots, studio } from './sample';

type Json = Record<string, any>;

// An answer other than 200: `new Reply(400, { code: 'P0001', … })`.
export class Reply {
  constructor(
    readonly status: number,
    readonly body?: unknown,
  ) {}
}

export const broken = () => new Reply(500, { message: 'The sample database is down', code: 'E2E', hint: null, details: null });

// One request the app made: `rpc/book_stay`, `PATCH stays`, `auth/token`…
export type Call = { name: string; body: Json };

const year = 365 * 24 * 3600;
const seconds = Math.floor(Date.parse(now) / 1000);

// A token the app can read, signed by nobody.
function token(account: Account): string {
  const part = (value: Json) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return [
    part({ alg: 'HS256', typ: 'JWT' }),
    part({ sub: account.id, email: account.email, role: 'authenticated', aud: 'authenticated', iat: seconds, exp: seconds + year }),
    'unsigned',
  ].join('.');
}

// Stands in for Supabase, inside the browser: every request to its address
// ends here. It knows just enough about stays and bookings for the screens to
// make sense; the real rules have their own tests in supabase/tests. A test
// changes what it holds before opening a page, and reads back [calls].
export class Backend {
  readonly calls: Call[] = [];
  // Requests to anywhere but the app and this. Any one fails the test.
  readonly blocked: string[] = [];

  // Who can sign in, all with the sample password.
  accounts: Account[] = [host, guest];
  private current: Account | null = null;

  stays: Json[] = [studio, house, room];
  // What the signed-in person may see.
  bookings: Json[] = [];
  // Nights held by someone they may not see: [from, to).
  taken: { stay: number; from: string; to: string; status: 'booked' | 'blocked' }[] = [
    { stay: 1, from: '2027-01-04', to: '2027-01-06', status: 'booked' },
  ];

  // What each table reads as, filtered by any `column=eq.value`.
  readonly tables: Record<string, () => Json[] | Reply> = {
    cities: () => cities,
    stays: () => this.stays,
    bookings: () => this.bookings,
    reviews: () => reviews,
    // Permission as in the database: the host, or a guest with a confirmed or completed booking.
    stay_spots: () => {
      const me = this.current;
      if (!me) return new Reply(401, { code: '42501', message: 'permission denied for table stay_spots', hint: null, details: null });
      return spots.filter((spot) =>
        this.stay(spot.stay_id).host_id === me.id ||
        this.bookings.some((b) => b.stay_id === spot.stay_id && b.guest_id === me.id && ['confirmed', 'completed'].includes(b.status)));
    },
    profiles: () => this.accounts.map((a) => ({ id: a.id, display_name: a.name, is_host: a.isHost, bio: null, avatar_url: null })),
    scrape_runs: () => [{ finished_at: '2026-12-28T15:30:00+00:00', status: 'ok', seen: 1234 }],
    price_index: () => [{ quarter: '2026-07-01', segment: 'all', area: 'PH', value: 150, yoy: 3.4 }],
  };

  // What each database function answers.
  readonly rpc: Record<string, (args: Json) => unknown> = {
    market_cities: () => cities.filter((c) => c.dotproperty_path).map((c) => ({ ...c, rent_listings: 42, sale_listings: 20 })),
    market_snapshot: (a) => {
      const median = this.median(a);
      return [{
        month: '2026-12-01', n: 42, p25: median * 0.8, median, p75: median * 1.4, median_per_sqm: median / 40, avg_sqm: 41,
        prev_median: median * 0.97, change_pct: 2.9, last_scraped: null, source_url: 'https://outside.example/',
      }];
    },
    market_trend: (a) => ['2026-10-01', '2026-11-01', '2026-12-01'].map((month, i) => {
      const median = this.median(a) - (2 - i) * 1000;
      return { month, n: 40 + i, p25: median * 0.8, median, p75: median * 1.4, median_per_sqm: null, change_pct: null, moving_avg_3: null };
    }),
    market_compare: (a) => Object.keys(medians).map((slug, i) => ({
      city_slug: slug, city_name: cities.find((c) => c.slug === slug)!.name, n: 42, median: this.median({ ...a, p_city: slug }),
      median_per_sqm: null, rank: i + 1, vs_average_pct: i ? -19 : 19,
    })),
    market_areas: () => [{ area: 'Sample Village', n: 12, median: 36000, median_per_sqm: 900, vs_city_pct: 3 }],
    gross_yield: () => [{ rent_per_sqm: 875, sale_per_sqm: 205000, yield_pct: 5.1, month: '2026-12-01' }],
    stay_vs_lease: () => [{ month: '2026-11-01', adr_php: 2800, occupancy: 0.5, short_stay_monthly: 42000, lease_median: 35000, active_listings: 100, source_url: '' }],
    rent_check: () => [{ comparables: 30, percentile: 72, p25: 28000, median: 35000, p75: 49000, median_per_sqm: 875, your_per_sqm: null, widened: false, verdict: 'On the high side' }],
    search_stays: (a) => this.search(a),
    stay_calendar: (a) => {
      if (!this.stay(a.p_stay)) return []; // like the database, for a stay that isn't there
      const out: Json[] = [];
      for (let day: string = a.p_from; day < a.p_to; day = addDays(day, 1)) {
        const rate = this.rate(a.p_stay, day);
        out.push({ day, status: day < '2026-12-29' ? 'past' : (this.holder(a.p_stay, day) ?? 'free'), nightly_php: rate.price, label: rate.label });
      }
      return out;
    },
    quote_stay: (a) => this.quote(a),
    book_stay: (a) => {
      const quote = this.quote(a);
      if (!quote.available) {
        return new Reply(400, { code: 'P0001', message: 'Those dates are no longer available', hint: 'dates_taken', details: null });
      }
      const instant = this.stay(a.p_stay).instant_book;
      return this.addBooking({ stay: a.p_stay, from: a.p_check_in, to: a.p_check_out, guests: a.p_guests, status: instant ? 'confirmed' : 'pending', total: quote.total });
    },
    set_booking_status: (a) => Object.assign(this.bookings.find((b) => b.id === a.p_booking)!, { status: a.p_status }),
  };

  // What a write to a table answers, by `PATCH stays` and the like. One that
  // is not here fails: a test should know what it saves.
  readonly writes: Record<string, (body: Json) => unknown> = {};

  private readonly gates: Record<string, Promise<void>> = {};

  // Requests named [name] get no answer until the returned function is called.
  hold(name: string): () => void {
    let open = () => {};
    this.gates[name] = new Promise((resolve) => { open = resolve; });
    return () => { delete this.gates[name]; open(); };
  }

  // The bodies sent under [name], in order.
  sent(name: string): Json[] {
    return this.calls.filter((c) => c.name === name).map((c) => c.body);
  }

  addBooking(b: { stay: number; from: string; to: string; status: string; guests?: number; total?: number; by?: Account; note?: string }): Json {
    const s = this.stay(b.stay);
    const by = b.by ?? guest;
    const row = {
      id: 100 + this.bookings.length, stay_id: b.stay, guest_id: by.id, kind: 'booking', during: `[${b.from},${b.to})`, guests: b.guests ?? 1,
      status: b.status, total_php: b.total ?? 5000, note: b.note ?? '', created_at: now,
      stay: { id: s.id, title: s.title, kind: s.kind, art_seed: s.art_seed, photos: [], city: { name: s.city.name } },
      guest: { display_name: by.name }, review: null,
    };
    this.bookings.push(row);
    return row;
  }

  private stay(id: number): Json {
    return this.stays.find((s) => s.id === id)!;
  }

  private median(a: Json): number {
    return medians[a.p_city]?.[a.p_offer as 'rent' | 'sale'] ?? 0;
  }

  private rate(stay: number, day: string) {
    return stay === season.stay && day === season.night
      ? { price: season.price, label: season.label }
      : { price: this.stay(stay).nightly_php as number, label: '' };
  }

  private holder(stay: number, day: string): string | null {
    const other = this.taken.find((t) => t.stay === stay && t.from <= day && day < t.to);
    if (other) return other.status;
    const own = this.bookings.some((b) => {
      const [from, to] = b.during.slice(1, -1).split(',');
      return b.stay_id === stay && b.status !== 'cancelled' && from <= day && day < to;
    });
    return own ? 'booked' : null;
  }

  private quote(a: Json) {
    const s = this.stay(a.p_stay);
    const nights = daysBetween(a.p_check_in, a.p_check_out);
    const per_night = Array.from({ length: nights }, (_, i) => {
      const night = addDays(a.p_check_in, i);
      return { night, ...this.rate(s.id, night) };
    });
    const subtotal = per_night.reduce((sum, n) => sum + n.price, 0);
    const service_fee = Math.round(subtotal * 0.05);
    return {
      stay_id: s.id, check_in: a.p_check_in, check_out: a.p_check_out, nights, per_night, monthly_rate_applied: false, subtotal,
      cleaning_fee: s.cleaning_fee_php, service_fee, total: subtotal + s.cleaning_fee_php + service_fee,
      min_nights: s.min_nights, meets_min_nights: nights >= s.min_nights, available: per_night.every((n) => !this.holder(s.id, n.night)),
    };
  }

  private search(a: Json): Json[] {
    const found = this.stays.filter((s) =>
      (!a.p_q || `${s.title} ${s.area} ${s.city.name}`.toLowerCase().includes(a.p_q.toLowerCase())) &&
      (!a.p_city || s.city.slug === a.p_city) &&
      (!a.p_kinds || a.p_kinds.includes(s.kind)) &&
      (!a.p_max_price || s.nightly_php <= a.p_max_price) &&
      s.max_guests >= a.p_guests);
    return found.map((s) => ({
      id: s.id, title: s.title, kind: s.kind, city_slug: s.city.slug, city_name: s.city.name, area: s.area, nightly_php: s.nightly_php,
      bedrooms: s.bedrooms, max_guests: s.max_guests, rating_avg: s.rating_avg, rating_count: s.rating_count, art_seed: s.art_seed, photo: null,
      instant_book: s.instant_book, lng: s.location.coordinates[0], lat: s.location.coordinates[1], distance_m: null, score: 1, total: found.length,
    }));
  }

  async handle(route: Route): Promise<void> {
    const request = route.request();
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS',
      'access-control-allow-headers': (await request.headerValue('access-control-request-headers')) ?? '*',
      'access-control-expose-headers': '*',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });

    const url = new URL(request.url());
    const body = (request.postData() ? request.postDataJSON() : {}) as Json;
    const name = url.pathname.startsWith('/auth/v1/')
      ? url.pathname.replace('/auth/v1/', 'auth/')
      : url.pathname.replace('/rest/v1/', '');
    await this.gates[name];

    const answer = name.startsWith('auth/') ? this.auth(name, request.method(), url, body) : this.rest(name, request.method(), url, body);
    const reply = answer instanceof Reply ? answer : new Reply(200, answer);
    if (reply.body === undefined) return route.fulfill({ status: reply.status, headers });
    // .single() asks for one object instead of a list.
    const one = (await request.headerValue('accept'))?.includes('vnd.pgrst.object') && Array.isArray(reply.body);
    return route.fulfill({
      status: reply.status, headers, contentType: 'application/json', body: JSON.stringify(one ? (reply.body as unknown[])[0] : reply.body),
    });
  }

  private rest(name: string, method: string, url: URL, body: Json): unknown {
    if (name.startsWith('rpc/')) {
      this.calls.push({ name, body });
      const answer = this.rpc[name.slice('rpc/'.length)];
      return answer ? answer(body) : new Reply(404, { message: `The test has no answer for ${name}`, code: 'E2E' });
    }
    if (method === 'GET' || method === 'HEAD') {
      const rows = this.tables[name]?.() ?? [];
      const wanted = [...url.searchParams].filter(([, v]) => v.startsWith('eq.'));
      return Array.isArray(rows) ? rows.filter((r) => wanted.every(([k, v]) => String(r[k]) === v.slice(3))) : rows;
    }
    const write = `${method} ${name}`;
    this.calls.push({ name: write, body });
    return this.writes[write]?.(body) ?? new Reply(501, { message: `The test has no answer for ${write}`, code: 'E2E' });
  }

  private auth(name: string, method: string, url: URL, body: Json): unknown {
    this.calls.push({ name, body });
    if (name === 'auth/logout') {
      this.current = null;
      return new Reply(204);
    }
    if (name === 'auth/token' && url.searchParams.get('grant_type') === 'password') {
      const account = this.accounts.find((a) => a.email === body.email);
      if (account == null || body.password !== password) {
        return new Reply(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      }
      this.current = account;
      return this.session();
    }
    if (this.current == null) return new Reply(401, { error_code: 'no_authorization', msg: 'Not signed in' });
    if (name === 'auth/token') return this.session(); // a refresh
    if (name === 'auth/user' && method === 'GET') return this.user(this.current);
    return new Reply(501, { error_code: 'e2e', msg: `The test has no answer for ${method} ${name}` });
  }

  // No `expires_at`: the client works it out by the page's own, fixed clock.
  private session(): Json {
    const account = this.current!;
    return { access_token: token(account), token_type: 'bearer', expires_in: year, refresh_token: 'sample-refresh-token', user: this.user(account) };
  }

  private user(account: Account): Json {
    return {
      id: account.id, aud: 'authenticated', role: 'authenticated', email: account.email,
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { display_name: account.name }, created_at: '2026-01-01T00:00:00Z',
    };
  }
}
