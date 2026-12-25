-- Two ways one person could change what belongs to others.
--
-- 1. A review's author could move it to another stay or booking, since the update
--    policy only looks at the author. One finished trip was enough to rate any stay.
-- 2. Deleting a stay deleted its guests' bookings and reviews with it, upcoming
--    trips included.

-- As for stays: granting the allowed columns undoes Supabase's table-wide grant.
revoke update on public.reviews from anon, authenticated;
grant update (rating, body) on public.reviews to authenticated;

/**
 * A host can't delete a stay that guests have booked; unlisting hides it instead.
 * Cancelled bookings and the host's own blocked dates don't count. Only a direct
 * delete by a signed-in person is checked: removing a whole account, or the seed
 * script clearing sample data, still works.
 */
create or replace function public.keep_booked_stays() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and pg_trigger_depth() = 1 and exists (
    select 1 from bookings b
    where b.stay_id = old.id and b.kind = 'booking' and b.status <> 'cancelled'
  ) then
    raise exception 'Guests have booked this place, so it can''t be deleted. Unlist it to stop new bookings.'
      using errcode = 'P0001', hint = 'has_bookings';
  end if;
  return old;
end $$;

create trigger stays_keep_booked before delete on public.stays
  for each row execute function public.keep_booked_stays();
