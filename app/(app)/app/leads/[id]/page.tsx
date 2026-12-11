import { ChevronLeft, Mail, MapPin, MessageSquare, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { z } from "zod";
import { ClearLeadDraft } from "@/components/leads/clear-lead-draft";
import { LeadPosition } from "@/components/leads/lead-position";
import { NoteForm } from "@/components/leads/note-form";
import { MeetingCard } from "@/components/schedule/meeting-card";
import { PhotoPicker } from "@/components/leads/photo-picker";
import { PhotoSlots } from "@/components/leads/photo-slots";
import { SoffitCode } from "@/components/leads/soffit-code";
import { AtAGlance, GlanceRow } from "@/components/leads/at-a-glance";
import { invoiceGlance } from "@/lib/quotes/invoice";
import { LeadStatusPanel } from "@/components/leads/lead-status-panel";
import { TrackColourForm } from "@/components/leads/track-colour-form";
import { BookLeadButton, OpenBookingSheet } from "@/components/booking/book-buttons";
import { MockupsCard } from "@/components/leads/mockups-card";
import { QuoteCard, type QuoteCardProps } from "@/components/quote-link/quote-card";
import { LinkExtrasCard } from "@/components/leads/link-extras-card";
import { DeleteLead, type DeleteState } from "@/components/leads/delete-lead";
import { loadLinkExtras } from "@/lib/quote-link/link-extras-data";
import { QuoteOutcome } from "@/components/quotes/quote-outcome";
import { QuoteEditorCard } from "@/components/quotes/quote-editor/quote-editor-sheet";
import { ScrollToHash } from "@/components/scroll-to-hash";
import { ToBeCompleted } from "@/components/to-finish/to-be-completed";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireProfile } from "@/lib/auth/profile";
import { leadAnswerList, type PhotoSlot } from "@/lib/leads/door";
import { completenessLabel, NOTE_KEYS, NOTE_LABELS } from "@/lib/leads/questions";
import { lostReasons, namesById } from "@/lib/leads/queries";
import { formatMeetingTime, isLive, positionSourceText, sentence, timePhrase } from "@/lib/schedule/meetings";
import { meetingsForLead } from "@/lib/schedule/queries";
import {
  HOT_BUTTONS_LABEL,
  hotButtonsLabel,
  SETTER_READ_LABEL,
  setterReadLabel,
} from "@/lib/leads/extras";
import {
  HOUSE_TYPE_OPTIONS,
  labelFor,
  leadName,
  SOURCE_OPTIONS,
  STATUS_LABELS,
  statusChoices,
} from "@/lib/leads/status";
import {
  leadTrackColour,
  needsPowderCoating,
  sortTrackColours,
  trackColourText,
} from "@/lib/leads/track-colour";
import { soffitCodeBlocks, soffitCodes, trackFormKey } from "@/lib/leads/soffit-code";
import { describeEvent, isCustomerEvent } from "@/lib/leads/timeline";
import { runsFromJson } from "@/lib/quotes/outcome-card";
import type { Json } from "@/types/database";
import { revisionTimelineLine } from "@/lib/quotes/revise";
import { formatPhone } from "@/lib/phone";
import { PHOTO_BUCKET } from "@/lib/photos";
import { createClient } from "@/lib/supabase/server";
import { maySeeContact, NO_CONTACT } from "@/lib/leads/contact-rules";
import { contactFor } from "@/lib/leads/contacts";
import { NO_NOTES, notesFor } from "@/lib/leads/notes";
import { LEAD_FIELDS } from "@/lib/leads/fields";
import { guidedPhotoCount, toFinish } from "@/lib/leads/to-finish";
import { calgaryToday, formatDate, formatDateTime, formatDay, requestTime } from "@/lib/time";
import { canPickStatus, linkOpenedLine, statusOptions } from "@/lib/leads/glance";
import { everyoneDecidingLine, everyoneDecidingOf } from "@/lib/meetings/everyone-deciding";
import { navigateUrl } from "@/lib/schedule/distance";
import { screenTotal, totalFeet } from "@/lib/pricing";
import { quoteBaseUrl, requestOrigin } from "@/lib/quote-link/server";
import { loadQuoteOutcome } from "./quote-outcome-data";
import { InstallDayGlance } from "@/components/installs/install-day-sheet";
import { ownerPickDays } from "@/lib/installs/owner-days";
import { loadQuoteEditor } from "@/lib/quotes/editor-data";
import { loadLeadMockupRows, signLeadMockups } from "@/lib/leads/mockups";
import {
  FALLBACK_COMPANY,
  offerChoice,
  optionName,
  parseCustomerQuote,
  priceSelection,
  quoteFromRow,
  quoteLinkUrl,
} from "@/lib/quote-link/view";

export const metadata: Metadata = {
  title: "Lead",
};

export default async function LeadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ photos?: string | string[]; booked?: string; moved?: string; book?: string; from?: string }>;
}) {
  const me = await requireProfile();
  const { id } = await params;
  const { photos: photosParam, booked: bookedParam, moved: movedParam, book: bookParam, from: fromParam } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createClient();
  const isOwner = me.role === "owner";
  // Speed (round 13, Keenan, 2026-11-11). The page used to ask the database
  // one thing after another, about eleven trips deep. Now everything that
  // needs only the lead's id goes out at once, with the lead itself, and
  // what needs the lead's own row goes out together right after. Nothing
  // more is read than before, and the same rules decide what is shown: the
  // owner's cards only for the owner (never under View as), the contact
  // and the notes only on the viewer's own leads.
  const [
    { data: row },
    { data: photoRows },
    { data: eventRows },
    reasons,
    { data: colourRows },
    meetingRows,
    { data: outcomeSettings },
    quoteEditor,
    mockupRows,
    ownerRal,
    cardRows,
    linkExtras,
    revisionRows,
    deleteCheck,
  ] = await Promise.all([
    supabase.from("leads").select(LEAD_FIELDS).eq("id", id).maybeSingle(),
    supabase.from("lead_photos").select("id, storage_path, slot").eq("lead_id", id).order("created_at"),
    supabase
      .from("lead_events")
      .select("id, type, from_status, to_status, payload, actor_id, created_at")
      .eq("lead_id", id)
      .order("created_at", { ascending: false })
      .limit(200),
    lostReasons(supabase),
    supabase.from("track_colours").select("id, name, ral_code, sort_order, active"),
    meetingsForLead(supabase, id),
    isOwner
      ? supabase.from("settings").select("not_qualified_reasons, company").eq("id", 1).maybeSingle()
      : Promise.resolve({ data: null }),
    // Round 9: the quote editor's quote and prices, the same meeting mode
    // opens. Round 10: the Mockups section. The owner's only.
    isOwner ? loadQuoteEditor(supabase, id) : Promise.resolve(null),
    isOwner ? loadLeadMockupRows(supabase, id) : Promise.resolve(null),
    // The owner gets the whole RAL Classic list, to name a custom number
    // as he types it.
    isOwner ? supabase.from("ral_classic_colours").select("code, name") : Promise.resolve(null),
    // The customer's link card reads the latest quote and the newest link.
    isOwner ? quoteCardRows(supabase, id) : Promise.resolve(null),
    // Take 3: what their link shows besides the quote (documents, the
    // agreement and its signings). The owner's only.
    isOwner ? loadLinkExtras(supabase, id) : Promise.resolve(null),
    // Round 18: changes to the quote after the yes, with the old and new
    // totals, on the timeline. Owner only (quote_revisions), never a
    // setter's or View as's.
    isOwner
      ? supabase
          .from("quote_revisions")
          .select("id, revised_at, revised_by, total_before, total_after, changes")
          .eq("lead_id", id)
          .order("revised_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: null }),
    // Round 20: whether Delete lead is open to Keenan, and what it would
    // cancel. The owner's only, never under View as.
    isOwner ? supabase.rpc("lead_delete_check", { p_lead: id }) : Promise.resolve({ data: null }),
  ]);
  if (!row) notFound();
  // Contact privacy (2026-11-04): the phone and email only on the viewer's
  // own leads, or every lead for Keenan; View as shows the viewed setter's.
  const contactShown = maySeeContact(me, row);
  const canEdit = isOwner || row.created_by === me.id || row.assigned_to === me.id;
  // Round 19: the timeline names a customer's own build by its lines, from
  // the quote's runs (Keenan's view only; a setter never reads the quote).
  const timelineRuns = quoteEditor?.draft ? runsFromJson(quoteEditor.draft.runs as Json) : null;
  // Notes on the timeline: the lead's setter and Keenan only (round 6). The
  // database keeps them from other setters; View as, reading with Keenan's
  // session, drops them here for the person viewed.
  const events = (eventRows ?? []).filter((event) => contactShown || event.type !== "note");
  const timelineNotes = events.filter((event) => event.type === "note");
  // Round 18: the timeline with the quote's changes after the yes (owner
  // only), newest first.
  const timeline: ({ kind: "event"; at: string; event: (typeof events)[number] } | { kind: "revision"; at: string; revision: NonNullable<typeof revisionRows.data>[number] })[] = [
    ...events.map((event) => ({ kind: "event" as const, at: event.created_at, event })),
    ...(revisionRows.data ?? []).map((revision) => ({ kind: "revision" as const, at: revision.revised_at, revision })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  // Track colour and the soffit colour code. The owner gets the whole RAL
  // Classic list (asked for above), and so does the lead's own setter, to
  // name the soffit's code as they type it (2026-11-09); everyone else only
  // the names shown.
  const colours = sortTrackColours(colourRows ?? []);
  const colourById = new Map(colours.map((colour) => [colour.id, colour]));
  const listColour = row.track_colour_id ? colourById.get(row.track_colour_id) : undefined;
  const ralCodes = [row.track_ral_code, listColour?.ral_code, ...soffitCodes(row)].filter((code): code is string => Boolean(code));
  const ralQuery = () => supabase.from("ral_classic_colours").select("code, name");
  const paths = (photoRows ?? []).map((photo) => photo.storage_path);

  // The second round: what needs the lead's own row. Round 6: the notes
  // follow the contact's rule, from lead_notes. The quote's customer link
  // and its outcome (round 8) are the owner's only.
  const [contact, leadNotes, sessionResult, quoteCardBare, quoteOutcome, ralResult, signedResult, names, mockupData, installDays] = await Promise.all([
    contactShown ? contactFor(supabase, me, row.id) : NO_CONTACT,
    contactShown ? notesFor(supabase, me, row.id) : NO_NOTES,
    row.knock_session_id
      ? supabase.from("knock_sessions").select("neighbourhood").eq("id", row.knock_session_id).maybeSingle()
      : Promise.resolve({ data: null }),
    isOwner && cardRows ? loadQuoteCard(supabase, row, outcomeSettings?.company ?? null, cardRows) : null,
    isOwner ? loadQuoteOutcome(supabase, row) : null,
    isOwner && ownerRal ? ownerRal : canEdit ? ralQuery() : ralCodes.length > 0 ? ralQuery().in("code", ralCodes) : { data: [] },
    paths.length > 0 ? supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600) : null,
    namesById(supabase, [
      row.created_by,
      row.assigned_to,
      ...events.map((event) => event.actor_id),
      ...meetingRows.flatMap((meeting) => [meeting.setter_id, meeting.booked_by, meeting.outcome_by]),
    ]),
    // The mockups' pictures, signed alongside the lead's photos.
    mockupRows ? signLeadMockups(supabase, mockupRows) : null,
    // Round 23: Keenan's open install days, for changing this lead's day.
    isOwner ? ownerPickDays(supabase, row.id, calgaryToday()) : null,
  ]);
  const lead = { ...row, ...contact, notes: leadNotes.notes };
  // The customer's own number, for texting the link, comes with the contact.
  const quoteCard = quoteCardBare ? { ...quoteCardBare, customerPhone: lead.phone, installOn: lead.install_on, installed: lead.status === "installed" } : null;
  const meetings = meetingRows.map((meeting) => ({ ...meeting, lead }));
  const liveMeeting = meetings.find((meeting) => isLive(meeting.status));
  const canBook = canEdit && (lead.status === "new" || lead.status === "follow_up") && !liveMeeting;
  const justBooked = bookedParam ? meetings.find((meeting) => meeting.id === bookedParam) : undefined;


  const ralRows = ralResult.data;
  const ralNames = new Map((ralRows ?? []).map((row) => [row.code, row.name]));
  const trackColour = leadTrackColour(lead, colourById, ralNames);
  const trackOptions = colours
    .filter((colour) => colour.active || colour.id === lead.track_colour_id)
    .map((colour) => ({ value: colour.id, label: colour.active ? colour.name : `${colour.name} (retired)` }));


  const signed = signedResult?.data ?? [];
  const urlByPath = new Map(
    signed.flatMap((item) => (item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : [])),
  );
  const slotUrls: Partial<Record<PhotoSlot, string>> = {};
  const extraUrls: string[] = [];
  for (const photo of photoRows ?? []) {
    const url = urlByPath.get(photo.storage_path);
    if (!url) continue;
    if (photo.slot) slotUrls[photo.slot] = url;
    else extraUrls.push(url);
  }
  // The soffit's code and colour book photo, one of each per soffit colour.
  const soffitBlocks = soffitCodeBlocks(lead, { isOwner, colours, ralNames, photoUrls: slotUrls });
  // A soffit that is no longer split keeps its second colour book photo,
  // shown with the extras so it never goes out of sight.
  if (!lead.soffit_colour_2 && slotUrls.soffit_book_2) extraUrls.push(slotUrls.soffit_book_2);
  const owner = names.get(lead.created_by) ?? "someone";
  const choices = canEdit ? statusChoices(me.role, lead.status) : [];
  // Round 8 (2026-11-09): on a Sold or Installed lead with an accepted
  // quote, the status comes from the quote's outcome card, so the status
  // menu gives way to a pointer to it.
  const statusFromOutcome =
    quoteOutcome !== null &&
    quoteOutcome.quote.status === "accepted" &&
    (lead.status === "sold" || lead.status === "installed");
  const session = sessionResult.data;
  const today = calgaryToday();
  const followUp = lead.status === "follow_up" && lead.follow_up_on ? lead.follow_up_on : null;

  // Under the status in At a glance (round 21): that Keenan takes it from
  // here, for a setter whose lead has moved past their steps.
  const laterLine =
    choices.length === 0 && !["new", "follow_up", "meeting_booked", "lost"].includes(lead.status)
      ? `This lead is at ${STATUS_LABELS[lead.status]}. Keenan takes it from here.`
      : null;
  // Book now, finish later (Keenan, 2026-11-10): what's still missing on
  // the lead, for whoever can edit it, each item a tap from its field. The
  // photos are done with all three guided photos, or once a booking says
  // why they were skipped. Never the phone itself: phone_saved answers.
  const stillToDo = canEdit
    ? toFinish(
        lead,
        {
          guided: guidedPhotoCount((photoRows ?? []).map((photo) => photo.slot)),
          skipped: meetings.some((meeting) => meeting.photos_skipped !== null),
        },
        "lead",
      )
    : [];

  // Keenan's three quote cards: the quote, the customer's link and the
  // outcome. Round 13 (Keenan, 2026-11-11): once the lead has a quote they
  // come first, right under the name, above the meetings, the mockups, the
  // details and the photos, because after a meeting they are what he came
  // for. Before there is a quote the page keeps its order, with the empty
  // Quote card after the mockups.
  const quoteFirst = isOwner && quoteOutcome !== null;
  const deleteState = isOwner ? deleteStateFrom(deleteCheck.data, row.status) : null;

  // Round 21 (Keenan, 2026-11-15): At a glance, each line only when it
  // applies. The quote, their link and the site visit are Keenan's only.
  const statusOptionList = statusOptions(me.role, lead.status);
  const quoteGlance = ((): { text: string; note: string | null; accepted: boolean } | null => {
    if (!isOwner) return null;
    const outcome = quoteOutcome?.quote;
    if (outcome?.status === "accepted") {
      const label = outcome.option?.label ?? "The quote";
      const total = quoteOutcome?.options.find((option) => option.label === label)?.total ?? null;
      return { text: total ? `${label}, ${total}` : label, note: "Accepted", accepted: true };
    }
    if (outcome?.status === "declined") return { text: "Declined", note: null, accepted: false };
    if (outcome?.status === "cancelled") return { text: "Cancelled after the yes", note: null, accepted: false };
    if (!quoteCard?.quote) return null;
    const link = quoteCard.link;
    if (!link) return { text: "Not sent yet", note: null, accepted: false };
    if (link.booked) {
      return { text: link.booked.total ? `${link.booked.option}, ${link.booked.total}` : link.booked.option, note: "Booked on their link, not accepted yet", accepted: false };
    }
    if (link.looking) return { text: `${link.looking.option}, ${link.looking.total}`, note: "Looking at it on their link", accepted: false };
    return { text: "Sent, nothing picked yet", note: null, accepted: false };
  })();
  const linkGlance = isOwner && quoteCard?.link
    ? quoteCard.link.live
      ? { text: linkOpenedLine(quoteCard.link.views, quoteCard.link.lastViewedAt, today), opened: quoteCard.link.views > 0 }
      : { text: "Turned off", opened: false }
    : null;
  const visit = isOwner ? quoteOutcome?.siteVisit : null;
  const siteVisitGlance = visit?.on ? (visit.doneAt ? `Done, ${formatDay(visit.on)}` : formatDay(visit.on)) : null;
  // Round 23: the install day shows from the moment it's picked (at the
  // meeting, on their link or by Keenan), not only once Sold; Keenan can
  // change it any time, or add one once the lead has a quote.
  const installedGlance = lead.status === "installed" && lead.installed_at ? `Installed ${formatDate(lead.installed_at)}` : null;
  const invoiceGlanceRow = isOwner && quoteOutcome?.invoice ? invoiceGlance(quoteOutcome.invoice) : null;
  const installDayShown = !installedGlance && lead.status !== "lost" && (lead.install_on !== null || (isOwner && quoteOutcome !== null));
  const everyoneGlance = liveMeeting ? everyoneDecidingLine(everyoneDecidingOf(liveMeeting.everyone_deciding)) : null;
  const quoteCards = (
    <>
      {quoteEditor ? (
        <QuoteEditorCard
          leadId={lead.id}
          leadName={leadName(lead)}
          context={{
            pricing: quoteEditor.pricing,
            today: quoteEditor.today,
            lead: { colourKind: trackColour.kind, colourText: trackColourText(trackColour) },
          }}
          draft={quoteEditor.draft}
          mockups={mockupData?.mockups ?? []}
          userId={me.id}
        />
      ) : null}
      {quoteCard ? <QuoteCard {...quoteCard} /> : null}
      {linkExtras ? <LinkExtrasCard data={linkExtras} /> : null}
      {quoteOutcome ? (
        <QuoteOutcome
          {...quoteOutcome}
          installDays={installDays ?? []}
          track={{
            set: trackColour.kind !== "none",
            text: trackColourText(trackColour),
            options: trackOptions,
            current: { choice: lead.track_ral_code ? "custom" : lead.track_colour_id, ralCode: lead.track_ral_code },
            ralNames: Object.fromEntries(ralNames),
          }}
          today={today}
        />
      ) : null}
    </>
  );

  return (
    <div
      // Round 21 (Keenan, 2026-11-15): tighter, even spacing between and
      // inside every card on the lead page.
      className="flex flex-col gap-4 [&_[data-slot=card-content]]:px-4 [&_[data-slot=card-header]]:px-4 [&_[data-slot=card-title]]:text-lg [&_[data-slot=card]]:gap-3 [&_[data-slot=card]]:py-4 sm:[&_[data-slot=card-content]]:px-5 sm:[&_[data-slot=card-header]]:px-5"
      data-testid="lead-page"
    >
      <Link
        href="/app/leads"
        className="-mb-2 inline-flex min-h-11 w-fit items-center gap-1 text-sm font-semibold text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        Leads
      </Link>

      {/* Round 21 (Keenan, 2026-11-15): the top in two columns on an iPad or
          laptop: who and how to reach them on the left, At a glance on the
          right. On a phone the two stack in the same order. */}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:items-start lg:grid-cols-[minmax(0,1fr)_24rem]" data-testid="lead-top">
        <div className="flex min-w-0 flex-col gap-1">
          {/* The address sits right under the name (Keenan, 2026-11-10). A
              name or an address still to come reads as itself, a step
              quieter. */}
          <h1 className={lead.name_to_come ? "text-2xl font-bold text-muted-foreground" : "text-2xl font-bold"}>{leadName(lead)}</h1>
          <p className="text-base text-pretty" data-testid="lead-address-top">
            {lead.address_to_come && lead.lat === null ? (
              <span className="text-muted-foreground">{lead.address_line}</span>
            ) : (
              <a
                href={navigateUrl(lead)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 underline-offset-4 hover:underline"
                aria-label={`Directions to ${lead.address_line}`}
              >
                <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span>
                  <span className={lead.address_to_come ? "text-muted-foreground" : "font-semibold"}>{lead.address_line}</span>
                  {lead.neighbourhood ? <span className="text-muted-foreground">, {lead.neighbourhood}</span> : null}
                </span>
              </a>
            )}
          </p>
          {lead.lat === null ? (
            <div className="flex flex-col gap-1 text-sm text-muted-foreground">
              <p className="text-pretty">No map position yet.{canEdit ? " Pick the address from the suggestions in Edit lead." : ""}</p>
              {canEdit ? <LeadPosition leadId={lead.id} /> : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground" data-testid="position-source">
              Map position: {positionSourceText(lead.position_source, lead.position_accuracy_m)}.
            </p>
          )}
          {contactShown ? (
            <>
              {lead.phone ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="lead-phone">
                  <span className="text-base font-semibold tabular-nums">{formatPhone(lead.phone)}</span>
                  <span className="flex gap-2">
                    <Button asChild variant="outline" size="sm">
                      <a href={`tel:${lead.phone}`}>
                        <Phone aria-hidden="true" className="size-4" />
                        Call
                      </a>
                    </Button>
                    <Button asChild variant="outline" size="sm">
                      <a href={`sms:${lead.phone}`}>
                        <MessageSquare aria-hidden="true" className="size-4" />
                        Text
                      </a>
                    </Button>
                  </span>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No phone saved.</p>
              )}
              {lead.email ? (
                <a
                  href={`mailto:${lead.email}`}
                  className="inline-flex min-h-11 max-w-full items-center truncate font-semibold underline-offset-4 hover:underline"
                  data-testid="lead-email"
                >
                  <Mail aria-hidden="true" className="mr-1.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{lead.email}</span>
                </a>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-pretty text-muted-foreground" data-testid="contact-hidden">
              Phone and email show only to this lead&apos;s own setter.
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            Added by {lead.created_by === me.id ? "you" : owner} on {formatDate(lead.created_at)}
            {session ? `, while knocking in ${session.neighbourhood}` : ""}.{" "}
            <a href="#find-out" className="inline-flex min-h-11 items-center underline underline-offset-4" data-testid="completeness">
              {completenessLabel(lead)}
            </a>
          </p>
          {/* Gold only for the next step: Book a meeting. Edit is plain. */}
          {canBook || canEdit ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {canBook ? <BookLeadButton leadId={lead.id} className="w-full sm:w-fit" /> : null}
              {canEdit ? (
                <Button asChild variant="outline" className={canBook ? "w-full sm:w-fit" : "w-fit"}>
                  <Link href={`/app/leads/${lead.id}/edit`}>Edit lead</Link>
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        <AtAGlance>
          <LeadStatusPanel
            key={`${lead.updated_at}`}
            leadId={lead.id}
            stamp={lead.updated_at}
            current={lead.status}
            options={statusOptionList}
            canChange={canEdit && !statusFromOutcome && canPickStatus(statusOptionList, lead.status)}
            followUpOn={followUp}
            lostReason={lead.lost_reason}
            lostReasons={reasons}
            today={today}
            note={laterLine}
            fromOutcome={statusFromOutcome}
          />
          {liveMeeting ? (
            <GlanceRow label="Next meeting" testId="glance-meeting">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <a href="#meetings" className="inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline">
                  {sentence(timePhrase(liveMeeting.starts_at))}
                </a>
                {isOwner ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/meeting/${lead.id}#start`}>Start</Link>
                  </Button>
                ) : null}
              </div>
              <p className="text-muted-foreground">
                Booked by {liveMeeting.booked_by === me.id ? "you" : (names.get(liveMeeting.booked_by) ?? "someone")}
              </p>
            </GlanceRow>
          ) : null}
          {quoteGlance ? (
            <GlanceRow label="Quote" testId="glance-quote">
              <a href="#quote" className="inline-flex min-h-11 items-center font-semibold text-pretty underline-offset-4 hover:underline">
                {quoteGlance.text}
              </a>
              {quoteGlance.note ? <p className={quoteGlance.accepted ? "font-semibold" : "text-muted-foreground"}>{quoteGlance.note}</p> : null}
            </GlanceRow>
          ) : null}
          {linkGlance ? (
            <GlanceRow label="Their link" testId="glance-link">
              <p className={linkGlance.opened ? "font-semibold" : "text-muted-foreground"}>{linkGlance.text}</p>
            </GlanceRow>
          ) : null}
          {siteVisitGlance ? (
            <GlanceRow label="Site visit" testId="glance-site-visit">
              <a href="#quote-outcome" className="inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline">
                {siteVisitGlance}
              </a>
            </GlanceRow>
          ) : null}
          {installedGlance ? (
            <GlanceRow label="Install" testId="glance-install">
              <p className="font-semibold">{installedGlance}</p>
            </GlanceRow>
          ) : installDayShown ? (
            <GlanceRow label="Install day" testId="glance-install">
              <InstallDayGlance leadId={lead.id} day={lead.install_on} days={installDays} canChange={isOwner} />
            </GlanceRow>
          ) : null}
          {/* Round 24: the invoice, owner only (invoices is owner-read). */}
          {invoiceGlanceRow ? (
            <GlanceRow label="Invoice" testId="glance-invoice">
              <a
                href="#quote-outcome"
                className="inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
                data-paid={invoiceGlanceRow.paid}
              >
                {invoiceGlanceRow.text}
              </a>
            </GlanceRow>
          ) : null}
          {everyoneGlance ? (
            <GlanceRow label="Heads up" testId="glance-everyone">
              <a href="#find-out" className="inline-flex min-h-11 items-center font-semibold text-pretty underline-offset-4 hover:underline">
                {everyoneGlance}
              </a>
            </GlanceRow>
          ) : null}
          {stillToDo.length > 0 ? (
            <GlanceRow label="To finish" testId="glance-to-finish">
              <ToBeCompleted items={stillToDo} />
            </GlanceRow>
          ) : null}
        </AtAGlance>
      </div>

      {!canEdit ? (
        <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
          Read only. This is {owner}&apos;s lead.
        </p>
      ) : null}
      {justBooked ? (
        <p role="status" className="rounded-md border border-primary px-3 py-2 text-sm font-semibold" data-testid="booked-notice">
          {sentence(`Booked for ${formatMeetingTime(justBooked.starts_at)}`)} Confirm the time with the homeowner before you leave.
        </p>
      ) : null}
      {movedParam === "1" && liveMeeting ? (
        <p role="status" className="rounded-md border border-primary px-3 py-2 text-sm font-semibold">
          {sentence(`Moved to ${formatMeetingTime(liveMeeting.starts_at)}`)}
        </p>
      ) : null}
      {photosParam === "failed" ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          The lead saved, but its photos didn&apos;t attach. Add them again below.
        </p>
      ) : null}
      {canBook && bookParam === "1" ? <OpenBookingSheet leadId={lead.id} backToSession={fromParam === "session"} /> : null}
      {(bookParam === "1" || photosParam === "failed") && lead.created_by === me.id ? <ClearLeadDraft userId={me.id} /> : null}

      {quoteFirst ? quoteCards : null}

      {meetings.length > 0 ? (
        <section id="meetings" data-testid="lead-meetings" aria-labelledby="lead-meetings-heading" className="flex scroll-mt-36 flex-col gap-3">
          <h2 id="lead-meetings-heading" className="text-lg font-bold">
            Meetings
          </h2>
          {meetings.map((meeting) => (
            <MeetingCard
              key={meeting.id}
              meeting={meeting}
              names={names}
              now={requestTime()}
              canChange={canEdit}
              isOwner={isOwner}
              reasons={outcomeSettings?.not_qualified_reasons ?? []}
              showLead={false}
              viewerId={me.id}
            />
          ))}
        </section>
      ) : null}

      {mockupData ? <MockupsCard leadId={lead.id} userId={me.id} {...mockupData} /> : null}
      {quoteFirst ? null : quoteCards}
      <ScrollToHash />

      {/* Round 21: short cards side by side on a wide screen. */}
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <Card id="find-out" className="scroll-mt-36">
          <CardHeader>
            <CardTitle>Find out</CardTitle>
            <CardDescription>{completenessLabel(lead)}. Not collected doesn&apos;t count.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]" data-testid="find-out-answers">
              {leadAnswerList(lead).map((item) => (
                <Fragment key={item.key}>
                  <dt className="text-muted-foreground">{item.question}</dt>
                  <dd className={item.state === "answered" ? "font-semibold" : "text-muted-foreground"} data-state={item.state} data-question={item.key}>
                    {item.state === "answered" ? item.answer : item.state === "not_collected" ? "Not collected" : "Not answered"}
                  </dd>
                </Fragment>
              ))}
            </dl>
            {/* 2026-11-09: the soffit's own code from the RAL colour book, right
                under its colour. Optional, never counted. */}
            <SoffitCode
              leadId={lead.id}
              userId={me.id}
              blocks={soffitBlocks}
              canEdit={canEdit}
              ralNames={canEdit ? Object.fromEntries(ralNames) : {}}
            />
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <Card data-testid="setter-notes">
            <CardHeader>
              <CardTitle>From the door</CardTitle>
            </CardHeader>
            <CardContent>
              {/* Round 3 (2026-11-05): the setter's optional notes. Internal: never in meeting mode.
                  On a phone each label sits above its answer, since "What would
                  make them say yes" would leave the answers a narrow column. */}
              <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-y-2">
                <dt className="text-muted-foreground">{SETTER_READ_LABEL}</dt>
                <dd className="mb-2 sm:mb-0" data-testid="setter-read">{setterReadLabel(lead.setter_read) ?? "Not noted"}</dd>
                <dt className="text-muted-foreground">{HOT_BUTTONS_LABEL}</dt>
                <dd className="text-pretty" data-testid="hot-buttons">{hotButtonsLabel(lead.hot_buttons) ?? "Not noted"}</dd>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>House</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">House type</dt>
                <dd>{labelFor(HOUSE_TYPE_OPTIONS, lead.house_type) || "Not noted"}</dd>
                <dt className="text-muted-foreground">Came from</dt>
                <dd>{labelFor(SOURCE_OPTIONS, lead.source)}</dd>
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        {/* Round 6 (Keenan, 2026-11-07): every note on the lead in one place,
            for Keenan to read before the meeting: the setter's notes, a note
            on each answer, and the notes added on the timeline. Only the
            lead's own setter and Keenan see them. */}
        <Card id="notes" className="scroll-mt-36" data-testid="lead-notes">
          <CardHeader>
            <CardTitle>Notes</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {!contactShown ? (
              <p className="text-pretty text-muted-foreground" data-testid="notes-hidden">
                Notes show only to this lead&apos;s own setter and Keenan.
              </p>
            ) : (
              <>
                {NOTE_KEYS.some((key) => leadNotes.answerNotes[key]) ? (
                  <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr] sm:gap-y-2" data-testid="answer-notes">
                    {NOTE_KEYS.filter((key) => leadNotes.answerNotes[key]).map((key) => (
                      <Fragment key={key}>
                        <dt className="text-muted-foreground">{NOTE_LABELS[key]}</dt>
                        <dd className="mb-2 text-pretty whitespace-pre-wrap sm:mb-0" data-note={key}>
                          {leadNotes.answerNotes[key]}
                        </dd>
                      </Fragment>
                    ))}
                  </dl>
                ) : null}
                {lead.notes ? (
                  <p className="whitespace-pre-wrap" data-testid="setter-free-notes">
                    {lead.notes}
                  </p>
                ) : null}
                {timelineNotes.length > 0 ? (
                  <ul className="flex flex-col gap-2" aria-label="Notes added later">
                    {timelineNotes.map((event) => (
                      <li key={event.id} className="border-l-2 border-border pl-3">
                        <p className="whitespace-pre-wrap">{describeEvent(event, timelineRuns)}</p>
                        <p className="text-muted-foreground">
                          {event.actor_id === me.id ? "You" : (names.get(event.actor_id ?? "") ?? "Someone")}, {formatDateTime(event.created_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {!NOTE_KEYS.some((key) => leadNotes.answerNotes[key]) && !lead.notes && timelineNotes.length === 0 ? (
                  <p className="text-muted-foreground" data-testid="no-notes">
                    No notes yet. A note on any answer, or one added on the timeline, shows here.
                  </p>
                ) : null}
              </>
            )}
            {canEdit ? <NoteForm leadId={lead.id} /> : null}
          </CardContent>
        </Card>
        <Card id="track-colour" className="scroll-mt-36">
          <CardHeader>
            <CardTitle>Track colour</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <div data-testid="track-colour">
              <p className={trackColour.kind === "none" ? "text-muted-foreground" : "text-base font-semibold"}>
                {trackColour.kind === "none" ? sentence(trackColourText(trackColour)) : trackColourText(trackColour)}
                {trackColour.kind === "list" && trackColour.retired ? " (retired from the list)" : ""}
              </p>
              {needsPowderCoating(trackColour) ? (
                <p className="font-semibold">Needs powder coating.</p>
              ) : null}
              <p className="text-muted-foreground">
                White is the only stock track colour.{isOwner ? "" : " Keenan sets the track colour."}
              </p>
            </div>
            {isOwner ? (
              <TrackColourForm
                // Use for the track (2026-11-09) can set the colour from the
                // soffit code: the form starts again from what is saved then,
                // and keeps its "Saved." after its own save.
                key={trackFormKey(soffitBlocks)}
                leadId={lead.id}
                options={trackOptions}
                current={{
                  choice: lead.track_ral_code ? "custom" : lead.track_colour_id,
                  ralCode: lead.track_ral_code,
                }}
                ralNames={Object.fromEntries(ralNames)}
              />
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card id="photos" className="scroll-mt-36">
        <CardHeader>
          <CardTitle>Photos</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <PhotoSlots userId={me.id} mode="attach" leadId={lead.id} saved={slotUrls} canTake={canEdit} />
          {extraUrls.length > 0 ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">More photos</h3>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="More photos">
                {extraUrls.map((url, index) => (
                  <li key={url} className="overflow-hidden rounded-md border">
                    <a href={url} target="_blank" rel="noopener noreferrer" className="block outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {/* eslint-disable-next-line @next/next/no-img-element -- private photos behind short-lived signed links must not go through the image cache */}
                      <img src={url} alt={`Extra photo ${index + 1} of the house`} className="aspect-square w-full object-cover" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {canEdit ? (
            <PhotoPicker userId={me.id} mode="attach" leadId={lead.id} buttonLabel="More photos" />
          ) : null}
          {/* Round 10 follow-up (Keenan, 2026-11-11): no roofline tracing
              here. The light picker left the meeting, so nothing links to
              the tracer; saved traces stay in the database untouched. */}
        </CardContent>
      </Card>







      <Card>
        <CardHeader>
          <CardTitle>Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="flex flex-col gap-4" aria-label="Timeline">
            {timeline.map((entry) =>
              entry.kind === "revision" ? (
                <li key={`revision-${entry.revision.id}`} className="flex flex-col gap-1 border-l-2 border-border pl-3" data-testid="timeline-revision">
                  <p className="text-sm font-semibold text-pretty">
                    {revisionTimelineLine(
                      Number(entry.revision.total_before),
                      Number(entry.revision.total_after),
                      Array.isArray(entry.revision.changes) ? entry.revision.changes.filter((change): change is string => typeof change === "string") : [],
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {entry.revision.revised_by === me.id ? "You" : entry.revision.revised_by ? (names.get(entry.revision.revised_by) ?? "Keenan") : "Keenan"},{" "}
                    {formatDateTime(entry.revision.revised_at)}
                  </p>
                </li>
              ) : (
                <li key={entry.event.id} className="flex flex-col gap-1 border-l-2 border-border pl-3">
                  <p className={entry.event.type === "note" ? "text-sm whitespace-pre-wrap" : "text-sm font-semibold"}>
                    {describeEvent(entry.event, timelineRuns)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {entry.event.actor_id
                      ? entry.event.actor_id === me.id
                        ? "You"
                        : (names.get(entry.event.actor_id) ?? "Someone")
                      : isCustomerEvent(entry.event.type, entry.event.payload)
                        ? lead.first_name
                        : "Vesper"},{" "}
                    {formatDateTime(entry.event.created_at)}
                  </p>
                </li>
              ),
            )}
          </ol>
        </CardContent>
      </Card>

      {deleteState ? <DeleteLead leadId={lead.id} name={leadName(lead)} state={deleteState} lostReasons={reasons} /> : null}
    </div>
  );
}

// Round 20: Delete lead's state from lead_delete_check, for Keenan only.
function deleteStateFrom(answer: unknown, status: string): DeleteState | null {
  if (!answer || typeof answer !== "object") return null;
  const value = answer as { ok?: boolean; state?: string; meetings?: unknown };
  if (value.ok) {
    const meetings = Array.isArray(value.meetings) ? value.meetings.filter((at): at is string => typeof at === "string") : [];
    return { kind: "ok", meetings: meetings.map((at) => timePhrase(at)) };
  }
  if (value.state === "accepted" || value.state === "pay") {
    return { kind: "blocked", reason: value.state, closed: ["sold", "installed", "lost"].includes(status) };
  }
  return null;
}

// The Quote card's facts, from the lead's latest quote and its newest link.
// Totals come from the same lib/pricing.ts the customer's page uses.
type QuoteCardRows = Awaited<ReturnType<typeof quoteCardRows>>;

// The latest quote and the newest link, for the card below. Asked for with
// the page's first round (round 13).
async function quoteCardRows(supabase: Awaited<ReturnType<typeof createClient>>, leadId: string) {
  const [{ data: quoteRow }, { data: linkRow }] = await Promise.all([
    supabase
      .from("quotes")
      .select(
        "runs, offers, box_count, price_per_ft, box_price, adders, discounts, colour_timing, rush_fee, upper_access_fee, upper_gable_access_fee, min_job_total, gst_enabled, gst_rate, valid_until",
      )
      .eq("lead_id", leadId)
      .in("status", ["draft", "presented", "accepted"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("quote_links")
      .select("token, created_at, revoked_at, view_count, last_viewed_at, booked_at, booked_option, booked_selection, selection_offer, booked_offer")
      .eq("lead_id", leadId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  return { quoteRow, linkRow };
}

async function loadQuoteCard(
  supabase: Awaited<ReturnType<typeof createClient>>,
  lead: { id: string; first_name: string },
  company: unknown,
  { quoteRow, linkRow }: QuoteCardRows,
): Promise<QuoteCardProps> {
  const phone =
    company && typeof company === "object" && typeof (company as { phone?: unknown }).phone === "string"
      ? ((company as { phone: string }).phone.trim() || FALLBACK_COMPANY.phone)
      : FALLBACK_COMPANY.phone;
  const quote = quoteRow ? quoteFromRow(quoteRow) : null;
  const card: QuoteCardProps = {
    leadId: lead.id,
    firstName: lead.first_name,
    phone,
    // Filled in by the page, from the contact it reads alongside.
    customerPhone: null,
    quote: null,
    link: null,
  };
  if (!quote || !quoteRow) return card;

  const whole = priceSelection(quote, null);
  card.quote = {
    total: screenTotal(whole.subtotal, quote.gstEnabled),
    feet: totalFeet(quote.runs),
    validUntil: quoteRow.valid_until,
    holdPassed: quoteRow.valid_until !== null && quoteRow.valid_until < calgaryToday(),
  };
  if (!linkRow) return card;

  const live = linkRow.revoked_at === null;
  // What they are looking at now, as the customer's page would open: the
  // database drops a choice made before the runs changed. Round 9: an
  // option by its offer id, named and priced exactly as the customer sees
  // it (its own runs and boxes); a link from before offers, by its runs.
  let looking: { option: string; total: string; offer: string | null } | null = null;
  if (live) {
    const view = parseCustomerQuote((await supabase.rpc("quote_for_customer", { p_token: linkRow.token })).data);
    if (view.state === "live") {
      const choice = offerChoice(quote, view.selectionOffer);
      if (choice) {
        looking = { option: choice.name, total: choice.total, offer: choice.id };
      } else if (!view.selectionOffer && view.selection) {
        looking = {
          option: optionName(quote.runs, view.selection),
          total: screenTotal(priceSelection(quote, view.selection).subtotal, quote.gstEnabled),
          offer: null,
        };
      }
    }
  }
  // What they booked: the option by its id, named by the offer and priced
  // from the stored quote; the name they booked under if that option has
  // since gone (no total then). A link booked before offers, by its runs.
  const bookedChoice = offerChoice(quote, linkRow.booked_offer);
  const bookedAll = linkRow.booked_option === "Recommended package";
  const bookedPositions = bookedAll ? null : (linkRow.booked_selection ?? null);
  const bookedName = bookedChoice?.name ?? linkRow.booked_option;
  const bookedTotal = linkRow.booked_offer
    ? (bookedChoice?.total ?? null)
    : bookedAll || (bookedPositions && bookedPositions.every((p) => p < quote.runs.length))
      ? screenTotal(priceSelection(quote, bookedPositions).subtotal, quote.gstEnabled)
      : null;
  const sameAsBooked =
    looking !== null &&
    (looking.offer !== null && linkRow.booked_offer ? looking.offer === linkRow.booked_offer : looking.option === bookedName);
  card.link = {
    live,
    link: quoteLinkUrl(await quoteBaseUrl(), linkRow.token),
    previewUrl: quoteLinkUrl(await requestOrigin(), linkRow.token),
    createdAt: linkRow.created_at,
    revokedAt: linkRow.revoked_at,
    views: linkRow.view_count,
    lastViewedAt: linkRow.last_viewed_at,
    looking: looking && !sameAsBooked ? { option: looking.option, total: looking.total } : null,
    booked:
      linkRow.booked_at && bookedName
        ? {
            at: linkRow.booked_at,
            option: bookedName,
            total: bookedTotal,
          }
        : null,
  };
  return card;
}
