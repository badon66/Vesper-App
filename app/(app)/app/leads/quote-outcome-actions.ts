"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { NotOwnerError, ReadOnlyError, requireOwnerForAction } from "@/lib/auth/profile";
import {
  cleanOutcomeNote,
  isOutcomeReason,
  OUTCOME_MESSAGES,
  outcomeFailure,
  parseAcceptResult,
  type AcceptResult,
} from "@/lib/quotes/outcome";
import { FULL_WRAP_ID } from "@/lib/quotes/offers";
import { OUTCOME_FALLBACK as OUTCOME_FALLBACK_MESSAGE } from "@/lib/quotes/outcome";
import { INVOICE_NUMBER_MESSAGES, invoiceNumberFromDigits } from "@/lib/quotes/invoice";
import { acceptedDiscounts, acceptedTotals } from "@/lib/quotes/outcome-card";
import type { Json } from "@/types/database";
import { createClient } from "@/lib/supabase/server";
import { VIEW_AS_READ_ONLY } from "@/lib/view-as";

// Keenan's taps on a quote's outcome card (round 8, 2026-11-09): Accepted,
// Declined, Cancelled, Undo acceptance and Installed. Owner only, and
// refused under View as. Each one is a single database function that checks
// everything again, moves the quote and the lead together, keeps the
// setter's commission in step and writes the timeline; nothing here sends a
// number the database trusts.

export type OutcomeResult = { ok: true } | { ok: false; code: string; message: string };
export type AcceptOutcome = ({ ok: true } & AcceptResult) | { ok: false; code: string; message: string };

async function owner(): Promise<{ ok: false; code: string; message: string } | null> {
  try {
    await requireOwnerForAction();
    return null;
  } catch (e) {
    if (e instanceof ReadOnlyError) return { ok: false, code: "read_only", message: VIEW_AS_READ_ONLY };
    if (e instanceof NotOwnerError) return { ok: false, code: "not_allowed", message: OUTCOME_MESSAGES.not_allowed };
    throw e;
  }
}

const id = z.uuid();
const day = z.iso.date();
const notFound = { ok: false as const, code: "no_quote", message: OUTCOME_MESSAGES.no_quote };

// Everything that shows a lead's status, a sale or a commission.
function refresh(leadId: string) {
  revalidatePath(`/app/leads/${leadId}`);
  revalidatePath("/app/leads");
  revalidatePath("/app");
  revalidatePath("/app/meetings");
  revalidatePath("/app/admin/pay");
  revalidatePath("/app/pay");
  revalidatePath("/app/admin/installs");
}

const acceptSchema = z.object({
  quoteId: id,
  leadId: id,
  // The option they said yes to (an offer id on the quote, round 9).
  offerId: z.string().trim().min(1).max(40),
  // 0-based positions into the quote's runs; null is the full quote.
  runs: z.array(z.number().int().min(0).max(999)).min(1).max(200).nullable(),
  installOn: day.nullable(),
});

// Accepted: the customer said yes. The lead moves to Sold, the quote's
// numbers lock, and the setter's commission is made, coming once installed.
export async function acceptQuote(input: z.input<typeof acceptSchema>): Promise<AcceptOutcome> {
  const refused = await owner();
  if (refused) return refused;
  const parsed = acceptSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    if (field === "runs") return { ok: false, code: "bad_runs", message: OUTCOME_MESSAGES.bad_runs };
    if (field === "installOn") return { ok: false, code: "bad_install_on", message: "Pick the planned install day, or leave it empty." };
    return notFound;
  }
  const { quoteId, leadId, offerId, runs, installOn } = parsed.data;
  const supabase = await createClient();
  // Black Friday as a percent (2026-11-11): the line is worked out on each
  // option, but the database's commission takes off each discount's stored
  // amount. So the line's amount is set to the accepted option's own first,
  // worked out by lib/pricing.ts as the customer's link prices it, keeping
  // its percent, while the quote is not yet accepted. If that can't be
  // saved, nothing is accepted.
  const { data: row } = await supabase
    .from("quotes")
    .select(
      "id, status, runs, offers, box_count, price_per_ft, box_price, adders, discounts, colour_timing, rush_fee, upper_access_fee, upper_gable_access_fee, min_job_total, gst_enabled, gst_rate, subtotal, gst, total",
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!row) return notFound;
  const numbers = {
    ...row,
    box_count: Number(row.box_count),
    price_per_ft: Number(row.price_per_ft),
    box_price: Number(row.box_price),
    gst_rate: Number(row.gst_rate),
  };
  const rewritten = row.status === "accepted" ? null : acceptedDiscounts(numbers, offerId);
  // The row's stored subtotal, GST and total become the accepted option's
  // own (round 10 catch-up, 2026-11-11), so anything that reads them later
  // sees what was agreed, never a number over every run.
  const totals = row.status === "accepted" ? null : acceptedTotals(numbers, offerId);
  const patch: { discounts?: Json[]; subtotal?: number; gst?: number; total?: number } = {};
  if (rewritten) patch.discounts = rewritten;
  if (totals && (Number(row.subtotal) !== totals.subtotal || Number(row.gst) !== totals.gst || Number(row.total) !== totals.total)) {
    Object.assign(patch, totals);
  }
  if (Object.keys(patch).length > 0) {
    const { data: updated, error: updateError } = await supabase
      .from("quotes")
      .update(patch)
      .eq("id", quoteId)
      .neq("status", "accepted")
      .select("id");
    if (updateError || !updated || updated.length === 0) {
      return {
        ok: false,
        code: "deal_not_saved",
        message: "This option's price could not be saved, so nothing was accepted. Check your signal and try again.",
      };
    }
  }
  // Round 9: accept the option by its id, so the database records it with
  // its runs and boxes and works the commission out on that option's lights
  // and boxes. A quote whose offers cover no run offers the full quote as
  // round 8 did; that one goes through round 8's function.
  let { data, error } = await supabase.rpc("quote_accept_offer", {
    p_quote: quoteId,
    p_offer: offerId,
    p_install_on: installOn ?? undefined,
  });
  if (error && error.hint === "bad_offer" && offerId === FULL_WRAP_ID && runs === null) {
    ({ data, error } = await supabase.rpc("quote_accept", {
      p_quote: quoteId,
      p_runs: undefined,
      p_install_on: installOn ?? undefined,
    }));
  }
  if (error) return outcomeFailure(error);
  refresh(leadId);
  return { ok: true, ...parseAcceptResult(data) };
}

const reasonSchema = z.object({
  quoteId: id,
  leadId: id,
  reason: z.string(),
  note: z.string().max(2000).nullable(),
});

function reasonAndNote(input: z.input<typeof reasonSchema>) {
  const parsed = reasonSchema.safeParse(input);
  if (!parsed.success) return notFound;
  const { quoteId, leadId, reason, note } = parsed.data;
  if (!isOutcomeReason(reason)) return { ok: false as const, code: "bad_reason", message: OUTCOME_MESSAGES.bad_reason };
  const cleaned = cleanOutcomeNote(reason, note);
  if (!cleaned.ok) return cleaned;
  return { ok: true as const, quoteId, leadId, reason, note: cleaned.note };
}

// Declined, with a one-tap reason. The lead moves to Lost ("Lost: price").
// The note for Other stays on the quote, where only Keenan reads it.
export async function declineQuote(input: z.input<typeof reasonSchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const checked = reasonAndNote(input);
  if (!checked.ok) return checked;
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_decline", {
    p_quote: checked.quoteId,
    p_reason: checked.reason,
    p_note: checked.note ?? undefined,
  });
  if (error) return outcomeFailure(error);
  refresh(checked.leadId);
  return { ok: true };
}

// Cancelled: a yes taken back later. The lead moves to Lost ("Lost:
// cancelled, timing") and a commission not yet paid is voided.
export async function cancelSale(input: z.input<typeof reasonSchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const checked = reasonAndNote(input);
  if (!checked.ok) return checked;
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_cancel", {
    p_quote: checked.quoteId,
    p_reason: checked.reason,
    p_note: checked.note ?? undefined,
  });
  if (error) return outcomeFailure(error);
  refresh(checked.leadId);
  return { ok: true };
}

const undoSchema = z.object({ quoteId: id, leadId: id });

// Undo acceptance: the quote goes back to a draft so its numbers can
// change, the lead goes back to where it was, and a commission not yet paid
// is voided. A paid one stays paid.
export async function undoAcceptance(input: z.input<typeof undoSchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const parsed = undoSchema.safeParse(input);
  if (!parsed.success) return notFound;
  const supabase = await createClient();
  const { error } = await supabase.rpc("quote_undo_acceptance", { p_quote: parsed.data.quoteId });
  if (error) return outcomeFailure(error);
  refresh(parsed.data.leadId);
  return { ok: true };
}

const installDaySchema = z.object({ leadId: id, on: day.nullable() });

// The lead's install day, set or changed by Keenan at any time (round 23,
// Keenan, 2026-11-17; before that only on a Sold lead), or taken off. Only
// Keenan may set it; the database refuses anyone else, and a day that isn't
// open or is full (day_closed, day_full), under the same lock as the
// customer's own pick. It is a day, never an amount.
export async function setInstallDay(input: z.input<typeof installDaySchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const parsed = installDaySchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues[0]?.path[0] === "on"
      ? { ok: false, code: "bad_install_on", message: "Pick the install day." }
      : { ok: false, code: "no_lead", message: OUTCOME_MESSAGES.no_lead };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("install_day_set", {
    p_lead: parsed.data.leadId,
    p_day: parsed.data.on as string,
    p_by: "keenan",
  });
  if (error) return outcomeFailure(error);
  if ((data as { ok?: boolean } | null)?.ok !== true) return { ok: false, code: "no_lead", message: OUTCOME_MESSAGES.no_lead };
  refresh(parsed.data.leadId);
  return { ok: true };
}

const installedSchema = z.object({ leadId: id, on: day });

// Installed, on the day the crew finished. The commission becomes owed.
export async function markInstalled(input: z.input<typeof installedSchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const parsed = installedSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues[0]?.path[0] === "on"
      ? { ok: false, code: "bad_date", message: OUTCOME_MESSAGES.bad_date }
      : { ok: false, code: "no_lead", message: OUTCOME_MESSAGES.no_lead };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("lead_mark_installed", { p_lead: parsed.data.leadId, p_on: parsed.data.on });
  if (error) return outcomeFailure(error);
  refresh(parsed.data.leadId);
  return { ok: true };
}

const notInstalledSchema = z.object({ leadId: id });

// Not installed yet: a wrong Installed tap or day put right. The lead goes
// back to Sold and its install date comes off; a commission not yet paid
// waits for the install again, and a paid one stays paid.
export async function markNotInstalled(input: z.input<typeof notInstalledSchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const parsed = notInstalledSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "no_lead", message: OUTCOME_MESSAGES.no_lead };
  const supabase = await createClient();
  const { error } = await supabase.rpc("lead_undo_installed", { p_lead: parsed.data.leadId });
  if (error) return outcomeFailure(error);
  refresh(parsed.data.leadId);
  return { ok: true };
}

// ---------------------------------------------------------------- the site visit

// Round 17 (Keenan, 2026-11-12): the site visit, step 3 of Where you're at
// on the customer's link. Keenan sets its day and marks it Done on the
// Outcome card; the link shows the day until it is done. One row per lead
// (lead_site_visits, owner only), written here and nowhere else. Never on a
// declined or cancelled quote's lead, which has no next step.
const siteVisitDaySchema = z.object({ leadId: id, on: day.nullable() });
const siteVisitDoneSchema = z.object({ leadId: id, done: z.boolean() });

async function siteVisitLeadOpen(supabase: Awaited<ReturnType<typeof createClient>>, leadId: string): Promise<OutcomeResult | null> {
  const { data: lead, error } = await supabase.from("leads").select("id, status").eq("id", leadId).maybeSingle();
  if (error) return outcomeFailure(error);
  if (!lead) return { ok: false, code: "no_lead", message: OUTCOME_MESSAGES.no_lead };
  if (lead.status === "lost") {
    return { ok: false, code: "lost", message: "This lead is Lost, so there is no site visit to plan. Refresh to see where it stands." };
  }
  return null;
}

export async function setSiteVisitDay(input: z.input<typeof siteVisitDaySchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const parsed = siteVisitDaySchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues[0]?.path[0] === "on"
      ? { ok: false, code: "bad_date", message: "Pick the day of the site visit." }
      : { ok: false, code: "no_lead", message: OUTCOME_MESSAGES.no_lead };
  }
  const supabase = await createClient();
  const closed = await siteVisitLeadOpen(supabase, parsed.data.leadId);
  if (closed) return closed;
  // Only the columns sent change: setting the day leaves Done as it is.
  const { error } = await supabase
    .from("lead_site_visits")
    .upsert({ lead_id: parsed.data.leadId, visit_on: parsed.data.on, updated_at: new Date().toISOString() }, { onConflict: "lead_id" });
  if (error) return outcomeFailure(error);
  refresh(parsed.data.leadId);
  return { ok: true };
}

export async function setSiteVisitDone(input: z.input<typeof siteVisitDoneSchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const parsed = siteVisitDoneSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "no_lead", message: OUTCOME_MESSAGES.no_lead };
  const supabase = await createClient();
  const closed = await siteVisitLeadOpen(supabase, parsed.data.leadId);
  if (closed) return closed;
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("lead_site_visits")
    .upsert({ lead_id: parsed.data.leadId, done_at: parsed.data.done ? now : null, updated_at: now }, { onConflict: "lead_id" });
  if (error) return outcomeFailure(error);
  refresh(parsed.data.leadId);
  return { ok: true };
}

// ---------------------------------------------------------------- the invoice (round 24)

// Round 24 (Keenan, 2026-12-10): Mark paid on the Outcome card, with the
// day, how they paid and a note only Keenan sees; and Undo. One database
// function each, owner only; the wrap-up page and the invoice PDF read the
// result through the token.
const paidSchema = z.object({
  leadId: id,
  on: day,
  method: z.enum(["etransfer", "cheque", "cash"]),
  note: z.string().max(500).optional().nullable(),
});

export async function markInvoicePaid(input: z.input<typeof paidSchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const parsed = paidSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues[0]?.path[0] === "on"
      ? { ok: false, code: "bad_date", message: OUTCOME_MESSAGES.bad_date }
      : { ok: false, code: "no_lead", message: OUTCOME_MESSAGES.no_lead };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invoice_mark_paid", {
    p_lead: parsed.data.leadId,
    p_on: parsed.data.on,
    p_method: parsed.data.method,
    p_note: parsed.data.note?.trim() || undefined,
  });
  if (error) return outcomeFailure(error);
  const result = data as { ok?: boolean; state?: string } | null;
  if (!result?.ok) {
    const state = result?.state ?? "failed";
    const message =
      state === "already_paid"
        ? "This invoice is already marked paid."
        : state === "not_invoiced"
          ? "There's no invoice yet. Mark the job Installed first."
          : state === "bad_date"
            ? OUTCOME_MESSAGES.bad_date
            : OUTCOME_FALLBACK_MESSAGE;
    return { ok: false, code: state, message };
  }
  refresh(parsed.data.leadId);
  return { ok: true };
}

// Keenan changes the invoice's number (2026-12-11): the digits after VL-.
// The database keeps the format, refuses another invoice's number and
// records the change on the timeline.
const numberSchema = z.object({ leadId: id, digits: z.string().trim().regex(/^[0-9]{4,6}$/) });

export async function setInvoiceNumber(input: z.input<typeof numberSchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const parsed = numberSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues[0]?.path[0] === "digits"
      ? { ok: false, code: "bad_number", message: INVOICE_NUMBER_MESSAGES.bad_number }
      : { ok: false, code: "no_lead", message: OUTCOME_MESSAGES.no_lead };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invoice_set_number", { p_lead: parsed.data.leadId, p_number: invoiceNumberFromDigits(parsed.data.digits) });
  if (error) return outcomeFailure(error);
  const result = data as { ok?: boolean; state?: string } | null;
  if (!result?.ok) {
    const state = result?.state ?? "failed";
    const message =
      state === "taken" ? INVOICE_NUMBER_MESSAGES.taken : state === "bad_number" ? INVOICE_NUMBER_MESSAGES.bad_number : state === "not_invoiced" ? INVOICE_NUMBER_MESSAGES.not_invoiced : OUTCOME_FALLBACK_MESSAGE;
    return { ok: false, code: state, message };
  }
  refresh(parsed.data.leadId);
  return { ok: true };
}

const unpaidSchema = z.object({ leadId: id });

export async function undoInvoicePaid(input: z.input<typeof unpaidSchema>): Promise<OutcomeResult> {
  const refused = await owner();
  if (refused) return refused;
  const parsed = unpaidSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "no_lead", message: OUTCOME_MESSAGES.no_lead };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invoice_undo_paid", { p_lead: parsed.data.leadId });
  if (error) return outcomeFailure(error);
  const result = data as { ok?: boolean; state?: string } | null;
  if (!result?.ok) return { ok: false, code: result?.state ?? "failed", message: result?.state === "not_paid" ? "This invoice isn't marked paid." : OUTCOME_FALLBACK_MESSAGE };
  refresh(parsed.data.leadId);
  return { ok: true };
}
