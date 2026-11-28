-- The server (service role) reads and writes these tables for payments, refunds,
-- confirmation emails, the booking locale and the demo reset.
--
-- Projects whose Data API does not expose new tables automatically give the
-- service role no table privileges at all, so those calls failed with 42501.
-- The local stack exposes new tables by default, which hid the gap in CI.
-- Grant explicitly so both setups behave the same. The service role bypasses
-- RLS by design and its key never leaves the server.
grant select, insert, update, delete on
  public.profiles,
  public.businesses,
  public.memberships,
  public.invitations,
  public.services,
  public.staff_services,
  public.working_hours,
  public.bookings
to service_role;
