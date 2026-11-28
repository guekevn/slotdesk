-- Stage 2: accounts, businesses, memberships (owner / staff) and staff invitations.
--
-- Security model
-- * Every table has RLS on. A user only sees businesses they are a member of.
-- * Clients never insert memberships directly. They go through two functions:
--   create_business (caller becomes owner) and accept_invitation (caller becomes
--   staff, only with a valid token sent to their own email address).
-- * Membership checks live in the non-exposed "private" schema as SECURITY
--   DEFINER functions, so policies on memberships do not recurse into themselves.

create schema if not exists private;
grant usage on schema private to authenticated;

create type public.member_role as enum ('owner', 'staff');

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text check (full_name is null or char_length(full_name) <= 100),
  created_at timestamptz not null default now()
);

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  slug text not null unique
    check (char_length(slug) between 3 and 40 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  timezone text not null default 'Asia/Jakarta',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.memberships (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index memberships_user_id_idx on public.memberships (user_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email like '%_@_%'),
  role public.member_role not null default 'staff' check (role = 'staff'),
  token uuid not null unique default gen_random_uuid(),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz
);
-- At most one open invitation per email per business.
create unique index invitations_open_unique
  on public.invitations (business_id, email) where accepted_at is null;

-- ---------------------------------------------------------------- helpers

create function private.is_member(p_business_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.business_id = p_business_id and m.user_id = (select auth.uid())
  );
$$;

create function private.is_owner(p_business_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.business_id = p_business_id
      and m.user_id = (select auth.uid())
      and m.role = 'owner'
  );
$$;

-- True when the two users share at least one business (used to show co-members' profiles).
create function private.shares_business(p_other_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.business_id = mine.business_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = p_other_user
  );
$$;

revoke all on function private.is_member(uuid), private.is_owner(uuid), private.shares_business(uuid) from public;
grant execute on function private.is_member(uuid), private.is_owner(uuid), private.shares_business(uuid) to authenticated;

-- ---------------------------------------------------------------- profile trigger

create function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    lower(new.email),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------- RPCs

-- Creates a business and makes the caller its owner, in one transaction.
create function public.create_business(p_name text, p_slug text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_id uuid;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  insert into public.businesses (name, slug, created_by)
  values (btrim(p_name), lower(btrim(p_slug)), v_user)
  returning id into v_id;

  insert into public.memberships (business_id, user_id, role)
  values (v_id, v_user, 'owner');

  return v_id;
end;
$$;

-- Joins the business of an open invitation addressed to the caller's own email.
create function public.accept_invitation(p_token uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_email text := lower((select auth.jwt()) ->> 'email');
  v_inv public.invitations%rowtype;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  select * into v_inv
  from public.invitations
  where token = p_token and accepted_at is null and expires_at > now()
  for update;

  if not found then
    raise exception 'invitation not found or expired' using errcode = 'P0002';
  end if;
  if v_inv.email <> v_email then
    raise exception 'invitation was sent to a different email' using errcode = '42501';
  end if;

  insert into public.memberships (business_id, user_id, role)
  values (v_inv.business_id, v_user, v_inv.role)
  on conflict (business_id, user_id) do nothing;

  update public.invitations set accepted_at = now() where id = v_inv.id;

  return v_inv.business_id;
end;
$$;

-- Lets the invite page show which business invited you, without exposing the table.
create function public.get_invitation(p_token uuid)
returns table (business_name text, email text, expired boolean, accepted boolean)
language sql stable security definer set search_path = ''
as $$
  select b.name, i.email, i.expires_at <= now(), i.accepted_at is not null
  from public.invitations i
  join public.businesses b on b.id = i.business_id
  where i.token = p_token and (select auth.uid()) is not null;
$$;

revoke all on function public.create_business(text, text), public.accept_invitation(uuid), public.get_invitation(uuid) from public, anon;
grant execute on function public.create_business(text, text), public.accept_invitation(uuid), public.get_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------- grants + RLS

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;

-- Nothing for anonymous visitors yet (the public booking page comes in stage 4).
revoke all on public.profiles, public.businesses, public.memberships, public.invitations from anon;
grant select, update on public.profiles to authenticated;
grant select, update on public.businesses to authenticated;
grant select, delete on public.memberships to authenticated;
grant select, insert, delete on public.invitations to authenticated;

-- profiles
create policy "profiles: read own or co-members"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.shares_business(id));

create policy "profiles: update own"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Email is copied from auth.users; users may only change their display name.
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- businesses
create policy "businesses: members read"
  on public.businesses for select to authenticated
  using (private.is_member(id));

create policy "businesses: owners update"
  on public.businesses for update to authenticated
  using (private.is_owner(id))
  with check (private.is_owner(id));

revoke update on public.businesses from authenticated;
grant update (name, timezone) on public.businesses to authenticated;

-- memberships
create policy "memberships: members read their business"
  on public.memberships for select to authenticated
  using (private.is_member(business_id));

-- Owners remove staff; staff can leave. Owner rows are never deleted this way.
create policy "memberships: remove staff"
  on public.memberships for delete to authenticated
  using (
    role = 'staff'
    and (private.is_owner(business_id) or user_id = (select auth.uid()))
  );

-- invitations
create policy "invitations: owners read"
  on public.invitations for select to authenticated
  using (private.is_owner(business_id));

create policy "invitations: owners create"
  on public.invitations for insert to authenticated
  with check (private.is_owner(business_id) and invited_by = (select auth.uid()));

create policy "invitations: owners revoke"
  on public.invitations for delete to authenticated
  using (private.is_owner(business_id));
