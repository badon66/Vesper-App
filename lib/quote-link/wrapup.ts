// The wrap-up page (round 24, Keenan, 2026-12-10), kept pure: what
// quote_link_wrapup(token) returns, the invoice built from the accepted
// quote, the lines they could add later at today's prices, and the text
// Keenan sends. No React and no network, so it is unit tested like the
// pricing it feeds: the invoice total must equal the accepted quote's
// total to the cent.

import { z } from "zod";
import {
  cleanFeet,
  CONTROLLER_LABEL,
  formatMoney,
  hasUpperRun,
  runTrack,
  screenTotal,
  upperAccessAmount,
  UPPER_ACCESS_LABEL,
  type QuoteLine,
  type QuoteRun,
} from "@/lib/pricing";
import { runDisplayName } from "@/lib/quotes/areas";
import { offerChoice, type Company, type CustomerQuote } from "@/lib/quote-link/view";
import { formatFullDate } from "@/lib/time";

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.coerce.number().nullable().optional().catch(null);

export type WrapupPayment = {
  etransferEmail: string;
  chequePayableTo: string;
  etransferOn: boolean;
  chequeOn: boolean;
  cashOn: boolean;
  terms: string;
};

// Today's prices from Settings, for Add more.
export type WrapupPrices = {
  pricePerFt: number;
  doubleTrackPerFt: number | null;
  jTrackPerFt: number | null;
  upperAccessFee: number | null;
  upperGableAccessFee: number | null;
};

export type LinkWrapup = {
  installedOn: string;
  invoice: { number: string; issuedOn: string; paidOn: string | null };
  payment: WrapupPayment;
  // The GST number, only when the quote has GST on.
  gstNumber: string | null;
  prices: WrapupPrices;
};

const schema = z.object({
  state: z.literal("live"),
  installed_on: isoDay,
  invoice: z.object({
    number: z.string().min(1),
    issued_on: isoDay,
    paid_on: isoDay.nullable().catch(null),
  }),
  payment: z.object({
    etransfer_email: z.string().catch(""),
    cheque_payable_to: z.string().catch(""),
    etransfer_on: z.boolean().catch(false),
    cheque_on: z.boolean().catch(false),
    cash_on: z.boolean().catch(false),
    terms: z.string().catch(""),
  }),
  gst_number: z.string().nullable().optional().catch(null),
  prices: z
    .object({
      price_per_ft: z.coerce.number().catch(0),
      double_track_per_ft: money,
      j_track_per_ft: money,
      upper_access_fee: money,
      upper_gable_access_fee: money,
    })
    .catch({ price_per_ft: 0, double_track_per_ft: null, j_track_per_ft: null, upper_access_fee: null, upper_gable_access_fee: null }),
});

// Null for anything but a live wrap-up: the page then shows the quote as it
// was.
export function parseLinkWrapup(data: unknown): LinkWrapup | null {
  const parsed = schema.safeParse(data);
  if (!parsed.success) return null;
  const v = parsed.data;
  const positive = (value: number | null | undefined) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);
  return {
    installedOn: v.installed_on,
    invoice: { number: v.invoice.number, issuedOn: v.invoice.issued_on, paidOn: v.invoice.paid_on },
    payment: {
      etransferEmail: v.payment.etransfer_email.trim(),
      chequePayableTo: v.payment.cheque_payable_to.trim(),
      etransferOn: v.payment.etransfer_on,
      chequeOn: v.payment.cheque_on,
      cashOn: v.payment.cash_on,
      terms: v.payment.terms.trim(),
    },
    gstNumber: v.gst_number?.trim() || null,
    prices: {
      pricePerFt: Math.max(0, v.prices.price_per_ft),
      doubleTrackPerFt: positive(v.prices.double_track_per_ft),
      jTrackPerFt: positive(v.prices.j_track_per_ft),
      upperAccessFee: positive(v.prices.upper_access_fee),
      upperGableAccessFee: positive(v.prices.upper_gable_access_fee),
    },
  };
}

// ---------------------------------------------------------------- how to pay

export type PayWay = { kind: "etransfer" | "cheque" | "cash"; title: string; text: string };

// Keenan's words (2026-12-10), each way only while it is on in Settings.
export function payWays(payment: WrapupPayment, invoiceNumber: string): PayWay[] {
  const ways: PayWay[] = [];
  if (payment.etransferOn && payment.etransferEmail) {
    ways.push({ kind: "etransfer", title: "Interac e-Transfer", text: `Send to ${payment.etransferEmail}. Put your invoice number (${invoiceNumber}) in the message.` });
  }
  if (payment.chequeOn && payment.chequePayableTo) {
    ways.push({ kind: "cheque", title: "Cheque", text: `Payable to ${payment.chequePayableTo.replace(/\.$/, "")}.` });
  }
  if (payment.cashOn) {
    ways.push({ kind: "cash", title: "Cash", text: "Hand it to Keenan and he’ll give you a receipt." });
  }
  return ways;
}

// ---------------------------------------------------------------- the invoice

export type InvoiceItem = {
  description: string;
  detail: string | null;
  // "165 ft", "2", "1"
  quantity: string;
  // "$24 a foot", "$500", or the amount itself for a one-off line
  price: string;
  amount: string;
  // In dollars, for the checks; discounts are negative.
  amountValue: number;
};

const dollars = (amount: number) => (amount < 0 ? `−${formatMoney(-amount)}` : formatMoney(amount));

// The PDF's Helvetica has no minus sign (U+2212), so a discount prints with
// a plain hyphen there.
export const pdfText = (text: string) => text.replace(/\u2212/g, "-");

// "Thank you for choosing Vesper Lighting, Inc." without a second period.
export const thanksName = (name: string) => name.trim().replace(/\.$/, "");

// A rate in a line's words: "165 ft at $24 a foot" gives 24.
const rateIn = (detail: string | null): number | null => {
  const match = detail?.match(/at \$([\d,]+(?:\.\d+)?) a foot/);
  return match ? Number(match[1].replace(/,/g, "")) : null;
};
const feetIn = (detail: string | null): number | null => {
  const match = detail?.match(/^(\d+) ft/);
  return match ? Number(match[1]) : null;
};

// The invoice's line items from the breakdown's lines: a track at one rate
// is one item (its feet at that rate); a track whose areas differ lists each
// area as its own item; the controller is its count at the box price; every
// other line is one at its amount. The items' amounts add up to the lines',
// so the invoice says exactly what the quote did.
export function invoiceItems(lines: readonly QuoteLine[], controller: { label: string; boxes: number; boxPrice: number }): InvoiceItem[] {
  const items: InvoiceItem[] = [];
  const controllerName = controller.label.trim() || CONTROLLER_LABEL;
  for (const line of lines) {
    if (line.areas) {
      const rate = rateIn(line.detail);
      const feet = feetIn(line.detail);
      if (rate !== null && feet !== null) {
        items.push({ description: line.label, detail: areaNames(line.areas), quantity: `${feet} ft`, price: `${formatMoney(rate)} a foot`, amount: dollars(line.amount), amountValue: line.amount });
      } else {
        for (const area of line.areas) {
          const areaRate = rateIn(area.detail);
          const areaFeet = feetIn(area.detail);
          items.push({
            description: `${line.label}: ${area.label}`,
            detail: null,
            quantity: areaFeet !== null && areaFeet > 0 ? `${areaFeet} ft` : "1",
            price: areaRate !== null ? `${formatMoney(areaRate)} a foot` : areaFeet !== null && areaFeet > 0 ? "Flat price" : dollars(area.amount),
            amount: dollars(area.amount),
            amountValue: area.amount,
          });
        }
      }
      continue;
    }
    // The controller: its count at the box price (its label carries "(2)"
    // when there is more than one).
    if (controller.boxes > 0 && controllerLabel(line.label) === controllerName) {
      items.push({
        description: controllerName,
        detail: controller.boxes > 1 ? (line.detail ?? "").replace(/^\d+ at \$[\d,.]+\.\s*/, "") || null : line.detail,
        quantity: String(controller.boxes),
        price: formatMoney(controller.boxPrice),
        amount: dollars(line.amount),
        amountValue: line.amount,
      });
      continue;
    }
    items.push({ description: line.label, detail: line.detail, quantity: "1", price: dollars(line.amount), amount: dollars(line.amount), amountValue: line.amount });
  }
  return items;
}

const controllerLabel = (label: string) => label.replace(/\s*\(\d+\)$/, "");
const areaNames = (areas: readonly QuoteLine[]): string | null => {
  const names = areas.map((area) => area.label.trim()).filter(Boolean);
  return names.length > 0 ? names.join(", ") : null;
};

export type Invoice = {
  number: string;
  // "December 10, 2026"
  issuedOn: string;
  paidOn: string | null;
  billedTo: { name: string; address: string };
  company: Company;
  packageName: string;
  packageDescription: string | null;
  items: InvoiceItem[];
  subtotal: string;
  gst: string | null;
  gstNumber: string | null;
  total: string;
  // In dollars, to the cent.
  totalValue: number;
  terms: string;
  ways: PayWay[];
  warrantyStart: string;
};

// The invoice from the accepted quote and the wrap-up's facts. Null when
// the quote has no accepted option it can price (nothing half-made is ever
// handed out).
export function buildInvoice(view: Pick<CustomerQuote, "firstName" | "lastName" | "address" | "city" | "quote" | "company">, wrapup: LinkWrapup): Invoice | null {
  const choice = offerChoice(view.quote, view.quote.acceptedOffer);
  if (!choice) return null;
  const totals = choice.totals;
  const gstOn = view.quote.gstEnabled;
  const boxes = Math.max(0, Math.round(choice.offer.boxes ?? view.quote.boxCount));
  const name = [view.firstName, view.lastName].map((part) => (part ?? "").trim()).filter(Boolean).join(" ");
  const address = [view.address, view.city].map((part) => (part ?? "").trim()).filter(Boolean).join(", ");
  return {
    number: wrapup.invoice.number,
    issuedOn: formatFullDate(wrapup.invoice.issuedOn),
    paidOn: wrapup.invoice.paidOn ? formatFullDate(wrapup.invoice.paidOn) : null,
    billedTo: { name, address },
    company: view.company,
    packageName: choice.name,
    packageDescription: choice.offer.description?.trim() || null,
    items: invoiceItems(totals.lines, { label: view.quote.controller?.label ?? "", boxes, boxPrice: view.quote.boxPrice }),
    subtotal: formatMoney(totals.subtotal),
    gst: gstOn ? formatMoney(totals.gst) : null,
    gstNumber: gstOn ? wrapup.gstNumber : null,
    total: formatMoney(gstOn ? totals.total : totals.subtotal),
    totalValue: gstOn ? totals.total : totals.subtotal,
    terms: wrapup.payment.terms,
    ways: payWays(wrapup.payment, wrapup.invoice.number),
    warrantyStart: formatFullDate(wrapup.installedOn),
  };
}

// The items' amounts, to the cent, for the checks.
export function itemsTotal(items: readonly InvoiceItem[]): number {
  return Math.round(items.reduce((sum, item) => sum + Math.round(item.amountValue * 100), 0)) / 100;
}

// The file the invoice is saved under.
export function invoiceFileName(invoice: Pick<Invoice, "number" | "billedTo">): string {
  const who = invoice.billedTo.name.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `Vesper invoice ${invoice.number}${who ? `, ${who}` : ""}.pdf`;
}

// "Paid in full on December 12, 2026. Thank you."
export const paidLine = (paidOn: string) => `Paid in full on ${paidOn}. Thank you.`;

// ---------------------------------------------------------------- add more

export type AddOnLine = {
  position: number;
  name: string;
  feet: number;
  // At today's Settings price for its track.
  amount: number;
  upper: boolean;
};

// Today's price a foot for a run's track, from Settings.
export function todaysRate(run: Pick<QuoteRun, "track">, prices: WrapupPrices): number {
  const track = runTrack(run);
  if (track === "double") return prices.doubleTrackPerFt ?? prices.pricePerFt;
  if (track === "j") return prices.jTrackPerFt ?? prices.pricePerFt;
  return prices.pricePerFt;
}

// Every measured line the accepted option didn't cover, by its own name,
// with its feet and today's price. Nothing when the option covered the
// whole house.
export function addOnLines(quote: Pick<CustomerQuote["quote"], "runs" | "offers" | "acceptedOffer">, prices: WrapupPrices): AddOnLine[] {
  const accepted = quote.offers.find((offer) => offer.id === quote.acceptedOffer) ?? null;
  if (!accepted) return [];
  const covered = new Set(accepted.runs);
  return quote.runs.flatMap((run, position) => {
    const feet = cleanFeet(run.feet);
    if (covered.has(position) || feet <= 0) return [];
    return [
      {
        position,
        name: runDisplayName(run) || `Line ${position + 1}`,
        feet,
        amount: Math.round(feet * todaysRate(run, prices) * 100) / 100,
        upper: hasUpperRun([run]),
      },
    ];
  });
}

export type AddOnTotal = { lines: number; upperAccess: number | null; total: number };

// The ticked lines' total, with upper access where it applies (the upper
// gable amount when an upper gable is ticked, else the upper amount), at
// today's amounts. No second controller: they have one.
export function addOnTotal(quote: Pick<CustomerQuote["quote"], "runs">, lines: readonly AddOnLine[], picked: ReadonlySet<number>, prices: WrapupPrices): AddOnTotal | null {
  const chosen = lines.filter((line) => picked.has(line.position));
  if (chosen.length === 0) return null;
  const cents = chosen.reduce((sum, line) => sum + Math.round(line.amount * 100), 0);
  const runs = chosen.map((line) => quote.runs[line.position]).filter((run): run is QuoteRun => run !== undefined);
  const access = upperAccessAmount(runs, { upperAccessFee: prices.upperAccessFee, upperGableAccessFee: prices.upperGableAccessFee });
  const accessCents = access !== null ? Math.round(access * 100) : 0;
  return { lines: cents / 100, upperAccess: access, total: (cents + accessCents) / 100 };
}

export const ADD_ON_WORDS = {
  tab: "Add more",
  install: "Your install",
  title: "What you could add later",
  lead: "Keenan measured these when he quoted your house. Tick what you’re thinking about and he’ll be in touch.",
  confirmed: "Prices are confirmed by Keenan before any work.",
  ask: "Ask Keenan about adding this",
  asked: "Sent. Keenan will be in touch.",
  full: "You’ve got the full package",
  fullText: "Everything Keenan measured on your house is lit. Anything else, call or text us.",
  upperAccess: UPPER_ACCESS_LABEL,
  preview: "Preview only. You’re signed in to Vesper on this device, so nothing was sent.",
  pushTitle: "Add-on question",
  failedWords: "That didn’t go through. Check your signal and try again, or call or text us.",
} as const;

// "Front upper: 64 ft, $1,920"
export function addOnLineWords(line: AddOnLine): string {
  return `${line.name}: ${line.feet} ft, ${formatMoney(line.amount)}`;
}

export function addOnTotalWords(total: AddOnTotal, gstEnabled: boolean): string {
  return screenTotal(total.total, gstEnabled);
}

// The text Keenan sends with the wrap-up (Keenan's words, 2026-12-10).
export function wrapupMessage({ firstName, link }: { firstName: string; link: string }): string {
  const who = firstName.trim();
  return `Hi${who ? ` ${who}` : ""}, it's Keenan from Vesper Lighting. Here's your wrap-up page with your invoice and how to pay: ${link}. Thanks again!`;
}
