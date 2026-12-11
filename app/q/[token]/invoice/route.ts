import { NextResponse } from "next/server";
import { invoicePdf } from "@/lib/quote-link/invoice-pdf";
import { anonymousClient } from "@/lib/quote-link/server";
import { parseCustomerQuote, TOKEN_PATTERN } from "@/lib/quote-link/view";
import { buildInvoice, invoiceFileName, parseLinkWrapup } from "@/lib/quote-link/wrapup";

// The customer's invoice (round 24, 2026-12-10), from their link: read
// through the token as an anonymous caller like the rest of the page, and
// made from the accepted quote and the invoice's facts. Only once the job
// is installed. Never cached or indexed (proxy.ts sets the headers on every
// /q/ address).
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_PATTERN.test(token)) return new NextResponse("Not found", { status: 404 });
  const [quoteRead, wrapupRead] = await Promise.all([
    anonymousClient().rpc("quote_for_customer", { p_token: token }),
    anonymousClient().rpc("quote_link_wrapup", { p_token: token }),
  ]);
  if (quoteRead.error || wrapupRead.error) return new NextResponse("Not found", { status: 404 });
  const view = parseCustomerQuote(quoteRead.data);
  const wrapup = parseLinkWrapup(wrapupRead.data);
  if (view.state !== "live" || !wrapup) return new NextResponse("Not found", { status: 404 });
  const invoice = buildInvoice(view, wrapup);
  if (!invoice) return new NextResponse("Not found", { status: 404 });
  const pdf = await invoicePdf(invoice);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${invoiceFileName(invoice).replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer",
    },
  });
}
