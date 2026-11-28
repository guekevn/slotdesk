-- Make table privileges identical on every Supabase project.
--
-- Projects (and the local stack) that expose new tables automatically give anon
-- and authenticated ALL privileges on them. Our earlier migrations only added
-- narrow grants on top, so there the column limits (for example "users may only
-- change full_name") did not apply and RLS was the only guard. Projects that do
-- not auto-expose got exactly the narrow grants. CI caught the difference.
--
-- Start from nothing, then grant exactly what the app needs. Everything else
-- goes through RPC functions. Revoking table privileges also revokes the
-- column privileges, so the column grants are restated here in full.
revoke all on
  public.profiles,
  public.businesses,
  public.memberships,
  public.invitations,
  public.services,
  public.staff_services,
  public.working_hours,
  public.bookings
from anon, authenticated;

-- anon: no direct table access (public pages use RPC functions).

grant select on
  public.profiles,
  public.businesses,
  public.memberships,
  public.invitations,
  public.services,
  public.staff_services,
  public.working_hours,
  public.bookings
to authenticated;

grant update (full_name) on public.profiles to authenticated;
grant update (name, timezone, currency, deposit_percent) on public.businesses to authenticated;
grant delete on public.memberships to authenticated;
grant insert, delete on public.invitations to authenticated;
grant insert on public.services to authenticated;
grant update (name, duration_minutes, price_cents, active) on public.services to authenticated;
grant insert, delete on public.staff_services to authenticated;
grant insert, delete on public.working_hours to authenticated;
-- bookings: read only; every change goes through RPC functions.
