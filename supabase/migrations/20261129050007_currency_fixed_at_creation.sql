-- The currency is chosen once, when a business is created, and cannot change.
-- Prices, bookings and Stripe deposits are amounts in that currency; changing it
-- later would relabel paid amounts ($50 shown as Rp 50) without converting them.

revoke update (currency) on public.businesses from authenticated;

-- create_business gains the currency. The default keeps two-argument calls working.
drop function public.create_business(text, text);
drop function private.create_business(text, text);

create function private.create_business(p_name text, p_slug text, p_currency text default 'USD')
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
  -- Same list as CURRENCIES in src/lib/format.ts (all two-decimal in Stripe).
  if p_currency is null or p_currency not in ('USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'IDR') then
    raise exception 'unsupported currency' using errcode = '22023', hint = 'BAD_CURRENCY';
  end if;

  insert into public.businesses (name, slug, currency, created_by)
  values (btrim(p_name), lower(btrim(p_slug)), p_currency, v_user)
  returning id into v_id;

  insert into public.memberships (business_id, user_id, role)
  values (v_id, v_user, 'owner');

  return v_id;
end;
$$;

create function public.create_business(p_name text, p_slug text, p_currency text default 'USD')
returns uuid language sql volatile security invoker set search_path = ''
as $$ select private.create_business(p_name, p_slug, p_currency) $$;

revoke all on function private.create_business(text, text, text), public.create_business(text, text, text)
  from public, anon;
grant execute on function private.create_business(text, text, text), public.create_business(text, text, text)
  to authenticated;
