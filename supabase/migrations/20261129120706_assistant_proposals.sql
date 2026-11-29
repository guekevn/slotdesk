-- Booking status changes proposed by the dashboard assistant (docs/ai-assistant.md).
--
-- The assistant never changes a booking. Its propose tool stores a proposal here (as the
-- signed-in user), the dashboard shows it as a card, and only a click on Confirm runs
-- confirm_booking_proposal(). That function, in one transaction, checks that the
-- proposal belongs to the caller, is unused and not expired, and that the booking still
-- has the status the card showed; then it marks the proposal used and changes the
-- status through set_booking_status(), with the same rules as the dashboard. If the
-- change fails, the proposal stays unused (the whole transaction rolls back).

create table public.assistant_proposals (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  from_status public.booking_status not null,
  to_status public.booking_status not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz,
  check (from_status <> to_status)
);
create index assistant_proposals_business_idx on public.assistant_proposals (business_id);
create index assistant_proposals_booking_idx on public.assistant_proposals (booking_id);
create index assistant_proposals_user_idx on public.assistant_proposals (user_id);

-- No direct access for anyone but the server: reads and writes go through the functions.
alter table public.assistant_proposals enable row level security;
revoke all on public.assistant_proposals from anon, authenticated;
grant select, insert, update, delete on public.assistant_proposals to service_role;

-- ---------------------------------------------------------------- private implementations

create function private.propose_booking_status(p_booking_id uuid, p_status public.booking_status)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_bk public.bookings%rowtype;
  v_id uuid;
begin
  select * into v_bk from public.bookings where id = p_booking_id;
  if not found or not private.is_member(v_bk.business_id) then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if not (private.is_owner(v_bk.business_id) or v_bk.staff_id = (select auth.uid())) then
    raise exception 'only the owner or the assigned person can change this booking'
      using errcode = '42501', hint = 'NOT_ALLOWED';
  end if;
  if v_bk.status = p_status then
    raise exception 'the booking already has that status' using errcode = 'P0001', hint = 'SAME_STATUS';
  end if;

  insert into public.assistant_proposals (business_id, booking_id, user_id, from_status, to_status)
  values (v_bk.business_id, v_bk.id, (select auth.uid()), v_bk.status, p_status)
  returning id into v_id;
  return v_id;
end;
$$;

create function private.confirm_booking_proposal(p_proposal_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_p public.assistant_proposals%rowtype;
  v_status public.booking_status;
begin
  select * into v_p from public.assistant_proposals
  where id = p_proposal_id and user_id = (select auth.uid())
  for update;
  if not found then
    raise exception 'proposal not found' using errcode = 'P0002', hint = 'PROPOSAL_NOT_FOUND';
  end if;
  if v_p.used_at is not null then
    raise exception 'proposal already used' using errcode = 'P0001', hint = 'PROPOSAL_USED';
  end if;
  if v_p.expires_at <= now() then
    raise exception 'proposal expired' using errcode = 'P0001', hint = 'PROPOSAL_EXPIRED';
  end if;

  select status into v_status from public.bookings where id = v_p.booking_id for update;
  if v_status is distinct from v_p.from_status then
    raise exception 'the booking changed since the proposal' using errcode = 'P0001', hint = 'PROPOSAL_STALE';
  end if;

  update public.assistant_proposals set used_at = now() where id = v_p.id;
  perform private.set_booking_status(v_p.booking_id, v_p.to_status);
  return jsonb_build_object('booking_id', v_p.booking_id, 'status', v_p.to_status);
end;
$$;

revoke all on function
  private.propose_booking_status(uuid, public.booking_status),
  private.confirm_booking_proposal(uuid)
from public, anon;
grant execute on function
  private.propose_booking_status(uuid, public.booking_status),
  private.confirm_booking_proposal(uuid)
to authenticated;

-- ---------------------------------------------------------------- public wrappers

create function public.propose_booking_status(p_booking_id uuid, p_status public.booking_status)
returns uuid language sql volatile security invoker set search_path = ''
as $$ select private.propose_booking_status(p_booking_id, p_status) $$;

create function public.confirm_booking_proposal(p_proposal_id uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.confirm_booking_proposal(p_proposal_id) $$;

revoke all on function
  public.propose_booking_status(uuid, public.booking_status),
  public.confirm_booking_proposal(uuid)
from public, anon;
grant execute on function
  public.propose_booking_status(uuid, public.booking_status),
  public.confirm_booking_proposal(uuid)
to authenticated;
