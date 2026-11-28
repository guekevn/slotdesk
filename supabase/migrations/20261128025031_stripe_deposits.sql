-- Stage 6: optional deposits paid with Stripe Checkout (test mode), plus API hygiene.
--
-- Deposit flow
-- * businesses.deposit_percent > 0 makes new bookings start as 'pending_payment'.
-- * A pending booking holds its slot for 45 minutes (the Stripe session lives 30),
--   so a customer paying at the last second cannot lose the slot.
-- * Expired holds stop counting immediately in get_available_slots and are
--   released (set to cancelled) before every new booking.
-- * Payment is confirmed only by the server with the Supabase secret key, via
--   confirm_booking_payment(), after Stripe says the session is paid.
--
-- API hygiene (Supabase advisor "SECURITY DEFINER function executable by anon")
-- * Privileged logic now lives in the non-exposed "private" schema. The public
--   schema only has thin SECURITY INVOKER wrappers that call it.

-- ---------------------------------------------------------------- columns

alter table public.businesses
  add column deposit_percent smallint not null default 0 check (deposit_percent between 0 and 100);
grant update (deposit_percent) on public.businesses to authenticated;

alter table public.bookings
  add column deposit_cents int not null default 0 check (deposit_cents >= 0),
  add column hold_expires_at timestamptz,
  add column paid_at timestamptz,
  add column refunded_at timestamptz,
  add column stripe_session_id text unique,
  add column stripe_payment_intent text,
  add constraint bookings_pending_has_hold check (status <> 'pending_payment' or hold_expires_at is not null);

grant usage on schema private to anon;

-- ---------------------------------------------------------------- move unchanged definer functions

alter function public.create_business(text, text) set schema private;
alter function public.accept_invitation(uuid) set schema private;
alter function public.get_invitation(uuid) set schema private;
alter function public.get_public_business(text) set schema private;

-- Old booking functions are replaced by new private versions below.
drop function public.get_available_slots(text, uuid, date, uuid);
drop function public.create_booking(text, uuid, uuid, timestamptz, text, text, text);
drop function public.get_booking(uuid);
drop function public.cancel_booking(uuid);
drop function public.set_booking_status(uuid, public.booking_status);

-- ---------------------------------------------------------------- private implementations

create function private.get_available_slots(p_slug text, p_service_id uuid, p_date date, p_staff_id uuid default null)
returns table (staff_id uuid, starts_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with biz as (
    select id, timezone from public.businesses where slug = p_slug
  ),
  svc as (
    select s.id, s.duration_minutes
    from public.services s join biz on s.business_id = biz.id
    where s.id = p_service_id and s.active
  ),
  ranges as (
    select wh.user_id, wh.start_minute, wh.end_minute
    from public.working_hours wh
    join biz on wh.business_id = biz.id
    join public.staff_services ss on ss.user_id = wh.user_id and ss.service_id = p_service_id
    where wh.weekday = extract(dow from p_date)::int
      and (p_staff_id is null or wh.user_id = p_staff_id)
  ),
  candidates as (
    select r.user_id,
           (p_date + make_interval(mins => m)) at time zone biz.timezone as starts_at,
           svc.duration_minutes
    from ranges r
    cross join biz
    cross join svc
    cross join lateral generate_series(r.start_minute::int, r.end_minute - svc.duration_minutes, 15) as m
  )
  select c.user_id, c.starts_at
  from candidates c
  where c.starts_at > now()
    and c.starts_at < now() + interval '60 days'
    and not exists (
      select 1 from public.bookings bk
      where bk.staff_id = c.user_id
        and bk.status <> 'cancelled'
        and not (bk.status = 'pending_payment' and bk.hold_expires_at <= now())
        and tstzrange(bk.starts_at, bk.ends_at, '[)')
            && tstzrange(c.starts_at, c.starts_at + make_interval(mins => c.duration_minutes), '[)')
    )
  order by c.starts_at, c.user_id;
$$;

create function private.create_booking(
  p_slug text, p_service_id uuid, p_staff_id uuid, p_starts_at timestamptz,
  p_name text, p_email text, p_phone text default null
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_biz public.businesses%rowtype;
  v_svc public.services%rowtype;
  v_email text := lower(btrim(p_email));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_deposit int;
  v_staff uuid;
  v_token uuid;
begin
  select * into v_biz from public.businesses where slug = p_slug;
  if not found then
    raise exception 'business not found' using errcode = 'P0002';
  end if;

  select * into v_svc from public.services
  where id = p_service_id and business_id = v_biz.id and active;
  if not found then
    raise exception 'service not available' using errcode = 'P0002';
  end if;

  -- Release unpaid holds that ran out, so they cannot block this booking.
  update public.bookings set status = 'cancelled'
  where business_id = v_biz.id and status = 'pending_payment' and hold_expires_at <= now();

  if (select count(*) from public.bookings
      where business_id = v_biz.id and customer_email = v_email
        and status in ('confirmed', 'pending_payment') and starts_at > now()) >= 3 then
    raise exception 'too many upcoming bookings for this email' using errcode = 'P0001', hint = 'LIMIT';
  end if;

  v_deposit := ceil(v_svc.price_cents * v_biz.deposit_percent / 100.0)::int;

  for v_staff in
    select s.staff_id
    from private.get_available_slots(p_slug, p_service_id, (p_starts_at at time zone v_biz.timezone)::date, p_staff_id) s
    where s.starts_at = p_starts_at
    order by random()
  loop
    begin
      insert into public.bookings (
        business_id, service_id, staff_id, starts_at, ends_at, price_cents,
        customer_name, customer_email, customer_phone,
        status, deposit_cents, hold_expires_at
      ) values (
        v_biz.id, v_svc.id, v_staff, p_starts_at,
        p_starts_at + make_interval(mins => v_svc.duration_minutes), v_svc.price_cents,
        btrim(p_name), v_email, v_phone,
        case when v_deposit > 0 then 'pending_payment' else 'confirmed' end::public.booking_status,
        v_deposit,
        case when v_deposit > 0 then now() + interval '45 minutes' end
      )
      returning manage_token into v_token;
      return v_token;
    exception when exclusion_violation then
      null; -- someone else got this person a moment ago; try the next one
    end;
  end loop;

  raise exception 'this time is no longer available' using errcode = 'P0001', hint = 'SLOT_TAKEN';
end;
$$;

create function private.get_booking(p_token uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'business_name', b.name,
    'business_slug', b.slug,
    'timezone', b.timezone,
    'currency', b.currency,
    'service_name', s.name,
    'staff_name', coalesce(p.full_name, 'Team member'),
    'starts_at', bk.starts_at,
    'ends_at', bk.ends_at,
    'price_cents', bk.price_cents,
    'deposit_cents', bk.deposit_cents,
    'paid', bk.paid_at is not null,
    'refunded', bk.refunded_at is not null,
    'status', case when bk.status = 'pending_payment' and bk.hold_expires_at <= now()
                   then 'cancelled' else bk.status::text end,
    'hold_expires_at', bk.hold_expires_at,
    'customer_name', bk.customer_name,
    'can_cancel', bk.status in ('confirmed', 'pending_payment') and bk.starts_at > now()
                  and not (bk.status = 'pending_payment' and bk.hold_expires_at <= now()),
    'refund_if_cancelled', bk.paid_at is not null and bk.refunded_at is null
                           and bk.starts_at > now() + interval '24 hours'
  )
  from public.bookings bk
  join public.businesses b on b.id = bk.business_id
  join public.services s on s.id = bk.service_id
  left join public.profiles p on p.id = bk.staff_id
  where bk.manage_token = p_token;
$$;

-- Returns whether a deposit should be refunded (paid, and at least 24 h ahead).
create function private.cancel_booking(p_token uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_bk public.bookings%rowtype;
begin
  -- hold_expires_at = null marks a deliberate cancel (vs. a hold that ran out).
  update public.bookings set status = 'cancelled', hold_expires_at = null
  where manage_token = p_token
    and status in ('confirmed', 'pending_payment')
    and starts_at > now()
  returning * into v_bk;

  if not found then
    return jsonb_build_object('cancelled', false, 'refund', false);
  end if;
  return jsonb_build_object(
    'cancelled', true,
    'refund', v_bk.paid_at is not null and v_bk.refunded_at is null
              and v_bk.starts_at > now() + interval '24 hours'
  );
end;
$$;

create function private.set_booking_status(p_booking_id uuid, p_status public.booking_status)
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

  -- Payment state is owned by the payment flow, never set by hand.
  if not (
    (v_bk.status in ('confirmed', 'pending_payment') and p_status = 'cancelled')
    or (v_bk.status = 'confirmed' and p_status in ('completed', 'no_show') and v_bk.starts_at <= now())
    or (v_bk.status in ('completed', 'no_show') and p_status = 'confirmed')
    or (v_bk.status = 'cancelled' and p_status = 'confirmed' and v_bk.starts_at > now()
        and (v_bk.deposit_cents = 0 or (v_bk.paid_at is not null and v_bk.refunded_at is null)))
  ) then
    raise exception 'cannot change a % booking to %', v_bk.status, p_status
      using errcode = 'P0001', hint = 'BAD_TRANSITION';
  end if;

  begin
    update public.bookings
    set status = p_status,
        hold_expires_at = case when p_status = 'cancelled' then null else hold_expires_at end
    where id = p_booking_id;
  exception when exclusion_violation then
    raise exception 'that time has been booked by someone else' using errcode = 'P0001', hint = 'SLOT_TAKEN';
  end;
  return p_status;
end;
$$;

revoke all on function
  private.get_available_slots(text, uuid, date, uuid),
  private.create_booking(text, uuid, uuid, timestamptz, text, text, text),
  private.get_booking(uuid),
  private.cancel_booking(uuid),
  private.set_booking_status(uuid, public.booking_status)
from public;

grant execute on function
  private.get_public_business(text),
  private.get_available_slots(text, uuid, date, uuid),
  private.create_booking(text, uuid, uuid, timestamptz, text, text, text),
  private.get_booking(uuid),
  private.cancel_booking(uuid)
to anon, authenticated;
grant execute on function
  private.create_business(text, text),
  private.accept_invitation(uuid),
  private.get_invitation(uuid),
  private.set_booking_status(uuid, public.booking_status)
to authenticated;

-- ---------------------------------------------------------------- server-only payment confirmation
-- SECURITY INVOKER and executable only by service_role (the Supabase secret key,
-- used by the Next.js server after verifying with Stripe).

create function public.confirm_booking_payment(
  p_booking_id uuid, p_session_id text, p_payment_intent text, p_amount_cents int
)
returns text
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  v_bk public.bookings%rowtype;
begin
  select * into v_bk from public.bookings where id = p_booking_id for update;
  if not found then
    return 'not_found';
  end if;
  if v_bk.paid_at is not null then
    return 'already_paid';
  end if;
  if p_amount_cents <> v_bk.deposit_cents then
    return 'amount_mismatch';
  end if;

  update public.bookings
  set paid_at = now(), stripe_session_id = p_session_id, stripe_payment_intent = p_payment_intent
  where id = p_booking_id;

  -- Cancelled on purpose (by customer or owner) while the payment was open: keep it
  -- cancelled; the server refunds.
  if v_bk.status = 'cancelled' and v_bk.hold_expires_at is null then
    return 'cancelled';
  end if;

  if v_bk.status = 'pending_payment' or v_bk.status = 'cancelled' then
    begin
      -- A hold that was released can come back only if the time is still free.
      update public.bookings set status = 'confirmed', hold_expires_at = null where id = p_booking_id;
    exception when exclusion_violation then
      update public.bookings set status = 'cancelled' where id = p_booking_id;
      return 'slot_lost';
    end;
  end if;
  return 'confirmed';
end;
$$;

revoke all on function public.confirm_booking_payment(uuid, text, text, int) from public, anon, authenticated;
grant execute on function public.confirm_booking_payment(uuid, text, text, int) to service_role;

-- ---------------------------------------------------------------- public wrappers (SECURITY INVOKER)

create function public.create_business(p_name text, p_slug text)
returns uuid language sql volatile security invoker set search_path = ''
as $$ select private.create_business(p_name, p_slug) $$;

create function public.accept_invitation(p_token uuid)
returns uuid language sql volatile security invoker set search_path = ''
as $$ select private.accept_invitation(p_token) $$;

create function public.get_invitation(p_token uuid)
returns table (business_name text, email text, expired boolean, accepted boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.get_invitation(p_token) $$;

create function public.get_public_business(p_slug text)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.get_public_business(p_slug) $$;

create function public.get_available_slots(p_slug text, p_service_id uuid, p_date date, p_staff_id uuid default null)
returns table (staff_id uuid, starts_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.get_available_slots(p_slug, p_service_id, p_date, p_staff_id) $$;

create function public.create_booking(
  p_slug text, p_service_id uuid, p_staff_id uuid, p_starts_at timestamptz,
  p_name text, p_email text, p_phone text default null
)
returns uuid language sql volatile security invoker set search_path = ''
as $$ select private.create_booking(p_slug, p_service_id, p_staff_id, p_starts_at, p_name, p_email, p_phone) $$;

create function public.get_booking(p_token uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.get_booking(p_token) $$;

create function public.cancel_booking(p_token uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.cancel_booking(p_token) $$;

create function public.set_booking_status(p_booking_id uuid, p_status public.booking_status)
returns public.booking_status language sql volatile security invoker set search_path = ''
as $$ select private.set_booking_status(p_booking_id, p_status) $$;

revoke all on function
  public.create_business(text, text),
  public.accept_invitation(uuid),
  public.get_invitation(uuid),
  public.get_public_business(text),
  public.get_available_slots(text, uuid, date, uuid),
  public.create_booking(text, uuid, uuid, timestamptz, text, text, text),
  public.get_booking(uuid),
  public.cancel_booking(uuid),
  public.set_booking_status(uuid, public.booking_status)
from public;

grant execute on function
  public.get_public_business(text),
  public.get_available_slots(text, uuid, date, uuid),
  public.create_booking(text, uuid, uuid, timestamptz, text, text, text),
  public.get_booking(uuid),
  public.cancel_booking(uuid)
to anon, authenticated;
grant execute on function
  public.create_business(text, text),
  public.accept_invitation(uuid),
  public.get_invitation(uuid),
  public.set_booking_status(uuid, public.booking_status)
to authenticated;
