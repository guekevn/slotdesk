-- Stage 3: services, which staff perform them, and weekly working hours.
--
-- Rules enforced by the database, not just the UI:
-- * Only owners manage services and staff assignments.
-- * Owners set anyone's hours; staff may set only their own.
-- * A staff assignment can only link a service and a member of the SAME business.
-- * Working-hour ranges of one person on one weekday never overlap.

create extension if not exists btree_gist with schema extensions;

alter table public.businesses
  add column currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$');

-- ---------------------------------------------------------------- services

create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  duration_minutes int not null check (duration_minutes between 5 and 480 and duration_minutes % 5 = 0),
  price_cents int not null check (price_cents between 0 and 10000000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, business_id)
);
create index services_business_id_idx on public.services (business_id);

-- Which members perform which service. The composite foreign keys make it
-- impossible to link a service of business A to a member of business B.
create table public.staff_services (
  business_id uuid not null,
  service_id uuid not null,
  user_id uuid not null,
  primary key (service_id, user_id),
  foreign key (service_id, business_id) references public.services (id, business_id) on delete cascade,
  foreign key (business_id, user_id) references public.memberships (business_id, user_id) on delete cascade
);
create index staff_services_member_idx on public.staff_services (business_id, user_id);

-- ---------------------------------------------------------------- working hours

-- Minutes since midnight in the business time zone, weekday 0 = Sunday.
create table public.working_hours (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  user_id uuid not null,
  weekday smallint not null check (weekday between 0 and 6),
  start_minute smallint not null check (start_minute between 0 and 1439),
  end_minute smallint not null check (end_minute between 1 and 1440),
  check (end_minute > start_minute),
  foreign key (business_id, user_id) references public.memberships (business_id, user_id) on delete cascade,
  constraint working_hours_no_overlap exclude using gist (
    business_id with =,
    user_id with =,
    weekday with =,
    int4range(start_minute, end_minute) with &&
  )
);

-- Replaces one person's whole week in a single transaction. SECURITY INVOKER:
-- the caller's RLS policies decide whether the delete and inserts are allowed.
create function public.set_working_hours(p_business_id uuid, p_user_id uuid, p_hours jsonb)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if not (private.is_owner(p_business_id) or p_user_id = (select auth.uid())) then
    raise exception 'not allowed to change these working hours' using errcode = '42501';
  end if;

  delete from public.working_hours
  where business_id = p_business_id and user_id = p_user_id;

  insert into public.working_hours (business_id, user_id, weekday, start_minute, end_minute)
  select p_business_id, p_user_id, (h ->> 'weekday')::smallint,
         (h ->> 'start_minute')::smallint, (h ->> 'end_minute')::smallint
  from jsonb_array_elements(coalesce(p_hours, '[]'::jsonb)) as h;
end;
$$;

revoke all on function public.set_working_hours(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_working_hours(uuid, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- grants + RLS

alter table public.services enable row level security;
alter table public.staff_services enable row level security;
alter table public.working_hours enable row level security;

-- Public booking (stage 4) will read these through its own functions.
revoke all on public.services, public.staff_services, public.working_hours from anon;
grant select, insert, update on public.services to authenticated;
grant select, insert, delete on public.staff_services to authenticated;
grant select, insert, delete on public.working_hours to authenticated;

grant update (currency) on public.businesses to authenticated;

-- services
create policy "services: members read"
  on public.services for select to authenticated
  using (private.is_member(business_id));

create policy "services: owners create"
  on public.services for insert to authenticated
  with check (private.is_owner(business_id));

create policy "services: owners update"
  on public.services for update to authenticated
  using (private.is_owner(business_id))
  with check (private.is_owner(business_id));

-- A service cannot be moved to another business.
revoke update on public.services from authenticated;
grant update (name, duration_minutes, price_cents, active) on public.services to authenticated;

-- staff_services
create policy "staff_services: members read"
  on public.staff_services for select to authenticated
  using (private.is_member(business_id));

create policy "staff_services: owners assign"
  on public.staff_services for insert to authenticated
  with check (private.is_owner(business_id));

create policy "staff_services: owners unassign"
  on public.staff_services for delete to authenticated
  using (private.is_owner(business_id));

-- working_hours
create policy "working_hours: members read"
  on public.working_hours for select to authenticated
  using (private.is_member(business_id));

create policy "working_hours: owner or self insert"
  on public.working_hours for insert to authenticated
  with check (private.is_owner(business_id) or user_id = (select auth.uid()));

create policy "working_hours: owner or self delete"
  on public.working_hours for delete to authenticated
  using (private.is_owner(business_id) or user_id = (select auth.uid()));
