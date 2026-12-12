import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database, Json } from "@/types/database";
import { closeTestDays, openTestDays } from "./install-test-days";
import { invoiceDigits } from "@/lib/quotes/invoice";

// Round 24 (Keenan, 2026-12-10): the wrap-up page in the database itself.
// Marking a job Installed issues the next invoice number (VL-1001 is Tina's,
// reserved; the sequence starts at 1002) and it never changes; only Keenan
// reads the invoices table or marks one paid or unpaid, through the two
// functions; the customer's link hands out the wrap-up (the invoice's
// number and dates, how to pay, today's prices) only once the job is
// installed, and Ask Keenan about adding this records only lines they
// didn't get. Events never carry an amount or Keenan's note.
//
// One throwaway setter with a test-prefixed email; the lead is named
// "TEST LEAD (automated)". Everything made here is removed at the end.
// The service role stands in for Keenan where only he may act.
//
// Run it with:
//   NODE_USE_ENV_PROXY=1 npm run test:rls -- tests/rls/invoices.test.ts

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) {
  throw new Error("RLS tests need NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY.");
}

type Client = SupabaseClient<Database>;
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const admin: Client = createClient<Database>(url, serviceKey, noSession);
const anon: Client = createClient<Database>(url, anonKey, noSession);
const stamp = Date.now().toString(36);
const TEST_LEAD = "TEST LEAD (automated)";

const setter = { email: `rls-r24-${stamp}@example.com`, password: `Rls-r24-${stamp}-pass`, id: "", client: admin };
let ownerId = "";
let colourId = "";
let installDays: string[] = [];
let lead = "";
let quote = "";
let token = "";

function calgaryDay(offsetDays: number): string {
  const now = new Date();
  const zone = now.getTime() >= Date.UTC(2026, 10, 1, 8) ? "Etc/GMT+6" : "America/Edmonton";
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const shifted = new Date(`${day}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + offsetDays);
  return shifted.toISOString().slice(0, 10);
}

const RUNS = [
  { name: "Front lower", feet: 64, level: "lower", area: "front_lower" },
  { name: "Front upper", feet: 52, level: "upper", area: "front_upper" },
  { name: "Back lower", feet: 40, level: "lower", area: "back_lower" },
];
const OFFERS = [
  { id: "front", name: "Full front", runs: [0, 1] },
  { id: "wrap", name: "Full wrap", runs: [0, 1, 2] },
];

async function events(type: Database["public"]["Enums"]["event_type"]) {
  const { data } = await admin.from("lead_events").select("payload, actor_id").eq("lead_id", lead).eq("type", type).order("created_at");
  return data ?? [];
}
const invoiceRow = async () => (await admin.from("invoices").select("*").eq("lead_id", lead).maybeSingle()).data;
const wrapupFor = async (client: Client) => client.rpc("quote_link_wrapup", { p_token: token });

beforeAll(async () => {
  const { data: owner } = await admin.from("profiles").select("id").eq("role", "owner").single();
  if (!owner) throw new Error("no owner profile");
  ownerId = owner.id;
  const { data: stock } = await admin.from("track_colours").select("id").eq("active", true).order("sort_order").limit(1).single();
  if (!stock) throw new Error("no active track colour");
  colourId = stock.id;
  installDays = await openTestDays(admin, 2);
  const { data, error } = await admin.auth.admin.createUser({
    email: setter.email,
    password: setter.password,
    email_confirm: true,
    user_metadata: { full_name: "RLS Round24" },
    app_metadata: { role: "sales" },
  });
  if (error || !data.user) throw new Error(`could not create ${setter.email}: ${error?.message}`);
  setter.id = data.user.id;
  const client = createClient<Database>(url, anonKey, noSession);
  const signed = await client.auth.signInWithPassword({ email: setter.email, password: setter.password });
  if (signed.error) throw new Error(signed.error.message);
  setter.client = client;

  const made = await setter.client
    .from("leads")
    .insert({ first_name: TEST_LEAD, address_line: `${stamp} Invoice Test Street NW`, neighbourhood: "TEST (automated)", created_by: setter.id })
    .select("id")
    .single();
  if (made.error || !made.data) throw new Error(`lead: ${made.error?.message}`);
  lead = made.data.id;
  await admin.from("leads").update({ track_colour_id: colourId }).eq("id", lead);
  const q = await admin
    .from("quotes")
    .insert({
      lead_id: lead,
      created_by: ownerId,
      price_per_ft: 24,
      box_price: 500,
      box_count: 1,
      runs: RUNS as unknown as Json,
      offers: OFFERS as unknown as Json,
      total_feet: 156,
      adders: [],
      discounts: [],
      gst_enabled: false,
      gst_rate: 0.05,
      subtotal: 3284,
      total: 3284,
    })
    .select("id")
    .single();
  if (q.error || !q.data) throw new Error(`quote: ${q.error?.message}`);
  quote = q.data.id;
  const issued = await admin.rpc("issue_quote_link", { p_lead_id: lead });
  if (issued.error || !issued.data) throw new Error(`link: ${issued.error?.message}`);
  token = issued.data;
});

afterAll(async () => {
  if (lead) {
    await admin.from("earnings").delete().eq("lead_id", lead);
    await admin.from("invoices").delete().eq("lead_id", lead);
    await admin.from("lead_site_visits").delete().eq("lead_id", lead);
    await admin.from("quote_links").delete().eq("lead_id", lead);
    await admin.from("quotes").delete().eq("lead_id", lead);
    await admin.from("leads").delete().eq("id", lead);
  }
  if (setter.id) {
    await admin.from("leads").delete().eq("created_by", setter.id);
    await admin.auth.admin.deleteUser(setter.id);
  }
  await closeTestDays(admin, installDays);
});

describe("Tina's number is reserved", () => {
  it("VL-1001 belongs to Tina at 64 Pinebrook, and the sequence starts after it", async () => {
    const { data } = await admin.from("invoices").select("number, issued_on, leads(first_name, address_line)").eq("number", "VL-1001").maybeSingle();
    expect(data).not.toBeNull();
    const who = data?.leads as unknown as { first_name: string; address_line: string } | null;
    expect(who?.first_name.startsWith("Tina")).toBe(true);
    expect(who?.address_line.startsWith("64 Pinebrook")).toBe(true);
  });
});

describe("before the install", () => {
  it("the link has no wrap-up and no add-on ask, and nobody but Keenan reads invoices", async () => {
    expect((await wrapupFor(anon)).data).toEqual({ state: "none" });
    const ask = await anon.rpc("quote_link_ask_add_on", { p_token: token, p_runs: [2] });
    expect(ask.data).toEqual({ ok: false, state: "not_installed" });
    const setterRead = await setter.client.from("invoices").select("id");
    expect(setterRead.error ?? setterRead.data).toEqual([]);
    const anonRead = await anon.from("invoices").select("id");
    expect(anonRead.error !== null || anonRead.data?.length === 0).toBe(true);
    expect((await setter.client.rpc("invoice_mark_paid", { p_lead: lead, p_on: calgaryDay(0), p_method: "cash" })).error?.code).toBe("42501");
    expect((await anon.rpc("invoice_mark_paid", { p_lead: lead, p_on: calgaryDay(0), p_method: "cash" })).error).not.toBeNull();
    // Keenan can't mark paid what isn't invoiced.
    expect((await admin.rpc("invoice_mark_paid", { p_lead: lead, p_on: calgaryDay(0), p_method: "cash" })).data).toEqual({ ok: false, state: "not_invoiced" });
  });
});

describe("marking the job Installed", () => {
  it("issues the next VL number once, dated the install day, with an invoice_issued event and the wrap-up live on the link", async () => {
    const accepted = await admin.rpc("quote_accept_offer", { p_quote: quote, p_offer: "front", p_install_on: installDays[0] });
    expect(accepted.error).toBeNull();
    const installed = await admin.rpc("lead_mark_installed", { p_lead: lead, p_on: calgaryDay(-1) });
    expect(installed.error).toBeNull();
    const inv = await invoiceRow();
    expect(inv).not.toBeNull();
    expect(inv?.number).toMatch(/^VL-1\d{3,}$/);
    expect(inv?.number).not.toBe("VL-1001");
    expect(Number(inv?.number.slice(3))).toBeGreaterThanOrEqual(1002);
    expect(inv?.issued_on).toBe(calgaryDay(-1));
    expect(inv?.quote_id).toBe(quote);
    expect(inv?.paid_on).toBeNull();
    const issued = await events("invoice_issued");
    expect(issued.length).toBe(1);
    expect(issued[0].payload).toEqual({ number: inv?.number, day: calgaryDay(-1) });

    // Not installed yet, then Installed again: the same number, the new day.
    expect((await admin.rpc("lead_undo_installed", { p_lead: lead })).error).toBeNull();
    expect((await admin.rpc("lead_mark_installed", { p_lead: lead, p_on: calgaryDay(0) })).error).toBeNull();
    const again = await invoiceRow();
    expect(again?.number).toBe(inv?.number);
    expect(again?.issued_on).toBe(calgaryDay(0));
    expect((await admin.from("invoices").select("id", { count: "exact", head: true }).eq("lead_id", lead)).count).toBe(1);

    const live = await wrapupFor(anon);
    expect(live.error).toBeNull();
    const data = live.data as Record<string, unknown>;
    expect(data.state).toBe("live");
    expect(data.installed_on).toBe(calgaryDay(0));
    expect(data.invoice).toEqual({ number: inv?.number, issued_on: calgaryDay(0), paid_on: null });
    const payment = data.payment as Record<string, unknown>;
    expect(typeof payment.etransfer_email).toBe("string");
    expect(typeof payment.terms).toBe("string");
    expect(data.gst_number).toBeNull();
    const prices = data.prices as Record<string, unknown>;
    expect(typeof prices.price_per_ft).toBe("number");
    // Nothing of Keenan's: no note, no actor, no amounts.
    expect(JSON.stringify(data)).not.toMatch(/paid_note|paid_by|amount|total/);
  });

  it("the setter still can't read the invoice", async () => {
    const { data, error } = await setter.client.from("invoices").select("id").eq("lead_id", lead);
    expect(error ?? data).toEqual([]);
  });
});

describe("Ask Keenan about adding this", () => {
  it("records only the measured lines they didn't get, and never touches the quote", async () => {
    const covered = await anon.rpc("quote_link_ask_add_on", { p_token: token, p_runs: [0, 1] });
    expect(covered.data).toEqual({ ok: false, state: "nothing" });
    const asked = await anon.rpc("quote_link_ask_add_on", { p_token: token, p_runs: [1, 2, 2, 7] });
    const result = asked.data as Record<string, unknown>;
    expect(result.ok).toBe(true);
    expect(result.positions).toEqual([2]);
    expect(result.lead_id).toBe(lead);
    const rows = await events("add_on_asked");
    expect(rows.length).toBe(1);
    expect(rows[0].actor_id).toBeNull();
    expect(rows[0].payload).toEqual({ positions: [2], names: ["Back lower"], feet: 40 });
    const { data: q } = await admin.from("quotes").select("status, accepted_offer, offers").eq("id", quote).single();
    expect(q?.status).toBe("accepted");
    expect(q?.accepted_offer).toBe("front");
    expect((q?.offers as unknown[]).length).toBe(2);
    // The invoice stays as it was.
    expect((await invoiceRow())?.paid_on).toBeNull();
  });
});

describe("Mark paid and Undo", () => {
  it("only Keenan marks it paid; the day, the way and his note are saved, the event carries no note", async () => {
    expect((await setter.client.rpc("invoice_mark_paid", { p_lead: lead, p_on: calgaryDay(0), p_method: "cash" })).error?.code).toBe("42501");
    expect((await admin.rpc("invoice_mark_paid", { p_lead: lead, p_on: calgaryDay(1), p_method: "cash" })).data).toEqual({ ok: false, state: "bad_date" });
    expect((await admin.rpc("invoice_mark_paid", { p_lead: lead, p_on: calgaryDay(0), p_method: "bitcoin" })).data).toEqual({ ok: false, state: "bad_method" });
    const paid = await admin.rpc("invoice_mark_paid", { p_lead: lead, p_on: calgaryDay(0), p_method: "etransfer", p_note: `Private note ${stamp}` });
    const inv = await invoiceRow();
    expect(paid.data).toEqual({ ok: true, number: inv?.number, day: calgaryDay(0) });
    expect(inv).toMatchObject({ paid_on: calgaryDay(0), paid_method: "etransfer", paid_note: `Private note ${stamp}` });
    expect(inv?.paid_at).not.toBeNull();
    expect((await admin.rpc("invoice_mark_paid", { p_lead: lead, p_on: calgaryDay(0), p_method: "cash" })).data).toEqual({ ok: false, state: "already_paid" });
    const rows = await events("invoice_paid");
    expect(rows.length).toBe(1);
    expect(rows[0].payload).toEqual({ number: inv?.number, day: calgaryDay(0), method: "etransfer" });
    expect(JSON.stringify(rows[0].payload)).not.toContain(stamp);
    // The link says paid, and nothing else about it.
    const live = (await wrapupFor(anon)).data as Record<string, unknown>;
    expect((live.invoice as Record<string, unknown>).paid_on).toBe(calgaryDay(0));
    expect(JSON.stringify(live)).not.toContain(stamp);
    expect(JSON.stringify(live)).not.toContain("etransfer\"");
  });

  it("Undo clears the payment; the number stays", async () => {
    expect((await setter.client.rpc("invoice_undo_paid", { p_lead: lead })).error?.code).toBe("42501");
    const before = await invoiceRow();
    const undone = await admin.rpc("invoice_undo_paid", { p_lead: lead });
    expect(undone.data).toEqual({ ok: true, number: before?.number });
    const after = await invoiceRow();
    expect(after).toMatchObject({ number: before?.number, paid_on: null, paid_method: null, paid_note: null, paid_at: null, paid_by: null });
    expect((await admin.rpc("invoice_undo_paid", { p_lead: lead })).data).toEqual({ ok: false, state: "not_paid" });
    expect((await events("invoice_paid_undone")).length).toBe(1);
    expect(((await wrapupFor(anon)).data as Record<string, unknown>).invoice).toMatchObject({ paid_on: null });
  });

});

describe("Keenan changes the invoice number (2026-12-11)", () => {
  it("only Keenan; the format and uniqueness hold; the link shows the new number; the timeline has old and new", async () => {
    const before = await invoiceRow();
    const fresh = String(900000 + Math.floor(Math.random() * 99999));
    expect((await setter.client.rpc("invoice_set_number", { p_lead: lead, p_number: fresh })).error?.code).toBe("42501");
    expect((await admin.rpc("invoice_set_number", { p_lead: lead, p_number: "12" })).data).toEqual({ ok: false, state: "bad_number" });
    expect((await admin.rpc("invoice_set_number", { p_lead: lead, p_number: "INV-1002" })).data).toEqual({ ok: false, state: "bad_number" });
    // VL-1001 is Tina's.
    expect((await admin.rpc("invoice_set_number", { p_lead: lead, p_number: "VL-1001" })).data).toEqual({ ok: false, state: "taken" });
    expect((await admin.rpc("invoice_set_number", { p_lead: lead, p_number: before?.number ?? "" })).data).toEqual({ ok: true, number: before?.number, unchanged: true });
    const changed = await admin.rpc("invoice_set_number", { p_lead: lead, p_number: fresh });
    expect(changed.data).toEqual({ ok: true, number: `VL-${fresh}`, from: before?.number });
    const after = await invoiceRow();
    expect(after).toMatchObject({ number: `VL-${fresh}`, issued_on: before?.issued_on, paid_on: null });
    const rows = await events("invoice_number_changed");
    expect(rows.length).toBe(1);
    expect(rows[0].payload).toEqual({ from: before?.number, number: `VL-${fresh}` });
    const live = (await wrapupFor(anon)).data as Record<string, unknown>;
    expect((live.invoice as Record<string, unknown>).number).toBe(`VL-${fresh}`);
    // The digits alone are accepted and prefixed.
    const back = invoiceDigits(before?.number ?? "");
    expect((await admin.rpc("invoice_set_number", { p_lead: lead, p_number: back })).data).toEqual({ ok: true, number: before?.number, from: `VL-${fresh}` });
    expect((await admin.rpc("invoice_set_number", { p_lead: "00000000-0000-0000-0000-000000000000", p_number: fresh })).data).toEqual({ ok: false, state: "not_invoiced" });
  });

  it("a revoked link hands out no wrap-up", async () => {
    expect((await admin.rpc("revoke_quote_link", { p_lead_id: lead })).data).toBe(true);
    expect((await wrapupFor(anon)).data).toEqual({ state: "none" });
    expect((await anon.rpc("quote_link_ask_add_on", { p_token: token, p_runs: [2] })).data).toEqual({ ok: false, state: "expired" });
  });
});
