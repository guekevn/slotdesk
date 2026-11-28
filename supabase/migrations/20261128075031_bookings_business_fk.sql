-- bookings.business_id was only tied to businesses indirectly (through the
-- composite key to services; the one to memberships was dropped in stage 5).
-- Without a direct foreign key the Data API cannot embed the business in a
-- booking query ("businesses ( name, currency )"), which payments and the
-- confirmation email rely on (PGRST200).
-- No cascade: deleting a business must not silently erase paid bookings.
alter table public.bookings
  add constraint bookings_business_id_fkey
  foreign key (business_id) references public.businesses (id);
-- Already indexed: bookings_business_starts_idx (business_id, starts_at) leads with it.
