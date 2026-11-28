-- Stage 5: manage bookings from the dashboard, and remove staff safely.

-- ---------------------------------------------------------------- staff removal
-- Before: bookings referenced memberships, so a staff member with ANY booking
-- (even an old one) could never be removed, and the UI failed silently.
-- Now: bookings keep pointing at the person (history stays intact), and
-- removal is refused only while they still have upcoming confirmed bookings.
-- create_booking() already checks that the person is assigned to the service.

alter table public.bookings drop constraint bookings_business_id_staff_id_fkey;
alter table public.bookings
  add constraint bookings_staff_id_fkey foreign key (staff_id) references auth.users (id);

create function private.block_removal_with_upcoming_bookings()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (
    select 1 from public.bookings
    where business_id = old.business_id and staff_id = old.user_id
      and status = 'confirmed' and starts_at > now()
  ) then
    raise exception 'this person still has upcoming bookings'
      using errcode = 'P0001', hint = 'HAS_UPCOMING_BOOKINGS';
  end if;
  return old;
end;
$$;

create trigger memberships_block_removal
  before delete on public.memberships
  for each row execute function private.block_removal_with_upcoming_bookings();

-- ---------------------------------------------------------------- status changes
-- Allowed:
--   confirmed  -> cancelled                 any time
--   confirmed  -> completed | no_show       once the appointment has started
--   completed | no_show -> confirmed        undo a mistake
--   cancelled  -> confirmed                 only for a future time that is still free
-- Owners can change any booking of their business; staff only their own.
create function public.set_booking_status(p_booking_id uuid, p_status public.booking_status)
returns public.booking_status
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_bk public.bookings%rowtype;
begin
  select * into v_bk from public.bookings where id = p_booking_id for update;
  if not found or not private.is_member(v_bk.business_id) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner(v_bk.business_id) or v_bk.staff_id = (select auth.uid())) then
    raise exception 'only the owner or the assigned person can change this booking'
      using errcode = '42501', hint = 'NOT_ALLOWED';
  end if;

  if v_bk.status = p_status then
    return p_status;
  end if;

  if not (
    (v_bk.status = 'confirmed' and p_status = 'cancelled')
    or (v_bk.status = 'confirmed' and p_status in ('completed', 'no_show') and v_bk.starts_at <= now())
    or (v_bk.status in ('completed', 'no_show') and p_status = 'confirmed')
    or (v_bk.status = 'cancelled' and p_status = 'confirmed' and v_bk.starts_at > now())
  ) then
    raise exception 'cannot change a % booking to %', v_bk.status, p_status
      using errcode = 'P0001', hint = 'BAD_TRANSITION';
  end if;

  begin
    update public.bookings set status = p_status where id = p_booking_id;
  exception when exclusion_violation then
    raise exception 'that time has been booked by someone else' using errcode = 'P0001', hint = 'SLOT_TAKEN';
  end;
  return p_status;
end;
$$;

revoke all on function public.set_booking_status(uuid, public.booking_status) from public, anon;
grant execute on function public.set_booking_status(uuid, public.booking_status) to authenticated;
