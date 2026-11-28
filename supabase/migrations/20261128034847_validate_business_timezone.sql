-- A wrong time zone would silently break every slot calculation, so only
-- names Postgres knows are accepted (checked by trigger: CHECK constraints
-- cannot look up pg_timezone_names).
create function private.validate_business_timezone()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'unknown time zone %', new.timezone using errcode = '22023', hint = 'BAD_TIMEZONE';
  end if;
  return new;
end;
$$;

create trigger businesses_validate_timezone
  before insert or update of timezone on public.businesses
  for each row execute function private.validate_business_timezone();
