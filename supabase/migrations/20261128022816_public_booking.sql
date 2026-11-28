-- Stage 4: public booking without customer accounts, and no double bookings.
--
-- * bookings can only be created through create_booking(), which re-checks the
--   service, the staff assignment, working hours and the 15-minute grid.
-- * An exclusion constraint makes overlapping bookings for one staff member
--   impossible, even when two customers submit at the same instant. This holds
--   across businesses too: one person cannot be in two places.
-- * Anonymous visitors only reach the data through SECURITY DEFINER functions
--   that return public fields (no staff emails, no other customers' details).

create type public.booking_status as enum ('confirmed', 'cancelled', 'completed', 'no_show');

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  service_id uuid not null,
  staff_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.booking_status not null default 'confirmed',
  price_cents int not null check (price_cents >= 0),
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 100),
  customer_email text not null check (customer_email = lower(btrim(customer_email)) and customer_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  customer_phone text check (customer_phone is null or char_length(customer_phone) <= 30),
  manage_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  foreign key (service_id, business_id) references public.services (id, business_id),
  -- Removing a staff member is blocked while they still have bookings.
  foreign key (business_id, staff_id) references public.memberships (business_id, user_id),
  constraint bookings_no_double_booking exclude using gist (
    staff_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status <> 'cancelled')
);
create index bookings_business_starts_idx on public.bookings (business_id, starts_at);
create index bookings_email_idx on public.bookings (business_id, customer_email);

alter table public.bookings enable row level security;
revoke all on public.bookings from anon;
grant select on public.bookings to authenticated;

create policy "bookings: members read"
  on public.bookings for select to authenticated
  using (private.is_member(business_id));

-- ---------------------------------------------------------------- public read

-- Name, services and bookable staff of a business, for the booking page.
create function public.get_public_business(p_slug text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'name', b.name,
    'slug', b.slug,
    'timezone', b.timezone,
    'currency', b.currency,
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'duration_minutes', s.duration_minutes,
        'price_cents', s.price_cents,
        'staff_ids', (select coalesce(jsonb_agg(ss.user_id), '[]'::jsonb)
                      from public.staff_services ss where ss.service_id = s.id)
      ) order by s.name)
      from public.services s
      where s.business_id = b.id and s.active
        and exists (select 1 from public.staff_services ss where ss.service_id = s.id)
    ), '[]'::jsonb),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.user_id,
        'name', coalesce(p.full_name, 'Team member')
      ) order by p.full_name)
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      where m.business_id = b.id
        and exists (select 1 from public.staff_services ss where ss.business_id = b.id and ss.user_id = m.user_id)
    ), '[]'::jsonb)
  )
  from public.businesses b
  where b.slug = p_slug;
$$;

-- Free start times on one local date, on a 15-minute grid, inside working hours,
-- in the future, at most 60 days ahead, and not overlapping existing bookings.
create function public.get_available_slots(
  p_slug text,
  p_service_id uuid,
  p_date date,
  p_staff_id uuid default null
)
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
        and tstzrange(bk.starts_at, bk.ends_at, '[)')
            && tstzrange(c.starts_at, c.starts_at + make_interval(mins => c.duration_minutes), '[)')
    )
  order by c.starts_at, c.user_id;
$$;

-- ---------------------------------------------------------------- create / view / cancel

create function public.create_booking(
  p_slug text,
  p_service_id uuid,
  p_staff_id uuid,
  p_starts_at timestamptz,
  p_name text,
  p_email text,
  p_phone text default null
)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_biz public.businesses%rowtype;
  v_svc public.services%rowtype;
  v_email text := lower(btrim(p_email));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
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

  if (select count(*) from public.bookings
      where business_id = v_biz.id and customer_email = v_email
        and status = 'confirmed' and starts_at > now()) >= 3 then
    raise exception 'too many upcoming bookings for this email' using errcode = 'P0001', hint = 'LIMIT';
  end if;

  -- Try every staff member who is free at that exact time (one, if a person was chosen).
  for v_staff in
    select s.staff_id
    from public.get_available_slots(p_slug, p_service_id, (p_starts_at at time zone v_biz.timezone)::date, p_staff_id) s
    where s.starts_at = p_starts_at
    order by random()
  loop
    begin
      insert into public.bookings (
        business_id, service_id, staff_id, starts_at, ends_at, price_cents,
        customer_name, customer_email, customer_phone
      ) values (
        v_biz.id, v_svc.id, v_staff, p_starts_at,
        p_starts_at + make_interval(mins => v_svc.duration_minutes), v_svc.price_cents,
        btrim(p_name), v_email, v_phone
      )
      returning manage_token into v_token;
      return v_token;
    exception when exclusion_violation then
      -- Someone else got this person a moment ago; try the next one.
      null;
    end;
  end loop;

  raise exception 'this time is no longer available' using errcode = 'P0001', hint = 'SLOT_TAKEN';
end;
$$;

-- What the customer sees on their confirmation page (token from the booking link).
create function public.get_booking(p_token uuid)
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
    'status', bk.status,
    'customer_name', bk.customer_name,
    'can_cancel', bk.status = 'confirmed' and bk.starts_at > now()
  )
  from public.bookings bk
  join public.businesses b on b.id = bk.business_id
  join public.services s on s.id = bk.service_id
  left join public.profiles p on p.id = bk.staff_id
  where bk.manage_token = p_token;
$$;

create function public.cancel_booking(p_token uuid)
returns boolean
language sql volatile security definer set search_path = ''
as $$
  with done as (
    update public.bookings set status = 'cancelled'
    where manage_token = p_token and status = 'confirmed' and starts_at > now()
    returning 1
  )
  select exists (select 1 from done);
$$;

revoke all on function
  public.get_public_business(text),
  public.get_available_slots(text, uuid, date, uuid),
  public.create_booking(text, uuid, uuid, timestamptz, text, text, text),
  public.get_booking(uuid),
  public.cancel_booking(uuid)
from public;

grant execute on function
  public.get_public_business(text),
  public.get_available_slots(text, uuid, date, uuid),
  public.create_booking(text, uuid, uuid, timestamptz, text, text, text),
  public.get_booking(uuid),
  public.cancel_booking(uuid)
to anon, authenticated;
