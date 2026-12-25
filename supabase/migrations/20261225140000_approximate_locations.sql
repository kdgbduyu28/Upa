-- The app says a stay's exact spot is shared only after booking, but anyone
-- could read stays.location, and search measured distances from it.
--
-- stays.location is now an approximate point, 150 to 450 metres from the real
-- one, for everybody. Search, its distances and its map area already use that
-- column, so they can't give more away however often they are asked. The real
-- point lives in stay_spots, which only the host and guests with a confirmed or
-- completed booking can read.
--
-- Hosts still write stays.location, and a trigger puts the real point away. So an
-- app from before this change keeps working; it just shows the approximate point.

-- Not a schema PostgREST serves, and nobody but the owner may look inside.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- What the offsets are worked out from. Keep it when restoring a backup: with
-- another key every stay gets a second approximate point, and several of those
-- together narrow down the real one.
create table private.location_key (
  one boolean primary key default true check (one),
  key text not null
);
revoke all on private.location_key from public, anon, authenticated;
insert into private.location_key (key) values (gen_random_uuid()::text || gen_random_uuid()::text);

create table public.stay_spots (
  -- Deferred, because the trigger below files the spot just before its stay exists.
  stay_id  bigint primary key references public.stays (id) on delete cascade deferrable initially deferred,
  location extensions.geography(Point, 4326) not null
);
comment on table public.stay_spots is 'Where stays really are. Written only by the trigger on stays.location.';

alter table public.stay_spots enable row level security;
create policy "hosts and guests with a confirmed booking see the spot" on public.stay_spots for select
  using (
    exists (select 1 from public.stays s where s.id = stay_id and s.host_id = (select auth.uid()))
    or exists (
      select 1 from public.bookings b
      where b.stay_id = stay_spots.stay_id and b.guest_id = (select auth.uid())
        and b.kind = 'booking' and b.status in ('confirmed', 'completed')
    )
  );
revoke all on public.stay_spots from public, anon, authenticated;
grant select on public.stay_spots to authenticated;

/**
 * Files the point a host gives as the real spot and leaves an approximate one in
 * its place. Direction and distance come from a keyed hash of the stay and its
 * host: always the same for one stay (also when the nightly reset recreates it),
 * and not to be worked out from anything the API shows. No separate function does
 * the moving, since calling that with a known point would give the offset away.
 */
create or replace function public.hide_exact_spot() returns trigger
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  h bytea;
  metres double precision;
  direction double precision;
begin
  -- A form that read the approximate point and sent it back did not move the pin.
  -- The metre allows for rounding on the way; the real spot is never that close.
  if tg_op = 'UPDATE' and ST_DWithin(new.location, old.location, 1)
     and exists (select 1 from stay_spots where stay_id = new.id) then
    new.location := old.location;
    return new;
  end if;

  insert into stay_spots (stay_id, location) values (new.id, new.location)
  on conflict (stay_id) do update set location = excluded.location;

  select sha256(convert_to(concat_ws(':', k.key, new.host_id, new.id), 'UTF8')) into strict h
  from private.location_key k;
  direction := 2 * pi() * (get_byte(h, 0) * 65536 + get_byte(h, 1) * 256 + get_byte(h, 2)) / 16777216.0;
  -- The square root spreads the points evenly over the ring from 150 to 450 metres.
  metres := sqrt(150 ^ 2 + (450 ^ 2 - 150 ^ 2)
                 * (get_byte(h, 3) * 65536 + get_byte(h, 4) * 256 + get_byte(h, 5)) / 16777216.0);
  new.location := ST_SnapToGrid(ST_Project(new.location, metres, direction)::geometry, 0.00001)::geography;
  return new;
end $$;

create trigger stays_hide_spot before insert or update of location on public.stays
  for each row execute function public.hide_exact_spot();

-- Stays from before: with no spot filed yet, the trigger takes the point they have as the real one.
update public.stays set location = location;
