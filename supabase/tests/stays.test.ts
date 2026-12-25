import type { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';
import { addStay, asUser, createDb, failure, uid } from './pg';

const HOST = uid(1);
const GUEST = uid(2);
const OTHER = uid(3);

let db: PGlite;
beforeEach(async () => {
  db = await createDb([
    { id: HOST, name: 'Host' },
    { id: GUEST, name: 'Guest' },
    { id: OTHER, name: 'Other' },
  ]);
});

const book = (user: string | null, stay: number, from: number, to: number, guests = 2) =>
  asUser(db, user, `select * from book_stay($1, current_date + $2::int, current_date + $3::int, $4)`, [stay, from, to, guests]);

describe('profiles', () => {
  it('are created on sign-up with the display name', async () => {
    const r = await db.query<{ display_name: string }>(`select display_name from profiles where id = $1`, [GUEST]);
    expect(r.rows[0].display_name).toBe('Guest');
  });
});

describe('double booking', () => {
  it('rejects overlapping nights, allows back-to-back stays', async () => {
    const s = await addStay(db, HOST);
    await book(GUEST, s, 5, 8);
    expect(await failure(() => book(OTHER, s, 7, 9))).toMatch(/no longer available/);
    // Check-out day 8 is free for the next check-in: daterange is [from, to).
    await expect(book(OTHER, s, 8, 10)).resolves.toHaveLength(1);
  });

  it('frees the dates when a booking is cancelled', async () => {
    const s = await addStay(db, HOST);
    const [b] = await book(GUEST, s, 5, 8);
    await asUser(db, GUEST, `select set_booking_status($1, 'cancelled')`, [b.id]);
    await expect(book(OTHER, s, 6, 7)).resolves.toHaveLength(1);
  });

  it('host blocks stop bookings too', async () => {
    const s = await addStay(db, HOST);
    await asUser(db, HOST, `select block_dates($1, current_date + 3, current_date + 6)`, [s]);
    expect(await failure(() => book(GUEST, s, 5, 7))).toMatch(/no longer available/);
  });

  it('enforces the rule even when inserting directly as the owner', async () => {
    const s = await addStay(db, HOST);
    await db.query(`insert into bookings (stay_id, guest_id, during) values ($1, $2, daterange(current_date, current_date + 3))`, [s, GUEST]);
    expect(await failure(() =>
      db.query(`insert into bookings (stay_id, guest_id, during) values ($1, $2, daterange(current_date + 2, current_date + 4))`, [s, OTHER]),
    )).toMatch(/bookings_no_overlap/);
  });
});

describe('book_stay rules', () => {
  it('needs a signed-in guest who is not the host', async () => {
    const s = await addStay(db, HOST);
    expect(await failure(() => book(null, s, 2, 4))).toMatch(/permission denied|Sign in/);
    expect(await failure(() => book(HOST, s, 2, 4))).toMatch(/own stay/);
  });

  it('checks dates, minimum nights and guest count', async () => {
    const s = await addStay(db, HOST, { minNights: 3, maxGuests: 2 });
    expect(await failure(() => book(GUEST, s, -2, 2))).toMatch(/past/);
    expect(await failure(() => book(GUEST, s, 2, 4))).toMatch(/at least 3 nights/);
    expect(await failure(() => book(GUEST, s, 2, 6, 5))).toMatch(/up to 2 guests/);
  });

  it('is pending unless the stay is instant book', async () => {
    const a = await addStay(db, HOST);
    const b = await addStay(db, HOST, { instant: true });
    expect((await book(GUEST, a, 2, 4))[0].status).toBe('pending');
    expect((await book(GUEST, b, 2, 4))[0].status).toBe('confirmed');
  });

  it('charges the quoted total', async () => {
    const s = await addStay(db, HOST, { nightly: 2000, cleaning: 500 });
    const [b] = await book(GUEST, s, 2, 5);
    // 3 × 2000 + 500 cleaning + 5% service on 6000
    expect(Number(b.total_php)).toBe(6000 + 500 + 300);
  });
});

describe('status changes', () => {
  it('lets the host confirm, not the guest', async () => {
    const s = await addStay(db, HOST);
    const [b] = await book(GUEST, s, 5, 8);
    expect(await failure(() => asUser(db, GUEST, `select set_booking_status($1, 'confirmed')`, [b.id]))).toMatch(/can't change/);
    expect(await failure(() => asUser(db, OTHER, `select set_booking_status($1, 'cancelled')`, [b.id]))).toMatch(/can't change/);
    await asUser(db, HOST, `select set_booking_status($1, 'confirmed')`, [b.id]);
    const ev = await db.query<{ to_status: string }>(`select to_status from booking_events where booking_id = $1 order by id`, [b.id]);
    expect(ev.rows.map((r) => r.to_status)).toEqual(['pending', 'confirmed']);
  });
});

describe('requests nobody answered', () => {
  // As the owner, because book_stay refuses past dates. Days count from today in Manila.
  const request = async (stay: number, from: number, to: number, status = 'pending') =>
    Number((await db.query<{ id: number }>(
      `insert into bookings (stay_id, guest_id, during, status)
       values ($1, $2, daterange(manila_today() + $3::int, manila_today() + $4::int), $5) returning id`,
      [stay, GUEST, from, to, status])).rows[0].id);
  const statusOf = async (id: number) =>
    (await db.query<{ status: string }>(`select status from bookings where id = $1`, [id])).rows[0].status;

  it('lapse once check-in day has passed, freeing the nights left', async () => {
    const s = await addStay(db, HOST);
    const old = await request(s, -1, 4);
    expect(await failure(() => book(OTHER, s, 2, 4))).toMatch(/no longer available/);
    const r = await db.query<{ n: number }>(`select complete_past_bookings() as n`);
    expect(r.rows[0].n).toBe(0); // counts completed stays only
    expect(await statusOf(old)).toBe('cancelled');
    await expect(book(OTHER, s, 2, 4)).resolves.toHaveLength(1);
  });

  it('keep waiting through check-in day, and leave confirmed stays alone', async () => {
    const a = await request(await addStay(db, HOST), 0, 3);
    const b = await request(await addStay(db, HOST), -1, 3, 'confirmed');
    await db.query(`select complete_past_bookings()`);
    expect(await statusOf(a)).toBe('pending');
    expect(await statusOf(b)).toBe('confirmed');
  });

  it('can be declined but not confirmed after check-in day', async () => {
    const id = await request(await addStay(db, HOST), -1, 3);
    expect(await failure(() => asUser(db, HOST, `select set_booking_status($1, 'confirmed')`, [id]))).toMatch(/Check-in day has passed/);
    await asUser(db, HOST, `select set_booking_status($1, 'cancelled')`, [id]);
    expect(await statusOf(id)).toBe('cancelled');
  });
});

describe('date ranges without an end', () => {
  it('are refused for blocks, rates and bookings', async () => {
    const s = await addStay(db, HOST);
    for (const [from, to] of [[null, '2030-01-05'], ['2030-01-05', null], ['2030-01-05', '2030-01-05'], ['2030-01-05', '2030-01-01']]) {
      expect(await failure(() => asUser(db, HOST, `select block_dates($1, $2::date, $3::date)`, [s, from, to]))).toMatch(/Pick a first day/);
    }
    expect(await failure(() => asUser(db, HOST, `select block_dates($1, '2030-01-01', '2030-12-31')`, [s]))).toMatch(/at most 180 nights/);
    expect(await failure(() => asUser(db, HOST,
      `insert into stay_rates (stay_id, during, nightly_php) values ($1, '[2030-01-01,)', 4000)`, [s]))).toMatch(/stay_rates_dates_bounded/);
    expect(await failure(() => db.query(
      `insert into bookings (stay_id, guest_id, during) values ($1, $2, '[2030-01-01,)')`, [s, GUEST]))).toMatch(/bookings_dates_bounded/);
  });
});

describe('row-level security', () => {
  it('guests see their bookings, hosts see bookings on their stays, others see none', async () => {
    const s = await addStay(db, HOST);
    await book(GUEST, s, 5, 8);
    await book(OTHER, s, 10, 12);
    expect(await asUser(db, GUEST, `select id from bookings`)).toHaveLength(1);
    expect(await asUser(db, HOST, `select id from bookings`)).toHaveLength(2);
    expect(await asUser(db, null, `select id from bookings`)).toHaveLength(0);
  });

  it('hides drafts from everyone but their host', async () => {
    await addStay(db, HOST, { published: false });
    expect(await asUser(db, GUEST, `select id from stays`)).toHaveLength(0);
    expect(await asUser(db, HOST, `select id from stays`)).toHaveLength(1);
  });

  it('stops hosts editing other hosts\' stays and their own ratings', async () => {
    const s = await addStay(db, HOST);
    await asUser(db, OTHER, `update stays set title = 'Hijacked listing' where id = $1`, [s]);
    const r = await db.query<{ title: string }>(`select title from stays where id = $1`, [s]);
    expect(r.rows[0].title).not.toBe('Hijacked listing');
    expect(await failure(() => asUser(db, HOST, `update stays set rating_avg = 5 where id = $1`, [s]))).toMatch(/permission denied/);
  });

  it('never exposes scraped listings', async () => {
    expect(await failure(() => asUser(db, null, `select * from market_listings`))).toBeNull();
    expect(await asUser(db, null, `select * from market_listings`)).toHaveLength(0);
  });
});

describe('seasonal rates and quotes', () => {
  it('rejects overlapping rates for one stay', async () => {
    const s = await addStay(db, HOST);
    await db.query(`insert into stay_rates (stay_id, during, nightly_php) values ($1, daterange(current_date + 1, current_date + 5), 4000)`, [s]);
    expect(await failure(() =>
      db.query(`insert into stay_rates (stay_id, during, nightly_php) values ($1, daterange(current_date + 4, current_date + 9), 5000)`, [s]),
    )).toMatch(/stay_rates_no_overlap/);
  });

  it('prices each night by its rate', async () => {
    const s = await addStay(db, HOST, { nightly: 2000 });
    await db.query(`insert into stay_rates (stay_id, during, nightly_php, label) values ($1, daterange(current_date + 2, current_date + 4), 3000, 'Peak')`, [s]);
    const [{ q }] = await asUser<{ q: { subtotal: number; per_night: { price: number }[] } }>(
      db, null, `select quote_stay($1, current_date + 1, current_date + 5) as q`, [s]);
    expect(q.per_night.map((n) => Number(n.price))).toEqual([2000, 3000, 3000, 2000]);
    expect(Number(q.subtotal)).toBe(10000);
  });

  it('uses the monthly rate for 28+ nights', async () => {
    const s = await addStay(db, HOST, { nightly: 2000, monthly: 30000 });
    const [{ q }] = await asUser<{ q: { subtotal: number; monthly_rate_applied: boolean } }>(
      db, null, `select quote_stay($1, current_date + 1, current_date + 31) as q`, [s]);
    expect(q.monthly_rate_applied).toBe(true);
    expect(Number(q.subtotal)).toBe(30000);
  });

  type Money = {
    nights: number; monthly_rate_applied: boolean; per_night: { night: string; price: number }[];
    subtotal: number; cleaning_fee: number; service_fee: number; total: number;
  };
  const quote = async (stay: number, from: string, to: string) =>
    (await asUser<{ q: Money }>(db, null, `select quote_stay($1, $2::date, $3::date) as q`, [stay, from, to]))[0].q;

  it('counts nights across month ends, leap days and new year', async () => {
    const s = await addStay(db, HOST, { nightly: 1000 });
    expect((await quote(s, '2028-02-27', '2028-03-01')).per_night.map((n) => n.night)).toEqual(['2028-02-27', '2028-02-28', '2028-02-29']);
    expect((await quote(s, '2027-02-27', '2027-03-01')).nights).toBe(2);
    expect((await quote(s, '2026-12-30', '2027-01-02')).per_night.map((n) => n.night)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
  });

  it('rounds the fee to whole pesos, and the parts add up to the total', async () => {
    const s = await addStay(db, HOST, { nightly: 2510, cleaning: 450 });
    const one = await quote(s, '2030-06-01', '2030-06-02');
    expect(Number(one.service_fee)).toBe(126); // 5% of 2,510 is 125.50
    expect(Number(one.total)).toBe(2510 + 450 + 126);

    const m = await addStay(db, HOST, { nightly: 2000, monthly: 25000, cleaning: 700 });
    const long = await quote(m, '2030-06-01', '2030-06-30');
    expect(Number(long.subtotal)).toBe(24167); // 25,000 × 29 ÷ 30
    expect(Number(long.service_fee)).toBe(1208);
    expect(Number(long.total)).toBe(24167 + 700 + 1208);
  });

  it('switches to the monthly rate at 28 nights, not 27', async () => {
    const s = await addStay(db, HOST, { nightly: 2000, monthly: 30000 });
    expect((await quote(s, '2030-02-01', '2030-02-28')).monthly_rate_applied).toBe(false);
    expect((await quote(s, '2030-02-01', '2030-03-01')).monthly_rate_applied).toBe(true);
  });

  it('does not charge the seasonal price for the check-out day', async () => {
    const s = await addStay(db, HOST, { nightly: 2000 });
    await db.query(`insert into stay_rates (stay_id, during, nightly_php) values ($1, '[2030-12-24,2030-12-26)', 5000)`, [s]);
    expect((await quote(s, '2030-12-22', '2030-12-24')).per_night.map((n) => Number(n.price))).toEqual([2000, 2000]);
    expect((await quote(s, '2030-12-25', '2030-12-27')).per_night.map((n) => Number(n.price))).toEqual([5000, 2000]);
  });

  it('calls yesterday in Manila past and today free', async () => {
    const s = await addStay(db, HOST);
    const r = await asUser<{ status: string }>(db, null, `select status from stay_calendar($1, manila_today() - 1, manila_today() + 1)`, [s]);
    expect(r.map((d) => d.status)).toEqual(['past', 'free']);
  });
});

describe('search', () => {
  it('finds stays despite typos and accents', async () => {
    await addStay(db, HOST, { title: 'Quiet studio in Parañaque', city: 'paranaque', area: 'BF Homes' });
    await addStay(db, HOST, { title: 'Garden house in Baguio', city: 'baguio', area: 'Camp John Hay', kind: 'house' });
    const hit = async (q: string) =>
      (await asUser<{ title: string }>(db, null, `select title from search_stays(p_q => $1)`, [q])).map((r) => r.title);
    expect(await hit('paranaque')).toEqual(['Quiet studio in Parañaque']);
    expect(await hit('baguoi garden')).toEqual(['Garden house in Baguio']);
  });

  it('matches a misspelt city plus an amenity', async () => {
    await addStay(db, HOST, { title: 'High-floor 1BR with a view', amenities: ['wifi', 'pool'] });
    await addStay(db, HOST, { title: 'Quiet 1BR near the park', amenities: ['wifi', 'backup-power'] });
    const r = await asUser<{ title: string }>(db, null, `select title from search_stays(p_q => 'makatii pool')`);
    expect(r.map((x) => x.title)).toEqual(['High-floor 1BR with a view']);
  });

  it('filters by distance and sorts nearest first', async () => {
    const near = await addStay(db, HOST, { lat: 14.5550, lng: 121.0250 });
    const mid = await addStay(db, HOST, { lat: 14.5650, lng: 121.0300 });
    await addStay(db, HOST, { city: 'cebu-city', lat: 10.3157, lng: 123.8854 });
    const r = await asUser<{ id: number; distance_m: number }>(db, null,
      `select id, distance_m from search_stays(p_lat => 14.5547, p_lng => 121.0244, p_radius_km => 5, p_sort => 'distance')`);
    expect(r.map((x) => Number(x.id))).toEqual([near, mid]);
    expect(r[0].distance_m).toBeLessThan(600); // 75 m, plus up to 450 because places are approximate
  });

  it('only returns stays free on the chosen dates', async () => {
    const a = await addStay(db, HOST);
    const b = await addStay(db, HOST);
    await book(GUEST, a, 5, 8);
    const r = await asUser<{ id: number }>(db, OTHER,
      `select id from search_stays(p_check_in => current_date + 6, p_check_out => current_date + 9)`);
    expect(r.map((x) => Number(x.id))).toEqual([b]);
  });

  it('filters amenities with JSONB containment', async () => {
    const pool = await addStay(db, HOST, { amenities: ['wifi', 'pool'] });
    await addStay(db, HOST, { amenities: ['wifi'] });
    const r = await asUser<{ id: number }>(db, null, `select id from search_stays(p_amenities => '["pool"]')`);
    expect(r.map((x) => Number(x.id))).toEqual([pool]);
  });
});

describe('where a stay is', () => {
  const REAL = { lat: 14.5547, lng: 121.0244 }; // where addStay puts it
  type At = { lat: number; lng: number };
  const LAT_LNG = 'st_y(location::geometry) as lat, st_x(location::geometry) as lng';
  const shown = async (user: string | null, stay: number) =>
    (await asUser<At>(db, user, `select ${LAT_LNG} from stays where id = $1`, [stay]))[0];
  const spot = async (user: string | null, stay: number): Promise<At | undefined> =>
    (await asUser<At>(db, user, `select ${LAT_LNG} from stay_spots where stay_id = $1`, [stay]))[0];
  const metres = async (a: At, b: At) =>
    (await db.query<{ d: number }>(
      `select st_distance(st_setsrid(st_makepoint($1, $2), 4326)::geography, st_setsrid(st_makepoint($3, $4), 4326)::geography) as d`,
      [a.lng, a.lat, b.lng, b.lat])).rows[0].d;
  const point = (p: At) => `SRID=4326;POINT(${p.lng} ${p.lat})`;

  it('is approximate on the stay itself, and the same for everyone, every time', async () => {
    const s = await addStay(db, HOST);
    const first = await shown(null, s);
    const off = await metres(first, REAL);
    expect(off).toBeGreaterThan(148);
    expect(off).toBeLessThan(452);
    for (const user of [null, GUEST, OTHER, HOST]) expect(await shown(user, s)).toEqual(first);
  });

  it('is exact for the host and for guests with a confirmed or completed booking', async () => {
    const s = await addStay(db, HOST);
    const [b] = await book(GUEST, s, 2, 4);
    expect(await failure(() => spot(null, s))).toMatch(/permission denied/);
    expect(await spot(HOST, s)).toEqual(REAL);

    for (const [status, allowed] of [['pending', false], ['confirmed', true], ['completed', true], ['cancelled', false]] as const) {
      await db.query(`update bookings set status = $2 where id = $1`, [b.id, status]);
      expect(await spot(GUEST, s), status).toEqual(allowed ? REAL : undefined);
      expect(await spot(OTHER, s), `someone else, ${status}`).toBeUndefined();
    }
  });

  it('a booking opens only the stay it is for, and hosting only your own', async () => {
    const mine = await addStay(db, HOST, { instant: true });
    const theirs = await addStay(db, OTHER);
    await book(GUEST, mine, 2, 4);
    expect((await asUser(db, GUEST, `select stay_id from stay_spots`)).map((r) => Number(r.stay_id))).toEqual([mine]);
    expect(await spot(HOST, theirs)).toBeUndefined();
  });

  it('search measures and filters from the approximate point', async () => {
    const s = await addStay(db, HOST);
    const at = await shown(null, s);
    const from = (p: At, km: number) => asUser<At & { id: number; distance_m: number }>(db, GUEST,
      `select id, lat, lng, distance_m from search_stays(p_lat => $1, p_lng => $2, p_radius_km => $3)`, [p.lat, p.lng, km]);

    expect(await from(REAL, 0.1)).toHaveLength(0);
    expect(await from(at, 0.01)).toHaveLength(1);
    const [hit] = await from(REAL, 2);
    expect({ lat: hit.lat, lng: hit.lng }).toEqual(at);
    expect(hit.distance_m).toBeCloseTo(await metres(REAL, at), 3);

    const box = (p: At) => asUser(db, null, `select id from search_stays(p_west => $1, p_south => $2, p_east => $3, p_north => $4)`,
      [p.lng - 0.0001, p.lat - 0.0001, p.lng + 0.0001, p.lat + 0.0001]);
    expect(await box(REAL)).toHaveLength(0);
    expect(await box(at)).toHaveLength(1);
  });

  it('hosts can add a stay and move it, and get the row back', async () => {
    const real = { lat: 14.561, lng: 121.031 };
    const [row] = await asUser<At & { id: number }>(db, HOST,
      `insert into stays (host_id, title, kind, city_id, location, nightly_php, published)
       select $1, 'A place of my own', 'condo', id, $2::geography, 2000, true from cities where slug = 'makati'
       returning id, ${LAT_LNG}`, [HOST, point(real)]);
    const s = Number(row.id);
    expect(await spot(HOST, s)).toEqual(real);
    expect(await metres(row, real)).toBeGreaterThan(148);

    const moved = { lat: 14.571, lng: 121.041 };
    await asUser(db, HOST, `update stays set location = $2::geography where id = $1 returning *`, [s, point(moved)]);
    expect(await spot(HOST, s)).toEqual(moved);
    expect(await metres(await shown(null, s), moved)).toBeLessThan(452);
    // Someone else can't move it, nor write a spot directly.
    expect(await asUser(db, OTHER, `update stays set location = $2::geography where id = $1 returning id`, [s, point(real)])).toHaveLength(0);
    expect(await failure(() => asUser(db, HOST, `update stay_spots set location = $2::geography where stay_id = $1`, [s, point(real)])))
      .toMatch(/permission denied/);
    expect(await spot(HOST, s)).toEqual(moved);
  });

  it('saving the form without moving the pin keeps both points', async () => {
    const s = await addStay(db, HOST);
    const at = await shown(null, s);
    // An app from before this change sends back the approximate point, the current one the real point.
    for (const sent of [at, REAL]) {
      await asUser(db, HOST, `update stays set title = 'A better title', location = $2::geography where id = $1`, [s, point(sent)]);
      expect(await spot(HOST, s)).toEqual(REAL);
      expect(await shown(null, s)).toEqual(at);
    }
  });

  it('offsets differ between stays, survive the nightly reset, and rest on a key nobody can read', async () => {
    const s = await addStay(db, HOST);
    const at = await shown(null, s);
    expect(await shown(null, await addStay(db, HOST))).not.toEqual(at); // same address, another offset

    await db.query(`delete from stays where id = $1`, [s]);
    expect((await db.query(`select 1 from stay_spots where stay_id = $1`, [s])).rows).toHaveLength(0);
    await db.query(
      `insert into stays (id, host_id, title, kind, city_id, location, nightly_php, published) overriding system value
       select $1, $2, 'The same place again', 'condo', id, $3::geography, 2000, true from cities where slug = 'makati'`,
      [s, HOST, point(REAL)]);
    expect(await shown(null, s)).toEqual(at);

    for (const user of [null, GUEST, HOST]) {
      expect(await failure(() => asUser(db, user, `select key from private.location_key`))).toMatch(/permission denied/);
    }
  });

  it('stays from before the change are moved once', async () => {
    const s = await addStay(db, HOST);
    const at = await shown(null, s);
    await db.exec(`alter table stays disable trigger stays_hide_spot; delete from stay_spots;`);
    await db.query(`update stays set location = $2::geography where id = $1`, [s, point(REAL)]);
    await db.exec(`alter table stays enable trigger stays_hide_spot;`);
    for (let run = 0; run < 2; run++) { // the statement at the end of the migration
      await db.exec(`update public.stays set location = location;`);
      expect(await spot(HOST, s)).toEqual(REAL);
      expect(await shown(null, s)).toEqual(at);
    }
  });
});

describe('reviews', () => {
  it('only after a completed stay, and they update the rating', async () => {
    const s = await addStay(db, HOST);
    const [b] = await book(GUEST, s, 1, 2);
    const review = () => asUser(db, GUEST,
      `insert into reviews (booking_id, stay_id, author_id, rating, body) values ($1, $2, $3, 5, 'Lovely')`, [b.id, s, GUEST]);
    expect(await failure(review)).toMatch(/row-level security/);
    await db.query(`update bookings set status = 'completed' where id = $1`, [b.id]);
    await review();
    const r = await db.query<{ rating_avg: string; rating_count: number }>(`select rating_avg, rating_count from stays where id = $1`, [s]);
    expect(Number(r.rows[0].rating_avg)).toBe(5);
    expect(r.rows[0].rating_count).toBe(1);
  });

  it('can be reworded by their author, but not moved to another stay or booking', async () => {
    const s = await addStay(db, HOST);
    const elsewhere = await addStay(db, OTHER);
    const [b] = await book(GUEST, s, 1, 2);
    const [b2] = await book(GUEST, elsewhere, 1, 2);
    await db.query(`update bookings set status = 'completed' where id = $1`, [b.id]);
    await asUser(db, GUEST, `insert into reviews (booking_id, stay_id, author_id, rating) values ($1, $2, $3, 5)`, [b.id, s, GUEST]);

    await asUser(db, GUEST, `update reviews set rating = 3, body = 'Noisy at night' where booking_id = $1`, [b.id]);
    expect(await failure(() => asUser(db, GUEST, `update reviews set stay_id = $1`, [elsewhere]))).toMatch(/permission denied/);
    expect(await failure(() => asUser(db, GUEST, `update reviews set booking_id = $1`, [b2.id]))).toMatch(/permission denied/);

    const r = await db.query<{ stay_id: number; rating: number }>(`select stay_id, rating from reviews`);
    expect(r.rows.map((x) => [Number(x.stay_id), x.rating])).toEqual([[s, 3]]);
  });

  it('complete_past_bookings finishes confirmed stays whose check-out passed', async () => {
    const s = await addStay(db, HOST);
    await db.query(`insert into bookings (stay_id, guest_id, during, status) values ($1, $2, daterange(current_date - 5, current_date - 2), 'confirmed')`, [s, GUEST]);
    const r = await db.query<{ n: number }>(`select complete_past_bookings() as n`);
    expect(r.rows[0].n).toBe(1);
  });
});

describe('deleting a stay', () => {
  const remove = (s: number) => asUser(db, HOST, `delete from stays where id = $1 returning id`, [s]);

  it('is refused while guests have bookings on it, finished ones included', async () => {
    const s = await addStay(db, HOST);
    const [b] = await book(GUEST, s, 1, 2);
    for (const status of ['pending', 'confirmed', 'completed']) {
      await db.query(`update bookings set status = $2 where id = $1`, [b.id, status]);
      expect(await failure(() => remove(s))).toMatch(/Unlist it/);
    }
    expect((await db.query(`select 1 from bookings`)).rows).toHaveLength(1);
  });

  it('works when there are only cancelled bookings and blocked dates', async () => {
    const s = await addStay(db, HOST);
    const [b] = await book(GUEST, s, 1, 2);
    await db.query(`update bookings set status = 'cancelled' where id = $1`, [b.id]);
    await asUser(db, HOST, `select block_dates($1, current_date + 5, current_date + 6)`, [s]);
    expect(await remove(s)).toHaveLength(1);
  });

  it('still lets a whole account be removed', async () => {
    const s = await addStay(db, HOST);
    await book(GUEST, s, 1, 2);
    await db.query(`delete from auth.users where id = $1`, [HOST]);
    expect((await db.query(`select 1 from stays`)).rows).toHaveLength(0);
  });
});
