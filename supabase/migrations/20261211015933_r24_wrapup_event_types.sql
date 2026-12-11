-- Round 24 (Keenan, 2026-12-10): the wrap-up page's timeline entries. A
-- new enum value can't be used in the migration that adds it, so these
-- come first, on their own.
--   invoice_issued: the job was marked Installed and its invoice number
--     was given out (payload: number).
--   invoice_paid / invoice_paid_undone: Keenan marked the invoice paid, or
--     undid it (payload: number, method, day; never an amount or his note).
--   add_on_asked: the customer tapped Ask Keenan about adding this on their
--     wrap-up page (payload: the lines' positions and names, the feet).
alter type public.event_type add value if not exists 'invoice_issued';
alter type public.event_type add value if not exists 'invoice_paid';
alter type public.event_type add value if not exists 'invoice_paid_undone';
alter type public.event_type add value if not exists 'add_on_asked';
