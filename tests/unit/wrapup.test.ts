import { describe, expect, it } from "vitest";
import { CONTROLLER_LABEL, priceQuote, UPPER_ACCESS_LABEL } from "@/lib/pricing";
import { quoteFromRow, type CustomerQuote } from "@/lib/quote-link/view";
import {
  addOnLines,
  addOnLineWords,
  addOnTotal,
  addOnTotalWords,
  buildInvoice,
  invoiceFileName,
  invoiceItems,
  itemsTotal,
  paidLine,
  parseLinkWrapup,
  payWays,
  wrapupMessage,
  type LinkWrapup,
} from "@/lib/quote-link/wrapup";
import { quoteInputsFromRow, acceptedTotals, type OfferQuoteRow } from "@/lib/quotes/outcome-card";
import { priceOffer } from "@/lib/quotes/offers";

// The wrap-up page (round 24, Keenan, 2026-12-10): the invoice says exactly
// what the accepted quote did, to the cent, and Add more prices what they
// didn't get at today's rates.

const company = { name: "Vesper Lighting, Inc.", phone: "(403) 895-9915", email: "info@vesperlighting.ca", address: "448 Strathcona Drive SW, Calgary, AB T3H 1M3" };

const wrapup: LinkWrapup = {
  installedOn: "2026-12-08",
  invoice: { number: "VL-1002", issuedOn: "2026-12-08", paidOn: null },
  payment: { etransferEmail: "info@vesperlighting.ca", chequePayableTo: "Vesper Lighting, Inc.", etransferOn: true, chequeOn: true, cashOn: true, terms: "Due on receipt" },
  gstNumber: "123456789 RT0001",
  prices: { pricePerFt: 24, doubleTrackPerFt: 30, jTrackPerFt: 26, upperAccessFee: 200, upperGableAccessFee: 400 },
};

// The row as quote_for_customer sends it, with an accepted offer.
function row(over: Record<string, unknown> = {}) {
  return {
    runs: [
      { name: "Front lower", feet: 64, level: "lower", area: "front_lower" },
      { name: "Front upper", feet: 52, level: "upper", area: "front_upper" },
      { name: "Garage", feet: 28, level: "lower", area: "front_lower" },
      { name: "Back lower", feet: 40, level: "lower", area: "back_lower", track: "double" },
    ],
    runs_fingerprint: "abc",
    price_per_ft: 24,
    box_price: 500,
    box_count: 1,
    adders: [
      { label: "Extra outlet", amount: 150, upper_only: false },
      { label: "Ladder work", amount: 100, upper_only: true },
    ],
    discounts: [{ label: "Neighbour discount", amount: 150 }],
    colour_timing: "stock",
    rush_fee: 350,
    upper_access_fee: 200,
    upper_gable_access_fee: 400,
    min_job_total: 2500,
    gst_enabled: false,
    gst_rate: 0.05,
    offers: [
      { id: "front", name: "Full front", runs: [0, 1, 2], description: "The front and garage, lit." },
      { id: "wrap", name: "Full wrap", runs: [0, 1, 2, 3], boxes: 2, rushFee: 350, charges: [{ label: "Extra corner", amount: 75 }] },
    ],
    accepted: true,
    accepted_offer: "front",
    ...over,
  };
}

function view(over: Record<string, unknown> = {}): Pick<CustomerQuote, "firstName" | "lastName" | "address" | "city" | "quote" | "company"> {
  const quote = quoteFromRow(row(over));
  if (!quote) throw new Error("fixture quote didn't parse");
  return { firstName: "Tina", lastName: "Dean", address: "64 Pinebrook Way SW", city: "Calgary", quote, company };
}

describe("the invoice says exactly what the accepted quote did", () => {
  const cases: [string, Record<string, unknown>][] = [
    ["one track at one rate, extras, a discount", {}],
    ["GST on", { gst_enabled: true }],
    ["the full wrap: two tracks, two boxes, a rush fee and an extra charge", { accepted_offer: "wrap" }],
    ["the full wrap with GST", { accepted_offer: "wrap", gst_enabled: true }],
    [
      "mixed rates and a flat area on one track",
      {
        runs: [
          { name: "Front lower", feet: 64, level: "lower", area: "front_lower" },
          { name: "Front upper", feet: 52, level: "upper", area: "front_upper", rate: 30 },
          { name: "Porch", feet: 10, level: "lower", area: "front_lower", flat: 199.99 },
        ],
        offers: [{ id: "front", name: "Front", runs: [0, 1, 2] }],
      },
    ],
    [
      "under the minimum, topped up",
      { runs: [{ name: "Garage", feet: 20, level: "lower", area: "front_lower" }], offers: [{ id: "front", name: "Garage", runs: [0] }], adders: [], discounts: [] },
    ],
    [
      "under the minimum, topped up, with GST",
      { runs: [{ name: "Garage", feet: 20, level: "lower", area: "front_lower" }], offers: [{ id: "front", name: "Garage", runs: [0] }], adders: [], discounts: [], gst_enabled: true },
    ],
    ["a percent Black Friday line", { discounts: [{ label: "Black Friday", amount: 10, percent: 10 }] }],
    ["cents everywhere", { price_per_ft: 23.99, box_price: 499.5, discounts: [{ label: "Referral", amount: 150.25 }] }],
  ];

  for (const [name, over] of cases) {
    it(name, () => {
      const v = view(over);
      const invoice = buildInvoice(v, wrapup);
      expect(invoice).not.toBeNull();
      if (!invoice) return;
      // The same total Keenan's Outcome card shows for the accepted option.
      const r = row(over);
      const keenan = acceptedTotals(
        { ...r, status: "accepted", accepted_offer: r.accepted_offer, lead_id: "l", id: "q" } as unknown as OfferQuoteRow,
        r.accepted_offer as string,
      );
      expect(keenan).not.toBeNull();
      const expected = v.quote.gstEnabled ? keenan!.total : keenan!.subtotal;
      expect(invoice.totalValue).toBe(expected);
      // The line items add up to the subtotal, to the cent.
      const subtotalValue = v.quote.gstEnabled ? keenan!.subtotal : expected;
      expect(itemsTotal(invoice.items)).toBe(subtotalValue);
      expect(invoice.gst === null).toBe(!v.quote.gstEnabled);
      expect(invoice.gstNumber).toBe(v.quote.gstEnabled ? "123456789 RT0001" : null);
    });
  }

  it("lists a track at one rate as one item with its areas, the controller at the box price, and every other line once", () => {
    const invoice = buildInvoice(view(), wrapup)!;
    const items = invoice.items.map((item) => [item.description, item.quantity, item.price, item.amount]);
    expect(items).toEqual([
      ["Standard track", "144 ft", "$24 a foot", "$3,456"],
      [CONTROLLER_LABEL, "1", "$500", "$500"],
      [UPPER_ACCESS_LABEL, "1", "$200", "$200"],
      ["Extra outlet", "1", "$150", "$150"],
      ["Ladder work", "1", "$100", "$100"],
      ["Neighbour discount", "1", "−$150", "−$150"],
    ]);
    expect(invoice.items[0].detail).toBe("Front lower, Front upper, Garage");
    expect(invoice.packageName).toBe("Full front");
    expect(invoice.packageDescription).toBe("The front and garage, lit.");
    expect(invoice.billedTo).toEqual({ name: "Tina Dean", address: "64 Pinebrook Way SW, Calgary" });
    expect(invoice.total).toBe("$4,256");
    expect(invoice.issuedOn).toBe("December 8, 2026");
    expect(invoice.warrantyStart).toBe("December 8, 2026");
    expect(invoice.terms).toBe("Due on receipt");
    expect(invoice.paidOn).toBeNull();
  });

  it("the full wrap: two boxes at the box price, Double track its own item, the rush fee and the extra charge", () => {
    const invoice = buildInvoice(view({ accepted_offer: "wrap" }), wrapup)!;
    const items = invoice.items.map((item) => [item.description, item.quantity, item.price]);
    expect(items).toContainEqual(["Standard track", "144 ft", "$24 a foot"]);
    expect(items).toContainEqual(["Double track", "40 ft", "$24 a foot"]);
    expect(items).toContainEqual([CONTROLLER_LABEL, "2", "$500"]);
    expect(items).toContainEqual(["Rush fee", "1", "$350"]);
    expect(items).toContainEqual(["Extra corner", "1", "$75"]);
    expect(invoice.items.find((item) => item.description === CONTROLLER_LABEL)?.amount).toBe("$1,000");
  });

  it("a track with mixed rates lists each area as its own item, flat ones as a flat price", () => {
    const invoice = buildInvoice(
      view({
        runs: [
          { name: "Front lower", feet: 64, level: "lower", area: "front_lower" },
          { name: "Front upper", feet: 52, level: "upper", area: "front_upper", rate: 30 },
          { name: "Porch", feet: 10, level: "lower", area: "front_lower", flat: 199.99 },
        ],
        offers: [{ id: "front", name: "Front", runs: [0, 1, 2] }],
      }),
      wrapup,
    )!;
    const items = invoice.items.map((item) => [item.description, item.quantity, item.price, item.amount]);
    expect(items.slice(0, 3)).toEqual([
      ["Standard track: Front lower", "64 ft", "$24 a foot", "$1,536"],
      ["Standard track: Front upper", "52 ft", "$30 a foot", "$1,560"],
      ["Standard track: Porch", "10 ft", "Flat price", "$199.99"],
    ]);
  });

  it("the controller line from Settings is matched by its own words", () => {
    const v = view();
    const controller = { label: "Smart hub and power", detail: "App controlled" };
    v.quote.controller = controller;
    const inputs = { ...quoteInputsFromRow({ ...row(), status: "accepted" } as unknown as OfferQuoteRow) };
    const lines = priceOffer({ ...inputs, controller }, v.quote.offers[0])?.lines ?? [];
    const items = invoiceItems(lines, { label: "Smart hub and power", boxes: 1, boxPrice: 500 });
    const hub = items.find((item) => item.description === "Smart hub and power");
    expect(hub).toMatchObject({ quantity: "1", price: "$500", amount: "$500", detail: "App controlled" });
  });

  it("the invoice shows paid in full once Keenan marks it, and names the file after the number and the customer", () => {
    const paid = buildInvoice(view(), { ...wrapup, invoice: { ...wrapup.invoice, paidOn: "2026-12-12" } })!;
    expect(paid.paidOn).toBe("December 12, 2026");
    expect(paidLine(paid.paidOn!)).toBe("Paid in full on December 12, 2026. Thank you.");
    expect(invoiceFileName(paid)).toBe("Vesper invoice VL-1002, Tina Dean.pdf");
  });

  it("is null when the quote has no accepted option it can price", () => {
    expect(buildInvoice(view({ accepted: false, accepted_offer: null }), wrapup)).toBeNull();
    expect(buildInvoice(view({ accepted_offer: "nope" }), wrapup)).toBeNull();
  });
});

describe("how to pay", () => {
  it("shows each way only while it is on, with the invoice number in the e-Transfer line", () => {
    const ways = payWays(wrapup.payment, "VL-1002");
    expect(ways.map((way) => way.kind)).toEqual(["etransfer", "cheque", "cash"]);
    expect(ways[0].text).toBe("Send to info@vesperlighting.ca. Put your invoice number (VL-1002) in the message.");
    expect(ways[1].text).toBe("Payable to Vesper Lighting, Inc.");
    expect(ways[2].text).toContain("Hand it to Keenan");
    expect(payWays({ ...wrapup.payment, chequeOn: false, cashOn: false }, "VL-1002").map((w) => w.kind)).toEqual(["etransfer"]);
    expect(payWays({ ...wrapup.payment, etransferOn: false, chequeOn: false, cashOn: false }, "VL-1002")).toEqual([]);
  });

  it("reads the database's wrap-up, and nothing else", () => {
    const parsed = parseLinkWrapup({
      state: "live",
      installed_on: "2026-12-08",
      invoice: { number: "VL-1002", issued_on: "2026-12-08", paid_on: null },
      payment: { etransfer_email: "info@vesperlighting.ca", cheque_payable_to: "Vesper Lighting, Inc.", etransfer_on: true, cheque_on: false, cash_on: true, terms: "Due on receipt" },
      gst_number: null,
      prices: { price_per_ft: 24, double_track_per_ft: null, j_track_per_ft: 0, upper_access_fee: 200, upper_gable_access_fee: 400 },
    });
    expect(parsed?.invoice.number).toBe("VL-1002");
    expect(parsed?.payment.chequeOn).toBe(false);
    expect(parsed?.prices.jTrackPerFt).toBeNull();
    expect(parseLinkWrapup({ state: "none" })).toBeNull();
    expect(parseLinkWrapup(null)).toBeNull();
  });

  it("writes Keenan's text for sending the wrap-up", () => {
    expect(wrapupMessage({ firstName: "Tina", link: "https://quote.example/q/abc" })).toBe(
      "Hi Tina, it's Keenan from Vesper Lighting. Here's your wrap-up page with your invoice and how to pay: https://quote.example/q/abc. Thanks again!",
    );
  });
});

describe("Add more", () => {
  it("lists every measured line they didn't get, at today's rate for its track, with upper access where it applies", () => {
    const v = view();
    const lines = addOnLines(v.quote, wrapup.prices);
    expect(lines.map((line) => [line.position, line.name, line.feet, line.amount, line.upper])).toEqual([[3, "Back lower", 40, 1200, false]]);
    expect(addOnLineWords(lines[0])).toBe("Back lower: 40 ft, $1,200");
    const total = addOnTotal(v.quote, lines, new Set([3]), wrapup.prices);
    expect(total).toEqual({ lines: 1200, upperAccess: null, total: 1200 });
    expect(addOnTotalWords(total!, false)).toBe("$1,200");
    expect(addOnTotalWords(total!, true)).toBe("$1,200 + GST");
    expect(addOnTotal(v.quote, lines, new Set(), wrapup.prices)).toBeNull();
  });

  it("an upper line brings upper access, a gable the gable amount, and the quote's own rate is ignored for today's price", () => {
    const v = view({
      runs: [
        { name: "Front lower", feet: 64, level: "lower", area: "front_lower" },
        { name: "Front upper", feet: 52, level: "upper", area: "front_upper", rate: 30 },
        { name: "Front upper gable", feet: 20, level: "upper", area: "front_upper", gable: true, track: "j" },
        { name: "Nothing", feet: 0, level: "lower", area: "other" },
      ],
      offers: [{ id: "front", name: "Front lower", runs: [0] }],
    });
    const lines = addOnLines(v.quote, wrapup.prices);
    expect(lines.map((line) => [line.name, line.amount, line.upper])).toEqual([
      ["Front upper", 52 * 24, true],
      ["Front upper gable", 20 * 26, true],
    ]);
    expect(addOnTotal(v.quote, lines, new Set([1]), wrapup.prices)).toEqual({ lines: 1248, upperAccess: 200, total: 1448 });
    expect(addOnTotal(v.quote, lines, new Set([1, 2]), wrapup.prices)).toEqual({ lines: 1768, upperAccess: 400, total: 2168 });
  });

  it("is empty when they bought everything measured", () => {
    expect(addOnLines(view({ accepted_offer: "wrap" }).quote, wrapup.prices)).toEqual([]);
  });

  it("the breakdown's total and the invoice's agree with priceQuote on the same inputs", () => {
    const v = view({ accepted_offer: "wrap", gst_enabled: true });
    const offer = v.quote.offers.find((o) => o.id === "wrap")!;
    const inputs = quoteInputsFromRow({ ...row({ accepted_offer: "wrap", gst_enabled: true }), status: "accepted" } as unknown as OfferQuoteRow);
    const direct = priceQuote({ ...inputs, runs: offer.runs.map((at) => inputs.runs[at]), boxCount: offer.boxes ?? inputs.boxCount, rushFee: offer.rushFee ?? null, adders: [...inputs.adders, ...(offer.charges ?? [])] });
    expect(buildInvoice(v, wrapup)!.totalValue).toBe(direct.total);
  });
});
