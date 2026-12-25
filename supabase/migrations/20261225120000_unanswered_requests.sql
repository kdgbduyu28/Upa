-- Two gaps in the booking rules.
--
-- 1. A request the host never answered stayed 'pending' for good. Once check-in
--    day had passed the guest could no longer withdraw it, yet it still held its
--    remaining nights, so nobody else could book them.
-- 2. A daterange with a missing end is unbounded, and a CHECK that works out to
--    NULL passes. A block or a seasonal rate without a date therefore covered
--    every day there is.

/**
 * Nightly job: confirmed bookings whose check-out has passed become completed
 * (and reviewable), and requests still unanswered after check-in day are
 * cancelled, which frees their nights. Returns how many were completed.
 */
create or replace function public.complete_past_bookings() returns int
language sql
set search_path = public
as $$
  with lapsed as (
    update bookings set status = 'cancelled'
    where status = 'pending' and kind = 'booking' and lower(during) < manila_today()
  ), done as (
    update bookings set status = 'completed'
    where status = 'confirmed' and kind = 'booking' and upper(during) <= manila_today()
    returning 1
  )
  select count(*)::int from done
$$;

/**
 * Moves a booking along. Hosts confirm or decline pending requests and can
 * cancel; guests cancel before check-in; hosts unblock their own blocked dates.
 * A request can be confirmed up to and including its check-in day.
 */
create or replace function public.set_booking_status(p_booking bigint, p_status text)
returns public.bookings
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  b bookings;
  host uuid;
  ok boolean := false;
begin
  select * into b from bookings where id = p_booking for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;
  select s.host_id into host from stays s where s.id = b.stay_id;

  if me = host then
    if b.status = 'pending' and p_status = 'confirmed' and lower(b.during) < manila_today() then
      raise exception 'Check-in day has passed, so this request can''t be confirmed' using errcode = '22023';
    end if;
    ok := (b.status = 'pending'   and p_status in ('confirmed', 'cancelled'))
       or (b.status = 'confirmed' and p_status = 'cancelled');
  elsif me = b.guest_id and b.kind = 'booking' then
    ok := b.status in ('pending', 'confirmed') and p_status = 'cancelled'
          and lower(b.during) > manila_today();
  end if;

  if not ok then
    raise exception 'You can''t change this booking to %', p_status using errcode = '42501';
  end if;

  update bookings set status = p_status where id = p_booking returning * into b;
  return b;
end $$;

/** Hosts block dates on their own stay (maintenance, personal use). */
create or replace function public.block_dates(p_stay bigint, p_from date, p_to date, p_note text default '')
returns public.bookings
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  b bookings;
begin
  if not exists (select 1 from stays where id = p_stay and host_id = me) then
    raise exception 'Not your stay' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to <= p_from then
    raise exception 'Pick a first day and a later last day' using errcode = '22023';
  end if;
  if p_to - p_from > 180 then
    raise exception 'Block at most 180 nights at a time' using errcode = '22023';
  end if;
  begin
    insert into bookings (stay_id, guest_id, kind, during, status, note)
    values (p_stay, me, 'blackout', daterange(p_from, p_to), 'confirmed', left(coalesce(p_note, ''), 500))
    returning * into b;
  exception when exclusion_violation then
    raise exception 'Those dates overlap a booking or another block' using errcode = 'P0001', hint = 'dates_taken';
  end;
  return b;
end $$;

-- Hosts write stay_rates directly, so the tables need the rule as well. NOT VALID:
-- it applies to every new or changed row without failing on one already there.
alter table public.bookings add constraint bookings_dates_bounded
  check (lower(during) is not null and upper(during) is not null) not valid;
alter table public.stay_rates add constraint stay_rates_dates_bounded
  check (lower(during) is not null and upper(during) is not null) not valid;
