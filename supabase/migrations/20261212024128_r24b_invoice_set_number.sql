-- Round 24 follow-up (Keenan, 2026-12-11): Keenan can change an invoice's
-- number from the lead's Outcome card ("make it where I can modify the
-- invoice number"). One function, owner only:
--   invoice_set_number(lead, number): the number keeps the table's VL-
--     format (VL- and 4 to 6 digits; the digits alone are accepted and
--     prefixed), must not be another invoice's, and is changed under the
--     same lock invoice_issue takes, so the next automatic number still
--     follows the highest one in the table. The customer's wrap-up page and
--     their invoice PDF read the row, so they show the new number at once.
--     The timeline gets invoice_number_changed with the old and new numbers,
--     never an amount. A paid invoice's number can be changed too: a wrong
--     number is wrong whether or not it has been paid.

create or replace function public.invoice_set_number(p_lead uuid, p_number text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  inv public.invoices;
  v_number text;
  v_taken uuid;
begin
  if not public.acts_as_owner() then
    raise exception 'Only Keenan changes an invoice number' using errcode = '42501', hint = 'not_allowed';
  end if;
  select * into inv from public.invoices i where i.lead_id = p_lead for update;
  if inv.id is null then
    return jsonb_build_object('ok', false, 'state', 'not_invoiced');
  end if;
  v_number := upper(btrim(coalesce(p_number, '')));
  if v_number ~ '^[0-9]{4,6}$' then
    v_number := 'VL-' || v_number;
  end if;
  if v_number !~ '^VL-[0-9]{4,6}$' then
    return jsonb_build_object('ok', false, 'state', 'bad_number');
  end if;
  if v_number = inv.number then
    return jsonb_build_object('ok', true, 'number', inv.number, 'unchanged', true);
  end if;
  perform pg_advisory_xact_lock(hashtext('invoice_number'));
  select i.id into v_taken from public.invoices i where i.number = v_number and i.id <> inv.id;
  if v_taken is not null then
    return jsonb_build_object('ok', false, 'state', 'taken');
  end if;
  update public.invoices set number = v_number where id = inv.id;
  insert into public.lead_events (lead_id, actor_id, type, payload)
  values (p_lead, auth.uid(), 'invoice_number_changed', jsonb_build_object('from', inv.number, 'number', v_number));
  return jsonb_build_object('ok', true, 'number', v_number, 'from', inv.number);
end;
$$;

revoke all on function public.invoice_set_number(uuid, text) from public, anon;
grant execute on function public.invoice_set_number(uuid, text) to authenticated, service_role;
