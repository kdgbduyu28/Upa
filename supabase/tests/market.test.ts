import type { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';
import { asUser, createDb } from './pg';

let db: PGlite;
let run: number;

beforeEach(async () => {
  db = await createDb();
  run = Number((await db.query<{ id: number }>(`insert into scrape_runs default values returning id`)).rows[0].id);
});

type Row = Partial<{
  source_id: string; offer: string; kind: string; city: string; area: string; title: string; building: string;
  bedrooms: number; floor_sqm: number; price_php: number;
}>;

// Distinct building names, so test listings aren't mistaken for reposts of one unit.
const BUILDINGS = ['Acacia', 'Bougainvillea', 'Camia', 'Dama de Noche', 'Ilang-Ilang', 'Jasmin', 'Kalachuchi', 'Lotus',
  'Mayumi', 'Narra', 'Orchid', 'Pandan', 'Rosal', 'Sampaguita', 'Tindalo', 'Waling-Waling', 'Yakal', 'Zinnia',
  'Agoho', 'Banaba', 'Dao', 'Guijo', 'Lauan', 'Molave', 'Talisay', 'Apitong', 'Kamagong', 'Mangkono', 'Bitaog',
  'Malabayabas', 'Supa', 'Tanguile', 'Almaciga', 'Bagtikan', 'Calantas'];

function row(i: number, o: Row = {}) {
  const b = `${BUILDINGS[i % BUILDINGS.length]} Residences`;
  return {
    source_id: `id-${i}`, url: `https://www.dotproperty.com.ph/ads/x_${i}`, offer: 'rent', kind: 'condo',
    city: 'makati', area: 'Salcedo Village', building: b, title: `1 Bedroom Condo for rent in ${b}`,
    bedrooms: 1, bathrooms: 1, floor_sqm: 40, price_php: 30000 + i * 1000, furnishing: 'furnished', ...o,
  };
}

const ingest = (rows: object[]) =>
  db.query<{ inserted: number; updated: number; price_changes: number }>(
    `select * from ingest_market_page($1, $2::jsonb)`, [run, JSON.stringify(rows)]).then((r) => r.rows[0]);

describe('ingest', () => {
  it('inserts new listings, updates seen ones and records price changes', async () => {
    expect(await ingest([row(1), row(2)])).toEqual({ inserted: 2, updated: 0, price_changes: 0 });
    expect(await ingest([row(1), row(2, { price_php: 99000 })])).toEqual({ inserted: 0, updated: 2, price_changes: 1 });
    const h = await db.query(`select * from market_price_history`);
    // First sightings write a row; the change on the same day overwrites that day's row.
    expect(h.rows).toHaveLength(2);
    const runRow = await db.query<{ seen: number; inserted: number; pages: number }>(`select * from scrape_runs where id = $1`, [run]);
    expect(runRow.rows[0]).toMatchObject({ seen: 4, inserted: 2, pages: 2 });
  });

  it('keeps the rent and sale sides of one "for Sale or Rent" listing apart', async () => {
    await ingest([row(1, { price_php: 45000 })]);
    const r = await ingest([row(1, { offer: 'sale', price_php: 9_000_000 })]);
    expect(r.inserted).toBe(1);
    const n = await db.query(`select offer, price_php from market_listings order by offer`);
    expect(n.rows).toEqual([{ offer: 'rent', price_php: '45000' }, { offer: 'sale', price_php: '9000000' }]);
  });

  it('drops rows with unknown cities or absurd prices', async () => {
    const r = await ingest([row(1, { city: 'atlantis' }), row(2, { price_php: 50 }), row(3)]);
    expect(r.inserted).toBe(1);
  });

  it('stores history in the monthly partition', async () => {
    await ingest([row(1)]);
    const r = await db.query<{ part: string }>(
      `select tableoid::regclass::text as part from market_price_history`);
    expect(r.rows[0].part).toMatch(/^market_price_history_\d{4}_\d{2}$/);
  });
});

describe('price history partitions', () => {
  const parts = async () =>
    (await db.query<{ name: string; rls: boolean }>(
      `select c.relname as name, c.relrowsecurity as rls from pg_inherits i
       join pg_class c on c.oid = i.inhrelid
       where i.inhparent = 'public.market_price_history'::regclass order by 1`)).rows;

  it('are closed to the API roles, old and newly made', async () => {
    await db.query(`select ensure_price_history_partitions(5)`);
    const all = await parts();
    expect(all.length).toBeGreaterThanOrEqual(7); // default + six months
    for (const p of all) {
      expect(p.rls, p.name).toBe(true);
      for (const role of ['anon', 'authenticated']) {
        const g = await db.query<{ ok: boolean }>(
          `select has_table_privilege($1, $2, 'select') or has_table_privilege($1, $2, 'insert')
                  or has_table_privilege($1, $2, 'update') or has_table_privilege($1, $2, 'delete') as ok`,
          [role, `public.${p.name}`]);
        expect(g.rows[0].ok, `${role} on ${p.name}`).toBe(false);
      }
    }
  });

  it('refuse direct reads and writes as anon or a signed-in user', async () => {
    await ingest([row(1)]);
    for (const user of [null, '00000000-0000-4000-8000-000000000001']) {
      await expect(asUser(db, user, `select * from market_price_history_default`)).rejects.toThrow(/permission denied/);
      await expect(asUser(db, user,
        `insert into market_price_history_default (listing_id, seen_on, price_php) values (1, '1990-01-01', 1)`,
      )).rejects.toThrow(/permission denied/);
    }
  });

  it('still feed market_stats for anon', async () => {
    await ingest([row(1)]);
    await db.query(`refresh materialized view market_stats`);
    const r = await asUser(db, null, `select count(*)::int as n from market_stats`);
    expect(r[0]).toMatchObject({ n: expect.any(Number) });
  });
});

describe('dedupe', () => {
  it('groups the same unit reposted by another agent', async () => {
    await ingest([
      row(1, { building: 'Salcedo Skysuites', title: '1 Bedroom Condo for rent in Salcedo Skysuites, Salcedo Village', price_php: 45000 }),
      row(2, { building: 'Salcedo Skysuites', title: '1 Bedroom Condo for rent in Salcedo SkySuites, Salcedo Village', price_php: 45500 }),
      row(3, { building: 'Greenbelt Hamilton', title: '1 Bedroom Condo for rent in Greenbelt Hamilton', price_php: 45000 }),
    ]);
    await db.query(`select dedupe_market_listings()`);
    const r = await db.query<{ source_id: string; dupe: string | null }>(
      `select l.source_id, o.source_id as dupe from market_listings l left join market_listings o on o.id = l.dupe_of order by l.id`);
    expect(r.rows).toEqual([
      { source_id: 'id-1', dupe: null },
      { source_id: 'id-2', dupe: 'id-1' },
      { source_id: 'id-3', dupe: null },
    ]);
  });

  it('finds the same pairs as comparing every listing with every other', async () => {
    // Prices step by about 1%, so pairs fall on both sides of the 3% limit and of band edges.
    await ingest(Array.from({ length: 160 }, (_, i) => row(i, {
      building: `${BUILDINGS[i % 2]} Residences`,
      price_php: Math.round(20000 * 1.0099 ** (i % 80)),
      floor_sqm: 40 + (i % 3) * 1.5,
      ...(i % 5 === 0 ? { bedrooms: undefined } : {}),
      ...(i % 7 === 0 ? { building: undefined, title: 'Cozy unit near the park' } : {}),
    })));
    await db.query(`select set_config('pg_trgm.similarity_threshold', '0.55', false)`);
    const expected = await db.query<{ id: number; original: number }>(
      `select b.id, min(a.id) as original
       from market_listings a join market_listings b
         on a.id < b.id and a.city_id = b.city_id and a.offer = b.offer and a.kind = b.kind
        and a.bedrooms is not distinct from b.bedrooms
        and abs(coalesce(a.floor_sqm, 0) - coalesce(b.floor_sqm, 0)) <= 2
        and abs(a.price_php - b.price_php) <= 0.03 * a.price_php
        and (a.building is null) = (b.building is null)
        and fold(coalesce(a.building, a.title)) % fold(coalesce(b.building, b.title))
       group by b.id order by b.id`);
    expect(expected.rows.length).toBeGreaterThan(20);
    await db.query(`select dedupe_market_listings()`);
    const got = await db.query(
      `select id, dupe_of as original from market_listings where dupe_of is not null order by id`);
    expect(got.rows).toEqual(expected.rows);
  });
});

describe('finishing a run', () => {
  it('can be repeated without losing its counts', async () => {
    await ingest([row(1), row(2)]);
    await db.query(`update market_listings set last_seen = now() - interval '11 days' where source_id = 'id-1'`);
    await db.query(`select finish_scrape_run($1, 'ok')`, [run]);
    await db.query(`select finish_scrape_run($1, 'ok')`, [run]);
    const r = await db.query(`select status, deactivated from scrape_runs where id = $1`, [run]);
    expect(r.rows[0]).toEqual({ status: 'ok', deactivated: 1 });
  });

  it('closes runs that died, but not one that may still be going', async () => {
    await db.query(`insert into scrape_runs (started_at) values (now() - interval '1 day'), (now() - interval '10 minutes')`);
    await db.query(`select finish_scrape_run($1, 'ok')`, [run]);
    const r = await db.query<{ status: string }>(`select status from scrape_runs order by id`);
    expect(r.rows.map((x) => x.status)).toEqual(['ok', 'failed', 'running']);
  });
});

describe('stats', () => {
  beforeEach(async () => {
    // Ten 1BR condos in Makati at 31k..40k, two 2BR at 60k/70k, and five sale listings.
    await ingest([
      ...Array.from({ length: 10 }, (_, i) => row(i + 1)),
      row(20, { bedrooms: 2, floor_sqm: 70, price_php: 60000 }),
      row(21, { bedrooms: 2, floor_sqm: 75, price_php: 70000 }),
      ...Array.from({ length: 5 }, (_, i) => row(30 + i, { offer: 'sale', price_php: 8000000 + i * 100000 })),
    ]);
    await db.query(`select finish_scrape_run($1, 'ok')`, [run]);
  });

  it('computes medians per bedroom count and for any bedrooms', async () => {
    const [one] = await asUser<{ n: number; median: string; p25: string }>(db, null,
      `select * from market_snapshot('makati', 'rent', 'condo', 1)`);
    expect(one.n).toBe(10);
    expect(Number(one.median)).toBe(35500);
    const [any] = await asUser<{ n: number }>(db, null, `select * from market_snapshot('makati', 'rent', 'condo', -1)`);
    expect(any.n).toBe(12);
  });

  it('ranks a rent among comparables', async () => {
    const [r] = await asUser<{ comparables: number; percentile: number; verdict: string }>(db, null,
      `select * from rent_check('makati', 'condo', 1, 40, 32500)`);
    expect(r.comparables).toBe(10);
    expect(r.percentile).toBe(20);
    expect(r.verdict).toBe('Cheaper than most');
  });

  it('breaks medians down by neighbourhood, leaving out thin areas', async () => {
    await ingest([
      row(40, { area: 'Rockwell', price_php: 80000 }), row(41, { area: 'Rockwell', price_php: 90000 }),
      row(42, { area: 'Rockwell', price_php: 85000 }), row(43, { area: 'Poblacion', price_php: 20000 }),
    ]);
    const r = await asUser<{ area: string; n: number; median: string }>(db, null,
      `select * from market_areas('makati', 'rent', 'condo', 1, 3)`);
    // The ten from beforeEach are all in Salcedo Village; Poblacion has one listing, so it's left out.
    expect(r.map((x) => [x.area, x.n, Number(x.median)])).toEqual([['Rockwell', 3, 85000], ['Salcedo Village', 10, 35500]]);
  });

  it('says when there is not enough data', async () => {
    const [r] = await asUser<{ verdict: string }>(db, null, `select * from rent_check('cebu-city', 'condo', 1, 40, 30000)`);
    expect(r.verdict).toMatch(/Not enough/);
  });

  it('computes gross yield from rent and sale price per sqm', async () => {
    const [y] = await asUser<{ yield_pct: string }>(db, null, `select * from gross_yield('makati', 'condo', 1)`);
    // rent 35.5k / 40 sqm × 12 ÷ (8.2M / 40 sqm) ≈ 5.2%
    expect(Number(y.yield_pct)).toBeCloseTo(5.2, 0);
  });

  it('marks listings unseen for 10 days inactive', async () => {
    await db.query(`update market_listings set first_seen = now() - interval '20 days', last_seen = now() - interval '11 days' where source_id = 'id-1'`);
    await db.query(`select finish_scrape_run($1, 'ok')`, [run]);
    const r = await db.query<{ active: boolean }>(`select active from market_listings where source_id = 'id-1'`);
    expect(r.rows[0].active).toBe(false);
  });
});
