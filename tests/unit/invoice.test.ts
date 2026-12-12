import { describe, expect, it } from "vitest";
import { invoiceDigits, invoiceGlance, invoiceNumberFromDigits, isInvoiceDigits, paidWords } from "@/lib/quotes/invoice";

// Keenan's side of the invoice (round 24; the number editable from 2026-12-11).

describe("the invoice number's digits", () => {
  it("come off the VL- prefix however it was typed", () => {
    expect(invoiceDigits("VL-1002")).toBe("1002");
    expect(invoiceDigits(" vl-1002 ")).toBe("1002");
    expect(invoiceDigits("VL1002")).toBe("1002");
    expect(invoiceDigits("1002")).toBe("1002");
  });

  it("are 4 to 6 digits, nothing else", () => {
    expect(isInvoiceDigits("1002")).toBe(true);
    expect(isInvoiceDigits("100200")).toBe(true);
    expect(isInvoiceDigits("102")).toBe(false);
    expect(isInvoiceDigits("1002000")).toBe(false);
    expect(isInvoiceDigits("10a2")).toBe(false);
    expect(isInvoiceDigits("")).toBe(false);
  });

  it("go back on the prefix", () => {
    expect(invoiceNumberFromDigits("1005")).toBe("VL-1005");
    expect(invoiceDigits(invoiceNumberFromDigits("1005"))).toBe("1005");
  });
});

describe("At a glance", () => {
  it("reads invoiced, then paid with how", () => {
    const base = { number: "VL-1002", issuedOn: "2026-12-10", paidOn: null, paidMethod: null, paidNote: null };
    expect(invoiceGlance(base)).toEqual({ text: "VL-1002, invoiced Thu, Dec 10", paid: false });
    expect(invoiceGlance({ ...base, paidOn: "2026-12-12", paidMethod: "cash" })).toEqual({ text: "VL-1002, paid Sat, Dec 12 by cash", paid: true });
    expect(paidWords({ paidOn: "2026-12-12", paidMethod: "etransfer" })).toBe("paid Sat, Dec 12 by e-Transfer");
  });
});
