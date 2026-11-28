-- Bot protection: bookings can only be created by our server, which checks a
-- Cloudflare Turnstile token first. Before this, anyone holding the public key
-- could call create_booking() in a loop and hold every slot.
revoke execute on function public.create_booking(text, uuid, uuid, timestamptz, text, text, text) from anon, authenticated;
revoke execute on function private.create_booking(text, uuid, uuid, timestamptz, text, text, text) from anon, authenticated;

grant usage on schema private to service_role;
grant execute on function public.create_booking(text, uuid, uuid, timestamptz, text, text, text) to service_role;
grant execute on function private.create_booking(text, uuid, uuid, timestamptz, text, text, text) to service_role;
