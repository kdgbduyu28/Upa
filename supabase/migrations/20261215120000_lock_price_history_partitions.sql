-- Lock down market_price_history's partitions.
--
-- Row level security is set per table: the parent's RLS does not cover its
-- partitions, and Supabase's default privileges grant every new table in public
-- to anon and authenticated. So market_price_history_default and the monthly
-- partitions were readable and writable straight through PostgREST
-- (/rest/v1/market_price_history_2026_12 and so on).
--
-- Partitions get no grants and RLS with no policies. The parent is unchanged:
-- it already has RLS and no policies, and the app only reads price history
-- through market_stats and the market_* functions. The scraper connects as the
-- owner, and queries through the parent are checked against the parent only.

do $$
declare part regclass;
begin
  for part in
    select inhrelid::regclass from pg_inherits
    where inhparent = 'public.market_price_history'::regclass
  loop
    execute format('revoke all on table %s from anon, authenticated', part);
    execute format('alter table %s enable row level security', part);
  end loop;
end $$;

/** Makes sure monthly partitions exist from this month to `months_ahead` months out. */
create or replace function public.ensure_price_history_partitions(months_ahead int default 2)
returns int language plpgsql
set search_path = public
as $$
declare
  m date;
  made int := 0;
  part text;
begin
  for m in
    select generate_series(date_trunc('month', current_date),
                           date_trunc('month', current_date) + make_interval(months => months_ahead),
                           interval '1 month')::date
  loop
    part := format('market_price_history_%s', to_char(m, 'YYYY_MM'));
    if to_regclass('public.' || part) is null then
      execute format(
        'create table public.%I partition of public.market_price_history for values from (%L) to (%L)',
        part, m, (m + interval '1 month')::date);
      made := made + 1;
    end if;
    -- Also for partitions that already exist, in case one was made by hand.
    execute format('revoke all on table public.%I from anon, authenticated', part);
    execute format('alter table public.%I enable row level security', part);
  end loop;
  return made;
end $$;

revoke execute on function public.ensure_price_history_partitions(int) from public, anon, authenticated;
