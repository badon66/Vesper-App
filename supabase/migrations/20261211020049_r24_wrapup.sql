-- Round 24 (Keenan, 2026-12-10): the wrap-up page. Once a lead is marked
-- Installed, the link the customer already has becomes their wrap-up page:
-- the bill, how to pay, their warranty start and what they could add later.
--
-- 1. Settings, Payments: the e-Transfer email, the cheque name, which ways
--    to pay are on, and the payment terms line.
-- 2. invoices: one per installed lead, numbered VL-1001, VL-1002 and so on
--    the first time the wrap-up exists, never changed. Owner only; the
--    customer's page reads it through the token function below. Tina at
--    64 Pinebrook already has a bill numbered VL-1001, so her row is made
--    here, reserved (no issue date) until her job is marked Installed, and
--    the sequence starts at 1002.
-- 3. lead_mark_installed issues the invoice (same signature; its checks are
--    as they were) and logs invoice_issued.
-- 4. invoice_mark_paid / invoice_undo_paid: Keenan's, from the Outcome card.
-- 5. quote_link_wrapup(token): the customer-safe facts for the wrap-up page,
--    only while the lead is installed: the invoice number and dates, how to
--    pay, the GST number when GST is on, and today's prices for Add more.
-- 6. quote_link_ask_add_on(token, positions): records what they ticked on
--    the lead's timeline (names and feet, never a price) and hands the
--    server Keenan's sealed push addresses. It changes nothing else.

-- ---------------------------------------------------------------- 1. settings

alter table public.settings
  add column if not exists payment_etransfer_email text not null default 'info@vesperlighting.ca',
  add column if not exists payment_cheque_payable_to text not null default 'Vesper Lighting, Inc.',
  add column if not exists payment_etransfer_on boolean not null default true,
  add column if not exists payment_cheque_on boolean not null default true,
  add column if not exists payment_cash_on boolean not null default true,
  add column if not exists payment_terms text not null default 'Due on receipt';

comment on column public.settings.payment_etransfer_email is 'Round 24: where an Interac e-Transfer goes, on the wrap-up page and the invoice.';
comment on column public.settings.payment_cheque_payable_to is 'Round 24: who a cheque is payable to.';
comment on column public.settings.payment_terms is 'Round 24: the payment terms line under the amount due ("Due on receipt").';

-- ---------------------------------------------------------------- 2. invoices

create sequence if not exists public.invoice_number_seq start with 1002 minvalue 1001;

revoke all on sequence public.invoice_number_seq from anon;
revoke all on sequence public.invoice_number_seq from authenticated;

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null unique references public.leads (id),
  quote_id uuid references public.quotes (id),
  number text not null unique check (number ~ '^VL-[0-9]{4,}$'),
  -- The install date; null while the number is reserved and the job isn't
  -- installed yet.
  issued_on date,
  paid_on date,
  paid_method text check (paid_method in ('etransfer', 'cheque', 'cash')),
  paid_note text check (char_length(paid_note) <= 500),
  paid_at timestamptz,
  paid_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((paid_on is null) = (paid_method is null))
);

comment on table public.invoices is 'Round 24: one invoice per installed lead, numbered VL-1001 on. Owner only; the customer reads theirs through quote_link_wrapup.';

create trigger invoices_set_updated_at
  before update on public.invoices
  for each row execute function public.set_updated_at();

alter table public.invoices enable row level security;

create policy "owner reads invoices" on public.invoices
  for select to authenticated
  using ((select public.is_owner()));

revoke all on public.invoices from anon;
revoke all on public.invoices from authenticated;
grant select on public.invoices to authenticated;

-- Tina's reserved VL-1001 (by her name and address, never a generated id).
insert into public.invoices (lead_id, quote_id, number)
select l.id,
       (select q.id from public.quotes q where q.lead_id = l.id and q.status = 'accepted' order by q.accepted_at desc nulls last limit 1),
       'VL-1001'
  from public.leads l
 where l.deleted_at is null
   and l.first_name ilike 'Tina%'
   and l.address_line ilike '64 Pinebrook%'
 order by l.created_at
 limit 1
on conflict do nothing;

-- The invoice for a lead, made or issued now: its number the first time,
-- the install date as the issue date (a reserved row gets its date here; an
-- unpaid one marked Installed again takes the new date), and the accepted
-- quote it bills. Not served by the API: lead_mark_installed calls it under
-- the lead's lock.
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
    insert into public.invoices (lead_id, quote_id, number, issued_on)
    values (l.id, v_quote, 'VL-' || nextval('public.invoice_number_seq')::text, v_on)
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

-- ---------------------------------------------------------------- 3. Installed issues the invoice

create or replace function public.lead_mark_installed(p_lead uuid, p_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.leads;
  inv public.invoices;
begin
  if not public.acts_as_owner() then
    raise exception 'Only Keenan marks a job installed' using errcode = '42501', hint = 'not_allowed';
  end if;

  select * into l from public.leads where id = p_lead for update;
  if not found
     or l.status <> 'sold'
     or not exists (select 1 from public.quotes x where x.lead_id = l.id and x.status = 'accepted') then
    raise exception 'Only a sold lead with an accepted quote can be marked installed'
      using errcode = 'P0001', hint = 'not_sold';
  end if;
  if p_on is null or p_on > (now() at time zone 'America/Edmonton')::date then
    raise exception 'Pick the install day, today or earlier' using errcode = 'P0001', hint = 'bad_date';
  end if;

  -- The status change logs itself on the timeline, and the commission
  -- safety net makes the setter's commission payable.
  update public.leads
     set status = 'installed',
         installed_at = (p_on + time '12:00') at time zone 'America/Edmonton'
   where id = l.id;

  -- Round 24: the invoice, numbered the first time; the timeline says
  -- invoiced, with the number and never an amount.
  inv := private.invoice_issue(l.id);
  if inv.id is not null then
    insert into public.lead_events (lead_id, actor_id, type, payload)
    values (l.id, auth.uid(), 'invoice_issued', jsonb_build_object('number', inv.number, 'day', inv.issued_on));
  end if;
end;
$$;

-- ---------------------------------------------------------------- 4. Mark paid, and undo

create or replace function public.invoice_mark_paid(p_lead uuid, p_on date, p_method text, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  inv public.invoices;
  v_note text;
begin
  if not public.acts_as_owner() then
    raise exception 'Only Keenan marks an invoice paid' using errcode = '42501', hint = 'not_allowed';
  end if;
  select * into inv from public.invoices i where i.lead_id = p_lead for update;
  if inv.id is null or inv.issued_on is null then
    return jsonb_build_object('ok', false, 'state', 'not_invoiced');
  end if;
  if inv.paid_on is not null then
    return jsonb_build_object('ok', false, 'state', 'already_paid');
  end if;
  if p_on is null or p_on > (now() at time zone 'America/Edmonton')::date then
    return jsonb_build_object('ok', false, 'state', 'bad_date');
  end if;
  if p_method is null or p_method not in ('etransfer', 'cheque', 'cash') then
    return jsonb_build_object('ok', false, 'state', 'bad_method');
  end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if char_length(coalesce(v_note, '')) > 500 then
    return jsonb_build_object('ok', false, 'state', 'bad_note');
  end if;
  update public.invoices
     set paid_on = p_on, paid_method = p_method, paid_note = v_note, paid_at = now(), paid_by = auth.uid()
   where id = inv.id;
  -- The number, the day and how: never the amount, never the note.
  insert into public.lead_events (lead_id, actor_id, type, payload)
  values (p_lead, auth.uid(), 'invoice_paid', jsonb_build_object('number', inv.number, 'day', p_on, 'method', p_method));
  return jsonb_build_object('ok', true, 'number', inv.number, 'day', p_on);
end;
$$;

create or replace function public.invoice_undo_paid(p_lead uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  inv public.invoices;
begin
  if not public.acts_as_owner() then
    raise exception 'Only Keenan marks an invoice paid' using errcode = '42501', hint = 'not_allowed';
  end if;
  select * into inv from public.invoices i where i.lead_id = p_lead for update;
  if inv.id is null then
    return jsonb_build_object('ok', false, 'state', 'not_invoiced');
  end if;
  if inv.paid_on is null then
    return jsonb_build_object('ok', false, 'state', 'not_paid');
  end if;
  update public.invoices
     set paid_on = null, paid_method = null, paid_note = null, paid_at = null, paid_by = null
   where id = inv.id;
  insert into public.lead_events (lead_id, actor_id, type, payload)
  values (p_lead, auth.uid(), 'invoice_paid_undone', jsonb_build_object('number', inv.number));
  return jsonb_build_object('ok', true, 'number', inv.number);
end;
$$;

revoke all on function public.invoice_mark_paid(uuid, date, text, text) from public, anon;
revoke all on function public.invoice_undo_paid(uuid) from public, anon;
grant execute on function public.invoice_mark_paid(uuid, date, text, text) to authenticated, service_role;
grant execute on function public.invoice_undo_paid(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- 5. The customer's wrap-up facts

create or replace function public.quote_link_wrapup(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  link public.quote_links;
  q public.quotes;
  v_lead public.leads;
  s public.settings;
  inv public.invoices;
begin
  link := public.quote_link_live(p_token);
  if link.id is null then
    return jsonb_build_object('state', 'none');
  end if;
  select * into v_lead from public.leads l where l.id = link.lead_id;
  if v_lead.status <> 'installed' or v_lead.installed_at is null then
    return jsonb_build_object('state', 'none');
  end if;
  select * into inv from public.invoices i where i.lead_id = v_lead.id;
  if inv.id is null or inv.issued_on is null then
    return jsonb_build_object('state', 'none');
  end if;
  q := public.quote_link_current_quote(link.lead_id);
  select * into s from public.settings st where st.id = 1;
  return jsonb_build_object(
    'state', 'live',
    'installed_on', (v_lead.installed_at at time zone 'America/Edmonton')::date,
    'invoice', jsonb_build_object(
      'number', inv.number,
      'issued_on', inv.issued_on,
      'paid_on', inv.paid_on
    ),
    'payment', jsonb_build_object(
      'etransfer_email', s.payment_etransfer_email,
      'cheque_payable_to', s.payment_cheque_payable_to,
      'etransfer_on', s.payment_etransfer_on,
      'cheque_on', s.payment_cheque_on,
      'cash_on', s.payment_cash_on,
      'terms', s.payment_terms
    ),
    'gst_number', case when coalesce(q.gst_enabled, false) then coalesce(q.gst_number, s.gst_number) else null end,
    -- Today's prices from Settings, for Add more.
    'prices', jsonb_build_object(
      'price_per_ft', s.price_per_ft,
      'double_track_per_ft', s.double_track_per_ft,
      'j_track_per_ft', s.j_track_per_ft,
      'upper_access_fee', s.upper_access_fee,
      'upper_gable_access_fee', s.upper_gable_access_fee
    )
  );
end;
$$;

grant execute on function public.quote_link_wrapup(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- 6. Ask Keenan about adding this

create or replace function public.quote_link_ask_add_on(p_token text, p_runs integer[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  link public.quote_links;
  q public.quotes;
  v_lead public.leads;
  v_count integer;
  v_accepted jsonb;
  v_covered integer[];
  v_positions integer[];
  v_names jsonb;
  v_feet integer;
  v_targets jsonb := '[]'::jsonb;
  v_recent boolean;
begin
  link := public.quote_link_live(p_token);
  if link.id is null then
    return jsonb_build_object('ok', false, 'state', 'expired');
  end if;
  select * into v_lead from public.leads l where l.id = link.lead_id;
  if v_lead.status <> 'installed' then
    return jsonb_build_object('ok', false, 'state', 'not_installed');
  end if;
  q := public.quote_link_current_quote(link.lead_id);
  if q.id is null or q.status <> 'accepted' then
    return jsonb_build_object('ok', false, 'state', 'expired');
  end if;
  v_count := coalesce(jsonb_array_length(q.runs), 0);
  -- The accepted option's lines: its own list, or every line when it has
  -- none (an option covering the whole house).
  select o.value into v_accepted
    from jsonb_array_elements(coalesce(q.offers, '[]'::jsonb)) as o (value)
   where o.value ->> 'id' = q.accepted_offer
   limit 1;
  if v_accepted is null or jsonb_typeof(v_accepted -> 'runs') <> 'array' then
    v_covered := array(select generate_series(0, v_count - 1));
  else
    select coalesce(array_agg(r.value::integer), array[]::integer[]) into v_covered
      from jsonb_array_elements_text(v_accepted -> 'runs') as r (value)
     where r.value ~ '^[0-9]+$';
  end if;
  -- Only lines Keenan measured that they didn't get, each once, in order.
  select coalesce(array_agg(p order by p), array[]::integer[]) into v_positions
    from (select distinct unnest(coalesce(p_runs, array[]::integer[])) as p) d
   where p >= 0 and p < v_count and not (p = any (v_covered));
  if coalesce(array_length(v_positions, 1), 0) = 0 then
    return jsonb_build_object('ok', false, 'state', 'nothing');
  end if;
  select coalesce(jsonb_agg(left(coalesce(r.value ->> 'name', ''), 60) order by r.ordinality), '[]'::jsonb),
         coalesce(sum(coalesce((r.value ->> 'feet')::numeric, 0))::integer, 0)
    into v_names, v_feet
    from jsonb_array_elements(q.runs) with ordinality as r (value, ordinality)
   where (r.ordinality - 1)::integer = any (v_positions);

  -- Their ask on the timeline: the lines and their feet, never a price.
  insert into public.lead_events (lead_id, actor_id, type, payload)
  values (link.lead_id, null, 'add_on_asked', jsonb_build_object('positions', to_jsonb(v_positions), 'names', v_names, 'feet', v_feet));

  -- One alert for Keenan at a time: a second ask within ten minutes is
  -- recorded but sends nothing more.
  select exists (
    select 1 from public.lead_events e
     where e.lead_id = link.lead_id and e.type = 'add_on_asked'
       and e.created_at > now() - interval '10 minutes'
       and e.created_at < now() - interval '1 second'
  ) into v_recent;
  if not v_recent then
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'sealed', p.sealed)), '[]'::jsonb)
      into v_targets
      from public.push_subscriptions p
     where p.profile_id = link.created_by
       and p.removed_at is null;
  end if;

  return jsonb_build_object(
    'ok', true,
    'positions', to_jsonb(v_positions),
    'name', btrim(v_lead.first_name || ' ' || coalesce(v_lead.last_name, '')),
    'lead_id', link.lead_id,
    'targets', v_targets
  );
end;
$$;

grant execute on function public.quote_link_ask_add_on(text, integer[]) to anon, authenticated, service_role;
