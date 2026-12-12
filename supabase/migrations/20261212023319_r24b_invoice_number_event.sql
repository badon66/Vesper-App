-- Round 24 follow-up (Keenan, 2026-12-11): Keenan can change an invoice's
-- number. The timeline records it; a new enum value can't be used in the
-- migration that adds it, so it comes first, on its own.
--   invoice_number_changed: payload {from, number}, the old and new numbers.
alter type public.event_type add value if not exists 'invoice_number_changed';
