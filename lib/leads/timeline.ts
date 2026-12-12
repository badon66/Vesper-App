import { photoSlotLabel, type PhotoSlot } from "@/lib/leads/door";
import { formatMeetingTime, MEETING_STATUS_LABELS, type MeetingStatus } from "@/lib/schedule/meetings";
import { STATUS_LABELS, type LeadStatus } from "@/lib/leads/status";
import type { QuoteRun } from "@/lib/pricing";
import { choiceLabel, runName } from "@/lib/quote-link/view";
import { CUSTOMER_OFFER_NAME } from "@/lib/quotes/offers";
import { cancelWindowWords, isOutcomeReason, plannedInstallLine } from "@/lib/quotes/outcome";
import { methodWords } from "@/lib/quotes/invoice";
import { formatDay } from "@/lib/time";
import type { Database, Json } from "@/types/database";

export type TimelineEvent = {
  type: Database["public"]["Enums"]["event_type"];
  from_status: LeadStatus | null;
  to_status: LeadStatus | null;
  payload: Json | null;
};

const FIELD_LABELS: Record<string, string> = {
  first_name: "name",
  last_name: "name",
  phone: "phone",
  email: "email",
  address_line: "address",
  city: "city",
  postal_code: "postal code",
  neighbourhood: "neighbourhood",
  lat: "map position",
  lng: "map position",
  place_id: "map position",
  house_type: "house type",
  setter_read: "setter's read",
  hot_buttons: "hot buttons",
  confirm_by: "call or text to confirm",
  est_feet: "estimated feet",
  notes: "notes",
  source: "source",
  assigned_to: "setter",
  follow_up_on: "follow-up day",
  track_colour_id: "track colour",
  track_ral_code: "track colour",
  // The soffit's own code from the RAL colour book (2026-11-09).
  soffit_ral_code: "soffit colour code",
  soffit_ral_code_2: "second soffit colour code",
  // Round 8: the planned install day, which only Keenan sets (the
  // acceptance's own entry names the day).
  install_on: "planned install day",
};

// The Find out questions, named the way the form asks them.
const FIND_OUT_LABELS: Record<string, string> = {
  owns_home: "owns the home",
  wants_price: "wants a price",
  soffit_colour: "soffit colour",
  soffit_note: "soffit colour",
  // Round 6: a split soffit's second colour.
  soffit_colour_2: "second soffit colour",
  christmas_lights_now: "Christmas lights now",
  looked_into_before: "looked into it before",
  areas_wanted: "which areas",
  install_timing: "timing",
  // Round 2: the question asked at the door, and the questions marked Not
  // collected (which change with the answers).
  both_decision_makers: "everyone who decides",
  not_collected: "what wasn't collected",
};

const PHOTO_SLOT_VALUES: readonly string[] = ["front", "left_corner", "right_corner", "soffit", "soffit_book", "soffit_book_2"];

function payloadObject(payload: Json | null): { [key: string]: Json | undefined } {
  return payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

// Times end in "p.m.", so a sentence ending in one needs no extra full stop.
const sentence = (text: string) => (text.endsWith(".") ? text : `${text}.`);

const instantOf = (value: Json | undefined): string | null =>
  typeof value === "string" && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null;

// The lines a booking covered, by the quote editor's own names (round 19),
// read from the quote's runs where the entry kept its positions; null when
// it didn't, or the quote isn't readable here (a setter never reads quotes).
function bookedLines(payload: { [key: string]: Json | undefined }, runs: readonly QuoteRun[] | null): string | null {
  if (!runs || !Array.isArray(payload.positions)) return null;
  const names = payload.positions
    .filter((at): at is number => typeof at === "number" && Number.isInteger(at) && at >= 0 && at < runs.length)
    .map((at) => runName(runs[at], at));
  return names.length > 0 ? joinList(names) : null;
}

// One plain sentence per timeline entry. Notes are returned as written.
// runs: the lead's quote's runs where the reader may see them (Keenan), to
// name a customer's own build by its lines.
export function describeEvent(event: TimelineEvent, runs: readonly QuoteRun[] | null = null): string {
  const payload = payloadObject(event.payload);
  // Read as text: round 8's quote_cancelled and quote_acceptance_undone are
  // matched by name, whether or not the generated types have caught up.
  const type: string = event.type;
  switch (type) {
    case "created":
      return "Added the lead.";
    case "status_change": {
      const from = event.from_status ? STATUS_LABELS[event.from_status] : "no status";
      const to = event.to_status ? STATUS_LABELS[event.to_status] : "no status";
      const reason =
        typeof payload.reason === "string" && payload.reason ? ` Reason: ${payload.reason}.` : "";
      const followUp =
        typeof payload.follow_up_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.follow_up_on)
          ? ` Follow up on ${formatDay(payload.follow_up_on)}.`
          : "";
      return `Moved from ${from} to ${to}.${reason}${followUp}`;
    }
    case "note":
      return typeof payload.text === "string" ? payload.text : "Added a note.";
    case "photo_added": {
      if (payload.slot === "mockup") return "Added the mockup.";
      const slot = typeof payload.slot === "string" && PHOTO_SLOT_VALUES.includes(payload.slot)
        ? (payload.slot as PhotoSlot)
        : null;
      return slot ? `Added the ${photoSlotLabel(slot).toLowerCase()} photo.` : "Added a photo.";
    }
    // Meeting mode (M5). Neither event ever carries a dollar amount.
    case "quote_created":
      return "Drafted a quote.";
    case "colour_confirmed": {
      const colour = typeof payload.colour === "string" && payload.colour ? payload.colour : null;
      const initials = typeof payload.initials === "string" && payload.initials ? payload.initials : null;
      if (colour && initials) return `The customer confirmed ${colour} track with their initials, ${initials}.`;
      return initials ? `The customer confirmed the track colour with their initials, ${initials}.` : "The customer confirmed the track colour.";
    }
    // The customer quote link (2026-11-02). The option is in words; no
    // timeline entry ever carries a price.
    case "quote_link_created":
      return "Made the quote link for the customer.";
    case "quote_link_opened":
      return "Opened the quote link.";
    case "quote_link_revoked":
      return "Turned off the quote link.";
    case "install_requested": {
      const option = typeof payload.option === "string" && payload.option ? payload.option : null;
      // Round 19: their own build reads as theirs, with its lines.
      if (option === CUSTOMER_OFFER_NAME) {
        const lines = bookedLines(payload, runs);
        return lines ? `Tapped Book my install: their own option, ${lines}.` : "Tapped Book my install: their own option.";
      }
      return option ? `Tapped Book my install: ${sentence(choiceLabel(option))}` : "Tapped Book my install.";
    }
    // The site visit (round 19): set or moved, cleared, done, or Done undone.
    case "site_visit": {
      const day = typeof payload.visit_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.visit_on) ? formatDay(payload.visit_on) : null;
      switch (payload.change) {
        case "set":
          return day ? `Set the site visit for ${day}.` : "Set the site visit.";
        case "cleared":
          return "Took the site visit day off.";
        case "done":
          return "Marked the site visit done.";
        case "not_done":
          return "Marked the site visit not done yet.";
        default:
          return "Changed the site visit.";
      }
    }
    // The agreement signed on their link (take 3): the option and the name
    // they typed, never a price.
    case "agreement_signed": {
      const option = typeof payload.option === "string" && payload.option ? payload.option : null;
      const signer = typeof payload.signer === "string" && payload.signer ? payload.signer : null;
      // Round 19: their own build reads as theirs, as on Book my install.
      const what = option ? `Signed the agreement for ${option === CUSTOMER_OFFER_NAME ? "their own option" : choiceLabel(option)}` : "Signed the agreement";
      return signer ? `${what}, as ${signer}.` : `${what}.`;
    }
    // A quote's outcome (round 8). Setters read these, so the payload holds
    // the quote id and fixed-list facts only: a reason from the list,
    // inside the 10-day window or not, the planned install day. Never an
    // amount, never a typed note; anything else in a payload is ignored.
    case "quote_accepted": {
      const planned = plannedInstallLine(typeof payload.install_on === "string" ? payload.install_on : null);
      return planned ? `Marked the quote accepted. ${planned}` : "Marked the quote accepted.";
    }
    case "quote_declined":
      return isOutcomeReason(payload.reason) ? `Marked the quote declined: ${payload.reason}.` : "Marked the quote declined.";
    case "quote_cancelled": {
      const when = typeof payload.inside_window === "boolean" ? `, ${cancelWindowWords(payload.inside_window)}` : "";
      if (isOutcomeReason(payload.reason)) return `Cancelled the sale: ${payload.reason}${when}.`;
      return when ? `Cancelled the sale${when}.` : "Cancelled the sale.";
    }
    case "quote_acceptance_undone":
      return "Undid the quote's acceptance.";
    // Round 23: the install day, picked, moved or taken off, by the customer
    // on their link, at the meeting, or by Keenan (who: the line under it).
    case "install_day_picked": {
      const day = dayIn(payload.day);
      const where = payload.by === "customer" ? " on their link" : payload.by === "meeting" ? " at the meeting" : "";
      return day ? `Picked ${day} for the install${where}.` : `Picked the install day${where}.`;
    }
    case "install_day_changed": {
      const day = dayIn(payload.day);
      const from = dayIn(payload.from);
      const where = payload.by === "customer" ? " on their link" : payload.by === "meeting" ? " at the meeting" : "";
      if (day && from) return `Moved the install from ${from} to ${day}${where}.`;
      return day ? `Moved the install to ${day}${where}.` : `Moved the install day${where}.`;
    }
    case "install_day_cleared":
      return "Took the install day off.";
    // Round 24: the wrap-up page. The invoice's number and dates, how they
    // paid; never an amount or Keenan's note.
    case "invoice_issued": {
      const number = typeof payload.number === "string" ? payload.number : null;
      return number ? `Invoiced, ${number}. Their link is now their wrap-up page.` : "Invoiced. Their link is now their wrap-up page.";
    }
    case "invoice_paid": {
      const number = typeof payload.number === "string" ? ` ${payload.number}` : "";
      const day = dayIn(payload.day);
      const how = methodWords(payload.method);
      return `Marked invoice${number} paid${day ? ` on ${day}` : ""}${how ? ` by ${how}` : ""}.`;
    }
    case "invoice_paid_undone": {
      const number = typeof payload.number === "string" ? ` ${payload.number}` : "";
      return `Undid the payment on invoice${number}.`;
    }
    case "invoice_number_changed": {
      const from = typeof payload.from === "string" ? payload.from : null;
      const number = typeof payload.number === "string" ? payload.number : null;
      if (from && number) return `Changed the invoice number from ${from} to ${number}.`;
      return number ? `Changed the invoice number to ${number}.` : "Changed the invoice number.";
    }
    case "add_on_asked": {
      const positions = Array.isArray(payload.positions) ? payload.positions.filter((at): at is number => typeof at === "number") : [];
      const named = runs ? positions.filter((at) => at >= 0 && at < runs.length).map((at) => runName(runs[at], at)) : [];
      const fallback = Array.isArray(payload.names) ? payload.names.filter((name): name is string => typeof name === "string" && name.trim() !== "") : [];
      const lines = named.length > 0 ? named : fallback;
      const feet = typeof payload.feet === "number" && payload.feet > 0 ? ` (${payload.feet} ft)` : "";
      return lines.length > 0 ? `Asked about adding ${listWords(lines)}${feet} on their wrap-up page.` : "Asked about adding more lights on their wrap-up page.";
    }
    // Round 20: Keenan deleted the lead, then restored it from Deleted.
    case "lead_deleted":
      return "Deleted the lead.";
    case "lead_restored":
      return "Restored the lead from Deleted.";
    case "edited": {
      const fields = Array.isArray(payload.fields)
        ? payload.fields.filter((field): field is string => typeof field === "string")
        : [];
      const unique = (labels: string[]) => Array.from(new Set(labels));
      const changed = unique(
        fields
          .filter((field) => !Object.hasOwn(FIND_OUT_LABELS, field))
          .map((field) => FIELD_LABELS[field] ?? field.replace(/_/g, " ")),
      );
      const answered = unique(
        fields.filter((field) => Object.hasOwn(FIND_OUT_LABELS, field)).map((field) => FIND_OUT_LABELS[field]),
      );
      const sentences = [
        changed.length > 0 ? `Changed the ${joinList(changed)}.` : null,
        answered.length > 0 ? `Updated Find out: ${joinList(answered)}.` : null,
      ].filter(Boolean);
      return sentences.length > 0 ? sentences.join(" ") : "Edited the lead.";
    }
    case "meeting_booked": {
      const at = instantOf(payload.starts_at);
      return at ? sentence(`Booked a meeting for ${formatMeetingTime(at)}`) : "Booked a meeting.";
    }
    case "meeting_moved": {
      const from = instantOf(payload.from_starts_at);
      const to = instantOf(payload.starts_at);
      return from && to ? sentence(`Moved the meeting from ${formatMeetingTime(from)} to ${formatMeetingTime(to)}`) : "Moved the meeting.";
    }
    case "meeting_cancelled": {
      const at = instantOf(payload.starts_at);
      return at ? `${sentence(`Cancelled the meeting on ${formatMeetingTime(at)}`)} Follow up tomorrow.` : "Cancelled the meeting.";
    }
    case "meeting_outcome": {
      const outcome = typeof payload.outcome === "string" && payload.outcome in MEETING_STATUS_LABELS
        ? MEETING_STATUS_LABELS[payload.outcome as MeetingStatus]
        : null;
      const reason = typeof payload.reason === "string" && payload.reason ? `: ${payload.reason}` : "";
      return outcome ? `Marked the meeting ${outcome}${reason}.` : "Marked the meeting.";
    }
    default: {
      const words = type.replace(/_/g, " ");
      return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
    }
  }
}

// Events the customer makes on their quote link, with no member behind
// them: the timeline names the customer instead of "Vesper". Round 23: an
// install day they picked on their link too.
export function isCustomerEvent(type: TimelineEvent["type"], payload: Json | null = null): boolean {
  if (type === "install_day_picked" || type === "install_day_changed") {
    return typeof payload === "object" && payload !== null && !Array.isArray(payload) && payload.by === "customer";
  }
  return type === "quote_link_opened" || type === "install_requested" || type === "agreement_signed" || type === "add_on_asked";
}

// A YYYY-MM-DD day in a payload, in words ("Thu, Dec 10").
// "Front upper", "Front upper and Back lower", "A, B and C"
function listWords(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function dayIn(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDay(value) : null;
}
