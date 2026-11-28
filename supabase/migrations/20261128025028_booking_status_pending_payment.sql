-- Separate migration: a new enum value cannot be used in the same transaction that adds it.
alter type public.booking_status add value if not exists 'pending_payment' before 'confirmed';
