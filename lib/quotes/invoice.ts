// The invoice on Keenan's side (round 24, 2026-12-10), kept pure: how the
// Outcome card, At a glance and the timeline say invoiced and paid. Dollar
// amounts stay on the quote; the invoice itself holds only its number, its
// dates and how they paid.

import { formatDay } from "@/lib/time";

export const PAID_METHODS = ["etransfer", "cheque", "cash"] as const;
export type PaidMethod = (typeof PAID_METHODS)[number];

export const PAID_METHOD_WORDS: Record<PaidMethod, string> = { etransfer: "e-Transfer", cheque: "Cheque", cash: "Cash" };
export const PAID_METHOD_OPTIONS: readonly { value: PaidMethod; label: string }[] = PAID_METHODS.map((value) => ({ value, label: PAID_METHOD_WORDS[value] }));

export function isPaidMethod(value: unknown): value is PaidMethod {
  return typeof value === "string" && (PAID_METHODS as readonly string[]).includes(value);
}

export type InvoiceFacts = {
  number: string;
  // YYYY-MM-DD, the install date.
  issuedOn: string;
  paidOn: string | null;
  paidMethod: PaidMethod | null;
  paidNote: string | null;
};

// "paid Fri, Dec 12 by e-Transfer"
export function paidWords(invoice: Pick<InvoiceFacts, "paidOn" | "paidMethod">): string {
  if (!invoice.paidOn) return "not paid yet";
  const how = invoice.paidMethod ? ` by ${PAID_METHOD_WORDS[invoice.paidMethod].replace(/^Cheque$/, "cheque").replace(/^Cash$/, "cash")}` : "";
  return `paid ${formatDay(invoice.paidOn)}${how}`;
}

// At a glance: "VL-1001, invoiced Thu, Dec 10" / "VL-1001, paid Fri, Dec 12 by cash".
export function invoiceGlance(invoice: InvoiceFacts): { text: string; paid: boolean } {
  return invoice.paidOn
    ? { text: `${invoice.number}, ${paidWords(invoice)}`, paid: true }
    : { text: `${invoice.number}, invoiced ${formatDay(invoice.issuedOn)}`, paid: false };
}

// The timeline's words for the payment method in a payload.
export function methodWords(value: unknown): string | null {
  return isPaidMethod(value) ? PAID_METHOD_WORDS[value].replace(/^Cheque$/, "cheque").replace(/^Cash$/, "cash") : null;
}
