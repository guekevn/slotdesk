-- Usage of the dashboard assistant, and the limits that keep its cost bounded
-- (docs/ai-assistant.md, "Cost controls").
--
-- The server reserves a row before each question (reserve_assistant_usage) and fills in
-- the tokens afterwards. Both run with the service role only: a user who could write
-- here could also reset their own token counts. One lock serializes reservations, so
-- questions sent at the same moment cannot all pass a limit that only one more fits.

create table public.assistant_usage (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Demo only: a keyed hash of the visitor's IP, for the per-IP limit. Cleared after a day.
  ip_hash text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text check (outcome in ('answered', 'proposed', 'tool_limit', 'refused', 'truncated', 'error')),
  model text,
  tool_calls integer not null default 0 check (tool_calls >= 0),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0)
);
create index assistant_usage_business_time_idx on public.assistant_usage (business_id, created_at);
create index assistant_usage_user_time_idx on public.assistant_usage (user_id, created_at);
create index assistant_usage_ip_time_idx on public.assistant_usage (ip_hash, created_at) where ip_hash is not null;
create index assistant_usage_time_idx on public.assistant_usage (created_at);

alter table public.assistant_usage enable row level security;
revoke all on public.assistant_usage from anon, authenticated;
grant select, insert, update, delete on public.assistant_usage to service_role;

-- Checks the limits and reserves a row for one question; raises with a hint when a limit
-- is reached. Windows are rolling: the last hour for questions, the last 24 hours for
-- tokens. A null limit is not checked (the per-IP and demo-wide limits apply to the demo).
create function public.reserve_assistant_usage(
  p_business_id uuid,
  p_user_id uuid,
  p_ip_hash text,
  p_user_per_hour integer,
  p_ip_per_hour integer,
  p_business_tokens_per_day bigint,
  p_all_tokens_per_day bigint
)
returns bigint
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  v_id bigint;
begin
  perform pg_advisory_xact_lock(hashtext('public.assistant_usage'));

  -- IP hashes are only needed for the last hour's limit.
  update public.assistant_usage set ip_hash = null
  where ip_hash is not null and created_at < now() - interval '1 day';

  if (select count(*) from public.assistant_usage
      where user_id = p_user_id and created_at > now() - interval '1 hour') >= p_user_per_hour then
    raise exception 'assistant question limit for this user' using errcode = 'P0001', hint = 'LIMIT_USER';
  end if;

  if p_ip_hash is not null and p_ip_per_hour is not null and (
    select count(*) from public.assistant_usage
    where ip_hash = p_ip_hash and created_at > now() - interval '1 hour'
  ) >= p_ip_per_hour then
    raise exception 'assistant question limit for this connection' using errcode = 'P0001', hint = 'LIMIT_IP';
  end if;

  if (select coalesce(sum(input_tokens::bigint + output_tokens), 0) from public.assistant_usage
      where business_id = p_business_id and created_at > now() - interval '1 day') >= p_business_tokens_per_day then
    raise exception 'assistant token budget for this business' using errcode = 'P0001', hint = 'LIMIT_BUSINESS';
  end if;

  if p_all_tokens_per_day is not null and (
    select coalesce(sum(input_tokens::bigint + output_tokens), 0) from public.assistant_usage
    where created_at > now() - interval '1 day'
  ) >= p_all_tokens_per_day then
    raise exception 'assistant token budget for the whole site' using errcode = 'P0001', hint = 'LIMIT_ALL';
  end if;

  insert into public.assistant_usage (business_id, user_id, ip_hash)
  values (p_business_id, p_user_id, p_ip_hash)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.reserve_assistant_usage(uuid, uuid, text, integer, integer, bigint, bigint)
from public, anon, authenticated;
grant execute on function public.reserve_assistant_usage(uuid, uuid, text, integer, integer, bigint, bigint)
to service_role;
