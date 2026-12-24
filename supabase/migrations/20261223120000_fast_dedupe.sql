-- finish_scrape_run() hit the two-minute statement timeout inside
-- dedupe_market_listings(): the self-join called fold() on both names for every
-- candidate pair, and candidates were everything in the same city, offer and kind.
-- Fold each name once instead, and only pair listings in neighbouring price bands.

/**
 * Same grouping rules as before: same city, offer, kind and bedrooms, floor area
 * within 2 sqm, price within 3%, and a similar building name (title when there's none).
 *
 * A price band is 3.1% wide on a log scale, so two prices within 3% of each other
 * are always in the same band or the next one. That makes price part of the
 * equality join; the exact 3% check still decides.
 */
create or replace function public.dedupe_market_listings() returns int
language plpgsql
set search_path = public, extensions
as $$
declare n int;
begin
  perform set_config('pg_trgm.similarity_threshold', '0.55', true);
  with listings as materialized (
    select id, city_id, offer, kind, coalesce(bedrooms, -1) as beds, building is null as unnamed,
           coalesce(floor_sqm, 0) as sqm, price_php, dupe_of,
           floor(ln(price_php::float8) / 0.031)::int as band,
           fold(coalesce(building, title)) as name
    from market_listings
    where active
  ), originals as materialized (
    select l.*, l.band + d.step as near_band
    from listings l cross join (values (-1), (0), (1)) as d(step)
    where l.dupe_of is null
  ), pairs as (
    select b.id, min(a.id) as original
    from originals a
    join listings b
      on a.city_id = b.city_id and a.offer = b.offer and a.kind = b.kind
     and a.beds = b.beds and a.unnamed = b.unnamed and a.near_band = b.band
     and a.id < b.id
     and abs(a.sqm - b.sqm) <= 2
     and abs(a.price_php - b.price_php) <= 0.03 * a.price_php
     and a.name % b.name
    group by b.id
  )
  update market_listings m set dupe_of = p.original
  from pairs p
  where m.id = p.id and m.dupe_of is distinct from p.original;
  get diagnostics n = row_count;
  return n;
end $$;

/**
 * Ends a run: marks listings unseen for 10 days inactive, dedupes, refreshes stats.
 * Safe to call again for the same run. Also closes runs that died before
 * finishing (a scrape is killed after 40 minutes, so two hours is well past that).
 */
create or replace function public.finish_scrape_run(p_run bigint, p_status text, p_errors jsonb default '[]')
returns void
language plpgsql
set search_path = public
as $$
declare gone int;
begin
  update market_listings set active = false
  where active and last_seen < now() - interval '10 days';
  get diagnostics gone = row_count;

  perform dedupe_market_listings();
  refresh materialized view concurrently market_stats;

  update scrape_runs set
    finished_at = now(), status = p_status, errors = coalesce(p_errors, '[]'),
    deactivated = deactivated + gone
  where id = p_run;

  update scrape_runs set status = 'failed', finished_at = now()
  where status = 'running' and id <> p_run and started_at < now() - interval '2 hours';
end $$;
