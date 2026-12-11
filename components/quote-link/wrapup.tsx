"use client";

import { Check, Download, Loader2, Printer } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { askAddOn, recordVisit } from "@/app/q/[token]/actions";
import { Logo } from "@/components/brand/logo";
import {
  AREA,
  BookBar,
  Footer,
  Greeting,
  LAPTOP_BELOW,
  LAPTOP_PAGE,
  LAPTOP_SINGLE,
  LAPTOP_TOP,
  LineRow,
  OptionPicture,
  SumRow,
  Warranty,
} from "@/components/quote-link/customer-quote";
import { LinkDocuments } from "@/components/quote-link/link-extras";
import { ContactButtons } from "@/components/quote-link/quote-shell";
import { RooflineTracker } from "@/components/quote-link/roofline-tracker";
import { TrackLine } from "@/components/quotes/track-line";
import { formatMoney, type QuoteLine } from "@/lib/pricing";
import { trackerSteps } from "@/lib/quote-link/tracker";
import { customerChoice, lineAmount, offerChoice, phoneHref, smsWithBody, type CustomerQuote, type LinkDocument, type LinkPicture } from "@/lib/quote-link/view";
import {
  ADD_ON_WORDS,
  addOnLines,
  addOnTotal,
  addOnTotalWords,
  buildInvoice,
  paidLine,
  type Invoice,
  type LinkWrapup,
} from "@/lib/quote-link/wrapup";
import { formatFullDate } from "@/lib/time";
import { thanksName } from "@/lib/quote-link/wrapup";
import { cn } from "@/lib/utils";

// The wrap-up page (round 24, Keenan, 2026-12-10): once the job is marked
// Installed, the link the customer already has becomes this page. Two tabs:
// Your install (the bill and everything about what they got) and Add more
// (what they could add later, at today's prices). No Christmas banner; the
// tracker shows all four steps done. White with navy and gold like the
// quote, phone first, one reading column on a laptop with the picture
// beside the thank-you.

type View = CustomerQuote & {
  mockupUrl: string | null;
  pictures: LinkPicture[];
  documents: LinkDocument[];
  agreement: unknown;
};

type Tab = "install" | "add";

export function WrapupView({ token, view, wrapup }: { token: string; view: View; wrapup: LinkWrapup }) {
  // A visit, once per opening, as on the quote page.
  const visited = useRef(false);
  useEffect(() => {
    if (visited.current) return;
    visited.current = true;
    void recordVisit(token).catch(() => undefined);
  }, [token]);

  const { quote, words } = view;
  const agreed = offerChoice(quote, quote.acceptedOffer);
  const invoice = buildInvoice(view, wrapup);
  const [tab, setTab] = useState<Tab>("install");
  const tracker = trackerSteps({
    words,
    chosen: true,
    sign: view.agreement !== null,
    siteVisitDone: true,
    installOn: wrapup.installedOn,
    installed: true,
  });
  const laptopPicture = Boolean(agreed && view.pictures.length > 0);
  const textHref = smsWithBody(view.company.phone, `Hi Keenan, a question about my install at ${view.address}: `);

  return (
    <>
      <main className={cn("mx-auto flex max-w-xl flex-col pb-36 print:hidden", laptopPicture ? LAPTOP_PAGE : LAPTOP_SINGLE)} data-testid="quote-wrapup">
        <RooflineTracker steps={tracker} title={words.tracker_title} className="px-5 pt-6 pb-3 lg:pt-8 lg:pb-2" />

        <div role="tablist" aria-label="Your install and what you could add" className="mx-5 mt-3 grid grid-cols-2 rounded-md border border-input p-1" data-testid="wrapup-tabs">
          {(
            [
              ["install", ADD_ON_WORDS.install],
              ["add", ADD_ON_WORDS.tab],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`wrapup-tab-${key}`}
              aria-selected={tab === key}
              aria-controls={`wrapup-panel-${key}`}
              onClick={() => setTab(key)}
              className={cn(
                "inline-flex min-h-11 items-center justify-center rounded-[5px] px-3 text-base font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                tab === key ? "bg-navy text-white" : "text-foreground hover:bg-muted",
              )}
              data-testid={`wrapup-tab-${key}`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "install" ? (
          <div id="wrapup-panel-install" role="tabpanel" aria-labelledby="wrapup-tab-install" className="contents">
            <YourInstall token={token} view={view} wrapup={wrapup} invoice={invoice} agreed={agreed} laptopPicture={laptopPicture} />
          </div>
        ) : (
          <div id="wrapup-panel-add" role="tabpanel" aria-labelledby="wrapup-tab-add" className="contents">
            <AddMore token={token} view={view} wrapup={wrapup} />
          </div>
        )}
      </main>

      <div className="print:hidden">
        <BookBar
          callHref={phoneHref(view.company.phone, "tel")}
          textHref={textHref}
          canBook={false}
          booked={false}
          update={false}
          sending={false}
          slow={false}
          error={null}
          onBook={() => undefined}
        />
      </div>

      {/* Print prints the invoice alone, the same as the PDF. */}
      {invoice ? <PrintInvoice invoice={invoice} /> : null}
    </>
  );
}

// ---------------------------------------------------------------- Your install

function YourInstall({
  token,
  view,
  wrapup,
  invoice,
  agreed,
  laptopPicture,
}: {
  token: string;
  view: View;
  wrapup: LinkWrapup;
  invoice: Invoice | null;
  agreed: ReturnType<typeof offerChoice>;
  laptopPicture: boolean;
}) {
  const { quote, words } = view;
  const paid = wrapup.invoice.paidOn !== null;
  const name = agreed ? customerChoice(agreed.name) : null;
  return (
    <>
      <div className={laptopPicture ? LAPTOP_TOP : "contents"} data-testid="laptop-top">
        {agreed && laptopPicture ? (
          <div className={cn(AREA.pic, "lg:px-5")}>
            <OptionPicture pictures={view.pictures} offerId={agreed.offer.id} name={name ?? agreed.name} caption={null} />
          </div>
        ) : null}
        <section aria-labelledby="quote-for" className={cn("flex flex-col px-5 pt-6 lg:pt-10", laptopPicture && AREA.head)}>
          <Greeting firstName={view.firstName} text={view.firstName.trim() ? `Thank you, ${view.firstName.trim()}` : "Thank you"} />
          {agreed ? (
            <div className="mt-3 flex flex-col gap-1" data-testid="wrapup-package">
              <p className="text-base font-semibold text-pretty">Your {name}</p>
              {agreed.offer.description?.trim() ? <p className="text-base text-pretty text-muted-foreground">{agreed.offer.description.trim()}</p> : null}
            </div>
          ) : null}
          {agreed && !laptopPicture ? <OptionPicture pictures={view.pictures} offerId={agreed.offer.id} name={name ?? agreed.name} caption={null} /> : null}

          {/* The bill: the amount due, big, or paid in full. */}
          {invoice ? (
            <section aria-labelledby="wrapup-due-title" className="mt-8 rounded-md border border-navy px-5 py-4" data-testid="wrapup-due" data-paid={paid}>
              {paid && invoice.paidOn ? (
                <>
                  <h2 id="wrapup-due-title" className="flex items-center gap-2 text-xl font-bold">
                    <Check aria-hidden="true" className="size-5 text-navy" strokeWidth={2.5} />
                    Paid
                  </h2>
                  <p className="mt-1 text-lg font-semibold text-pretty" data-testid="wrapup-paid">
                    {paidLine(invoice.paidOn)}
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground" data-testid="wrapup-invoice-number">
                    Invoice {invoice.number}, {invoice.issuedOn}
                  </p>
                </>
              ) : (
                <>
                  <h2 id="wrapup-due-title" className="text-sm font-semibold text-muted-foreground">
                    Amount due
                  </h2>
                  <p className="mt-1 text-[2.75rem] leading-none font-bold tracking-tight tabular-nums lg:text-5xl" data-testid="wrapup-amount-due">
                    {invoice.total}
                  </p>
                  {invoice.terms ? (
                    <p className="mt-2 text-base font-semibold" data-testid="wrapup-terms">
                      {invoice.terms}
                    </p>
                  ) : null}
                  <p className="mt-1 text-sm text-muted-foreground" data-testid="wrapup-invoice-number">
                    Invoice {invoice.number}, {invoice.issuedOn}
                  </p>
                </>
              )}
              <div className="mt-4 flex flex-wrap gap-3">
                <a
                  href={`/q/${token}/invoice`}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex min-h-11 items-center gap-2 rounded-md bg-navy px-4 text-base font-semibold text-white outline-none hover:bg-navy/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  data-testid="wrapup-download"
                >
                  <Download aria-hidden="true" className="size-[1.125rem]" />
                  Download invoice
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-11 items-center gap-2 rounded-md border border-input bg-background px-4 text-base font-semibold outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  data-testid="wrapup-print"
                >
                  <Printer aria-hidden="true" className="size-[1.125rem]" />
                  Print
                </button>
              </div>
            </section>
          ) : null}

          {invoice && !paid && invoice.ways.length > 0 ? (
            <section aria-labelledby="wrapup-pay-title" className="mt-8" data-testid="wrapup-how-to-pay">
              <h2 id="wrapup-pay-title" className="text-xl font-bold">
                How to pay
              </h2>
              <ul className="mt-3 flex flex-col divide-y rounded-md border">
                {invoice.ways.map((way) => (
                  <li key={way.kind} className="flex flex-col gap-0.5 px-4 py-3" data-testid="wrapup-pay-way" data-way={way.kind}>
                    <span className="font-semibold">{way.title}</span>
                    <span className="text-base text-pretty text-muted-foreground">{way.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </section>

        {agreed ? (
          <section aria-labelledby="wrapup-installed" className={cn("mt-10 px-5", laptopPicture && cn(AREA.opts, "lg:mt-8"))}>
            <h2 id="wrapup-installed" className="text-xl font-bold text-pretty" data-testid="wrapup-installed">
              What was installed
            </h2>
            <InstalledLines lines={agreed.totals.lines} subtotal={agreed.totals.subtotal} gst={agreed.totals.gst} total={agreed.totals.total} gstEnabled={quote.gstEnabled} />
          </section>
        ) : null}
      </div>

      <div className={LAPTOP_BELOW} data-testid="laptop-below">
        <section aria-labelledby="wrapup-warranty" className="mt-10 px-5" data-testid="wrapup-warranty">
          <h2 id="wrapup-warranty" className="text-xl font-bold">
            Your warranty
          </h2>
          <p className="mt-2 text-base font-semibold text-pretty" data-testid="wrapup-warranty-start">
            Your 10-year warranty started on {formatFullDate(wrapup.installedOn)}.
          </p>
        </section>
        <div className="mt-4 flex flex-col border-t">
          <Warranty warranty={view.warranty} serviceCallFee={view.serviceCallFee} />
        </div>
        <LinkDocuments documents={view.documents} title={words.link_docs_title} />
        <Footer company={view.company} />
      </div>
    </>
  );
}

// The same breakdown as the quote (round 18's lines, one per track with its
// areas a tap away), ending on the bill's total: with GST on, the subtotal,
// the GST and the total, since this is what they pay.
function InstalledLines({ lines, subtotal, gst, total, gstEnabled }: { lines: QuoteLine[]; subtotal: number; gst: number; total: number; gstEnabled: boolean }) {
  return (
    <dl className="mt-4 flex flex-col border-t" data-testid="quote-lines">
      {lines.map((line, at) => (
        <div key={`${line.label}#${at}`} className="quote-row" data-shown="true" data-line={line.label}>
          <div>
            {line.areas ? (
              <TrackLine
                label={line.label}
                detail={line.detail}
                amount={lineAmount(line.amount)}
                areas={line.areas.map((area) => ({ label: area.label, detail: area.detail, amount: lineAmount(area.amount) }))}
                rowClassName="border-b py-1"
                detailClassName="text-sm text-muted-foreground"
              />
            ) : (
              <LineRow label={line.label} detail={line.detail} amount={lineAmount(line.amount)} />
            )}
          </div>
        </div>
      ))}
      {gstEnabled ? (
        <>
          <SumRow label="Subtotal" amount={formatMoney(subtotal)} testId="line-subtotal" />
          <SumRow label="GST" amount={formatMoney(gst)} testId="line-gst" />
        </>
      ) : null}
      <div className="flex items-baseline justify-between gap-4 border-t border-navy py-3" data-testid="line-total">
        <dt className="text-lg font-bold">Total</dt>
        <dd className="shrink-0 text-2xl font-bold tabular-nums">{formatMoney(gstEnabled ? total : subtotal)}</dd>
      </div>
    </dl>
  );
}

// ---------------------------------------------------------------- Add more

function AddMore({ token, view, wrapup }: { token: string; view: View; wrapup: LinkWrapup }) {
  const { quote } = view;
  const lines = addOnLines(quote, wrapup.prices);
  const [picked, setPicked] = useState<Set<number>>(() => new Set());
  const [sent, setSent] = useState<"no" | "yes" | "preview">("no");
  const [error, setError] = useState<string | null>(null);
  const [sending, startSending] = useTransition();
  const total = addOnTotal(quote, lines, picked, wrapup.prices);

  if (lines.length === 0) {
    return (
      <section aria-labelledby="wrapup-full" className="flex flex-col px-5 pt-8" data-testid="wrapup-full">
        <h2 id="wrapup-full" className="text-2xl font-bold text-balance">
          {ADD_ON_WORDS.full}
        </h2>
        <p className="mt-2 text-base text-pretty text-muted-foreground">{ADD_ON_WORDS.fullText}</p>
        <ContactButtons company={view.company} email={false} className="mt-6" />
      </section>
    );
  }

  function toggle(position: number) {
    setPicked((before) => {
      const next = new Set(before);
      if (next.has(position)) next.delete(position);
      else next.add(position);
      return next;
    });
    setSent("no");
    setError(null);
  }

  function ask() {
    if (picked.size === 0 || sending) return;
    setError(null);
    startSending(async () => {
      try {
        const result = await askAddOn(token, [...picked].sort((a, b) => a - b));
        if (!result.ok) {
          setError(result.message);
          return;
        }
        setSent(result.preview ? "preview" : "yes");
      } catch {
        setError(ADD_ON_WORDS.failedWords);
      }
    });
  }

  return (
    <section aria-labelledby="wrapup-add-title" className="flex flex-col px-5 pt-8" data-testid="wrapup-add">
      <h2 id="wrapup-add-title" className="text-xl font-bold text-pretty">
        {ADD_ON_WORDS.title}
      </h2>
      <p className="mt-2 text-base text-pretty text-muted-foreground">{ADD_ON_WORDS.lead}</p>
      <ul className="mt-4 flex flex-col divide-y rounded-md border" data-testid="add-on-lines">
        {lines.map((line) => {
          const on = picked.has(line.position);
          return (
            <li key={line.position} data-testid="add-on-line" data-position={line.position} data-picked={on}>
              <label
                className={cn(
                  "flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3",
                  "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-inset",
                  on && "bg-muted",
                )}
              >
                <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(line.position)} disabled={sending} />
                <span
                  aria-hidden="true"
                  className={cn("flex size-6 shrink-0 items-center justify-center rounded-sm border-2 transition-colors", on ? "border-navy bg-navy" : "border-input bg-background")}
                >
                  {on ? <Check className="size-4 text-white" strokeWidth={3} /> : null}
                </span>
                <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                  <span className="font-semibold text-pretty" data-testid="add-on-name">
                    {line.name}
                  </span>
                  <span className="shrink-0 text-right text-base tabular-nums" data-testid="add-on-price">
                    {line.feet} ft, {formatMoney(line.amount)}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {total ? (
        <dl className="mt-4 flex flex-col border-t" data-testid="add-on-total-box">
          {total.upperAccess !== null ? <LineRow label={ADD_ON_WORDS.upperAccess} amount={formatMoney(total.upperAccess)} /> : null}
          <div className="flex items-baseline justify-between gap-4 border-t border-navy py-3">
            <dt className="text-lg font-bold">Add-on total</dt>
            <dd className="shrink-0 text-2xl font-bold tabular-nums" data-testid="add-on-total">
              {addOnTotalWords(total, quote.gstEnabled)}
            </dd>
          </div>
        </dl>
      ) : null}
      <p className="mt-4 text-base font-semibold text-pretty" data-testid="add-on-confirmed">
        {ADD_ON_WORDS.confirmed}
      </p>
      <button
        type="button"
        onClick={ask}
        disabled={picked.size === 0 || sending || sent !== "no"}
        aria-busy={sending}
        className="mt-4 inline-flex min-h-12 items-center justify-center gap-2 rounded-md bg-navy px-4 text-base font-semibold text-white outline-none hover:bg-navy/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
        data-testid="add-on-ask"
      >
        {sending ? (
          <>
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Sending
          </>
        ) : (
          ADD_ON_WORDS.ask
        )}
      </button>
      {sent !== "no" ? (
        <p role="status" className="mt-3 text-base font-semibold text-pretty" data-testid="add-on-sent">
          {sent === "preview" ? ADD_ON_WORDS.preview : ADD_ON_WORDS.asked}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-base font-semibold text-pretty text-destructive" data-testid="add-on-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------- Print

// The invoice as a printed page: the same facts as the PDF, shown only when
// the page prints (the rest of the page hides then).
function PrintInvoice({ invoice }: { invoice: Invoice }) {
  return (
    <div className="hidden print:block" data-testid="wrapup-print-sheet" aria-hidden="true">
      <div className="mx-auto max-w-[7.5in] px-2 py-4 text-[11pt] leading-snug text-navy">
        <div className="flex items-start justify-between gap-6">
          <Logo tone="dark" className="h-10" />
          <div className="text-right">
            <p className="text-xl font-bold">Invoice {invoice.number}</p>
            <p>{invoice.issuedOn}</p>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-6">
          <div>
            <p className="text-xs font-bold tracking-wide uppercase text-muted-foreground">Billed to</p>
            {invoice.billedTo.name ? <p className="font-semibold">{invoice.billedTo.name}</p> : null}
            {invoice.billedTo.address ? <p>{invoice.billedTo.address}</p> : null}
          </div>
          <div className="text-right">
            <p className="text-xs font-bold tracking-wide uppercase text-muted-foreground">From</p>
            <p className="font-semibold">{invoice.company.name}</p>
            <p>{invoice.company.address}</p>
            <p>{invoice.company.phone}</p>
            <p>{invoice.company.email}</p>
            {invoice.gstNumber ? <p>GST {invoice.gstNumber}</p> : null}
          </div>
        </div>
        <p className="mt-6 font-semibold">{invoice.packageName}</p>
        {invoice.packageDescription ? <p className="text-muted-foreground">{invoice.packageDescription}</p> : null}
        <table className="mt-3 w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-navy text-xs uppercase tracking-wide">
              <th className="py-1.5 pr-2 font-bold">Item</th>
              <th className="py-1.5 pr-2 text-right font-bold">Qty</th>
              <th className="py-1.5 pr-2 text-right font-bold">Price</th>
              <th className="py-1.5 text-right font-bold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {invoice.items.map((item, at) => (
              <tr key={at} className="border-b border-border align-top">
                <td className="py-1.5 pr-2">
                  {item.description}
                  {item.detail ? <span className="block text-[9.5pt] text-muted-foreground">{item.detail}</span> : null}
                </td>
                <td className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">{item.quantity}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">{item.price}</td>
                <td className="py-1.5 text-right font-semibold tabular-nums whitespace-nowrap">{item.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ml-auto mt-3 w-64">
          {invoice.gst ? (
            <>
              <div className="flex justify-between py-0.5">
                <span>Subtotal</span>
                <span className="tabular-nums">{invoice.subtotal}</span>
              </div>
              <div className="flex justify-between py-0.5">
                <span>GST</span>
                <span className="tabular-nums">{invoice.gst}</span>
              </div>
            </>
          ) : null}
          <div className="flex justify-between border-t border-navy py-1 text-lg font-bold">
            <span>{invoice.paidOn ? "Total" : "Amount due"}</span>
            <span className="tabular-nums">{invoice.total}</span>
          </div>
        </div>
        {invoice.paidOn ? (
          <p className="mt-6 text-lg font-bold">{paidLine(invoice.paidOn)}</p>
        ) : (
          <div className="mt-6">
            {invoice.terms ? <p className="font-semibold">{invoice.terms}</p> : null}
            {invoice.ways.length > 0 ? (
              <>
                <p className="mt-3 font-bold">How to pay</p>
                <ul className="mt-1 flex flex-col gap-1">
                  {invoice.ways.map((way) => (
                    <li key={way.kind}>
                      <span className="font-semibold">{way.title}: </span>
                      {way.text}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        )}
        <p className="mt-6 text-[9.5pt] text-muted-foreground">Your 10-year warranty started on {invoice.warrantyStart}. Thank you for choosing {thanksName(invoice.company.name)}.</p>
      </div>
    </div>
  );
}
