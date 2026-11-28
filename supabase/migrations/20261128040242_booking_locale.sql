-- The language the customer booked in, so emails sent later (for example after
-- a Stripe webhook, where there is no browser) use the same language.
alter table public.bookings
  add column locale text not null default 'en' check (locale in ('en', 'id'));
