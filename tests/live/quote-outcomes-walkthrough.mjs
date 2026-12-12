// Live walk-through of round 8, quote outcomes and setter commission (Keenan,
// 2026-11-09), against a running build. A throwaway setter's lead has a
// Qualified meeting and a quote; the service role stands in for Keenan's
// taps (Accepted with a planned install day, then Installed, then Mark
// paid), and for a quote Declined for price and a sale Accepted and then
// Cancelled for timing. Round 9: the sale's quote has two options, Full
// wrap and Main floor; the customer chose Main floor at the meeting and
// booked Full wrap on their link, so Keenan's Accepted sheet (opened and
// looked at only) asks "Which option did they say yes to?", lists both
// biggest first with their totals and commission, says where each choice
// came from, and starts on the meeting's choice with the meeting's install
// day; accepting (quote_accept_offer, the service role standing in) pays
// commission on that option's own lights and boxes. After each step the setter's Home ("How mine went")
// and My pay show the commission where it stands, in Keenan's words, and
// the lead cards read Sold, Installed, "Lost: price" and "Lost: cancelled,
// timing". A second throwaway setter sees the outcomes on the team's leads
// and never a commission or an amount. Keenan's side uses the one-time
// owner session he approved (owner-session.mjs): it only looks, never taps,
// at the outcome card on the lead page (its buttons and the commission
// line, at iPad and phone width) and at Pay (the commission coming, then
// owed), and at View as the setter: Home and My pay exactly as the setter
// sees them. Then a check that nothing of the owner's changed. The leads
// are named "TEST LEAD (automated)" and everything made here is removed at
// the end, earnings before quotes. Round 11: a fourth lead quoted by area (a
// custom rate, a flat shed, a gable ticked off, upper access typed 0): its
// Accepted sheet is looked at, and it is accepted last, by option.
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { closeOpenedDays, openFreeDays } from "./install-days.mjs";
import { openOwnerSession } from "./owner-session.mjs";

const base = process.env.BASE ?? "http://localhost:3300";
const out = process.env.OUT ?? "test-results/live";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) {
  console.error("The quote outcomes walk-through needs NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(2);
}

const TEST_LEAD = "TEST LEAD (automated)";
const BUCKET = "lead-photos";
const VIEW_AS_COOKIE = "vesper_view_as";
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceKey, noSession);
const results = [];
const check = (name, ok, extra = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` [${extra}]` : ""}`);
const note = (text) => results.push(`NOTE ${text}`);
const stamp = Date.now().toString(36);
const digits = String(Date.now() % 10000).padStart(4, "0");
const people = {
  a: { email: `outcome-live-a-${stamp}@example.com`, password: `maple-river-stone-${digits}`, name: "Outcome Test A", id: null },
  b: { email: `outcome-live-b-${stamp}@example.com`, password: `cedar-harbor-lantern-${digits}`, name: "Outcome Test B", id: null },
};
const street = (n) => `${n} Outcometest${stamp} Way SW`;
const SOLD_STREET = street(11);
const DECLINED_STREET = street(12);
const CANCELLED_STREET = street(13);

const phone = { viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
const narrow = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
const IPAD = { width: 1180, height: 820 };

// ---------------------------------------------------------------- words as the app writes them

// Calgary dates, worked out the way lib/time.ts does: Alberta has stayed on
// UTC-6 since November 1, 2026.
const calgaryZone = (moment) => (moment.getTime() >= Date.UTC(2026, 10, 1, 8) ? "Etc/GMT+6" : "America/Edmonton");
const calgaryDay = (moment = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: calgaryZone(moment), year: "numeric", month: "2-digit", day: "2-digit" }).format(moment);
const addDays = (day, n) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
// "Mon, Nov 16" (formatDay), "Nov 16" (the outcome card's shortDay) and
// "Nov 16, 2026" (formatDate).
const formatDay = (day) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${day}T12:00:00Z`));
// "November 16, 2026" (lib/time.ts formatFullDate), as the customer's link writes it.
const fullDate = (day) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${day}T12:00:00Z`));
const shortDay = (day) => new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(`${day}T12:00:00Z`));
const formatDate = (iso) => {
  const moment = new Date(iso);
  return new Intl.DateTimeFormat("en-CA", { timeZone: calgaryZone(moment), month: "short", day: "numeric", year: "numeric" }).format(moment);
};
// Whole dollars when there are no cents ("$190"), as on Home and Keenan's
// card (lib/pricing.ts formatMoney); Pay's own style always with cents
// ("$190.00", lib/pay/earnings.ts formatMoney).
const money = (amount) => {
  const cents = Math.round(Math.abs(amount) * 100);
  const text = (cents / 100).toLocaleString("en-CA", { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 });
  return `${amount < 0 ? "-" : ""}$${text}`;
};
const payMoney = (amount) => new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(amount).replace("CA$", "$");

// The setter's own commission lines on Home, the only "$" Home may show.
const OWN_COMMISSION_LINE =
  /(?:Sold\. \$[\d,]+(?:\.\d{2})? commission once it's installed\.|Installed\. \$[\d,]+(?:\.\d{2})? commission to be paid\.|Paid\. \$[\d,]+(?:\.\d{2})? commission\.)/g;

// ---------------------------------------------------------------- page helpers

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(150);
  await page.locator("[data-loading-screen]").first().waitFor({ state: "detached", timeout: 20000 }).catch(() => {});
}

async function open(page, path) {
  await page.goto(`${base}${path}`);
  await settle(page);
}

async function signIn(page, person) {
  await open(page, "/login");
  await page.fill("#email", person.email);
  await page.fill("#password", person.password);
  await page.click("button[type=submit]");
  await page.waitForURL("**/app", { timeout: 30000 });
  await settle(page);
}

const squash = (text) => (text ?? "").replace(/\s+/g, " ").trim();
const textOf = async (locator) => squash(await locator.innerText({ timeout: 10000 }).catch(() => ""));
const mainText = (page) => textOf(page.locator("main").first());
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const leadRow = (page, id) => page.locator(`main a[href="/app/leads/${id}"]`).first();

// Every control inside `selector` at least 44 px each way.
function smallTargets(page, selector) {
  return page.evaluate((root) => {
    const offenders = [];
    for (const scope of document.querySelectorAll(root)) {
      for (const element of scope.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, summary')) {
        if (element.closest('[aria-hidden="true"]')) continue;
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const box = element.getBoundingClientRect();
        if (box.width <= 1 || box.height <= 1) continue;
        if (box.width < 44 || box.height < 44) {
          offenders.push(`${element.tagName.toLowerCase()} "${(element.getAttribute("aria-label") || element.textContent || "").trim().slice(0, 30)}" ${Math.round(box.width)}x${Math.round(box.height)}`);
        }
      }
    }
    return offenders;
  }, selector);
}

async function checkTargets(page, selector, where) {
  const small = await smallTargets(page, selector);
  check(`tap targets on ${where} are at least 44 px`, small.length === 0, small.join("; "));
}

// What a screen shows, as the View as walk-through compares it: the text of
// the screen, its controls and its pictures. data-device and data-clock
// mark what two browsers can't agree on (the phone's own answers, a clock).
function capture(page) {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    const device = [...(main?.querySelectorAll("[data-device], [data-clock]") ?? [])];
    const shown = device.map((el) => el.style.display);
    device.forEach((el) => (el.style.display = "none"));
    const text = (main?.innerText ?? "").replace(/\s+/g, " ").trim();
    device.forEach((el, i) => (el.style.display = shown[i]));
    const controls = [...(main?.querySelectorAll("button, input:not([type=hidden]), select, textarea") ?? [])]
      .filter((el) => getComputedStyle(el).display !== "none" && !el.closest("[data-device]"))
      .map((el) => [(el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || el.id || "").replace(/\s+/g, " ").trim(), el.matches(":disabled")]);
    const images = [...(main?.querySelectorAll("img") ?? [])].map((img) => img.getAttribute("alt") ?? "");
    return { text, controls, images };
  });
}

function firstDifference(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  return i >= a.length && i >= b.length ? "" : `at ${i}: "${a.slice(Math.max(0, i - 30), i + 50)}" vs "${b.slice(Math.max(0, i - 30), i + 50)}"`;
}

// ---------------------------------------------------------------- data helpers

async function ownerFootprint(ownerId) {
  const [profile, leads, events, settings, colours, paidBy] = await Promise.all([
    admin.from("profiles").select("*").eq("id", ownerId).single(),
    admin.from("leads").select("id, updated_at").eq("created_by", ownerId).order("id"),
    admin.from("lead_events").select("id").eq("actor_id", ownerId).order("id"),
    admin.from("settings").select("*").eq("id", 1).single(),
    admin.from("track_colours").select("*").order("id"),
    admin.from("earnings").select("id, status").eq("paid_by", ownerId).order("id"),
  ]);
  return JSON.stringify({ profile: profile.data, leads: leads.data, events: events.data, settings: settings.data, colours: colours.data, paidBy: paidBy.data });
}

// A's earnings and the three leads, to prove a look changes nothing.
async function testFootprint(leadIds) {
  const [earnings, leads, quotes] = await Promise.all([
    admin.from("earnings").select("id, status, payable_at, paid_at, quote_id").in("lead_id", leadIds).order("id"),
    admin.from("leads").select("id, status, updated_at, install_on").in("id", leadIds).order("id"),
    admin.from("quotes").select("id, status, updated_at").in("lead_id", leadIds).order("id"),
  ]);
  return JSON.stringify({ earnings: earnings.data, leads: leads.data, quotes: quotes.data });
}

async function insertQuote(leadId, createdBy, fields) {
  const { data, error } = await admin
    .from("quotes")
    .insert({
      lead_id: leadId,
      created_by: createdBy,
      price_per_ft: 23,
      box_price: 500,
      box_count: 1,
      gst_rate: 0.05,
      gst_enabled: false,
      valid_until: addDays(calgaryDay(), 14),
      ...fields,
    })
    .select("id")
    .single();
  if (error) throw new Error(`quote: ${error.message}`);
  return data.id;
}

// Removes everything the two throwaway setters made, in an order the
// foreign keys allow: earnings first (a booking fee names its meeting),
// then meetings, links and quotes, then leads, then the accounts.
async function cleanUp() {
  const ids = Object.values(people).map((person) => person.id).filter(Boolean);
  if (ids.length === 0) return;
  const { data: rows } = await admin.from("leads").select("id").in("created_by", ids);
  const leadIds = (rows ?? []).map((row) => row.id);
  await admin.from("earnings").delete().in("profile_id", ids);
  if (leadIds.length > 0) {
    // Round 18: Keenan's changes after the yes point at the quote and lead.
    await admin.from("quote_revisions").delete().in("lead_id", leadIds);
    await admin.from("earnings").delete().in("lead_id", leadIds);
    await admin.from("invoices").delete().in("lead_id", leadIds);
    await admin.from("lead_site_visits").delete().in("lead_id", leadIds);
    await admin.from("slot_holds").delete().in("lead_id", leadIds);
    await admin.from("meetings").update({ rebooked_as: null }).in("lead_id", leadIds);
    await admin.from("meetings").delete().in("lead_id", leadIds);
    await admin.from("quote_links").delete().in("lead_id", leadIds);
    await admin.from("quotes").delete().in("lead_id", leadIds);
  }
  await admin.from("meetings").update({ rebooked_as: null }).in("host_id", ids);
  await admin.from("meetings").delete().in("host_id", ids);
  await admin.from("leads").delete().in("created_by", ids);
  await admin.from("knock_sessions").delete().in("user_id", ids);
  for (const id of ids) {
    const { data: files } = await admin.storage.from(BUCKET).list(id, { limit: 1000 });
    if (files && files.length > 0) await admin.storage.from(BUCKET).remove(files.map((file) => `${id}/${file.name}`));
    await admin.auth.admin.deleteUser(id);
  }
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
let ownerSession = null;
// Round 23: the install day the walk-through opens for itself.
let openedDays = [];
let page = null;
let op = null;

try {
  // ---------------------------------------------------------------- setup
  for (const person of Object.values(people)) {
    const { data, error } = await admin.auth.admin.createUser({
      email: person.email,
      password: person.password,
      email_confirm: true,
      user_metadata: { full_name: person.name },
      app_metadata: { role: "sales" },
    });
    if (error) throw new Error(`createUser: ${error.message}`);
    person.id = data.user.id;
    // The first sign-in welcome has its own walk-through; this one starts after it.
    await admin.from("profiles").update({ welcome_done_at: new Date().toISOString() }).eq("id", person.id);
  }
  const a = people.a;
  const b = people.b;
  const { data: ownerRow } = await admin.from("profiles").select("id").eq("role", "owner").single();
  const ownerId = ownerRow.id;
  const { data: settings } = await admin.from("settings").select("commission_rate, booking_pay").eq("id", 1).single();
  const rateBasisPoints = Math.round(Number(settings.commission_rate) * 10000);
  // The commission on a base in whole cents, as the database works it out.
  const commissionOn = (baseCents) => Math.round((baseCents * rateBasisPoints) / 10000) / 100;
  const fee = Number(settings.booking_pay);
  const { data: colour } = await admin.from("track_colours").select("id, name").eq("active", true).order("sort_order").limit(1).single();
  if (!colour) throw new Error("no active track colour");
  const today = calgaryDay();
  // Round 23: a lead's install day must be an open day, so the walk-through
  // opens one Keenan hasn't touched, a week or more out, for the run only.
  openedDays = await openFreeDays(admin, today, { from: 7, to: 30, count: 1, limits: [5] });
  const installOn = openedDays[0];
  // The day the crew finished: yesterday, so no clock near midnight can
  // make it later than today in the database.
  const installedDay = addDays(today, -1);

  const addLead = async (lastName, address, extra) => {
    const { data, error } = await admin
      .from("leads")
      .insert({ first_name: TEST_LEAD, last_name: lastName, address_line: address, created_by: a.id, ...extra })
      .select("id")
      .single();
    if (error) throw new Error(`lead ${lastName}: ${error.message}`);
    return data.id;
  };
  // The sale: booked, met (a Qualified meeting a few hours ago, so the
  // booking fee is owed), with a track colour.
  const soldLead = await addLead("Sold", SOLD_STREET, { status: "meeting_booked", track_colour_id: colour.id });
  const declinedLead = await addLead("Declined", DECLINED_STREET, { status: "met" });
  const cancelledLead = await addLead("Cancelled", CANCELLED_STREET, { status: "met", track_colour_id: colour.id });
  const leadIds = [soldLead, declinedLead, cancelledLead];
  const SOLD_NAME = `${TEST_LEAD} Sold`;

  // The meeting sits on B's evenings as a stand-in host, never on Keenan's
  // board; the service role stands in for Keenan marking it Qualified.
  const heldAt = new Date(Date.now() - 3 * 3600_000);
  const { data: meeting, error: meetingError } = await admin
    .from("meetings")
    .insert({
      lead_id: soldLead,
      host_id: b.id,
      setter_id: a.id,
      booked_by: a.id,
      starts_at: heldAt.toISOString(),
      ends_at: new Date(heldAt.getTime() + 45 * 60_000).toISOString(),
      everyone_deciding_present: true,
    })
    .select("id")
    .single();
  if (meetingError) throw new Error(`meeting: ${meetingError.message}`);
  const qualified = await admin.rpc("set_meeting_outcome", { p_meeting_id: meeting.id, p_outcome: "qualified" });
  if (qualified.error) throw new Error(`outcome: ${qualified.error.message}`);
  const { data: afterMeeting } = await admin.from("leads").select("status").eq("id", soldLead).single();
  if (afterMeeting?.status !== "met") await admin.from("leads").update({ status: "met" }).eq("id", soldLead);

  // The sale's quote: two options, Full wrap (all three runs, 150 ft) and
  // Main floor (Front and Garage, 100 ft). They say yes to Main floor: 100
  // ft at $23 and one $500 control box, less a $150 neighbour discount, is
  // $2,650 of lights and boxes. The extra work lines, the rush colour, upper
  // access and a minimum above the total are all on it too, and all left
  // out of the commission.
  const SOLD_BASE_CENTS = (60 + 40) * 2300 + 50000 - 15000;
  const FULL_BASE_CENTS = (60 + 40 + 50) * 2300 + 50000 - 15000;
  const soldCommission = commissionOn(SOLD_BASE_CENTS);
  const soldQuote = await insertQuote(soldLead, a.id, {
    runs: [
      { name: "Front", feet: 60, level: "lower" },
      { name: "Garage", feet: 40, level: "lower" },
      { name: "Front upper", feet: 50, level: "upper" },
    ],
    total_feet: 150,
    adders: [
      { label: "Extra height", amount: 150, upper_only: true },
      { label: "Garage corner", amount: 75 },
    ],
    discounts: [{ label: "Neighbour discount", amount: 150 }],
    colour_timing: "rush",
    rush_fee_per_ft: 4,
    min_job_total: 9000,
    subtotal: 9000,
    total: 9000,
    offers: [
      { id: "main", name: "Main floor", runs: [0, 1] },
      { id: "full", name: "Full wrap", runs: [0, 1, 2] },
    ],
    // Chosen at the table, with a day: what the Accepted sheet starts from.
    meeting_offer: "main",
    meeting_install_on: installOn,
  });
  // The customer booked Full wrap on their link (a link made by the
  // throwaway setter, booked here by the service role).
  const bookedLink = await admin
    .from("quote_links")
    .insert({
      lead_id: soldLead,
      token: randomBytes(18).toString("base64url"),
      created_by: a.id,
      booked_at: new Date().toISOString(),
      booked_option: "Full wrap",
      booked_offer: "full",
      booked_selection: [0, 1, 2],
    })
    .select("id")
    .single();
  if (bookedLink.error) note(`the booked link could not be staged (${bookedLink.error.message}), so the sheet's "Booked on their link" line is not reached`);
  // The rush colour and upper access fees as the quote-link rework stores
  // them, where this database has those columns.
  const fees = await admin.from("quotes").update({ rush_fee: 350, upper_access_fee: 200 }).eq("id", soldQuote);
  if (fees.error) note(`the quote's rush_fee and upper_access_fee columns aren't in this database, so only the rest of the left-out parts are on the quote (${fees.error.message})`);
  // 100 ft and a box: $2,800, so its (voided) amount reads apart from the sale's.
  const CANCELLED_BASE_CENTS = 100 * 2300 + 50000;
  const cancelledCommission = commissionOn(CANCELLED_BASE_CENTS);
  const cancelledQuote = await insertQuote(cancelledLead, a.id, {
    runs: [{ name: "Front", feet: 100, level: "lower" }],
    total_feet: 100,
    subtotal: 2800,
    total: 2800,
  });
  const declinedQuote = await insertQuote(declinedLead, a.id, {
    runs: [{ name: "Front", feet: 80, level: "lower" }],
    total_feet: 80,
    subtotal: 2340,
    total: 2340,
  });

  // Round 11: a fourth lead, quoted by area (the sale's quote above is the
  // old-style case). The front lower at the quote's $24, the front upper at
  // Keenan's own $28 a foot, a front upper gable at $24, and a shed at a
  // flat $600, one box and the neighbour discount; two options, Full wrap
  // ($400 upper gable access, automatic) and No gable (the gable ticked off,
  // upper access typed 0). The commission reads the lights at what each
  // area is priced at, and never the upper access:
  //   Full wrap  64 x 24 + 38 x 28 + 10 x 24 + 600 + 500 - 150 = 3,790.00
  //   No gable   64 x 24 + 38 x 28 + 600 + 500 - 150 = 3,550.00
  const AREAS_STREET = street(14);
  const areasLead = await addLead("Areas", AREAS_STREET, { status: "met", track_colour_id: colour.id });
  const AREAS_FULL_BASE_CENTS = 64 * 2400 + 38 * 2800 + 10 * 2400 + 60000 + 50000 - 15000;
  const AREAS_NO_GABLE_BASE_CENTS = 64 * 2400 + 38 * 2800 + 60000 + 50000 - 15000;
  const areasQuote = await insertQuote(areasLead, a.id, {
    price_per_ft: 24,
    runs: [
      { name: "Front lower", feet: 64, level: "lower", part: "eave", area: "front", gable: false },
      { name: "Front upper", feet: 38, level: "upper", part: "eave", area: "front", gable: false, rate: 28 },
      { name: "Front upper gable", feet: 10, level: "upper", part: "gable", area: "front", gable: true },
      { name: "Shed", feet: 20, level: "lower", part: "other", area: "other", gable: false, flat: 600 },
    ],
    total_feet: 132,
    discounts: [{ label: "Neighbour discount", amount: 150 }],
    subtotal: 4190,
    total: 4190,
    offers: [
      { id: "full", name: "Full wrap", runs: [0, 1, 2, 3] },
      { id: "nogable", name: "No gable", runs: [0, 1, 3], upper_access: 0 },
    ],
  });
  // The two upper access amounts, where this database has those columns: on
  // the Accepted sheet the full wrap's total carries the $400; its
  // commission never does.
  const areasFees = await admin.from("quotes").update({ upper_access_fee: 200, upper_gable_access_fee: 400 }).eq("id", areasQuote);
  if (areasFees.error) note(`the areas quote's upper access columns aren't in this database (${areasFees.error.message})`);
  const AREAS_FULL_TOTAL = 3790 + (areasFees.error ? 0 : 400);
  const AREAS_NO_GABLE_TOTAL = 3550;

  // ---------------------------------------------------------------- Keenan's card before the answer (looks only)
  const before = await ownerFootprint(ownerId);
  const ownerContext = await browser.newContext(phone);
  ownerSession = await openOwnerSession({ url, anonKey, admin, base, context: ownerContext });
  op = await ownerContext.newPage();
  await op.setViewportSize(IPAD);
  // Round 21: the status is a dropdown in At a glance.
  const statusMenu = (where) => where.getByTestId("status-select");
  {
    const looked = await testFootprint(leadIds);
    await open(op, `/app/leads/${soldLead}`);
    const card = op.getByTestId("quote-outcome");
    check(
      "Keenan's lead page has the outcome card under the quote, with no answer yet: Accepted and Declined",
      (await card.getAttribute("data-state").catch(() => null)) === "open" &&
        squash(await op.getByTestId("outcome-accept").innerText().catch(() => "")) === "Accepted" &&
        (await op.getByTestId("outcome-decline").count()) === 1 &&
        (await op.getByTestId("outcome-installed").count()) === 0 &&
        (await op.getByTestId("outcome-undo").count()) === 0,
      await card.getAttribute("data-state").catch(() => "no card"),
    );
    check(
      "the status menu no longer offers Sold or Installed; Lost and the earlier statuses stay",
      (await statusMenu(op).count()) === 1 &&
        (await statusMenu(op).isEnabled()) &&
        (await statusMenu(op).locator('option[value="sold"]:not([disabled]), option[value="installed"]:not([disabled])').count()) === 0 &&
        (await statusMenu(op).locator('option[value="lost"]:not([disabled])').count()) === 1,
    );
    await card.screenshot({ path: `${out}/outcome-owner-open-1180.png` }).catch(() => {});

    // The Accepted sheet, opened and looked at only (never Mark accepted).
    await op.getByTestId("outcome-accept").click();
    const sheet = op.getByTestId("outcome-accept-sheet");
    await sheet.waitFor({ timeout: 10000 }).catch(() => {});
    const optionRows = await sheet.getByTestId("outcome-option").evaluateAll((rows) =>
      rows.map((row) => ({
        offer: row.getAttribute("data-offer"),
        booked: row.getAttribute("data-booked"),
        meeting: row.getAttribute("data-meeting"),
        checked: Boolean(row.querySelector("input")?.checked),
        total: (row.querySelector('[data-testid="outcome-option-total"]')?.textContent ?? "").trim(),
        commission: (row.querySelector('[data-testid="outcome-option-commission"]')?.textContent ?? "").trim(),
      })),
    );
    const sources = (await sheet.getByTestId("outcome-choice-source").allInnerTexts()).map(squash);
    const sheetText = await textOf(sheet);
    check(
      "the Accepted sheet asks \"Which option did they say yes to?\" and lists the quote's options biggest first, each with its total and the commission it would make",
      sheetText.includes("Which option did they say yes to?") &&
        JSON.stringify(optionRows.map((row) => row.offer)) === JSON.stringify(["full", "main"]) &&
        optionRows.every((row) => /^\$[\d,]+/.test(row.total)) &&
        optionRows[0]?.commission === `${money(commissionOn(FULL_BASE_CENTS))} commission` &&
        optionRows[1]?.commission === `${money(commissionOn(SOLD_BASE_CENTS))} commission`,
      JSON.stringify(optionRows),
    );
    check(
      "it says where each choice came from, and opens on the one booked on the link (Full wrap), with the meeting's choice (Main floor) marked beside it (round 13)",
      JSON.stringify(sources) === JSON.stringify(["Chosen at the meeting: Main floor", "Booked on their link: Full wrap"]) &&
        optionRows.find((row) => row.meeting === "yes")?.offer === "main" &&
        optionRows.find((row) => row.booked === "yes")?.offer === "full" &&
        optionRows.find((row) => row.checked)?.offer === "full" &&
        (await sheet.locator('[data-testid="outcome-option"][data-offer="main"]').getByTestId("outcome-option-meeting").count()) === 1,
      `${sources.join(" | ")} ${JSON.stringify(optionRows.map((row) => [row.offer, row.checked]))}`,
    );
    check(
      "the install day starts from the day picked at the table, among the open days, and the commission line names the amount for the option on screen (the booked one)",
      (await textOf(op.getByTestId("outcome-planned-on"))).startsWith(formatDay(installOn)) &&
        (await op.locator(`[data-testid="outcome-planned-on-days"] button[data-day="${installOn}"]`).getAttribute("aria-pressed")) === "true" &&
        (await textOf(op.getByTestId("outcome-accept-commission"))).includes(money(commissionOn(FULL_BASE_CENTS))),
      `${await textOf(op.getByTestId("outcome-planned-on"))} | ${await textOf(op.getByTestId("outcome-accept-commission"))}`,
    );
    // Round 20: Mark accepted is on screen without scrolling, iPad landscape and portrait.
    const confirmOnScreen = async () =>
      sheet.getByTestId("outcome-accept-confirm").evaluate((button) => {
        const box = button.getBoundingClientRect();
        const dialog = button.closest("dialog");
        return {
          fits: box.top >= 0 && box.bottom <= window.innerHeight && box.height > 0,
          dialogScrolls: dialog ? dialog.scrollHeight > dialog.clientHeight + 1 : null,
          bottom: Math.round(box.bottom),
          height: window.innerHeight,
        };
      });
    const landscape = await confirmOnScreen();
    await op.setViewportSize({ width: 820, height: 1180 });
    await op.waitForTimeout(300);
    const portrait = await confirmOnScreen();
    await op.setViewportSize(IPAD);
    await op.waitForTimeout(300);
    check(
      "round 20: on the iPad, Mark accepted is on screen without scrolling, in landscape and portrait",
      landscape.fits && portrait.fits && landscape.dialogScrolls === false && portrait.dialogScrolls === false,
      JSON.stringify({ landscape, portrait }),
    );
    await sheet.screenshot({ path: `${out}/outcome-owner-accept-sheet-1180.png` }).catch(() => {});
    await sheet.getByRole("button", { name: "Back" }).click();
    await sheet.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    check("looking at the card and the Accepted sheet wrote nothing", (await testFootprint(leadIds)) === looked);
  }

  // The areas quote's Accepted sheet (round 11), looked at only: each option
  // priced by area, and the commission it would make from the lights and
  // the box alone.
  {
    const looked = await testFootprint([...leadIds, areasLead]);
    await open(op, `/app/leads/${areasLead}`);
    await op.getByTestId("outcome-accept").click();
    const sheet = op.getByTestId("outcome-accept-sheet");
    await sheet.waitFor({ timeout: 10000 }).catch(() => {});
    const areaRows = await sheet.getByTestId("outcome-option").evaluateAll((rows) =>
      rows.map((row) => ({
        offer: row.getAttribute("data-offer"),
        total: (row.querySelector('[data-testid="outcome-option-total"]')?.textContent ?? "").trim(),
        commission: (row.querySelector('[data-testid="outcome-option-commission"]')?.textContent ?? "").trim(),
      })),
    );
    check(
      "the areas quote's Accepted sheet: Full wrap then No gable, each priced by area (a $28 upper, a flat $600 shed, the gable in or out, upper access $400 automatic or typed 0), with the commission on the lights and box alone",
      JSON.stringify(areaRows) ===
        JSON.stringify([
          { offer: "full", total: money(AREAS_FULL_TOTAL), commission: `${money(commissionOn(AREAS_FULL_BASE_CENTS))} commission` },
          { offer: "nogable", total: money(AREAS_NO_GABLE_TOTAL), commission: `${money(commissionOn(AREAS_NO_GABLE_BASE_CENTS))} commission` },
        ]),
      JSON.stringify(areaRows),
    );
    await sheet.screenshot({ path: `${out}/outcome-owner-accept-sheet-areas-1180.png` }).catch(() => {});
    await sheet.getByRole("button", { name: "Back" }).click();
    await sheet.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
    check("looking at the areas quote's Accepted sheet wrote nothing", (await testFootprint([...leadIds, areasLead])) === looked);
  }

  // ---------------------------------------------------------------- Keenan's taps, the service role standing in
  const accepted = await admin.rpc("quote_accept_offer", { p_quote: soldQuote, p_offer: "main", p_install_on: installOn });
  if (accepted.error) throw new Error(`accept: ${accepted.error.message}`);
  check(
    "Accepted on Main floor makes the setter's commission at the rate of that option's lights and boxes after discounts, and says so to Keenan's screen",
    accepted.data?.commission?.profile_id === a.id && Number(accepted.data?.commission?.amount) === soldCommission && accepted.data?.reason === null,
    JSON.stringify(accepted.data),
  );
  const { data: soldQuoteAfter } = await admin.from("quotes").select("accepted_offer, accepted_runs, accepted_boxes").eq("id", soldQuote).single();
  check(
    "the quote records the option said yes to, its runs and its control boxes",
    soldQuoteAfter?.accepted_offer === "main" && JSON.stringify(soldQuoteAfter?.accepted_runs) === "[0,1]" && soldQuoteAfter?.accepted_boxes === 1,
    JSON.stringify(soldQuoteAfter),
  );
  const { data: soldEarnings } = await admin
    .from("earnings")
    .select("id, profile_id, quote_id, source_quote_id, rate, base_amount, amount, status, payable_at")
    .eq("lead_id", soldLead)
    .eq("type", "commission");
  const commissionRow = soldEarnings?.[0] ?? null;
  check(
    "one pending commission, to the lead's setter, coming once installed, on Main floor's lights and box: extra work, rush colour, upper access and the minimum left out",
    soldEarnings?.length === 1 &&
      commissionRow.profile_id === a.id &&
      commissionRow.quote_id === soldQuote &&
      commissionRow.source_quote_id === soldQuote &&
      Number(commissionRow.rate) === Number(settings.commission_rate) &&
      Number(commissionRow.base_amount) === SOLD_BASE_CENTS / 100 &&
      Number(commissionRow.amount) === soldCommission &&
      commissionRow.status === "pending" &&
      commissionRow.payable_at === null,
    JSON.stringify(soldEarnings),
  );
  const { data: soldAfter } = await admin.from("leads").select("status, install_on").eq("id", soldLead).single();
  check("the lead is Sold with its planned install day", soldAfter?.status === "sold" && soldAfter?.install_on === installOn, JSON.stringify(soldAfter));

  const declined = await admin.rpc("quote_decline", { p_quote: declinedQuote, p_reason: "price", p_note: null });
  if (declined.error) throw new Error(`decline: ${declined.error.message}`);
  // A quote saved with no options is one Full wrap ("full") of every run.
  const acceptedToCancel = await admin.rpc("quote_accept_offer", { p_quote: cancelledQuote, p_offer: "full", p_install_on: null });
  if (acceptedToCancel.error) throw new Error(`accept the sale to cancel: ${acceptedToCancel.error.message}`);
  const cancelled = await admin.rpc("quote_cancel", { p_quote: cancelledQuote, p_reason: "timing", p_note: null });
  if (cancelled.error) throw new Error(`cancel: ${cancelled.error.message}`);
  const { data: closedLeads } = await admin.from("leads").select("id, status, lost_reason").in("id", [declinedLead, cancelledLead]);
  const closedById = new Map((closedLeads ?? []).map((row) => [row.id, row]));
  check(
    "Declined for price and Cancelled for timing move the leads to Lost with the reason in words",
    closedById.get(declinedLead)?.status === "lost" &&
      closedById.get(declinedLead)?.lost_reason === "price" &&
      closedById.get(cancelledLead)?.status === "lost" &&
      closedById.get(cancelledLead)?.lost_reason === "cancelled, timing",
    JSON.stringify(closedLeads),
  );
  const { data: voided } = await admin.from("earnings").select("status, note, quote_id, amount").eq("lead_id", cancelledLead);
  check(
    "the cancelled sale's commission is voided with its reason and lets go of the quote; the declined quote made none",
    voided?.length === 1 && voided[0].status === "void" && voided[0].note === "Cancelled: timing" && voided[0].quote_id === null &&
      Number(voided[0].amount) === cancelledCommission &&
      (await admin.from("earnings").select("id").eq("lead_id", declinedLead)).data?.length === 0,
    JSON.stringify(voided),
  );

  // ---------------------------------------------------------------- the setter, Sold
  const setterContext = await browser.newContext(phone);
  page = await setterContext.newPage();
  await signIn(page, a);
  const saleLine = (where, address) => where.getByTestId("home-sale").filter({ hasText: address }).first();
  const payLine = (where, address) => where.getByTestId("pay-commission").filter({ hasText: address }).first();
  {
    const homeRow = await textOf(saleLine(page, SOLD_STREET));
    check(
      "Home, How mine went: the sale with the lead's name and street, \"Sold. $X commission once it's installed.\"",
      homeRow.includes(SOLD_NAME) && homeRow.includes(SOLD_STREET) && homeRow.includes(`Sold. ${money(soldCommission)} commission once it's installed.`),
      homeRow,
    );
    const cancelledRow = await textOf(saleLine(page, CANCELLED_STREET));
    check(
      "the cancelled sale reads \"Cancelled. No commission.\", with no amount",
      cancelledRow.includes("Cancelled. No commission.") && !cancelledRow.includes("$"),
      cancelledRow,
    );
    check("Home has no line for the declined quote: it never earned", (await saleLine(page, DECLINED_STREET).count()) === 0);
    await checkTargets(page, '[data-testid="how-mine-went"]', "How mine went");
    check("no sideways scroll on Home at 430 wide", (await sideways(page)) === 0);
    await page.screenshot({ path: `${out}/outcome-setter-home-sold-430.png`, fullPage: true }).catch(() => {});

    await open(page, "/app/pay");
    const totals = await textOf(page.getByTestId("pay-totals"));
    check(
      "My pay totals: the booking fee owed now, the commission coming once installed, nothing paid yet",
      totals.includes(`Owed now ${payMoney(fee)}`) && totals.includes(`Coming once installed ${payMoney(soldCommission)}`) && /Paid(, all time)? \$0\.00/.test(totals),
      totals,
    );
    const soldPay = await textOf(payLine(page, SOLD_STREET));
    check(
      "My pay's Commission list: the amount, the lead's name and street, \"Coming once it's installed\"",
      soldPay.includes(payMoney(soldCommission)) && soldPay.includes(SOLD_NAME) && soldPay.includes(SOLD_STREET) && soldPay.includes("Coming once it's installed"),
      soldPay,
    );
    const cancelledPay = await textOf(payLine(page, CANCELLED_STREET));
    check("a voided commission says why: \"Voided: cancelled, timing\"", cancelledPay.includes("Voided: cancelled, timing"), cancelledPay);
    await checkTargets(page, '[data-testid="pay-commissions"]', "My pay's Commission list");
    check("no sideways scroll on My pay at 430 wide", (await sideways(page)) === 0);
    await page.screenshot({ path: `${out}/outcome-setter-pay-sold-430.png`, fullPage: true }).catch(() => {});

    await open(page, "/app/leads?tab=closed");
    const soldCard = await textOf(leadRow(page, soldLead));
    const declinedCard = await textOf(leadRow(page, declinedLead));
    const cancelledCard = await textOf(leadRow(page, cancelledLead));
    check(
      "the lead cards under Closed read Sold with its day, \"Lost: price.\" and \"Lost: cancelled, timing.\"",
      soldCard.includes(`Sold ${formatDay(today)}.`) && declinedCard.includes("Lost: price.") && cancelledCard.includes("Lost: cancelled, timing."),
      `${soldCard} | ${declinedCard} | ${cancelledCard}`,
    );
    await page.screenshot({ path: `${out}/outcome-setter-closed-430.png`, fullPage: true }).catch(() => {});

    await open(page, `/app/leads/${soldLead}`);
    let leadText = await mainText(page);
    check(
      "the setter's lead page: the timeline says the quote was accepted and the planned install day, never an amount",
      leadText.includes(`Marked the quote accepted. Install planned for ${formatDay(installOn)}.`) && !/\$|commission/i.test(leadText),
      leadText.slice(Math.max(0, leadText.indexOf("Marked the quote")), leadText.indexOf("Marked the quote") + 120),
    );
    check("the setter gets no outcome card and no quote", (await page.getByTestId("quote-outcome").count()) === 0 && (await page.getByTestId("quote-card").count()) === 0);
    await open(page, `/app/leads/${cancelledLead}`);
    leadText = await mainText(page);
    check(
      "the cancelled lead's timeline: \"Cancelled the sale: timing, inside the 10-day window.\"",
      leadText.includes("Cancelled the sale: timing, inside the 10-day window.") && !leadText.includes("$"),
    );
    await open(page, `/app/leads/${declinedLead}`);
    leadText = await mainText(page);
    check("the declined lead's timeline: \"Marked the quote declined: price.\"", leadText.includes("Marked the quote declined: price.") && !leadText.includes("$"));

    const narrowContext = await browser.newContext(narrow);
    const narrowPage = await narrowContext.newPage();
    await signIn(narrowPage, a);
    check("no sideways scroll on Home at 390 wide", (await sideways(narrowPage)) === 0);
    await checkTargets(narrowPage, '[data-testid="how-mine-went"]', "How mine went at 390 wide");
    await narrowPage.getByTestId("how-mine-went").screenshot({ path: `${out}/outcome-setter-home-sold-390.png` }).catch(() => {});
    await open(narrowPage, "/app/pay");
    check("no sideways scroll on My pay at 390 wide", (await sideways(narrowPage)) === 0);
    await narrowContext.close();
  }

  // ---------------------------------------------------------------- the second setter
  {
    const otherContext = await browser.newContext(phone);
    const other = await otherContext.newPage();
    await signIn(other, b);
    const home = await mainText(other);
    check(
      "the second setter's Home has no sale lines and no amount",
      (await other.getByTestId("home-sale").count()) === 0 && !home.includes("$") && !/commission once|commission to be paid/.test(home),
      home.slice(0, 160),
    );
    await open(other, "/app/leads?tab=closed&who=everyone");
    const theirCards = [await textOf(leadRow(other, soldLead)), await textOf(leadRow(other, declinedLead)), await textOf(leadRow(other, cancelledLead))];
    check(
      "the team's Closed leads show the outcomes in words, Sold and \"Lost: price.\", with no amount",
      theirCards[0].includes(`Sold ${formatDay(today)}.`) && theirCards[1].includes("Lost: price.") && theirCards.every((card) => card !== "" && !card.includes("$")),
      theirCards.join(" | "),
    );
    check("nor the word commission anywhere on Leads", !/commission/i.test(await mainText(other)));
    await open(other, `/app/leads/${soldLead}`);
    const theirView = await mainText(other);
    check(
      "the setter's sold lead, to another setter: no outcome card, no quote, no commission and no amount",
      (await other.getByTestId("quote-outcome").count()) === 0 && (await other.getByTestId("quote-card").count()) === 0 && !/\$|commission/i.test(theirView),
    );
    await open(other, "/app/pay");
    const theirPay = await mainText(other);
    check(
      "the second setter's My pay is their own: nothing owed, coming or paid, and no commission lines",
      /Owed now \$0\.00/.test(theirPay) &&
        /Coming once installed \$0\.00/.test(theirPay) &&
        (await other.getByTestId("pay-commission").count()) === 0 &&
        ![payMoney(soldCommission), payMoney(cancelledCommission), SOLD_STREET, CANCELLED_STREET].some((bit) => theirPay.includes(bit)),
      theirPay.slice(0, 200),
    );
    await other.screenshot({ path: `${out}/outcome-other-setter-pay-430.png`, fullPage: true }).catch(() => {});
    await otherContext.close();
    const client = createClient(url, anonKey, noSession);
    const signedIn = await client.auth.signInWithPassword({ email: b.email, password: b.password });
    const { data: theirRows, error: theirError } = await client.from("earnings").select("id, amount").in("lead_id", leadIds);
    check("the second setter's own session reads none of the setter's earnings", !signedIn.error && !theirError && (theirRows ?? []).length === 0, theirError?.message ?? "");
    await client.auth.signOut({ scope: "local" });
  }

  // ---------------------------------------------------------------- Keenan's card and Pay, Sold (looks only)
  {
    const looked = await testFootprint(leadIds);
    await op.setViewportSize(IPAD);
    await open(op, `/app/leads/${soldLead}`);
    const card = op.getByTestId("quote-outcome");
    check(
      "Accepted: the card says when, the planned install day and the commission coming, to whom",
      (await card.getAttribute("data-state").catch(() => null)) === "accepted" &&
        (await textOf(op.getByTestId("quote-outcome-title"))) === `Accepted ${shortDay(today)}` &&
        (await textOf(op.getByTestId("quote-outcome-install-on"))).includes(formatDay(installOn)) &&
        (await textOf(op.getByTestId("quote-outcome-commission"))) === `${money(soldCommission)} to ${a.name}, coming once installed.`,
      `${await textOf(op.getByTestId("quote-outcome-title"))} | ${await textOf(op.getByTestId("quote-outcome-commission"))}`,
    );
    check(
      "and the option they said yes to, by name, with what it covers",
      (await textOf(op.getByTestId("quote-outcome-option"))).startsWith("Main floor") && (await textOf(op.getByTestId("quote-outcome-option"))).includes("100 ft"),
      await textOf(op.getByTestId("quote-outcome-option")),
    );
    check(
      "its buttons: Installed, Cancelled and Undo acceptance, and no Accepted or Declined",
      (await op.getByTestId("outcome-installed").count()) === 1 &&
        (await op.getByTestId("outcome-cancel").count()) === 1 &&
        (await op.getByTestId("outcome-undo").count()) === 1 &&
        (await op.getByTestId("outcome-accept").count()) === 0 &&
        (await op.getByTestId("outcome-decline").count()) === 0,
    );
    // Round 17: the site visit, step 3 of Where you're at on their link.
    check(
      "a Site visit row before the install day: no day yet, with Add a day and Done",
      (await textOf(op.getByTestId("site-visit-state"))) === "No day yet" &&
        (await textOf(op.getByTestId("outcome-site-visit-day"))) === "Add a day" &&
        (await textOf(op.getByTestId("outcome-site-visit-done"))) === "Done" &&
        (await op.evaluate(() => {
          const visit = document.querySelector('[data-testid="quote-outcome-site-visit"]');
          const install = document.querySelector('[data-testid="quote-outcome-install-on"]');
          return Boolean(visit && install && visit.compareDocumentPosition(install) & Node.DOCUMENT_POSITION_FOLLOWING);
        })),
      await textOf(op.getByTestId("quote-outcome-site-visit")),
    );
    check(
      "on a Sold lead the status menu gives way to a pointer to the outcome card",
      (await op.getByTestId("status-from-outcome").count()) === 1 && (await statusMenu(op).isDisabled()),
    );
    check("no sideways scroll on Keenan's lead page at 1180 wide", (await sideways(op)) === 0);
    await checkTargets(op, '[data-testid="quote-outcome"]', "the outcome card at 1180 wide");
    await card.screenshot({ path: `${out}/outcome-owner-accepted-1180.png` }).catch(() => {});
    await op.setViewportSize(narrow.viewport);
    await open(op, `/app/leads/${soldLead}`);
    check("no sideways scroll on Keenan's lead page at 390 wide", (await sideways(op)) === 0);
    await checkTargets(op, '[data-testid="quote-outcome"]', "the outcome card at 390 wide");
    await op.getByTestId("quote-outcome").screenshot({ path: `${out}/outcome-owner-accepted-390.png` }).catch(() => {});
    await op.setViewportSize(IPAD);

    await open(op, `/app/leads/${declinedLead}`);
    check(
      "Declined: the card says when and why, and offers Accept again",
      (await op.getByTestId("quote-outcome").getAttribute("data-state").catch(() => null)) === "declined" &&
        (await textOf(op.getByTestId("quote-outcome-title"))) === `Declined ${shortDay(today)}` &&
        (await textOf(op.getByTestId("quote-outcome-reason"))) === "Price" &&
        (await textOf(op.getByTestId("outcome-accept"))) === "Accept again" &&
        (await op.getByTestId("outcome-decline").count()) === 0,
      await textOf(op.getByTestId("quote-outcome")),
    );
    check(
      "a Lost lead keeps the status menu, without Sold or Installed",
      (await statusMenu(op).count()) === 1 &&
        (await statusMenu(op).isEnabled()) &&
        (await statusMenu(op).locator('option[value="sold"]:not([disabled]), option[value="installed"]:not([disabled])').count()) === 0,
    );
    await op.getByTestId("quote-outcome").screenshot({ path: `${out}/outcome-owner-declined-1180.png` }).catch(() => {});
    await open(op, `/app/leads/${cancelledLead}`);
    check(
      "Cancelled: the reason, inside the 10-day window, and the commission voided",
      (await op.getByTestId("quote-outcome").getAttribute("data-state").catch(() => null)) === "cancelled" &&
        (await textOf(op.getByTestId("quote-outcome-title"))) === `Cancelled ${shortDay(today)}` &&
        (await textOf(op.getByTestId("quote-outcome-reason"))) === "Timing, inside the 10-day window" &&
        (await textOf(op.getByTestId("quote-outcome-commission"))) === `${money(cancelledCommission)} to ${a.name}, voided.` &&
        (await textOf(op.getByTestId("outcome-accept"))) === "Accept again",
      await textOf(op.getByTestId("quote-outcome")),
    );

    await open(op, "/app/admin/pay");
    const payCard = op.getByTestId("pay-setter").filter({ hasText: a.name });
    const coming = await textOf(payCard.getByTestId("pay-commission-coming"));
    check(
      "Pay lists the commission coming on the sale: the lead, the base of lights and boxes after discounts, and the amount",
      // The base reads like every other price (round 12), without ".00".
      coming.includes(`${SOLD_NAME}, ${SOLD_STREET}`) && coming.includes(`of ${money(SOLD_BASE_CENTS / 100)} `) && coming.includes(payMoney(soldCommission)),
      coming,
    );
    check(
      "until it's installed only the booking fee is ready to tick",
      (await payCard.count()) === 1 && (await payCard.getByRole("checkbox").count()) === 1 && (await textOf(payCard)).includes(`Owed now ${payMoney(fee)}`),
    );
    const voidedLines = await textOf(payCard.getByTestId("pay-voided"));
    check("the voided commission shows with its reason", voidedLines.includes(payMoney(cancelledCommission)) && voidedLines.includes("cancelled, timing"), voidedLines);
    check("no sideways scroll on Pay at 1180 wide", (await sideways(op)) === 0);
    await payCard.screenshot({ path: `${out}/outcome-owner-pay-coming-1180.png` }).catch(() => {});
    check("Keenan's looks wrote nothing", (await testFootprint(leadIds)) === looked);
  }

  // ---------------------------------------------------------------- changing the quote after the yes (round 18)
  // Keenan's editor stays open on an accepted quote (looked at only: the
  // owner session never saves). The service role stands in for his save,
  // through the same quote_revise the lead page's editor calls, with the
  // change list the editor works out (lib/quotes/revise.ts, unit tested).
  const soldRevisedRuns = [
    { name: "Front", feet: 70, level: "lower" },
    { name: "Garage", feet: 40, level: "lower" },
    { name: "Front upper", feet: 50, level: "upper" },
  ];
  const soldRuns = soldRevisedRuns.map((run, at) => (at === 0 ? { ...run, feet: 60 } : run));
  const SOLD_OFFERS = [
    { id: "main", name: "Main floor", runs: [0, 1], rush_fee: 350 },
    { id: "full", name: "Full wrap", runs: [0, 1, 2], rush_fee: 350 },
  ];
  const REVISED_OFFERS = SOLD_OFFERS.map((offer) => (offer.id === "main" ? { ...offer, charges: [{ label: "Extra outlet", amount: 150 }] } : offer));
  const REVISED_CHANGES = ["Front: $1,380 to $1,610 (70 ft)", "Added: Extra outlet, $150"];
  const REVISED_BASE_CENTS = (70 + 40) * 2300 + 50000 - 15000;
  {
    const looked = await testFootprint(leadIds);
    await op.setViewportSize(IPAD);
    await open(op, `/app/leads/${soldLead}#edit-quote`);
    await op.getByTestId("quote-sheet").waitFor({ timeout: 20000 }).catch(() => {});
    const mainCard = op.locator('[data-offer-card="main"]');
    const fullCard = op.locator('[data-offer-card="full"]');
    check(
      "round 18: on an accepted quote Keenan's editor stays open, saying a save updates the quote and their link",
      (await op.getByTestId("quote-accepted-edit").count()) === 1 && (await textOf(op.getByTestId("quote-accepted-edit"))).length > 0,
      await textOf(op.getByTestId("quote-accepted-edit")),
    );
    check(
      "the option they said yes to says so and can't be deleted or hidden; the other can",
      (await mainCard.getByTestId("offer-accepted-note").count()) === 1 &&
        (await mainCard.getByTestId("offer-delete").count()) === 0 &&
        (await fullCard.getByTestId("offer-delete").count()) === 1,
      `${await textOf(mainCard.getByTestId("offer-accepted-note"))}`,
    );
    const rushOn = async (card) => (await card.getByTestId("offer-rush-switch").getAttribute("aria-checked").catch(() => null)) === "true";
    check(
      "each offer card has its own Rush fee switch: the quote's old fee is on both offers, $350 each, so no total moved",
      (await rushOn(mainCard)) &&
        (await rushOn(fullCard)) &&
        (await mainCard.getByTestId("offer-rush-fee").inputValue().catch(() => "")) === "350",
      `${await rushOn(mainCard)} ${await rushOn(fullCard)} ${await mainCard.getByTestId("offer-rush-fee").inputValue().catch(() => "no box")} ${await op.getByTestId("editor-rush-note").count()}`,
    );
    check("each offer card has + Extra charge", (await mainCard.getByTestId("offer-charge-add").count()) === 1 && (await fullCard.getByTestId("offer-charge-add").count()) === 1);
    await op.getByTestId("quote-sheet").screenshot({ path: `${out}/outcome-owner-accepted-editor-1180.png` }).catch(() => {});
    await open(op, "/app");
    check("looking at the accepted quote's editor wrote nothing", (await testFootprint(leadIds)) === looked);
  }
  {
    const before = await admin.from("earnings").select("id, amount, base_amount, status").eq("lead_id", soldLead).eq("type", "commission").single();
    const saved = await admin.rpc("quote_revise", {
      p_quote: soldQuote,
      p_fields: { runs: soldRevisedRuns, offers: REVISED_OFFERS, total_feet: 160 },
      p_changes: REVISED_CHANGES,
      p_total_before: 9000,
      p_total_after: 9000,
    });
    const after = await admin.from("earnings").select("id, amount, base_amount, status").eq("lead_id", soldLead).eq("type", "commission").single();
    check(
      "Keenan's save (the service role standing in) keeps the quote accepted and moves the pending commission to the new numbers: 110 ft and the box, less the discount; the extra charge never counts",
      !saved.error &&
        saved.data?.ok === true &&
        after.data?.id === before.data?.id &&
        after.data?.status === "pending" &&
        Number(after.data?.base_amount) === REVISED_BASE_CENTS / 100 &&
        Number(after.data?.amount) === commissionOn(REVISED_BASE_CENTS),
      `${saved.error?.message ?? JSON.stringify(saved.data)} | ${JSON.stringify(after.data)}`,
    );
    await op.setViewportSize(IPAD);
    await open(op, `/app/leads/${soldLead}`);
    check(
      "the outcome card's commission follows the new numbers",
      (await textOf(op.getByTestId("quote-outcome-commission"))) === `${money(commissionOn(REVISED_BASE_CENTS))} to ${a.name}, coming once installed.`,
      await textOf(op.getByTestId("quote-outcome-commission")),
    );
    const revisionLine = await textOf(op.getByTestId("timeline-revision").first());
    check(
      "Keenan's timeline records the change with the old and new totals",
      revisionLine.startsWith("Quote changed after the yes: still $9,000.") && REVISED_CHANGES.every((change) => revisionLine.includes(change)),
      revisionLine,
    );
    // The customer's link: "Updated by Keenan on [date]" at the top of the price.
    const { data: linkRow } = await admin.from("quote_links").select("token").eq("lead_id", soldLead).single();
    const customerContext = await browser.newContext(narrow);
    const cp = await customerContext.newPage();
    await cp.goto(`${base}/q/${linkRow.token}`);
    await cp.getByTestId("quote-live").waitFor({ timeout: 30000 }).catch(() => {});
    const updated = await textOf(cp.getByTestId("quote-updated"));
    const changes = await cp.getByTestId("quote-updated-changes").locator("li").allInnerTexts().catch(() => []);
    check(
      "their link says Updated by Keenan on today's date, with what changed listed, in plain words",
      updated.startsWith(`Updated by Keenan on ${fullDate(today)}`) && JSON.stringify(changes.map(squash)) === JSON.stringify(REVISED_CHANGES) && !/[–—]/.test(updated),
      `${updated} | ${JSON.stringify(changes)}`,
    );
    await cp.getByTestId("quote-updated").screenshot({ path: `${out}/outcome-customer-updated-390.png` }).catch(() => {});
    await customerContext.close();
    // Put the quote back, so the rest of the walk-through reads the sale as it was.
    const back = await admin.rpc("quote_revise", {
      p_quote: soldQuote,
      p_fields: { runs: soldRuns, offers: SOLD_OFFERS, total_feet: 150 },
      p_changes: ["Front: $1,610 to $1,380 (60 ft)", "Removed: Extra outlet, $150"],
      p_total_before: 9000,
      p_total_after: 9000,
    });
    const restored = await admin.from("earnings").select("amount").eq("lead_id", soldLead).eq("type", "commission").single();
    check("put back, the pending commission is back to the sale's", !back.error && Number(restored.data?.amount) === soldCommission, back.error?.message ?? JSON.stringify(restored.data));
  }

  // ---------------------------------------------------------------- the site visit (round 17)
  // The service role stands in for Keenan's taps on the card (owner only):
  // a day, then Done. Keenan's session only looks.
  {
    const visitDay = addDays(today, 3);
    const set = await admin.from("lead_site_visits").upsert({ lead_id: soldLead, visit_on: visitDay }, { onConflict: "lead_id" });
    if (set.error) throw new Error(`site visit: ${set.error.message}`);
    await op.setViewportSize(IPAD);
    await open(op, `/app/leads/${soldLead}`);
    check(
      "with a day set, the row shows it, with Change and Done",
      (await textOf(op.getByTestId("site-visit-state"))) === formatDay(visitDay) &&
        (await textOf(op.getByTestId("outcome-site-visit-day"))) === "Change" &&
        (await textOf(op.getByTestId("outcome-site-visit-done"))) === "Done",
      await textOf(op.getByTestId("quote-outcome-site-visit")),
    );
    await admin.from("lead_site_visits").update({ done_at: new Date().toISOString() }).eq("lead_id", soldLead);
    await open(op, `/app/leads/${soldLead}`);
    check(
      "marked Done, the row says so with the day it was done, and offers Not done yet in case of a wrong tap",
      (await textOf(op.getByTestId("site-visit-state"))) === `Done, ${formatDay(today)}` &&
        (await op.getByTestId("outcome-site-visit-day").count()) === 0 &&
        (await textOf(op.getByTestId("outcome-site-visit-done"))) === "Not done yet",
      await textOf(op.getByTestId("quote-outcome-site-visit")),
    );
    await op.getByTestId("quote-outcome").screenshot({ path: `${out}/outcome-owner-site-visit-done-1180.png` }).catch(() => {});
    // Round 19: each change adds a line to the lead's timeline.
    const visitTimeline = (await op.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ");
    check(
      "round 19: setting the site visit and marking it done each add a line to the lead's timeline",
      visitTimeline.includes(`Set the site visit for ${formatDay(visitDay)}.`) && visitTimeline.includes("Marked the site visit done."),
      (visitTimeline.match(/(Set the site visit|Marked the site visit)[^.]*\./g) ?? []).join(" | ") || "no site visit lines",
    );
    await open(op, `/app/leads/${declinedLead}`);
    check("a declined quote's lead has no site visit row", (await op.getByTestId("quote-outcome-site-visit").count()) === 0);
    const asSetter = createClient(url, anonKey, noSession);
    const setterIn = await asSetter.auth.signInWithPassword({ email: a.email, password: a.password });
    const { data: seen, error: seenError } = await asSetter.from("lead_site_visits").select("lead_id").eq("lead_id", soldLead);
    check("the setter whose lead it is reads no site visit from the table", !setterIn.error && !seenError && (seen ?? []).length === 0, seenError?.message ?? JSON.stringify(seen));
    await asSetter.auth.signOut({ scope: "local" });
  }

  // ---------------------------------------------------------------- Installed
  const installed = await admin.rpc("lead_mark_installed", { p_lead: soldLead, p_on: installedDay });
  if (installed.error) throw new Error(`installed: ${installed.error.message}`);
  const { data: owedRow } = await admin.from("earnings").select("status, payable_at").eq("id", commissionRow.id).single();
  check("Installed makes the commission payable", owedRow?.status === "pending" && owedRow?.payable_at !== null, JSON.stringify(owedRow));
  {
    await open(page, "/app");
    const homeRow = await textOf(saleLine(page, SOLD_STREET));
    check("Home: \"Installed. $X commission to be paid.\"", homeRow.includes(`Installed. ${money(soldCommission)} commission to be paid.`), homeRow);
    await page.screenshot({ path: `${out}/outcome-setter-home-installed-430.png`, fullPage: true }).catch(() => {});
    await open(page, "/app/pay");
    const totals = await textOf(page.getByTestId("pay-totals"));
    check(
      "My pay: the commission joins the booking fee under Owed now, and nothing is coming",
      totals.includes(`Owed now ${payMoney(fee + soldCommission)}`) && totals.includes(`Coming once installed ${payMoney(0)}`),
      totals,
    );
    const soldPay = await textOf(payLine(page, SOLD_STREET));
    check("the commission line reads Owed", /\bOwed\b/.test(soldPay) && !soldPay.includes("Coming once"), soldPay);
    await open(page, "/app/leads?tab=closed");
    const card = await textOf(leadRow(page, soldLead));
    check("the lead card now reads Installed with the day the crew finished", card.includes(`Installed ${formatDay(installedDay)}.`), card);
  }
  {
    const looked = await testFootprint(leadIds);
    await open(op, `/app/leads/${soldLead}`);
    check(
      "Installed: the card says when, and that the commission is owed",
      (await op.getByTestId("quote-outcome").getAttribute("data-state").catch(() => null)) === "installed" &&
        (await textOf(op.getByTestId("quote-outcome-title"))) === `Installed ${shortDay(installedDay)}` &&
        (await textOf(op.getByTestId("quote-outcome-commission"))) === `${money(soldCommission)} to ${a.name}, owed now. Mark it paid in Pay.`,
      `${await textOf(op.getByTestId("quote-outcome-title"))} | ${await textOf(op.getByTestId("quote-outcome-commission"))}`,
    );
    check(
      "once installed: Cancelled and Not installed yet stay on offer, and there is no Undo or Installed to tap",
      (await op.getByTestId("outcome-undo").count()) === 0 &&
        (await op.getByTestId("outcome-installed").count()) === 0 &&
        (await op.getByTestId("outcome-cancel").count()) === 1 &&
        (await textOf(op.getByTestId("outcome-not-installed"))) === "Not installed yet",
    );
    check(
      "the Invoice row shows the number, Mark paid and Change number (looked at only; the owner's session never saves)",
      /^VL-[0-9]{4,6}, invoiced /.test(await textOf(op.getByTestId("invoice-state"))) &&
        (await op.getByTestId("outcome-paid").count()) === 1 &&
        (await textOf(op.getByTestId("outcome-number"))) === "Change number",
      await textOf(op.getByTestId("quote-outcome-invoice")),
    );
    await op.getByTestId("quote-outcome").screenshot({ path: `${out}/outcome-owner-installed-1180.png` }).catch(() => {});
    await open(op, "/app/admin/pay");
    const payCard = op.getByTestId("pay-setter").filter({ hasText: a.name });
    const owedCommission = await textOf(payCard.getByTestId("mark-paid").locator("label").filter({ hasText: "Commission" }));
    check(
      "Pay: the commission is owed, ready to tick beside the booking fee",
      (await payCard.getByRole("checkbox").count()) === 2 &&
        owedCommission.includes(SOLD_STREET) &&
        owedCommission.includes(payMoney(soldCommission)) &&
        (await payCard.getByTestId("pay-commission-coming").count()) === 0 &&
        (await textOf(payCard)).includes(`Owed now ${payMoney(fee + soldCommission)}`),
      owedCommission,
    );
    await payCard.screenshot({ path: `${out}/outcome-owner-pay-owed-1180.png` }).catch(() => {});
    check("Keenan's looks wrote nothing", (await testFootprint(leadIds)) === looked);
  }

  // ---------------------------------------------------------------- View as the setter
  {
    const looked = await testFootprint(leadIds);
    await op.setViewportSize(phone.viewport);
    await open(op, "/app/admin/people");
    await op.locator("tr", { hasText: a.email }).getByRole("button", { name: "View as" }).click();
    await op.waitForURL("**/app", { timeout: 30000 });
    await settle(op);
    check(
      "View as opens under the gold bar",
      (await op.getByRole("status").filter({ hasText: `Viewing as ${a.name}. Read only.` }).count()) === 1,
    );
    for (const [label, path] of [
      ["Home", "/app"],
      ["My pay", "/app/pay"],
    ]) {
      await open(page, path);
      const real = await capture(page);
      await open(op, path);
      const viewed = await capture(op);
      const same =
        real.text === viewed.text && JSON.stringify(real.controls) === JSON.stringify(viewed.controls) && JSON.stringify(real.images) === JSON.stringify(viewed.images);
      check(
        `View as shows ${label} exactly as the setter sees it, commission included`,
        same && viewed.text.includes(label === "Home" ? `Installed. ${money(soldCommission)} commission to be paid.` : payMoney(soldCommission)),
        real.text === viewed.text ? (same ? "" : "controls or photos differ") : firstDifference(real.text, viewed.text),
      );
      if (label === "Home") {
        const rest = viewed.text.replace(OWN_COMMISSION_LINE, "");
        check("View as Home shows no amount but the setter's own commission lines", !/\$|Price per foot|Booking pay|Commission/.test(rest), rest.slice(0, 160));
      } else {
        check("View as My pay is the setter's own, nobody else's", !viewed.text.includes(b.name) && !/Price per foot|Booking pay/.test(viewed.text));
      }
      await op.screenshot({ path: `${out}/outcome-view-as-${label === "Home" ? "home" : "pay"}-430.png`, fullPage: true }).catch(() => {});
    }
    await open(op, "/app");
    await op.getByRole("status").filter({ hasText: "Viewing as" }).getByRole("button", { name: "Exit" }).click();
    await op.waitForURL("**/app/admin/people", { timeout: 20000 });
    check("Exit ends View as", !(await ownerContext.cookies()).some((cookie) => cookie.name === VIEW_AS_COOKIE));
    check("viewing wrote nothing", (await testFootprint(leadIds)) === looked);
  }
  await ownerSession.close();
  ownerSession = null;
  check("nothing of the owner's changed", (await ownerFootprint(ownerId)) === before);
  note("Keenan's outcome buttons and Mark paid are looked at only, because the owner session is view only; the service role stands in for his taps here, and the database tests prove each function.");

  // ---------------------------------------------------------------- Paid
  const paid = await admin.rpc("mark_earnings_paid", { p_ids: [commissionRow.id] });
  check("Mark paid pays the commission", !paid.error && paid.data === 1, paid.error?.message ?? String(paid.data));
  const { data: paidRow } = await admin.from("earnings").select("paid_at").eq("id", commissionRow.id).single();
  {
    await open(page, "/app");
    const homeRow = await textOf(saleLine(page, SOLD_STREET));
    check("Home: \"Paid. $X commission.\"", homeRow.includes(`Paid. ${money(soldCommission)} commission.`), homeRow);
    await page.screenshot({ path: `${out}/outcome-setter-home-paid-430.png`, fullPage: true }).catch(() => {});
    await open(page, "/app/pay");
    const totals = await textOf(page.getByTestId("pay-totals"));
    check(
      "My pay: the commission moves to Paid, and the booking fee is still owed",
      totals.includes(`Owed now ${payMoney(fee)}`) &&
        totals.includes(`Coming once installed ${payMoney(0)}`) &&
        new RegExp(`Paid(, all time)? \\${payMoney(soldCommission)}`).test(totals),
      totals,
    );
    const soldPay = await textOf(payLine(page, SOLD_STREET));
    check("the commission line reads Paid with the day", paidRow?.paid_at ? soldPay.includes(`Paid ${formatDate(paidRow.paid_at)}`) : false, soldPay);
  }

  // ---------------------------------------------------------------- a change after it's paid (round 18)
  {
    const changed = await admin.rpc("quote_revise", {
      p_quote: soldQuote,
      p_fields: { runs: soldRevisedRuns, offers: SOLD_OFFERS, total_feet: 160 },
      p_changes: ["Front: $1,380 to $1,610 (70 ft)"],
      p_total_before: 9000,
      p_total_after: 9000,
    });
    const { data: paidNow } = await admin.from("earnings").select("status, amount, base_amount").eq("id", commissionRow.id).single();
    check(
      "a change after the commission is paid leaves the paid row exactly as it was, and says so",
      !changed.error && changed.data?.paid === true && paidNow?.status === "paid" && Number(paidNow?.amount) === soldCommission,
      `${changed.error?.message ?? JSON.stringify(changed.data)} | ${JSON.stringify(paidNow)}`,
    );
    // The owner's session for the looks above has ended (after View as), so
    // a second one-time session, view only like the first, is opened for
    // this one look at Pay and ended straight after.
    const looked = await testFootprint(leadIds);
    const payContext = await browser.newContext(phone);
    ownerSession = await openOwnerSession({ url, anonKey, admin, base, context: payContext });
    try {
      const pp = await payContext.newPage();
      await pp.setViewportSize(IPAD);
      await open(pp, "/app/admin/pay");
      const payCard = pp.getByTestId("pay-setter").filter({ hasText: a.name });
      const nowWould = commissionOn(REVISED_BASE_CENTS);
      const differenceLine = await textOf(payCard.getByTestId("pay-paid-changed"));
      check(
        "Pay shows Keenan the difference on the paid commission: what it would be now, and how much more than paid",
        differenceLine === `The quote changed after this was paid. It would now be ${payMoney(nowWould)}, ${payMoney(Math.round((nowWould - soldCommission) * 100) / 100)} more than paid.`,
        differenceLine || (await textOf(payCard)).slice(0, 300),
      );
      await payCard.screenshot({ path: `${out}/outcome-owner-pay-difference-1180.png` }).catch(() => {});
    } finally {
      await ownerSession.close();
      ownerSession = null;
      await payContext.close();
    }
    check("looking at Pay wrote nothing", (await testFootprint(leadIds)) === looked);
  }

  // ---------------------------------------------------------------- the timeline carries no money
  // Every setter reads these leads' timelines, so no event may carry a
  // money key or one of the amounts as a number.
  const { data: events } = await admin.from("lead_events").select("type, payload").in("lead_id", leadIds);
  const amounts = [soldCommission, cancelledCommission, SOLD_BASE_CENTS / 100, CANCELLED_BASE_CENTS / 100, 9000, 2800, 2340];
  const money_found = [];
  const walk = (value, key = "") => {
    if (/amount|commission|total|price|rate|base|fee/i.test(key)) money_found.push(key);
    if (typeof value === "number" && amounts.includes(value)) money_found.push(`${key}=${value}`);
    if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, k);
  };
  for (const event of events ?? []) walk(event.payload);
  const outcomeEvents = (events ?? []).filter((event) => ["quote_accepted", "quote_declined", "quote_cancelled"].includes(event.type));
  check(
    "the outcome events carry the quote and fixed-list facts only, never an amount",
    outcomeEvents.length === 4 && money_found.length === 0,
    `${outcomeEvents.length} outcome events; ${money_found.join(", ")} ${JSON.stringify(outcomeEvents.map((event) => event.payload)).slice(0, 240)}`,
  );
  // ---------------------------------------------------------------- round 11: Accepted on the areas quote, by option
  // Last, so the pay totals above stay the sale's alone. The service role
  // stands in for Keenan's tap, as it does for the sale.
  {
    const noGable = await admin.rpc("quote_accept_offer", { p_quote: areasQuote, p_offer: "nogable", p_install_on: null });
    const { data: noGableRows } = await admin.from("earnings").select("base_amount, amount, status").eq("lead_id", areasLead).eq("type", "commission").order("created_at");
    const { data: noGableQuote } = await admin.from("quotes").select("accepted_offer, accepted_runs, accepted_boxes").eq("id", areasQuote).single();
    check(
      "Accepted on No gable (the gable ticked off, upper access typed 0) pays on the front lower at $24, the upper at $28, the flat shed and the box, less the discount: a $3,550.00 base",
      !noGable.error &&
        Number(noGable.data?.commission?.amount) === commissionOn(AREAS_NO_GABLE_BASE_CENTS) &&
        noGableRows?.length === 1 &&
        Number(noGableRows[0].base_amount) === AREAS_NO_GABLE_BASE_CENTS / 100 &&
        Number(noGableRows[0].amount) === commissionOn(AREAS_NO_GABLE_BASE_CENTS) &&
        noGableQuote?.accepted_offer === "nogable" &&
        JSON.stringify(noGableQuote?.accepted_runs) === "[0,1,3]" &&
        noGableQuote?.accepted_boxes === 1,
      `${noGable.error?.message ?? JSON.stringify(noGable.data)} | ${JSON.stringify(noGableRows)} | ${JSON.stringify(noGableQuote)}`,
    );
    const undone = await admin.rpc("quote_undo_acceptance", { p_quote: areasQuote });
    const full = await admin.rpc("quote_accept_offer", { p_quote: areasQuote, p_offer: "full", p_install_on: null });
    const { data: fullRows } = await admin.from("earnings").select("base_amount, amount, status").eq("lead_id", areasLead).eq("type", "commission").order("created_at");
    const { data: fullQuote } = await admin.from("quotes").select("accepted_offer, accepted_runs").eq("id", areasQuote).single();
    check(
      "undone, then Accepted on Full wrap: the gable's 10 ft at $24 join the base and the $400 upper gable access never does: a $3,790.00 base",
      !undone.error &&
        !full.error &&
        Number(full.data?.commission?.amount) === commissionOn(AREAS_FULL_BASE_CENTS) &&
        JSON.stringify((fullRows ?? []).map((row) => row.status)) === JSON.stringify(["void", "pending"]) &&
        Number(fullRows?.[1]?.base_amount) === AREAS_FULL_BASE_CENTS / 100 &&
        Number(fullRows?.[1]?.amount) === commissionOn(AREAS_FULL_BASE_CENTS) &&
        fullQuote?.accepted_offer === "full" &&
        fullQuote?.accepted_runs === null,
      `${undone.error?.message ?? ""} ${full.error?.message ?? JSON.stringify(full.data)} | ${JSON.stringify(fullRows)} | ${JSON.stringify(fullQuote)}`,
    );
  }
  await setterContext.close();
} catch (error) {
  results.push(`SCRIPT ERROR ${error?.message ?? String(error)}${page ? ` at ${page.url()}` : ""}${op ? ` / owner at ${op.url()}` : ""}`);
  if (page) await page.screenshot({ path: `${out}/outcome-failure.png`, fullPage: true }).catch(() => {});
  if (op) await op.screenshot({ path: `${out}/outcome-owner-failure.png`, fullPage: true }).catch(() => {});
} finally {
  if (ownerSession) await ownerSession.close().catch(() => {});
  await cleanUp().catch((error) => results.push(`SCRIPT ERROR cleanup: ${error?.message ?? String(error)}`));
  await closeOpenedDays(admin, openedDays).catch((error) => results.push(`SCRIPT ERROR install days: ${error?.message ?? String(error)}`));
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const leftoverUsers = (data?.users ?? []).filter((user) => (user.email ?? "").startsWith("outcome-live-"));
  const { count: leftoverLeads } = await admin.from("leads").select("id", { count: "exact", head: true }).ilike("address_line", `%Outcometest${stamp}%`);
  check("the throwaway setters, their leads, quotes, meeting and earnings are gone", leftoverUsers.length === 0 && leftoverLeads === 0, `${leftoverUsers.length} accounts, ${leftoverLeads} leads left`);
  await browser.close();
}

console.log(results.join("\n"));
process.exit(results.some((line) => line.startsWith("FAIL") || line.startsWith("SCRIPT ERROR")) ? 1 : 0);
