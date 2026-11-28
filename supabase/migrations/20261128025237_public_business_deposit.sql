-- Show the deposit percentage on the public booking page (same function, one more field).
create or replace function private.get_public_business(p_slug text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'name', b.name,
    'slug', b.slug,
    'timezone', b.timezone,
    'currency', b.currency,
    'deposit_percent', b.deposit_percent,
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
