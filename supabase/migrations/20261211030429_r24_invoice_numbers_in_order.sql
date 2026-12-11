-- Round 24 (Keenan, 2026-12-10): invoice numbers stay in order.
-- The first version took each number from a sequence, so every job the
-- tests install on production (and remove after) left a gap in Keenan's
-- numbering. The number is now the highest one on the table plus one,
-- taken under one lock so two installs at the same instant can't share
-- it. VL-1001 (Tina's reserved row) is on the table, so the next is
-- VL-1002. The sequence stays, unused. Same signature, same callers.
create or replace function private.invoice_issue(p_lead uuid)
returns public.invoices
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l public.leads;
  inv public.invoices;
  v_quote uuid;
  v_on date;
  v_next integer;
begin
  select * into l from public.leads where id = p_lead;
  if l.id is null or l.installed_at is null then
    return null;
  end if;
  select q.id into v_quote from public.quotes q
   where q.lead_id = l.id and q.status = 'accepted'
   order by q.accepted_at desc nulls last limit 1;
  v_on := (l.installed_at at time zone 'America/Edmonton')::date;
  select * into inv from public.invoices i where i.lead_id = l.id for update;
  if inv.id is null then
    -- One at a time across every lead, so the number is the next in order.
    perform pg_advisory_xact_lock(hashtext('invoice_number'));
    select coalesce(max(substring(i.number from 4)::integer), 1000) + 1 into v_next
      from public.invoices i
     where i.number ~ '^VL-[0-9]+$';
    insert into public.invoices (lead_id, quote_id, number, issued_on)
    values (l.id, v_quote, 'VL-' || v_next::text, v_on)
    returning * into inv;
    return inv;
  end if;
  if inv.paid_on is null then
    update public.invoices
       set issued_on = v_on,
           quote_id = coalesce(v_quote, quote_id)
     where id = inv.id
    returning * into inv;
  end if;
  return inv;
end;
$$;
